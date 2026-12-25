// Qué carpeta de un worktree es de compilación (se puede borrar y no se commitea) y cuál es trabajo de alguien. El nombre no alcanza para
// `target` y `dist`: un worker puede crear código ahí. Son de compilación si git las ignora o si la herramienta dejó su CACHEDIR.TAG; si no,
// se conservan, se ven como cambios sin commitear y entran en el commit. Lo usan las tres copias de `dirs_de_build` (sucios.ts,
// worktrees.ts, ramas-base.ts). El `pa` de bash, congelado, sigue yendo por el nombre.
import { existsSync } from "node:fs";
import path from "node:path";

/** Nombres que sólo pone una herramienta: nadie escribe código ahí, aunque el proyecto no los ignore. */
export const SOLO_HERRAMIENTA: ReadonlySet<string> = new Set(["node_modules", ".venv", "__pycache__"]);
export const NOMBRES_BUILD: ReadonlySet<string> = new Set([...SOLO_HERRAMIENTA, "target", "target-wt", "dist"]);

type GitDe = (args: string[]) => Promise<{ codigo: number; salida: string }>;

/**
 * De esas carpetas, las que hay que excluir a mano de un `git add`: las que git no ignora. Las ignoradas no entran igual y, nombradas en un
 * `:(exclude)`, hacen fallar el `git add` entero («The following paths are ignored…»): el puesto quedaba trabado en 87.
 */
export async function aExcluir(git: GitDe, rels: string[]): Promise<string[]> {
  const r: string[] = [];
  for (const rel of rels) if ((await git(["check-ignore", "-q", "--", rel])).codigo !== 0) r.push(rel);
  return r;
}

/** ¿La carpeta `rel` de `wt` es de compilación? Nunca si tiene algo versionado; si git no contesta, sólo la que se reconoce sin él. */
export async function esDeBuild(git: GitDe, wt: string, rel: string): Promise<boolean> {
  const segura = SOLO_HERRAMIENTA.has(path.posix.basename(rel)) || existsSync(path.join(wt, rel, "CACHEDIR.TAG"));
  // Una carpeta ignorada (o con todo ignorado adentro) no lista nada como nuevo.
  const nuevos = segura ? [] : ["--others", "--exclude-standard", "--directory", "--no-empty-directory"];
  const r = await git(["--literal-pathspecs", "ls-files", "--cached", ...nuevos, "--", rel]);
  return (segura || r.codigo === 0) && !r.salida.trim();
}
