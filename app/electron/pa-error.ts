// Qué contar de un `pa` o un `tablero` que terminó mal: lo que dijo por stderr, sin el ruido de Node. Una sola función para pa.ts,
// paneles.ts y tablero.ts. Lo prueba tests/pa-error.test.ts.
import path from "node:path";
import { textoT } from "./errores.ts";

/** Lo último que imprime Node cuando se cae: no dice nada de qué pasó. */
const VERSION_NODE = /^Node\.js v\d/;
const RENGLON_ERROR = /^(?:Uncaught )?[A-Za-z]*Error(?: \[[A-Z0-9_]+\])?(?::|$)/;
/** El módulo que Node no encontró. La comilla de cierre va antes de « imported from» o al final: una carpeta puede tener apóstrofo. */
const NO_ESTA = /Cannot find module '(.+?)'(?= imported from |\s*$)/m;

const barras = (p: string) => p.replace(/\\/g, "/");

/** La carpeta de Trama donde vive `programa`: su `dist-electron` entero (de ahí importa `cli/`), o la carpeta que lo tiene. */
export function raizPropia(programa: string): string {
  const p = barras(programa);
  return /^(.*\/dist-electron)\//.exec(p)?.[1] ?? path.posix.dirname(p);
}

function dentro(archivo: string, raiz: string): boolean {
  // Windows no distingue mayúsculas, y una ruta suya se reconoce por la letra de disco.
  const igualar = (p: string) => (/^[A-Za-z]:\//.test(p) ? p.toLowerCase() : p);
  return igualar(barras(archivo)).startsWith(`${igualar(barras(raiz))}/`);
}

/**
 * Lo que dijo `programa` por stderr, para mostrar. Si le falta un archivo de Trama, la clave que lo explica en palabras simples; si Node se
 * cayó, el renglón del error; si no, los dos últimos renglones. `""`: no dijo nada.
 */
export function dichoPorStderr(stderr: string, programa: string): string {
  const texto = String(stderr);
  const falta = /MODULE_NOT_FOUND/.test(texto) ? NO_ESTA.exec(texto)?.[1] : undefined;
  if (falta && [raizPropia(programa), import.meta.dirname].some((raiz) => dentro(falta, raiz))) {
    return textoT("main.faltaArchivo", { archivo: path.posix.basename(barras(falta)) });
  }
  const renglones = texto.split("\n").map((r) => r.trimEnd()).filter(Boolean);
  const utiles = renglones.filter((r) => !VERSION_NODE.test(r));
  const error = utiles.length < renglones.length ? utiles.find((r) => RENGLON_ERROR.test(r)) : undefined;
  return error ?? utiles.slice(-2).join(" · ").trim();
}
