// Lo que comparten --ramas, --integrar y --descartar (motor/bin/pa): el proyecto ya resuelto (`fijar_proyecto`), los campos de una
// `.corrida`, los nombres de puestos y sus candados, lo sucio de un repo, los symlinks de caché, los dirs de build y los huérfanos.
// Todo git va por base/git.ts (sin shell) y los candados por base/lock.ts (las mismas rutas de `lock/` que el flock del bash, como clave).
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { git, operacionAMedias, parsearWorktrees, type ResultadoGit } from "../base/git.ts";
import { sinBase } from "./base-rama.ts";
import { anotarMarca, borrarSinSeguir, carpetaAdentro, enlazarArchivo, enlazarDir, esLink } from "../base/enlaces.ts";
import { tomar, type Lock } from "../base/lock.ts";
import { rutaReal } from "../proyecto-ruta.ts";
import type { Pa } from "./entorno.ts";
import { puestoLibre, workerVivoEn } from "./puestos.ts";
import { aExcluir, NOMBRES_A_MIRAR, repartir, soloDeFuera, sinContar } from "./dirs-build.ts";
import { apartarGrandes, avisoClaves, clavesNuevas, devolverApartadas, rescatarSiAjeno, soloClaves } from "./rescate.ts";
import { aMediasEnPuesto, guardarPuntaSuelta, puestoDeRuta as puestoDeRutaLanzar, raizWorktrees, wtDePuesto as wtDePuestoLanzar } from "./worktrees.ts";
import { slugDeNombre } from "../../slug.ts";

/** Un proyecto ya resuelto (lo que deja `fijar_proyecto` del bash): nombre como lo dijo el que llama, ruta real, slug y su carpeta de estado. */
export interface Proy {
  pa: Pa;
  proyecto: string;
  ruta: string;
  slug: string;
  dir: string;
}

/** `slug_de`: el basename con lo raro a `-`, en minúsculas. */
export const slugDe = (ruta: string) => slugDeNombre(path.basename(ruta));

export function fijarProyecto(pa: Pa, proyecto: string, ruta: string): Proy {
  const slug = slugDe(ruta);
  const dir = path.join(pa.state, slug);
  mkdirSync(dir, { recursive: true });
  return { pa, proyecto, ruta, slug, dir };
}

/** `leer_campo`: el valor de la primera línea `campo=` del archivo ("" si no está o no se puede leer). */
export function leerCampo(archivo: string, campo: string): string {
  let t: string;
  try {
    t = readFileSync(archivo, "utf8");
  } catch {
    return "";
  }
  for (const l of t.split("\n")) if (l.startsWith(campo + "=")) return l.slice(campo.length + 1);
  return "";
}

/** `%q` de bash para un argumento: tal cual si es seguro, si no con `\` delante de cada carácter especial. */
export function comoQ(s: string): string {
  if (s === "") return "''";
  return s.replace(/[^A-Za-z0-9_\/.,:+@%=^-]/g, (c) => (c.charCodeAt(0) < 0x80 ? `\\${c}` : c));
}

/** La glob `"$dir"/*.<ext>` en el orden del bash (por nombre). */
export function archivosCon(dir: string, ext: string): string[] {
  try {
    return readdirSync(dir)
      .filter((n) => n.endsWith(ext) && n.length > ext.length)
      .sort()
      .map((n) => path.join(dir, n));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- git

/** `git -C cwd …` sin tirar. */
export const g = (x: Proy, cwd: string, args: string[], env?: Record<string, string | undefined>): Promise<ResultadoGit> =>
  git(args, { cwd, env: env ?? x.pa.env });

/** `$(git -C cwd …)`: stdout sin los `\n` del final; "" si falló. */
export async function gs(x: Proy, cwd: string, args: string[]): Promise<string> {
  if (!existsSync(cwd)) return "";
  const r = await g(x, cwd, args);
  return r.codigo === 0 ? r.salida.replace(/\n+$/, "") : "";
}

/** ¿El comando git sale 0? */
export async function gOk(x: Proy, cwd: string, args: string[]): Promise<boolean> {
  if (!existsSync(cwd)) return false;
  return (await g(x, cwd, args)).codigo === 0;
}

export const existeRama = (x: Proy, repo: string, rama: string) => gOk(x, repo, ["rev-parse", "-q", "--verify", `refs/heads/${rama}`]);

/** `git worktree list --porcelain` ya parseado (en Windows con `\\`, como las rutas que arma pa). */
export const worktrees = async (x: Proy, repo: string) => parsearWorktrees(await gs(x, repo, ["worktree", "list", "--porcelain"]), x.pa.plat);

/** `tree_principal`: el primer worktree que lista git. */
export async function treePrincipal(x: Proy, repo: string): Promise<string> {
  return (await worktrees(x, repo))[0]?.ruta ?? "";
}

/** `rev-list --count` (0 si falla). */
export async function contar(x: Proy, repo: string, rango: string): Promise<number> {
  const n = await gs(x, repo, ["rev-list", "--count", rango]);
  return /^[0-9]+$/.test(n) ? Number(n) : 0;
}

/** `commits_pendientes`: cuántos commits de la rama le faltan al HEAD del tree principal. */
export async function commitsPendientes(x: Proy, repo: string, rama: string): Promise<number> {
  const ppal = (await treePrincipal(x, repo)) || repo;
  const n = await gs(x, ppal, ["rev-list", "--count", `HEAD..${rama}`, ...(await sinBase(ppal, rama, x.pa.env))]);
  return /^[0-9]+$/.test(n) ? Number(n) : 0;
}

/** `wt_de_rama`: el worktree donde está checkouteada la rama, o "". */
export async function wtDeRama(x: Proy, rama: string): Promise<string> {
  return (await worktrees(x, x.ruta)).find((w) => w.rama === `refs/heads/${rama}`)?.ruta ?? "";
}

/** El entorno para un git que commitea: si falta el nombre o el mail, uno de respaldo (como puntos.ts) sólo para lo que falta. Lo configurado no se toca. */
export async function conIdentidad(x: Proy, cwd: string): Promise<Record<string, string | undefined>> {
  const env = { ...x.pa.env };
  for (const quien of ["AUTHOR", "COMMITTER"]) {
    if (await gOk(x, cwd, ["var", `GIT_${quien}_IDENT`])) continue;
    for (const [campo, clave, respaldo] of [["NAME", "name", "trama"], ["EMAIL", "email", "trama@localhost"]] as const) {
      const tiene = env[`GIT_${quien}_${campo}`] || (campo === "EMAIL" && env.EMAIL) || (await gs(x, cwd, ["config", `${quien.toLowerCase()}.${clave}`])) || (await gs(x, cwd, ["config", `user.${clave}`]));
      if (!tiene) env[`GIT_${quien}_${campo}`] = respaldo;
    }
  }
  return env;
}

/** Lo que dijo git al fallar, en un renglón corto. */
export const dijoGit = (r: ResultadoGit) => (r.errores.trim() || r.salida.trim() || r.error?.message || `salió con ${r.codigo}`).replace(/\s+/g, " ").slice(0, 300);

/** Lo que alguien dejó a medias en ese árbol (base/git.ts), o "". */
export const aMedias = async (x: Proy, ruta: string): Promise<string> => operacionAMedias(await gs(x, ruta, ["rev-parse", "--absolute-git-dir"]));

/** Cómo salir de algo a medias, y qué le hace cada salida al trabajo. Un `--abort` de una tanda vieja puede llevarse commits. */
function salidasDe(que: string, ruta: string): string {
  const cmd = (o: string) => `git -C '${ruta}' ${que} ${o}`;
  const r = [`${cmd("--continue")} lo termina`];
  if (que === "revert" || que === "cherry-pick") r.push(`${cmd("--quit")} sólo se olvida de lo que faltaba y no cambia ningún archivo ni commit (si es viejo o no te acordás, es ésta)`);
  r.push(`${cmd("--abort")} lo cancela y borra lo que se haya resuelto${que === "merge" ? "" : ", y deshace también los commits que ya había hecho"}`);
  return `${r.join("; ")}.`;
}

/** Por qué no se puede mover la rama del tree principal ahora, listo para mostrar, o "": algo a medias, o ninguna rama donde dejar los commits. */
export async function porqueNoMover(x: Proy): Promise<string> {
  const que = await aMedias(x, x.ruta);
  if (que)
    return `en la carpeta de '${x.slug}' hay un ${que} a medias, y seguir podría borrar lo que ya se resolvió. No toqué nada.\n    Elegí una y volvé a correr esto: ${salidasDe(que, x.ruta)}\n`;
  if (await gOk(x, x.ruta, ["symbolic-ref", "-q", "HEAD"])) return "";
  return `la carpeta de '${x.slug}' no está en ninguna rama (HEAD suelto): los commits quedarían sin rama y se perderían. No toqué nada.\n    Volvé a la rama principal (git -C '${x.ruta}' checkout main, o la que uses) y volvé a correr esto.\n`;
}

// ---------------------------------------------------------------- puestos y candados

export const sufPuesto = (p: string) => (p === "" || p === "1" ? "" : `@${p}`);
/** Lo mismo que el lanzamiento (`worktrees.ts`): en Windows sin PA_STATE el worktree vive en `%LOCALAPPDATA%\trama\wt\<slug>\<k>`. */
export const wtDePuesto = (x: Proy, p: string) => wtDePuestoLanzar({ ...x, ts: "" }, p);
export const lockDePuesto = (x: Proy, p: string) => path.join(x.pa.lockdir, x.slug + sufPuesto(p));

/**
 * El puesto reservado para integrar (`<slug>@integrar`): el que usa `--integrar` cuando la rama no está checkouteada en ningún
 * worktree. Es aparte de los puestos de los workers: integrar no compite con ellos (aunque los N estén ocupados, entra) y tiene su
 * propio candado, así dos `--integrar` del mismo proyecto se esperan en vez de pisarse.
 */
export const PUESTO_INTEGRAR = "integrar";

/** `puesto_de_ruta`: 1, k o `aca` (cualquier ruta que no sea un puesto de pa). */
export function puestoDeRuta(x: Proy, r: string): string {
  return puestoDeRutaLanzar({ ...x, ts: "" }, r);
}

/** `puesto_de_corrida`: el `puesto=` de la corrida o, en las viejas, el que se deduce de `ruta_trabajo`. */
export function puestoDeCorrida(x: Proy, c: string): string {
  return leerCampo(c, "puesto") || puestoDeRuta(x, leerCampo(c, "ruta_trabajo"));
}

/** `puesto_libre`: el mismo criterio que la admisión (candado Y `.running` con proceso vivo). */
export { puestoLibre, workerVivoEn };

/** `tomar_git`: el candado corto de git del proyecto (`-n` sin `esperarMs`, `-w N` con `esperarMs`). */
export const tomarGit = (x: Proy, esperarMs?: number): Promise<Lock | null> =>
  tomar(path.join(x.pa.lockdir, `${x.slug}@git`), { esperarMs, plat: x.pa.plat, env: x.pa.env });

export const tomarLock = (x: Proy, ruta: string, esperarMs?: number): Promise<Lock | null> =>
  tomar(ruta, { esperarMs, plat: x.pa.plat, env: x.pa.env });

// ---------------------------------------------------------------- rutas

/** `realpath -m`: resuelve los symlinks de lo que existe y deja lo que falta tal cual (normalizado). */
export function realpathM(p: string): string {
  let r = path.resolve(p);
  for (let vueltas = 0; vueltas < 40; vueltas++) {
    const partes = r.split(path.sep);
    let hecho = partes[0] || path.sep;
    let cambio = false;
    for (let i = 1; i < partes.length; i++) {
      const sig = path.join(hecho, partes[i]!);
      let st;
      try {
        st = lstatSync(sig);
      } catch {
        return path.join(sig, ...partes.slice(i + 1));
      }
      if (st.isSymbolicLink()) {
        const destino = readlinkSync(sig);
        r = path.resolve(path.dirname(sig), destino, ...partes.slice(i + 1));
        cambio = true;
        break;
      }
      hecho = sig;
    }
    if (!cambio) return hecho;
  }
  return r;
}

/** ¿`p` está adentro de `raiz` (`"$p" == "$raiz"/*`)? */
export const adentroDe = (p: string, raiz: string) => p.startsWith(raiz.endsWith(path.sep) ? raiz : raiz + path.sep);

// ---------------------------------------------------------------- lo sucio

/** `ruta_porcelain`: la ruta de una línea de `status --porcelain` (en un rename, el destino; sin las comillas). */
export function rutaPorcelain(l: string): string {
  let r = l.slice(3);
  const i = r.lastIndexOf(" -> ");
  if (i >= 0) r = r.slice(i + 4);
  if (r.endsWith('"')) r = r.slice(0, -1);
  if (r.startsWith('"')) r = r.slice(1);
  return r;
}

/** `sucios_de`: las líneas porcelain sin los dirs de build sueltos ni los symlinks sueltos que apuntan fuera del repo. */
export async function suciosDe(x: Proy, ruta: string): Promise<string[]> {
  const build = sinContar(await repartirDirs(x, ruta));
  const st = await gs(x, ruta, ["-c", "core.quotePath=false", "status", "--porcelain"]); // con las tildes tal cual: son rutas que se vuelven a buscar
  const r: string[] = [];
  for (const l of st.split("\n")) {
    if (!l) continue;
    const p = rutaPorcelain(l);
    if (build.size && (await soloDeFuera((a) => g(x, ruta, a), l, p, build))) continue;
    if (l.startsWith("??") && esLink(path.join(ruta, p))) {
      const resuelto = rutaReal(path.join(ruta, p));
      if (resuelto && !adentroDe(resuelto, ruta)) continue;
    }
    r.push(l);
  }
  return r;
}

/** Las rutas que toca cada commit de `desde..hasta`, aunque uno deshaga lo de otro. null si git no contesta. */
export async function rutasPorCommit(x: Proy, ruta: string, desde: string, hasta: string): Promise<string[] | null> {
  const cs = await g(x, ruta, ["rev-list", `${desde}..${hasta}`]);
  if (cs.codigo !== 0) return null;
  const r = await git(["diff-tree", "--stdin", "-r", "-m", "--root", "--no-commit-id", "--name-only", "--no-renames", "-z"], { cwd: ruta, env: x.pa.env, input: cs.salida });
  return r.codigo === 0 ? [...new Set(r.salida.split("\0").filter(Boolean))] : null;
}

/** De esos archivos, los idénticos a los del árbol `queda`. Dos procesos en total, sean cuantos sean; ante cualquier duda, no es idéntico. */
async function identicos(x: Proy, raiz: string, queda: string, rutas: string[]): Promise<string[]> {
  // git lee una ruta por renglón: estos nombres los leería mal
  const van = rutas.filter((r) => !/^"|[\r\n]/.test(r));
  if (!van.length) return [];
  const pedir = async (args: string[], input: string) => {
    const r = await git(args, { cwd: raiz, env: x.pa.env, input });
    const l = r.salida.split("\n").slice(0, -1);
    return r.codigo === 0 && l.length === van.length ? l : null;
  };
  const hoy = await pedir(["hash-object", "--stdin-paths"], van.map((r) => `${r}\n`).join(""));
  const alla = await pedir(["cat-file", "--batch-check=%(objectname)"], van.map((r) => `${queda}:${r}\n`).join(""));
  return hoy && alla ? van.filter((_, i) => !!hoy[i] && hoy[i] === alla[i]) : [];
}

/**
 * Lo que la persona tiene en el tree principal sin guardar en git y se pisaría al aplicar el diff `desde..hasta`: cambios sin commitear, archivos
 * nuevos (también adentro de una carpeta nueva, o un archivo donde va una carpeta) y los que git ignora, que un merge pisa sin avisar. Las rutas
 * son desde la raíz del repo. null si git no contesta.
 *
 * `commitPorCommit`: git va a pasar por cada commit del rango (un revert, un rebase), así que cuenta también lo que uno agrega y otro saca, que de
 * punta a punta no se ve. `ademas`: otro diff que se aplica en el mismo paso. `ruta`: otro árbol del repo. `queda`: el árbol que va a quedar; un
 * archivo ignorado idéntico al de ahí no se pierde y va en `iguales`.
 */
export async function sinGuardarQueChoca(
  x: Proy,
  desde: string,
  hasta: string,
  o: { commitPorCommit?: boolean; ademas?: [string, string]; ruta?: string; queda?: string } = {},
): Promise<{ chocan: string[]; iguales: string[] } | null> {
  const ruta = o.ruta ?? x.ruta;
  const raiz = (await gs(x, ruta, ["rev-parse", "--show-toplevel"])) || ruta;
  const lista = async (args: string[]) => {
    const r = await g(x, raiz, args);
    return r.codigo === 0 ? r.salida.split("\0").filter(Boolean) : null;
  };
  const dif = (a: string, b: string) => lista(["diff", "--name-only", "--no-renames", "-z", a, b]);
  const partes = [await dif(desde, hasta)];
  if (o.ademas) partes.push(await dif(...o.ademas));
  if (o.commitPorCommit) partes.push(await rutasPorCommit(x, raiz, desde, hasta));
  const tocados = partes.includes(null) ? null : [...new Set(partes.flatMap((p) => p!))];
  const sucios = (await lista(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]))?.map((l) => l.slice(3).replace(/\/$/, ""));
  const conocidos = await lista(["ls-files", "-z"]);
  if (!tocados || !sucios || !conocidos) return null;
  // En Windows y macOS `Notas.txt` y `notas.txt` son el mismo archivo.
  const sinCaja = (await gs(x, raiz, ["config", "--type=bool", "core.ignorecase"])) === "true";
  const k = (r: string) => (sinCaja ? r.toLowerCase() : r);
  const padres = (r: string) => r.split("/").map((_, i, ps) => ps.slice(0, i + 1).join("/")); // con ella misma al final
  const suyos = new Set(tocados.map(k));
  const conPadres = new Set(tocados.flatMap((r) => padres(k(r))));
  const choca = sucios.filter((s) => conPadres.has(k(s)) || padres(k(s)).some((p) => suyos.has(p)));
  const vistos = new Set([...conocidos, ...choca].map(k));
  const queHay = new Map<string, "nada" | "carpeta" | "archivo" | "otro">();
  const mirar = (r: string) => {
    let q = queHay.get(r);
    if (q) return q;
    try {
      const st = lstatSync(path.join(raiz, r));
      q = st.isDirectory() ? "carpeta" : st.isFile() ? "archivo" : "otro";
    } catch {
      q = "nada";
    }
    queHay.set(r, q);
    return q;
  };
  const posibles: string[] = [];
  for (const t of tocados) {
    if (vistos.has(k(t))) continue;
    // Desde arriba: un archivo o un enlace ignorado donde va una carpeta se borra para crearla (y mirar a través del enlace engaña).
    const primero = padres(t).find((p) => p === t || mirar(p) !== "carpeta")!;
    const q = mirar(primero);
    if (q === "nada" || vistos.has(k(primero))) continue;
    vistos.add(k(primero));
    if (q === "carpeta") choca.push(...((await lista(["--literal-pathspecs", "ls-files", "-z", "--others", "--", t])) ?? [t]).filter((r) => !choca.includes(r)));
    else if (o.queda && q === "archivo" && primero === t) posibles.push(t);
    else choca.push(primero);
  }
  const iguales = o.queda ? await identicos(x, raiz, o.queda, posibles) : [];
  const son = new Set(iguales);
  choca.push(...posibles.filter((t) => !son.has(t)));
  return { chocan: choca, iguales };
}

// ---------------------------------------------------------------- dirs de build

function esDir(p: string): boolean {
  try {
    const st = lstatSync(p);
    return st.isDirectory() && !st.isSymbolicLink();
  } catch {
    return false;
  }
}

/** Los dirs de build de un árbol (el `find -maxdepth 4 … -print -prune`), rutas absolutas. */
function buscarBuild(raiz: string): string[] {
  const r: string[] = [];
  const caminar = (d: string, prof: number) => {
    if (prof > 4) return;
    let ns: string[];
    try {
      ns = readdirSync(d);
    } catch {
      return;
    }
    for (const n of ns) {
      if (n === ".git") continue;
      const p = path.join(d, n);
      if (!esDir(p)) continue;
      if (NOMBRES_A_MIRAR.has(n) || existsSync(path.join(p, "CACHEDIR.TAG"))) {
        r.push(p);
        continue;
      }
      caminar(p, prof + 1);
    }
  };
  caminar(raiz, 1);
  return r;
}

/** ¿`wt` está adentro de la carpeta de worktrees de pa (la larga de Linux o la corta de Windows)? */
const adentroPuestos = (x: Proy, wt: string) => {
  const raiz = raizWorktrees(x.pa);
  return x.pa.plat === "win32" ? wt.toLowerCase().startsWith(`${raiz}\\`.toLowerCase()) : adentroDe(wt, raiz);
};

/**
 * `dirs_de_build`: rutas relativas de los dirs de build/cache de un worktree de pa (nunca del tree principal). Con `borrar`, uno con CACHEDIR.TAG que no está en la lista de nombres sólo vale si es de cargo.
 * Ésta es la búsqueda (síncrona), sólo candidatos: cuáles son de compilación de verdad lo dice `dirsDeBuildOk`.
 */
function dirsDeBuild(x: Proy, wt: string, borrar = false): string[] {
  if (!adentroPuestos(x, wt) || !existsSync(path.join(wt, ".git"))) return [];
  return buscarBuild(wt)
    .filter((d) => !borrar || NOMBRES_A_MIRAR.has(path.basename(d)) || existsSync(path.join(d, ".rustc_info.json")))
    .map((d) => path.relative(wt, d).split(path.sep).join("/"));
}

/** `dirs_de_build` completo: sin los que tienen archivos trackeados (un `dist/` versionado es del proyecto) ni los que tienen código que git no conoce (dirs-build.ts). */
export async function dirsDeBuildOk(x: Proy, wt: string, borrar = false): Promise<string[]> {
  const r = await repartirDirs(x, wt, borrar);
  return borrar ? r.borrables : r.fuera;
}
const repartirDirs = (x: Proy, wt: string, borrar = false) => repartir((a) => g(x, wt, a), wt, dirsDeBuild(x, wt, borrar));

/** `limpiar_build`: borra los dirs de build del worktree (sin atravesar enlaces). El que llama tiene el puesto. */
export async function limpiarBuild(x: Proy, wt: string): Promise<void> {
  for (const rel of await dirsDeBuildOk(x, wt, true)) {
    try {
      borrarSinSeguir(path.join(wt, rel));
    } catch {
      /* como el `|| true` del bash */
    }
  }
}

// ---------------------------------------------------------------- cachés enlazadas

const CACHES_CLAUDE = [".venv", ".env", "CLAUDE.local.md", ".claude/settings.local.json"];

/** Los `node_modules` hasta profundidad 3 (`find -maxdepth 3 -name node_modules -prune`), de un tipo (dir real o enlace). */
function nodeModules(raiz: string, enlaces: boolean): string[] {
  const r: string[] = [];
  const caminar = (d: string, prof: number) => {
    let ns: string[];
    try {
      ns = readdirSync(d);
    } catch {
      return;
    }
    for (const n of ns) {
      const p = path.join(d, n);
      let st;
      try {
        st = lstatSync(p);
      } catch {
        continue;
      }
      if (n === "node_modules") {
        if (enlaces ? st.isSymbolicLink() : st.isDirectory()) r.push(p);
        if (st.isDirectory()) continue; // -prune
      }
      if (st.isDirectory() && !st.isSymbolicLink() && prof < 3) caminar(p, prof + 1);
    }
  };
  caminar(raiz, 1);
  return r;
}

/** `enlazar_caches`: node_modules, .venv (y .env y las instrucciones locales para los motores que corren `claude`) del tree principal. */
export function enlazarCaches(x: Proy, ppal: string, wt: string, motor = "claude"): void {
  try {
    for (const d of nodeModules(ppal, false)) {
      const rel = path.relative(ppal, d);
      const e = path.join(wt, rel);
      if (!existsSync(e) && !esLink(e)) enlazarDir(d, e, { plat: x.pa.plat });
    }
    const lista = motor === "claude" || motor === "ollama" ? CACHES_CLAUDE : [".venv"];
    for (const f of lista) {
      const de = path.join(ppal, f);
      const a = path.join(wt, f);
      if (!existsSync(de) || existsSync(a) || esLink(a)) continue;
      if (esDir(de)) enlazarDir(de, a, { plat: x.pa.plat });
      else {
        enlazarArchivo(de, a, { plat: x.pa.plat });
        if (f !== ".venv") anotarMarca(x.dir, wt, f);
      }
    }
  } catch {
    /* enlazar nunca rompe a pa */
  }
}

/** ¿`a` es el mismo archivo que `b` (un hardlink de Windows)? */
function mismoArchivo(a: string, b: string): boolean {
  try {
    const x = statSync(a);
    const y = statSync(b);
    return x.ino !== 0 && x.ino === y.ino && x.dev === y.dev;
  } catch {
    return false;
  }
}

/** `desenlazar_caches`: saca esos enlaces del worktree (en Windows también los hardlinks de archivo al tree principal). */
export function desenlazarCaches(wt: string, ppal?: string): void {
  try {
    for (const f of nodeModules(wt, true)) borrarSinSeguir(f);
    for (const f of CACHES_CLAUDE) {
      const a = path.join(wt, f);
      // con `.claude` enlazado hacia afuera, ahí está el original
      if (!carpetaAdentro(wt, f)) continue;
      if (esLink(a) || (ppal && mismoArchivo(a, path.join(ppal, f)))) borrarSinSeguir(a);
    }
  } catch {
    /* nunca rompe */
  }
}

/** `excluir_symlinks_externos`: lo staged que es un symlink que resuelve fuera del worktree sale del staging. */
export async function excluirSymlinksExternos(x: Proy, wt: string): Promise<void> {
  for (const p of (await gs(x, wt, ["diff", "--cached", "--name-only"])).split("\n")) {
    if (!p) continue;
    const modo = (await gs(x, wt, ["ls-files", "-s", "--", p])).split(" ")[0];
    if (modo !== "120000") continue;
    const resuelto = rutaReal(path.join(wt, p)) ?? "";
    if (!resuelto || !adentroDe(resuelto, wt)) {
      await g(x, wt, ["reset", "-q", "--", p]);
      x.pa.io.err(`pa: OJO: '${p}' es un symlink que apunta fuera del worktree (${resuelto}); no lo commiteo.\n`);
    }
  }
}

// ---------------------------------------------------------------- huérfanos y worktrees

/** `date +%Y%m%d-%H%M%S` en hora local. */
export function marcaLocal(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** `corrida_de_huerfana`: la `.corrida` mínima de una rama `pa/<slug>/huerfano-<ts>` para que --ramas/--integrar/--descartar la vean. */
export async function corridaDeHuerfana(x: Proy, rama: string, repo: string, base?: string): Promise<void> {
  const id = rama.slice(rama.lastIndexOf("/") + 1);
  const c = path.join(x.dir, `${id}.corrida`);
  if (existsSync(c)) return;
  const b = base || (await gs(x, repo, ["merge-base", "HEAD", rama]));
  try {
    writeFileSync(c, `ruta_trabajo=${repo}\nrama=${rama}\nbase=${b}\nproyecto=${x.proyecto}\norigen=\nleer=0\npuesto=\njefe=\njefe_id=\n`);
  } catch {
    /* || true */
  }
}

/** `adoptar_huerfanas`: las huérfanas que quedaron sin su `.corrida`. */
export async function adoptarHuerfanas(x: Proy): Promise<void> {
  const t = await gs(x, x.ruta, ["branch", "--list", `pa/${x.slug}/huerfano-*`, "--format=%(refname:short)"]);
  for (const r of t.split("\n")) if (r) await corridaDeHuerfana(x, r, x.ruta);
}

/** `commitear_huerfano`: lo que quedó sin commitear en un worktree de pa se commitea entero (sin build ni symlinks externos). Requiere el candado de git. */
export async function commitearHuerfano(x: Proy, wt: string, ts = ""): Promise<boolean> {
  const medias = await aMediasEnPuesto(x, wt);
  if (medias) {
    x.pa.io.err(`pa: el worktree ${path.basename(wt)} quedó a medias (${medias.que}): no lo toco ni lo commiteo.\n`);
    return false;
  }
  if (!(await guardarPuntaSuelta(x, wt, ts || `${marcaLocal()}-${process.pid}`))) return false;
  desenlazarCaches(wt, x.ruta);
  const git = async (a: string[], extra?: Record<string, string>) => {
    const r = await g(x, wt, a, extra && { ...x.pa.env, ...extra });
    return { codigo: r.codigo, salida: r.salida };
  };
  devolverApartadas(wt);
  const { grandes } = await repartirDirs(x, wt);
  if (grandes.length) {
    const donde = (await git(["rev-parse", "--abbrev-ref", "HEAD"])).salida.trim();
    if (!(await apartarGrandes({ wt, rama: donde === "HEAD" ? "" : donde, slug: x.slug, dir: x.dir, plat: x.pa.plat, rels: grandes, err: (m) => x.pa.io.err(m) }))) return false;
  }
  const sucios = await suciosDe(x, wt);
  if (!sucios.length) return true;
  const claves = await clavesNuevas(git, wt);
  if (!claves) {
    x.pa.io.err(`pa: git no dice qué hay sin commitear en ${path.basename(wt)}: no lo toco.\n`);
    return false;
  }
  if (await soloClaves(git, sucios, claves)) {
    x.pa.io.err(avisoClaves(claves, wt));
    return true;
  }
  let anterior = await gs(x, wt, ["rev-parse", "--abbrev-ref", "HEAD"]);
  let baseH = "";
  if (anterior === "HEAD") {
    baseH = await gs(x, wt, ["rev-parse", "HEAD"]);
    anterior = `pa/${x.slug}/huerfano-${ts || `${marcaLocal()}-${process.pid}`}`;
    const r = await g(x, wt, ["checkout", "-qB", anterior]);
    if (r.codigo !== 0) {
      x.pa.io.err(`pa: no pude guardar el trabajo huérfano de ${path.basename(wt)} en '${anterior}': ${r.errores.slice(0, 300).replace(/\n/g, " ")}\npa: lo dejé como estaba; no arranco.\n`);
      return false;
    }
  }
  const fuera = await dirsDeBuildOk(x, wt);
  const excluidos = await aExcluir(git, [...fuera, ...claves]);
  if (!baseH) {
    const parche = await rescatarSiAjeno({
      git,
      wt,
      rama: anterior,
      slug: x.slug,
      dir: x.dir,
      excluidos,
      plat: x.pa.plat,
      err: (m) => x.pa.io.err(m),
    });
    if (parche === false) return false;
    if (parche) {
      if (claves.length) x.pa.io.err(avisoClaves(claves, wt));
      return true;
    }
  }
  const agregado = await g(x, wt, ["add", "-A", "--", ".", ...excluidos.map((r) => `:(exclude,literal)${r}`)]);
  if (fuera.length) x.pa.io.err(`pa: no commiteo artefactos de build del huérfano: ${fuera.join(" ")}\n`);
  if (claves.length) {
    await g(x, wt, ["--literal-pathspecs", "reset", "-q", "--", ...claves]); // el worker pudo haberlas sumado al índice
    x.pa.io.err(avisoClaves(claves, wt));
  }
  await excluirSymlinksExternos(x, wt);
  if (agregado.codigo !== 0 || !(await gOk(x, wt, ["diff", "--cached", "--quiet"]))) {
    const c = agregado.codigo === 0 ? await g(x, wt, ["commit", "-qm", `pa: huérfano de ${anterior}`]) : agregado;
    // el commit puede fallar (un hook, un `user.email` sin configurar): sin esto se anunciaba guardado y lo staged entraba en la corrida siguiente
    if (c.codigo !== 0 || !(await gOk(x, wt, ["diff", "--cached", "--quiet"]))) {
      await g(x, wt, ["reset", "-q"]);
      x.pa.io.err(`pa: no pude commitear el trabajo huérfano de ${path.basename(wt)} en '${anterior}': ${c.errores.slice(0, 300).replace(/\n/g, " ")}\npa: lo dejé sin commitear en esa rama; no arranco.\n`);
      return false;
    }
    x.pa.io.err(`pa: el worktree ${path.basename(wt)} tenía trabajo huérfano; quedó commiteado en '${anterior}'.\n`);
  }
  if (baseH) await corridaDeHuerfana(x, anterior, x.ruta, baseH);
  return true;
}

/**
 * Un `--integrar` cortado a mitad del rebase lo deja empezado en el puesto reservado. La rama no se había movido, así que se cancela;
 * si quedaron choques tocados, antes van enteros a `refs/pa/rescate/…` (no es una rama: no se integra ni se pierde). false si no pudo.
 */
export async function soltarRebaseDeIntegrar(x: Proy, wt: string): Promise<boolean> {
  if ((await aMediasEnPuesto(x, wt))?.que !== "rebase") return true;
  if (await gs(x, wt, ["ls-files", "-u"])) {
    const env = await conIdentidad(x, wt);
    const sumado = await g(x, wt, ["add", "-u"]);
    const arbol = sumado.codigo === 0 ? await g(x, wt, ["write-tree"]) : sumado;
    const commit = arbol.codigo === 0 ? await g(x, wt, ["commit-tree", arbol.salida.trim(), "-p", "HEAD", "-m", "pa: rebase de integrar cortado con choques"], env) : arbol;
    const ref = `refs/pa/rescate/integrar-${marcaLocal()}-${process.pid}`;
    const puesto = commit.codigo === 0 ? await g(x, wt, ["update-ref", ref, commit.salida.trim()]) : commit;
    if (puesto.codigo !== 0) {
      x.pa.io.err(`pa: no pude guardar lo que quedó del rebase cortado en ${wt}: ${dijoGit(puesto)}\n`);
      return false;
    }
    x.pa.io.err(`pa: había un rebase cortado con choques en ${path.basename(wt)}; cómo estaba quedó en ${ref}.\n`);
  }
  if ((await g(x, wt, ["rebase", "--abort"])).codigo === 0) return true;
  return (await g(x, wt, ["rebase", "--quit"])).codigo === 0;
}

/** `asegurar_worktree`: el worktree del puesto, creado si no existe. Requiere el candado de git. */
export async function asegurarWorktree(x: Proy, wt: string): Promise<boolean> {
  if (existsSync(path.join(wt, ".git"))) return true;
  mkdirSync(path.dirname(wt), { recursive: true });
  await g(x, x.ruta, ["worktree", "prune"]);
  if ((await g(x, x.ruta, ["worktree", "add", "--detach", wt, "HEAD"])).codigo === 0) return true;
  x.pa.io.err(`pa: no pude crear el worktree en ${wt}.\n`);
  return false;
}
