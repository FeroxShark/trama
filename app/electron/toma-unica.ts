// Una marca exclusiva en disco: de todas las Trama que comparten esa carpeta de estado (la que se cierra y la que abre en una actualización, dos
// ventanas con motor propio), una sola se lleva cada cosa. La usa el «Volvió el cupo» de un chat (nucleo.ts). Lo prueba tests/toma-unica.test.ts.
import { closeSync, mkdirSync, openSync, readdirSync, rmSync, statSync } from "node:fs";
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
