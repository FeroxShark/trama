// La última vez que la persona usó Trama, desde cualquier aparato: `~/.local/state/hilos/presencia.json`.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { silencio } from "./log.js";
import { ESTADO, escribirAtomico } from "./pa.js";
import { tocar } from "./presencia-logica.ts";

const ARCHIVO = path.join(ESTADO, "presencia.json");
/** Entre dos escrituras a disco: el dato se usa con un margen de horas. */
const GUARDAR_S = 30;

let ultimo: number | null = null;
let guardado = 0;
let leido: Promise<void> | null = null;

const leer = () =>
  (leido ??= readFile(ARCHIVO, "utf8").then(
    (x) => {
      const n: unknown = JSON.parse(x)?.ultimo;
      if (typeof n === "number" && Number.isFinite(n)) ultimo = n;
    },
  ).catch(() => {}));

/** Anota un uso de la persona. `desde` (epoch s): no estaba desde entonces; se contesta una sola vez por ausencia. */
export async function tocarPresencia(ahora = Math.floor(Date.now() / 1000)): Promise<{ desde: number | null }> {
  await leer();
  const r = tocar(ultimo, ahora);
  ultimo = r.ultimo;
  if (r.desde !== null || ahora - guardado >= GUARDAR_S) {
    guardado = ahora;
    await escribirAtomico(ARCHIVO, JSON.stringify({ ultimo })).catch(silencio("presencia"));
  }
  return { desde: r.desde };
}
