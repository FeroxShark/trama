// Lo que Estadísticas calcula además de resumen.ts. Puro, sin React: lo prueba `tests/estadisticas.test.ts`.
import type { Corrida } from "../datos/paneles";
import { nombreModelo } from "./resumen.ts";

const DIA = 86400;

/** Cuánto de lo leído salió del caché (0–1), como en `resumir`: sólo las corridas que lo anotaron, topado por corrida. */
function fraccionCache(cs: Corrida[]) {
  const con = cs.filter((c) => c.cache_read !== null && c.tokens > 0);
  const leido = con.reduce((s, c) => s + c.tokens, 0);
  return leido > 0 ? con.reduce((s, c) => s + Math.min(c.cache_read ?? 0, c.tokens), 0) / leido : null;
}

/**
 * La tendencia del tiempo y del caché, en las mismas ventanas que `tendencia` (últimos 7 días corridos contra los 7 anteriores).
 * El tiempo es promedio por día; `antes` es `null` si los datos arrancan después de que empezaron los 7 anteriores.
 */
export function tendenciaTiempoCache(todas: Corrida[], ahora: number, desde: number | null) {
  const a = ahora - 7 * DIA;
  const b = ahora - 14 * DIA;
  const dias = desde === null ? 7 : Math.max(0, Math.min(7, (ahora - Math.max(desde, a)) / DIA));
  const actuales = todas.filter((c) => c.ts >= a);
  const anteriores = desde === null || desde <= b ? todas.filter((c) => c.ts >= b && c.ts < a) : null;
  const tiempo = (cs: Corrida[]) => cs.reduce((s, c) => s + c.duracion_s, 0);
  return {
    tiempo: { actual: dias > 0 ? tiempo(actuales) / dias : 0, antes: anteriores ? tiempo(anteriores) / 7 : null },
    cache: { actual: fraccionCache(actuales), antes: anteriores ? fraccionCache(anteriores) : null },
  };
}

/** El nombre para leer de un id de modelo ("claude-opus-5-5" → "Opus 5.5"; los de Google, con su esfuerzo). Lo desconocido queda como vino. */
export function nombreLindo(id: string) {
  const [, agy, base, esfuerzo] = /^(agy:)?(.+?)(?:-(low|medium|high|xhigh))?$/.exec(id) ?? [];
  if (!base) return id;
  const nombre = base.startsWith("gemini-")
    ? base.split("-").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ")
    : nombreModelo(base);
  return `${nombre}${agy ? " (Google)" : ""}${esfuerzo ? ` · ${esfuerzo}` : ""}`;
}
