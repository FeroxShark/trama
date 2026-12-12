// Privado: qué modelo usa la bóveda. Sale de locales.json, de modelos.json o de la unit de Qwen 4.
// Sólo habla con el loopback, y antes de usar el modelo le pide a llama-server `/slots`: ese
// endpoint expone los prompts de todos los clientes, así que si contesta 200, Privado no lo usa. Va fuera de
// electron/privado/ porque lo importa la ventana y la frontera de esa carpeta no deja cargar locales.ts. Sin Electron.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { localesDe, levantarQwen4, UNIT_QWEN4 } from "./cli/pa/otros-motores.ts";
import { Modelos } from "./cli/pa/modelos.ts";
import { esQwen4Local, QWEN4_LOCAL } from "./cli/reparto.ts";
import { asegurarLocal } from "./locales.ts";
import { localesDeclarados, type LocalDef } from "./locales-config.ts";
import { plataformaActual } from "./rutas.ts";

export type ModeloPrivado = { url: string; ctx: number; modelo: string; effort: string };

/** El error que llega a la página: sólo un código, nunca el texto, la URL ni el error crudo. */
export class ErrorModelo extends Error {
  readonly codigo: "modelo" | "slots";

  constructor(codigo: "modelo" | "slots") {
    super(codigo);
    this.name = "ErrorModelo";
    this.codigo = codigo;
  }
}

type LocalDeclarado = Pick<LocalDef, "id" | "nombre" | "url" | "archivos">;
type Qwen4 = { url: string; modelo: string };

/** La declaración válida tiene prioridad. En Linux también alcanza con tener instalada la unit. */
export function qwen4Disponible({ declarado, hayUnit, urlEntorno, plat }: {
  declarado: Qwen4 | null;
  hayUnit: boolean;
  urlEntorno?: string;
  plat: NodeJS.Platform;
}): Qwen4 | null {
  if (declarado) return declarado;
  if (plat !== "linux" || !hayUnit) return null;
  const url = urlEntorno && puertoLoopback(urlEntorno) !== null ? urlEntorno : "http://127.0.0.1:8080";
  return { url, modelo: "qwen4" };
}

function hayUnitQwen4(env: NodeJS.ProcessEnv, home: string): boolean {
  const carpetas = [
    join(env.XDG_CONFIG_HOME || join(home, ".config"), "systemd", "user"),
    join(home, ".local", "share", "systemd", "user"),
    "/etc/systemd/user",
    "/usr/lib/systemd/user",
  ];
  return carpetas.some((carpeta) => existsSync(join(carpeta, UNIT_QWEN4)));
}

export type DepsSeleccion = {
  declarados(): readonly LocalDeclarado[];
  existe(rutaRelativaAlHome: string): boolean;
  qwen4(): Qwen4 | null;
};

/** Los archivos, la carga y las consultas al servidor se reemplazan por dobles en los tests. */
export type DepsModelo = DepsSeleccion & {
  asegurar(id: string): Promise<{ url: string; ctx: number }>;
  levantarQwen4(local: Qwen4): Promise<void>;
  /** GET al servidor: el código de estado, o `null` si no contesta. El cuerpo no se lee. */
  sondear(url: string): Promise<number | null>;
  leerCtx(url: string): Promise<number | null>;
};

export function depsModeloDeVerdad(env = process.env, home = homedir()): DepsModelo {
  const plat = plataformaActual();
  return {
    declarados: () => localesDeclarados(env, home),
    existe: (ruta) => existsSync(join(home, ruta)),
    qwen4: () => {
      const declarado = localesDe(new Modelos(env, { out: () => {}, err: () => {} }, home, plat))
        ?.find((l) => esQwen4Local(l) && puertoLoopback(l.url) !== null) ?? null;
      return qwen4Disponible({
        declarado,
        hayUnit: !declarado && process.platform === "linux" && hayUnitQwen4(env, home),
        urlEntorno: env.HILOS_LLAMA_URL,
        plat: process.platform,
      });
    },
    asegurar: (id) => asegurarLocal(id),
    levantarQwen4: async (local) => {
      if (await levantarQwen4({ env, home, plat }, local)) throw new ErrorModelo("modelo");
    },
    sondear: async (url) => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
        // Sólo el código de estado: el cuerpo se descarta sin leerlo.
        await res.body?.cancel().catch(() => {});
        return res.status;
      } catch {
        return null;
      }
    },
    leerCtx: async (url) => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(2000), redirect: "error" });
        if (!res.ok) {
          await res.body?.cancel().catch(() => {});
          return null;
        }
        const props = await res.json() as { default_generation_settings?: { n_ctx?: unknown } } | null;
        const ctx = props?.default_generation_settings?.n_ctx;
        return typeof ctx === "number" && Number.isSafeInteger(ctx) && ctx > 0 ? ctx : null;
      } catch {
        return null;
      }
    },
  };
}

/** El esfuerzo que usa un líder sin esfuerzo elegido (nucleo.ts: `seleccion?.effort || "medium"`). */
const EFFORT = "medium";

/** El puerto de `http://127.0.0.1:<puerto>` o `http://localhost:<puerto>` (sin ruta, usuario ni consulta); `null` si es otra cosa. */
export function puertoLoopback(url: string): number | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const loopback = u.hostname === "127.0.0.1" || u.hostname === "localhost";
  const limpia = !u.username && !u.password && !u.search && !u.hash && u.pathname === "/";
  if (u.protocol !== "http:" || !loopback || !limpia || !/^\d{1,5}$/.test(u.port)) return null;
  const puerto = Number(u.port);
  return puerto >= 1 && puerto <= 65535 ? puerto : null;
}

/** La misma elección para el chat y para el puerto del relevo de la bóveda. */
export function elegirModeloPrivado(id: string | null, d: DepsSeleccion) {
  const declarados = d.declarados();
  const llama = id === null
    ? declarados.find((l) => l.archivos.every((ruta) => d.existe(ruta)))
    : declarados.find((l) => l.id === id);
  if (llama) return { tipo: "llama" as const, local: llama };
  if (id !== null && id !== QWEN4_LOCAL) return null;
  const qwen4 = d.qwen4();
  return qwen4 ? { tipo: "qwen4" as const, local: qwen4 } : null;
}

/** La vista recibe sólo los ids y nombres de los modelos que puede elegir. */
export function opcionesModeloPrivado(d: DepsSeleccion): { id: string; nombre: string }[] {
  const opciones = d.declarados().map(({ id, nombre }) => ({ id, nombre }));
  if (d.qwen4()) opciones.push({ id: QWEN4_LOCAL, nombre: "Qwen 4" });
  return opciones;
}

export async function modeloPrivado(local: string | null, d: DepsModelo = depsModeloDeVerdad()): Promise<ModeloPrivado> {
  let resultado: ModeloPrivado;
  let estado: number | null;
  try {
    const elegido = elegirModeloPrivado(local, d);
    if (!elegido) throw new ErrorModelo("modelo");
    if (elegido.tipo === "qwen4") {
      const { url, modelo } = elegido.local;
      if (puertoLoopback(url) === null) throw new ErrorModelo("modelo");
      await d.levantarQwen4(elegido.local);
      estado = await d.sondear(new URL("/slots", url).href);
      const ctx = estado === 200 ? null : await d.leerCtx(new URL("/props", url).href);
      resultado = { url, ctx: ctx ?? 32768, modelo, effort: EFFORT };
    } else {
      const { id } = elegido.local;
      const { url, ctx } = await d.asegurar(id);
      if (puertoLoopback(url) === null) throw new ErrorModelo("modelo");
      estado = await d.sondear(new URL("/slots", url).href);
      resultado = { url, ctx, modelo: id, effort: EFFORT };
    }
  } catch {
    throw new ErrorModelo("modelo");
  }
  if (estado === 200) throw new ErrorModelo("slots");
  return resultado;
}
