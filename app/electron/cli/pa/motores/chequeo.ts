// Antes de lanzar otro motor: ¿está el programa, la sesión, la key, el servidor local? Cada `chequear` devuelve el motivo de la
// caída (vacío = va), como `motivo_cae` en motor/bin/pa (gemini_chequear, codex_chequear, dsh_chequear, opencode_chequear,
// plugin_cargado, dsh_clave, dsh_bin, opencode_bin, local_de, local_estado). El cupo no se mira acá: lo elige reparto.
import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { carpetasNpm as carpetasNpmApp, envSinNavegador, hallarAgy, hallarCodex, hallarGrok, paraLanzar } from "../../../binario.ts";
import { caminoDe, carpetaApp, configTrama, homeDe, plataformaActual, type Plataforma } from "../../../rutas.ts";
import { enPath, esEjecutable } from "../../base/buscar.ts";
import { motivoCodex, sesionCodex, veredictoDeLogin } from "../../codex-sesion.ts";
import { entornoConsultaGrok, sinSesionGrok, tieneArchivoSesionGrok } from "../../grok-modelos.ts";
import { instalarPluginAgy } from "../../plugin-agy.ts";
import { rutaReal, resolverProyecto } from "../../proyecto-ruta.ts";
import { faltaParaEncierro } from "../encierro.ts";
import { piezaMotor, type Env, type OpcionesMotor } from "../entorno.ts";
import { calza, dshGratis, dshModeloDe, dshProveedor, esNvidia, esOpencode, OC_MODELOS } from "./modelos.ts";
import { privacidad, esOllamaNube } from "./privacidad.ts";

/** Las rutas de los runners (PA_DSH_CORRER, PA_OPENCODE_CORRER o los del motor). */
export const dshCorrer = (env: Env, o?: OpcionesMotor) => env.PA_DSH_CORRER || piezaMotor("dsh/correr.mjs", env, o);
export const opencodeCorrer = (env: Env, o?: OpcionesMotor) => env.PA_OPENCODE_CORRER || piezaMotor("opencode/correr.mjs", env, o);
/** La carpeta de los shims de git y cargo del motor (PA_CODEX_SHIMS la cambia). */
export const codexShims = (env: Env, o?: OpcionesMotor): string => env.PA_CODEX_SHIMS || path.dirname(piezaMotor("codex/bin/git.mjs", env, o));

/** `$TRAMA_CLAVES` o `$XDG_CONFIG_HOME/trama/claves.env` (el contrato con la app). */
export const clavesEnv = (env: Env, plat: Plataforma = plataformaActual()) => env.TRAMA_CLAVES || path.join(configTrama(env, homeDe(env, plat), plat), "claves.env");

/** La key de un proveedor: el entorno primero y, si no, claves.env (NOMBRE=valor, sin `source`, con o sin comillas). */
export function dshClave(nombre: string, env: Env, plat: Plataforma = plataformaActual()): string {
  if (nombre !== "OPENCODE_API_KEY" && nombre !== "DEEPSEEK_API_KEY" && nombre !== "NVIDIA_API_KEY") return "";
  let v = env[nombre] ?? "";
  const f = clavesEnv(env, plat);
  if (!v && existsSync(f)) {
    let txt = "";
    try {
      txt = readFileSync(f, "utf8");
    } catch {
      txt = "";
    }
    const ls = txt.split("\n");
    if (ls[ls.length - 1] === "") ls.pop();
    const re = new RegExp(`^[ \\t\\n\\v\\f\\r]*(export[ \\t\\n\\v\\f\\r]+)?${nombre}[ \\t\\n\\v\\f\\r]*=[ \\t\\n\\v\\f\\r]*(.*)$`);
    for (let l of ls) {
      l = l.replace(/\r$/, "");
      const m = re.exec(l);
      if (!m) continue;
      v = m[2]!.replace(/[ \t\n\v\f\r]+$/, "");
      const q = /^"(.*)"$/.exec(v) ?? /^'(.*)'$/.exec(v);
      if (q) v = q[1]!;
    }
    if (!/^[A-Za-z0-9._~+/=:-]+$/.test(v)) v = "";
  }
  return v;
}

/** Un binario: la variable que lo fija (si está, sólo ella), el PATH y después las carpetas de instalación de siempre. */
function binario(nombre: string, fijo: string | undefined, extra: string[], env: Env, plat: Plataforma): string {
  if (fijo) return esEjecutable(fijo, plat) ? fijo : "";
  return enPath(nombre, extra, env, plat) ?? "";
}
const carpetasNpm = (env: Env, home: string, plat: Plataforma = plataformaActual()) => {
  const c = caminoDe(plat);
  return [c.join(home, ".local", "bin"), ...(env.npm_config_prefix ? [c.join(env.npm_config_prefix, "bin")] : []), c.join(home, ".npm-global", "bin"), "/usr/local/bin"];
};
/**
 * Las carpetas donde buscar dsh además del PATH. Linux: `~/.local/bin` y el prefijo global de npm. Windows: también la raíz del prefijo de
 * la instalación (`<casa>\.local\dsh.cmd`) y `%APPDATA%\npm`: npm no deja los `.cmd` en `bin\`.
 */
export function dirsDsh(env: Env, home: string, plat: Plataforma = plataformaActual()): string[] {
  if (plat !== "win32") return carpetasNpm(env, home, plat);
  const c = path.win32;
  return [c.join(home, ".local", "bin"), c.join(home, ".local"), ...(env.npm_config_prefix ? [env.npm_config_prefix] : []), c.join(env.APPDATA || c.join(home, "AppData", "Roaming"), "npm")];
}
/** El binario dsh: HILOS_DSH, el PATH y `dirsDsh`. "" si no está. */
export const dshBin = (env: Env, plat: Plataforma = plataformaActual()) => binario("dsh", env.HILOS_DSH, dirsDsh(env, homeDe(env, plat), plat), env, plat);
/**
 * Las carpetas donde buscar opencode además del PATH: `~/.opencode/bin` (su instalador) y las de npm. Linux: `~/.local/bin` y el prefijo de npm;
 * Windows: `%APPDATA%\npm` (y el prefijo), donde npm deja `opencode.cmd`, y `~\.local\bin`.
 */
export function dirsOpencode(env: Env, home: string, plat: Plataforma = plataformaActual()): string[] {
  if (plat !== "win32") return [path.posix.join(home, ".opencode", "bin"), ...carpetasNpm(env, home, plat)];
  return [path.win32.join(home, ".opencode", "bin"), path.win32.join(home, ".local", "bin"), ...carpetasNpmApp(env, home, plat)];
}
/** El binario opencode: HILOS_OPENCODE, el PATH y `dirsOpencode`. "" si no está. */
export const opencodeBin = (env: Env, plat: Plataforma = plataformaActual()) => binario("opencode", env.HILOS_OPENCODE, dirsOpencode(env, homeDe(env, plat), plat), env, plat);

// ---------------------------------------------------------------- Ollama

export interface Local {
  id: string;
  url: string;
  modelo: string;
  nombre?: string;
}
/** Un id ollama:… → url, modelo y nombre: de `locales` de modelos.json o, si no está, el Ollama de siempre (OLLAMA_HOST). */
export function localDe(id: string, locales: Local[] | null, env: Env): { url: string; modelo: string; nombre: string } {
  const l = locales?.find((x) => x.id === id);
  // `${r%/}` del bash: le saca una barra al final de la línea (el nombre), no a la url.
  if (l) return { url: l.url, modelo: l.modelo, nombre: (l.nombre || l.modelo).replace(/\/$/, "") };
  let u = env.OLLAMA_HOST || "http://localhost:11434";
  if (!u.startsWith("http")) u = `http://${u}`;
  const m = id.startsWith("ollama:") ? id.slice("ollama:".length) : id;
  return { url: u, modelo: m, nombre: m.replace(/\/$/, "") };
}

/** `<url>/api/tags` (null si no contesta o no es 2xx). */
export async function localTags(url: string, env: Env): Promise<string | null> {
  const s = Number(env.PA_LOCAL_CHEQUEO_S) > 0 ? Number(env.PA_LOCAL_CHEQUEO_S) : 3;
  try {
    const r = await fetch(`${url.replace(/\/$/, "")}/api/tags`, { signal: AbortSignal.timeout(s * 1000) });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}
/** "ok" o el motivo de por qué el servidor no sirve (no contesta, no tiene el modelo). */
export async function localEstado(url: string, modelo: string, env: Env): Promise<string> {
  const t = await localTags(url, env);
  if (t === null) return `el servidor ${url} no responde (${url}/api/tags)`;
  let j: unknown;
  try {
    j = JSON.parse(t);
  } catch {
    return "ok";
  }
  const ms = (j as { models?: unknown } | null)?.models;
  if (Array.isArray(ms)) {
    const nombres = ms.flatMap((x) => [(x as Record<string, unknown> | null)?.name, (x as Record<string, unknown> | null)?.model]);
    if (!nombres.some((n) => n === modelo || n === `${modelo}:latest`)) return `el servidor ${url} no tiene el modelo '${modelo}' (ollama pull ${modelo})`;
  }
  return "ok";
}

// ---------------------------------------------------------------- privacidad + programa

/**
 * Por qué un motor no va, con su clase: `candado` = el candado de contenido (secreto en el pedido, repo con secretos), que ningún
 * otro motor remoto resuelve y que un `-m` explícito no debe esquivar mandando el pedido a Claude. Lo demás (agy sin sesión, sin
 * programa, sin key…) es un string pelado: se arregla del lado de la máquina. Un chequeo devuelve "" si va.
 */
export interface Motivo {
  texto: string;
  candado: boolean;
  /** Se cobra por uso y la persona no lo eligió (pago.ts): no se lanza nada. */
  pago?: boolean;
}
export type ResultadoChequeo = string | Motivo;
export const textoDe = (r: ResultadoChequeo): string => (typeof r === "string" ? r : r.texto);
export const esCandado = (r: ResultadoChequeo): boolean => typeof r !== "string" && r.candado;
export const esPago = (r: ResultadoChequeo): boolean => typeof r !== "string" && r.pago === true;

/** La carpeta real del proyecto (`realpath -m "$(proyecto-ruta X)"`), o "" si no se encuentra. */
function rutaProyecto(proyecto: string, env: Env): string {
  try {
    const r = resolverProyecto(proyecto, env);
    return r.ok ? (rutaReal(r.ruta) ?? path.resolve(r.ruta)) : "";
  } catch {
    return "";
  }
}
const privacidadDe = (d: Pick<DatosChequeo, "proyecto" | "tarea" | "env" | "auditarSha">, destino: string): Motivo | "" => {
  const r = rutaProyecto(d.proyecto, d.env);
  const t = r ? privacidad(r, d.tarea, destino, d.auditarSha) : "";
  return t ? { texto: t, candado: true } : "";
};

/** ¿El json de `agy -p /hooks` dice que el hook pa-worker está cargado y habilitado (con su PreToolUse)? */
export function pluginCargado(json: string): boolean {
  try {
    const hooks = (JSON.parse(json) as { command?: { data?: { hooks?: unknown } } } | null)?.command?.data?.hooks;
    if (!Array.isArray(hooks)) return false;
    return hooks.some(
      (h) => h?.name === "pa-worker" && h.enabled !== false && Array.isArray(h.actions) && h.actions.some((a: { event?: unknown } | null) => a?.event === "PreToolUse"),
    );
  } catch {
    return false;
  }
}

/** Datos comunes de un chequeo: el proyecto y la tarea (privacidad), el entorno y el de la cuenta (agy corre /hooks con su HOME). */
export interface DatosChequeo {
  proyecto: string;
  tarea: string;
  /** La corrida es de `--auditar`: el commit que audita. Ese hash, y ningún otro, no cuenta como token largo. */
  auditarSha?: string;
  env: Env;
  /** El entorno del proceso del worker con la cuenta aplicada (default: `env`). */
  envCuenta?: Env;
  plat?: Plataforma;
  /** El modelo de codex que `pa` va a usar sin que se lo pidieran con -m: sólo vale la suscripción de ChatGPT. */
  sinPedirlo?: string;
  /** Codex pedido con -m: la persona lo eligió para esto (pago.ts), así que vale también con clave de API. */
  elegido?: boolean;
  /** `spawnSync` y `enPath` (los tests los reemplazan). */
  spawn?: typeof spawnSync;
  buscar?: (nombre: string) => string | null;
  /** Windows: deja el plugin pa-worker de agy en su lugar (default: `instalarPluginAgy` con los hooks de la app instalada). */
  repararPlugin?: () => void;
}

/**
 * Corre un programa del PATH (agy, codex) sin el `shell` de Node (DEP0190: con args se pegan sin escapar). Un `.exe` va directo; el `.cmd`
 * de npm en Windows va por `cmd.exe /d /s /c "…"` con los argumentos entre comillas (`paraLanzar`).
 */
function correr(bin: string, args: string[], opciones: SpawnSyncOptions, d: DatosChequeo, plat: Plataforma): SpawnSyncReturns<string | Buffer> {
  const l = paraLanzar(bin, args, d.envCuenta ?? d.env, plat);
  return (d.spawn ?? spawnSync)(l.file, l.args, { ...opciones, ...(l.verbatim ? { windowsVerbatimArguments: true } : {}), windowsHide: true });
}

/** Windows: al no estar el plugin se intenta dejarlo (agy pudo instalarse después de Trama); nunca tira. */
function repararPluginAgy(d: DatosChequeo, plat: Plataforma): void {
  try {
    if (d.repararPlugin) return d.repararPlugin();
    const home = homeDe(d.env, plat);
    instalarPluginAgy({ hooks: path.join(carpetaApp(d.env, home, plat), "hooks"), home });
  } catch {
    /* si no se pudo, el chequeo sigue diciendo que falta */
  }
}

/** ¿La salida de agy dice que no hay sesión de Google (o que la pidió y no llegó)? */
export function sinSesionAgy(salida: string): boolean {
  return /not logged into Antigravity|Authentication required|authentication failed|auth cancelled/i.test(salida);
}

export const MOTIVO_SIN_SESION_AGY = "agy no tiene sesión de Google (abrí `agy` en una terminal y entrá con tu cuenta)";

/** Gemini (agy): privacidad, agy en el PATH, la sesión de Google y el plugin pa-worker cargado. */
export function chequearAgy(d: DatosChequeo): string {
  return textoDe(chequeoAgy(d));
}
/** Lo mismo que `chequearAgy`, pero con la clase del motivo (candado de contenido u otro). */
export function chequeoAgy(d: DatosChequeo): ResultadoChequeo {
  const plat = d.plat ?? plataformaActual();
  const m = privacidadDe(d, "Google");
  if (m) return m;
  // El mismo resolvedor que la app (npm, %LOCALAPPDATA%, /usr/local/bin): si no está, null.
  const bin = d.buscar ? d.buscar("agy") : hallarAgy(d.env, homeDe(d.env, plat), (f) => esEjecutable(f, plat), plat);
  if (!bin) return "agy no está en el PATH";
  const s = Number(d.env.PA_AGY_CHEQUEO_S) > 0 ? Number(d.env.PA_AGY_CHEQUEO_S) : 40;
  let error = "";
  const hooks = () => {
    const r = correr(bin, ["-p", "/hooks", "--output-format", "json"], { env: envSinNavegador(d.envCuenta ?? d.env, plat), encoding: "utf8", timeout: s * 1000, stdio: ["ignore", "pipe", "pipe"] }, d, plat);
    error = String(r.stderr ?? "");
    return String(r.stdout ?? "");
  };
  let json = hooks();
  // Sin sesión, agy no contesta el json: pide entrar con Google (y espera). No es que falte el plugin.
  if (!pluginCargado(json) && sinSesionAgy(json + "\n" + error)) return MOTIVO_SIN_SESION_AGY;
  if (!pluginCargado(json) && plat === "win32") {
    repararPluginAgy(d, plat);
    json = hooks();
  }
  if (!pluginCargado(json))
    return plat === "win32"
      ? "el plugin pa-worker de agy no está cargado (sin él no hay guardias; reabrí o reinstalá Trama para que lo deje en su lugar)"
      : "el plugin pa-worker de agy no está cargado (sin él no hay guardias: correr motor/scripts/instalar-producto.sh)";
  return "";
}

/** ChatGPT (codex): privacidad, codex en el PATH y sesión iniciada. */
export function chequearCodex(d: DatosChequeo): string {
  return textoDe(chequeoCodex(d));
}
/** Lo mismo que `chequearCodex`, pero con la clase del motivo. */
export function chequeoCodex(d: DatosChequeo): ResultadoChequeo {
  const plat = d.plat ?? plataformaActual();
  const m = privacidadDe(d, "OpenAI");
  if (m) return m;
  const bin = d.buscar ? d.buscar("codex") : hallarCodex(d.env, homeDe(d.env, plat), (f) => esEjecutable(f, plat), plat);
  if (!bin) return "codex no está en el PATH (npm install -g @openai/codex)";
  // Sin -m, sólo la suscripción: una clave de API se cobra por uso.
  if (d.sinPedirlo) {
    const env = d.envCuenta ?? d.env;
    const motivo = motivoCodex(sesionCodex(bin, { env, home: homeDe(env, plat), plat, spawn: d.spawn }));
    return motivo && `${motivo}: no lo uso solo (para elegirlo a mano: -m ${d.sinPedirlo})`;
  }
  const s = Number(d.env.PA_CODEX_CHEQUEO_S) > 0 ? Number(d.env.PA_CODEX_CHEQUEO_S) : 20;
  const preguntar = () => {
    const r = correr(bin, ["login", "status"], { env: d.envCuenta ?? d.env, encoding: "utf8", timeout: s * 1000, stdio: ["ignore", "pipe", "pipe"] }, d, plat);
    return { estado: r.status, v: veredictoDeLogin(r.status, `${r.stdout ?? ""}\n${r.stderr ?? ""}`) };
  };
  let { estado, v } = preguntar();
  // Una falla pasajera no deja afuera a quien usa la suscripción: se pregunta otra vez.
  if (v === "desconocido" && !(d.elegido && estado === 0)) ({ estado, v } = preguntar());
  if (estado !== 0) return "codex no tiene sesión iniciada (codex login)";
  if (d.elegido || v === "chatgpt") return "";
  return { texto: v === "clave" ? motivoCodex(v) : `o puede que sí: ${motivoCodex(v)}; si usás la suscripción, entrá con \`codex login\` y repetila`, candado: false, pago: true };
}

export const MOTIVO_SIN_SESION_GROK = "Grok no tiene sesión iniciada (grok login --device-code)";

/** Grok (xAI): privacidad, el programa, la sesión y, en Linux, lo que su sandbox necesita. Sin archivo de sesión no se lanza nada. */
export function chequeoGrok(d: DatosChequeo): ResultadoChequeo {
  const plat = d.plat ?? plataformaActual();
  const home = homeDe(d.env, plat);
  const m = privacidadDe(d, "xAI");
  if (m) return m;
  const bin = d.buscar ? d.buscar("grok") : hallarGrok(d.env, home, (f) => esEjecutable(f, plat), plat);
  if (!bin) return "grok no está instalado";
  if (!tieneArchivoSesionGrok(d.env, home, plat)) return MOTIVO_SIN_SESION_GROK;
  // Lo prueba de verdad: con un bwrap que está pero no anda, la corrida fallaría en vez de pasar a otro candidato.
  const falta = plat === "win32" ? "" : faltaParaEncierro(d.env, true, d.spawn);
  if (falta) return `${falta}: sin bubblewrap (el paquete \`bubblewrap\`) Grok no puede encerrar al worker`;
  const s = Number(d.env.PA_GROK_CHEQUEO_S) > 0 ? Number(d.env.PA_GROK_CHEQUEO_S) : 15;
  const r = correr(bin, ["models", "--no-auto-update"], { env: entornoConsultaGrok(d.envCuenta ?? d.env) as NodeJS.ProcessEnv, encoding: "utf8", timeout: s * 1000, stdio: ["ignore", "pipe", "pipe"] }, d, plat);
  // Sólo frena si dice que no hay sesión: una red lenta no es motivo para no intentar.
  return sinSesionGrok(`${r.stdout ?? ""}\n${r.stderr ?? ""}`) ? MOTIVO_SIN_SESION_GROK : "";
}

/**
 * ¿Hay un node para los runners de dsh y opencode? En Windows los corre el mismo node que trae Trama (`process.execPath`, ver
 * `programaDe` en otros-motores.ts), así que no hace falta uno en el PATH del sistema; en Linux se sigue mirando el PATH (como el bash).
 */
const nodeDisponible = (env: Env, plat: Plataforma) => plat === "win32" || !!enPath("node", [], env, plat);

/** opencode (el programa): modelo bien armado, privacidad, node, el runner y opencode instalado. El login no se mira. */
export function chequearOpencode(modelo: string, d: DatosChequeo): string {
  return textoDe(chequeoOpencode(modelo, d));
}
/** Lo mismo que `chequearOpencode`, pero con la clase del motivo. */
export function chequeoOpencode(modelo: string, d: DatosChequeo): ResultadoChequeo {
  const plat = d.plat ?? plataformaActual();
  if (!calza(OC_MODELOS, modelo)) return `'${modelo}' no es un modelo de opencode (opencode:<proveedor>/<modelo>)`;
  const m = privacidadDe(d, "OpenCode");
  if (m) return m;
  if (!nodeDisponible(d.env, plat)) return "node no está en el PATH (opencode lo necesita)";
  if (esNvidia(modelo) && !dshClave("NVIDIA_API_KEY", d.env, plat))
    return `falta NVIDIA_API_KEY para '${modelo}' (NVIDIA NIM, gratis: sacala en build.nvidia.com y ponela en ${clavesEnv(d.env, plat)} como NVIDIA_API_KEY=…, o en el entorno)`;
  if (!existsSync(opencodeCorrer(d.env))) return `falta ${opencodeCorrer(d.env)}`;
  if (!opencodeBin(d.env, plat)) return "opencode no está instalado (npm i -g opencode-ai; después `opencode` → /connect → OpenCode Console para los gratis)";
  return "";
}

/** Los candados de un `…-cloud` de Ollama ("" = puede ir, o el modelo corre en la máquina). */
export function chequeoOllamaNube(modelo: string, d: DatosChequeo): ResultadoChequeo {
  return esOllamaNube(modelo) ? privacidadDe(d, "Ollama Cloud") : "";
}

/** dsh: privacidad (salvo un ollama que corra en la máquina), node, el runner, dsh, la key y (ollama) el servidor con el modelo. */
export async function chequearDsh(modelo: string, d: DatosChequeo & { locales?: Local[] | null }): Promise<string> {
  return textoDe(await chequeoDsh(modelo, d));
}
/** Lo mismo que `chequearDsh`, pero con la clase del motivo. */
export async function chequeoDsh(modelo: string, d: DatosChequeo & { locales?: Local[] | null }): Promise<ResultadoChequeo> {
  if (esOpencode(modelo)) return chequeoOpencode(modelo, d);
  const plat = d.plat ?? plataformaActual();
  const prov = dshProveedor(modelo);
  const mod = dshModeloDe(modelo);
  const m = prov === "ollama" ? chequeoOllamaNube(mod, d) : privacidadDe(d, prov);
  if (m) return m;
  if (!nodeDisponible(d.env, plat)) return "node no está en el PATH (dsh lo necesita)";
  if (!existsSync(dshCorrer(d.env))) return `falta ${dshCorrer(d.env)}`;
  if (!dshBin(d.env, plat))
    return plat === "win32" ? "dsh no está instalado (npm i -g @deepseek-ai/dsh)" : "dsh no está instalado (npm i -g --prefix ~/.local @deepseek-ai/dsh, o motor/scripts/instalar-producto.sh)";
  if (prov === "ollama") {
    const l = localDe(`ollama:${mod}`, d.locales ?? null, d.env);
    const e = await localEstado(l.url, mod, d.env);
    return e === "ok" ? "" : e;
  }
  if (prov === "opencode" && !dshGratis(modelo) && !dshClave("OPENCODE_API_KEY", d.env, plat))
    return `falta OPENCODE_API_KEY (en el entorno o en ${clavesEnv(d.env, plat)}) para '${mod}', que no es gratis`;
  if (prov === "deepseek" && !dshClave("DEEPSEEK_API_KEY", d.env, plat)) return `falta DEEPSEEK_API_KEY (en el entorno o en ${clavesEnv(d.env, plat)})`;
  return "";
}
