// El lugar donde vive el mapa, separado del mapa: cuánto ancho toma al costado del chat y cuándo se guarda y vuelve solo.
// Sin React ni DOM: lo prueba `tests/flujo-logica.test.ts`.
import { M } from "./flujo-mapa.ts";
import type { ResumenFlujo } from "./flujo-logica";

/** Menos que esto el chat no baja (px con la letra en 16). */
export const CHAT_COMODO = 440;
export const DIVISOR = 8;
/** Lo que espera el panel, sin nadie trabajando, antes de guardarse: se llega a ver cómo terminó el último. */
export const GUARDAR_MS = 4000;

export type Reparto = {
  /** El ancho del mapa; 0 si al costado no entra. */
  mapa: number;
  min: number;
  max: number;
};

/** Reparte el ancho: el mapa toma lo justo (o lo que la persona eligió) y el resto es del chat, que nunca baja de lo cómodo. */
export function repartir(total: number, justo: number, elegido: number | null, u = 1): Reparto {
  const min = Math.ceil(M.minimo * u);
  const max = Math.floor(total - DIVISOR * u - CHAT_COMODO * u);
  if (max < min) return { mapa: 0, min, max: min };
  return { mapa: Math.min(Math.max(elegido ?? justo, min), max), min, max };
}

/** Los que todavía dan trabajo: corren, esperan turno o piden algo. */
export const activosDe = (r: ResumenFlujo): number => r.corriendo + r.decision + r.cola;

/** `abierto`: lo que eligió la persona. `guardado`: se corrió solo porque no hay nadie trabajando. */
export type LugarFlujo = { abierto: boolean; guardado: boolean };
export type EventoLugar = { que: "tocar" } | { que: "activos"; hay: boolean } | { que: "vencio" } | { que: "chat"; hay: boolean };

export const seVe = (l: LugarFlujo): boolean => l.abierto && !l.guardado;

export function lugarTras(l: LugarFlujo, e: EventoLugar): LugarFlujo {
  switch (e.que) {
    // Tocar el botón cambia lo que se ve: guardado solo, lo trae aunque no haya nadie.
    case "tocar":
      return seVe(l) ? { abierto: false, guardado: false } : { abierto: true, guardado: false };
    // Cuando aparece uno vuelve; si la persona lo cerró, `abierto` sigue en falso y no se ve.
    case "activos":
      return e.hay && l.guardado ? { ...l, guardado: false } : l;
    case "vencio":
      return l.abierto && !l.guardado ? { ...l, guardado: true } : l;
    // En otro chat se empieza de nuevo: sin nadie trabajando, guardado.
    case "chat":
      return { ...l, guardado: !e.hay };
  }
}
