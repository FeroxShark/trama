// Dónde está `pa` y con qué PATH correrlo. Abierta desde el menú de apps, la
// sesión gráfica no trae ~/.local/bin en el PATH: `pa` daba "spawn pa ENOENT"
// (2026-10-03), y aunque se encuentre, `pa` necesita `claude` y `proyecto-ruta`,
// que viven ahí. Puro (sin `electron` ni imports locales): lo prueba
// `tests/binario.test.ts` con `node --test`.
import { execFile, execFileSync, spawn, type ChildProcess, type ExecFileException, type ExecFileOptions, type ExecFileSyncOptions, type SpawnOptions } from "node:child_process";
import { accessSync, constants, existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { caminoDe, carpetaApp, carpetaBin, delimitadorDe, homeDe, nodeWindows, plataformaActual, type Plataforma } from "./rutas.ts";

type Env = Record<string, string | undefined>;

const ejecutable = (f: string) => {
  try {
    accessSync(f, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** La clave del PATH en un entorno: en Windows suele ser `Path` y un objeto común distingue las mayúsculas. */
export const clavePath = (env: Env, plat: Plataforma = plataformaActual()) => (plat === "win32" ? Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH" : "PATH");
const dirsDelPath = (env: Env, plat: Plataforma) => (env[clavePath(env, plat)] ?? "").split(delimitadorDe(plat));

/** El PATH con la carpeta de binarios de trama (`~/.local/bin`) adelante (sin repetirla). */
export function pathConLocal(env: Env, home: string, plat: Plataforma = plataformaActual()): string {
  const local = carpetaBin(env, home, plat);
  const resto = dirsDelPath(env, plat).filter((d) => d && d !== local);
  return [local, ...resto].join(delimitadorDe(plat));
}

/** El entorno para correr `pa`: el de la app con `~/.local/bin` adelante en el PATH. */
export function entornoPa(env: Env, home: string, plat: Plataforma = plataformaActual()): Env {
  return { ...env, [clavePath(env, plat)]: pathConLocal(env, home, plat) };
}

/**
 * El entorno para correr `agy` (y las herramientas de comandos que él lanza, donde el líder de Gemini llama a `pa`): `~/.local/bin`
 * adelante y la carpeta del `pa` encontrado (`HILOS_PA`, o el del PATH de la app) justo después, para que `pa` no quede en
 * "command not found" aunque viva fuera del PATH que hereda el proceso (unidad de systemd, menú de apps, WSL).
 */
export function entornoAgy(env: Env, home: string, esEjecutable: (f: string) => boolean = ejecutable, plat: Plataforma = plataformaActual()): Env {
  const pa = resolverPa(env, home, esEjecutable, plat);
  const dirPa = caminoDe(plat).isAbsolute(pa) ? caminoDe(plat).dirname(pa) : "";
  const base = pathConLocal(env, home, plat).split(delimitadorDe(plat));
  const [local, ...resto] = base;
  const dirs = [local, ...(dirPa && dirPa !== local ? [dirPa] : []), ...resto.filter((d) => d !== dirPa)];
  return { ...env, [clavePath(env, plat)]: dirs.join(delimitadorDe(plat)) };
}

/** El `pa` del líder de Codex recibe el id de Trama que identifica sus corridas y recibe sus avisos. */
export function entornoCodexLider(env: Env, home: string, lider: { sid: string; nombre: string }): Env {
  const { CLAUDE_CONFIG_DIR, OPENAI_API_KEY, CODEX_API_KEY, ...limpio } = env;
  return entornoAgy({ ...limpio, ...(lider.sid ? { PA_JEFE: lider.nombre, PA_JEFE_ID: lider.sid } : {}) }, home);
}

/**
 * La variable de entorno si está; si no, el binario del PATH (el de la app, tal cual vino); si no,
 * `~/.local/bin/<nombre>`. Si no aparece en ningún lado queda el nombre pelado: el error de spawn
 * dice qué falta. En Windows el binario es `<nombre>.exe` (o el nombre tal cual): nunca un `.cmd`.
 */
export function resolverBinario(
  nombre: string,
  variable: string,
  env: Env,
  home: string,
  esEjecutable: (f: string) => boolean = ejecutable,
  plat: Plataforma = plataformaActual(),
): string {
  if (env[variable]) return env[variable];
  const c = caminoDe(plat);
  const nombres = plat === "win32" ? [`${nombre}.exe`, nombre] : [nombre];
  for (const d of dirsDelPath(env, plat)) {
    if (!d) continue;
    for (const n of nombres) if (esEjecutable(c.join(d, n))) return c.join(d, n);
  }
  const bin = carpetaBin(env, home, plat);
  for (const n of nombres) if (esEjecutable(c.join(bin, n))) return c.join(bin, n);
  return nombre;
}

/** `pa`: `HILOS_PA`, el del PATH o `~/.local/bin/pa`. */
export function resolverPa(env: Env, home: string, esEjecutable: (f: string) => boolean = ejecutable, plat: Plataforma = plataformaActual()): string {
  return resolverBinario("pa", "HILOS_PA", env, home, esEjecutable, plat);
}

const ESCRIPTO_JS = /\.[cm]?js$/i;

/**
 * Qué se lanza para correr una herramienta de trama (`pa`, `tablero`, `reparto`): el principio de la línea de comandos, **sin sus
 * argumentos**. Linux: `[<binario>]`, el de siempre. Windows: `[node.exe, <script>.js]` y nunca un `.cmd` (Node ≥ 18.20.2 no lanza
 * un `.cmd`/`.bat` sin shell: EINVAL). El script es el de la variable si apunta a un `.js`, o `<nombre>.js` en la carpeta de binarios o en
 * la app; si no está, el nombre pelado y el error de spawn dice qué falta. Usar con `lanzarCmd` / `entornoCmd`.
 */
export function resolverComando(
  nombre: string,
  variable: string,
  env: Env,
  home: string,
  esEjecutable: (f: string) => boolean = ejecutable,
  plat: Plataforma = plataformaActual(),
): string[] {
  if (plat !== "win32") return [resolverBinario(nombre, variable, env, home, esEjecutable, plat)];
  const node = esEjecutable(nodeWindows(env, home)) ? nodeWindows(env, home) : process.execPath;
  const v = env[variable];
  if (v) return ESCRIPTO_JS.test(v) ? [node, v] : [v];
  const c = path.win32;
  const bin = carpetaBin(env, home, plat);
  const app = carpetaApp(env, home, plat);
  // El CLI compilado vive en `<app>\dist-electron\cli\<nombre>.js` (así lo arma el payload nativo); el `.cmd` de bin\ sólo lo usa quien tipea en una terminal.
  const propio = path.join(path.dirname(fileURLToPath(import.meta.url)), "cli", `${nombre}.js`);
  const candidatos = [c.join(app, "dist-electron", "cli", `${nombre}.js`), propio, c.join(bin, `${nombre}.js`), c.join(app, `${nombre}.js`), c.join(app, "bin", `${nombre}.js`)];
  for (const js of candidatos) if (esEjecutable(js)) return [node, js];
  const exe = resolverBinario(nombre, variable, env, home, esEjecutable, plat);
  return [exe];
}

/** Las herramientas propias de trama y la variable que fija su ruta (las de `cli/`; `gate` y `clasificar` aún no tienen CLI en TS y quedan por su nombre). */
export const HERRAMIENTAS_PROPIAS: Readonly<Record<string, string>> = {
  pa: "HILOS_PA",
  reparto: "HILOS_REPARTO",
  tablero: "HILOS_TABLERO",
  cuentas: "HILOS_CUENTAS",
  workers: "HILOS_WORKERS",
  "trama-estado": "HILOS_TRAMA_ESTADO",
  gate: "HILOS_GATE",
  clasificar: "HILOS_CLASIFICAR",
};

/**
 * EL ayudante para lanzar una herramienta propia: el principio de la línea de comandos, sin sus argumentos. Linux/mac: `[<binario>]`, el de
 * siempre. Windows: `[node.exe, <app>\dist-electron\cli\<nombre>.js]` directo, nunca un `.cmd` ni `cmd.exe` (sin problemas de comillas ni de
 * `spawn pa ENOENT`: node no resuelve `.cmd` sin shell). Usar con `lanzarPropio` / `lanzarPropioSync` / `spawnPropio` o con `entornoCmd`.
 */
export function comandoPropio(
  nombre: string,
  env: Env = process.env,
  home: string = homeDe(env),
  esEjecutable: (f: string) => boolean = ejecutable,
  plat: Plataforma = plataformaActual(),
): string[] {
  return resolverComando(nombre, HERRAMIENTAS_PROPIAS[nombre] ?? `HILOS_${nombre.toUpperCase().replace(/-/g, "_")}`, env, home, esEjecutable, plat);
}

/** El entorno para lanzar `prefijo`: si el "node" es el propio ejecutable de la app (Electron), le pide que se porte como node. */
export function entornoCmd(prefijo: string[], env: Env): Env {
  if (prefijo.length > 1 && prefijo[0] === process.execPath && process.versions.electron) return { ...env, ELECTRON_RUN_AS_NODE: "1" };
  return env;
}

/** `execFile` de un comando armado por `resolverComando`: el prefijo y después los argumentos. Sin shell. */
export function lanzarCmd(
  prefijo: string[],
  args: string[],
  opciones: ExecFileOptions,
  fin: (err: ExecFileException | null, stdout: string, stderr: string) => void,
) {
  return execFile(prefijo[0], [...prefijo.slice(1), ...args], { windowsHide: true, ...opciones, env: entornoCmd(prefijo, (opciones.env ?? process.env) as Env) as NodeJS.ProcessEnv, encoding: "utf8" }, (e, o, r) => fin(e, String(o), String(r)));
}

/**
 * `agy` (Antigravity CLI): lo de `resolverBinario` y, si no aparece (en Windows: `.cmd`/`.exe` en el PATH, el prefijo de npm y sus carpetas), las carpetas donde sus instaladores lo dejan fuera del PATH de una
 * unidad de systemd o de WSL (`/usr/local/bin`, `/usr/bin`, `~/.antigravity/bin`…). Si no está en ningún lado queda `agy` pelado.
 */
export function resolverAgy(env: Env, home: string, esEjecutable: (f: string) => boolean = ejecutable, plat: Plataforma = plataformaActual()): string {
  // Linux: el de ~/.local/bin (el que deja Actualizar) gana sobre el del sistema aunque el PATH no lo traiga primero.
  if (plat !== "win32" && !env.HILOS_AGY) {
    const propio = path.posix.join(carpetaBin(env, home, plat), "agy");
    if (esEjecutable(propio)) return propio;
  }
  const r = resolverBinario("agy", "HILOS_AGY", env, home, esEjecutable, plat);
  if (r !== "agy") return r;
  if (plat === "win32") {
    // Windows: `agy` puede ser un `.cmd` (npm) o un `.exe` fuera del PATH de la app; se mira el PATH, el prefijo de npm y las carpetas de sus instaladores.
    const c = path.win32;
    const local = env.LOCALAPPDATA ?? c.join(home, "AppData", "Local");
    const extra = [c.join(home, ".local", "bin"), carpetaBin(env, home, plat), c.join(home, ".antigravity", "bin"), c.join(home, ".antigravity-cli", "bin"), c.join(home, ".gemini", "antigravity-cli", "bin"), c.join(local, "Programs", "Antigravity", "bin"), c.join(local, "Antigravity", "bin"), c.join(local, "agy", "bin")];
    return resolverNpm("agy", env, home, extra, esEjecutable, plat);
  }
  const donde = ["/usr/local/bin", "/usr/bin", path.join(home, ".antigravity", "bin"), path.join(home, ".antigravity-cli", "bin"), path.join(home, ".gemini", "antigravity-cli", "bin")];
  for (const d of donde) if (esEjecutable(path.join(d, "agy"))) return path.join(d, "agy");
  return r;
}

/** `agy` como `resolverAgy`, pero null si no está (no devuelve el nombre pelado): lo usan trama-estado, cuentas, chequeo y reparto. */
export const hallarAgy = (env: Env, home: string, esEjecutable: (f: string) => boolean = ejecutable, plat: Plataforma = plataformaActual()): string | null => {
  const r = resolverAgy(env, home, esEjecutable, plat);
  return r === "agy" ? null : r;
};

/**
 * `tailscale`: lo de `resolverBinario` y, en Windows (el instalador no lo pone en el PATH de un servicio), el `tailscale.exe` de
 * `Program Files\Tailscale` (también el x86). Si no aparece queda `tailscale` pelado.
 */
export function resolverTailscale(env: Env, home: string, esEjecutable: (f: string) => boolean = ejecutable, plat: Plataforma = plataformaActual()): string {
  const r = resolverBinario("tailscale", "HILOS_TAILSCALE", env, home, esEjecutable, plat);
  if (r !== "tailscale" || plat !== "win32") return r;
  const dato = (k: string) => env[k] ?? env[Object.keys(env).find((x) => x.toLowerCase() === k.toLowerCase()) ?? ""];
  const bases = [dato("ProgramFiles"), dato("ProgramW6432"), dato("ProgramFiles(x86)"), "C:\\Program Files", "C:\\Program Files (x86)"].filter((b): b is string => !!b);
  for (const b of new Set(bases)) {
    const exe = path.win32.join(b, "Tailscale", "tailscale.exe");
    if (esEjecutable(exe)) return exe;
  }
  return r;
}

/** Las carpetas donde `npm i -g` deja sus binarios: Linux `<prefijo>/bin`; Windows el prefijo mismo (`%APPDATA%\npm`), donde quedan los `.cmd`. */
export function carpetasNpm(env: Env, home: string, plat: Plataforma = plataformaActual()): string[] {
  const c = caminoDe(plat);
  const prefijo = env.npm_config_prefix;
  if (plat === "win32") return [...new Set([prefijo, env.APPDATA ? c.join(env.APPDATA, "npm") : "", c.join(home, "AppData", "Roaming", "npm")].filter((d): d is string => !!d))];
  return [prefijo ? c.join(prefijo, "bin") : "", c.join(home, ".npm-global", "bin"), "/usr/local/bin"].filter(Boolean);
}

/**
 * Un binario instalado con npm (`dsh`, `opencode`): el PATH, las `extra` (como `~/.local/bin`), el prefijo global de npm y la carpeta de node.
 * En Windows npm deja `<nombre>.cmd` (y `.exe` en algunos): se prueban en ese orden y se devuelve la ruta tal cual; para lanzarla hay que pasarla
 * por `paraLanzar`. Sin nada: el nombre pelado.
 */
export function resolverNpm(nombre: string, env: Env, home: string, extra: string[], esEjecutable: (f: string) => boolean = ejecutable, plat: Plataforma = plataformaActual()): string {
  const c = caminoDe(plat);
  const nombres = plat === "win32" ? [`${nombre}.cmd`, `${nombre}.exe`, nombre] : [nombre];
  const dirs = [...dirsDelPath(env, plat), ...extra, ...carpetasNpm(env, home, plat), c.dirname(process.execPath)].filter(Boolean);
  for (const d of dirs) for (const n of nombres) if (esEjecutable(c.join(d, n))) return c.join(d, n);
  return nombre;
}

/** El `claude` de la app: `HILOS_CLAUDE`, el del PATH o `~/.local/bin` (`claude.exe`), y en Windows el `claude.cmd` de npm. Sin nada: `claude` pelado. */
export function resolverClaude(env: Env, home: string, esEjecutable: (f: string) => boolean = ejecutable, plat: Plataforma = plataformaActual()): string {
  const r = resolverBinario("claude", "HILOS_CLAUDE", env, home, esEjecutable, plat);
  if (r !== "claude" || plat !== "win32") return r;
  // El instalador nativo de Claude Code deja `claude.exe` en `%USERPROFILE%\.local\bin`, que no siempre está en el PATH de la app.
  const propio = path.win32.join(home, ".local", "bin", "claude.exe");
  if ((esEjecutable ?? ejecutable)(propio)) return propio;
  return resolverNpm("claude", env, home, [carpetaBin(env, home, plat)], esEjecutable, plat);
}

const listarDir = (d: string): string[] => {
  try {
    return readdirSync(d);
  } catch {
    return [];
  }
};

/** «0.169.0-x86_64-pc-windows-msvc» antes que «0.99.1-…»: compara la versión del principio número a número, de mayor a menor. */
const porVersionDesc = (a: string, b: string): number => {
  const v = (s: string) => (/^(\d+)\.(\d+)\.(\d+)/.exec(s) ?? []).slice(1).map(Number);
  const [x, y] = [v(a), v(b)];
  for (let i = 0; i < 3; i++) if ((y[i] ?? -1) !== (x[i] ?? -1)) return (y[i] ?? -1) - (x[i] ?? -1);
  return 0;
};

/**
 * El `codex` (ChatGPT): `HILOS_CODEX`, el del PATH o `~/.local/bin`, y en Windows el `codex.cmd` de npm (que no siempre está en el PATH de la app)
 * y el de la app de escritorio de Codex: deja `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin` en el PATH (a veces vacía) y el binario de verdad en
 * `~\.codex\packages\app-server-daemon\releases\<versión>\bin\codex.exe`. Se usa la versión más nueva de `releases`, no la unión `current`:
 * Windows la rechaza fuera de la app («punto de montaje no confiable»).
 */
export function resolverCodex(env: Env, home: string, esEjecutable: (f: string) => boolean = ejecutable, plat: Plataforma = plataformaActual(), listar: (d: string) => string[] = listarDir): string {
  const r = resolverBinario("codex", "HILOS_CODEX", env, home, esEjecutable, plat);
  if (r !== "codex") return r;
  if (plat !== "win32") return resolverNpm("codex", env, home, [], esEjecutable, plat);
  const c = path.win32;
  const local = env.LOCALAPPDATA ?? c.join(home, "AppData", "Local");
  const releases = c.join(home, ".codex", "packages", "app-server-daemon", "releases");
  const app = listar(releases)
    .filter((n) => /windows/i.test(n))
    .sort(porVersionDesc)
    .map((n) => c.join(releases, n, "bin"));
  return resolverNpm("codex", env, home, [c.join(local, "Programs", "OpenAI", "Codex", "bin"), ...app], esEjecutable, plat);
}

/** `codex` como `hallarAgy`: la ruta, o null si no está. Lo usan Cuentas, el chequeo de pa y el reparto: los tres lo ven igual. */
export const hallarCodex = (env: Env, home: string, esEjecutable: (f: string) => boolean = ejecutable, plat: Plataforma = plataformaActual(), listar: (d: string) => string[] = listarDir): string | null => {
  const r = resolverCodex(env, home, esEjecutable, plat, listar);
  return r === "codex" ? null : r;
};

/**
 * El programa oficial `grok` (xAI): `HILOS_GROK`, el del PATH, `$GROK_HOME/bin`, `~/.grok/bin` y `~/.local/bin`
 * (Windows: `%USERPROFILE%\.grok\bin\grok.exe`, `%USERPROFILE%\.local\bin`, prefijo de npm; lanzar siempre con `paraLanzar`).
 * Nunca busca `agent` (puede ser de otro programa). Sin nada: `grok` pelado.
 */
export function resolverGrok(
  env: Env = process.env,
  home?: string,
  esEjecutable: (f: string) => boolean = ejecutable,
  plat: Plataforma = plataformaActual(),
): string {
  const h = home ?? homeDe(env, plat);
  const r = resolverBinario("grok", "HILOS_GROK", env, h, esEjecutable, plat);
  if (r !== "grok") return r;
  const c = caminoDe(plat);
  const grokHomeBin = env.GROK_HOME ? c.join(env.GROK_HOME, "bin") : "";
  if (plat === "win32") {
    const propios = [grokHomeBin, c.join(h, ".grok", "bin"), c.join(h, ".local", "bin")].filter(Boolean);
    for (const d of propios) {
      for (const n of ["grok.exe", "grok"]) if (esEjecutable(c.join(d, n))) return c.join(d, n);
    }
    return resolverNpm("grok", env, h, [...propios, carpetaBin(env, h, plat)], esEjecutable, plat);
  }
  const donde = [grokHomeBin, c.join(h, ".grok", "bin"), c.join(h, ".local", "bin"), "/usr/local/bin"].filter(Boolean);
  for (const d of donde) if (esEjecutable(c.join(d, "grok"))) return c.join(d, "grok");
  return resolverNpm("grok", env, h, [], esEjecutable, plat);
}

/** `grok` como `hallarCodex`: la ruta, o null si no está. Acepta llamarse sin argumentos (lo usa la parte 2). */
export const hallarGrok = (
  env: Env = process.env,
  home?: string,
  esEjecutable: (f: string) => boolean = ejecutable,
  plat: Plataforma = plataformaActual(),
): string | null => {
  const r = resolverGrok(env, home, esEjecutable, plat);
  return r === "grok" ? null : r;
};

/** `claude` como `hallarAgy`: la ruta, o null si no está (no devuelve el nombre pelado). */
export const hallarClaude = (env: Env, home: string, esEjecutable: (f: string) => boolean = ejecutable, plat: Plataforma = plataformaActual()): string | null => {
  const r = resolverClaude(env, home, esEjecutable, plat);
  return r === "claude" ? null : r;
};

const ES_CMD = /\.(cmd|bat)$/i;

/** Un argumento para la línea de `cmd.exe`: entre comillas si lleva espacios o caracteres que cmd interpreta; tira si lleva `"`, `%` o un salto de línea (no hay forma segura de pasarlos). */
function argParaCmd(a: string): string {
  if (/["%\r\n]/.test(a)) throw new Error(`argumento no apto para cmd.exe: ${JSON.stringify(a.slice(0, 40))}`);
  return a === "" || /[\s&|<>^()!,;=]/.test(a) ? `"${a}"` : a;
}

/**
 * El entorno de una llamada NO interactiva de agy (`agy models`, `agy -p /quota`, …). Con la sesión de Google vencida agy abre el login en el
 * navegador en CADA llamada (2026-11-15: ~70 pestañas «Sign in with Google → Antigravity» en una hora): sin pantalla ni navegador
 * (`DISPLAY`, `WAYLAND_DISPLAY`, el escritorio, `BROWSER=/bin/false`) xdg-open no tiene qué abrir. El llavero sigue andando (no toca
 * `DBUS_SESSION_BUS_ADDRESS`). En Windows no hay variable que lo impida: ahí sólo frenan las pausas de quien llama (reparto).
 */
export function envSinNavegador(env: Env = process.env, plat: Plataforma = plataformaActual()): Env {
  const e: Env = { ...env };
  if (plat === "win32") return e;
  for (const v of ["DISPLAY", "WAYLAND_DISPLAY", "WAYLAND_SOCKET", "XDG_CURRENT_DESKTOP", "DESKTOP_SESSION", "KDE_FULL_SESSION", "GNOME_DESKTOP_SESSION_ID"]) delete e[v];
  e.BROWSER = "/bin/false";
  return e;
}

/** La variable con que agy guarda y lee el token de Google SÓLO del archivo (`~/.gemini/antigravity-cli/antigravity-oauth-token`), sin el llavero. */
export const VAR_ALMACEN_AGY = "AGY_CLI_FORCE_FILE_TOKEN_STORAGE";

/**
 * Deja a agy leyendo la sesión siempre del mismo lugar. Por defecto agy prueba el llavero del sistema y, si tarda 5 s o está bloqueado,
 * pasa al archivo durante una hora: si el login quedó sólo en el llavero, en esa hora no hay sesión y pide iniciarla de nuevo (PC,
 * 2026-12: ~2000 llamadas así en ocho días, con el sondeo de cada minuto encima). Si el archivo del token ya existe se fuerza el
 * archivo (se renueva solo y no depende del llavero); si no existe no se toca nada, para no dejar sin sesión a quien la tiene sólo en
 * el llavero. En Windows no se fuerza (el Administrador de credenciales no mostró este problema). Cambia `env` y dice si la puso.
 */
export function fijarAlmacenAgy(env: Env = process.env, home: string = homeDe(env), plat: Plataforma = plataformaActual(), existe: (f: string) => boolean = existsSync): boolean {
  if (plat === "win32" || env[VAR_ALMACEN_AGY] !== undefined) return false;
  if (!existe(path.join(home, ".gemini", "antigravity-cli", "antigravity-oauth-token"))) return false;
  env[VAR_ALMACEN_AGY] = "1";
  return true;
}

const leerSiHay = (f: string): string | null => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};

/**
 * El programa al que llama un `.cmd` de npm (cmd-shim): la ruta relativa a la carpeta del `.cmd` y si se corre con node (un `.js`) o directo
 * (un `.exe`). `null` si el archivo no es un shim de npm (los `.cmd` propios de Trama, por ejemplo, ponen variables antes).
 */
export function destinoShimNpm(cmd: string, leer: (f: string) => string | null): { destino: string; conNode: boolean } | null {
  const t = leer(cmd);
  if (!t || !/^@ECHO off/i.test(t.trimStart())) return null;
  const m = [...t.matchAll(/(\"%_prog%\"\s+)?"%dp0%\\([^"%]+)"\s+%\*/g)].pop();
  if (!m) return null;
  return { destino: m[2]!, conNode: Boolean(m[1]) };
}

/** Cómo se lanza un comando: el ejecutable, sus argumentos y si Node debe pasarlos tal cual (`windowsVerbatimArguments`). */
export type Lanzar = { file: string; args: string[]; verbatim: boolean };

/**
 * `cmd args` listo para `spawn`/`execFile`. Linux y los `.exe`: tal cual. Un `.cmd`/`.bat` (los binarios de npm en Windows) no se puede lanzar
 * directo (Node ≥ 18.20.2: EINVAL): va por `cmd.exe /d /s /c "<cmd> <args>"` con los argumentos verbatim. Sin shell de Node.
 */
export function paraLanzar(cmd: string, args: string[], env: Env = process.env, plat: Plataforma = plataformaActual()): Lanzar {
  if (plat !== "win32" || !ES_CMD.test(cmd)) return { file: cmd, args, verbatim: false };
  // El `.cmd` de npm sólo llama al programa de verdad: se lanza ése, sin cmd.exe. Así pasan los argumentos que cmd.exe no acepta (la tarea de
  // un worker trae saltos de línea: con `claude.cmd` de npm no arrancaba ningún worker, medido en el CI de Windows).
  const shim = destinoShimNpm(cmd, leerSiHay);
  if (shim) {
    const dir = path.win32.dirname(cmd);
    const destino = path.win32.join(dir, shim.destino);
    if (existsSync(destino)) {
      if (!shim.conNode) return { file: destino, args, verbatim: false };
      const nodeAlLado = path.win32.join(dir, "node.exe");
      return { file: existsSync(nodeAlLado) ? nodeAlLado : "node", args: [destino, ...args], verbatim: false };
    }
  }
  const linea = [cmd, ...args].map(argParaCmd).join(" ");
  return { file: env.ComSpec || env.COMSPEC || "cmd.exe", args: ["/d", "/s", "/c", `"${linea}"`], verbatim: true };
}

/** `execFile` de una herramienta propia (`comandoPropio` + `lanzarCmd`). */
export function lanzarPropio(
  nombre: string,
  args: string[],
  opciones: ExecFileOptions,
  fin: (err: ExecFileException | null, stdout: string, stderr: string) => void,
) {
  return lanzarCmd(comandoPropio(nombre, (opciones.env ?? process.env) as Env), args, opciones, fin);
}

/** `execFileSync` de una herramienta propia: devuelve su stdout. */
export function lanzarPropioSync(nombre: string, args: string[], opciones: ExecFileSyncOptions = {}, home?: string): string {
  const env = (opciones.env ?? process.env) as Env;
  const p = comandoPropio(nombre, env, home);
  return String(execFileSync(p[0], [...p.slice(1), ...args], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], ...opciones, env: entornoCmd(p, env) as NodeJS.ProcessEnv, encoding: "utf8" }));
}

/** `spawn` de una herramienta propia. */
export function spawnPropio(nombre: string, args: string[], opciones: SpawnOptions = {}): ChildProcess {
  const env = (opciones.env ?? process.env) as Env;
  const p = comandoPropio(nombre, env);
  return spawn(p[0], [...p.slice(1), ...args], { windowsHide: true, ...opciones, env: entornoCmd(p, env) as NodeJS.ProcessEnv });
}
