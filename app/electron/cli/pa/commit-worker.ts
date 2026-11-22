// El commit de pa por un worker de codex: su sandbox (`workspace-write`) deja la carpeta git del worktree en sólo lectura y
// `git commit` falla con «Read-only file system» al crear index.lock. Entonces el worker deja los cambios en el árbol y, al
// terminar la corrida, pa los commitea en la rama de la corrida (sólo codex sin --leer). Si el commit falla, la corrida no cambia
// su resultado: se avisa por stderr.
import { git } from "../base/git.ts";
import { rutaPorcelain, suciosDe } from "./sucios.ts";
import type { Env } from "./entorno.ts";

/** Lo que pone pa (enlaces de cachés y dirs de build): nunca se commitea aunque `status` lo vea. */
const DE_PA = new Set(["target", "target-wt", "node_modules", ".venv", "dist", "__pycache__"]);

/**
 * Qué rutas commitear dada la lista de `git status --porcelain`: los trackeados modificados y los nuevos no ignorados, sin lo que
 * puso pa (`excluidos`: rutas relativas, p. ej. enlaces de cachés; y los dirs de build por nombre). En un renombre van las dos puntas.
 */
export function rutasACommitear(sucios: string[], excluidos: string[] = []): string[] {
  const fuera = new Set(excluidos.map((r) => r.replace(/\/$/, "")));
  const sale = (p: string) => fuera.has(p) || p.split("/").some((x) => DE_PA.has(x));
  const r: string[] = [];
  for (const l of sucios) {
    if (!l.trim()) continue;
    const nueva = rutaPorcelain(l).replace(/\/$/, "");
    const rutas = [nueva];
    const resto = l.slice(3);
    const i = resto.lastIndexOf(" -> ");
    if (i >= 0) rutas.unshift(resto.slice(0, i).replace(/^"|"$/g, "").replace(/\/$/, ""));
    for (const p of rutas) if (p && !sale(p) && !r.includes(p)) r.push(p);
  }
  return r;
}

/** `pa: cambios del worker (<id>)`. */
export const mensajeCommitWorker = (id: string) => `pa: cambios del worker (${id})`;

/** Commitea lo que dejó el worker en `wt`. Nunca tira. Devuelve cuántas rutas commiteó (0: nada o falló, y avisa por `err`). */
export async function commitearCambiosWorker(o: { wt: string; id: string; state: string; env: Env; err: (s: string) => void }): Promise<number> {
  try {
    const rutas = rutasACommitear(await suciosDe(o.wt, o.state, o.env));
    if (!rutas.length) return 0;
    const g = (args: string[]) => git(["-C", o.wt, ...args], { env: o.env });
    const a = await g(["add", "--", ...rutas]);
    if (a.codigo !== 0) throw new Error(a.errores.trim() || `git add ${a.codigo}`);
    const c = await g(["commit", "-q", "-m", mensajeCommitWorker(o.id), "--", ...rutas]);
    if (c.codigo !== 0) throw new Error(c.errores.trim() || c.salida.trim() || `git commit ${c.codigo}`);
    return rutas.length;
  } catch (e) {
    o.err(`pa: no pude commitear los cambios del worker (${o.id}): ${(e as Error).message}. Quedaron en el árbol de ${o.wt}.\n`);
    return 0;
  }
}
