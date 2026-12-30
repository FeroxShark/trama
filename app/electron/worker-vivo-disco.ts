// Lo que el registro de Antigravity no trae: de un archivo leído sólo dice «90 lines, 5323 bytes» y de uno escrito, sólo la ruta. Para la
// escena en vivo se completa con el archivo del disco, que está en la misma máquina: lo leído, su tramo; lo escrito, comparado con una foto
// de cuando empezó el paso. Un archivo de claves no se abre (ni por un enlace) y del resto los secretos se tapan antes de cortar.
import { stat } from "node:fs/promises";
import { abrirReal, rutaMostrable } from "./archivos-secretos.ts";
import { herramientaDeClaves } from "./claves-herramienta.ts";
import { ocultarSecretos } from "./ocultar-secretos.ts";
import { TOPE_LARGO, TOPE_RENGLONES } from "./trabajo-tipos.ts";

/** Uno más pesado no se abre: es para ver unos renglones. */
export const MAXIMO_DISCO = 512 * 1024;
/** Hasta cuántos renglones se busca dónde empieza el último cambio, cuántos iguales lo separan del anterior y cuántos se dejan alrededor. */
const TRAMO_MAX = 200;
const SEPARAN = 3;
const ALREDEDOR = 2;

/** Lo que contesta Antigravity al leer un archivo, en vez del texto. */
export const esResumenDeLectura = (s: string): boolean => /^\d+ lines?, \d+ bytes$/.test(s.trim());

const renglones = (s: string): string[] => (s === "" ? [] : s.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n"));
const cortos = (ls: string[]): string[] => ls.map((l) => l.slice(0, TOPE_LARGO));

/** El texto de `ruta` ya tapado; `""` si todavía no existe y `null` si no se muestra (claves, binario, pesado o no es un archivo). */
export async function textoDelDisco(ruta: string, cwd: string): Promise<string | null> {
  try {
    if (!ruta || herramientaDeClaves("Read", { file_path: ruta }, { cwd })) return null;
    const real = await rutaMostrable(ruta);
    if (!real) return null;
    const s = await stat(real);
    if (!s.isFile() || s.size > MAXIMO_DISCO) return null;
    const f = await abrirReal(real);
    try {
      const b = Buffer.alloc(MAXIMO_DISCO);
      const { bytesRead } = await f.read(b, 0, b.length, 0);
      const suyo = b.subarray(0, bytesRead);
      return suyo.includes(0) ? null : ocultarSecretos(suyo.toString("utf8"));
    } finally {
      await f.close();
    }
  } catch (e) {
    return (e as NodeJS.ErrnoException)?.code === "ENOENT" ? "" : null;
  }
}

/** Los renglones que leyó, desde `desde` (1 es el primero), con tope. */
export const tramoLeido = (texto: string, desde: number | null): string => {
  const i = Math.max(0, (desde ?? 1) - 1);
  return cortos(renglones(texto).slice(i, i + TOPE_RENGLONES)).join("\n");
};

/** El último cambio entre dos versiones de un archivo, con un par de renglones alrededor; `null` si no se ve ninguno. */
export function ultimoCambio(antes: string, despues: string): { viejo: string[]; nuevo: string[] } | null {
  const a = renglones(antes);
  const b = renglones(despues);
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
  const lado = (ls: string[]) => cortos([...previos, ...ls.slice(-(TOPE_RENGLONES - ALREDEDOR * 2)), ...siguen]);
  return { viejo: lado(a.slice(finA - quita, finA)), nuevo: lado(b.slice(finB - pone, finB)) };
}
