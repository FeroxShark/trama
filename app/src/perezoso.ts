// Las partes de la interfaz que se bajan al abrirse (`lazy(() => traer("Nombre", () => import(...)))`). En el celular,
// un corte de red o una actualización no pueden terminar en el cartel de error: se reintenta sola (Chrome no recuerda
// un `import()` que no bajó), después recarga la página UNA vez y, si tampoco, tira `SinConexion` (ErrorBoundary.ts).
// Lo escrito sin mandar vuelve después de la recarga (volver.ts). En la ventana de la PC no hace nada: sale de disco.
// Sin imports: lo prueba tests/perezoso.test.ts.

/** No bajó ni reintentando ni recargando. */
export class SinConexion extends Error {}

export const ESPERAS_MS = [400, 1500, 3000];
const MARCA = "trama:recargada:";

export type Entorno = {
  ventana: boolean;
  dormir(ms: number): Promise<unknown>;
  /** Donde queda anotada la recarga (`sessionStorage`); sin eso no se recarga, para no hacerlo en bucle. */
  almacen: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  recargar(): void;
  /** ¿La PC contesta? Recargar sin ella dejaría la página de error del navegador. */
  contesta(): Promise<boolean>;
};

function entorno(): Entorno {
  let almacen: Storage | null = null;
  try {
    almacen = sessionStorage;
  } catch {}
  return {
    ventana: typeof navigator !== "undefined" && /\bElectron\//.test(navigator.userAgent),
    dormir: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    almacen,
    recargar: () => location.reload(),
    contesta: () => fetch("index.html", { cache: "no-store", signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false),
  };
}

/** No bajó (red, o un archivo que ya no está). Un error del código de la parte no es esto. */
const noBajo = (m: string) => /dynamically imported module|module script failed|unable to preload/i.test(m);

/** `parte`: un nombre fijo (los de los archivos cambian con cada versión): la recarga es una por parte hasta que baje. */
export async function traer<T>(parte: string, cargar: () => Promise<T>, e: Entorno = entorno()): Promise<T> {
  if (e.ventana) return cargar();
  const clave = MARCA + parte;
  for (let i = 0; ; i++) {
    try {
      const m = await cargar();
      try {
        e.almacen?.removeItem(clave);
      } catch {}
      return m;
    } catch (error) {
      const dice = error instanceof Error ? error.message : String(error);
      if (!noBajo(dice)) throw error;
      // Un CSS que falló: Vite ya lo da por puesto y el segundo intento «andaría» sin estilos. Sólo sirve recargar.
      if (i < ESPERAS_MS.length && !/unable to preload/i.test(dice)) {
        await e.dormir(ESPERAS_MS[i]);
        continue;
      }
      if (await puedeRecargar(clave, e)) {
        e.recargar();
        // La página se va: que quede el hueco, sin cartel en el medio.
        return new Promise<T>(() => {});
      }
      throw new SinConexion(dice);
    }
  }
}

async function puedeRecargar(clave: string, e: Entorno): Promise<boolean> {
  try {
    if (!e.almacen || e.almacen.getItem(clave) !== null || !(await e.contesta())) return false;
    e.almacen.setItem(clave, "1");
    return true;
  } catch {
    return false;
  }
}
