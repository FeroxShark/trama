// Lo último que se supo del turno en curso de cada líder, para quien llega tarde (entra al chat, recarga la página, vuelve de segundo
// plano o perdió avisos): desde cuándo, qué está haciendo y lo que escribió o sacó (canal `lider:foto`). Se arma con los mismos eventos
// que ya salen hacia la ventana (los secretos ya vienen tapados) y se suelta al terminar el turno. Sólo memoria: nada se guarda.
import type { Hace } from "./lider-arma.ts";
import type { EventoTrabajo } from "./trabajo-tipos.ts";

export type FotoTurno = {
  ocupado: boolean;
  /** Desde cuándo responde (epoch s). */
  desde: number | null;
  hace: Hace | null;
  /** Los últimos «escribe» y «salida», en orden. */
  trabajo: EventoTrabajo[];
};

export const QUIETA: FotoTurno = { ocupado: false, desde: null, hace: null, trabajo: [] };

const TOPE_EVENTOS = 8;

export function crearFotos(ahora: () => number = () => Math.floor(Date.now() / 1000)) {
  const fotos = new Map<string, FotoTurno>();
  const nueva = (): FotoTurno => ({ ocupado: true, desde: ahora(), hace: null, trabajo: [] });
  const de = (sid: string): FotoTurno => {
    let f = fotos.get(sid);
    if (!f) fotos.set(sid, (f = nueva()));
    return f;
  };
  return {
    anotar(sid: string, e: { tipo: string }): void {
      const x = e as { tipo: "estado"; ocupado: boolean } | { tipo: "hace"; hace: Hace | null } | EventoTrabajo | { tipo: "fin" | "salio" };
      switch (x.tipo) {
        case "estado":
          if (x.ocupado) de(sid);
          else fotos.delete(sid);
          return;
        case "fin":
        case "salio":
          fotos.delete(sid);
          return;
        case "hace":
          if (x.hace) de(sid).hace = x.hace;
          return;
        case "escribe":
        case "salida": {
          const f = de(sid);
          // De cada llamada, lo último: el archivo que se está escribiendo llega muchas veces.
          const mismos = f.trabajo.filter((t) => !(t.tipo === x.tipo && t.id === x.id));
          // Cada clase con su tope, para que muchos comandos no saquen lo último escrito.
          const deSuClase = mismos.filter((t) => t.tipo === x.tipo);
          const sobra = deSuClase.length >= TOPE_EVENTOS ? deSuClase[0] : null;
          f.trabajo = [...mismos.filter((t) => t !== sobra), x];
          return;
        }
      }
    },
    /** La del turno en curso de `sid` (vacía si todavía no se supo nada). */
    foto: (sid: string): FotoTurno => ({ ...de(sid), trabajo: [...de(sid).trabajo] }),
  };
}
