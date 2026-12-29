// Ajustes > Cuentas: ¿están conectados Claude Code y Gemini (agy)? Lo decide Trama mismo, preguntándole a cada CLI, y no
// un archivo: `trama-estado` miraba `~/.gemini/oauth_creds.json` (el login del gemini-cli viejo) y agy guarda su sesión en el
// llavero del sistema (su log dice "keyringAuth: loaded token"), así que quien iniciaba sesión en agy seguía "sin conectar".
// - Claude: `claude auth status` (JSON con `loggedIn` y el correo).
// - agy: `agy models`. Sin sesión no trae nada ("Auth mode is unspecified, skipping fetchAvailableModels"); con sesión,
//   un renglón por modelo. Es una consulta al servicio, no un turno: no gasta cupo. Sin red tampoco trae nada, y eso se dice
//   como error (no como "sin conectar") cuando el CLI sale con código ≠ 0 o no contesta a tiempo.
// La app guarda el último sondeo de agy. El binario se busca en el PATH, en `~/.local/bin` y donde lo dejan
// sus instaladores (`resolverAgy`; en Windows también `.cmd` de npm): bajo systemd el PATH viene pelado. Sin `electron`: lo prueba tests/cuentas.test.ts.
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { agyParsearModelos } from "./agy-modelos.ts";
import { sesionClaudeVencida } from "./credenciales-claude.ts";
import { envSinNavegador, hallarGrok, paraLanzar, pathConLocal, resolverAgy, resolverCodex } from "./binario.ts";
import { anotarVeredicto, veredictoDeLogin, type VeredictoCodex } from "./cli/codex-sesion.ts";
import { entornoConsultaGrok, grokListo, parsearModelosGrok, sinSesionGrok, tieneArchivoSesionGrok, veredictoGrok } from "./cli/grok-modelos.ts";
import { textoT } from "./errores.ts";
import { resolverClaude } from "./plugins-claude.ts";
import { caminoDe, type Plataforma } from "./rutas.ts";

export type Cuenta = {
  instalado: boolean;
  logueado: boolean;
  /** La sesión está pero venció (sólo Claude). */
  vencida?: true;
  /** Con quién está conectada (el correo), si el CLI lo dice. */
  cuenta: string | null;
  /** Por qué no se pudo saber: lo propio va como clave de i18n (`textoT`, la ventana la pasa por `textoMain`); lo que dijo el CLI, tal cual. */
  error: string | null;
};
/** `codex` es de la tarjeta ChatGPT de Plan y cupos (sólo se mira si está conectado: no se usa para correr nada); puede faltar de un motor viejo. `grok`: ídem. */
export type EstadoCuentas = { version: 1; claude: Cuenta; agy: Cuenta; codex?: Cuenta; grok?: Cuenta };

export type Salida = { code: number | null; stdout: string; stderr: string; tiempo: boolean; noExiste: boolean };
export type Deps = {
  env: Record<string, string | undefined>;
  home: string;
  esEjecutable?: (f: string) => boolean;
  /** La plataforma (para probar Windows desde Linux); por defecto la real. */
  plat?: Plataforma;
  /** Deja anotado para `reparto` con qué entra codex (cli/codex-sesion.ts). */
  anotarCodex?: (v: VeredictoCodex) => void;
  correr: (bin: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number, cwd?: string) => Promise<Salida>;
};

const TOPE_CLAUDE = 10_000;
const TOPE_AGY = 25_000;
const TOPE_GROK = 12_000;

const sin = (instalado: boolean, error: string | null = null): Cuenta => ({ instalado, logueado: false, cuenta: null, error });
const ultimaLinea = (t: string) => t.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0]?.slice(0, 200) ?? "";

export async function sondearAgy(d: Deps): Promise<Cuenta> {
  const bin = resolverAgy(d.env, d.home, d.esEjecutable, d.plat);
  const env = envSinNavegador({ ...d.env, PATH: pathConLocal(d.env, d.home, d.plat) }, d.plat);
  const cwd = await mkdtemp(path.join(os.tmpdir(), "trama-agy-"));
  const r = await d.correr(bin, ["models"], env, TOPE_AGY, cwd)
    .finally(() => rm(cwd, { recursive: true, force: true }).catch(() => {}));
  if (r.noExiste) return sin(false);
  if (r.tiempo) return sin(true, textoT("main.agyTiempo"));
  // El mismo parser que usa el reparto: id solo, id con tabulación o nombre legible.
  const modelos = agyParsearModelos(r.stdout);
  if (modelos.length > 0) return { instalado: true, logueado: true, cuenta: null, error: null };
  if (r.code !== 0 && r.code !== null) return sin(true, ultimaLinea(r.stderr) || ultimaLinea(r.stdout) || textoT("main.agySalio", { rc: r.code }));
  return sin(true);
}

export async function sondearClaude(d: Deps): Promise<Cuenta> {
  const bin = resolverClaude(d.env, d.home, d.esEjecutable, d.plat);
  const r = await d.correr(bin, ["auth", "status"], { ...d.env, PATH: pathConLocal(d.env, d.home, d.plat) }, TOPE_CLAUDE);
  if (r.noExiste) return sin(false);
  if (r.tiempo) return sin(true, textoT("main.claudeTiempo"));
  // `claude auth status` sale con 1 y dice el JSON igual cuando no hay sesión.
  try {
    const j = JSON.parse(r.stdout) as { loggedIn?: unknown; email?: unknown };
    if (j.loggedIn === true) {
      const vencida = sesionClaudeVencida(d.env.CLAUDE_CONFIG_DIR || caminoDe(d.plat).join(d.home, ".claude"), d.env);
      return { instalado: true, logueado: true, cuenta: typeof j.email === "string" && j.email ? j.email : null, error: null, ...(vencida ? { vencida: true as const } : {}) };
    }
    if (j.loggedIn === false) return sin(true);
  } catch {
    /* un claude viejo sin `auth status` o con otra salida: abajo */
  }
  return sin(true, ultimaLinea(r.stderr) || ultimaLinea(r.stdout) || textoT("main.claudeSinDato"));
}

/**
 * Codex (ChatGPT): `codex login status` dice «Logged in using ChatGPT» (o «…an API key») y sale con 0; sin sesión sale con 1 y dice
 * «Not logged in». Puede no estar instalado (`noExiste`): es lo normal en una máquina que no lo usa, no un error. Sólo cuenta como
 * conectado con la suscripción: con clave de API (se cobra por uso) lo dice como error. Lo que dio queda anotado para `reparto`.
 */
export async function sondearCodex(d: Deps): Promise<Cuenta> {
  const bin = resolverCodex(d.env, d.home, d.esEjecutable, d.plat);
  const r = await d.correr(bin, ["login", "status"], { ...d.env, PATH: pathConLocal(d.env, d.home, d.plat) }, TOPE_CLAUDE);
  if (r.noExiste) return sin(false);
  if (r.tiempo) return sin(true, textoT("main.codexTiempo"));
  const dicho = `${r.stdout}\n${r.stderr}`;
  const v = veredictoDeLogin(r.code, dicho);
  if (v !== "desconocido") d.anotarCodex?.(v);
  if (v === "chatgpt") return { instalado: true, logueado: true, cuenta: null, error: null };
  if (v === "clave") return sin(true, textoT("main.codexClaveApi"));
  if (v === "sin-sesion") return sin(true);
  return sin(true, ultimaLinea(r.stderr) || ultimaLinea(r.stdout) || textoT("main.codexSinDato"));
}

/**
 * Grok: `grok models` dice los modelos con sesión y «You are not authenticated.» sin ella. Con sesión vale lo que contestó hace poco (el mismo
 * veredicto que usa `reparto`, que se cae si la sesión cambia). Un programa que no arranca o no contesta va como error, no como «sin conectar».
 */
export async function sondearGrok(d: Deps): Promise<Cuenta> {
  const bin = hallarGrok(d.env, d.home, d.esEjecutable, d.plat);
  if (!bin) return sin(false);
  const base = { env: d.env, home: d.home, plat: d.plat };
  // Sin archivo de sesión no hay nada que preguntar: no se lanza el programa.
  if (!tieneArchivoSesionGrok(d.env, d.home, d.plat)) return sin(true);
  const sabido = veredictoGrok(base);
  if (sabido?.vigente && sabido.claro && sabido.listo) return { instalado: true, logueado: true, cuenta: null, error: null };
  const r = await d.correr(bin, ["models", "--no-auto-update"], { ...entornoConsultaGrok(d.env), PATH: pathConLocal(d.env, d.home, d.plat) }, TOPE_GROK);
  if (r.noExiste) return sin(false);
  if (r.tiempo) return sin(true, textoT("main.grokTiempo"));
  const dicho = `${r.stdout}\n${r.stderr}`;
  if (sinSesionGrok(dicho)) return sin(true);
  if (r.code !== 0 || !parsearModelosGrok(dicho).modelos.length) return sin(true, ultimaLinea(r.stderr) || ultimaLinea(r.stdout) || textoT("main.grokRoto"));
  // Queda anotado (la sesión y los modelos): `reparto` no lo vuelve a preguntar.
  await grokListo({ ...base, buscar: () => bin, forzar: true, correrModelos: async () => ({ codigo: 0, salida: dicho }) });
  return { instalado: true, logueado: true, cuenta: null, error: null };
}

/** Cuánto se espera a Grok después de que contestaron los demás. */
export const GRACIA_GROK_MS = 300;

/** Un solo sondeo a la vez: si uno tarda, la consulta siguiente espera ése y no lanza otro programa. */
export function deAUno<T>(f: () => Promise<T>): () => Promise<T> {
  let enCurso: Promise<T> | null = null;
  return () => (enCurso ??= f().finally(() => (enCurso = null)));
}

export async function estadoCuentas(d: Deps, leerAgy = () => sondearAgy(d), leerGrok = () => sondearGrok(d)): Promise<EstadoCuentas> {
  const deGrok = leerGrok().catch(() => sin(true, textoT("main.grokRoto")));
  const [claude, agy, codex] = await Promise.all([sondearClaude(d), leerAgy(), sondearCodex(d)]);
  // Un `grok` lento o colgado no demora a los otros: sale lo último que se supo, o «no contestó», y la próxima consulta trae lo que haya dicho.
  const mientras = () => (veredictoGrok({ env: d.env, home: d.home, plat: d.plat })?.listo ? { ...sin(true), logueado: true } : sin(true, textoT("main.grokTiempo")));
  let reloj: NodeJS.Timeout | undefined;
  const grok = await Promise.race([deGrok, new Promise<Cuenta>((ok) => (reloj = setTimeout(() => ok(mientras()), GRACIA_GROK_MS)))]);
  clearTimeout(reloj);
  return { version: 1, claude, agy, codex, grok };
}

export const correrReal: Deps["correr"] = (bin, args, env, timeout, cwd) =>
  new Promise((ok) => {
    // Windows: un `.cmd` de npm (agy, claude) no se lanza directo; `paraLanzar` lo pasa por cmd.exe. En Linux no cambia nada.
    const l = paraLanzar(bin, args, env);
    const hijo = execFile(l.file, l.args, { env, timeout, cwd, maxBuffer: 1 << 20, windowsHide: true, windowsVerbatimArguments: l.verbatim }, (e, stdout, stderr) => {
      const err = e as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null;
      ok({
        code: err ? (typeof err.code === "number" ? err.code : null) : 0,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? ""),
        tiempo: !!err?.killed,
        noExiste: err?.code === "ENOENT",
      });
    });
    hijo.stdin?.end();
  });

/** Lo mínimo entre dos sondeos de agy pedidos a mano (sin sesión). */
const ENTRE_SONDEOS_AGY = 10_000;

/**
 * El último sondeo de agy, con uno solo a la vez. Con sesión se renueva sólo cada 30 minutos (preguntarle a agy es caro y puede abrir cosas);
 * sin sesión o con error se vuelve a mirar al pedirlo, para que quien recién inició sesión se vea conectado al volver a la ventana.
 */
export function crearSondeoAgy(sondear: () => Promise<Cuenta>, ahora: () => number = Date.now) {
  let ultima: Promise<Cuenta> | undefined;
  let dio: Cuenta | undefined;
  let cuando = 0;
  let enCurso = false;
  const refrescar = () => {
    if (enCurso) return ultima!;
    enCurso = true;
    return (ultima = sondear()
      .catch(() => sin(true, textoT("main.agyNoConsultado")))
      .then((c) => {
        [dio, cuando, enCurso] = [c, ahora(), false];
        return c;
      }));
  };
  return {
    leer: () => (!ultima || (!enCurso && !dio?.logueado && ahora() - cuando >= ENTRE_SONDEOS_AGY) ? refrescar() : ultima),
    programar() {
      void (ultima ?? refrescar());
      const timer = setInterval(refrescar, 30 * 60_000).unref();
      return () => clearInterval(timer);
    },
  };
}

const depsReales = (): Deps => {
  const env = process.env;
  const home = os.homedir();
  return { env, home, correr: correrReal, anotarCodex: (v) => anotarVeredicto({ env, home }, v) };
};
const sondeoAgy = crearSondeoAgy(() => sondearAgy(depsReales()));
export const programarSondeoAgy = sondeoAgy.programar;
const sondeoGrok = deAUno(() => sondearGrok(depsReales()));
export const cuentasDeEstaMaquina = () => estadoCuentas(depsReales(), sondeoAgy.leer, sondeoGrok);

/** Lo que llega del main, validado en el renderer o en la carcasa: sólo estas formas. */
export const cuentaValida = (x: unknown): Cuenta => {
  const o = (x ?? {}) as Partial<Cuenta>;
  return {
    instalado: o.instalado === true,
    logueado: o.logueado === true,
    cuenta: typeof o.cuenta === "string" && o.cuenta ? o.cuenta : null,
    error: typeof o.error === "string" && o.error ? o.error : null,
  };
};
