// El disco falla una vez y después anda: con una carpeta en el lugar del archivo, el `rename` de `escribirAtomico` no puede.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { esperarHasta } from "./esperar.ts";

const temporales = (archivo: string): string[] => {
  try {
    return readdirSync(path.dirname(archivo)).filter((n) => n.startsWith(`${path.basename(archivo)}.`) && n.endsWith(".tmp"));
  } catch {
    return [];
  }
};

/** Los que pasan por archivo-fiel.ts: miran el disco antes de escribir y, si está ilegible, ni lo intentan (no dejan temporal). */
const MIRAN_ANTES = new Set(["lideres.json", "preferencias.json", "borradores.json"]);

/** Corre `hacer` sin poder escribir `archivo` y, recién con la escritura ya fallada, lo arregla. */
export async function fallaUnaVez(archivo: string, hacer: () => unknown) {
  const { escribirAtomico, esperarEscrituras } = await import("../electron/pa.ts");
  // Una escritura de antes, todavía en vuelo, no es la que tiene que fallar.
  await esperarEscrituras(15_000);
  rmSync(archivo, { force: true });
  mkdirSync(archivo, { recursive: true });
  // Por nombre y no por cantidad: uno que ya estaba puede irse en el medio, y la cuenta quedaba esperando uno que no llega.
  const antes = new Set(temporales(archivo));
  const dejoUno = () => temporales(archivo).some((n) => !antes.has(n));
  try {
    // Quien pidió guardar puede recibir la falla: acá importa que el dato quede.
    await Promise.resolve(hacer()).catch(() => {});
    // En esos tres también vale que el pedido y sus guardados hayan terminado, con el archivo todavía ilegible y sin temporal.
    const rindio = MIRAN_ANTES.has(path.basename(archivo)) && (await esperarEscrituras(15_000)) && !dejoUno() && statSync(archivo).isDirectory();
    if (!rindio) await esperarHasta(dejoUno, { tope: 15_000 });
    // Las escrituras de un archivo van en orden: cuando ésta falla, la anterior ya terminó.
    await escribirAtomico(archivo, "sonda").catch(() => {});
  } finally {
    rmSync(archivo, { recursive: true, force: true });
  }
}

/** Espera a que `archivo` tenga lo que se guardó. */
export async function queda(archivo: string, esta: (json: any) => boolean) {
  await esperarHasta(() => {
    try {
      return esta(JSON.parse(readFileSync(archivo, "utf8")));
    } catch {
      return false;
    }
  }, { tope: 15_000 });
}
