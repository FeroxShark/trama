// Rescate de sucios huérfanos: lo que quedó sin commitear en un puesto sólo se commitea en la rama donde estaba si todavía es de esa
// rama. Si su dueña ya fue superada (OTRA corrida commiteó después en esa rama: lo sucio es más viejo que la punta) o no se sabe de
// quién es (el puesto estaba en una rama que no es de pa), commitearlo metería archivos viejos encima del trabajo bueno (pasó el
// 2026-11-10: «pa: huérfano de …» deshizo parte de un arreglo). En ese caso se guarda como parche en
// `<estado>/<proy>/rescates/<fecha>-<rama>.patch`, el puesto queda limpio, se avisa por stderr y la rama de la corrida que lo dejó no se
// integra (86) hasta que eso entre o alguien diga que no hace falta.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { claveRuta } from "../../proyectos-auto.ts";
import type { Plataforma } from "../../rutas.ts";
import { hiloPoner, leerCampo } from "./corridas.ts";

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

/** El nombre del parche: el primero libre. */
function destinoLibre(carpeta: string, rama: string): string {
  const base = path.join(carpeta, `${marca()}-${aNombre(rama)}`);
  let d = `${base}.patch`;
  for (let i = 2; existsSync(d); i++) d = `${base}-${i}.patch`;
  return d;
}

/**
 * Si lo sucio no es de la rama actual, lo guarda como parche (incluye los archivos nuevos y los binarios), deja el puesto limpio
 * (sin tocar `excluidos`: los dirs de build), lo anota en el `.hilo` de la corrida que lo dejó (`rescate=`: con eso `--integrar` frena)
 * y avisa. Devuelve la ruta del parche, o null si hay que commitearlo como siempre.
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
}): Promise<string | null> {
  const ajena = !esRamaDePa(o.rama, o.slug);
  const fuera = o.excluidos.map((r) => `:(exclude,literal)${r}`);
  // La última que trabajó en este puesto: cada una arranca con el puesto limpio, así que lo que hay es de ella.
  const aca = claveRuta(o.wt, o.plat);
  const dueña = anotadas(o.dir, (c) => (ajena || c.rama === o.rama) && c.ruta !== "" && claveRuta(c.ruta, o.plat) === aca).at(-1) ?? null;
  if (!ajena && !(await sucioSuperado({ ...o, fuera, dueña }))) return null;
  const carpeta = path.join(o.dir, "rescates");
  const destino = destinoLibre(carpeta, o.rama);
  try {
    mkdirSync(carpeta, { recursive: true });
    // Los archivos nuevos entran en el diff; si esto falla no entrarían, y la limpieza de abajo se los llevaría.
    if ((await o.git(["add", "-N", "--", ".", ...fuera])).codigo !== 0) throw new Error("no pude sumar los archivos nuevos");
    // Lo escribe git: pasarlo por texto cambia los bytes que no son UTF-8 (un archivo en latin1).
    const d = await o.git([...DIFF, `--output=${destino}`, "HEAD", "--", ".", ...fuera]);
    // Antes de limpiar: el parche, al revés, tiene que calzar justo con lo que hay en el puesto.
    const ok = d.codigo === 0 && statSync(destino).size > 0 && (await o.git(["apply", "--check", "-R", "--whitespace=nowarn", destino])).codigo === 0;
    if (!ok) throw new Error("el parche no quedó bien");
  } catch {
    rmSync(destino, { force: true });
    await o.git(["reset", "-q"]);
    return null; // no se pudo guardar: mejor el comportamiento de siempre que perder el trabajo
  }
  if (dueña) await hiloPoner(o.dir, dueña.id, "rescate", destino).catch(() => {});
  await o.git(["reset", "-q", "--hard", "HEAD"]);
  await o.git(["clean", "-fdq", "--", ".", ...fuera]);
  o.err(
    (ajena
      ? `pa: el worktree ${path.basename(o.wt)} estaba en '${o.rama}' (no es una rama de pa) con cambios sin commitear: no los commiteo, quedaron como parche en ${destino}\n`
      : `pa: el worktree ${path.basename(o.wt)} tenía cambios sin commitear más viejos que la punta de '${o.rama}' (otra corrida commiteó después): no los commiteo, quedaron como parche en ${destino}\n`) +
      (dueña ? `pa: son de la corrida ${dueña.id}: su rama no se integra hasta que se resuelva.\n` : ""),
  );
  return destino;
}

/** Los parches con trabajo de esa rama que todavía están guardados aparte, con la corrida que los dejó. */
export function rescatesDeRama(dir: string, rama: string): { id: string; parche: string }[] {
  return anotadas(dir, (c) => c.rama === rama)
    .map((c) => ({ id: c.id, parche: leerCampo(path.join(dir, `${c.id}.hilo`), "rescate") }))
    .filter((x) => x.parche && existsSync(x.parche));
}

/** ¿Lo que guarda el parche ya está entero en `rama`? Lo mira en un índice aparte: no toca ningún árbol. */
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

/** La persona (o su líder) ya miró esos parches: dejan de frenar la rama. El archivo queda. Cuántos eran. */
export async function soltarRescates(dir: string, rama: string): Promise<number> {
  const rs = rescatesDeRama(dir, rama);
  for (const r of rs) await hiloPoner(dir, r.id, "rescate", "");
  return rs.length;
}
