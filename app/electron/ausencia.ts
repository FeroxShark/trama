// «Me voy a dormir» de un líder: hasta cuándo no está la persona y qué dejó decidir solo. Lo guarda el líder (`Guardado.ausencia`), así se ve
// igual en la PC y en el celular. Los días enteros que pasa afuera van al plan de ausencia de `pa` (`pa --plan ausente`, plan-dia.ts), que
// reparte el cupo de la semana entre los días que sí está. Puro: lo prueba tests/ausencia.test.ts.
export const PERMISOS_AUSENCIA = ["pendiente", "integrar", "publicar", "borrar", "plata"] as const;
export type PermisoAusencia = (typeof PERMISOS_AUSENCIA)[number];
/** Lo que viene marcado: lo que no tiene vuelta atrás o cuesta plata, nunca. */
export const PERMISOS_DE_SIEMPRE: readonly PermisoAusencia[] = ["pendiente", "integrar"];

/** `desde` y `hasta` en epoch s; `dias`: los que esta ausencia agregó al plan (AAAA-MM-DD), para sacarlos si vuelve antes. */
export type Ausencia = { desde: number; hasta: number; puede: PermisoAusencia[]; dias?: string[] };

/** Lo más lejos que se puede ir: más de un mes es otra cosa. */
export const AUSENCIA_MAX_S = 31 * 86_400;

const dia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Los días enteros (hora local) entre que se va y que vuelve: ni el de hoy ni el de la vuelta. Una noche no tiene ninguno. */
export function diasEnteros(desde: number, hasta: number): string[] {
  const res: string[] = [];
  const fin = dia(new Date(hasta * 1000));
  const d = new Date(desde * 1000);
  // Al mediodía, para que un cambio de hora no salte ni repita un día.
  d.setHours(12, 0, 0, 0);
  for (d.setDate(d.getDate() + 1); dia(d) < fin && res.length < 40; d.setDate(d.getDate() + 1)) res.push(dia(d));
  return res;
}

export function ausenciaSana(x: unknown): Ausencia | null {
  if (!x || typeof x !== "object") return null;
  const { desde, hasta, puede, dias } = x as Record<string, unknown>;
  if (typeof desde !== "number" || typeof hasta !== "number" || !(desde > 0) || !(hasta > desde) || hasta - desde > AUSENCIA_MAX_S) return null;
  const d = Array.isArray(dias) ? dias.filter((v): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)).slice(0, 40) : [];
  return { desde: Math.floor(desde), hasta: Math.floor(hasta), puede: PERMISOS_AUSENCIA.filter((p) => Array.isArray(puede) && puede.includes(p)), ...(d.length ? { dias: d } : {}) };
}

/** La próxima vez que el reloj marque `hora` (epoch s). */
export function proximaHora(hora: number, ahora: number): number {
  const d = new Date(ahora * 1000);
  d.setHours(hora, 0, 0, 0);
  if (d.getTime() <= ahora * 1000) d.setDate(d.getDate() + 1);
  return Math.floor(d.getTime() / 1000);
}
/** La vuelta que se propone: a las 8, o dentro de 8 horas si falta poco para las 8. */
export function vueltaPropuesta(ahora: number): number {
  const ocho = proximaHora(8, ahora);
  return ocho - ahora >= 4 * 3600 ? ocho : Math.ceil((ahora + 8 * 3600) / 1800) * 1800;
}
