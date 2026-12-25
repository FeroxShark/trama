// Rescate de sucios huérfanos: lo que quedó sin commitear en un puesto sólo se commitea en la rama donde estaba si todavía es de esa
// rama. Si su dueña ya fue superada (OTRA corrida commiteó después en esa rama: lo sucio es más viejo que la punta) o no se sabe de
// quién es (el puesto estaba en una rama que no es de pa), commitearlo metería archivos viejos encima del trabajo bueno (pasó el
// 2026-11-10: «pa: huérfano de …» deshizo parte de un arreglo). En ese caso se guarda como parche en
// `<estado>/<proy>/rescates/<fecha>-<rama>.patch`, con el parche y su anotación ya en el disco el puesto queda limpio, se avisa por stderr y la rama de la corrida que lo dejó no se
// integra (86) hasta que eso entre o alguien diga que no hace falta. Si algo de eso no se pudo, no se toca nada y no se arranca (87).
import { createHash } from "node:crypto";
import { closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { claveRuta } from "../../proyectos-auto.ts";
import type { Plataforma } from "../../rutas.ts";
import { parsearWorktrees } from "../base/git.ts";
import { hiloPoner, leerCampo } from "./corridas.ts";
import { SOLO_HERRAMIENTA } from "./dirs-build.ts";
import { esArchivoSecreto, EXT_CODIGO, secretoEn } from "./motores/privacidad.ts";

/** Un `git -C <puesto> …` ya atado al puesto y al entorno (`extra` se le suma). */
export type GitDe = (args: string[], extra?: Record<string, string>) => Promise<{ codigo: number; salida: string }>;

/** `abc/def` → `abc-def`, para usarlo en un nombre de archivo. */
const aNombre = (rama: string) => rama.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "sin-rama";

/** La hora local `AAAAMMDD-HHMMSS`. */
const marca = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/** Una corrida anotada en `<estado>/<proy>`: en qué carpeta trabajó, en qué rama y desde cuándo (epoch s). */
type Anotada = { id: string; rama: string; ruta: string; inicio: number };

/** El inicio de una corrida: el del `.hilo` o, sin él, la hora local que lleva en el id. */
function inicioDe(dir: string, id: string): number {
  const n = Number(leerCampo(path.join(dir, `${id}.hilo`), "inicio"));
  if (n > 0) return n;
  const m = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/.exec(id);
  return m ? Math.floor(new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!).getTime() / 1000) : 0;
}

/** Las corridas que cumplen `cual`, de la más vieja a la más nueva. */
function anotadas(dir: string, cual: (c: { rama: string; ruta: string }) => boolean): Anotada[] {
  let ns: string[];
  try {
    ns = readdirSync(dir).filter((n) => n.endsWith(".corrida"));
  } catch {
    return [];
  }
  const r: Anotada[] = [];
  for (const n of ns) {
    const f = path.join(dir, n);
    const c = { rama: leerCampo(f, "rama"), ruta: leerCampo(f, "ruta_trabajo") };
    if (!c.rama || !cual(c)) continue;
    const id = n.slice(0, -".corrida".length);
    r.push({ id, ...c, inicio: inicioDe(dir, id) });
  }
  return r.sort((x, y) => x.inicio - y.inicio || (x.id < y.id ? -1 : 1));
}

/**
 * ¿Lo sucio es de antes que la punta de la rama, y la punta es de OTRA corrida que la que lo dejó (`dueña`)? Que un archivo sea más
 * viejo que el último commit no alcanza: una corrida que toca dos y commitea uno deja justo eso, y es trabajo suyo que falta. De quién
 * es la punta: la última corrida de esa rama que había arrancado cuando se hizo. Si algo no se sabe, no está superado.
 */
async function sucioSuperado(o: { git: GitDe; wt: string; rama: string; dir: string; fuera: string[]; dueña: Anotada | null }): Promise<boolean> {
  const r = await o.git(["log", "-1", "--format=%ct", "HEAD"]);
  const punta = Number(r.salida.trim());
  if (r.codigo !== 0 || !punta) return false;
  const autora = anotadas(o.dir, (c) => c.rama === o.rama).filter((c) => c.inicio <= punta).at(-1);
  if (!autora || autora.id === o.dueña?.id) return false;
  const st = await o.git(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--", ".", ...o.fuera]);
  if (st.codigo !== 0) return false;
  let vistos = 0;
  for (const l of st.salida.split("\0")) {
    if (!l || l.slice(0, 2).includes("D")) continue; // un borrado no tiene hora
    try {
      if (Math.floor(statSync(path.join(o.wt, l.slice(3))).mtimeMs / 1000) >= punta) return false;
    } catch {
      return false; // no se pudo mirar (en Linux, un nombre que no es UTF-8)
    }
    vistos++;
  }
  return vistos > 0;
}

/** ¿La rama es de pa (`pa/<slug>/…`)? Un puesto parado en `main` o en una rama ajena no tiene dueño conocido. */
export const esRamaDePa = (rama: string, slug: string) => rama.startsWith(`pa/${slug}/`);

/** Lo que hace falta para que el parche salga igual diga lo que diga la configuración de git de la persona. */
const DIFF = ["diff", "--binary", "--full-index", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/"];

/** El primer nombre libre `<fecha>-<rama><ext>`. */
function destinoLibre(carpeta: string, rama: string, ext = ".patch"): string {
  const base = path.join(carpeta, `${marca()}-${aNombre(rama)}`);
  let d = `${base}${ext}`;
  for (let i = 2; existsSync(d); i++) d = `${base}-${i}${ext}`;
  return d;
}

/** Borra lo que quedó a medias; si no se puede, no tapa el error que lo trajo acá. */
function tirar(...archivos: string[]): void {
  for (const f of archivos) {
    try {
      if (f) rmSync(f, { force: true });
    } catch {
      /* la carpeta no es una carpeta, o es de sólo lectura */
    }
  }
}

/** Baja al disco esos archivos y, en Linux, las carpetas que los nombran (Windows no deja abrir una carpeta). Tira si no se pudo. */
export function bajarAlDisco(archivos: readonly string[], plat: Plataforma): void {
  const uno = (ruta: string, modo: string) => {
    const fd = openSync(ruta, modo);
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  };
  for (const f of archivos) uno(f, "r+"); // en Windows, sin permiso de escritura no se puede
  if (plat === "win32") return;
  for (const c of new Set(archivos.flatMap((f) => [path.dirname(f), path.dirname(path.dirname(f))]))) uno(c, "r");
}

// ---------------------------------------------------------------- lo que quedó guardado, y de quién es

/** Entre las rutas de un mismo `rescate=` (una corrida puede dejar más de uno). */
const SEP = "\t";
const rescatesDe = (dir: string, id: string) => leerCampo(path.join(dir, `${id}.hilo`), "rescate").split(SEP).filter(Boolean);

/** Suma el parche a los que ya tenía esa corrida. Tira si no quedó escrito (disco lleno): `hiloPoner` se lo calla. */
async function anotarRescate(dir: string, id: string, parche: string): Promise<void> {
  await hiloPoner(dir, id, "rescate", [...rescatesDe(dir, id), parche].join(SEP));
  if (!rescatesDe(dir, id).includes(parche)) throw new Error(`no pude anotarlo en la corrida ${id}`);
}

const EXT_SUELTO = ".suelto";
/** Algo guardado que no es de ninguna corrida conocida: `<guardado>.suelto` al lado, para que `--ramas` lo muestre. */
function anotarSuelto(guardado: string, rama: string): string {
  const f = `${guardado}${EXT_SUELTO}`;
  writeFileSync(f, `rama=${rama}\n`);
  if (leerCampo(f, "rama") !== rama) throw new Error("no pude anotarlo");
  return f;
}

/** Lo guardado aparte sin dueña que todavía está. Deja de salir cuando alguien borra lo guardado o su `.suelto`. */
export function rescatesSueltos(dir: string): { guardado: string; rama: string }[] {
  const c = path.join(dir, "rescates");
  let ns: string[];
  try {
    ns = readdirSync(c).filter((n) => n.endsWith(EXT_SUELTO));
  } catch {
    return [];
  }
  return ns
    .sort()
    .map((n) => ({ guardado: path.join(c, n.slice(0, -EXT_SUELTO.length)), rama: leerCampo(path.join(c, n), "rama") }))
    .filter((x) => existsSync(x.guardado));
}

/**
 * Las carpetas que pueden ser trabajo y pasaron el tope (dirs-build.ts): se mudan enteras a `rescates/`, sin borrarlas ni commitearlas, y se
 * avisa. false si alguna no se pudo mudar: el puesto queda como estaba y no se arranca encima.
 */
export function apartarGrandes(o: { wt: string; rama: string; dir: string; rels: readonly string[]; err: (s: string) => void }): boolean {
  const carpeta = path.join(o.dir, "rescates");
  for (const rel of o.rels) {
    const destino = destinoLibre(carpeta, `${o.rama}-${rel}`, "");
    let nota = "";
    try {
      mkdirSync(carpeta, { recursive: true });
      nota = `${destino}${EXT_SUELTO}`;
      anotarSuelto(destino, o.rama);
      renameSync(path.join(o.wt, rel), destino);
    } catch (e) {
      tirar(nota);
      o.err(`pa: ${path.basename(o.wt)} tiene '${rel}' sin commitear, muy grande para saber si es código o lo armó una herramienta, y no la pude guardar aparte (${(e as Error).message}). No la toco: movela o agregala al .gitignore.\n`);
      return false;
    }
    o.err(`pa: ${path.basename(o.wt)} tenía '${rel}' sin commitear, muy grande para saber si es código o lo armó una herramienta: no la commiteo ni la borro, quedó en ${destino}. Si la arma una herramienta, agregala al .gitignore.\n`);
  }
  return true;
}

// ---------------------------------------------------------------- archivos de claves

/** ¿Es un archivo de claves? Uno de código con ese nombre (`secrets.ts`) lo es sólo si adentro hay algo con pinta de clave. */
function esDeClaves(wt: string, rel: string): boolean {
  if (!esArchivoSecreto(rel)) return false;
  if (!EXT_CODIGO.test(rel) || !/^(secrets|credentials)/.test(path.posix.basename(rel))) return true;
  try {
    return /clave|token/.test(secretoEn(readFileSync(path.join(wt, rel), "utf8")));
  } catch {
    return true;
  }
}

/** Lo que git todavía no conoce de `wt`, archivo por archivo: nuevos sin ignorar o recién sumados al índice. null si git no contesta. */
async function nuevosDe(git: GitDe): Promise<string[] | null> {
  const r = await git(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]);
  return r.codigo === 0 ? r.salida.split("\0").filter((l) => /^(\?\?|A)/.test(l)).map((l) => l.slice(3)) : null;
}

/** Los archivos de claves nuevos de `wt`: no van en ningún commit que haga `pa` por su cuenta. null si no se pudo mirar. */
export async function clavesNuevas(git: GitDe, wt: string): Promise<string[] | null> {
  return (await nuevosDe(git))?.filter((r) => esDeClaves(wt, r)) ?? null;
}

export const avisoClaves = (claves: readonly string[], donde: string) =>
  `pa: OJO: ${claves.join(", ")} parece${claves.length > 1 ? "n" : ""} de claves y git no l${claves.length > 1 ? "os" : "o"} ignora: no lo commiteo, queda en ${donde}. Agregalo al .gitignore.\n`;

/** De esas rutas de `git status` (una carpeta nueva termina en `/`), las que tiene sentido pedir que alguien commitee. */
export async function commiteables(git: GitDe, wt: string, rutas: readonly string[]): Promise<string[]> {
  const nuevos = await nuevosDe(git);
  if (!nuevos) return [...rutas];
  const no = new Set(nuevos.filter((r) => r.endsWith(".pyc") || r.split("/").some((s) => SOLO_HERRAMIENTA.has(s)) || esDeClaves(wt, r)));
  const conocidas = new Set(nuevos);
  return rutas.filter((r) => (r.endsWith("/") ? nuevos.some((n) => n.startsWith(r) && !no.has(n)) || !nuevos.some((n) => n.startsWith(r)) : !conocidas.has(r) || !no.has(r)));
}

// ---------------------------------------------------------------- el rescate

/**
 * Si lo sucio no es de la rama actual, lo guarda como parche (incluye los archivos nuevos y los binarios), lo anota en el `.hilo` de la
 * corrida que lo dejó (`rescate=`: con eso `--integrar` frena) o, sin dueña, al lado del parche; con todo en el disco deja el puesto limpio
 * (sin tocar `excluidos`: los dirs de build y los archivos de claves) y avisa. Devuelve la ruta del parche, null si hay que commitearlo como
 * siempre, o false si no se pudo guardar: ahí no tocó nada y no se puede usar el puesto.
 */
export async function rescatarSiAjeno(o: {
  git: GitDe;
  wt: string;
  rama: string;
  slug: string;
  /** `<estado>/<proy>`. */
  dir: string;
  excluidos: string[];
  plat: Plataforma;
  err: (s: string) => void;
  /** `bajarAlDisco`, inyectable. */
  alDisco?: typeof bajarAlDisco;
}): Promise<string | null | false> {
  const ajena = !esRamaDePa(o.rama, o.slug);
  const fuera = o.excluidos.map((r) => `:(exclude,literal)${r}`);
  // La última que trabajó en este puesto: cada una arranca con el puesto limpio, así que lo que hay es de ella.
  const aca = claveRuta(o.wt, o.plat);
  const dueña = anotadas(o.dir, (c) => (ajena || c.rama === o.rama) && c.ruta !== "" && claveRuta(c.ruta, o.plat) === aca).at(-1) ?? null;
  if (!ajena && !(await sucioSuperado({ ...o, fuera, dueña }))) return null;
  // Sólo quedaba lo excluido: no hay nada que guardar.
  const queda = await o.git(["status", "--porcelain", "--", ".", ...fuera]);
  if (queda.codigo === 0 && !queda.salida.trim()) return null;
  const carpeta = path.join(o.dir, "rescates");
  const destino = destinoLibre(carpeta, o.rama);
  const tmp = mkdtempSync(path.join(os.tmpdir(), "pa-rescate-"));
  let nota = "";
  try {
    mkdirSync(carpeta, { recursive: true });
    // En una copia del índice: si algo falla, el del puesto está como lo dejó el worker.
    const indice = path.join(tmp, "indice");
    const suyo = await o.git(["rev-parse", "--git-path", "index"]);
    if (suyo.codigo !== 0) throw new Error("git no dice dónde está el índice");
    copyFileSync(path.resolve(o.wt, suyo.salida.replace(/\r?\n$/, "")), indice);
    const env = { GIT_INDEX_FILE: indice };
    // Los archivos nuevos entran en el diff; si esto falla no entrarían, y la limpieza de abajo se los llevaría.
    if ((await o.git(["add", "-N", "--", ".", ...fuera], env)).codigo !== 0) throw new Error("no pude sumar los archivos nuevos");
    // Lo escribe git: pasarlo por texto cambia los bytes que no son UTF-8 (un archivo en latin1).
    const d = await o.git([...DIFF, `--output=${destino}`, "HEAD", "--", ".", ...fuera], env);
    // Antes de limpiar: el parche, al revés, tiene que calzar justo con lo que hay en el puesto.
    const ok = d.codigo === 0 && statSync(destino).size > 0 && (await o.git(["apply", "--check", "-R", "--whitespace=nowarn", destino], env)).codigo === 0;
    if (!ok) throw new Error("el parche no quedó bien");
    if (!dueña) nota = `${destino}${EXT_SUELTO}`;
    const anotado = dueña ? path.join(o.dir, `${dueña.id}.hilo`) : anotarSuelto(destino, o.rama);
    if (dueña) await anotarRescate(o.dir, dueña.id, destino);
    // Un corte de luz después de limpiar no puede dejar el parche en cero ni sin quién lo recuerde.
    (o.alDisco ?? bajarAlDisco)([destino, anotado], o.plat);
  } catch (e) {
    if (dueña && rescatesDe(o.dir, dueña.id).includes(destino)) await hiloPoner(o.dir, dueña.id, "rescate", rescatesDe(o.dir, dueña.id).filter((p) => p !== destino).join(SEP));
    tirar(destino, nota);
    o.err(`pa: ${path.basename(o.wt)} tiene en '${o.rama}' cambios sin commitear que no son de esa rama, y no los pude guardar aparte (${(e as Error).message}). No toqué nada.\n`);
    return false;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  await o.git(["reset", "-q"]); // lo excluido que estaba en el índice (`git add .env`) deja de estarlo: el --hard lo borraría
  await o.git(["reset", "-q", "--hard", "HEAD"]);
  await o.git(["clean", "-fdq", "--", ".", ...fuera]);
  o.err(
    (ajena
      ? `pa: el worktree ${path.basename(o.wt)} estaba en '${o.rama}' (no es una rama de pa) con cambios sin commitear: no los commiteo, quedaron como parche en ${destino}\n`
      : `pa: el worktree ${path.basename(o.wt)} tenía cambios sin commitear más viejos que la punta de '${o.rama}' (otra corrida commiteó después): no los commiteo, quedaron como parche en ${destino}\n`) +
      (dueña ? `pa: son de la corrida ${dueña.id}: su rama no se integra hasta que se resuelva.\n` : "pa: no sé de qué corrida son: los sigue mostrando --ramas.\n"),
  );
  return destino;
}

/** Los parches con trabajo de esa rama que siguen anotados, con la corrida que los dejó. `falta`: el archivo ya no está, y nadie dijo que sobraba. */
export function rescatesDeRama(dir: string, rama: string): { id: string; parche: string; falta: boolean }[] {
  return anotadas(dir, (c) => c.rama === rama).flatMap((c) => rescatesDe(dir, c.id).map((parche) => ({ id: c.id, parche, falta: !existsSync(parche) })));
}

/** ¿Lo que guarda el parche ya está entero en `rama`? Lo mira en un índice aparte: no toca ningún árbol. `git` tiene que correr en la raíz del repo: desde una subcarpeta, `apply` se saltea callado lo de afuera. */
export async function parcheEnRama(git: GitDe, rama: string, parche: string): Promise<boolean> {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "pa-rescate-"));
  const env = { GIT_INDEX_FILE: path.join(tmp, "indice") };
  try {
    if ((await git(["read-tree", rama], env)).codigo !== 0) return false;
    return (await git(["apply", "--cached", "--check", "-R", "--whitespace=nowarn", parche], env)).codigo === 0;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** La persona (o su líder) ya miró esos parches: dejan de frenar la rama. El archivo queda. Cuántos soltó. */
export async function soltarRescates(dir: string, rama: string): Promise<number> {
  const rs = rescatesDeRama(dir, rama);
  for (const id of new Set(rs.map((r) => r.id))) await hiloPoner(dir, id, "rescate", "");
  return rs.length - rescatesDeRama(dir, rama).length;
}

/**
 * Lo que decide si `--integrar` frena por trabajo sin commitear (86), en un texto que cambia cuando eso cambia: la punta de la rama, sus
 * parches anotados y lo sucio del worktree que la tiene. «Integrar solo lo seguro» vuelve a probar una rama sólo cuando es otro.
 */
export async function huellaSinCommitear(git: (cwd: string, args: string[]) => Promise<{ codigo: number; salida: string }>, repo: string, dir: string, rama: string): Promise<string> {
  const sha = await git(repo, ["rev-parse", "--verify", "--end-of-options", `refs/heads/${rama}`]);
  const wt = parsearWorktrees((await git(repo, ["worktree", "list", "--porcelain"])).salida).find((w) => w.rama === `refs/heads/${rama}`);
  const sucio = wt ? await git(wt.ruta, ["status", "--porcelain"]) : null;
  return createHash("sha256").update(JSON.stringify([sha.salida, rescatesDeRama(dir, rama), sucio?.salida ?? ""])).digest("hex");
}
