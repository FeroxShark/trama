// Worktrees y cachés de `pa` (etapa 7 del port, motor/docs/port-windows-plan.md): el worktree fijo de cada puesto, su rama
// `pa/<slug>/<ts>`, el trabajo huérfano que dejó un worker muerto, los cachés compartidos con el tree principal (node_modules,
// .venv, .env, el target de cargo) y los dirs de build que se borran al soltar el puesto. Copia de motor/bin/pa (enlazar_caches,
// desenlazar_caches, excluir_symlinks_externos, dirs_de_build, limpiar_build, compartir_memoria, wt_de_puesto, puesto_de_corrida,
// puesto_de_ruta, wt_de_rama, tomar_git, corrida_de_huerfana, adoptar_huerfanas, commitear_huerfano, asegurar_worktree,
// preparar_worktree, puesto_para_retomar, sucios_de); los comentarios largos de por qué están allá.
//
// Diferencias con el bash, por Windows:
// - los enlaces de carpeta son junctions y los de archivo hardlink o copia (base/enlaces.ts). Un hardlink o una copia de `.env`
//   no es un symlink, así que `desenlazarCaches` los reconoce comparándolos con el del tree principal (mismo inodo o mismo
//   contenido) y sólo si git no los trackea. Los de claves, además, contra la marca que se anotó al enlazar (la copia puede haber
//   quedado vieja); a un modelo de afuera nunca se le deja uno que no coincide: se aparta a la carpeta de estado.
// - los worktrees van en `%LOCALAPPDATA%\trama\wt\<slug>\<k>` (rutas cortas, MAX_PATH) salvo que PA_STATE mande; en Linux siguen
//   en `$STATE/worktrees/<slug>[@k]`.
// - el candado de git es un lock por socket (base/lock.ts) con la ruta de siempre como clave; no se ve con el `flock` del bash.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { raizWindows } from "../../rutas.ts";
import { anotarMarca, apartarArchivo, carpetaAdentro, coincideMarca, enlazarArchivo, enlazarDir, borrarSinSeguir, esLink } from "../base/enlaces.ts";
import { git, gitOk, operacionAMedias, parsearWorktrees } from "../base/git.ts";
import { tomar, type Lock } from "../base/lock.ts";
import { marcarBase, sinBase } from "./base-rama.ts";
import { pidDeCorrida, pidDeRunning } from "../base/proc.ts";
import type { Pa } from "./entorno.ts";
import { aExcluir, NOMBRES_A_MIRAR, NOMBRES_BUILD, repartir, soloDeFuera, SOLO_HERRAMIENTA, sinContar } from "./dirs-build.ts";
import { apartarGrandes, apartadasDeRama, avisoClaves, clavesNuevas, devolverApartadas, inicioDe, rescatarSiAjeno, soloClaves, type Apartada } from "./rescate.ts";
import { esOllamaNube } from "./motores/privacidad.ts";
import { slugDeNombre } from "../../slug.ts";

/** Lo que `pa <proyecto>` deja armado antes de tocar puestos y worktrees. */
export interface Proyecto {
  pa: Pa;
  /** Como lo nombró el jefe (`$proyecto`). */
  proyecto: string;
  /** El tree principal (`$ruta`, la ruta real). */
  ruta: string;
  /** La clave de estado (`slug_de`). */
  slug: string;
  /** `$STATE/<slug>`: las `.corrida`, `.puesto`, `.cola`… de este proyecto. */
  dir: string;
  /** El id de esta corrida (`AAAAMMDD-HHMMSS-pid`). */
  ts: string;
  /** El motor del worker (claude, ollama, agy, codex, dsh). Vacío = claude (--integrar y compañía). */
  motor?: string;
  /** El modelo elegido (para distinguir `ollama:…-cloud`, que corre afuera y no lleva `.env`). */
  modelo?: string;
}

const camino = (pa: Pick<Pa, "plat">) => (pa.plat === "win32" ? path.win32 : path.posix);

// ---------------------------------------------------------------- nombres

/** `escapar`: ~/llama.cpp -> -home-<usuario>-llama-cpp (como hace Claude Code con la carpeta de proyecto). */
export const escapar = (s: string) => s.replace(/[^A-Za-z0-9]/g, "-");

/** `slug_de`: ruta real -> clave de estado (basename, lo raro a `-`, en minúscula: `pa miapp` y `pa MiApp` comparten). */
export const slugDe = (ruta: string) => slugDeNombre(path.basename(ruta));

/** Sufijo de estado/lock de un puesto: 1 -> "" (los nombres de siempre), k -> "@k", aca -> "@aca". */
export const sufPuesto = (p: string | number = "1") => (String(p || "1") === "1" ? "" : `@${p}`);

/** Usa la disposición corta de Windows (`%LOCALAPPDATA%\trama\wt\<slug>\<k>`)? Sólo en win32 y sin PA_STATE (los tests lo fijan). */
const wtCorto = (pa: Pick<Pa, "plat" | "env">) => pa.plat === "win32" && !pa.env.PA_STATE;

/** La carpeta donde viven los worktrees de pa: nada fuera de ella se trata como worktree de pa (dirs_de_build). */
export const raizWorktrees = (pa: Pick<Pa, "plat" | "env" | "home" | "state">) => (wtCorto(pa) ? path.win32.join(raizWindows(pa.env, pa.home), "wt") : camino(pa).join(pa.state, "worktrees"));

/** `wt_de_puesto`: el worktree fijo del puesto k. */
export function wtDePuesto(x: Proyecto, p: string | number): string {
  if (wtCorto(x.pa)) return path.win32.join(raizWorktrees(x.pa), x.slug, String(p || "1"));
  return camino(x.pa).join(raizWorktrees(x.pa), `${x.slug}${sufPuesto(p)}`);
}

/** En Windows, realpath nativo expande aliases 8.3 y resuelve junctions. Si la ruta no existe, igual se normalizan barras y mayúsculas. */
function rutaComparadaWindows(ruta: string, real: (ruta: string) => string = realpathSync.native): string {
  const resuelta = path.win32.resolve(ruta);
  try {
    return path.win32.resolve(real(resuelta)).toLowerCase();
  } catch {
    return resuelta.toLowerCase();
  }
}

/** Igualdad de rutas: en Windows se comparan sus rutas reales sin distinguir mayúsculas ni barras. */
export const mismaRuta = (pa: Pa, a: string, b: string) =>
  pa.plat === "win32" ? rutaComparadaWindows(a) === rutaComparadaWindows(b) : a === b;

/** `puesto_de_ruta`: worktrees/<slug> -> 1, worktrees/<slug>@k -> k, cualquier otra -> aca (el tree principal). */
export function puestoDeRuta(x: Proyecto, r: string, real: (ruta: string) => string = realpathSync.native): string {
  if (!r) return "aca";
  if (x.pa.plat === "win32") {
    const ruta = rutaComparadaWindows(r, real);
    const nombre = path.win32.basename(ruta);
    const coincide = (puesto: string) => ruta === rutaComparadaWindows(wtDePuesto(x, puesto), real);
    if (wtCorto(x.pa)) {
      return (/^[0-9]+$/.test(nombre) || nombre === "integrar") && coincide(nombre) ? nombre : "aca";
    }
    if (coincide("1")) return "1";
    const prefijo = `${x.slug.toLowerCase()}@`;
    if (nombre.startsWith(prefijo)) {
      const puesto = nombre.slice(prefijo.length);
      if (puesto && coincide(puesto)) return puesto;
    }
    return "aca";
  }
  const base = wtDePuesto(x, "1");
  const realSeguro = (p: string) => {
    try {
      return real(p);
    } catch {
      return "";
    }
  };
  const dirReal = realSeguro(path.posix.dirname(base));
  const bReal = dirReal ? path.posix.join(dirReal, path.posix.basename(base)) : base;
  const rReal = realSeguro(r) || r;
  for (const [cand, ref] of [[r, base], [rReal, bReal]] as const) {
    if (cand === ref) return "1";
    if (cand.startsWith(`${ref}@`)) return cand.slice(ref.length + 1);
  }
  return "aca";
}

/** `leer_campo`: el valor de la primera línea `campo=…` de un archivo de estado (vacío si no está). */
export function leerCampo(archivo: string, campo: string): string {
  let t: string;
  try {
    t = readFileSync(archivo, "utf8");
  } catch {
    return "";
  }
  for (const l of t.split("\n")) if (l.startsWith(`${campo}=`)) return l.slice(campo.length + 1);
  return "";
}

/** `puesto_de_corrida`: el `puesto=` de la `.corrida`, o deducido de su `ruta_trabajo` (las de antes de los puestos). */
export function puestoDeCorrida(x: Proyecto, corrida: string): string {
  const p = leerCampo(corrida, "puesto");
  if (p) return p;
  return puestoDeRuta(x, leerCampo(corrida, "ruta_trabajo"));
}

// ---------------------------------------------------------------- git

const g = (x: Pick<Proyecto, "pa">, cwd: string, args: string[], extra?: Record<string, string>) => git(args, { cwd, env: extra ? { ...x.pa.env, ...extra } : x.pa.env });

/** `git rev-parse -q --verify <ref>`: ¿existe? */
const verifica = async (x: Proyecto, repo: string, ref: string) => (await g(x, repo, ["rev-parse", "-q", "--verify", ref])).codigo === 0;

/** ¿El tree principal tiene git y al menos un commit? (sin eso todo corre en el tree principal, un solo puesto). */
export const tieneHead = (x: Proyecto) => verifica(x, x.ruta, "HEAD");

/** Con qué git cuenta el tree principal. Sólo con `ok` hay worktree; `sin-git` (no está instalado) y `error` (git falla) no arrancan nada. */
export type EstadoGit = { estado: "ok" | "sin-repo" | "sin-commits" | "sin-git" } | { estado: "error"; detalle: string };

/** Por qué no hay HEAD, sin tomar cualquier falla como «no es un repo»: ahí el worker escribiría sobre los archivos originales sin avisar. */
export async function estadoGit(x: Proyecto): Promise<EstadoGit> {
  // en inglés: se mira el texto del error
  const correr = (args: string[]) => git(args, { cwd: x.ruta, env: { ...x.pa.env, LC_ALL: "C", LANGUAGE: "C" } });
  const head = await correr(["rev-parse", "-q", "--verify", "HEAD"]);
  if (head.codigo === 0) return { estado: "ok" };
  // con la carpeta borrada también da ENOENT: ésa la frena antes `proyecto-ruta`
  if ((head.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") return { estado: "sin-git" };
  const falla = (r: { errores: string; error?: Error }): EstadoGit => ({ estado: "error", detalle: (r.errores.trim() || r.error?.message || "").split(/\r?\n/)[0]!.slice(0, 300) });
  const dir = await correr(["rev-parse", "--git-dir"]);
  // sin repo de verdad; si la carpeta tiene un `.git`, el repo está y git no lo entiende
  if (dir.codigo !== 0) return /not a git repository/i.test(dir.errores) && !existsSync(path.join(x.ruta, ".git")) ? { estado: "sin-repo" } : falla(dir);
  // sin commits: HEAD apunta a una rama que todavía no existe. Si el archivo de la rama está y no se pudo leer, el repo está dañado.
  const rama = await correr(["symbolic-ref", "-q", "HEAD"]);
  if (rama.codigo !== 0) return falla(rama.errores.trim() ? rama : { errores: "HEAD no apunta a ningún commit" });
  const archivo = await correr(["rev-parse", "--git-path", rama.salida.trim()]);
  if (archivo.codigo !== 0) return falla(archivo);
  return existsSync(path.resolve(x.ruta, archivo.salida.trim())) ? { estado: "error", detalle: `no se puede leer ${rama.salida.trim()}` } : { estado: "sin-commits" };
}

/** Lo que se le dice a quien lanza cuando git no está o falla ("" si se puede arrancar). */
export function motivoSinGit(ruta: string, e: EstadoGit): string {
  const porque = "Sin git el worker cambiaría tus archivos originales, sin copia para volver atrás. No arranco.";
  if (e.estado === "sin-git")
    return `pa: no encuentro git en esta computadora. ${porque}\n    Instalalo desde https://git-scm.com/downloads, cerrá y volvé a abrir Trama, y probá de nuevo.\n`;
  if (e.estado !== "error") return "";
  const deOtro = /dubious ownership/i.test(e.detalle);
  return (
    `pa: git no pudo leer la carpeta ${ruta}. ${porque}\n    Git dice: ${e.detalle}\n` +
    (deOtro ? `    La carpeta figura a nombre de otro usuario de la computadora. Si confiás en ella: git config --global --add safe.directory "${ruta.replace(/\\/g, "/")}"\n` : "")
  );
}

/** Por qué no hubo copia, para el aviso al lanzar y el del RESULTADO. */
export const porqueSinCopia = (e: EstadoGit) => (e.estado === "sin-commits" ? "el repo todavía no tiene commits" : "esta carpeta no usa git");

/** `wt_de_rama`: el worktree donde está checkouteada una rama, o "". */
export async function wtDeRama(x: Proyecto, rama: string): Promise<string> {
  const r = await g(x, x.ruta, ["worktree", "list", "--porcelain"]);
  if (r.codigo !== 0) return "";
  return parsearWorktrees(r.salida, x.pa.plat).find((w) => w.rama === `refs/heads/${rama}`)?.ruta ?? "";
}

/** Toca el archivo del candado (el bash lo crea con `exec N>`; el barrido de `@tope@k` cuenta los que existen). */
export function tocar(archivo: string): void {
  try {
    mkdirSync(path.dirname(archivo), { recursive: true });
    if (!existsSync(archivo)) writeFileSync(archivo, "");
  } catch {
    /* sin el archivo el lock anda igual: la clave es la ruta */
  }
}

/** `tomar_git`: el candado de git del proyecto (`lock/<slug>@git`), siempre CORTO. `esperarMs` 0 = `-n`. null si sigue tomado. */
export async function tomarGit(x: Proyecto, esperarMs: number): Promise<Lock | null> {
  const f = camino(x.pa).join(x.pa.lockdir, `${x.slug}@git`);
  tocar(f);
  return tomar(f, { esperarMs, plat: x.pa.plat, env: x.pa.env });
}

// ---------------------------------------------------------------- archivos sin commitear

/** `ruta_porcelain`: la ruta de una línea de `git status --porcelain` (en un rename, el destino; sin comillas). */
export function rutaPorcelain(l: string): string {
  let r = l.slice(3);
  if (r.includes(" -> ")) r = r.slice(r.lastIndexOf(" -> ") + 4);
  if (r.endsWith('"')) r = r.slice(0, -1);
  if (r.startsWith('"')) r = r.slice(1);
  return r;
}

/** `readlink -f`: la ruta real, o "" si no resuelve. */
const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return "";
  }
};

/** ¿`p` está adentro de `dir` (no es `dir`)? */
const adentro = (pa: Pa, p: string, dir: string) => {
  const sep = pa.plat === "win32" ? "\\" : "/";
  return pa.plat === "win32" ? p.toLowerCase().startsWith((dir + sep).toLowerCase()) : p.startsWith(dir + sep);
};

/** `adentro` para una ruta ya resuelta: el puesto también se resuelve, porque a la carpeta de estado se puede llegar por un enlace. */
const enPuesto = (pa: Pa, resuelta: string, wt: string) => adentro(pa, resuelta, real(wt) || wt);

/**
 * `sucios_de`: las líneas de `git status --porcelain` que son trabajo, sin los symlinks sueltos que apuntan fuera del repo (cachés
 * enlazados) ni, en un worktree de pa, los dirs de build sueltos.
 */
export async function suciosDe(x: Proyecto, ruta: string): Promise<string[]> {
  const build = sinContar(await repartirDirs(x, ruta));
  const r = await g(x, ruta, ["status", "--porcelain"]);
  const out: string[] = [];
  for (const l of r.codigo === 0 ? r.salida.split("\n") : []) {
    if (!l) continue;
    const p = rutaPorcelain(l);
    if (build.size && (await soloDeFuera((a) => g(x, ruta, a), l, p, build))) continue;
    if (l.startsWith("??") && esLink(path.join(ruta, p.replace(/\/$/, "")))) {
      const resuelto = real(path.join(ruta, p.replace(/\/$/, "")));
      if (resuelto && !enPuesto(x.pa, resuelto, ruta)) continue;
    }
    out.push(l);
  }
  return out;
}

// ---------------------------------------------------------------- cachés

/** Los archivos y carpetas sueltos que se comparten con el tree principal (además de los node_modules). */
const COMPARTIDOS_CLAUDE = [".venv", ".env", "CLAUDE.local.md", ".claude/settings.local.json"];
/** Los compartidos que sólo lleva un worker que corre en la máquina con el binario `claude`: secretos e instrucciones locales. */
const SECRETOS_CLAUDE = COMPARTIDOS_CLAUDE.filter((f) => f !== ".venv");
/** Los que pueden traer claves: una versión que no se reconoce no se le deja a un modelo de afuera. `CLAUDE.local.md` son instrucciones. */
const CON_CLAVES = [".env", ".claude/settings.local.json"];
/** Lo que trae la otra punta de un merge, cherry-pick o rebase a medias. */
const OTRAS_PUNTAS = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REBASE_HEAD"];
const SIN_AJUSTES = new Set([".git", "node_modules", "target", ".venv"]);
/** `.env`, `.env.local`, `.env.production`…: traen claves. Los de ejemplo, no. */
const esEnv = (nombre: string) => /^\.env(\..*)?$/.test(nombre) && !/\.(example|sample|template|dist)$/.test(nombre);

/** ¿Ese motor y modelo llevan `.env` y las instrucciones locales? Sólo Claude y un Ollama que corre en la máquina (no los `…-cloud`). */
export const llevaSecretos = (motor = "", modelo = ""): boolean => {
  const m = motor || "claude";
  return m === "claude" || (m === "ollama" && !esOllamaNube(modelo));
};

/** Los node_modules del tree principal hasta profundidad 3 (`find -maxdepth 3 -type d -name node_modules -prune`), relativos. */
function nodeModules(raiz: string, tipo: "dir" | "link"): string[] {
  const out: string[] = [];
  const caminar = (d: string, rel: string, prof: number) => {
    if (prof > 3) return;
    let ents;
    try {
      ents = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.name === "node_modules" && (tipo === "dir" ? e.isDirectory() : e.isSymbolicLink())) {
        out.push(r);
        continue;
      }
      if (e.isDirectory()) caminar(path.join(d, e.name), r, prof + 1);
    }
  };
  caminar(raiz, "", 1);
  return out;
}

/** Existe algo en `p` (aunque sea un enlace roto: el bash con `-e` lo vería ausente y el `ln` fallaría; acá se deja estar). */
const hayAlgo = (p: string) => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

const MARCA_LOCK = ".pa-package-lock.json";

/** El subproyecto npm de un `node_modules` relativo ("app/node_modules" -> "app", "node_modules" -> ""). */
const dirDeNodeModules = (rel: string) => path.posix.dirname(rel.replaceAll("\\", "/")).replace(/^\.$/, "");

/** ¿Los dos archivos existen y tienen distinto contenido? */
function difieren(a: string, b: string): boolean {
  try {
    return !readFileSync(a).equals(readFileSync(b));
  } catch {
    return false;
  }
}

/**
 * `node_modules_propio`: el node_modules del tree principal sólo sirve si el worktree tiene el MISMO package-lock.json (lo normal:
 * sale del HEAD). Si difiere, compartirlo le daría al worker versiones que no son las suyas: se arma uno propio con `npm ci` en el
 * worktree (`--prefer-offline`) y se le deja adentro una copia del lockfile (`.pa-package-lock.json`, la marca de que es de pa).
 * true = quedó armado; false = se comparte con symlink/junction como siempre (lockfile igual, sin lockfile, o npm falló y se avisa).
 * `PA_NPM` cambia el npm (los tests ponen uno falso).
 */
function nodeModulesPropio(x: Proyecto, ppal: string, wt: string, rel: string): boolean {
  const dir = dirDeNodeModules(rel);
  const lp = path.join(ppal, dir, "package-lock.json");
  const lw = path.join(wt, dir, "package-lock.json");
  if (!existsSync(path.join(wt, dir, "package.json")) || !difieren(lp, lw)) return false;
  const nombre = dir || ".";
  x.pa.io.err(`pa: el package-lock.json de '${nombre}' difiere del del tree principal: armo su node_modules con 'npm ci' en el worktree.\n`);
  const win = x.pa.plat === "win32";
  const r = spawnSync(x.pa.env.PA_NPM || "npm", ["ci", "--prefer-offline", "--no-audit", "--no-fund"], {
    cwd: path.join(wt, dir),
    env: x.pa.env,
    stdio: "ignore",
    timeout: 600_000,
    windowsHide: true,
    shell: win, // npm es npm.cmd en Windows
  });
  const nm = path.join(wt, rel);
  if (r.status === 0 && existsSync(nm)) {
    try {
      copyFileSync(lw, path.join(nm, MARCA_LOCK));
    } catch {
      /* sin marca: se deja estar */
    }
    return true;
  }
  borrarSinSeguir(nm);
  x.pa.io.err(`pa: OJO: 'npm ci' falló en '${nombre}'; uso el node_modules del tree principal (puede no coincidir con el lockfile).\n`);
  return false;
}

/** `node_modules_viejo`: un node_modules propio de pa (con su marca) cuyo lockfile ya no es el del worktree se borra para rehacerlo. */
function nodeModulesViejo(wt: string, rel: string): void {
  const nm = path.join(wt, rel);
  try {
    if (lstatSync(nm).isSymbolicLink() || !lstatSync(nm).isDirectory()) return;
  } catch {
    return;
  }
  const marca = path.join(nm, MARCA_LOCK);
  if (!existsSync(marca)) return;
  const lw = path.join(wt, dirDeNodeModules(rel), "package-lock.json");
  if (!existsSync(lw) || difieren(marca, lw)) borrarSinSeguir(nm);
}

/**
 * `enlazar_caches`: los node_modules (hasta profundidad 3), `.venv` y, sólo para workers de Claude o de un Ollama que corre en
 * la máquina (no los `…-cloud`, que salen a ollama.com), `.env` y las instrucciones locales. Crea sólo lo que falta. Devuelve el
 * `CARGO_TARGET_DIR` a exportar si es un proyecto de cargo (el target se comparte por env, no por enlace).
 */
export function enlazarCaches(x: Proyecto, ppal: string, wt: string, motor = x.motor, modelo = x.modelo ?? ""): { cargoTargetDir?: string } {
  const o = { plat: x.pa.plat };
  for (const rel of nodeModules(ppal, "dir")) {
    const dest = path.join(wt, rel);
    nodeModulesViejo(wt, rel);
    if (hayAlgo(dest)) continue;
    if (nodeModulesPropio(x, ppal, wt, rel)) continue;
    try {
      enlazarDir(path.join(ppal, rel), dest, o);
    } catch {
      /* como el `ln -s` del bash: si no se puede, sigue */
    }
  }
  const lista = llevaSecretos(motor, modelo) ? COMPARTIDOS_CLAUDE : [".venv"];
  for (const f of lista) {
    const de = path.join(ppal, f);
    const a = path.join(wt, f);
    if (!existsSync(de) || hayAlgo(a)) continue;
    try {
      if (statSync(de).isDirectory()) enlazarDir(de, a, o);
      else {
        enlazarArchivo(de, a, o);
        if (SECRETOS_CLAUDE.includes(f)) anotarMarca(x.dir, wt, f);
      }
    } catch {
      /* idem */
    }
  }
  return existsSync(path.join(ppal, "Cargo.toml")) ? { cargoTargetDir: path.join(ppal, "target") } : {};
}

/** ¿`a` es la copia/hardlink que dejó enlazarCaches de `de`? (Windows: no son symlinks). */
function esCopiaDe(de: string, a: string): boolean {
  try {
    const sa = statSync(a);
    const sd = statSync(de);
    if (!sa.isFile() || !sd.isFile()) return false;
    if (sa.ino && sa.ino === sd.ino && sa.dev === sd.dev) return true;
    return sa.size === sd.size && readFileSync(a).equals(readFileSync(de));
  } catch {
    return false;
  }
}

/**
 * ¿`f` es un archivo del repo en ese puesto? "head": está en HEAD (no alcanza con el índice: un `.env` sumado sin commitear no lo es).
 * "otra": con un merge, cherry-pick o rebase a medias, lo trae la otra punta y además está en el índice: sacarlo dejaría su borrado en
 * el commit que cierre la operación. Si sólo está en el árbol de la otra punta, git no lo trajo. null si git no contesta.
 */
async function esDelRepo(x: Proyecto, wt: string, f: string): Promise<"head" | "otra" | false | null> {
  const enArbol = async (ref: string) => {
    const t = await g(x, wt, ["ls-tree", "--name-only", ref, "--", f]);
    return t.codigo === 0 ? Boolean(t.salida.trim()) : null;
  };
  const enHead = await enArbol("HEAD");
  if (enHead !== false) return enHead && "head";
  const indice = await g(x, wt, ["--literal-pathspecs", "ls-files", "--cached", "--", f]);
  if (indice.codigo !== 0) return null;
  if (!indice.salida.trim()) return false;
  // REBASE_HEAD puede quedar de un rebase ya terminado: sólo vale mientras dura
  const rebase = (await aMediasEnPuesto(x, wt))?.que === "rebase";
  for (const ref of OTRAS_PUNTAS.filter((r) => rebase || r !== "REBASE_HEAD")) {
    if ((await g(x, wt, ["rev-parse", "-q", "--verify", ref])).codigo !== 0) continue;
    const esta = await enArbol(ref);
    if (esta !== false) return esta && "otra";
  }
  return false;
}

/** ¿Lo que está sumado al índice es, tal cual, lo que trae commiteado la otra punta? */
async function comoEnLaOtraPunta(x: Proyecto, wt: string, f: string): Promise<boolean> {
  const blob = async (ref: string) => {
    const r = await g(x, wt, ["rev-parse", "-q", "--verify", `${ref}:${f}`]);
    return r.codigo === 0 ? r.salida.trim() : "";
  };
  const sumado = await blob(":0");
  for (const ref of sumado ? OTRAS_PUNTAS : []) if ((await blob(ref)) === sumado) return true;
  return false;
}

/** `f` con los enlaces internos de sus carpetas resueltos, que es como lo conoce git. Si su carpeta sale del puesto o no resuelve, `f`. */
function sinEnlaces(wt: string, f: string): string {
  try {
    const r = path.relative(realpathSync(wt), path.join(realpathSync(path.dirname(path.join(wt, f))), path.basename(f)));
    return r.startsWith("..") || path.isAbsolute(r) ? f : r.replaceAll("\\", "/");
  } catch {
    return f;
  }
}

/**
 * Los archivos de claves que no están en la lista de compartidos, en disco o en el índice: los `.env` y `.env.*` (menos los de
 * ejemplo) de la raíz y de las subcarpetas, y los `.claude/settings.local.json` de las subcarpetas. Los deja en el puesto la corrida
 * que los creó. No entra en enlaces, en dirs de herramienta ni en otros repos (un submódulo tiene los suyos).
 */
async function clavesSueltas(x: Proyecto, wt: string): Promise<string[]> {
  const ajustes = ".claude/settings.local.json";
  const i = await g(x, wt, ["ls-files", "-z", "--cached", "--", ":(glob)**/.env", ":(glob)**/.env.*", `:(glob)*/**/${ajustes}`]);
  const out = new Set(i.codigo === 0 ? i.salida.split("\0").filter((f) => f && (f.endsWith(ajustes) || esEnv(path.posix.basename(f)))) : []);
  const caminar = (rel: string) => {
    let ents;
    try {
      ents = readdirSync(path.join(wt, rel), { withFileTypes: true });
    } catch {
      return;
    }
    if (rel) {
      if (ents.some((e) => e.name === ".git")) return;
      if (hayAlgo(path.join(wt, rel, ajustes))) out.add(`${rel}/${ajustes}`);
    }
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (!e.isDirectory()) {
        if (esEnv(e.name)) out.add(r);
      } else if (!SIN_AJUSTES.has(e.name)) caminar(r);
    }
  };
  caminar("");
  return [...out].filter((f) => !COMPARTIDOS_CLAUDE.includes(f));
}

/**
 * `desenlazar_caches`: saca del worktree los enlaces que puso enlazarCaches, SIEMPRE antes de tocar HEAD (commit huérfano,
 * checkout). Los `.env` y compañía que quedaron como archivo común (en Windows, hardlink o copia) también se sacan si git no los
 * trackea y son iguales a los del tree principal (`ppal` hace falta para eso) o a lo que se enlazó (la marca). Un `.env` o
 * `settings.local.json` que no coincide con ninguno, si el modelo de `x` corre afuera, se aparta a la carpeta de estado (también los
 * de `clavesSueltas`: `.env.*` y los de las subcarpetas). Con `soloSecretos`, sólo `.env`, `CLAUDE.local.md` y
 * `.claude/settings.local.json` (los node_modules y `.venv` quedan): para un modelo que corre afuera sin tocar HEAD. Nunca en el
 * tree principal: ahí están los originales. Con `antesDeCambiar` (el puesto todavía está en la rama vieja) un enlace versionado que
 * apunta afuera no frena: la rama nueva puede no tenerlo, y la última mirada lo ve si lo tiene. En `apartados` anota lo que apartó.
 *
 * false = a ese modelo le quedaría a la vista un archivo de claves que no se pudo sacar: no hay que arrancarlo.
 */
export async function desenlazarCaches(x: Proyecto, wt: string, ppal = x.ruta, o: { soloSecretos?: boolean; antesDeCambiar?: boolean; apartados?: string[] } = {}): Promise<boolean> {
  if (path.resolve(wt) === path.resolve(ppal) || (real(wt) && real(wt) === real(ppal))) return true;
  for (const rel of o.soloSecretos ? [] : nodeModules(wt, "link")) {
    try {
      borrarSinSeguir(path.join(wt, rel));
    } catch {
      /* rm -f */
    }
  }
  const afuera = !llevaSecretos(x.motor, x.modelo);
  const quien = x.modelo || x.motor;
  let pasa = true;
  const sueltas = afuera ? await clavesSueltas(x, wt) : [];
  for (const f of [...(o.soloSecretos ? SECRETOS_CLAUDE : COMPARTIDOS_CLAUDE), ...sueltas]) {
    // a un versionado se puede llegar por un enlace interno (`app/.claude -> ../.claude`): a git se le pregunta por su ruta real
    const rel = sinEnlaces(wt, f);
    const p = path.join(wt, rel);
    const suelta = sueltas.includes(f);
    const secreto = suelta || SECRETOS_CLAUDE.includes(f);
    const conClaves = suelta || CON_CLAVES.includes(f);
    const noSale = (porque: string, salida = "") => {
      if (!afuera || !conClaves) return;
      pasa = false;
      x.pa.io.err(`pa: no pude apartar ${f} de ${wt} (${porque}): no arranco ${quien}.${salida}\n`);
    };
    const porQue = (e: unknown) => (e as NodeJS.ErrnoException).code ?? "falló";
    const fueraDelIndice = async () => {
      if ((await g(x, wt, ["--literal-pathspecs", "reset", "-q", "--", rel])).codigo !== 0) noSale("quedó sumado al índice de git");
    };
    // sin archivo (o con un enlace) en disco, el índice puede seguir guardando lo que se sumó sin commitear
    const limpiarIndice = async () => {
      if (!afuera || !conClaves) return;
      const i = await g(x, wt, ["--literal-pathspecs", "ls-files", "--cached", "--", rel]);
      if (i.codigo !== 0) return noSale("git no dice si está sumado al índice");
      if (!i.salida.trim()) return;
      const repo = await esDelRepo(x, wt, rel);
      if (repo === null) noSale("git no dice si es del repo");
      else if (!repo) await fueraDelIndice();
    };
    let st;
    try {
      st = lstatSync(p);
    } catch (e) {
      if (porQue(e) !== "ENOENT" && porQue(e) !== "ENOTDIR") noSale(porQue(e));
      else await limpiarIndice();
      continue;
    }
    // una carpeta de arriba que es un enlace hacia afuera (`.claude` al del tree principal): no se sigue, ni para un enlace
    if (!carpetaAdentro(wt, rel)) {
      noSale(
        "su carpeta es un enlace hacia afuera del puesto",
        ` Para seguir, lanzalo con un modelo de Claude, o sacá del proyecto el enlace \`${path.posix.dirname(f)}\` o el \`${path.posix.basename(f)}\` de la carpeta a la que apunta.`,
      );
      continue;
    }
    if (st.isSymbolicLink()) {
      try {
        // uno versionado no se borra (quedaría la baja en git). El que puso `pa`, al original, sale siempre
        if (conClaves && readlinkSync(p) !== path.join(ppal, f) && (await esDelRepo(x, wt, rel))) {
          const destino = real(p); // "" si no llega a nada: no muestra nada
          if (destino && !o.antesDeCambiar && !enPuesto(x.pa, destino, wt))
            noSale("es un enlace versionado que apunta afuera del puesto", ` Para seguir, lanzalo con un modelo de Claude, o sacá del proyecto el enlace \`${f}\`.`);
          continue;
        }
        borrarSinSeguir(p);
        await limpiarIndice();
      } catch (e) {
        noSale(porQue(e));
      }
      continue;
    }
    if (!st.isFile() || (!secreto && x.pa.plat !== "win32")) continue;
    const repo = await esDelRepo(x, wt, rel);
    if (repo === null) noSale("git no dice si es del repo");
    const esCopia = () => esCopiaDe(path.join(ppal, f), p) || (secreto && coincideMarca(x.dir, wt, f));
    // lo trae la otra punta, pero encima está la copia del original: se saca y git vuelve a poner la suya (sin tocar el índice)
    if (repo === "otra" && afuera && conClaves && esCopia()) {
      try {
        unlinkSync(p);
        await g(x, wt, ["checkout-index", "-f", "--", rel]); // con un choque sin resolver no pone nada: queda sacado
        // si lo que puso no es la versión de la otra punta, es lo que sumó el worker (un `git add -A` sobre la copia): sale del disco y
        // del índice. No se compara con el original, que git pudo guardar con otros fines de línea
        if (hayAlgo(p) && !(await comoEnLaOtraPunta(x, wt, rel))) {
          const donde = apartarArchivo(x.dir, wt, rel);
          o.apartados?.push(f);
          x.pa.io.err(`pa: ${f} de ${path.basename(wt)} tenía sumado al índice algo que no trae la otra rama: lo aparté a ${donde} para que ${quien} no lo lea.\n`);
          await fueraDelIndice();
        }
      } catch (e) {
        noSale(porQue(e));
      }
    }
    if (repo !== false) continue;
    try {
      if (esCopia()) unlinkSync(p);
      else if (afuera && conClaves) {
        const donde = apartarArchivo(x.dir, wt, rel);
        o.apartados?.push(f);
        x.pa.io.err(`pa: ${f} de ${path.basename(wt)} no es igual al del proyecto: lo aparté a ${donde} para que ${quien} no lo lea.\n`);
      } else continue;
      // si estaba sumado al índice, también sale de ahí
      await fueraDelIndice();
    } catch (e) {
      noSale(porQue(e));
    }
  }
  return pasa;
}

/** `excluir_symlinks_externos`: saca del staging todo symlink que resuelva FUERA del worktree, venga de donde venga. */
export async function excluirSymlinksExternos(x: Proyecto, wt: string): Promise<void> {
  const r = await g(x, wt, ["diff", "--cached", "--name-only"]);
  for (const p of r.codigo === 0 ? r.salida.split("\n").filter(Boolean) : []) {
    const modo = (await g(x, wt, ["ls-files", "-s", "--", p])).salida.split(" ")[0];
    if (modo !== "120000") continue;
    const resuelto = real(path.join(wt, p));
    if (!resuelto || !enPuesto(x.pa, resuelto, wt)) {
      await g(x, wt, ["reset", "-q", "--", p]);
      x.pa.io.err(`pa: OJO: '${p}' es un symlink que apunta fuera del worktree (${resuelto}); no lo commiteo.\n`);
    }
  }
}

/**
 * `dirs_de_build`: los dirs de build/cache de un worktree de pa (relativos), por nombre o por tener CACHEDIR.TAG; nunca enlaces ni
 * uno con archivos trackeados ni un `target`/`dist` con código que git no conoce (dirs-build.ts), y sólo adentro de la carpeta de worktrees. Con `borrar`, un CACHEDIR.TAG que no es de cargo
 * (.rustc_info.json) no cuenta (huggingface también lo pone).
 */
export async function dirsDeBuild(x: Proyecto, wt: string, borrar = false): Promise<string[]> {
  const r = await repartirDirs(x, wt, borrar);
  return borrar ? r.borrables : r.fuera;
}

async function repartirDirs(x: Proyecto, wt: string, borrar = false): ReturnType<typeof repartir> {
  if (!adentro(x.pa, wt, raizWorktrees(x.pa)) || !existsSync(path.join(wt, ".git"))) return { fuera: [], borrables: [], grandes: [] };
  const cands: string[] = [];
  const caminar = (d: string, rel: string, prof: number) => {
    if (prof > 4) return;
    let ents;
    try {
      ents = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (e.name === ".git" || !e.isDirectory()) continue;
      const abs = path.join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (NOMBRES_A_MIRAR.has(e.name) || existsSync(path.join(abs, "CACHEDIR.TAG"))) {
        if (!borrar || NOMBRES_A_MIRAR.has(e.name) || existsSync(path.join(abs, ".rustc_info.json"))) cands.push(r);
        continue;
      }
      caminar(abs, r, prof + 1);
    }
  };
  caminar(wt, "", 1);
  return repartir((a) => g(x, wt, a), wt, cands);
}

/** Salidas de herramientas que se vuelven a armar solas, además de `NOMBRES_BUILD`. Las ambiguas (`build`, `out`) no están: pueden ser de alguien. */
const SALIDAS_CONOCIDAS = new Set(["dist-electron", ".next", ".nuxt", ".turbo", ".vite", ".parcel-cache", ".pytest_cache", ".mypy_cache", ".ruff_cache", "coverage"]);
const SUELTOS_CONOCIDOS = /\.(tsbuildinfo|pyc)$/;

/**
 * Los archivos nuevos o ignorados por git de un worktree que no puso `pa` ni son salidas de compilación: un `.env` escrito a mano, una base
 * local, notas. `git status` a secas no muestra los ignorados, ni los nuevos si git tiene `status.showUntrackedFiles=no`. Corta en
 * `tope`; null si no se pudo mirar.
 */
export async function archivosAjenos(x: Proyecto, wt: string, ppal: string, tope = 3): Promise<string[] | null> {
  const r = await g(x, wt, ["status", "--porcelain", "-z", "--untracked-files=all", "--ignored=matching"]);
  if (r.codigo !== 0) return null;
  const builds = await dirsDeBuild(x, wt, true); // `fuera` trae carpetas que pueden ser trabajo
  const dePa = (rel: string, ignorado: boolean) => {
    if (rel.split("/").some((s) => (ignorado ? NOMBRES_BUILD : SOLO_HERRAMIENTA).has(s) || SALIDAS_CONOCIDAS.has(s)) || SUELTOS_CONOCIDOS.test(rel)) return true;
    if (builds.some((b) => rel === b || rel.startsWith(`${b}/`))) return true;
    return COMPARTIDOS_CLAUDE.includes(rel) && (esLink(path.join(wt, rel)) || esCopiaDe(path.join(ppal, rel), path.join(wt, rel)));
  };
  const ajenos: string[] = [];
  const mirar = (rel: string, ignorado: boolean): void => {
    if (ajenos.length >= tope || dePa(rel, ignorado)) return;
    const abs = path.join(wt, rel);
    let dir: boolean;
    try {
      dir = lstatSync(abs).isDirectory(); // un enlace no se sigue: cuenta como archivo
    } catch {
      return void ajenos.push(rel); // no se pudo mirar (en Linux, un nombre que no es UTF-8): puede ser de alguien
    }
    if (!dir) return void ajenos.push(rel);
    // una carpeta ignorada entera sale en un solo renglón: adentro puede haber sólo lo de pa (`.claude/settings.local.json`)
    let ns: string[];
    try {
      ns = readdirSync(abs);
    } catch {
      return void ajenos.push(rel);
    }
    for (const n of ns) mirar(`${rel}/${n}`, ignorado);
  };
  for (const l of r.salida.split("\0")) if (/^(\?\?|!!) /.test(l)) mirar(l.slice(3).replace(/\/$/, ""), l.startsWith("!!"));
  return ajenos;
}

/** `limpiar_build`: borra los dirs de build de un worktree de pa sin atravesar enlaces. El que llama tiene el puesto. */
export async function limpiarBuild(x: Proyecto, wt: string): Promise<void> {
  for (const rel of await dirsDeBuild(x, wt, true)) {
    try {
      borrarSinSeguir(path.join(wt, rel));
    } catch {
      /* `|| true` */
    }
  }
}

/** Entradas de `status --porcelain -z --no-renames`: rutas literales, con las bajas incluidas. */
export function rutasParaCommit(sucios: string[], excluidos: string[]): string[] {
  return sucios.map((l) => l.slice(3)).filter((r) => r && !r.endsWith("/") &&
    !excluidos.some((fuera) => r === fuera || r.startsWith(`${fuera}/`)));
}

/** Guarda el trabajo de un worker que no puede escribir en git. El que llama todavía tiene el puesto. */
export async function commitearCambiosDelWorker(x: Proyecto, wt: string, rama: string): Promise<void> {
  const opciones = { cwd: wt, env: x.pa.env };
  const estado = await gitOk(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"], opciones);
  if (!estado) return;
  // un `commit --only` de un archivo en choque lo da por resuelto, con las marcas adentro
  if (await gitOk(["ls-files", "-u"], opciones)) throw new Error("hay choques sin resolver: no commiteo las marcas");
  const sucios = estado.split("\0");
  const claves = await clavesNuevas((a) => g(x, wt, a), wt);
  if (!claves) throw new Error("git no dice qué hay sin commitear");
  if (claves.length) x.pa.io.err(avisoClaves(claves, wt));
  const fuera = [...await dirsDeBuild(x, wt), ...nodeModules(wt, "link"), ...claves];
  if (esLink(path.join(wt, ".venv"))) fuera.push(".venv");
  const rutas = rutasParaCommit(sucios, fuera);
  if (!rutas.length) return;
  if (await gitOk(["symbolic-ref", "--quiet", "HEAD"], opciones) !== `refs/heads/${rama}`) {
    throw new Error(`el worktree ya no está en la rama ${rama}`);
  }
  const pathspec = ["--pathspec-from-file=-", "--pathspec-file-nul"];
  const nuevas = rutasParaCommit(sucios.filter((l) => l.startsWith("??")), fuera);
  // -N alcanza para que commit --only conozca los archivos nuevos, sin pisar lo que ya estaba en el índice.
  if (nuevas.length) await gitOk(["--literal-pathspecs", "add", "-N", ...pathspec], { ...opciones, input: `${nuevas.join("\0")}\0` });
  await gitOk(["--literal-pathspecs", "commit", "--only", "-qm", `pa: cambios del worker (${x.ts})`, ...pathspec], {
    ...opciones, input: `${rutas.join("\0")}\0`,
  });
}

/** La carpeta de proyectos de Claude (`$PROJ`): `PA_PROJ`, o `projects` dentro de `CLAUDE_CONFIG_DIR` (o de `~/.claude`). */
export const carpetaProyectosClaude = (pa: Pa) => pa.env.PA_PROJ || camino(pa).join(pa.env.CLAUDE_CONFIG_DIR || camino(pa).join(pa.home, ".claude"), "projects");

/** `compartir_memoria`: la memoria de proyecto de Claude del worktree apunta a la del tree principal. */
export function compartirMemoria(x: Proyecto, ppal: string, wt: string): void {
  const proj = carpetaProyectosClaude(x.pa);
  const de = path.join(proj, escapar(ppal), "memory");
  const a = path.join(proj, escapar(wt));
  mkdirSync(de, { recursive: true });
  mkdirSync(a, { recursive: true });
  if (!hayAlgo(path.join(a, "memory"))) {
    try {
      enlazarDir(de, path.join(a, "memory"), { plat: x.pa.plat });
    } catch {
      /* como el ln */
    }
  }
}

// ---------------------------------------------------------------- huérfanos

/** La hora local como `date +%Y%m%d-%H%M%S`. */
const fechaId = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/** `corrida_de_huerfana`: la `.corrida` mínima de una rama huérfana, para que --ramas/--integrar/--descartar la vean. */
export async function corridaDeHuerfana(x: Pick<Proyecto, "proyecto" | "dir" | "pa">, rama: string, repo: string, base?: string): Promise<void> {
  const id = rama.slice(rama.lastIndexOf("/") + 1);
  const f = path.join(x.dir, `${id}.corrida`);
  if (existsSync(f)) return;
  let b = base ?? "";
  if (!b) {
    const r = await g(x, repo, ["merge-base", "HEAD", rama]);
    b = r.codigo === 0 ? r.salida.replace(/\n$/, "") : "";
  }
  try {
    writeFileSync(f, `ruta_trabajo=${repo}\nrama=${rama}\nbase=${b}\nproyecto=${x.proyecto}\norigen=\nleer=0\npuesto=\njefe=\njefe_id=\n`);
  } catch {
    /* || true */
  }
}

/** `adoptar_huerfanas`: las ramas `pa/<slug>/huerfano-*` que quedaron sin su `.corrida`. */
export async function adoptarHuerfanas(x: Proyecto): Promise<void> {
  const r = await g(x, x.ruta, ["branch", "--list", `pa/${x.slug}/huerfano-*`, "--format=%(refname:short)"]);
  for (const rama of r.codigo === 0 ? r.salida.split("\n").filter(Boolean) : []) await corridaDeHuerfana(x, rama, x.ruta);
}

// ---------------------------------------------------------------- lo que quedó a medias

/** Algo que un worker dejó a medias en un puesto: qué es y de qué rama ("" si no es de ninguna). */
export interface AMedias {
  que: string;
  rama: string;
}

/** Un rebase, merge, cherry-pick… sin terminar, o choques sin resolver (un `stash pop`), en ese worktree; null si no hay. */
export async function aMediasEnPuesto(x: Pick<Proyecto, "pa">, wt: string): Promise<AMedias | null> {
  const d = await g(x, wt, ["rev-parse", "--absolute-git-dir"]);
  if (d.codigo !== 0) return null;
  const gitDir = d.salida.replace(/\r?\n$/, "");
  let que = operacionAMedias(gitDir);
  if (!que && (await g(x, wt, ["ls-files", "-u"])).salida.trim()) que = "choque sin resolver";
  if (!que) return null;
  let rama = "";
  for (const f of ["rebase-merge/head-name", "rebase-apply/head-name"]) {
    try {
      rama ||= readFileSync(path.join(gitDir, f), "utf8").trim();
    } catch {
      /* no es un rebase */
    }
  }
  rama ||= (await g(x, wt, ["symbolic-ref", "-q", "HEAD"])).salida.trim();
  return { que, rama: rama.startsWith("refs/heads/") ? rama.slice("refs/heads/".length) : "" };
}

/** ¿Lo que quedó a medias es de la rama de la corrida que se retoma? */
function esDeLaRetomada(x: Pick<Proyecto, "dir">, m: AMedias, retomada: string): boolean {
  return Boolean(retomada) && retomada !== "-" && Boolean(m.rama) && leerCampo(path.join(x.dir, `${retomada}.corrida`), "rama") === m.rama;
}

/** Por qué no se toca ese worktree y cómo se sale. */
function porqueAMedias(x: Pick<Proyecto, "proyecto" | "slug">, wt: string, m: AMedias): string {
  const choque = m.que === "choque sin resolver";
  const que = choque ? "choques sin resolver" : `un ${m.que} a medias`;
  const id = m.rama.startsWith(`pa/${x.slug}/`) ? m.rama.slice(`pa/${x.slug}/`.length) : "";
  const salidas = [
    id ? `terminalo con: pa '${x.proyecto}' --seguir --id ${id} 'terminá lo que quedó a medias, commiteá y reportá'` : "",
    choque ? `resolvelo a mano en ${wt}` : `cancelalo a mano (se pierde lo resuelto): git -C '${wt}' ${m.que} --abort`,
  ].filter(Boolean);
  return `tiene ${que}${m.rama ? ` de la rama ${m.rama}` : ""}; no lo toco ni lo commiteo, puede tener trabajo. Para liberarlo, ${salidas.join("; o ")}.`;
}

/** Por qué una corrida que retoma `retomada` ("" = nueva) no puede usar ese puesto, o "". Lo mira la admisión, con el puesto ya tomado. */
export async function trabaDePuesto(x: Proyecto, puesto: string, retomada: string): Promise<string> {
  const wt = wtDePuesto(x, puesto);
  if (!existsSync(path.join(wt, ".git"))) return "";
  const m = await aMediasEnPuesto(x, wt);
  return m && !esDeLaRetomada(x, m, retomada) ? porqueAMedias(x, wt, m) : "";
}

/** ¿`--descartar` tiró esa punta? (integradas.tsv: la acción en la columna 10, la punta en la 7.) */
function puntaDescartada(pa: Pa, sha: string): boolean {
  try {
    return readFileSync(path.join(pa.state, "integradas.tsv"), "utf8").split("\n").some((l) => {
      const c = l.split("\t");
      return c[9] === "descartada" && c[6] === sha;
    });
  } catch {
    return false;
  }
}

/**
 * Commits en HEAD suelto que ninguna rama ni tag tiene: antes de mover el puesto quedan en `pa/<slug>/huerfano-<id>`. No son trabajo
 * del puesto una punta descartada ni un commit que la rama principal tuvo (enmendado o rebasado). false si no se pudieron guardar.
 */
export async function guardarPuntaSuelta(x: Pick<Proyecto, "pa" | "proyecto" | "ruta" | "slug" | "dir">, wt: string, id: string): Promise<boolean> {
  if ((await g(x, wt, ["symbolic-ref", "-q", "HEAD"])).codigo === 0) return true;
  const punta = await g(x, wt, ["rev-parse", "-q", "--verify", "HEAD"]);
  if (punta.codigo !== 0) return true;
  const sha = punta.salida.trim();
  const refs = await g(x, wt, ["for-each-ref", "--contains", sha, "--count=1", "--format=%(refname)", "refs/heads", "refs/remotes", "refs/tags"]);
  if (refs.codigo === 0 && refs.salida.trim()) return true;
  if (puntaDescartada(x.pa, sha)) return true;
  const deLaPrincipal = await g(x, x.ruta, ["log", "-g", "--format=%H", "HEAD"]);
  if (deLaPrincipal.codigo === 0 && deLaPrincipal.salida.split(/\r?\n/).includes(sha)) return true;
  const rama = `pa/${x.slug}/huerfano-${id}`;
  const r = await g(x, x.ruta, ["branch", "-q", rama, sha]);
  if (r.codigo !== 0) {
    x.pa.io.err(`pa: el worktree ${path.basename(wt)} tiene commits sin rama y no pude crear '${rama}': ${r.errores.slice(0, 300).replace(/\n/g, " ")}\npa: no lo toco.\n`);
    return false;
  }
  await corridaDeHuerfana(x, rama, x.ruta);
  x.pa.io.err(`pa: el worktree ${path.basename(wt)} tenía commits que no estaban en ninguna rama; quedaron en '${rama}'.\n`);
  return true;
}

/**
 * `commitear_huerfano`: lo que quedó sin commitear en un worktree de pa (un worker que murió) se commitea entero en la rama que
 * estaba (o en `pa/<slug>/huerfano-<ts>` si estaba en HEAD suelto), sin dirs de build ni symlinks externos. Requiere el candado
 * de git.
 */
export async function commitearHuerfano(x: Proyecto, wt: string, apartados?: string[]): Promise<boolean> {
  const medias = await aMediasEnPuesto(x, wt);
  if (medias) {
    x.pa.io.err(`pa: el worktree ${path.basename(wt)} ${porqueAMedias(x, wt, medias)}\n`);
    return false;
  }
  if (!(await guardarPuntaSuelta(x, wt, x.ts || `${fechaId()}-${process.pid}`))) return false;
  if (!(await desenlazarCaches(x, wt, x.ruta, { antesDeCambiar: true, apartados }))) return false;
  const git = async (a: string[], extra?: Record<string, string>) => {
    const r = await g(x, wt, a, extra);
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
  let anterior = (await g(x, wt, ["rev-parse", "--abbrev-ref", "HEAD"])).salida.replace(/\n$/, "");
  let baseH = "";
  if (anterior === "HEAD") {
    baseH = (await g(x, wt, ["rev-parse", "HEAD"])).salida.replace(/\n$/, "");
    anterior = `pa/${x.slug}/huerfano-${x.ts || `${fechaId()}-${process.pid}`}`;
    const r = await g(x, wt, ["checkout", "-qB", anterior]);
    if (r.codigo !== 0) {
      x.pa.io.err(`pa: no pude guardar el trabajo huérfano de ${path.basename(wt)} en '${anterior}': ${r.errores.slice(0, 300).replace(/\n/g, " ")}\npa: lo dejé como estaba; no arranco.\n`);
      return false;
    }
  }
  const fuera = await dirsDeBuild(x, wt);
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
  if (agregado.codigo !== 0 || (await g(x, wt, ["diff", "--cached", "--quiet"])).codigo !== 0) {
    const c = agregado.codigo === 0 ? await g(x, wt, ["commit", "-qm", `pa: huérfano de ${anterior}`]) : agregado;
    // el commit puede fallar (un hook, un `user.email` sin configurar): sin esto se anunciaba guardado y lo staged entraba en la corrida siguiente
    if (c.codigo !== 0 || (await g(x, wt, ["diff", "--cached", "--quiet"])).codigo !== 0) {
      await g(x, wt, ["reset", "-q"]);
      x.pa.io.err(`pa: no pude commitear el trabajo huérfano de ${path.basename(wt)} en '${anterior}': ${c.errores.slice(0, 300).replace(/\n/g, " ")}\npa: lo dejé sin commitear en esa rama; no arranco.\n`);
      return false;
    }
    x.pa.io.err(`pa: el worktree ${path.basename(wt)} tenía trabajo huérfano; quedó commiteado en '${anterior}'.\n`);
  }
  if (baseH) await corridaDeHuerfana(x, anterior, x.ruta, baseH);
  return true;
}

// ---------------------------------------------------------------- crear / reusar

/** El directorio git común (el `.git` del repo, sea el tree principal o uno de sus worktrees), como ruta real; "" si no se puede leer. */
async function gitComun(x: Proyecto, cwd: string): Promise<string> {
  const r = await g(x, cwd, ["rev-parse", "--git-common-dir"]);
  if (r.codigo !== 0) return "";
  const d = path.resolve(cwd, r.salida.replace(/\n$/, ""));
  try {
    return realpathSync(d);
  } catch {
    return d;
  }
}

/**
 * Marca de dueño de `$STATE/<slug>`: el archivo `ruta` con la ruta real del proyecto. Dos proyectos con la misma carpeta final
 * (`/a/demo` y `/b/demo`) comparten slug y por tanto estado, worktree y cola: sin esto se pisan (PA-CLI-3). Devuelve false (con el
 * aviso ya dado) si el estado es de OTRO repositorio que existe. Se llama al lanzar, antes de tomar puesto; nunca en `--hilos`.
 */
export async function guardarDuenoDelEstado(x: Proyecto): Promise<boolean> {
  const marca = path.join(x.dir, "ruta");
  const mia = x.ruta;
  const leerMarca = (): string => {
    try {
      return readFileSync(marca, "utf8").split(/\r?\n/)[0]!.trim();
    } catch {
      return "";
    }
  };
  let anotada = leerMarca();
  if (!anotada) {
    // sin marca: este proyecto la reclama (`wx`: si otro proceso la escribió justo ahora, se mira de nuevo)
    try {
      mkdirSync(x.dir, { recursive: true });
      writeFileSync(marca, `${mia}\n`, { flag: "wx" });
      return true;
    } catch {
      anotada = leerMarca();
      if (!anotada) return true;
    }
  }
  if (mismaRuta(x.pa, anotada, mia)) return true;
  if (!existsSync(anotada)) {
    // el proyecto se movió: la marca pasa a la ruta nueva
    try {
      writeFileSync(marca, `${mia}\n`);
    } catch {
      // sin escribir sigue andando; la guarda de `asegurarWorktree` es el respaldo
    }
    return true;
  }
  const [suyo, mio] = [await gitComun(x, anotada), await gitComun(x, mia)];
  if (suyo && mio && mismaRuta(x.pa, suyo, mio)) return true;
  x.pa.io.err(
    `pa: el estado '${x.slug}' ya es del proyecto en ${anotada}, y ${mia} es otro repositorio con el mismo nombre de carpeta ('${x.slug}'): comparten worktrees, cola y sesiones y se pisarían. No arranco. Renombrá una carpeta.\n`,
  );
  return false;
}

/** `asegurar_worktree`: el worktree de un puesto, creado (en HEAD suelto) si no existe. Requiere el candado de git. */
export async function asegurarWorktree(x: Proyecto, wt: string): Promise<boolean> {
  if (existsSync(path.join(wt, ".git"))) {
    // Dos proyectos con la misma carpeta final (`/a/demo` y `/b/demo`) comparten slug y por tanto este worktree: si es de OTRO repo, no se usa.
    const [suyo, mio] = [await gitComun(x, wt), await gitComun(x, x.ruta)];
    if (!suyo || !mio || !mismaRuta(x.pa, suyo, mio)) {
      x.pa.io.err(`pa: el worktree ${wt} es de otro repositorio (${suyo || "desconocido"}), no de '${x.ruta}': dos proyectos comparten el nombre de carpeta '${x.slug}'. No arranco.\n`);
      return false;
    }
    return true;
  }
  mkdirSync(path.dirname(wt), { recursive: true });
  // si alguien borró el directorio a mano, git lo sigue teniendo registrado y el `add` falla
  await g(x, x.ruta, ["worktree", "prune"]);
  const r = await g(x, x.ruta, ["worktree", "add", "--detach", wt, "HEAD"]);
  if (r.codigo !== 0) {
    x.pa.io.err(`pa: no pude crear el worktree en ${wt}.\n`);
    return false;
  }
  return true;
}

export interface Trabajo {
  /** 0, o 87 si no se pudo preparar el worktree (nunca cae al tree principal). */
  codigo: 0 | 87;
  /** Dónde corre el worker: el worktree o el tree principal. */
  rutaTrabajo: string;
  rama: string;
  base: string;
  usaWorktree: boolean;
  /** El worker escribe sobre los archivos originales porque no hay git del que sacar una copia: el porqué (`porqueSinCopia`). */
  sinCopia?: string;
  /** El `CARGO_TARGET_DIR` a exportar al worker (proyectos de cargo con worktree). */
  cargoTargetDir?: string;
  /** Archivos de claves nuevos que ya estaban en el puesto antes de esta corrida: no son suyos. */
  clavesAjenas?: string[];
  /** Al retomar un puesto que quedó a medias: qué es. Se entra sin tocar nada. */
  aMedias?: string;
  /** Al retomar: las carpetas enormes que esa rama dejó sin commitear y ya no están en el puesto (rescate.ts). */
  apartadas?: Apartada[];
  /** Al retomar: los archivos de claves que `pa` apartó de la carpeta de trabajo. Sólo los nombres. */
  clavesApartadas?: string[];
}

/** El renglón con el porqué de git (un archivo suelto del puesto que la rama principal ya trae, por ejemplo). */
const queDijoGit = (r: { errores: string } | null) => (r?.errores.trim() ? `    git dijo: ${r.errores.trim().replace(/\s+/g, " ").slice(0, 300)}\n` : "");

/**
 * `preparar_worktree`: deja el worktree del puesto (ya tomado) listo. Con `retomada` (el ts de una corrida) vuelve a ESA rama;
 * sin ella, rama nueva `pa/<slug>/<ts>` desde el HEAD del tree principal. --leer, el tree principal (`aca`) y los proyectos sin
 * git o sin commits corren en el tree principal. Con `desde` (--base), la rama nueva sale de esa rama local. Si no puede (también si git falta o falla), 87 (con el aviso ya dado).
 */
export async function prepararWorktree(x: Proyecto, retomada: string, puesto: string, o: { leer?: boolean; desde?: string } = {}): Promise<Trabajo> {
  const ppal: Trabajo = { codigo: 0, rutaTrabajo: x.ruta, rama: "", base: "", usaWorktree: false };
  if (o.leer || puesto === "aca") return ppal;
  const e = await estadoGit(x);
  const motivo = motivoSinGit(x.ruta, e);
  if (motivo) {
    x.pa.io.err(motivo);
    return { ...ppal, codigo: 87 };
  }
  if (e.estado !== "ok") {
    if (!o.desde) return { ...ppal, sinCopia: porqueSinCopia(e) };
    x.pa.io.err(`pa: sin copia de trabajo no puedo salir de '${o.desde}' (--base). NO arranco.\n`);
    return { ...ppal, codigo: 87 };
  }
  const wt = wtDePuesto(x, puesto);
  const candado = await tomarGit(x, 60_000);
  if (!candado) {
    x.pa.io.err(`pa: el candado de git de '${x.slug}' (${path.join(x.pa.lockdir, `${x.slug}@git`)}) sigue tomado después de 60s. No arranco.\n`);
    return { ...ppal, codigo: 87 };
  }
  const fallo = async (msg: string): Promise<Trabajo> => {
    await candado.liberar();
    enlazarCaches(x, x.ruta, wt);
    x.pa.io.err(msg);
    return { ...ppal, codigo: 87 };
  };
  try {
    if (!(await asegurarWorktree(x, wt))) {
      await candado.liberar();
      return { ...ppal, codigo: 87 };
    }
    // si el trabajo huérfano no quedó guardado, no se sigue: la rama y sus cambios se conservan y no nace otra corrida encima
    // Lo que la corrida que se retoma dejó a medias es suyo: entra como está, sin commitear ni cambiar de rama.
    const medias = await aMediasEnPuesto(x, wt);
    const suya = medias && esDeLaRetomada(x, medias, retomada) ? medias : null;
    // Lo que quedó suelto suele ser de la rama que trabajó último en el puesto: sólo si es la que se retoma se le cuenta al worker lo apartado.
    const ramaRetomada = retomada ? leerCampo(path.join(x.dir, `${retomada}.corrida`), "rama") : "";
    const avisarle = Boolean(suya) || (ramaRetomada !== "" && ultimaRamaDelPuesto(x, wt) === ramaRetomada);
    const apartados: string[] = [];
    if (!suya && !(await commitearHuerfano(x, wt, apartados))) return await fallo("pa: NO corro en el tree principal ni sobre ese trabajo sin guardar.\n");
    // Al retomar no se sabe si son de esa misma corrida. Los que comparte `pa` con el tree principal no se nombran.
    const clavesAjenas = retomada ? [] : ((await clavesNuevas((a) => g(x, wt, a), wt)) ?? []).filter((c) => !esLink(path.join(wt, c)) && !esCopiaDe(path.join(x.ruta, c), path.join(wt, c)));
    let rama: string;
    let base: string;
    if (suya) {
      rama = suya.rama;
      base = leerCampo(path.join(x.dir, `${retomada}.corrida`), "base");
      x.pa.io.err(`pa: ${path.basename(wt)} quedó a medias (${suya.que}) en la rama ${rama}: entro sin tocar nada.\n`);
    } else if (await ramaRetomable(x, retomada)) {
      const c = path.join(x.dir, `${retomada}.corrida`);
      rama = leerCampo(c, "rama");
      base = leerCampo(c, "base");
      if (await verifica(x, x.ruta, `refs/heads/${rama}`)) {
        const r = await g(x, wt, ["checkout", "-q", rama]);
        if (r.codigo !== 0) {
          const err = r.errores.slice(0, 300).replace(/\n/g, " ");
          return await fallo(
            `pa: no pude volver a la rama ${rama} en ${wt}: ${err}\npa: NO corro en el tree principal. Mirá la rama con: git -C '${x.ruta}' worktree list\n`,
          );
        }
      } else if (leerCampo(c, "rama_vacia") === "1") {
        // la rama vacía se borró al cerrar la corrida anterior: se recrea desde su base o, si ya no existe, desde main
        const baseOk = Boolean(base) && (await verifica(x, x.ruta, `${base}^{commit}`));
        const desde = baseOk ? base : (await g(x, x.ruta, ["rev-parse", "HEAD"])).salida.trim();
        const r = desde ? await g(x, wt, ["checkout", "-qB", rama, desde]) : null;
        if (r?.codigo !== 0) return await fallo(`pa: no pude recrear la rama ${rama} en ${wt}. NO corro en el tree principal.\n${queDijoGit(r)}`);
        base = desde;
        // la de un --base: al borrarse la rama vacía se fue su marca
        if ((await g(x, x.ruta, ["merge-base", "--is-ancestor", desde, "HEAD"])).codigo !== 0) await marcarBase(x.ruta, rama, desde, x.pa.env);
        desmarcarRamaVaciaEnCorridas(x.dir, rama, [retomada, leerCampo(c, "origen")].filter(Boolean), baseOk ? undefined : desde);
      } else {
        const r = await g(x, wt, ["checkout", "-q", rama]);
        if (r.codigo !== 0) {
          const err = r.errores.slice(0, 300).replace(/\n/g, " ");
          return await fallo(
            `pa: no pude volver a la rama ${rama} en ${wt}: ${err}\npa: NO corro en el tree principal. Mirá la rama con: git -C '${x.ruta}' worktree list\n`,
          );
        }
      }
    } else {
      const punta = await g(x, x.ruta, ["rev-parse", "-q", "--verify", o.desde ? `refs/heads/${o.desde}^{commit}` : "HEAD"]);
      if (o.desde && punta.codigo !== 0) return await fallo(`pa: la rama '${o.desde}' (--base) ya no existe. NO corro.\n`);
      base = punta.salida.trim();
      rama = `pa/${x.slug}/${x.ts}`;
      const r = await g(x, wt, ["checkout", "-qB", rama, base]);
      if (r.codigo !== 0) return await fallo(`pa: no pude sacar la rama ${rama} en ${wt}. NO corro en el tree principal.\n${queDijoGit(r)}`);
      if (o.desde && !(await marcarBase(x.ruta, rama, base, x.pa.env))) return await fallo(`pa: no pude anotar la base de ${rama}. NO corro.\n`);
      if (retomada)
        x.pa.io.err(`pa: ${retomada === "-" ? "la sesión que retomo no tiene una rama anotada" : `la rama de la corrida ${retomada} ya no está (¿integrada o descartada?)`}: sigo en un worktree nuevo desde la rama principal, ${rama}.\n`);
    }
    // Red de seguridad: poda ramas vacías de corridas muertas de este proyecto (después de rescatar huérfanos y mover este worktree).
    await podarRamasVaciasDeProyecto(x, { tieneGitLock: true, excluirRama: rama, puestoTomado: puesto }).catch(() => {});
    // Última mirada antes de dar el puesto por listo: a medias no corrió commitearHuerfano, y el checkout puede traer lo que no estaba
    // (un `.claude` versionado como enlace hacia afuera). No toca HEAD.
    if (!llevaSecretos(x.motor, x.modelo) && !(await desenlazarCaches(x, wt, x.ruta, { soloSecretos: true, apartados }))) return await fallo("pa: NO corro en el tree principal.\n");
    await candado.liberar();
    const { cargoTargetDir } = enlazarCaches(x, x.ruta, wt);
    compartirMemoria(x, x.ruta, wt);
    const deRama = retomada ? leerCampo(path.join(x.dir, `${retomada}.corrida`), "rama") : "";
    const apartadas = deRama ? apartadasDeRama(x.dir, deRama) : [];
    return { codigo: 0, rutaTrabajo: wt, rama, base, usaWorktree: true, cargoTargetDir, clavesAjenas: clavesAjenas.filter((c) => hayAlgo(path.join(wt, c))), ...(suya ? { aMedias: suya.que } : null), ...(apartadas.length ? { apartadas } : null), ...(avisarle && apartados.length ? { clavesApartadas: apartados } : null) };
  } finally {
    await candado.liberar();
  }
}

/** La rama de la última corrida que arrancó en ese puesto, sin contar la de `x`. */
function ultimaRamaDelPuesto(x: Proyecto, wt: string): string {
  let ultima = { inicio: 0, rama: "" };
  for (const n of readdirSync(x.dir).sort()) {
    if (!n.endsWith(".corrida") || n === `${x.ts}.corrida`) continue;
    const c = path.join(x.dir, n);
    if (!mismaRuta(x.pa, leerCampo(c, "ruta_trabajo"), wt)) continue;
    const inicio = inicioDe(x.dir, n.slice(0, -".corrida".length)); // el `.corrida` no lo anota: sale del `.hilo`
    if (inicio >= ultima.inicio) ultima = { inicio, rama: leerCampo(c, "rama") };
  }
  return ultima.rama;
}

/** ¿La corrida que se retoma todavía tiene rama a la que volver? (Existe, o es una vacía que `pa` borró y se recrea.) */
async function ramaRetomable(x: Proyecto, retomada: string): Promise<boolean> {
  if (!retomada || retomada === "-") return false;
  const c = path.join(x.dir, `${retomada}.corrida`);
  const r = leerCampo(c, "rama");
  return Boolean(r) && (leerCampo(c, "rama_vacia") === "1" || (await verifica(x, x.ruta, `refs/heads/${r}`)));
}

const esPuestoNumerado = (p: string) => /^[0-9]+$/.test(p);

/** Un worktree de pa en HEAD suelto que tiene un rebase a medias de `rama`, o "". */
async function wtDeRebaseDeRama(x: Proyecto, rama: string): Promise<string> {
  const r = await g(x, x.ruta, ["worktree", "list", "--porcelain"]);
  if (r.codigo !== 0) return "";
  for (const w of parsearWorktrees(r.salida, x.pa.plat)) {
    if (!w.detached) continue;
    if (!esPuestoNumerado(puestoDeRuta(x, w.ruta))) continue;
    if ((await aMediasEnPuesto(x, w.ruta))?.rama === rama) return w.ruta;
  }
  return "";
}

/** El puesto numerado donde está abierta ahora la rama de `retomada` (`wtDeRama`, o en un rebase a medias), o "". */
export async function puestoActualDeRama(x: Proyecto, retomada: string): Promise<string> {
  if (!retomada || retomada === "-") return "";
  const rama = leerCampo(path.join(x.dir, `${retomada}.corrida`), "rama");
  if (!rama) return "";
  const wt = (await wtDeRama(x, rama)) || (await wtDeRebaseDeRama(x, rama));
  const p = wt ? puestoDeRuta(x, wt) : "";
  return esPuestoNumerado(p) ? p : "";
}

/**
 * `puesto_para_retomar`: el puesto que le toca a un --seguir. Busca primero dónde está abierta la rama (`wtDeRama`, o en un
 * rebase a medias): si otra corrida dejó a medias el puesto original y la rama pasó a otro, vuelve a ese otro puesto (y si allí
 * hay un worker vivo, la admisión lo frena sin mover ni pisar la rama). Si no está abierta en ningún puesto de worker, cae al de
 * la `.corrida` (su transcript vive bajo ese cwd). Sin rama a la que volver (integrada, descartada o corrió en el tree principal),
 * "": cualquier puesto libre, con rama nueva. Al tree principal sólo se va con --aca.
 * Con `sesionLimpia` (--seguir-con) no hay transcript que buscar: si la rama no está abierta en ninguna carpeta, "" y va a
 * cualquier puesto libre, sin esperar al viejo.
 */
export async function puestoParaRetomar(x: Proyecto, retomada: string, sesionLimpia = false): Promise<string> {
  if (!(await ramaRetomable(x, retomada))) return "";
  const actual = await puestoActualDeRama(x, retomada);
  if (actual) return actual;
  if (sesionLimpia) return "";
  const p = puestoDeCorrida(x, path.join(x.dir, `${retomada}.corrida`));
  return esPuestoNumerado(p) ? p : "";
}

// ---------------------------------------------------------------- ramas vacías

/** Actualiza `rama_vacia` (y opcionalmente `base`) en un archivo `.corrida` existente sin perder sus demás campos. Nunca tira. */
export function marcarCorridaRamaVacia(archivo: string, vacia: boolean, nuevaBase?: string): void {
  try {
    if (!existsSync(archivo)) return;
    const ls = readFileSync(archivo, "utf8").split(/\r?\n/);
    if (ls[ls.length - 1] === "") ls.pop();
    const out = ls.filter((l) => !l.startsWith("rama_vacia=") && (!nuevaBase || !l.startsWith("base=")));
    if (nuevaBase) out.push(`base=${nuevaBase}`);
    if (vacia) out.push("rama_vacia=1");
    writeFileSync(archivo, out.join("\n") + "\n");
  } catch {
    /* nunca rompe a pa */
  }
}

/** Todos los `.corrida` de `dir` que apuntan a `rama` (más los `ids` explícitos si existen). */
function corridasDeRama(dir: string, rama: string, ids: string[] = []): string[] {
  const vistos = new Set<string>();
  for (const id of ids) {
    if (!id) continue;
    const f = path.join(dir, `${id}.corrida`);
    if (existsSync(f)) vistos.add(f);
  }
  try {
    for (const n of readdirSync(dir)) {
      if (!n.endsWith(".corrida")) continue;
      const f = path.join(dir, n);
      if (leerCampo(f, "rama") === rama) vistos.add(f);
    }
  } catch {
    /* sin dir */
  }
  return [...vistos];
}

/** Marca `rama_vacia=1` en todas las `.corrida` de esa rama (la original y cualquier `--seguir`). */
export function marcarRamaVaciaEnCorridas(dir: string, rama: string, ids: string[] = []): void {
  for (const f of corridasDeRama(dir, rama, ids)) marcarCorridaRamaVacia(f, true);
}

/** Quita `rama_vacia=1` (y actualiza `base` si se recreó desde main) al retomar con `--seguir`. */
function desmarcarRamaVaciaEnCorridas(dir: string, rama: string, ids: string[] = [], nuevaBase?: string): void {
  for (const f of corridasDeRama(dir, rama, ids)) marcarCorridaRamaVacia(f, false, nuevaBase);
}

/**
 * ¿El worktree está limpio como para podar su RAMA (sin cambios trackeados ni archivos nuevos)? No cuentan los cachés, los dirs de build ni un
 * `.env` nuevo: podar no toca los archivos. Una carpeta enorme sí, puede ser el trabajo de esa rama. Falla cerrado.
 */
async function worktreeLimpio(x: Proyecto, wt: string): Promise<boolean> {
  // es el puesto de otra corrida: ahí no entra el modelo de ésta, así que no se aparta nada
  await desenlazarCaches({ ...x, motor: "", modelo: "" }, wt);
  const st = await g(x, wt, ["status", "--porcelain"]);
  if (st.codigo !== 0) return false;
  const build = sinContar(await repartirDirs(x, wt));
  for (const c of (await clavesNuevas((a) => g(x, wt, a), wt)) ?? []) build.add(c);
  for (const l of st.salida.split(/\r?\n/)) {
    if (!l) continue;
    const p = rutaPorcelain(l).replace(/\/$/, "");
    if (build.size && (await soloDeFuera((a) => g(x, wt, a), l, rutaPorcelain(l), build))) continue;
    if (l.startsWith("??") && esLink(path.join(wt, p))) {
      const resuelto = real(path.join(wt, p));
      if (resuelto && !enPuesto(x.pa, resuelto, wt)) continue;
    }
    return false;
  }
  return true;
}

/** El tree principal de un repo a partir de cualquiera de sus worktrees, o "" si no se puede resolver. */
async function arbolPrincipalDe(pa: Pa, desde: string): Promise<string> {
  if (!desde || !existsSync(desde)) return "";
  const r = await git(["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: desde, env: pa.env });
  if (r.codigo !== 0) return "";
  const comun = r.salida.trim();
  return /[\\/]\.git$/.test(comun) ? path.normalize(comun.slice(0, -5)) : "";
}

/** ¿Hay un worker vivo (en `.running` del proyecto o con `.pid` vivo en alguna `.corrida` de esa rama) usando esta rama o corrida? */
function ramaEnUsoVivo(pa: Pa, slug: string, rama: string, id: string): boolean {
  const dir = path.join(pa.state, slug);
  let ns: string[] = [];
  try {
    ns = readdirSync(pa.state);
  } catch {
    ns = [];
  }
  for (const n of ns) {
    if (!n.endsWith(".running")) continue;
    if (n !== `${slug}.running` && !n.startsWith(`${slug}@`) && !n.startsWith(`${slug}.leer-`)) continue;
    const f = path.join(pa.state, n);
    if (pidDeRunning(f, { plat: pa.plat }) === null) continue;
    if (leerCampo(f, "id") === id || leerCampo(f, "rama") === rama) return true;
  }
  if (id && pidDeCorrida(path.join(dir, `${id}.pid`), { plat: pa.plat }) !== null) return true;
  for (const f of corridasDeRama(dir, rama)) {
    const cid = path.basename(f).slice(0, -".corrida".length);
    if (cid !== id && pidDeCorrida(path.join(dir, `${cid}.pid`), { plat: pa.plat }) !== null) return true;
  }
  return false;
}

export interface OpcionesRamaVacia {
  /** Ya se tiene el candado de git (`tomarGit`), no se vuelve a pedir. */
  tieneGitLock?: boolean;
  /** Ya se tiene el candado de ese puesto (ej. al cerrar `lanzarClaude`). */
  puestoTomado?: string;
  /** Worktree esperado de la corrida: si la rama está checkouteada en otro, no se toca. */
  wtEsperado?: string;
  /** Base de la corrida (evita releer `.corrida`). */
  base?: string;
  /** Ids de `.corrida` conocidos de esta rama. */
  ids?: string[];
  /** Cuánto esperar el candado de git (ms; default 5000). */
  esperarGitMs?: number;
}

/**
 * Borra una rama vacía de corrida: sólo si existe, tiene 0 commits respecto de `base` y de `HEAD` del tree principal,
 * no está checkouteada fuera de los puestos de `pa` ni en un puesto ocupado, y su árbol está limpio.
 * Deja el worktree en HEAD suelto y borra con `branch -d` (nunca `-D`). Conserva `.corrida` con `rama_vacia=1`.
 */
export async function borrarRamaVacia(x: Proyecto, rama: string, o: OpcionesRamaVacia = {}): Promise<boolean> {
  if (!rama || !x.ruta || !existsSync(x.ruta)) return false;
  const lg = o.tieneGitLock ? null : await tomarGit(x, o.esperarGitMs ?? 5_000);
  if (!o.tieneGitLock && !lg) return false;
  try {
    if (!(await verifica(x, x.ruta, `refs/heads/${rama}`))) return false;
    const base =
      o.base ||
      corridasDeRama(x.dir, rama, o.ids)
        .map((f) => leerCampo(f, "base"))
        .find(Boolean) ||
      "";
    if (base) {
      const rBase = await g(x, x.ruta, ["rev-list", "--count", `${base}..${rama}`]);
      if (rBase.codigo !== 0 || rBase.salida.trim() !== "0") return false;
    }
    const deLaBase = await sinBase(x.ruta, rama, x.pa.env);
    const rHead = await g(x, x.ruta, ["rev-list", "--count", `HEAD..${rama}`, ...deLaBase]);
    if (rHead.codigo !== 0 || rHead.salida.trim() !== "0") return false;
    // la vacía de un --base no está en HEAD y `-d` se negaría: se fuerza sólo si otra rama local se queda con esos commits
    let borrar = "-d";
    if (deLaBase.length) {
      const otras = await g(x, x.ruta, ["for-each-ref", "--format=%(refname:short)", "--contains", `refs/heads/${rama}`, "refs/heads"]);
      if (otras.codigo === 0 && otras.salida.split(/\r?\n/).some((r) => r && r !== rama)) borrar = "-D";
    }

    const wr = await wtDeRama(x, rama);
    if (wr) {
      if (o.wtEsperado && !mismaRuta(x.pa, wr, o.wtEsperado)) return false;
      const p = puestoDeRuta(x, wr);
      if (p === "aca") return false;
      let lPuesto: Lock | null = null;
      if (p !== o.puestoTomado) {
        const runP = path.join(x.pa.state, `${x.slug}${sufPuesto(p)}.running`);
        if (existsSync(runP) && pidDeRunning(runP, { plat: x.pa.plat }) !== null) return false;
        const fLock = camino(x.pa).join(x.pa.lockdir, `${x.slug}${sufPuesto(p)}`);
        lPuesto = await tomar(fLock, { plat: x.pa.plat, env: x.pa.env });
        if (!lPuesto) return false;
        if (existsSync(runP) && pidDeRunning(runP, { plat: x.pa.plat }) !== null) {
          await lPuesto.liberar();
          return false;
        }
      }
      try {
        if (!(await worktreeLimpio(x, wr))) {
          enlazarCaches(x, x.ruta, wr);
          return false;
        }
        const det = await g(x, wr, ["checkout", "-q", "--detach"]);
        if (det.codigo !== 0) {
          enlazarCaches(x, x.ruta, wr);
          return false;
        }
        const del = await g(x, x.ruta, ["branch", "-q", borrar, rama]);
        if (del.codigo !== 0) {
          await g(x, wr, ["checkout", "-q", rama]);
          enlazarCaches(x, x.ruta, wr);
          return false;
        }
      } finally {
        await lPuesto?.liberar();
      }
    } else {
      const del = await g(x, x.ruta, ["branch", "-q", borrar, rama]);
      if (del.codigo !== 0) return false;
    }
    marcarRamaVaciaEnCorridas(x.dir, rama, o.ids);
    return true;
  } finally {
    await lg?.liberar();
  }
}

/** Al terminar una corrida en worktree (`lanzar.ts`): si no commiteó nada y el árbol está limpio, borra la rama. */
export async function podarRamaVaciaDeCorrida(
  pa: Pa,
  c: {
    proyecto: string;
    slug: string;
    ts: string;
    ruta: string;
    rutaTrabajo: string;
    rama: string;
    base: string;
    origen?: string;
    puesto: string;
    leer: boolean;
    usaWorktree: boolean;
    tengoLock: boolean;
  },
): Promise<boolean> {
  if (c.leer || !c.usaWorktree || !c.tengoLock || !c.rama || c.puesto === "aca") return false;
  const x: Proyecto = { pa, proyecto: c.proyecto, ruta: c.ruta, slug: c.slug, dir: path.join(pa.state, c.slug), ts: c.ts };
  return borrarRamaVacia(x, c.rama, {
    puestoTomado: c.puesto,
    wtEsperado: c.rutaTrabajo,
    base: c.base,
    ids: c.origen ? [c.ts, c.origen] : [c.ts],
  });
}

/** Tras matar o detectar muerta una corrida (`matar.ts`, `async.ts`): si su rama quedó vacía y limpia (y nadie la usa), la borra. */
export async function podarRamaVaciaPorCorrida(pa: Pa, slug: string, id: string, rutaConocida?: string): Promise<boolean> {
  if (!slug || !id) return false;
  const dir = path.join(pa.state, slug);
  const c = path.join(dir, `${id}.corrida`);
  if (!existsSync(c)) return false;
  if (leerCampo(c, "leer") === "1") return false;
  const rama = leerCampo(c, "rama");
  const puesto = leerCampo(c, "puesto");
  if (!rama || puesto === "aca") return false;
  if (ramaEnUsoVivo(pa, slug, rama, id)) return false;
  const base = leerCampo(c, "base");
  const origen = leerCampo(c, "origen");
  const proyecto = leerCampo(c, "proyecto") || slug;
  const xTmp: Proyecto = { pa, proyecto, ruta: "", slug, dir, ts: id };
  let ruta = rutaConocida && existsSync(rutaConocida) ? rutaConocida : "";
  if (!ruta) {
    const rt = leerCampo(c, "ruta_trabajo");
    ruta = (await arbolPrincipalDe(pa, rt)) || (await arbolPrincipalDe(pa, wtDePuesto(xTmp, "1")));
  }
  if (!ruta) return false;
  return borrarRamaVacia({ ...xTmp, ruta }, rama, {
    base,
    ids: origen ? [id, origen] : [id],
  });
}

export interface OpcionesPodarVacias {
  tieneGitLock?: boolean;
  excluirRama?: string;
  puestoTomado?: string;
  esperarGitMs?: number;
}

/**
 * Red de seguridad (corte de luz, kill -9): poda las ramas `pa/<slug>/*` vacías de corridas muertas de este proyecto
 * cuyo árbol está limpio. Barato: si no hay candidatas vacías sólo corre un `git for-each-ref`.
 */
export async function podarRamasVaciasDeProyecto(x: Proyecto, o: OpcionesPodarVacias = {}): Promise<string[]> {
  if (!x.ruta || !existsSync(x.ruta)) return [];
  const prefijo = `pa/${x.slug}/`;
  const ref = await g(x, x.ruta, ["for-each-ref", "--format=%(refname:short)%09%(objectname)", `refs/heads/${prefijo}`]);
  if (ref.codigo !== 0 || !ref.salida.trim()) return [];
  const cands: { rama: string; id: string; base: string }[] = [];
  for (const l of ref.salida.split(/\r?\n/)) {
    if (!l) continue;
    const tab = l.indexOf("\t");
    if (tab < 0) continue;
    const rama = l.slice(0, tab);
    const sha = l.slice(tab + 1).trim();
    if (!rama || rama === o.excluirRama) continue;
    const id = rama.slice(prefijo.length);
    if (!id || id === x.ts || id.startsWith("huerfano-")) continue;
    const c = path.join(x.dir, `${id}.corrida`);
    if (!existsSync(c) || leerCampo(c, "origen")) continue;
    const base = leerCampo(c, "base");
    if (!base) continue;
    if (/^[0-9a-f]{40}$/i.test(base) && sha.toLowerCase() !== base.toLowerCase()) continue;
    if (ramaEnUsoVivo(x.pa, x.slug, rama, id)) continue;
    cands.push({ rama, id, base });
  }
  if (!cands.length) return [];
  const lg = o.tieneGitLock ? null : await tomarGit(x, o.esperarGitMs ?? 0);
  if (!o.tieneGitLock && !lg) return [];
  const borradas: string[] = [];
  try {
    for (const c of cands) {
      const ok = await borrarRamaVacia(x, c.rama, {
        tieneGitLock: true,
        puestoTomado: o.puestoTomado,
        base: c.base,
        ids: [c.id],
      });
      if (ok) borradas.push(c.rama);
    }
  } finally {
    await lg?.liberar();
  }
  return borradas;
}
