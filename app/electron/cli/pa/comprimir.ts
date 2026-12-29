// `pa --comprimir [--ver|--si] [--dias N] [--json] [--fondo]` (sólo en el TS): comprime los transcripts de los WORKERS terminados hace más de N
// días (default 7). Se siguen leyendo igual (electron/transcript-zst.ts) y se descomprimen solos si alguien retoma la conversación.
//
// Entra sólo lo que es seguro que es de un worker cerrado; ante la duda, afuera:
//  · su sesión figura en un `<proyecto>/<id>.sid` de `pa` y no es de un líder de Trama (`lideres.json`) ni está abierta en un proceso;
//  · todas las corridas de esa sesión son de hace más de N días, ninguna viva ni en cola, y ninguna con una rama sin integrar;
//  · el archivo no se tocó en N días (ni se restauró en el último) y nadie siguió la conversación después de la última corrida.
// Lo comprimido no vence: acá no se borra nunca un `.zst`. `pa --descomprimir [--todo|<id>]` los devuelve como estaban.
// Sin --si sólo muestra. `--fondo`: prioridad mínima, y con la PC cargada no arranca (o para donde está y sigue la próxima).
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { estadoHilos, registroProyectos } from "../../rutas.ts";
import { apartadoDe, comprimirTranscript, comprimidoDe, esTemporal, estadoTranscriptSync, hayTranscriptSync, limpiarTemporal, nombresTranscript, quietoDesde, restaurarTranscript, SUFIJO_APARTADO, SUFIJO_ZST, terminarApartado } from "../../transcript-zst.ts";
import { git } from "../base/git.ts";
import { sinBase } from "./base-rama.ts";
import { tomar } from "../base/lock.ts";
import { resolverProyecto } from "../proyecto-ruta.ts";
import { pcCargada } from "./carga.ts";
import { carpetasDeProyecto, corridaEnCola, kill0, leerCampo, listar, nombreRegistry, proyectoDeId, runningVivo } from "./corridas.ts";
import type { Pa } from "./entorno.ts";
import { numfmtIec } from "./limpiar.ts";
import { irAlFondo } from "./prioridad.ts";
import { carpetaProyectosClaude } from "./worktrees.ts";

const DIA = 86_400_000;
/** Un transcript recién restaurado (o copiado) no se vuelve a comprimir enseguida. */
const USO_RECIENTE_MS = DIA;
/** Si el transcript cambió esto después de que terminó la última corrida, alguien siguió la conversación: ya no es sólo de un worker. */
const DESPUES_DE_LA_CORRIDA_MS = 15 * 60_000;
/** Más chico que esto no vale la pena. */
const MINIMO_BYTES = 16 * 1024;
const TEMPORAL_VIEJO_MS = 3_600_000;
/** Cada cuánto se vuelve a mirar la carga de la PC. */
const MIRAR_CARGA_MS = 2_000;

type Motivo = "reciente" | "enCurso" | "sinIntegrar" | "lider" | "seguida" | "chico" | "enlace";
type Corrida = { slug: string; dir: string; id: string };
export type Resultado = {
  dias: number;
  aplicado: boolean;
  /** Cuántos transcripts y cuántos bytes ocupaban; `despues`, lo que ocupan comprimidos (0 sin `--si`). */
  archivos: number;
  antes: number;
  despues: number;
  /** Los que no entraron, por motivo. */
  saltados: Record<Motivo, number>;
  /** No se pudieron comprimir: el original quedó como estaba. */
  fallos: number;
  /** Por qué no terminó: la PC estaba cargada. Sigue en la próxima. */
  cortado: "" | "carga";
};

const mtime = (f: string): number => {
  try {
    return statSync(f).mtimeMs;
  } catch {
    return 0;
  }
};

const tocado = (f: string): number => {
  try {
    // `ctime`: un temporal lleva la fecha del transcript, que es vieja
    return lstatSync(f).ctimeMs;
  } catch {
    return Infinity;
  }
};

/** Las carpetas de `projects/`, sin seguir enlaces: uno puede salir de ahí. */
export const carpetasDeTranscripts = (proyectos: string): string[] =>
  listar(proyectos, (n) => {
    try {
      return lstatSync(path.join(proyectos, n)).isDirectory();
    } catch {
      return false;
    }
  }).map((n) => path.join(proyectos, n));

/** `AAAAMMDD-HHMMSS-pid` → ms (hora local); null si no es el id de una corrida. */
function nacio(id: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-\d+$/.exec(id);
  if (!m) return null;
  const [a, mes, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  return new Date(a, mes - 1, d, h, mi, s).getTime();
}

/** Los sid de los líderes de Trama. Tira si `lideres.json` está y no se puede leer: sin saber quiénes son, no se comprime nada. */
function sidsDeLideres(pa: Pa): Set<string> {
  const f = path.join(estadoHilos(pa.env, pa.home, pa.plat), "lideres.json");
  if (!existsSync(f)) return new Set();
  const j = JSON.parse(readFileSync(f, "utf8")) as { lideres?: { sid?: unknown }[] };
  if (!Array.isArray(j?.lideres)) throw new Error("lideres.json no es lo que se esperaba");
  return new Set(j.lideres.map((l) => l?.sid).filter((s): s is string => typeof s === "string"));
}

/** Las sesiones que tiene abiertas un proceso de Claude Code ahora (`<config>/sessions/<pid>.json`). */
function sidsAbiertos(pa: Pa): Set<string> {
  const r = new Set<string>();
  const dir = path.join(path.dirname(carpetaProyectosClaude(pa)), "sessions");
  for (const n of listar(dir, (x) => /^\d+\.json$/.test(x))) {
    try {
      const sid = (JSON.parse(readFileSync(path.join(dir, n), "utf8")) as { sessionId?: unknown }).sessionId;
      if (typeof sid === "string" && kill0(n.slice(0, -5))) r.add(sid);
    } catch {
      /* a medio escribir: lo cubre la fecha del transcript */
    }
  }
  return r;
}

/** Lo que se sabe de las corridas de `pa`, una vez por pasada. */
class Corridas {
  readonly porSid = new Map<string, Corrida[]>();
  private readonly vivas = new Set<string>();
  private readonly cerradas = new Set<string>();
  private readonly repos = new Map<string, Promise<string>>();

  private readonly pa: Pa;
  constructor(pa: Pa) {
    this.pa = pa;
    for (const slug of carpetasDeProyecto(pa.state)) {
      const dir = path.join(pa.state, slug);
      for (const n of listar(dir, (x) => x.endsWith(".sid"))) {
        let sid = "";
        try {
          sid = readFileSync(path.join(dir, n), "utf8").trim();
        } catch {
          continue;
        }
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(sid)) continue;
        const c = { slug, dir, id: n.slice(0, -4) };
        const l = this.porSid.get(sid);
        if (l) l.push(c);
        else this.porSid.set(sid, [c]);
      }
    }
    try {
      // columnas de integradas.tsv: 1 el id, 9 qué se hizo (integrada, revertida, descartada)
      for (const l of readFileSync(path.join(pa.state, "integradas.tsv"), "utf8").split("\n").slice(1)) {
        const c = l.split("\t");
        if (c[1] && c[9]) this.cerradas.add(c[1]);
      }
    } catch {
      /* todavía no se integró nada */
    }
    this.mirarVivas();
  }

  mirarVivas(): void {
    this.vivas.clear();
    for (const n of listar(this.pa.state, (x) => x.endsWith(".running"))) {
      const f = path.join(this.pa.state, n);
      if (runningVivo(f)) this.vivas.add(leerCampo(f, "id"));
    }
  }

  enCurso = (c: Corrida) => this.vivas.has(c.id) || corridaEnCola(c.dir, c.id, this.pa.plat);

  /** Cuándo terminó, por lo último que dejó escrito `pa`. 0: no se sabe. */
  fin(c: Corrida): number {
    const b = path.join(c.dir, c.id);
    return Math.max(Number(leerCampo(`${b}.hilo`, "fin")) * 1000 || 0, mtime(`${b}.json`), mtime(`${b}.err`));
  }

  /** El tree principal de un proyecto, si es un repo que se puede consultar; "" si no. */
  private repo(slug: string): Promise<string> {
    let r = this.repos.get(slug);
    if (!r) {
      r = (async () => {
        const { pa } = this;
        try {
          const p = resolverProyecto(nombreRegistry(pa, slug), pa.env, registroProyectos(pa.env, pa.home, pa.plat));
          return p.ok && (await git(["rev-parse", "HEAD"], { cwd: p.ruta, env: pa.env })).codigo === 0 ? p.ruta : "";
        } catch {
          return "";
        }
      })();
      this.repos.set(slug, r);
    }
    return r;
  }

  /** ¿Puede tener trabajo sin integrar? Si no se puede comprobar, sí. */
  async sinIntegrar(c: Corrida): Promise<boolean> {
    if (this.cerradas.has(c.id)) return false;
    // Al integrar (o podar) se borra la `.corrida`; la rama puede seguir anotada en el `.hilo`.
    const conCorrida = existsSync(path.join(c.dir, `${c.id}.corrida`));
    const rama = leerCampo(path.join(c.dir, `${c.id}.corrida`), "rama") || leerCampo(path.join(c.dir, `${c.id}.hilo`), "rama");
    if (!rama) return false;
    const repo = await this.repo(c.slug);
    if (!repo) return conCorrida;
    const g = (args: string[]) => git(args, { cwd: repo, env: this.pa.env });
    if ((await g(["rev-parse", "-q", "--verify", `refs/heads/${rama}`])).codigo !== 0) return false;
    const n = await g(["rev-list", "--count", `HEAD..refs/heads/${rama}`, ...(await sinBase(repo, rama, this.pa.env))]);
    return n.codigo !== 0 || n.salida.trim() !== "0";
  }
}

/** Los argumentos, o el mensaje de error. */
function leerArgs(args: string[]): { aplicar: boolean; dias: number; json: boolean; fondo: boolean } | string {
  const r = { aplicar: false, dias: 7, json: false, fondo: false };
  let ver = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--si") r.aplicar = true;
    else if (a === "--ver") ver = true;
    else if (a === "--json") r.json = true;
    else if (a === "--fondo") r.fondo = true;
    else if (a === "--dias") {
      const n = args[++i] ?? "";
      if (!/^[1-9][0-9]*$/.test(n)) return "pa --comprimir: --dias necesita un número entero mayor que 0.";
      r.dias = Number(n);
    } else return `pa --comprimir: no entiendo '${a}'. Uso: pa --comprimir [--ver|--si] [--dias N] [--json] [--fondo]`;
  }
  return r.aplicar && ver ? "pa --comprimir: --ver y --si no van juntos." : r;
}

export async function cmdComprimir(pa: Pa, args: string[], o: { ahora?: () => number; cargada?: () => Promise<boolean> } = {}): Promise<number> {
  const { io } = pa;
  const op = leerArgs(args);
  if (typeof op === "string") {
    io.err(`${op}\n`);
    return 2;
  }
  const ahora = o.ahora ?? Date.now;
  const cargada = o.cargada ?? (() => pcCargada(pa));
  const r: Resultado = {
    dias: op.dias,
    aplicado: op.aplicar,
    archivos: 0,
    antes: 0,
    despues: 0,
    saltados: { reciente: 0, enCurso: 0, sinIntegrar: 0, lider: 0, seguida: 0, chico: 0, enlace: 0 },
    fallos: 0,
    cortado: "",
  };
  const cand = await tomar(path.join(pa.lockdir, "@comprimir"), { plat: pa.plat, env: pa.env });
  if (!cand) {
    io.err("pa --comprimir: ya hay otra pasada corriendo.\n");
    return 75;
  }
  try {
    if (op.fondo) {
      irAlFondo(pa.env, pa.plat);
      if (await cargada()) r.cortado = "carga";
    }
    if (!r.cortado) await pasada(pa, op, r, ahora, cargada);
  } catch (e) {
    io.err(`pa --comprimir: ${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  } finally {
    await cand.liberar();
  }
  if (op.json) io.out(`${JSON.stringify(r)}\n`);
  else {
    const s = r.saltados;
    const quedan = `Quedan como están: ${s.reciente} recientes, ${s.enCurso} en curso, ${s.sinIntegrar} sin integrar, ${s.lider + s.seguida} de un líder o seguidas a mano.\n`;
    if (r.cortado) io.out(`pa --comprimir: la PC está cargada: ${r.archivos ? `paré después de ${r.archivos}` : "no arranqué"}. Sigue la próxima.\n`);
    if (!r.archivos) io.out(`pa --comprimir: nada para comprimir con más de ${op.dias} días. ${quedan}`);
    else if (op.aplicar) io.out(`pa --comprimir: ${r.archivos} transcript(s) de workers: de ${numfmtIec(r.antes)} a ${numfmtIec(r.despues)}. ${quedan}`);
    else io.out(`pa --comprimir: se comprimirían ${r.archivos} transcript(s) de workers que ocupan ${numfmtIec(r.antes)} (con --si se hace). ${quedan}`);
    if (r.fallos) io.out(`pa --comprimir: ${r.fallos} no se pudieron comprimir; quedaron como estaban.\n`);
  }
  return 0;
}

async function pasada(pa: Pa, op: { aplicar: boolean; dias: number; fondo: boolean }, r: Resultado, ahora: () => number, cargada: () => Promise<boolean>): Promise<void> {
  const corridas = new Corridas(pa);
  let miro = Date.now();

  /** ¿La tiene alguien ahora? Se lee todo de nuevo cada vez: la pasada puede durar horas y en ese rato se abre cualquier cosa. */
  const enUso = (sid: string, cs: Corrida[]): Motivo | null => {
    if (sidsDeLideres(pa).has(sid)) return "lider";
    corridas.mirarVivas();
    return sidsAbiertos(pa).has(sid) || cs.some(corridas.enCurso) ? "enCurso" : null;
  };
  /** Por qué no se comprime `f` (la sesión `sid`), o null si sí. */
  const motivo = async (f: string, sid: string, cs: Corrida[]): Promise<Motivo | null> => {
    const limite = ahora() - op.dias * DIA;
    const uso = enUso(sid, cs);
    if (uso) return uso;
    if (cs.some((c) => (nacio(c.id) ?? Infinity) >= limite) || !quietoDesde(f, limite, ahora() - USO_RECIENTE_MS)) return "reciente";
    const fin = Math.max(...cs.map((c) => corridas.fin(c)));
    if (!fin || mtime(f) > fin + DESPUES_DE_LA_CORRIDA_MS) return "seguida";
    for (const c of cs) if (await corridas.sinIntegrar(c)) return "sinIntegrar";
    return null;
  };
  const fallo = (nombre: string, que: unknown) => {
    r.fallos++;
    pa.io.err(`pa --comprimir: ${nombre}: ${que instanceof Error ? que.message : String(que)}\n`);
  };
  sidsDeLideres(pa); // si no se puede leer, no se toca nada: ni los restos

  for (const dir of carpetasDeTranscripts(carpetaProyectosClaude(pa))) {
    let entradas;
    try {
      entradas = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    // Lo que dejó un corte, primero: un temporal, o un original apartado que no se llegó a borrar.
    for (const e of op.aplicar ? entradas : []) {
      const f = path.join(dir, e.name);
      try {
        if (e.isFile() && esTemporal(e.name) && ahora() - tocado(f) > TEMPORAL_VIEJO_MS) {
          if ((await limpiarTemporal(f)) === "unico") fallo(e.name, "quedó de un corte y es la única copia: no la borro");
        } else if (e.isFile() && e.name.endsWith(`.jsonl${SUFIJO_APARTADO}`)) await terminarApartado(f.slice(0, -SUFIJO_APARTADO.length));
      } catch (err) {
        fallo(e.name, err);
      }
    }
    for (const e of entradas) {
      const f = path.join(dir, e.name);
      if (!e.name.endsWith(".jsonl")) continue;
      const sid = e.name.slice(0, -".jsonl".length);
      const cs = corridas.porSid.get(sid);
      if (!cs) continue; // no es de un worker: ni se cuenta
      const st = e.isFile() ? statSync(f, { throwIfNoEntry: false }) : undefined;
      if (!st || st.nlink > 1) {
        r.saltados.enlace++;
        continue;
      }
      // Uno que quedó en pedazos (hay un comprimido al lado) se termina aunque sea chico.
      if (st.size < MINIMO_BYTES && !existsSync(comprimidoDe(f))) {
        r.saltados.chico++;
        continue;
      }
      const m = await motivo(f, sid, cs);
      if (m) {
        r.saltados[m]++;
        continue;
      }
      if (!op.aplicar) {
        r.archivos++;
        r.antes += st.size;
        continue;
      }
      if (op.fondo && Date.now() - miro > MIRAR_CARGA_MS) {
        if (await cargada()) {
          r.cortado = "carga";
          return;
        }
        miro = Date.now();
      }
      try {
        const c = await comprimirTranscript(f, {
          sigueSirviendo: async () => (await motivo(f, sid, cs)) === null,
          enUso: () => enUso(sid, cs) !== null,
        });
        if (c.ok) {
          r.archivos++;
          r.antes += c.antes;
          r.despues += c.despues;
        } else if (c.motivo === "roto") fallo(`${e.name}${SUFIJO_ZST}`, "no se puede leer; no lo piso");
        else if (c.motivo === "sin-disco") fallo(e.name, "el disco no confirma los cambios; no borro el original");
      } catch (err) {
        fallo(`${e.name}${SUFIJO_ZST}`, err);
      }
    }
  }
}

/** `pa --descomprimir [--todo|<id>]`: devuelve los `.jsonl` como estaban. El id es el de la corrida o el de la sesión. */
export async function cmdDescomprimir(pa: Pa, args: string[]): Promise<number> {
  const { io } = pa;
  const [que = ""] = args;
  if (args.length !== 1 || (que !== "--todo" && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(que))) {
    io.err("uso: pa --descomprimir [--todo|<id>]   (el id de la corrida o el de la sesión)\n");
    return 2;
  }
  const todo = que === "--todo";
  let sid = que;
  const slug = todo ? "" : proyectoDeId(pa.state, que);
  try {
    if (slug) sid = readFileSync(path.join(pa.state, slug, `${que}.sid`), "utf8").trim() || que;
  } catch {
    /* sin `.sid`: se prueba como id de sesión */
  }
  const cand = await tomar(path.join(pa.lockdir, "@comprimir"), { plat: pa.plat, env: pa.env });
  if (!cand) {
    io.err("pa --descomprimir: hay una pasada de compresión corriendo; probá cuando termine.\n");
    return 75;
  }
  let n = 0;
  let bytes = 0;
  let conFechaDeHoy = 0;
  let fallos = 0;
  let entero = false;
  try {
    for (const dir of carpetasDeTranscripts(carpetaProyectosClaude(pa))) {
      for (const nombre of todo ? nombresTranscript(listar(dir)) : [`${sid}.jsonl`]) {
        const f = path.join(dir, nombre);
        if (!existsSync(comprimidoDe(f)) && !existsSync(apartadoDe(f))) {
          entero ||= hayTranscriptSync(f);
          continue;
        }
        try {
          const antes = estadoTranscriptSync(f);
          await restaurarTranscript(f);
          n++;
          bytes += antes.size;
          if (mtime(f) - antes.mtimeMs > DIA) conFechaDeHoy++;
        } catch (e) {
          fallos++;
          io.err(`pa --descomprimir: ${nombre}: ${e instanceof Error ? e.message : String(e)}. El comprimido quedó como estaba.\n`);
        }
      }
    }
  } finally {
    await cand.liberar();
  }
  if (!n && !fallos) {
    if (!todo && !entero) {
      io.err(`pa --descomprimir: no encuentro la conversación de '${que}'.\n`);
      return 1;
    }
    io.out(`pa --descomprimir: ${todo ? "no hay ninguna conversación comprimida" : "esa conversación no está comprimida"}.\n`);
    return 0;
  }
  if (n) io.out(`pa --descomprimir: ${n} conversación(es) como estaban (${numfmtIec(bytes)}).\n`);
  if (conFechaDeHoy) io.out(`    A ${conFechaDeHoy} de más de 20 días les quedó la fecha de hoy: Claude Code borra al arrancar lo que no se tocó en 30.\n`);
  if (todo && n) io.out("    Para que no se vuelvan a comprimir: Ajustes > Proyectos > «Comprimir conversaciones», Apagada.\n");
  return fallos ? 1 : 0;
}
