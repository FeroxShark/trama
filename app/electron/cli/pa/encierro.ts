// El encierro de un lector (`pa --leer`, sólo workers de Claude en Linux): el sandbox del propio Claude Code (bwrap + seccomp), pedido por
// `--settings`. Lo que corre la terminal ve el disco de sólo lectura, sin los archivos de claves, sin red y sin poder hablar con los programas
// de afuera (D-Bus, docker, el motor). La lista de lectura.mjs sigue delante: esto es lo que queda si un comando disfrazado la pasa.
//
// Por qué éste y no un `bwrap` nuestro puesto desde el hook (probado 2026-12-22): con `bwrap` solo el disco queda igual de cerrado, pero los
// sockets siguen abiertos (por D-Bus se puede pedir que algo corra afuera) y habría que escribir el filtro, reescribir cada comando y rehacer el
// `cd` que Claude Code recuerda. A cambio cuesta más por comando. La comparación entera: docs/reglas/internet-workers.md.
//
// Al armarlo, Claude Code deja carpetas y archivos vacíos en `.git` y `.claude` del proyecto (los usa para montar): git los ignora.
//
// No cubre Read, Grep ni Glob (no pasan por la terminal: siguen con su guardia), ni Windows, ni macOS, ni los otros motores.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";
import { configTrama, registroProyectos } from "../../rutas.ts";
import { kill0 } from "./corridas.ts";
import { avisarUnaVez, type Env, type Pa } from "./entorno.ts";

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
 * Los archivos y carpetas de claves de la carpeta personal. Los de SSH, GnuPG, AWS, Google Cloud, Azure y la sesión de Claude los tapa Claude
 * Code (`credentials.preset`). Tapar uno que no existe no molesta, y así queda tapado si aparece a mitad de la corrida.
 */
const CLAVES_DE_CASA = `
  .secretos .netrc .git-credentials .config/git/credentials .npmrc .yarnrc.yml .pypirc .cargo/credentials .cargo/credentials.toml
  .config/gh/hosts.yml .docker/config.json .kube .pgpass .my.cnf .password-store .local/share/keyrings .claude.json .codex/auth.json
  .gemini/oauth_creds.json .gemini/antigravity-cli/antigravity-oauth-token .local/share/opencode/auth.json`
  .trim()
  .split(/\s+/);

/** Las claves que guarda Trama en su carpeta de configuración. */
const CLAVES_DE_TRAMA = ["claves.env", "token", "cuentas", "maquinas-sudo*"];

/** El formato de secretos de la casa (`esArchivoSecreto`, motores/privacidad.ts). */
const FORMATOS = [".secretos", "*.secreto"];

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
  const carpetas = [path.join(o.cwd, "**"), pa.home, ...proyectosDelRegistry(pa)];
  for (let d = o.cwd; d !== path.dirname(d); d = path.dirname(d)) carpetas.push(d);
  for (const d of carpetas) for (const f of FORMATOS) r.add(path.join(d, f));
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

/** El encierro de un lector que corre en `cwd`, o null si acá no se puede: entonces corre como siempre, con la lista sola, y se avisa una vez. */
export function encierroLector(pa: Pa, o: { cwd: string; configClaude: string }, falta: (env: Env) => string = faltaParaEncierro): Encierro | null {
  if (pa.plat !== "linux") return null;
  const motivo = falta(pa.env);
  if (motivo) {
    avisarUnaVez(pa, "encierro", `pa: este lector corre sin el encierro de la terminal: ${motivo}. Sigue la lista de comandos de sólo lectura, como siempre.\n`);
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
