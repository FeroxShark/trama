// El ancho y el alto de las imágenes que un líder nombra, como los manda el motor con cada página de la conversación
// (`medidas`): con eso el chat reserva el hueco antes de tener los bytes (hilo/Imagenes.tsx). Un motor viejo no los manda.
// Se guardan también en `localStorage`: la copia del chat que se pinta al volver a abrir Trama ya sale con su lugar.
import { useSyncExternalStore } from "react";

export type Medida = readonly [number, number];

const CLAVE = "trama.medidas-imagen";
const MAX = 400;
let mapa: Map<string, Medida> | null = null;
const oyentes = new Set<() => void>();

const vale = (m: unknown): m is Medida => Array.isArray(m) && m.length === 2 && m.every((n) => typeof n === "number" && Number.isFinite(n) && n > 0);

function todas(): Map<string, Medida> {
  if (mapa) return mapa;
  mapa = new Map();
  try {
    for (const [k, m] of JSON.parse(localStorage.getItem(CLAVE) ?? "[]") as [unknown, unknown][]) if (typeof k === "string" && vale(m)) mapa.set(k, m);
  } catch {
    /* sin `localStorage` (pruebas, privado del navegador) o roto: sólo en memoria */
  }
  return mapa;
}

/** `ruta` como la normaliza `rutaImagen`, que es la clave con que la manda el motor. */
export const medidaDe = (sid: string | null, ruta: string): Medida | undefined => (sid ? todas().get(`${sid}\0${ruta}`) : undefined);

export function anotarMedidas(sid: string, medidas: unknown): void {
  if (!medidas || typeof medidas !== "object") return;
  const m = todas();
  let cambio = false;
  for (const [ruta, nueva] of Object.entries(medidas)) {
    if (!vale(nueva)) continue;
    const k = `${sid}\0${ruta}`;
    const antes = m.get(k);
    if (antes && antes[0] === nueva[0] && antes[1] === nueva[1]) continue;
    m.delete(k);
    m.set(k, nueva);
    cambio = true;
  }
  if (!cambio) return;
  while (m.size > MAX) m.delete(m.keys().next().value!);
  try {
    localStorage.setItem(CLAVE, JSON.stringify([...m]));
  } catch {
    /* lleno o sin `localStorage` */
  }
  for (const f of oyentes) f();
}

const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};

export function useMedida(sid: string | null, ruta: string): Medida | undefined {
  const leer = () => medidaDe(sid, ruta);
  return useSyncExternalStore(suscribir, leer, leer);
}
