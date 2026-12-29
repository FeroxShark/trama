// Repetir la verificación de una corrida: el comando sale de «Cómo verificar» del brief (nunca del texto del worker), la carpeta de lo que
// dice su VERIFICACION («desde `app/`»), y el aviso «verificado por pa: …» va al RESULTADO. Tres finales: ok, FALLA (rojo de verdad) y
// «no se pudo comprobar» (no existe el script, falta un programa, se venció el tiempo, el turno de pruebas estaba ocupado): eso no es una
// falla del worker.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { enPath } from "../base/buscar.ts";
import { correr, ejecutar } from "../base/proc.ts";
import { shellDe } from "../../procesos.ts";
import { caminoDe, plataformaActual, type Plataforma } from "../../rutas.ts";
import { motivoVedado } from "./comando-vedado.ts";
import type { Pa } from "./entorno.ts";
import { VAR_CORRIDA } from "./procesos-corrida.ts";
import { aislarEnv } from "./ramas.ts";
import { verificacionDe, verificadoDe } from "./resultado-lanzar.ts";
import { revisarResultado } from "./revisar-resultado.ts";

/** Cuántas líneas de la salida del verificador se le pasan al worker (y van al RESULTADO). */
export const LINEAS_VERIFICADOR = 80;
const MAX_CHARS = 12_000;
/**
 * Lo que más tarda una verificación repetida por pa (`PA_VERIFICAR_TOPE_S` lo cambia). `check:changed` de Trama tarda 4 a 5 min con la máquina
 * cargada (medido el 2026-12-22: 267 s); menos de 10, que es cuando un worker sin latido pasa por colgado.
 */
const TOPE_BRIEF_S = 9 * 60;
/**
 * El turno de pruebas pesadas (electron/turno.ts) sale 75 con este cartel si se cansa de esperar: no corrió nada. pa lo repite hasta
 * completar INTENTOS_TURNO, con una pausa en el medio (`PA_VERIFICAR_PAUSA_S`), todo dentro del mismo tope de una sola corrida: la guardia
 * ya espera 180 s por intento a un worker.
 */
const CARTEL_TURNO = /^turno: sigue ocupado; NO corrí nada/m;
const INTENTOS_TURNO = 3;
const PAUSA_TURNO_S = 20;
export const TURNO_OCUPADO = "el turno de pruebas estaba ocupado";
const CABECERA_BRIEF = /^[ \t*#>_-]*(objetivo|archivos|pasos|listo cuando|c[oó]mo verificar|no tocar)[*_]*:[*_]*[ \t]*(.*)$/i;
const COMANDO_COMUN = /^(?:bun|cargo|cd|cmake|ctest|dir|dotnet|echo|false|git|go|gradlew?|ls|make|mvnw?|node|npm|npx|pnpm|powershell|printf|pwsh|pytest|python[23]?|test|true|uv|yarn)$/i;
const COMANDO_EXTRA = /^(?:bash|sh|zsh|cmd|env|xargs|find|rm|rmdir|unlink|remove-item|rimraf|del-cli|shred|trash|trash-put|truncate|dd|mv|move-item|sed|rsync|bunx|pnpx|shx|cross-env|taskset|xvfb-run|fd|fdfind|trap|function|sudo|sudoedit|doas|pkexec|run0|su|ssh|scp|sftp|runas|gsudo|timeout|eval|if|for|while|until)$/i;
const COMANDO_WIN_BORRA = /^(?:del|erase|rd|move)$/i;
const MAX_HASH_BYTES = 50 * 1024 * 1024;
const MAX_CAMBIADOS_AVISO = 5;
const LOTE_HASH = 2000;

/** Cómo salió la verificación repetida. `noRepetible`: por qué pa no la pudo correr (ahí el código no dice nada del trabajo). */
export interface Verificado {
  rc: number;
  salida: string;
  noRepetible?: string;
  /** El turno de pruebas no se liberó: no corrió nada. No es un ok ni una falla, y la rama no puede entrar sola. */
  ocupado?: boolean;
  /** Lo que se cuenta de la devolución al worker (devolver.ts). */
  nota?: string;
  /** Archivos seguidos por git que desaparecieron o cambiaron al repetir la comprobación. */
  cambiados?: string[];
  cmd?: string;
  cwd?: string;
}

/** Las últimas `n` líneas de un texto (y no más de MAX_CHARS caracteres), sin líneas vacías al final. */
export function ultimasLineas(texto: string, n = LINEAS_VERIFICADOR): string {
  const ls = texto.replace(/\r/g, "").replace(/\s+$/, "").split("\n");
  let t = ls.slice(-n).join("\n");
  if (t.length > MAX_CHARS) t = `…${t.slice(-MAX_CHARS)}`;
  return t;
}

/** Las líneas de la sección «Cómo verificar» de un brief, sin su encabezado. */
function seccionVerificar(brief: string): string[] {
  const r: string[] = [];
  let en = false;
  for (const linea of brief.split(/\r?\n/)) {
    const cabecera = CABECERA_BRIEF.exec(linea);
    if (cabecera) {
      if (en) break;
      en = /^c[oó]mo verificar$/i.test(cabecera[1]!);
    }
    if (en) r.push(cabecera?.[2] ?? linea);
  }
  return r;
}

/** «npm test desde app/»: la carpeta es prosa, no argumentos (salvo que esté dentro de comillas). */
function sinCarpetaEnProsa(cmd: string): string {
  const m = /\s+\(?desde\s+\S/i.exec(cmd);
  if (!m) return cmd;
  const antes = cmd.slice(0, m.index);
  return (antes.match(/["']/g) ?? []).length % 2 ? cmd : antes;
}

/** Entre comillas invertidas, una palabra sin argumentos es prosa («usa `cmp`»), salvo que sola ya sea un chequeo. */
const CHEQUEO_SOLO = /^(?:(?:make|pytest|ctest|tox|nox|tsc|vitest|jest|gradlew|mvnw)|(?:\.{1,2}[/\\]|[/\\]|[a-z]:[/\\])(?:[^\s]*[/\\])?(?:[^\s/\\.]+|[^\s/\\]+\.(?:sh|py|cmd|bat|ps1|exe|mjs)))$/i;

/** Palabras sueltas que en un comando casi no aparecen: dos o más dicen que es una frase. */
const DE_FRASE = /^(?:y|o|que|el|la|los|las|de|del|en|con|para|por|sin|al|un|una|tiene|tienen|debe|deben)$/i;

/** ¿Lo que arranca como comando sigue como una frase? Se mira fuera de las comillas. */
function esProsa(cmd: string): boolean {
  const libre = cmd.replace(/"(?:\\.|[^"\\])*"|'[^']*'|`[^`]*`|\$\([^)]*\)/g, " _ ").replace(/(^|\s)#.*$/, "$1");
  const sueltas = libre.split(/\s+/);
  return (
    /\p{L}[,:]\s+\p{L}/u.test(libre) ||
    sueltas.some((p) => /[¿¡áéíóú]/i.test(p) && !/[/\\.=]/.test(p)) ||
    sueltas.filter((p) => DE_FRASE.test(p)).length > 1 ||
    sueltas.some((p, i) => p === "y" && COMANDO_COMUN.test(sueltas[i + 1] ?? ""))
  );
}

/** ¿El shell que lo va a correr lo puede leer? (`sh -n`: sólo lo parsea). En Windows no hay con qué preguntar. */
function seParsea(cmd: string, plat: Plataforma): boolean {
  if (plat === "win32" || process.platform === "win32") return true;
  const sh = shellDe("sh", cmd, process.env, plat);
  const r = spawnSync(sh.file, ["-n", ...sh.args], { stdio: "ignore", timeout: 5000, windowsHide: true });
  return r.status === 0 || r.status === null;
}

/**
 * Sólo toma comandos de «Cómo verificar», nunca de otra sección ni del RESULTADO del worker. El primero que pa puede correr; si ninguno puede,
 * el primero igual (quien lo corre lo frena con su motivo: comando-vedado.ts). Lo que no se lee como comando (una frase) no cuenta.
 */
export function comandoDelBrief(brief: string, existe = (_: string) => false, plat: Plataforma = plataformaActual()): string | null {
  let frenado: string | null = null;
  const sirve = (cmd: string, citado = false) => {
    const motivo = motivoVedado(cmd, plat);
    if (!motivo) return !esProsa(cmd) && seParsea(cmd, plat);
    // Una frase en prosa («Test manual: abrir la app y mirar…») no es un comando cortado.
    if (!citado && motivo.includes("el comando quedó cortado") && esProsa(cmd)) return false;
    // lo vedado y el hueco (`<los tuyos>`) se cuentan con su motivo; una frase que ni se parsea no cuenta como comando
    if (!motivo.startsWith("no puedo asegurar") || seParsea(cmd, plat)) frenado ??= cmd;
    return false;
  };
  const pareceComando = (linea: string, citado = false) => {
    const m = /^(?:[({!]\s*)*(?:[\w]+=(?:"[^"]*"|'[^']*'|[^\s]+)\s+)*(?:"([^"]+)"|'([^']+)'|([^\s;&|<>]+))(?=\s|[;&|<>]|$)/.exec(linea);
    const nombre = m?.[1] ?? m?.[2] ?? m?.[3];
    if (!nombre) return false;
    const limpio = nombre.replace(/^@+/, "").replace(/\/.*$/, "").replace(/['\\]/g, "");
    if (!citado && /^su$/i.test(limpio) && (esProsa(linea) || nombre === "Su")) return false;
    if (COMANDO_COMUN.test(nombre) || COMANDO_EXTRA.test(limpio) || /^(?:\.{1,2}[/\\]|[/\\]|[a-z]:[/\\])/i.test(nombre) || existe(nombre)) return true;
    if (COMANDO_WIN_BORRA.test(limpio)) return citado || (plat === "win32" && !esProsa(linea));
    return false;
  };
  for (const linea of seccionVerificar(brief)) {
    const cuerpo = linea.trim().replace(/^(?:[-*]|\d+[.)]|\$)\s+/, "");
    const citados = [...cuerpo.matchAll(/(?<!`)`([^`]+)`(?!`)/g)]
      .map((m) => m[1]!.trim())
      .filter((c) => (/\s/.test(c) || CHEQUEO_SOLO.test(c)) && pareceComando(c, true));
    // con un comando citado adentro, la línea es una frase («test manual: corré `npm test`»): vale el citado
    if (!citados.length && pareceComando(cuerpo)) {
      const cmd = sinCarpetaEnProsa(cuerpo).replace(/[,:]$/, "");
      if (sirve(cmd, false)) return cmd;
    }
    const citado = citados.find((c) => sirve(c, true));
    if (citado) return citado;
    // Un comando entre comillas invertidas que quedó cortado antes de cerrar (`corré \`npm test…`)
    if (!/```/.test(cuerpo) && (cuerpo.match(/`/g)?.length ?? 0) % 2 === 1) {
      const abierto = cuerpo.slice(cuerpo.lastIndexOf("`") + 1).trim();
      if (abierto && pareceComando(abierto, true)) frenado ??= `\`${abierto}`;
    }
  }
  return frenado;
}

/** El motivo de `motivoVedado` para un hueco (`<los tuyos>`): no hay comando que correr. */
const esHueco = (motivo: string) => motivo.startsWith("tiene un hueco");

/** ¿Lo que pa correría de «Cómo verificar» quedó con un hueco sin completar? El hueco, o "". También la plantilla sin llenar (`<comando…>`). */
export function huecoDelBrief(brief: string, plat: Plataforma = plataformaActual()): string {
  const cmd = comandoDelBrief(brief, undefined, plat);
  const motivo = cmd ? motivoVedado(cmd, plat) : "";
  if (cmd) return esHueco(motivo) ? /<[^<>]*>/.exec(motivo)![0] : "";
  return seccionVerificar(brief).map((l) => /^\s*(?:[-*]\s+)?(<[^<>\s][^<>]*>)/.exec(l)?.[1]).find(Boolean) ?? "";
}

/** ¿«Cómo verificar» dice algo y nada se lee como comando? (El hueco sin completar tiene su propio aviso.) */
export function verificarSinComando(brief: string, existe?: (nombre: string) => boolean, plat: Plataforma = plataformaActual()): boolean {
  return seccionVerificar(brief).some((l) => l.trim()) && !comandoDelBrief(brief, existe, plat) && !huecoDelBrief(brief, plat);
}

// ---------------------------------------------------------------- la carpeta

const esCarpeta = (d: string) => statSync(d, { throwIfNoEntry: false })?.isDirectory() ?? false;
const esArchivo = (f: string) => statSync(f, { throwIfNoEntry: false })?.isFile() ?? false;

/** Lo que el comando necesita encontrar en su carpeta: `aca(dir)` lo mira ahí mismo; `arriba`, si también vale una carpeta de más arriba. */
interface Requisito {
  dice: string;
  aca: (dir: string) => boolean;
  arriba: boolean;
}

/** Los pedazos del primer comando de la línea (sin `VAR=x` ni lo que sigue a `&&`, `;` o `|`). */
function pedazos(cmd: string): string[] {
  const r: string[] = [];
  for (const m of cmd.matchAll(/&&|[;|]|(?:"[^"]*"|'[^']*'|[^\s"';|&])+/g)) {
    if (/^(?:&&|[;|])$/.test(m[0])) break;
    r.push(m[0].replace(/["']/g, ""));
  }
  while (r.length && /^\w+=/.test(r[0]!)) r.shift();
  return r;
}

function requisitoDe(cmd: string): Requisito | null {
  const [prog = "", ...args] = pedazos(cmd);
  const nombre = prog.replace(/^.*[/\\]/, "").replace(/\.(?:cmd|exe)$/i, "").toLowerCase();
  const libres = args.filter((a) => !a.startsWith("-"));
  const archivo = (f: string): Requisito => ({ dice: `el archivo «${f}»`, aca: (d) => esArchivo(path.join(d, f)), arriba: false });
  if (/^(?:npm|pnpm|yarn|bun)$/.test(nombre)) {
    if (args.some((a) => /^(?:--prefix|-C|--dir|--cwd|--workspaces?|-w)(?:=|$)/.test(a))) return null; // ya dice dónde
    const sub = libres[0] ?? "";
    const script = /^run(?:-script)?$/.test(sub) ? libres[1] : nombre !== "bun" && /^(?:t|tst|test)$/.test(sub) ? "test" : undefined;
    if (!script) return null;
    return {
      dice: `el script «${script}»`,
      arriba: true,
      aca: (d) => {
        try {
          return typeof (JSON.parse(readFileSync(path.join(d, "package.json"), "utf8")) as { scripts?: Record<string, unknown> }).scripts?.[script] === "string";
        } catch {
          return false;
        }
      },
    };
  }
  if (/^\.{1,2}[/\\]/.test(prog)) return archivo(prog);
  if (/^(?:node|python[23]?|sh|bash|pwsh)$/.test(nombre)) {
    const f = libres[0] ?? "";
    return /\.(?:[cm]?[jt]s|tsx|py|sh|ps1)$/i.test(f) && !path.isAbsolute(f) ? archivo(f) : null;
  }
  const marca = ({ cargo: "Cargo.toml", go: "go.mod", make: "Makefile" } as Record<string, string>)[nombre];
  return marca && !args.some((a) => /^(?:-C|--manifest-path|-f)/.test(a)) ? { ...archivo(marca), arriba: true } : null;
}

/** Las carpetas que un texto dice («desde `app/`», «cd app && …», «from app»), en orden. Es prosa: vale sólo la que existe. */
function carpetasDichas(texto: string): string[] {
  const r: string[] = [];
  const RE = /(?<![\p{L}\p{N}])(?:(?:desde|from|dentro de|en la carpeta|in the folder|cd)\s+(?:la\s+carpeta\s+|el\s+directorio\s+|the\s+)?["'`«]?([\w@.~:/\\-]+)|(?:en|in)\s+["'`«]?([\w@.~:/\\-]+[/\\])(?=["'`»\s.,;:)]|$))/giu;
  for (const m of texto.matchAll(RE)) r.push((m[1] ?? m[2])!.replace(/(?<=.)[.:]+$/, ""));
  return r;
}

const NO_BUSCAR = /^(?:\..*|node_modules|dist.*|target|build|vendor|__pycache__)$/;
const NIVELES = 3;

/**
 * Desde qué carpeta del worktree va el comando: la que dice el worker (o el brief), si ahí está lo que el comando necesita; si no, la raíz; si no,
 * la más cercana a la raíz que lo tenga. `motivo`: no hay ninguna, o hay varias igual de cerca y nadie dijo cuál.
 */
export function carpetaDelComando(cmd: string, raiz: string, textos: string[]): { cwd: string } | { motivo: string } {
  const base = realpathSync(raiz);
  if (/^cd\s/.test(cmd.trim())) return { cwd: raiz };
  const req = requisitoDe(cmd);
  const adentro = (d: string) => d === base || d.startsWith(base + path.sep);
  const vale = (d: string): boolean => {
    if (!req || req.aca(d)) return true;
    return req.arriba && d !== base && vale(path.dirname(d));
  };
  for (const dicha of textos.flatMap(carpetasDichas)) {
    const d = path.resolve(base, dicha);
    if (!esCarpeta(d)) continue;
    const real = realpathSync(d);
    if (adentro(real) && vale(real)) return { cwd: real };
  }
  if (!req || req.aca(base)) return { cwd: raiz };
  let nivel = [base];
  for (let n = 0; n < NIVELES; n++) {
    nivel = nivel.flatMap((d) => {
      try {
        return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !NO_BUSCAR.test(e.name)).map((e) => path.join(d, e.name));
      } catch {
        return [];
      }
    });
    const hay = nivel.filter((d) => req.aca(d));
    if (hay.length === 1) return { cwd: hay[0]! };
    if (hay.length) return { motivo: `hay varias carpetas con ${req.dice} (${hay.map((d) => path.relative(base, d).split(path.sep).join("/")).sort().slice(0, 4).join(", ")}) y no dice cuál` };
  }
  return { motivo: `no encontré ${req.dice}` };
}

// ---------------------------------------------------------------- red de seguridad en git

function huellaEnDisco(ruta: string): string {
  try {
    const st = lstatSync(ruta);
    if (st.isSymbolicLink()) return `lnk:${createHash("sha256").update(readlinkSync(ruta)).digest("hex")}`;
    if (st.isDirectory()) return "dir";
    if (st.size > MAX_HASH_BYTES) return `grande:${st.size}:${st.mtimeMs}`;
    return `sha:${createHash("sha256").update(readFileSync(ruta)).digest("hex")}`;
  } catch {
    return "falta";
  }
}

/** Cita una ruta en formato C si trae caracteres especiales para `git hash-object --stdin-paths`. */
function citarRutaGit(rel: string): string {
  if (!/["\\\n\r\t]/.test(rel)) return rel;
  return `"${rel.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")}"`;
}

/** Hash de objeto git de un enlace simbólico (`120000`), o null si no se puede leer. */
function oidEnlace(ruta: string, largoOid: number): string | null {
  try {
    const destino = readlinkSync(ruta, "buffer");
    const algo = largoOid === 64 ? "sha256" : "sha1";
    return createHash(algo).update(`blob ${destino.length}\0`).update(destino).digest("hex");
  } catch {
    return null;
  }
}

/** Corre git de sólo lectura respetando los filtros del repo (no pisa `core.autocrlf`). */
const gitLectura = (args: string[], o: { cwd: string; env: Record<string, string | undefined>; input?: string; timeoutMs?: number }) =>
  ejecutar("git", ["-c", "core.longpaths=true", "--no-optional-locks", ...args], o);

/** Foto de los archivos que git sigue (índice + huella real de lo modificado de verdad en el árbol). null si no hay git. */
async function fotoGit(cwd: string, env: Record<string, string | undefined>): Promise<{ top: string; archivos: Map<string, string> } | null> {
  try {
    const raiz = await gitLectura(["rev-parse", "--show-toplevel"], { cwd, env, timeoutMs: 5000 });
    if (raiz.codigo !== 0) return null;
    const top = raiz.salida.trim();
    if (!top) return null;
    const [lista, sucios] = await Promise.all([
      gitLectura(["ls-files", "-z", "--stage"], { cwd: top, env, timeoutMs: 10_000 }),
      gitLectura(["diff-files", "-z", "--raw", "--no-renames"], { cwd: top, env, timeoutMs: 10_000 }),
    ]);
    if (lista.codigo !== 0 || sucios.codigo !== 0) return null;
    const archivos = new Map<string, string>();
    for (const entrada of lista.salida.split("\0")) {
      if (!entrada) continue;
      const tab = entrada.indexOf("\t");
      if (tab < 0) continue;
      const rel = entrada.slice(tab + 1);
      const meta = entrada.slice(0, tab);
      const prev = archivos.get(rel);
      archivos.set(rel, prev ? `${prev}|${meta}` : `idx:${meta}`);
    }
    const partes = sucios.salida.split("\0");
    const candidatos: { rel: string; modo: string; oid: string }[] = [];
    for (let i = 0; i + 1 < partes.length; i += 2) {
      const cab = partes[i]!;
      const rel = partes[i + 1]!;
      if (!cab || !rel) continue;
      const m = /^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) ([A-Z])\d*$/.exec(cab);
      if (!m) {
        archivos.set(rel, huellaEnDisco(path.resolve(top, rel)));
        continue;
      }
      const [, modoViejo, modoNuevo, oidViejo, , estado] = m;
      const mismoIndice = estado === "M" && modoViejo === modoNuevo && archivos.get(rel) === `idx:${modoViejo} ${oidViejo} 0`;
      if (mismoIndice && (modoNuevo === "100644" || modoNuevo === "100755")) {
        candidatos.push({ rel, modo: modoNuevo, oid: oidViejo! });
        continue;
      }
      if (mismoIndice && modoNuevo === "120000") {
        if (oidEnlace(path.resolve(top, rel), oidViejo!.length) === oidViejo) continue;
      }
      archivos.set(rel, `${modoNuevo}:${huellaEnDisco(path.resolve(top, rel))}`);
    }
    for (let i = 0; i < candidatos.length; i += LOTE_HASH) {
      const lote = candidatos.slice(i, i + LOTE_HASH);
      const input = `${lote.map((c) => citarRutaGit(c.rel)).join("\n")}\n`;
      const res = await gitLectura(["hash-object", "--stdin-paths"], { cwd: top, env, input, timeoutMs: 10_000 });
      const hashes = res.codigo === 0 ? res.salida.trimEnd().split(/\r?\n/) : [];
      const valido = hashes.length === lote.length && hashes.every((h) => /^[0-9a-f]{40,64}$/.test(h));
      for (let k = 0; k < lote.length; k++) {
        const c = lote[k]!;
        if (valido && hashes[k] === c.oid) continue;
        archivos.set(c.rel, valido ? `${c.modo}:oid:${hashes[k]}` : `${c.modo}:${huellaEnDisco(path.resolve(top, c.rel))}`);
      }
    }
    return { top, archivos };
  } catch {
    return null;
  }
}

function cambiadosEntre(antes: Map<string, string>, despues: Map<string, string>): string[] {
  const r: string[] = [];
  for (const [f, h] of antes) {
    if (despues.get(f) !== h) r.push(f);
  }
  for (const f of despues.keys()) {
    if (!antes.has(f)) r.push(f);
  }
  return r.sort();
}

function avisoCambiados(archivos: string[]): string {
  const lista = archivos.slice(0, MAX_CAMBIADOS_AVISO).join(", ");
  const resto = archivos.length > MAX_CAMBIADOS_AVISO ? ` y ${archivos.length - MAX_CAMBIADOS_AVISO} más` : "";
  return `la comprobación cambió ${archivos.length} ${archivos.length === 1 ? "archivo" : "archivos"}: ${lista}${resto}`;
}

// ---------------------------------------------------------------- correrlo

/** Corre el comando verificador en `cwd` por el intérprete de la plataforma (sh en Linux; cmd.exe en Windows: nada de bash). */
export async function correrVerificador(pa: Pa, cmd: string, cwd: string, tope = Number(pa.env.PA_OBJETIVO_TOPE_S || "1800") * 1000): Promise<Verificado> {
  const veto = motivoVedado(cmd, pa.plat);
  if (veto) return { rc: 1, salida: "", noRepetible: veto };
  const antes = await fotoGit(cwd, pa.env);
  const fin = Date.now() + tope;
  const pausa = (Number(pa.env.PA_VERIFICAR_PAUSA_S) > 0 ? Number(pa.env.PA_VERIFICAR_PAUSA_S) : PAUSA_TURNO_S) * 1000;
  const turnoOcupado = (v: Verificado) => v.rc === 75 && CARTEL_TURNO.test(ultimasLineas(v.salida));
  let v = await correrUnaVez(pa, cmd, cwd, tope);
  for (let i = 1; turnoOcupado(v); i++) {
    const ocupado = { rc: 75, salida: v.salida, ocupado: true, noRepetible: TURNO_OCUPADO };
    if (i >= INTENTOS_TURNO || fin - Date.now() <= pausa) return ocupado;
    await new Promise((r) => setTimeout(r, pausa));
    v = await correrUnaVez(pa, cmd, cwd, Math.max(1, fin - Date.now()));
    // un reintento que se queda sin el tope que sobraba tampoco comprobó nada
    if (v.agotado) return ocupado;
  }
  const despues = antes ? await fotoGit(antes.top, pa.env) : null;
  const cambiados = antes && despues ? cambiadosEntre(antes.archivos, despues.archivos) : [];
  const { agotado: _, ...r } = v;
  return cambiados.length ? { ...r, cambiados } : r;
}

async function correrUnaVez(pa: Pa, cmd: string, cwd: string, tope: number): Promise<Verificado & { agotado?: boolean }> {
  const win = pa.plat === "win32";
  const r = await correr(win ? pa.env.ComSpec || "cmd.exe" : "/bin/sh", win ? ["/d", "/s", "/c", `"${cmd}"`] : ["-c", cmd], {
    cwd,
    env: { ...pa.env, PA_PAGO_OK: undefined },
    timeoutMs: tope,
    killAfterMs: 5000,
    plat: pa.plat,
    verbatim: win,
  });
  const extra = r.error ? `\n${r.error.message}` : r.agotado ? `\n(el verificador pasó el tope de ${Math.round(tope / 1000)} s y se cortó)` : "";
  const salida = `${r.salida}${r.errores}${extra}`;
  const noRepetible = r.error
    ? `no se pudo lanzar: ${r.error.message}`
    : r.agotado
      ? `pasó el tope de ${Math.round(tope / 1000)} s`
      : motivoPropio(r.codigo, salida);
  return { rc: r.codigo, salida, ...(noRepetible ? { noRepetible } : {}), ...(r.agotado ? { agotado: true } : {}) };
}

/** ¿El código distinto de 0 es porque el comando no se pudo correr, y no porque el chequeo dio mal? El motivo, o "". */
export function motivoPropio(rc: number, salida: string): string {
  if (rc === 0) return "";
  const cola = ultimasLineas(salida.replace(/\x1b\[[0-9;]*m/g, ""), 15);
  if (rc === 124) return "se venció el tiempo del propio comando";
  if (rc === 137 || rc === 143) return "lo cortaron a la mitad";
  if (/^npm (?:error|ERR!).*(?:enoent.*package\.json|package\.json.*ENOENT)/im.test(cola)) return "no hay un package.json en esa carpeta";
  const falta = /^npm (?:error|ERR!) Missing script: "?([^"\n]+?)"?$/im.exec(cola);
  if (falta) return `no existe el script «${falta[1]}»`;
  if (/^\S*sh: .*\bcd: |^(?:The system cannot find the path specified|El sistema no puede encontrar la ruta especificada)\.?\s*$/im.test(cola)) return "no existe la carpeta del comando";
  if (/code: 'MODULE_NOT_FOUND',\s*requireStack: \[\]/.test(cola)) return "no existe el archivo que corre";
  if (rc === 126 || rc === 127 || rc === 9009 || /is not recognized as an internal or external command|no se reconoce como un comando/i.test(cola)) {
    const linea = cola.split("\n").reverse().find((l) => /not found|no encontrad|not recognized|no se reconoce|denied|denegado/i.test(l));
    return `falta un programa${linea ? `: ${linea.trim().slice(0, 120)}` : ""}`;
  }
  return "";
}

/** Corre el comando del brief con un tope fijo y el entorno de pruebas de la integración. null = el brief no trae ninguno. */
export async function repetirVerificacion(pa: Pa, brief: string, raiz: string, resultado: string, guardia: string): Promise<Verificado | null> {
  const cam = caminoDe(pa.plat);
  const cmd = comandoDelBrief(brief, (nombre) => {
    const ruta = nombre.includes("/") || (pa.plat === "win32" && nombre.includes("\\"));
    return Boolean(enPath(ruta ? cam.resolve(raiz, nombre) : nombre, [], pa.env, pa.plat));
  }, pa.plat);
  if (!cmd) return null;
  const veto = motivoVedado(cmd, pa.plat);
  if (veto) return { rc: 1, salida: "", cmd, noRepetible: veto };
  let casa = "";
  try {
    const donde = carpetaDelComando(cmd, raiz, [verificacionDe(resultado), seccionVerificar(brief).join("\n")]);
    if ("motivo" in donde) return { rc: 1, salida: "", cmd, noRepetible: donde.motivo };
    if (pa.plat === "linux") casa = mkdtempSync(path.join(os.tmpdir(), "pa-verificar-"));
    const env = casa ? aislarEnv(pa.env, casa) : { ...pa.env };
    if (guardia) env.PA_GUARDIA = guardia;
    const tope = Number(pa.env.PA_VERIFICAR_TOPE_S) > 0 ? Number(pa.env.PA_VERIFICAR_TOPE_S) : TOPE_BRIEF_S;
    return { ...(await correrVerificador({ ...pa, env }, cmd, donde.cwd, tope * 1000)), cmd, cwd: donde.cwd };
  } catch (e) {
    return { rc: 1, salida: "", cmd, noRepetible: `no pude preparar la verificación: ${(e as Error).message}` };
  } finally {
    if (casa && existsSync(casa)) {
      try {
        rmSync(casa, { recursive: true, force: true });
      } catch {
        /* un resto temporal no frena el cierre */
      }
    }
  }
}

// ---------------------------------------------------------------- contarlo

/** La misma línea en dos corridas: sin color, sangría ni lo que tardó (`(12.3ms)`, `duration_ms 41`, `in 2.1s`). */
const comparable = (l: string) => l.replace(/\x1b\[[0-9;]*m/g, "").replace(/\d+(?:[.,]\d+)?\s?(?:ms|s|min)\b/g, "<t>").replace(/(duration_ms)\s+[\d.]+/g, "$1 <t>").trim();

/** El worker pega un recorte. Compara sus líneas en orden y tolera la sangría, el color, CRLF y las duraciones. */
export function avisoVerificacion(verificado: Verificado | null, resultado: string): string {
  if (!verificado) return "sin comando verificable";
  const { rc, salida, noRepetible, nota, cambiados } = verificado;
  const dicho = nota ? ` · ${nota}` : "";
  const cambio = cambiados?.length ? ` · ${avisoCambiados(cambiados)}` : "";
  if (noRepetible && esHueco(noRepetible)) return `sin comando verificable (${noRepetible})${dicho}`;
  if (noRepetible) return `verificado por pa: no se pudo comprobar (${noRepetible.replace(/\s+/g, " ")})${dicho}${cambio}`;
  const lineas = (s: string) => s.split(/\r?\n/).map(comparable).filter(Boolean);
  const reales = lineas(salida);
  const evidencia = verificadoDe(resultado) ? lineas(verificacionDe(resultado)).filter((l) => !l.startsWith("```")).slice(1) : [];
  let desde = 0;
  const coincide = evidencia.every((linea) => {
    const i = reales.indexOf(linea, desde);
    desde = i + 1;
    return i >= 0;
  });
  const cotejo = evidencia.length === 0 ? "sin salida reportada para comparar" : coincide ? "coincide con VERIFICACION" : rc === 0 ? "" : "no coincide con VERIFICACION";
  const estado = rc === 0 ? "ok (rc 0)" : `FALLA rc ${rc}`;
  const ultimas = rc === 0 ? "" : (ultimasLineas(salida, 3) || "(sin salida)").split("\n").map((l) => `\n    │ ${l}`).join("");
  // En verde, una salida que no pega con lo reportado no dice nada (pasa en casi todas las corridas): no se cuenta.
  return `verificado por pa: ${estado}${dicho}${cotejo && ` · ${cotejo}`}${cambio}${ultimas}`;
}

/** Lo que ya se repitió antes de cerrar (devolver.ts), por corrida: el cierre lo cuenta sin correrlo de nuevo. */
const hechas = new Map<string, Verificado | null>();
export const anotarVerificacion = (ts: string, v: Verificado | null): void => void hechas.set(ts, v);

/** El aviso del cierre de una corrida: con lo que ya se repitió, o repitiéndolo ahora; y, si hay algo que decir, lo que no cierra del bloque. */
export async function verificarBrief(pa: Pa, brief: string, cwd: string, resultado: string, guardia: string, alVerificar?: (v: Verificado | null) => unknown): Promise<string> {
  const ts = pa.env[VAR_CORRIDA] ?? "";
  // Antes de repetir nada: el comando puede dejar archivos en el worktree.
  const revisado = await revisarResultado(pa, cwd, resultado);
  let v: Verificado | null;
  if (ts && hechas.has(ts)) {
    v = hechas.get(ts)!;
    hechas.delete(ts);
  } else v = await repetirVerificacion(pa, brief, cwd, resultado, guardia);
  await alVerificar?.(v);
  return [avisoVerificacion(v, resultado), revisado].filter(Boolean).join("\n");
}
