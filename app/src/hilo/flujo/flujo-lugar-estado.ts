// Cuándo se ve el mapa y dónde va: junta lo que tocó la persona con lo que pasa en el chat abierto. Las reglas salen de `flujo-lugar.ts`.
// Sin React ni DOM: lo prueba `tests/flujo-lugar.test.ts`.
import { anchoJusto, encajarEnColumnas, M, pantallasDe, ubicarMapa, type EnColumnas } from "./flujo-mapa.ts";
import { DIVISOR, lugarTras, repartir, seVe, type LugarFlujo } from "./flujo-lugar.ts";
import type { GrafoFlujo } from "./flujo-logica";

/** Dónde vive el mapa: lo elige la persona en la cabecera del mapa, y sólo ahí. */
export const LUGARES = ["costado", "arriba", "flotando"] as const;
export type LugarMapa = (typeof LUGARES)[number];

/** Lo guardado del lugar; sin nada (o con algo que no se entiende), al costado. */
export const leerLugar = (crudo: string | null): LugarMapa => LUGARES.find((l) => l === crudo) ?? "costado";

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

/** El ancho justo del mapa al costado con pantallitas: para una tarjeta cómoda, y desde cuatro trabajando, para dos al ancho mínimo. */
const JUSTO_UNA = 500;
const JUSTO_DOS = M.pantalla * 2 + M.espina + M.aire * 2;

/** El ancho justo del mapa de este chat: el de siempre, o lo que haga falta para que los que cuelgan de otros no se salgan. */
export function justoDe(grafo: Pick<GrafoFlujo, "nodos" | "aristas">, u = 1): number {
  const vivos = pantallasDe(grafo.nodos).size;
  const ancho = vivos ? Math.ceil((vivos >= 4 ? JUSTO_DOS : JUSTO_UNA) * u) : anchoJusto(grafo.nodos.length - 1, u);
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

/** Cómo se acomoda el mapa en columnas en cada lugar; al costado no va en columnas. */
export const COLUMNAS: Record<Exclude<LugarMapa, "costado">, EnColumnas> = { arriba: { modo: "baja" }, flotando: { modo: "junta", pie: M.pie } };

/** Lo que mide la cabecera del mapa, con su línea (px con la letra en 16). */
export const CABECERA = 46;
/** De la conversación siempre quedan a la vista unos renglones arriba de la caja de escribir. */
export const CHARLA_MINIMA = 120;
/** El aire del mapa flotando contra los bordes y contra la caja de escribir. */
export const AIRE = 12;
/** El detalle de un ayudante se abre al lado del mapa. */
const DETALLE = 320;
const ESCENARIO_MINIMO = 96;
/** El ancho del mapa flotando achicado: sólo su cabecera. */
const ACHICADO = 232;

type Dibujo = Pick<GrafoFlujo, "nodos" | "aristas">;
export type MedidasCaja = {
  ancho: number;
  alto: number;
  /** El alto de la caja de escribir con todo lo que lleva encima. */
  caja: number;
  u: number;
  agrandado: boolean;
  /** Hay un detalle abierto. */
  detalle: boolean;
};

const detalleEn = (ancho: number, m: MedidasCaja) => (m.detalle ? Math.round(Math.min(DETALLE * m.u, ancho * 0.45)) : 0);
/** El alto de pantallita con el que se mide el lugar justo arriba y flotando: con uno solo, más grande. Si la persona lo agranda, crece. */
const topeJusto = (g: Dibujo) => (pantallasDe(g.nodos).size === 1 ? 240 : M.cajaComoda);
/** Sin nadie todavía, el lugar del primero también cuenta. */
const encajar = (g: Dibujo, ancho: number, alto: number, u: number, c: EnColumnas) => {
  const { mapa, z } = encajarEnColumnas(g.nodos, g.aristas, { ancho, alto, u, caja: pantallasDe(g.nodos, topeJusto(g)) }, c);
  return { w: Math.ceil(mapa.w * z), h: Math.ceil(mapa.h * z) };
};

/** La franja de arriba: el alto justo del mapa, o el que eligió la persona, sin comerse el chat. `detalle`, el ancho del detalle. */
export function medirFranja(g: Dibujo, m: MedidasCaja & { elegido: number | null }): { alto: number; min: number; max: number; detalle: number } {
  const cab = CABECERA * m.u;
  const min = Math.round(cab + ESCENARIO_MINIMO * m.u);
  const max = Math.max(min, Math.floor(m.alto - m.caja - (CHARLA_MINIMA + DIVISOR) * m.u));
  const detalle = detalleEn(m.ancho, m);
  if (m.agrandado) return { alto: max, min, max, detalle };
  const justo = Math.ceil(cab + encajar(g, m.ancho - detalle, max - cab, m.u, COLUMNAS.arriba).h);
  return { alto: Math.min(Math.max(m.elegido === null ? justo : Math.round(m.elegido * m.u), min), max), min, max, detalle };
}

/** Dónde quedó el mapa flotando: qué parte del lugar libre tiene a la izquierda y arriba (0 a 1). Así entra siempre, cambie lo que cambie. */
export type Flotando = { x: number; y: number; achicado: boolean };
export const FLOTANDO: Flotando = { x: 1, y: 1, achicado: false };

export function leerFlotando(crudo: string | null): Flotando {
  try {
    const v = JSON.parse(crudo ?? "null") as Partial<Flotando> | null;
    const parte = (n: unknown) => (typeof n === "number" && n >= 0 && n <= 1 ? n : 1);
    return v && typeof v === "object" ? { x: parte(v.x), y: parte(v.y), achicado: v.achicado === true } : FLOTANDO;
  } catch {
    return FLOTANDO;
  }
}

export type CajaFlotante = { x: number; y: number; w: number; h: number; libreX: number; libreY: number; detalle: number };

/** El recuadro del mapa flotando: su medida justa, nunca fuera del chat ni sobre la caja de escribir. */
export function medirFlotante(g: Dibujo, m: MedidasCaja, f: Flotando): CajaFlotante {
  const aire = AIRE * m.u;
  const borde = 2;
  const cab = CABECERA * m.u;
  const maxW = Math.max(0, m.ancho - aire * 2);
  const maxH = Math.max(cab, m.alto - m.caja - aire * 2);
  let w = Math.min(ACHICADO * m.u, maxW);
  let h = cab;
  let detalle = 0;
  if (!f.achicado) {
    detalle = detalleEn(maxW, m);
    if (m.agrandado) [w, h] = [maxW, maxH];
    else {
      const j = encajar(g, maxW - detalle - borde, maxH - cab - borde, m.u, COLUMNAS.flotando);
      w = Math.min(maxW, j.w + detalle + borde);
      h = Math.min(maxH, Math.ceil(j.h + cab + borde));
    }
  }
  const libreX = maxW - w;
  const libreY = maxH - h;
  return { x: Math.round(aire + libreX * f.x), y: Math.round(aire + libreY * f.y), w: Math.round(w), h: Math.round(h), libreX, libreY, detalle };
}

/** Lo que queda anotado al dejarlo en `x`, `y`. Sin lugar para moverse en un sentido, en ése sigue donde estaba. */
export function moverFlotante(f: Flotando, c: CajaFlotante, x: number, y: number, u = 1): Flotando {
  const parte = (v: number, libre: number, antes: number) => (libre > 1 ? Math.min(1, Math.max(0, (v - AIRE * u) / libre)) : antes);
  return { ...f, x: parte(x, c.libreX, f.x), y: parte(y, c.libreY, f.y) };
}
