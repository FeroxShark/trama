// Una marca exclusiva en disco: de todas las Trama que comparten esa carpeta de estado (la que se cierra y la que abre en una actualización, dos
// ventanas con motor propio), una sola se lleva cada cosa. La usa el «Volvió el cupo» de un chat (nucleo.ts). Lo prueba tests/toma-unica.test.ts.
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const archivo = (dir: string, clave: string) => path.join(dir, clave.replace(/[^A-Za-z0-9._-]/g, "_"));

/** true a uno solo por clave. Si la marca no se puede escribir (disco lleno, permisos), también true: mejor dos veces que ninguna. */
export function tomarUnaVez(dir: string, clave: string): boolean {
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    return true;
  }
  try {
    closeSync(openSync(archivo(dir, clave), "wx"));
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "EEXIST";
  }
}

/** `mia`: te la llevaste recién; `hecha`: el que se la llevó terminó; `espera`: se la llevó otro y todavía no dijo que terminó. */
export type Toma = "mia" | "hecha" | "espera";
/** Cuánto se le da al que tomó algo para confirmarlo: pasado eso, se cerró en el medio y lo puede tomar otro. */
export const PLAZO_TOMA_MS = 60_000;
const CONFIRMADA = "hecha";
const MAX_TOMAS = 20;
/** La marca de cada intento: la primera, y una más por cada vez que hubo que volver a tomarla. */
const intento = (clave: string, n: number) => (n ? `${clave}.${n}` : clave);

function mirar(dir: string, clave: string): { n: number; hecha: boolean; ms: number } | null {
  let ultima: { n: number; hecha: boolean; ms: number } | null = null;
  for (let n = 0; n < MAX_TOMAS && !ultima?.hecha; n++) {
    try {
      const f = archivo(dir, intento(clave, n));
      ultima = { n, hecha: readFileSync(f, "utf8") === CONFIRMADA, ms: statSync(f).mtimeMs };
    } catch {
      break;
    }
  }
  return ultima;
}

/** Cómo está esa marca, sin tocarla; null si nadie la tomó. */
export function estadoToma(dir: string, clave: string): Toma | null {
  const m = mirar(dir, clave);
  return m && (m.hecha ? "hecha" : "espera");
}

/**
 * Como `tomarUnaVez`, para algo que se puede cortar a la mitad: el que se la lleva confirma al terminar (`confirmarToma`), y si no lo hizo en
 * `PLAZO_TOMA_MS` se la lleva el próximo. Cada intento es un archivo nuevo (`wx`): dos que la reclaman a la vez no se la llevan los dos.
 */
export function tomarConPlazo(dir: string, clave: string, ahora = Date.now()): Toma {
  const m = mirar(dir, clave);
  if (m?.hecha) return "hecha";
  if (m && ahora - m.ms < PLAZO_TOMA_MS) return "espera";
  return tomarUnaVez(dir, intento(clave, m ? m.n + 1 : 0)) ? "mia" : "espera";
}

/** El que se la llevó terminó: ya no la toma nadie más. */
export function confirmarToma(dir: string, clave: string): void {
  try {
    writeFileSync(archivo(dir, intento(clave, mirar(dir, clave)?.n ?? 0)), CONFIRMADA);
  } catch {
    /* disco lleno o sin permisos: a lo sumo sale dos veces */
  }
}

/** Borra las marcas de hace más de `ms`. */
export function limpiarTomas(dir: string, ms: number, ahora = Date.now()): void {
  try {
    for (const n of readdirSync(dir)) {
      const f = path.join(dir, n);
      if (ahora - statSync(f).mtimeMs > ms) rmSync(f, { force: true });
    }
  } catch {
    /* sin carpeta no hay ninguna; otra Trama pudo borrarla recién */
  }
}
