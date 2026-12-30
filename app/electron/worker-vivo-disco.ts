// Lo que el registro de Antigravity no trae: de un archivo leído sólo dice «90 lines, 5323 bytes» y de uno escrito, sólo la ruta. Para la
// escena en vivo se completa con el archivo del disco, que está en la misma máquina: lo leído, su tramo; lo escrito, comparado con una foto
// de cuando empezó el paso. Un archivo de claves no se abre (ni por un enlace) ni una ruta de red. El resto se tapa entero, con
// el mismo estado que lo que escribe el líder (`Cola`), antes de elegir qué renglones se ven o de compararlos.
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { abrirReal, rutaMostrable } from "./archivos-secretos.ts";
import { escritaDeRed, herramientaDeClaves, seguirSinRed, type Disco } from "./claves-herramienta.ts";
import { renglonesTapados } from "./trabajo-stream.ts";
import { TOPE_RENGLONES } from "./trabajo-tipos.ts";

/** Uno más pesado no se abre: es para ver unos renglones. */
export const MAXIMO_DISCO = 512 * 1024;
/** Hasta cuántos renglones se busca dónde empieza el último cambio, cuántos iguales lo separan del anterior y cuántos se dejan alrededor. */
const TRAMO_MAX = 200;
const SEPARAN = 3;
const ALREDEDOR = 2;

/** Lo que contesta Antigravity al leer un archivo, en vez del texto. */
export const esResumenDeLectura = (s: string): boolean => /^\d+ lines?, \d+ bytes$/.test(s.trim());

/** Lo leído de un archivo: sus renglones ya tapados, cada uno en su lugar, y su ruta real (para saber si se ve desde lejos). */
export type DelDisco = { renglones: string[]; real: string };

/** Sin esperar: abrir un FIFO sin nadie del otro lado se quedaría colgado. En Windows no existe. */
const abrirSinEsperar = (r: string) => open(r, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));

/** Lo que hay en `ruta`, ya tapado; sin renglones si todavía no existe y `null` si no se muestra (de red, claves, binario, pesado o no es un archivo). */
export async function textoDelDisco(ruta: string, cwd: string, donde: { plat?: NodeJS.Platform; disco?: Disco } = {}): Promise<DelDisco | null> {
  try {
    if (!ruta) return null;
    // Antes que nada: mirar una ruta de red, aunque sea para saber si es de claves, ya le manda las credenciales a ese servidor.
    const visto = seguirSinRed(ruta, cwd, donde);
    if (!visto || herramientaDeClaves("Read", { file_path: ruta }, { cwd, ...donde })) return null;
    if (!visto.hay) return { renglones: [], real: visto.real };
    if (!visto.hay.isFile() || visto.hay.size > MAXIMO_DISCO) return null;
    const real = await rutaMostrable(visto.real);
    if (!real || escritaDeRed(real)) return null;
    const f = await abrirReal(real, { abrir: abrirSinEsperar });
    try {
      const s = await f.stat();
      if (!s.isFile() || s.size > MAXIMO_DISCO) return null;
      const b = Buffer.alloc(MAXIMO_DISCO);
      const { bytesRead } = await f.read(b, 0, b.length, 0);
      const suyo = b.subarray(0, bytesRead);
      const renglones = suyo.includes(0) ? null : await renglonesTapados(suyo.toString("utf8"));
      return renglones && { renglones, real };
    } finally {
      await f.close();
    }
  } catch {
    return null;
  }
}

/** Los renglones que leyó, desde `desde` (1 es el primero), con tope. */
export const tramoLeido = (renglones: string[], desde: number | null): string => {
  const i = Math.max(0, (desde ?? 1) - 1);
  return renglones.slice(i, i + TOPE_RENGLONES).join("\n");
};

/** El último cambio entre dos versiones de un archivo, con un par de renglones alrededor; `null` si no se ve ninguno. */
export function ultimoCambio(a: string[], b: string[]): { viejo: string[]; nuevo: string[] } | null {
  let ini = 0;
  while (ini < a.length && ini < b.length && a[ini] === b[ini]) ini++;
  let fin = 0;
  while (fin < a.length - ini && fin < b.length - ini && a[a.length - 1 - fin] === b[b.length - 1 - fin]) fin++;
  const finA = a.length - fin;
  const finB = b.length - fin;
  if (ini === finA && ini === finB) return null;
  // Con varios cambios en el archivo, el último empieza después de unos renglones iguales en los dos.
  let quita = finA - ini;
  let pone = finB - ini;
  const iguales = (i: number, j: number) => {
    if (finA - i - SEPARAN < ini || finB - j - SEPARAN < ini) return false;
    for (let k = 1; k <= SEPARAN; k++) if (a[finA - i - k] !== b[finB - j - k]) return false;
    return true;
  };
  buscar: for (let suma = 1; suma <= Math.min(TRAMO_MAX, quita + pone); suma++)
    for (let i = 0; i <= suma; i++)
      if (iguales(i, suma - i)) {
        quita = i;
        pone = suma - i;
        break buscar;
      }
  const previos = a.slice(Math.max(0, finA - quita - ALREDEDOR), finA - quita);
  const siguen = a.slice(finA, finA + ALREDEDOR);
  const lado = (ls: string[]) => [...previos, ...ls.slice(-(TOPE_RENGLONES - ALREDEDOR * 2)), ...siguen];
  return { viejo: lado(a.slice(finA - quita, finA)), nuevo: lado(b.slice(finB - pone, finB)) };
}
