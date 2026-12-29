// Cuándo se ve el mapa y dónde va: junta lo que tocó la persona con lo que pasa en el chat abierto. Las reglas salen de `flujo-lugar.ts`.
// Sin React ni DOM: lo prueba `tests/flujo-lugar.test.ts`.
import { anchoJusto, ubicarMapa } from "./flujo-mapa.ts";
import { DIVISOR, lugarTras, repartir, seVe, type LugarFlujo } from "./flujo-lugar.ts";
import type { GrafoFlujo } from "./flujo-logica";

/** Dónde vive el mapa. Hoy sólo «al costado»: los otros dos ya tienen su nombre, y se elige en un solo punto (`LUGAR`). */
export type LugarMapa = "costado" | "arriba" | "flotando";
export const LUGAR: LugarMapa = "costado";

/** `porIrse`: terminó el último y corre la espera antes de guardarse. */
export type EstadoLugar = LugarFlujo & { chat: string | null; hay: boolean; porIrse: boolean };

export const lugarInicial = (abierto: boolean, chat: string | null, hay: boolean): EstadoLugar => ({
  ...lugarTras({ abierto, guardado: false }, { que: "chat", hay }),
  chat,
  hay,
  porIrse: false,
});

/** Lo que se ve ahora en el chat abierto. Sin cambios devuelve el mismo objeto. */
export function mirar(e: EstadoLugar, chat: string | null, hay: boolean): EstadoLugar {
  if (e.chat !== chat) return { ...lugarTras(e, { que: "chat", hay }), chat, hay, porIrse: false };
  if (e.hay === hay) return e;
  return { ...lugarTras(e, { que: "activos", hay }), chat, hay, porIrse: !hay };
}

/** La persona tocó el botón: manda sobre la espera, así lo que abrió sin nadie trabajando no se le va. */
export const tocar = (e: EstadoLugar): EstadoLugar => ({ ...e, ...lugarTras(e, { que: "tocar" }), porIrse: false });

export const vencer = (e: EstadoLugar): EstadoLugar => (e.porIrse ? { ...e, ...lugarTras(e, { que: "vencio" }), porIrse: false } : e);

/** ¿Corre la espera? Con un detalle abierto o el mapa agrandado lo está usando: no se le saca de adelante. */
export const cuentaParaGuardar = (e: EstadoLugar, enUso: boolean): boolean => e.porIrse && seVe(e) && !enUso;

/** Lo que mide de verdad el mapa puesto al costado, con los que cuelgan de otro ayudante. */
export function justoDe(grafo: Pick<GrafoFlujo, "nodos" | "aristas">, u = 1): number {
  const ancho = anchoJusto(grafo.nodos.length - 1, u);
  return Math.max(ancho, ubicarMapa(grafo.nodos, grafo.aristas, { ancho, alto: 0, u }).w);
}

export type MedidasLugar = {
  /** El lugar que hay para el chat y el mapa juntos. */
  total: number;
  justo: number;
  /** Lo que eligió la persona arrastrando, con la letra en 16; `null`, lo justo. */
  elegido: number | null;
  u: number;
  agrandado: boolean;
  /** El chat plegado en su tira. */
  plegado: boolean;
};

/** El ancho de la tira del chat plegado (px con la letra en 16). */
export const TIRA = 40;

/** Cuánto toma el mapa. 0: al costado del chat no entra. */
export function medirLugar(m: MedidasLugar): { mapa: number; min: number; max: number } {
  const r = repartir(m.total, m.justo, m.elegido === null ? null : m.elegido * m.u, m.u);
  if (m.plegado) return { ...r, mapa: Math.max(0, m.total - (TIRA + DIVISOR) * m.u) };
  return m.agrandado && r.mapa ? { ...r, mapa: r.max } : r;
}

/** Lo guardado del ancho: un número con sentido o `null` (lo justo). */
export function leerElegido(crudo: string | null): number | null {
  const v = crudo ? Number(crudo) : NaN;
  return Number.isFinite(v) && v > 0 && v < 10000 ? v : null;
}
