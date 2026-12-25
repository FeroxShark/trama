// Qué carpeta de un worktree es de compilación (se puede borrar y no se commitea) y cuál es trabajo de alguien. El nombre no alcanza para
// `target`, `dist` y `build`: un worker puede crear código ahí. Si git no las ignora ni la herramienta dejó su CACHEDIR.TAG, se mira adentro:
// con código que git no conoce es trabajo (se ve sin commitear y entra en el commit), hasta un tope; pasado el tope no se sabe, y ni se borra ni
// se commitea: se guarda aparte (rescate.ts, `apartarGrandes`). Sin código es salida de algo: no se commitea, y tampoco se borra. Lo usan las tres copias de `dirs_de_build` (sucios.ts,
// worktrees.ts, ramas-base.ts). El `pa` de bash, congelado, sigue yendo por el nombre.
import { existsSync, lstatSync } from "node:fs";
import path from "node:path";

/** Nombres que sólo pone una herramienta: nadie escribe código ahí, aunque el proyecto no los ignore. */
export const SOLO_HERRAMIENTA: ReadonlySet<string> = new Set(["node_modules", ".venv", "__pycache__"]);
export const NOMBRES_BUILD: ReadonlySet<string> = new Set([...SOLO_HERRAMIENTA, "target", "target-wt", "dist"]);
/** Los que hay que mirar al buscar. `build` nunca es de compilación por el nombre (puede traer íconos del proyecto): sólo se le aplica el tope. */
export const NOMBRES_A_MIRAR: ReadonlySet<string> = new Set([...NOMBRES_BUILD, "build"]);

/** Hasta acá una carpeta de éstas se toma como escrita por alguien; más grande es casi seguro la salida de un compilador. */
export const TOPE_ARCHIVOS = 200;
export const TOPE_BYTES = 2 * 1024 * 1024;

const CODIGO = /\.(m?[jt]sx?|c[jt]s|py|rs|go|rb|java|kts?|swift|cs|c|cc|cpp|h|hpp|sh|bash|zsh|ps1|lua|php|qml|vue|svelte|html?|s?css|sql|toml|ya?ml)$/i;
/** Lo que sólo escribe una herramienta, aunque termine como código. */
const GENERADO = /\.min\.[a-z]+$|\.d\.[cm]?ts$|\.map$/i;

type GitDe = (args: string[]) => Promise<{ codigo: number; salida: string }>;

export type Reparto = { fuera: string[]; borrables: string[]; grandes: string[] };

/**
 * De esas carpetas, las que hay que excluir a mano de un `git add`: las que git no ignora. Las ignoradas no entran igual y, nombradas en un
 * `:(exclude)`, hacen fallar el `git add` entero («The following paths are ignored…»): el puesto quedaba trabado en 87.
 */
export async function aExcluir(git: GitDe, rels: string[]): Promise<string[]> {
  const r: string[] = [];
  for (const rel of rels) if ((await git(["check-ignore", "-q", "--", rel])).codigo !== 0) r.push(rel);
  return r;
}

type Clase = "build" | "salida" | "trabajo" | "grande";

/** Qué es la carpeta `rel` y, si no es de compilación entera, qué carpetas de herramienta (`node_modules`…) tiene adentro. */
async function clasificar(git: GitDe, wt: string, rel: string): Promise<{ clase: Clase; anidadas: string[] }> {
  const nombre = path.posix.basename(rel);
  const versionado = (await git(["--literal-pathspecs", "ls-files", "--cached", "--", rel])).salida.trim() !== "";
  if (!versionado && (SOLO_HERRAMIENTA.has(nombre) || existsSync(path.join(wt, rel, "CACHEDIR.TAG")))) return { clase: "build", anidadas: [] };
  const r = await git(["--literal-pathspecs", "ls-files", "-z", "--others", "--exclude-standard", "--", rel]);
  if (r.codigo !== 0) return { clase: "trabajo", anidadas: [] }; // si git no contesta, se conserva
  const anidadas = new Set<string>();
  const propios: string[] = [];
  for (const f of r.salida.split("\0")) {
    if (!f) continue;
    const ps = f.split("/");
    const i = ps.findIndex((s, k) => k >= rel.split("/").length && k < ps.length - 1 && SOLO_HERRAMIENTA.has(s));
    if (i < 0) propios.push(f);
    else anidadas.add(ps.slice(0, i + 1).join("/"));
  }
  const con = (clase: Clase) => ({ clase, anidadas: [...anidadas] });
  if (versionado) return con("trabajo");
  // Una carpeta ignorada (o con todo ignorado adentro) no lista nada como nuevo.
  if (!propios.length && !anidadas.size) return con(NOMBRES_BUILD.has(nombre) ? "build" : "trabajo");
  const todos = new Set(propios);
  const esCodigo = (f: string) => CODIGO.test(f) && !GENERADO.test(f) && !todos.has(`${f}.map`);
  if (nombre !== "build" && !propios.some(esCodigo)) return con("salida");
  let bytes = 0;
  for (const f of propios) {
    try {
      bytes += lstatSync(path.join(wt, f)).size;
    } catch {
      /* un nombre que no es UTF-8: cuenta como archivo, sin tamaño */
    }
  }
  return con(propios.length > TOPE_ARCHIVOS || bytes > TOPE_BYTES ? "grande" : "trabajo");
}

/**
 * De las carpetas candidatas de `wt`: `fuera`, lo que no se commitea ni cuenta como cambio (relativas); `borrables`, lo que se puede borrar
 * porque se vuelve a armar; `grandes`, lo que puede ser de alguien y pasó el tope (también está en `fuera`).
 * OJO: `fuera` NO quiere decir «lo puso pa»: tiene salidas y carpetas enormes que pueden ser trabajo. Para borrar, sólo `borrables`.
 */
export async function repartir(git: GitDe, wt: string, rels: readonly string[]): Promise<Reparto> {
  const r = { fuera: [] as string[], borrables: [] as string[], grandes: [] as string[] };
  for (const rel of rels) {
    const { clase, anidadas } = await clasificar(git, wt, rel);
    if (clase !== "trabajo") r.fuera.push(rel);
    if (clase === "build") r.borrables.push(rel);
    if (clase === "grande") r.grandes.push(rel);
    if (clase !== "trabajo") continue;
    for (const a of anidadas) {
      if ((await git(["--literal-pathspecs", "ls-files", "--cached", "--", a])).salida.trim()) continue;
      r.fuera.push(a);
      r.borrables.push(a);
    }
  }
  return r;
}

/** Lo que no cuenta como sin commitear: `fuera` menos las enormes, que pueden ser trabajo y se tienen que ver. */
export const sinContar = (r: Reparto): Set<string> => new Set(r.fuera.filter((f) => !r.grandes.includes(f)));

/**
 * ¿Ese renglón de `git status` (`?? carpeta/`) es sólo de lo que no se commitea? git nombra la carpeta nueva de más arriba: con un `dist`
 * adentro y nada más, parecía trabajo suelto y `--integrar` frenaba por eso.
 */
export async function soloDeFuera(git: GitDe, linea: string, ruta: string, fuera: ReadonlySet<string>): Promise<boolean> {
  if (!linea.startsWith("??")) return false;
  const rel = ruta.replace(/\/$/, "");
  if (fuera.has(rel)) return true;
  const adentro = [...fuera].filter((f) => f.startsWith(`${rel}/`));
  if (!ruta.endsWith("/") || !adentro.length) return false;
  const r = await git(["ls-files", "--others", "--exclude-standard", "--", `:(literal)${rel}`, ...adentro.map((f) => `:(exclude,literal)${f}`)]);
  return r.codigo === 0 && !r.salida.trim();
}
