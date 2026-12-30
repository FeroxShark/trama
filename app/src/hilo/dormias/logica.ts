// Lo puro de «Mientras dormías» (Dormias.tsx): qué chats trabajaron, cómo quedó cada uno, si fue de noche, qué tarjeta sigue y hasta cuándo
// dura la pastilla. Sin React: lo prueba tests/dormias.test.ts.

/** Cómo quedó un chat: se dice siempre con estas palabras, nunca sólo con un color. */
export type Quedo = "pregunta" | "espera" | "corto" | "sigue" | "solo" | "termino";

export type ChatMin = {
  id: string;
  nombre: string;
  modelo: string | null;
  /** Última actividad (epoch s). */
  actividad: number;
  ocupado: boolean;
  pide?: boolean;
  espera?: { motivo: "pide" | "pregunta" | "corto" | "listo" } | null;
  sigueSolo?: unknown;
  caido?: "murio" | "cerro";
};
export type CorridaMin = { jefe_id?: string | null; inicio: number; duracion_s: number | null };

export type Fila = { sid: string; nombre: string; modelo: string | null; quedo: Quedo };

const ORDEN: Record<Quedo, number> = { pregunta: 0, espera: 1, corto: 2, termino: 3, solo: 4, sigue: 5 };

export function comoQuedo(l: ChatMin): Quedo {
  if (l.espera?.motivo === "pregunta") return "pregunta";
  if (l.pide || l.espera?.motivo === "pide") return "espera";
  if (l.caido === "murio" || l.espera?.motivo === "corto") return "corto";
  if (l.ocupado) return "sigue";
  return l.sigueSolo ? "solo" : "termino";
}

/** Los chats que trabajaron (ellos o sus ayudantes) después de `desde`; primero los que esperan algo, después lo más reciente. */
export function trabajaron(chats: readonly ChatMin[], corridas: readonly CorridaMin[], desde: number): Fila[] {
  const deAyudantes = new Map<string, number>();
  for (const c of corridas) {
    if (!c.jefe_id) continue;
    const fin = c.inicio + (c.duracion_s ?? 0);
    deAyudantes.set(c.jefe_id, Math.max(fin, deAyudantes.get(c.jefe_id) ?? 0));
  }
  const vistos = new Set<string>();
  return chats
    .flatMap((l) => {
      const cuando = Math.max(l.actividad, deAyudantes.get(l.id) ?? 0);
      if (cuando <= desde || vistos.has(l.id)) return [];
      vistos.add(l.id);
      return [{ fila: { sid: l.id, nombre: l.nombre, modelo: l.modelo, quedo: comoQuedo(l) }, cuando }];
    })
    .sort((a, b) => ORDEN[a.fila.quedo] - ORDEN[b.fila.quedo] || b.cuando - a.cuando)
    .map((x) => x.fila);
}

const NOCHE_MIN_S = 3 * 3600;
const AUSENCIA_DE_UNA_NOCHE_S = 20 * 3600;

/** ¿Fue una noche? Menos de un día afuera y al menos tres horas de ellas entre las 23 y las 7 (hora del aparato). Epoch s. */
export function fueDeNoche(desde: number, hasta: number): boolean {
  if (hasta - desde >= AUSENCIA_DE_UNA_NOCHE_S) return false;
  let suma = 0;
  const dia = new Date(desde * 1000);
  // La noche que empezó el día anterior también cuenta: irse a las 2 y volver a las 9.
  for (let k = -1; k <= 1; k++) {
    const a = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate() + k, 23).getTime() / 1000;
    const b = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate() + k + 1, 7).getTime() / 1000;
    suma += Math.max(0, Math.min(b, hasta) - Math.max(a, desde));
  }
  return suma >= NOCHE_MIN_S;
}

/** La pastilla dura el día en que se volvió. Epoch s. */
export const mismoDia = (a: number, b: number): boolean => new Date(a * 1000).toDateString() === new Date(b * 1000).toDateString();

/**
 * La tarjeta que sigue: la primera abierta después de `actual` que todavía no se pasó; si ya se pasaron todas, la primera abierta. `orden`:
 * las claves con las que se armó la pila. `null`: no queda ninguna.
 */
export function siguiente(orden: readonly string[], abiertas: ReadonlySet<string>, pasadas: ReadonlySet<string>, actual: string | null): string | null {
  const k = actual === null ? -1 : orden.indexOf(actual);
  const giro = [...orden.slice(k + 1), ...orden.slice(0, k + 1)];
  return giro.find((c) => abiertas.has(c) && !pasadas.has(c)) ?? orden.find((c) => abiertas.has(c)) ?? null;
}

/** La tarjeta a la vista: la elegida mientras siga abierta; contestada (acá o en otro lado), la que sigue. */
export const vigente = (orden: readonly string[], abiertas: ReadonlySet<string>, pasadas: ReadonlySet<string>, actual: string | null): string | null =>
  actual !== null && abiertas.has(actual) ? actual : siguiente(orden, abiertas, pasadas, actual);

/** Lo que quedó guardado en este aparato de la última vuelta: con qué preguntas, para contar las que faltan después de recargar. */
export type Guardado = { desde: number; hasta: number; preguntas: { sid: string; clave: string }[] };

export function guardadoValido(x: unknown, ahora: number): Guardado | null {
  const g = x as Partial<Guardado> | null;
  if (!g || typeof g.desde !== "number" || typeof g.hasta !== "number" || !Array.isArray(g.preguntas) || !mismoDia(g.hasta, ahora)) return null;
  const preguntas = g.preguntas.filter((p) => p && typeof p.sid === "string" && typeof p.clave === "string");
  return preguntas.length ? { desde: g.desde, hasta: g.hasta, preguntas } : null;
}
