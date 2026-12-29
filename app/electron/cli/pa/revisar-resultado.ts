// El bloque RESULTADO de un worker, revisado con código (idea 71, 2026-12-21): qué partes faltan, si VERIFICACION trae salida pegada y si
// ARCHIVOS dice lo mismo que git. Sale una línea «revisado por pa: …» al lado de «verificado por pa: …» y sólo si hay algo que decir: el
// líder no tiene que releer para darse cuenta. ARCHIVOS es prosa (carpetas de título, llaves, nombres sin extensión, «y 12 más»), así que
// ante la duda se calla: un aviso de más enseña a no leerlo.
import { realpathSync } from "node:fs";
import { git } from "../base/git.ts";
import { desdePropio } from "./base-rama.ts";
import type { Pa } from "./entorno.ts";
import { VAR_CORRIDA } from "./procesos-corrida.ts";
import { verificacionDe, verificadoDe } from "./resultado-lanzar.ts";

/** Cómo empieza la línea (la busca el aviso al líder: electron/avisos-worker.ts). */
export const REVISADO = "revisado por pa: ";
/** Cuántos archivos se nombran de cada lado; el resto va contado. */
const NOMBRES = 3;

const PARTES: readonly (readonly [string, string])[] = [
  ["RESULTADO", "RESULTADO"], ["ARCHIVOS", "ARCHIVOS"], ["VERIFICACION", "VERIFICACI[OÓ]N"], ["DECISION", "DECISI[OÓ]N"], ["SIGUE", "SIGUE"], ["FRENÓ", "FREN[OÓ]"],
];
const encabezado = (re: string) => new RegExp(`^[*#> \\t-]*(?:${re})[*]*(?:[ \\t]*\\([^)]*\\))?:[*]*`, "i"); // «ARCHIVOS (4 commits):» también
const OTRO = encabezado("RESULTADO|ARCHIVOS|VERIFICACI[OÓ]N|DECISI[OÓ]N|SIGUE|FREN[OÓ]|HALLAZGO|FALTA|CAMBIO|PROBAR|PREGUNTA");

/** Las partes del contrato que el bloque no trae. */
export function partesQueFaltan(resultado: string): string[] {
  const lineas = resultado.normalize("NFC").split(/\r?\n/);
  return PARTES.filter(([, re]) => !lineas.some((l) => encabezado(re).test(l))).map(([nombre]) => nombre);
}

/** ¿VERIFICACION dice qué corrió pero no pega nada de lo que salió? «ninguna» no cuenta: eso ya está dicho. */
export function sinSalidaPegada(resultado: string): boolean {
  if (!verificadoDe(resultado)) return false;
  let enBloque = false;
  let sueltas = 0;
  for (const l of verificacionDe(resultado).split(/\r?\n/)) {
    const t = l.trim();
    if (t.startsWith("```")) enBloque = !enBloque;
    else if (!t) continue;
    else if (enBloque ? !t.startsWith("$ ") : /→|->|=>|«/.test(t)) return false; // «`npm test` → # pass 12», todo en un renglón
    else if (!enBloque && ++sueltas > 1) return false;
  }
  return true;
}

// ---------------------------------------------------------------- lo que ARCHIVOS nombra

interface Nombrado {
  texto: string;
  /** Tiene pinta de archivo y nadie dice que no se tocó: si la rama no lo tiene, se avisa. Si no, sólo sirve para cubrir. */
  seguro: boolean;
}

function seccionArchivos(resultado: string): string {
  const r: string[] = [];
  let en = false;
  for (const l of resultado.normalize("NFC").split(/\r?\n/)) {
    if (OTRO.test(l)) {
      if (en) break;
      en = encabezado("ARCHIVOS").test(l);
      if (en) r.push(l.replace(encabezado("ARCHIVOS"), ""));
    } else if (en) r.push(l);
  }
  return r.join("\n");
}

/** `a/{b,c}.ts` → `a/b.ts`, `a/c.ts`. */
function sinLlaves(s: string): string[] {
  const m = /^(.*?)\{([^{}]*)\}(.*)$/.exec(s);
  return m ? m[2]!.split(",").flatMap((x) => sinLlaves(m[1]! + x.trim() + m[3]!)) : [s];
}

const CON_EXTENSION = /(?:^|\/)[^/]*[^/.][^/]*\.[a-z]\w{0,9}$|(?:^|\/)\.[a-z][\w.-]+$/i;
const NO_ES_ARCHIVO = /^(?:node|next|vue|three|nuxt|express|discord)\.js$|:\/\/|\.\.|^[~$]|^@|^\.(?:test|spec|d)\.\w+$/i;
/** Un renglón con rutas de afuera del worktree («y `medir.mjs` en `~/.cache/x/`»): un nombre suelto ahí puede ser de esa carpeta. */
const DE_AFUERA = /(?:^|[\s`(])(?:~|\/tmp|\/home)\//;
const NO_TOCADO = /\bno (?:se )?(?:lo |los |la |las )?(?:toqu|toc|cambi|modifi)|\bsin (?:tocar|cambi|commitear)|\b(?:sólo|solo) (?:lectura|leí)|\bunchanged\b|\bnot (?:touched|changed)/i;

function nombrados(seccion: string, raiz: string): Nombrado[] {
  const r: Nombrado[] = [];
  const base = raiz.replace(/\\/g, "/").replace(/\/$/, "");
  for (const linea of seccion.split("\n")) {
    const tocado = !NO_TOCADO.test(linea);
    const afuera = DE_AFUERA.test(base ? linea.replaceAll(base, "") : linea);
    const sumar = (crudo: string, entreComillas: boolean) => {
      for (let s of sinLlaves(crudo)) {
        s = s.replace(/\\/g, "/").replace(/:\d+(?:[-:]\d+)*$/, "").replace(/^\.\//, "");
        if (s.startsWith(`${base}/`)) s = s.slice(base.length + 1);
        if (!s || NO_ES_ARCHIVO.test(s) || /^(?:\/|[a-z]:\/)/i.test(s)) continue; // lo de afuera del worktree no es de la rama
        const archivo = CON_EXTENSION.test(s);
        if (archivo || entreComillas || s.includes("/")) r.push({ texto: s, seguro: archivo && tocado && !(afuera && !s.includes("/")) });
      }
    };
    const resto = linea.replace(/`([^`]+)`/g, (_, x: string) => {
      const t = x.trim();
      if (!/\s/.test(t) || /^[^\s{}]*\{[^{}]*\}\S*$/.test(t)) sumar(t, true);
      return " ";
    });
    for (const m of resto.matchAll(/[\p{L}\p{N}_@.~$:/\\*+-]*(?:\{[^{}]*\}[\p{L}\p{N}_@.~/\\*+-]*)?/gu)) {
      const t = m[0].replace(/^[*:+-]+(?=[\p{L}\p{N}_.])|[.:*]+$/gu, "");
      if (t) sumar(t, false);
    }
  }
  return r;
}

/** ¿`tocado` (ruta desde la raíz) es lo que nombra `n`? Vale el final de la ruta: «En `app/src/`: `barra/X.tsx`». */
function esEse(n: string, tocado: string): boolean {
  if (n.includes("*")) {
    const re = n.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    return new RegExp(`(?:^|/)${re}$`).test(tocado);
  }
  if (tocado === n || tocado.endsWith(`/${n}`) || n.endsWith(`/${tocado}`)) return true;
  // sin extensión: `limpieza-pa` por tests/limpieza-pa.test.ts
  if (CON_EXTENSION.test(n) || n.endsWith("/")) return false;
  const pelado = tocado.replace(/(?<=[^/])\.[^/]*$/, "");
  return pelado === n || pelado.endsWith(`/${n}`);
}

/** La lista dice de sí misma que no está entera (o cuenta en vez de nombrar): lo que falte no es un descuido. */
const ABIERTA =
  /principales|lista completa|en total|entre otr[oa]s|\betc\b|además|cherry|\.{3}|…|diff --stat|\bresto\b|\bmás l[oa]s\b|\by (?:otr[oa]s )?\d+\b|\b\d+ (?:más|archivos|pruebas|tests)\b|\band \d+\b|\bmore\b/iu;

export interface Tocados {
  /** Todo lo que la rama cambió, commiteado o no. */
  rama: string[];
  /** Lo que commiteó esta corrida (no lo que trajo de otra rama ni lo de una corrida anterior). */
  corrida: string[];
}

/** Los archivos que ARCHIVOS nombra y la rama no tocó, y los que la corrida tocó y no nombra. */
export function cotejarArchivos(resultado: string, t: Tocados, raiz = ""): { sobran: string[]; faltan: string[] } {
  const seccion = seccionArchivos(resultado);
  if (!seccion.trim()) return { sobran: [], faltan: [] };
  const nombres = nombrados(seccion, raiz);
  const todos = [...new Set([...t.rama, ...t.corrida])];
  const sobran = [...new Set(nombres.filter((n) => n.seguro && !todos.some((x) => esEse(n.texto, x))).map((n) => n.texto))];
  if (ABIERTA.test(seccion)) return { sobran, faltan: [] };
  const conNombre = new Set(todos.filter((x) => nombres.some((n) => esEse(n.texto, x))));
  // Una carpeta cubre lo que tiene adentro, salvo que sea el título de una lista («En `app/src/`: `a.ts`, `b.ts`»).
  const carpetas = nombres.map((n) => n.texto.replace(/\/+$/, "")).filter((c) => c && !CON_EXTENSION.test(c));
  const adentro = (c: string, x: string) => `/${x}`.includes(`/${c}/`);
  const enteras = carpetas.filter((c) => ![...conNombre].some((x) => adentro(c, x)));
  return { sobran, faltan: t.corrida.filter((x) => !conNombre.has(x) && !enteras.some((c) => adentro(c, x))) };
}

// ---------------------------------------------------------------- lo que dice git

/** Cuándo arrancó la corrida, por su id (`AAAAMMDD-HHMMSS-pid`, hora local), en segundos; 0 si no se sabe. */
function inicioDe(ts: string): number {
  const m = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)-/.exec(ts);
  if (!m) return 0;
  const [a, mes, d, h, min, s] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  return Math.floor(new Date(a, mes - 1, d, h, min, s).getTime() / 1000);
}

/**
 * Lo que tocó la rama del worktree `wt`, o null si no se puede saber. De la corrida son los commits escritos desde que arrancó: un cherry-pick
 * o un rebase conservan la fecha de autor, así que lo traído de otra rama no se le reclama.
 */
export async function tocadosDe(pa: Pick<Pa, "env">, wt: string): Promise<Tocados | null> {
  const g = async (repo: string, ...args: string[]): Promise<string | null> => {
    const r = await git(["-C", repo, "-c", "core.quotepath=off", ...args], { env: pa.env });
    return r.codigo === 0 ? r.salida : null;
  };
  const lineas = (s: string) => s.split(/\r?\n/).filter(Boolean);
  const principal = /^worktree (.+)$/m.exec((await g(wt, "worktree", "list", "--porcelain")) ?? "")?.[1]?.trim();
  if (!principal || realpathSync(principal) === realpathSync(wt)) return null;
  const main = (await g(principal, "rev-parse", "HEAD"))?.trim();
  const comun = main && (await g(wt, "merge-base", main, "HEAD"))?.trim();
  if (!comun) return null;
  // con --base, lo que ya traía esa rama no es de esta
  const actual = (await g(wt, "symbolic-ref", "-q", "HEAD"))?.trim() ?? "";
  const base = actual ? await desdePropio(wt, actual, comun, pa.env) : comun;
  const cambios = await g(wt, "diff", "--name-only", "--no-renames", base, "--");
  const nuevos = await g(wt, "ls-files", "--others", "--exclude-standard");
  const commits = await g(wt, "log", "--no-merges", "--no-renames", "--format=%x01%at", "--name-only", `${base}..HEAD`, `^${main}`);
  if (cambios === null || nuevos === null || commits === null) return null;
  const desde = inicioDe(pa.env[VAR_CORRIDA] ?? "");
  const rama = new Set([...lineas(cambios), ...lineas(nuevos)]);
  const corrida = new Set<string>();
  const enLaRama = new Set(lineas(cambios));
  for (const c of commits.split("\x01").slice(1)) {
    const [fecha = "0", ...archivos] = lineas(c);
    for (const f of archivos) {
      rama.add(f);
      if (Number(fecha) >= desde && enLaRama.has(f)) corrida.add(f); // lo que tocó y dejó como estaba no se le reclama
    }
  }
  return { rama: [...rama], corrida: [...corrida].sort() };
}

// ---------------------------------------------------------------- contarlo

const lista = (xs: string[]) => xs.slice(0, NOMBRES).join(", ") + (xs.length > NOMBRES ? ` y ${xs.length - NOMBRES} más` : "");

/** La línea «revisado por pa: …», o "" si el bloque está bien (o no se pudo mirar git). */
export async function revisarResultado(pa: Pick<Pa, "env">, wt: string, resultado: string): Promise<string> {
  const dichos: string[] = [];
  const faltan = partesQueFaltan(resultado);
  if (faltan.length) dichos.push(`${faltan.length > 1 ? "faltan" : "falta"} ${faltan.join(", ")}`);
  if (sinSalidaPegada(resultado)) dichos.push("VERIFICACION sin salida pegada");
  try {
    const t = await tocadosDe(pa, wt);
    if (t) {
      const c = cotejarArchivos(resultado, t, wt);
      if (c.sobran.length) dichos.push(`nombra y la rama no tocó: ${lista(c.sobran)}`);
      if (c.faltan.length) dichos.push(`tocó y no nombra: ${lista(c.faltan)}`);
    }
  } catch {
    /* sin git no hay con qué comparar: queda lo del bloque */
  }
  return dichos.length ? REVISADO + dichos.join(" · ") : "";
}
