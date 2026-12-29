// Que dos ayudantes no hagan lo mismo ni se pisen los archivos sin que el líder lo sepa (2026-12-29: dos rehicieron el mismo grabador).
// Al lanzar, el encargo se compara con los vivos y en cola del proyecto, todo acá y sin mandar nada a ningún modelo: el repetido no se
// lanza (`--igual` lo lanza igual) y los archivos en común sólo se avisan. El aviso mientras corren es el gancho `motor/hooks/pisada.mjs`.
// Se apaga con `avisar_repetidos: false` en `modelos.json`.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { comandoHook, type OpcionesComando } from "../hooks.ts";
import { git } from "../base/git.ts";
import { leerCampo, listar, pidCorridaVivo, runningVivo } from "./corridas.ts";
import type { Pa } from "./entorno.ts";
import { Modelos } from "./modelos.ts";
import { leerOriginal } from "./seguir-con.ts";

/** El código de salida de un lanzamiento frenado por repetido. */
export const REPETIDO = 2;

// ---------------------------------------------------------------- lo puro

/** Lo que `pa` le pega atrás al encargo (avisos y notas): no es del pedido y no se compara. */
const sinAgregados = (t: string): string => t.split(/\n\n(?:AVISO DEL ORQUESTADOR|OJO: |---\nESTA TAREA YA )/)[0]!;

/** Las palabras del encargo, en minúsculas y sin acentos ni signos. */
function palabras(t: string): string[] {
  return sinAgregados(t).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Grupos de tres palabras seguidas: dos encargos distintos pueden compartir las palabras, pero no tantas frases. */
function ternas(p: string[]): Set<string> {
  const r = new Set<string>();
  for (let i = 0; i + 3 <= p.length; i++) r.add(`${p[i]} ${p[i + 1]} ${p[i + 2]}`);
  return r;
}

/** De 0 a 1: la parte de ternas compartidas (Jaccard). */
export function similitud(a: string, b: string): number {
  const x = ternas(palabras(a));
  const y = ternas(palabras(b));
  if (!x.size || !y.size) return 0;
  let comunes = 0;
  for (const t of x) if (y.has(t)) comunes++;
  return comunes / (x.size + y.size - comunes);
}

/**
 * Desde acá dos encargos son «casi el mismo». Medido sobre encargos reales: los hermanos de una tanda (mismo arranque, mismo «No tocar»,
 * distinto objetivo) quedan lejos; el mismo encargo con un par de frases cambiadas queda arriba.
 */
export const CASI_IGUAL = 0.75;
/** Más corto que esto («seguí», «probá») no alcanza para decir que dos encargos son el mismo. */
const MIN_PALABRAS = 6;
/** Un encargo así de corto que nombra un `.md` es «hacé lo que dice ese archivo»; uno largo sólo lo cita. */
const PUNTERO_MAX = 300;

export function casiIgual(a: string, b: string): boolean {
  const x = palabras(a);
  const y = palabras(b);
  if (x.length < MIN_PALABRAS || y.length < MIN_PALABRAS) return false;
  return x.join(" ") === y.join(" ") || similitud(a, b) >= CASI_IGUAL;
}

/** Los archivos de encargo de un pedido corto que apunta a ellos. Los contratos y lo común de una tanda los leen varios: no cuentan. */
function punteros(t: string): string[] {
  const s = sinAgregados(t).trim();
  if (s.length > PUNTERO_MAX) return [];
  return (s.match(/[\w~./-]+\.md(?![\w])/g) ?? []).filter((f) => !/contrato|comun|común|changelog|readme|claude\.md|agents\.md/i.test(path.basename(f)));
}

/** Una oración o sección que empieza así nombra archivos para leer o para no tocar, no para escribir. */
const SOLO_LECTURA = /^[\s>*#•-]*(?:\d+[.)]\s*)?\**\s*(?:no tocar|no toques|(?:le[eé]|leer|mir[aá])(?![\p{L}])|c[oó]mo verificar|verificaci[oó]n|lecciones)/iu;
/** En medio de una oración, lo que sigue es lo que no se toca. */
const DESDE_ACA_NO = /\b(?:sin tocar|no (?:se )?tocan?|no toques|no tocar)\b/i;
const RUTA = /(?<![\w@./~-])(?:~?\/)?(?:[\w.@-]+\/)*[\w@-][\w.@-]*\.(?:tsx?|cts|mts|[cm]?js|jsx|jsonc?|s?css|html|md|py|rs|go|sh|ps1|ya?ml|toml|qml|kts?|java|swift|cpp|sql|svg)(?![\w/-])/g;
/** Los toca todo el mundo de a un renglón: avisarlos sería ruido. */
const DE_TODOS = /^(?:CHANGELOG(?:\.en)?|CLAUDE|AGENTS)\.md$/;

/** Las rutas que el encargo nombra para escribir, relativas a la raíz (las de afuera de `raices` no son del proyecto). */
export function archivosDeEscritura(tarea: string, raices: string[] = []): string[] {
  const r = new Set<string>();
  let seccion = false; // dentro de «Leé primero:» o «No tocar:» con la lista en los renglones de abajo
  for (const linea of sinAgregados(tarea).split("\n")) {
    if (SOLO_LECTURA.test(linea) && /:\s*\**\s*$/.test(linea)) {
      seccion = true;
      continue;
    }
    if (seccion) {
      if (/^\s*(?:[-*•]|\d+[.)])\s|^\s{2,}\S/.test(linea) || !linea.trim()) continue;
      seccion = false;
    }
    for (const oracion of linea.split(/(?<=[.;!?])\s+/)) {
      if (SOLO_LECTURA.test(oracion)) continue;
      for (const [hallado] of (oracion.split(DESDE_ACA_NO)[0] ?? "").matchAll(RUTA)) {
        let f = hallado.replace(/^\.\//, "");
        if (f.startsWith("/") || f.startsWith("~")) {
          const raiz = raices.find((x) => x && f.startsWith(`${x.replace(/\\/g, "/")}/`));
          if (!raiz) continue;
          f = f.slice(raiz.length + 1);
        }
        if (!DE_TODOS.test(path.posix.basename(f))) r.add(f);
      }
    }
  }
  return [...r];
}

/** `ramas.ts` y `app/electron/cli/pa/ramas.ts` son el mismo: coincide el final, entero por carpeta. */
export const mismoArchivo = (a: string, b: string): boolean => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);

export interface Vivo {
  id: string;
  enCola: boolean;
  tarea: string;
  rama: string;
  rutaTrabajo: string;
  base: string;
}

/** Con cuál de los vivos choca el pedido y por qué, o null. `rama` es la que va a seguir; `brief` el texto de `--brief-archivo`. */
export function repetidoDe(nuevo: { tarea: string; rama?: string; brief?: string }, vivos: Vivo[]): { vivo: Vivo; motivo: string } | null {
  if (nuevo.rama) {
    const v = vivos.find((x) => x.rama === nuevo.rama);
    if (v) return { vivo: v, motivo: `ya trabaja en la rama ${nuevo.rama}` };
  }
  const plano = (t: string) => palabras(t).join(" ");
  const brief = plano(nuevo.brief ?? "");
  const mios = punteros(nuevo.tarea);
  for (const v of vivos) {
    if ((brief && plano(v.tarea).startsWith(brief)) || mios.some((f) => punteros(v.tarea).some((g) => mismoArchivo(f, g))))
      return { vivo: v, motivo: "usa el mismo archivo de encargo" };
    if (casiIgual(nuevo.tarea, v.tarea)) return { vivo: v, motivo: "el encargo es casi igual" };
  }
  return null;
}

// ---------------------------------------------------------------- quién está vivo

/** Las corridas que escriben y siguen vivas o en cola en el proyecto (las `--leer` no pisan a nadie). */
export function vivosDe(pa: Pa, p: { slug: string; dir: string }): Vivo[] {
  const running = new Map<string, string>();
  for (const n of listar(pa.state, (x) => x === `${p.slug}.running` || (x.startsWith(`${p.slug}@`) && x.endsWith(".running")))) {
    const f = path.join(pa.state, n);
    if (runningVivo(f)) running.set(leerCampo(f, "id"), f);
  }
  const ids = new Set(running.keys());
  for (const n of listar(p.dir, (x) => x.endsWith(".pid"))) if (pidCorridaVivo(path.join(p.dir, n), pa.plat) !== null) ids.add(n.slice(0, -4));
  const r: Vivo[] = [];
  for (const id of [...ids].sort()) {
    const x = (e: string) => path.join(p.dir, `${id}.${e}`);
    if (!id || existsSync(x("leer")) || existsSync(x("listo")) || leerCampo(x("hilo"), "fin") || leerCampo(x("hilo"), "archivado")) continue;
    const run = running.get(id) ?? "";
    r.push({
      id,
      enCola: !run && !existsSync(x("puesto")),
      tarea: leerOriginal(p.dir, id) || pedidoDe(x("jefe")) || leerCampo(x("hilo"), "tarea") || leerCampo(run, "tarea"),
      rama: leerCampo(x("corrida"), "rama") || leerCampo(run, "rama"),
      rutaTrabajo: leerCampo(x("corrida"), "puesto") === "aca" ? "" : leerCampo(x("corrida"), "ruta_trabajo"),
      base: leerCampo(x("corrida"), "base"),
    });
  }
  return r;
}

/** La tarea de una corrida en cola: todavía no tiene `.hilo`, va en su `.jefe`. */
const pedidoDe = (jefe: string): string => (existsSync(jefe) ? leerCampo(jefe, "tarea") : "");

/** Lo que ya tocó en su worktree: lo sin commitear y los commits que son sólo suyos (no lo que trajo de un merge). */
async function tocados(pa: Pa, v: Vivo): Promise<string[]> {
  if (!v.rutaTrabajo || !v.rama || !v.base || !existsSync(v.rutaTrabajo)) return [];
  const g = async (args: string[]) => {
    // sin locks opcionales: es el worktree de otro y su `git commit` no tiene que chocar con este `status`
    const r = await git(["-C", v.rutaTrabajo, "-c", "core.quotePath=false", ...args], { env: { ...pa.env, GIT_OPTIONAL_LOCKS: "0" } });
    return r.codigo === 0 ? r.salida : "";
  };
  const [sueltos, commits] = await Promise.all([
    g(["status", "--porcelain", "--no-renames"]),
    g(["log", "--no-merges", "--no-renames", "--name-only", "--format=", `${v.base}..HEAD`, "--not", `--exclude=${v.rama}`, "--branches"]),
  ]);
  return [...sueltos.split("\n").map((l) => l.slice(3)), ...commits.split("\n")].filter((f) => f && !DE_TODOS.test(path.posix.basename(f)));
}

/** De los archivos que nombra el pedido, cuáles tiene otro vivo (porque los nombra o porque ya los tocó). */
export async function enComun(pa: Pa, ruta: string, tarea: string, vivos: Vivo[]): Promise<{ archivo: string; id: string }[]> {
  const mios = archivosDeEscritura(tarea, [ruta]);
  if (!mios.length) return [];
  const suyos = await Promise.all(vivos.map(async (v) => [...archivosDeEscritura(v.tarea, [ruta, v.rutaTrabajo]), ...(await tocados(pa, v))]));
  const r: { archivo: string; id: string }[] = [];
  for (const archivo of mios) vivos.forEach((v, i) => suyos[i]!.some((f) => mismoArchivo(archivo, f)) && r.push({ archivo, id: v.id }));
  return r;
}

const prendido = (pa: Pa) => new Modelos(pa.env, pa.io, pa.home, pa.plat).avisarRepetidos();

const listaDe = (c: { archivo: string; id: string }[]): string => {
  const porArchivo = new Map<string, string[]>();
  for (const x of c) porArchivo.set(x.archivo, [...(porArchivo.get(x.archivo) ?? []), x.id]);
  const l = [...porArchivo].map(([f, ids]) => `${f} (${ids.join(", ")})`);
  return l.slice(0, 8).join(", ") + (l.length > 8 ? ` y ${l.length - 8} más` : "");
};

// ---------------------------------------------------------------- lo que llama `orquesta.ts`

export interface Lanzando {
  proyecto: string;
  slug: string;
  dir: string;
  ruta: string;
  tarea: string;
  /** La corrida que se sigue (`--seguir`, `--seguir-con`, `--actualizar`), o "". */
  retoma: string;
  igual: boolean;
  briefArchivo?: string;
}

/** Antes de lanzar: 0 sigue (avisando los archivos en común), `REPETIDO` no lanza. */
export async function revisarSolapes(pa: Pa, l: Lanzando): Promise<number> {
  if (!prendido(pa)) return 0;
  const vivos = vivosDe(pa, l);
  if (!vivos.length) return 0;
  const corridaRetomada = l.retoma && l.retoma !== "-" ? path.join(l.dir, `${l.retoma}.corrida`) : "";
  const rama = corridaRetomada && existsSync(corridaRetomada) ? leerCampo(corridaRetomada, "rama") : "";
  let brief = "";
  if (l.briefArchivo) {
    try {
      brief = readFileSync(l.briefArchivo, "utf8");
    } catch {
      /* ya se leyó al parsear; sin él queda la comparación del texto */
    }
  }
  const choca = l.igual ? null : repetidoDe({ tarea: l.tarea, rama, brief }, vivos);
  if (choca) {
    const { vivo, motivo } = choca;
    pa.io.err(`pa: no lancé nada: repetido con la corrida ${vivo.id} (${vivo.enCola ? "en cola" : "corriendo"}): ${motivo}. Esperala con: pa --esperar '${l.proyecto}' --id ${vivo.id}. Para lanzarlo igual, agregá --igual.\n`);
    return REPETIDO;
  }
  const comunes = await enComun(pa, l.ruta, l.tarea, vivos);
  if (comunes.length) pa.io.err(`pa: ojo: otro ayudante tiene los mismos archivos: ${listaDe(comunes)}. Lanzo igual.\n`);
  return 0;
}

/** Al arrancar: qué archivos de su encargo tiene un ayudante anterior, para pegárselo al encargo y anotar `solapa=` en el `.hilo`. */
export async function avisoDeSolape(pa: Pa, p: { slug: string; dir: string; ruta: string }, ts: string, tarea: string): Promise<{ texto: string; solapa: string }> {
  const nada = { texto: "", solapa: "" };
  if (!prendido(pa)) return nada;
  const anteriores = vivosDe(pa, p).filter((v) => v.id !== ts && v.id < ts);
  const comunes = anteriores.length ? await enComun(pa, p.ruta, tarea, anteriores) : [];
  if (!comunes.length) return nada;
  return {
    texto: `\n\nAVISO DEL ORQUESTADOR: otros ayudantes vivos, cada uno en su rama, tienen estos archivos de tu encargo (entre paréntesis, su corrida): ${listaDe(comunes)}. Cambiá ahí sólo lo necesario y nombralos en tu RESULTADO.`,
    solapa: [...new Set(comunes.map((x) => x.id))].join(" "),
  };
}

/** El grupo de PostToolUse de `pisada.mjs`, para los workers que escriben. Vacío si está apagado o el motor no lo trae. */
export function hookPisada(pa: Pa, carpeta: string, hb: string, o: OpcionesComando = {}): { matcher: string; hooks: { type: "command"; command: string; timeout: number }[] }[] {
  if (!existsSync(path.join(carpeta, "pisada.mjs")) || !prendido(pa)) return [];
  return [{ matcher: "Edit|MultiEdit|Write|NotebookEdit", hooks: [{ type: "command", command: `${comandoHook("pisada", "mjs", carpeta, o)} ${hb}`, timeout: 10 }] }];
}
