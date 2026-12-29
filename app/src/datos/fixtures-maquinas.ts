// Capturas con dos máquinas sobre los datos de cualquier captura: `HILOS_VARIANTE` con `dosmaq` (la de acá es la PC), `dosmaq-laptop`
// (la de acá es la laptop: lo que se ve entrando por ella) o `dosmaq-caida` (la laptop sin conexión, con un encargo suyo a la vista).
// Los mismos chats corren siempre en la misma máquina, se mire desde donde se mire.
import { MODO } from "../modo";
import type { Hilo, Lider } from "./contrato";
import type { Maquinas } from "./fuente";

export const DOS_MAQUINAS = MODO.captura !== null && MODO.variante?.includes("dosmaq") === true;
const DESDE_LAPTOP = MODO.variante?.includes("dosmaq-laptop") === true;
const CAIDA = MODO.variante?.includes("dosmaq-caida") === true;

const PC = { id: "pc", nombre: "PC", color: "#5fa3c9" };
const LAPTOP = { id: "laptop", nombre: "Laptop", color: "#d9a441" };
export const maquinasDos = (): Maquinas =>
  DESDE_LAPTOP ? { esta: LAPTOP, otras: [{ ...PC, estado: "conectada" }] } : { esta: PC, otras: [{ ...LAPTOP, estado: CAIDA ? "sinConexion" : "conectada" }] };

/** Uno sí y uno no: los pares corren en la laptop. */
const enOtra = (i: number) => (i % 2 === 0) !== DESDE_LAPTOP;
const otra = DESDE_LAPTOP ? PC.id : LAPTOP.id;
export const lideresEnDos = (ls: readonly Lider[]): Lider[] => ls.map((l, i) => (enOtra(i) ? { ...l, maquina: otra } : l));
export const hilosEnDos = (hs: readonly Hilo[], ls: readonly Lider[]): Hilo[] => {
  const de = new Map(ls.map((l) => [l.id, l.maquina]));
  let sueltos = 0;
  return hs.map((h) => {
    // La pantalla de un worker sin conexión: el suyo corre en la laptop caída, sea cual sea el que quede a la vista.
    if (CAIDA && MODO.captura?.startsWith("worker-vista")) return { ...h, maquina: LAPTOP.id, jefe_maquina: PC.id };
    const m = h.jefe_id && de.has(h.jefe_id) ? de.get(h.jefe_id) : enOtra(sueltos++) ? otra : undefined;
    return m ? { ...h, maquina: m } : h;
  });
};
