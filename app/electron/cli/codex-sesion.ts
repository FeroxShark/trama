// ¿Con qué entra `codex`? Con la suscripción de ChatGPT o con una clave de API, que se cobra por uso: `reparto` sólo lo elige solo en el
// primer caso. El veredicto sale de `codex login status` (nunca de leer `auth.json`: de ése sólo se mira la fecha, para notar que cambió
// el login) y queda en `<PA_STATE>/codex-login.json`, que escriben Trama (cuentas.ts) y `reparto`.
import { execFile, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { paraLanzar } from "../binario.ts";
import { estadoPa, plataformaActual, type Plataforma } from "../rutas.ts";

/** `desconocido`: no contestó, falló o dijo otra cosa. */
export type VeredictoCodex = "chatgpt" | "clave" | "sin-sesion" | "desconocido";

/** Cuánto vale un veredicto guardado; una duda se vuelve a preguntar antes. */
export const VIGENCIA_CODEX_MS = 10 * 60_000;
export const VIGENCIA_DUDA_MS = 60_000;
/** Como el resto de Trama (cuentas.ts): con menos, una máquina cargada dejaba afuera a la suscripción. */
const TOPE_LOGIN_MS = 10_000;

export function veredictoDeLogin(codigo: number | null, dicho: string): VeredictoCodex {
  if (/not logged in/i.test(dicho)) return "sin-sesion";
  if (codigo !== 0) return "desconocido";
  if (/logged in using chatgpt/i.test(dicho)) return "chatgpt";
  return /logged in using an? api key/i.test(dicho) ? "clave" : "desconocido";
}

type Donde = { env: NodeJS.ProcessEnv; home: string; plat?: Plataforma; spawn?: typeof spawnSync };

const carpetaCodex = ({ env, home }: Donde) => path.resolve(env.CODEX_HOME || path.join(home, ".codex"));
const archivo = ({ env, home, plat }: Donde) => path.join(estadoPa(env, home, plat ?? plataformaActual()), "codex-login.json");
const fechaLogin = (d: Donde) => {
  try {
    return statSync(path.join(carpetaCodex(d), "auth.json")).mtimeMs;
  } catch {
    return 0;
  }
};

/** El veredicto guardado, si es de esta carpeta de codex, está vigente y el login no cambió desde entonces. */
export function leerVeredicto(d: Donde, ahora = Date.now()): VeredictoCodex | null {
  try {
    const j = JSON.parse(readFileSync(archivo(d), "utf8")) as { carpeta?: unknown; veredicto?: unknown; ts?: unknown; auth?: unknown };
    const v = j.veredicto as VeredictoCodex;
    if (j.carpeta !== carpetaCodex(d) || !["chatgpt", "clave", "sin-sesion", "desconocido"].includes(v)) return null;
    const vale = v === "desconocido" ? VIGENCIA_DUDA_MS : VIGENCIA_CODEX_MS;
    return typeof j.ts === "number" && Math.abs(ahora - j.ts) < vale && j.auth === fechaLogin(d) ? v : null;
  } catch {
    return null;
  }
}

export function anotarVeredicto(d: Donde, veredicto: VeredictoCodex, ahora = Date.now()): void {
  const f = archivo(d);
  try {
    mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, carpeta: carpetaCodex(d), veredicto, ts: ahora, auth: fechaLogin(d) }), { mode: 0o600 });
    renameSync(tmp, f);
  } catch {
    // Sin disco se vuelve a preguntar la próxima.
  }
}

/** `codex login status` listo para lanzar. */
function preguntaLogin(bin: string, d: Donde) {
  const env = { ...d.env, CODEX_HOME: carpetaCodex(d) };
  const l = paraLanzar(bin, ["login", "status"], env, d.plat ?? plataformaActual());
  return { l, opciones: { env, encoding: "utf8" as const, timeout: TOPE_LOGIN_MS, killSignal: "SIGKILL" as const, windowsHide: true, windowsVerbatimArguments: l.verbatim } };
}

/** El veredicto guardado o, sin uno vigente, el de `codex login status` (`bin`: el que halló el resolvedor), que queda guardado. */
export function sesionCodex(bin: string, d: Donde): VeredictoCodex {
  const guardado = leerVeredicto(d);
  if (guardado) return guardado;
  const { l, opciones } = preguntaLogin(bin, d);
  const r = (d.spawn ?? spawnSync)(l.file, l.args, { ...opciones, stdio: ["ignore", "pipe", "pipe"] });
  const v = r.error ? "desconocido" : veredictoDeLogin(r.status, `${r.stdout ?? ""}\n${r.stderr ?? ""}`);
  anotarVeredicto(d, v);
  return v;
}

/** Lo mismo sin frenar al que llama: para preguntarlo a la vez que otras lecturas. Deja el veredicto guardado. */
export function preguntarCodex(bin: string, d: Donde): Promise<void> {
  if (leerVeredicto(d)) return Promise.resolve();
  const { l, opciones } = preguntaLogin(bin, d);
  return new Promise((listo) => {
    const hijo = execFile(l.file, l.args, { ...opciones, windowsHide: true }, (e, stdout, stderr) => {
      const codigo = e ? (typeof e.code === "number" ? e.code : null) : 0;
      anotarVeredicto(d, e?.killed ? "desconocido" : veredictoDeLogin(codigo, `${stdout}\n${stderr}`));
      listo();
    });
    hijo.stdin?.end();
  });
}

/** Por qué no se usa codex sin que lo pidan (una línea); "" con la suscripción. */
export function motivoCodex(v: VeredictoCodex): string {
  if (v === "chatgpt") return "";
  if (v === "clave") return "codex está conectado con clave de API (se cobra por uso)";
  if (v === "sin-sesion") return "codex no tiene sesión iniciada (codex login)";
  return "no pude saber si codex entra con la suscripción de ChatGPT (`codex login status`)";
}
