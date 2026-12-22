// El encierro de un lector (`pa --leer`, sólo workers de Claude en Linux): el sandbox del propio Claude Code (bwrap + seccomp), pedido por
// `--settings`. Lo que corre la terminal ve el disco de sólo lectura, sin los archivos de claves, sin red y sin poder hablar con los programas
// de afuera (D-Bus, docker, el motor). La lista de lectura.mjs sigue delante: esto es lo que queda si un comando disfrazado la pasa.
//
// Por qué éste y no un `bwrap` nuestro puesto desde el hook (probado 2026-12-22): con `bwrap` solo el disco queda igual de cerrado, pero los
// sockets siguen abiertos (por D-Bus se puede pedir que algo corra afuera) y habría que escribir el filtro, reescribir cada comando y rehacer el
// `cd` que Claude Code recuerda. A cambio cuesta más por comando. La comparación entera: docs/reglas/internet-workers.md.
//
// Al armarlo, Claude Code crea carpetas y archivos vacíos en `.git` y `.claude` del proyecto (son los puntos donde monta lo que protege) y no los
// saca. Los de `.git` los borra `pa` al terminar (`limpiarRestos`); los de `.claude` quedan: git no los muestra.
//
// No cubre Read, Grep ni Glob (no pasan por la terminal: siguen con su guardia), ni Windows, ni macOS, ni los otros motores.
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, unlinkSync, writeFileSync, type Dirent } from "node:fs";
import path from "node:path";
import { configTrama, registroProyectos } from "../../rutas.ts";
import { tomar } from "../base/lock.ts";
import { kill0 } from "./corridas.ts";
import { avisarUnaVez, type Env, type Pa } from "./entorno.ts";
import { esArchivoSecreto, EXT_CODIGO } from "./motores/privacidad.ts";

/** Lo que Claude Code recibe en la clave `sandbox` de `--settings`. */
export interface Encierro {
  enabled: true;
  failIfUnavailable: true;
  allowUnsandboxedCommands: false;
  enableWeakerNestedSandbox: false;
  network: { strictAllowlist: true; deniedDomains: string[]; allowAllUnixSockets: false };
  filesystem: { disabled: false; denyWrite: string[]; denyRead: string[] };
  credentials: { preset: "standard" };
}

/**
 * Los archivos y carpetas de claves de la carpeta personal. Los de Google Cloud, Azure y la sesión de Claude los tapa Claude Code
 * (`credentials.preset`, desde la 2.1.341); los de SSH, AWS y GnuPG también, pero van nombrados para no depender de su versión. Tapar uno que
 * no existe no molesta, y así queda tapado si aparece a mitad de la corrida.
 */
const CLAVES_DE_CASA = `
  .ssh .aws .gnupg .secretos .netrc .git-credentials .config/git/credentials .npmrc .yarnrc.yml .pypirc .cargo/credentials .cargo/credentials.toml
  .config/gh/hosts.yml .docker/config.json .kube .pgpass .my.cnf .password-store .local/share/keyrings .claude.json .codex/auth.json
  .gemini/oauth_creds.json .gemini/antigravity-cli/antigravity-oauth-token .local/share/opencode/auth.json`
  .trim()
  .split(/\s+/);

/** Las claves que guarda Trama en su carpeta de configuración. */
const CLAVES_DE_TRAMA = ["claves.env", "token", "cuentas", "maquinas-sudo*"];

/** El formato de secretos de la casa. Con comodín: así queda tapado también uno que aparezca a mitad de la corrida. */
const FORMATOS = [".secretos", "*.secreto"];

/**
 * ¿Se tapa por el nombre? La regla de `esArchivoSecreto`, salvo el código que se llama así (`secrets.py`, `credentials.ts`). Claude Code no la puede
 * decir en su configuración (sólo entiende `*` y `**`, y recorre el proyecto por cada `**` en cada comando): `pa` busca los archivos al lanzar.
 */
const seTapa = (nombre: string): boolean => esArchivoSecreto(nombre) && !(/^(secrets|credentials)/.test(nombre) && EXT_CODIGO.test(nombre));

/** Más no entran en el argumento de `--settings` (128 KB en Linux). */
const TOPE_ARCHIVOS = 300;

/** Las carpetas de los proyectos del registry. */
function proyectosDelRegistry(pa: Pa): string[] {
  try {
    const j = JSON.parse(readFileSync(registroProyectos(pa.env, pa.home, pa.plat), "utf8")) as { projects?: { path?: unknown }[] };
    return (j.projects ?? []).flatMap((p) => (typeof p?.path === "string" && p.path ? [path.resolve(pa.home, p.path.replace(/^~(?=\/|$)/, () => pa.home))] : []));
  } catch {
    return [];
  }
}

/** Dónde guarda la sesión cada proveedor, adentro de la carpeta propia de una cuenta agregada (`entorno`, cli/cuentas.ts). */
const CLAVES_DE_CUENTA: Record<string, string[]> = {
  claude: [".credentials.json", ".claude.json"],
  chatgpt: ["auth.json"],
  google: [".gemini/oauth_creds.json", ".gemini/antigravity-cli/antigravity-oauth-token", ".local/share/keyrings"],
  opencode: ["data/opencode/auth.json"],
};

/** Las claves de las cuentas agregadas (cuentas.json): las que tienen `dir` propio quedan fuera de la carpeta de Trama. */
function clavesDeCuentas(pa: Pa): string[] {
  const f = path.resolve(pa.env.TRAMA_CUENTAS || path.join(pa.env.TRAMA_CUENTAS_HOME || pa.home, ".config", "trama", "cuentas.json"));
  try {
    const j = JSON.parse(readFileSync(f, "utf8")) as { cuentas?: { id?: unknown; proveedor?: unknown; dir?: unknown }[] };
    return (j.cuentas ?? []).flatMap((c) => {
      const claves = CLAVES_DE_CUENTA[String(c?.proveedor)];
      const dir = typeof c?.dir === "string" && c.dir ? c.dir.replace(/^~(?=\/|$)/, () => pa.home) : typeof c?.id === "string" && c.id ? path.join(path.dirname(f), "cuentas", c.id) : "";
      if (!claves || !dir) return [];
      // Con su ruta y con la real: la carpeta puede ser un enlace.
      const carpetas = new Set([path.resolve(dir)]);
      try {
        carpetas.add(realpathSync(path.resolve(dir)));
      } catch {
        /* todavía no existe */
      }
      return [...carpetas].flatMap((d) => claves.map((x) => path.join(d, x)));
    });
  } catch {
    return [];
  }
}

/** Las carpetas de arriba, la personal y las de los otros proyectos: se miran sin recorrerlas. */
function alrededor(pa: Pa, cwd: string): string[] {
  const r = new Set([pa.home, ...proyectosDelRegistry(pa)]);
  for (let d = cwd; d !== path.dirname(d); d = path.dirname(d)) r.add(d);
  return [...r];
}

/** Los archivos de `d` que se tapan por el nombre. `hondo`: también los de sus carpetas, menos los paquetes instalados y lo de git. Los de `FORMATOS` ya van. */
function secretosPorNombre(d: string, hondo: boolean, r: string[] = []): string[] {
  let hay: Dirent[] = [];
  try {
    hay = readdirSync(d, { withFileTypes: true });
  } catch {
    return r;
  }
  for (const e of hay) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) {
      if (hondo && !["node_modules", ".git", ".secretos"].includes(e.name)) secretosPorNombre(f, true, r);
    } else if (seTapa(e.name) && !e.name.endsWith(".secreto")) r.push(f);
  }
  return r;
}

const git = (cwd: string, args: string[], input = ""): string => {
  const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", input, timeout: 10_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  return r.status === 0 ? r.stdout : "";
};

/**
 * De esos archivos, los que están igual en git (una clave de prueba, por ejemplo): taparlos no esconde nada, porque `git show` los muestra, y
 * haría fallar todo `git diff` («unsupported file type»). Uno cambiado, o un enlace, se tapa igual.
 */
function igualesQueEnGit(cwd: string, archivos: string[]): Set<string> {
  const buscados = new Set(archivos);
  if (!buscados.size) return buscados;
  const enGit = git(cwd, ["ls-files", "-s", "-z"]).split("\0").flatMap((l) => {
    const m = /^100\d{3} ([0-9a-f]+) 0\t(.+)$/.exec(l);
    const ruta = m ? path.join(cwd, m[2]!) : "";
    try {
      return m && buscados.has(ruta) && lstatSync(ruta).isFile() ? [{ sha: m[1]!, ruta }] : [];
    } catch {
      return [];
    }
  });
  if (!enGit.length) return new Set();
  const hay = git(cwd, ["hash-object", "--no-filters", "--stdin-paths"], enGit.map((x) => `${x.ruta}\n`).join("")).trim().split("\n");
  return new Set(enGit.filter((x, i) => x.sha === hay[i]).map((x) => x.ruta));
}

/** Lo que la terminal del lector no puede leer. `cwd`: donde corre. */
export function tapados(pa: Pa, o: { cwd: string; configClaude: string }): string[] {
  const trama = configTrama(pa.env, pa.home, pa.plat);
  const r = new Set([
    ...CLAVES_DE_CASA.map((f) => path.join(pa.home, f)),
    ...CLAVES_DE_TRAMA.map((f) => path.join(trama, f)),
    path.join(o.configClaude, ".credentials.json"),
    path.join(o.configClaude, ".claude.json"),
    ...clavesDeCuentas(pa),
  ]);
  if (pa.env.TRAMA_CLAVES) r.add(path.resolve(pa.env.TRAMA_CLAVES));
  // Los del proyecto, en cualquier carpeta de adentro; y los de las carpetas de arriba y de los otros proyectos, sin recorrerlos.
  const cerca = alrededor(pa, o.cwd);
  for (const d of [path.join(o.cwd, "**"), ...cerca]) for (const f of FORMATOS) r.add(path.join(d, f));
  const propios = secretosPorNombre(o.cwd, true);
  const iguales = igualesQueEnGit(o.cwd, propios);
  const archivos = [...new Set([...propios.filter((f) => !iguales.has(f)), ...cerca.filter((d) => d !== o.cwd).flatMap((d) => secretosPorNombre(d, false))])].filter((f) => !r.has(f));
  // Primero los `.env`: si no entran todos, son los que más importan.
  archivos.sort((a, b) => Number(path.basename(b).startsWith(".env")) - Number(path.basename(a).startsWith(".env")));
  if (archivos.length > TOPE_ARCHIVOS) avisarUnaVez(pa, "encierro-tope", `pa: hay ${archivos.length} archivos con nombre de secreto y el encierro de este lector tapa ${TOPE_ARCHIVOS}: los otros se pueden leer desde la terminal.\n`);
  for (const f of archivos.slice(0, TOPE_ARCHIVOS)) r.add(f);
  return [...r];
}

/** `/tmp` no se nombra: ahí está la carpeta temporal de la corrida. Lo demás de `/tmp` igual no se puede escribir. */
const NO_SE_NOMBRAN = new Set(["tmp", "proc", "dev", "sys"]);

/**
 * Lo que no se puede escribir: todas las carpetas de la raíz y donde corre. Sin nombrarlas, Claude Code deja escribir en la carpeta de trabajo y
 * en las que la persona haya permitido en su configuración; lo negado gana.
 */
export function noEscribibles(cwd: string, raiz = "/"): string[] {
  let real = cwd;
  try {
    real = realpathSync(cwd);
  } catch {
    /* como vino */
  }
  const carpetas = readdirSync(raiz, { withFileTypes: true }).filter((e) => e.isDirectory() && !NO_SE_NOMBRAN.has(e.name)).map((e) => path.join(raiz, e.name));
  return [...new Set([...carpetas, cwd, real, "/tmp/claude"])].filter((d) => d !== "/" && d !== "/tmp");
}

const PRUEBA = ["--unshare-user", "--unshare-pid", "--unshare-net", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--", "true"];

/** Por qué no se puede armar en esta máquina, o "" si se puede. Lo prueba de verdad: tarda unos 5 ms. */
export function faltaParaEncierro(env: Env): string {
  for (const [programa, args] of [["bwrap", PRUEBA], ["socat", ["-V"]]] as const) {
    const r = spawnSync(programa, args, { env: env as NodeJS.ProcessEnv, encoding: "utf8", timeout: 5000, windowsHide: true });
    if ((r.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") return `falta ${programa}`;
    if (r.status !== 0) return `${programa} no anda en este sistema${r.stderr ? ` (${r.stderr.trim().split("\n")[0]!.slice(0, 160)})` : ""}`;
  }
  return "";
}

/** `sandbox.excludedCommands` de esos archivos de configuración de Claude Code. */
function excluidos(archivos: string[]): string[] {
  const r = archivos.flatMap((f) => {
    try {
      const l = (JSON.parse(readFileSync(f, "utf8")) as { sandbox?: { excludedCommands?: unknown } }).sandbox?.excludedCommands;
      return Array.isArray(l) ? l.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  return [...new Set(r)];
}

const SETTINGS = ["settings.json", "settings.local.json"];

/**
 * Avisa de los comandos que la configuración saca del encierro. A los de la persona Claude Code les hace caso siempre, y desde `--settings` no
 * se le pueden sacar; a los del proyecto, con `allowUnsandboxedCommands: false`, no (probado con 2.1.354), pero otra versión podría.
 */
function avisarExcluidos(pa: Pa, o: { cwd: string; configClaude: string }): void {
  const lista = (l: string[]) => l.join(", ").slice(0, 200);
  const persona = excluidos([path.join(o.configClaude, "settings.json")]);
  if (persona.length) avisarUnaVez(pa, "encierro-excluidos", `pa: tu configuración de Claude Code (sandbox.excludedCommands) saca del encierro a ${lista(persona)}: también en un lector corren afuera.\n`);
  // Los de la carpeta donde corre y las de arriba: en una subcarpeta el proyecto empieza más arriba.
  const propios = new Set([o.configClaude, path.join(pa.home, ".claude")]);
  const archivos: string[] = [];
  for (let d = path.resolve(o.cwd); d !== path.dirname(d); d = path.dirname(d)) if (!propios.has(path.join(d, ".claude"))) archivos.push(...SETTINGS.map((f) => path.join(d, ".claude", f)));
  const proyecto = excluidos(archivos);
  if (proyecto.length) avisarUnaVez(pa, "encierro-excluidos-proyecto", `pa: el .claude/settings*.json del proyecto (sandbox.excludedCommands) pide sacar del encierro a ${lista(proyecto)}. En un lector Claude Code no le hace caso (probado con la 2.1.354); con otra versión podrían correr afuera.\n`);
}

/** Cómo empieza el aviso de que no hay encierro. Con `--async` queda en el `.log` de la corrida: de ahí lo saca `avisoSinEncierro`. */
const SIN_ENCIERRO = "pa: este lector corre sin el encierro de la terminal";

/** El aviso de que ese lector corre sin encierro, como quedó en su `.log`, o "". */
export function avisoSinEncierro(log: string): string {
  try {
    const l = readFileSync(log, "utf8").split("\n").find((x) => x.startsWith(SIN_ENCIERRO));
    return l ? `${l}\n` : "";
  } catch {
    return "";
  }
}

/** El encierro de un lector que corre en `cwd`, o null si acá no se puede: entonces corre como siempre, con la lista sola, y se avisa una vez. */
export function encierroLector(pa: Pa, o: { cwd: string; configClaude: string }, falta: (env: Env) => string = faltaParaEncierro): Encierro | null {
  if (pa.plat !== "linux") return null;
  const motivo = falta(pa.env);
  if (motivo) {
    avisarUnaVez(pa, "encierro", `${SIN_ENCIERRO}: ${motivo}. Sigue la lista de comandos de sólo lectura, como siempre.\n`);
    return null;
  }
  avisarExcluidos(pa, o);
  return {
    enabled: true,
    // La prueba de recién dio bien: si igual falta algo, Claude Code no arranca y dice por qué, en vez de correr sin encierro.
    failIfUnavailable: true,
    allowUnsandboxedCommands: false,
    enableWeakerNestedSandbox: false,
    // Un lector busca en internet con WebSearch y WebFetch, que no pasan por la terminal.
    network: { strictAllowlist: true, deniedDomains: ["*"], allowAllUnixSockets: false },
    filesystem: { disabled: false, denyWrite: noEscribibles(o.cwd), denyRead: tapados(pa, o) },
    credentials: { preset: "standard" },
  };
}

/** Una temporal sin dueño vivo se borra después de un día: a un `pa` muerto a la fuerza lo puede sobrevivir un rato su Claude. */
const VENCE_TEMPORAL_MS = 86_400_000;

/**
 * Borra las carpetas temporales que dejaron los lectores muertos a la fuerza: las nuestras (`pa-leer-<pid>-…` de este usuario) de más de un día
 * con su `pa` ya muerto. Adentro de un encierro no: los procesos de afuera no se ven y todas parecerían sin dueño.
 */
export function barrerTemporales(env: Env, o: { raiz?: string; ahoraMs?: number } = {}): void {
  if (env.SANDBOX_RUNTIME === "1") return;
  const raiz = o.raiz ?? "/tmp";
  let nombres: string[] = [];
  try {
    nombres = readdirSync(raiz);
  } catch {
    return;
  }
  for (const n of nombres) {
    const pid = /^pa-leer-(\d+)-\w+$/.exec(n)?.[1];
    if (!pid || kill0(pid)) continue;
    const d = path.join(raiz, n);
    try {
      const st = lstatSync(d);
      if (!st.isDirectory() || st.uid !== process.getuid?.() || (o.ahoraMs ?? Date.now()) - st.mtimeMs < VENCE_TEMPORAL_MS) continue;
      rmSync(d, { recursive: true, force: true });
    } catch {
      /* la próxima */
    }
  }
}

/**
 * La carpeta temporal de un lector encerrado: es lo único que puede escribir, y sin una propia sería la que comparten todas las sesiones de
 * Claude Code. Va siempre en `/tmp` y con nombre corto (con una ruta larga Claude Code usa la compartida); lleva el pid de `pa`, para saber
 * después si quedó sin dueño. "" si no se pudo crear, y se avisa. De paso barre las viejas.
 */
export function crearTemporal(pa: Pick<Pa, "env" | "io">, raiz = "/tmp"): string {
  barrerTemporales(pa.env, { raiz });
  try {
    return mkdtempSync(path.join(raiz, `pa-leer-${process.pid}-`));
  } catch (e) {
    avisarUnaVez(pa, "encierro-temporal", `pa: no pude crear la carpeta temporal de este lector en ${raiz} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message}): usa la que comparten todas las sesiones de Claude Code, así que ahí ve y puede pisar lo de otras.\n`);
    return "";
  }
}

// ---------------------------------------------------------------- lo que deja en `.git`

/** El nombre de la carpeta vacía que Claude Code (2.1.354) pone adentro de cada una que protege. */
const MARCA = ".claude-sandbox-noreplace";

/**
 * Los puntos de montaje que crea en la carpeta de git, y a veces en un `.git` adentro de ella; de adentro hacia afuera, que es como se borran.
 * No se busca «todo lo vacío»: git tiene archivos vacíos propios mientras trabaja (`index.lock`).
 */
const RESTOS_ARCHIVOS = ["config.worktree", "objects/info/alternates"];
const RESTOS_CARPETAS = [
  ...["objects/info/commit-graphs", "objects/info", "lfs/tmp", "lfs", "info"].flatMap((d) => [`${d}/${MARCA}`, d]),
  ...["objects", "NOTES_MERGE_WORKTREE", "branches", "glab-cli", "remotes", "worktrees", ".claude/.cc-writes", ".claude"],
];
const RESTOS = [...RESTOS_ARCHIVOS, ...RESTOS_CARPETAS];
const restosDe = (carpeta: string): string[] => [...RESTOS.map((r) => path.join(carpeta, ".git", r)), path.join(carpeta, ".git"), ...RESTOS.map((r) => path.join(carpeta, r))];

/** Un lector vivo: las carpetas de git que usa y, de los restos posibles, los que ya estaban antes de él. */
interface Anotado {
  id: string;
  pid: number;
  carpetas: string[];
  antes: string[];
}

/** Lo que hace falta para limpiar al terminar. `registro`: los lectores vivos de ese repo; su ruta es también el nombre del lock. */
export interface Restos {
  id: string;
  registro: string;
}

function anotados(registro: string): Anotado[] {
  try {
    const l = JSON.parse(readFileSync(registro, "utf8")) as Anotado[];
    return l.filter((x) => typeof x?.id === "string" && Array.isArray(x.carpetas) && Array.isArray(x.antes));
  } catch {
    return [];
  }
}

async function conRegistro<T>(registro: string, f: () => T): Promise<T | null> {
  const lock = await tomar(registro, { esperarMs: 10_000 });
  if (!lock) return null;
  try {
    return f();
  } finally {
    await lock.liberar().catch(() => {});
  }
}

/** ¿Está? Si no se puede mirar vale como que sí: no se borra. */
function esta(f: string): boolean {
  try {
    lstatSync(f);
    return true;
  } catch (e) {
    return !["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "");
  }
}

/**
 * Antes de arrancar un lector encerrado en `cwd`: anota qué restos posibles ya estaban en su `.git`. Si hay otro lector vivo en el mismo repo, lo
 * que apareció con él no cuenta como que estaba: lo saca el último en irse. null si no es un repo o no se pudo anotar: no se borra nada.
 */
export async function anotarRestos(pa: Pick<Pa, "env" | "state">, cwd: string): Promise<Restos | null> {
  // Adentro de un encierro no se ven los procesos de los otros lectores.
  if (pa.env.SANDBOX_RUNTIME === "1") return null;
  try {
    const [propia, comun] = git(cwd, ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"]).split("\n").filter(Boolean).map((d) => realpathSync(d));
    if (!propia || !comun) return null;
    const carpetas = [...new Set([propia, comun])];
    const registro = path.join(pa.state, "encierros", `${createHash("sha1").update(comun).digest("hex").slice(0, 16)}.json`);
    mkdirSync(path.dirname(registro), { recursive: true });
    return await conRegistro(registro, () => {
      const vivos = anotados(registro).filter((x) => kill0(x.pid));
      const deOtro = new Set(vivos.flatMap((v) => v.carpetas.flatMap(restosDe).filter((f) => !v.antes.includes(f))));
      const yo: Anotado = { id: randomUUID(), pid: process.pid, carpetas, antes: carpetas.flatMap(restosDe).filter((f) => esta(f) && !deOtro.has(f)) };
      writeFileSync(registro, JSON.stringify([...vivos, yo]));
      return { id: yo.id, registro };
    });
  } catch {
    return null;
  }
}

/**
 * Al terminar: borra de `.git` lo que creó Claude Code para el encierro, y sólo si no estaba antes y sigue vacío. Las carpetas que usa otro
 * lector vivo no se tocan (las limpia él). Un `pa` muerto a la fuerza no limpia: lo que dejó ya cuenta como que estaba.
 */
export async function limpiarRestos(r: Restos): Promise<void> {
  await conRegistro(r.registro, () => {
    const todos = anotados(r.registro);
    const yo = todos.find((x) => x.id === r.id);
    const vivos = todos.filter((x) => x.id !== r.id && kill0(x.pid));
    if (vivos.length) writeFileSync(r.registro, JSON.stringify(vivos));
    else rmSync(r.registro, { force: true });
    if (!yo) return;
    const libres = yo.carpetas.filter((d) => !vivos.some((v) => v.carpetas.includes(d)));
    for (const f of libres.flatMap(restosDe)) {
      if (yo.antes.includes(f)) continue;
      try {
        const st = lstatSync(f);
        // `rmdir` sólo saca una carpeta vacía.
        if (st.isDirectory()) rmdirSync(f);
        else if (st.isFile() && st.size === 0 && RESTOS_ARCHIVOS.some((x) => f.endsWith(`/${x}`))) unlinkSync(f);
      } catch {
        /* no está, o tiene algo */
      }
    }
  });
}
