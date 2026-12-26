// ¿Con qué entra `codex`? Con la suscripción de ChatGPT o con una clave de API, que se cobra por uso: `reparto` sólo lo elige solo en el
// primer caso. El veredicto sale de `codex login status` (nunca de leer `auth.json`: de ése sólo se mira la fecha, para notar que cambió
// el login) y queda en `<PA_STATE>/codex-login.json`, que escriben Trama (cuentas.ts) y `reparto`.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { paraLanzar } from "../binario.ts";
import { estadoPa, plataformaActual, type Plataforma } from "../rutas.ts";

/** `desconocido`: no contestó, falló o dijo otra cosa. */
export type VeredictoCodex = "chatgpt" | "clave" | "sin-sesion" | "desconocido";

/** Cuánto vale un veredicto guardado; una duda se vuelve a preguntar antes. */
export const VIGENCIA_CODEX_MS = 10 * 60_000;
export const VIGENCIA_DUDA_MS = 60_000;
const TOPE_LOGIN_MS = 4000;

export function veredictoDeLogin(codigo: number | null, dicho: string): VeredictoCodex {
  if (/not logged in/i.test(dicho)) return "sin-sesion";
  if (codigo !== 0) return "desconocido";
  if (/logged in using chatgpt/i.test(dicho)) return "chatgpt";
  return /logged in using an? api key/i.test(dicho) ? "clave" : "desconocido";
}

type Donde = { env: NodeJS.ProcessEnv; home: string; plat?: Plataforma };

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

/** El veredicto guardado o, sin uno vigente, el de `codex login status` (`bin`: el que halló el resolvedor), que queda guardado. */
export function sesionCodex(bin: string, d: Donde): VeredictoCodex {
  const guardado = leerVeredicto(d);
  if (guardado) return guardado;
  const env = { ...d.env, CODEX_HOME: carpetaCodex(d) };
  const l = paraLanzar(bin, ["login", "status"], env, d.plat ?? plataformaActual());
  const r = spawnSync(l.file, l.args, { env, encoding: "utf8", timeout: TOPE_LOGIN_MS, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "pipe"], windowsHide: true, windowsVerbatimArguments: l.verbatim });
  const v = r.error ? "desconocido" : veredictoDeLogin(r.status, `${r.stdout ?? ""}\n${r.stderr ?? ""}`);
  anotarVeredicto(d, v);
  return v;
}
