// `pa <proy> --base <rama>`: la rama del worker nace desde esa rama local en vez de la principal. La punta de la que salió queda en
// la config de git de la rama (`branch.<rama>.pabase`): la comparten todos los worktrees, la sigue un --seguir sin copiar nada y
// `git branch -d` se la lleva. Con eso, lo que ya traía la base no se cuenta como propio de la rama.
import { git } from "../base/git.ts";

const clave = (rama: string) => `branch.${rama.replace(/^refs\/heads\//, "")}.pabase`;

export async function marcarBase(repo: string, rama: string, sha: string, env?: NodeJS.ProcessEnv | Record<string, string | undefined>): Promise<boolean> {
  return (await git(["-C", repo, "config", clave(rama), sha], { env })).codigo === 0;
}

/** La punta de la base de la que salió `rama`, o "" si salió de la principal (o ese commit ya no está). */
export async function baseDeRama(repo: string, rama: string, env?: NodeJS.ProcessEnv | Record<string, string | undefined>): Promise<string> {
  const r = await git(["-C", repo, "config", "--get", clave(rama)], { env });
  const sha = r.codigo === 0 ? r.salida.trim() : "";
  if (!sha) return "";
  return (await git(["-C", repo, "rev-parse", "-q", "--verify", `${sha}^{commit}`], { env })).codigo === 0 ? sha : "";
}

/** Lo que se suma a un `rev-list` / `log` de `HEAD..rama` para no contar lo de la base: `["^<sha>"]` o nada. */
export async function sinBase(repo: string, rama: string, env?: NodeJS.ProcessEnv | Record<string, string | undefined>): Promise<string[]> {
  const sha = await baseDeRama(repo, rama, env);
  return sha ? [`^${sha}`] : [];
}

/** Desde dónde comparar para ver sólo los archivos de la rama: la punta de su base si `desde` (lo común con la principal) es anterior. */
export async function desdePropio(repo: string, rama: string, desde: string, env?: NodeJS.ProcessEnv | Record<string, string | undefined>): Promise<string> {
  const sha = await baseDeRama(repo, rama, env);
  return sha && (await git(["-C", repo, "merge-base", "--is-ancestor", desde, sha], { env })).codigo === 0 ? sha : desde;
}

/** Cuántos commits de la base de `rama` todavía no están en `head` (ni con el mismo cambio): integrarla los metería junto con ella. */
export async function baseSinEntrar(repo: string, rama: string, head: string, env?: NodeJS.ProcessEnv | Record<string, string | undefined>): Promise<number> {
  const sha = await baseDeRama(repo, rama, env);
  if (!sha) return 0;
  const r = await git(["-C", repo, "rev-list", "--count", "--right-only", "--cherry-pick", "--no-merges", `${head}...${sha}`], { env });
  return r.codigo === 0 ? Number(r.salida.trim()) || 0 : 1; // si git no lo sabe, no se integra a ciegas
}
