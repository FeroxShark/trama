// Privado: qué modelo usa la bóveda. Sale de los locales que el usuario declaró (locales-config.ts) y lo carga con
// `asegurarLocal` (locales.ts). Sólo habla con el loopback, y antes de usarlo le pide a llama-server `/slots`: ese
// endpoint expone los prompts de todos los clientes, así que si contesta 200, Privado no lo usa. Va fuera de
// electron/privado/ porque lo importa la ventana y la frontera de esa carpeta no deja cargar locales.ts. Sin Electron.
import { asegurarLocal } from "./locales.ts";
import { localesDeclarados } from "./locales-config.ts";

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

/** Lo que Privado necesita de afuera: los locales declarados, cargar uno y sondear el servidor. Los tests lo cambian por dobles. */
export type DepsModelo = {
  declarados(): readonly { id: string }[];
  asegurar(id: string): Promise<{ url: string; ctx: number }>;
  /** GET al servidor: el código de estado, o `null` si no contesta. El cuerpo no se lee. */
  sondear(url: string): Promise<number | null>;
};

export function depsModeloDeVerdad(): DepsModelo {
  return {
    declarados: () => localesDeclarados(),
    asegurar: (id) => asegurarLocal(id),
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

/**
 * El modelo de la bóveda: `local` si está declarado; si es `null`, el primero declarado. Lo carga si hace falta y
 * rechaza con `modelo` si no hay ninguno, si la url no es loopback o si falla la carga, y con `slots` si el
 * servidor expone sus prompts.
 */
export async function modeloPrivado(local: string | null, d: DepsModelo = depsModeloDeVerdad()): Promise<ModeloPrivado> {
  const declarados = d.declarados();
  const id = local ?? declarados[0]?.id;
  if (!id || !declarados.some((l) => l.id === id)) throw new ErrorModelo("modelo");
  let servido: { url: string; ctx: number };
  try {
    servido = await d.asegurar(id);
  } catch {
    throw new ErrorModelo("modelo");
  }
  if (puertoLoopback(servido.url) === null) throw new ErrorModelo("modelo");
  const estado = await d.sondear(new URL("/slots", servido.url).href);
  if (estado === 200) throw new ErrorModelo("slots");
  return { url: servido.url, ctx: servido.ctx, modelo: id, effort: EFFORT };
}
