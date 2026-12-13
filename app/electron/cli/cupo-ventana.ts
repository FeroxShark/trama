// Ventana de 5 h y ventana semanal (2026-12-13): la de 5 h es velocidad, la semanal es presupuesto.
// - 5 h llena: la tarea espera en cola su reinicio con el MISMO modelo y effort si vuelve en ESPERA_MAX_H o menos; si falta más, lo de
//   `sin_cupo` (con «otro», otro proveedor). La ventana de 5 h nunca cambia el modelo ni el effort elegido.
// - Semanal llena: otro proveedor; sólo espera si la tarea pidió Claude con -m y el reinicio está a ESPERA_MAX_H o menos.
// Los textos dicen qué ventana frenó y cuándo vuelve («5 h llena: vuelve 14:30»). Puro (sin imports de Node): lo usan reparto y pa.

/** Hasta cuántas horas una tarea espera en cola que vuelva la ventana que la frena. */
export const ESPERA_MAX_H = 2;

const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const dos = (n: number) => String(n).padStart(2, "0");

/** «14:30» si vuelve hoy, «lun 12:00» dentro de los próximos 6 días y «dd/mm 12:00» más lejos (hora local). */
export function horaVuelve(vuelve: Date, ahora: Date): string {
  const hm = `${dos(vuelve.getHours())}:${dos(vuelve.getMinutes())}`;
  if (vuelve.toDateString() === ahora.toDateString()) return hm;
  if (vuelve.getTime() - ahora.getTime() < 6 * 86400_000) return `${DIAS[vuelve.getDay()]} ${hm}`;
  return `${dos(vuelve.getDate())}/${dos(vuelve.getMonth() + 1)} ${hm}`;
}

/** El nombre corto de una ventana: «5 h» o «semanal». */
export const nombreCorto = (id: string): string => (id === "5h" ? "5 h" : id === "7d" ? "semanal" : id);

const fecha = (x: unknown): Date | null => {
  if (typeof x !== "string" || !x) return null;
  const t = Date.parse(x);
  return Number.isFinite(t) ? new Date(t) : null;
};

/** «5 h llena: vuelve 14:30» / «semanal llena: vuelve lun 12:00» (sin hora conocida: «…: no se sabe cuándo vuelve»). */
export function textoLlena(ventana: string, vuelve: unknown, ahora: Date): string {
  const v = fecha(vuelve);
  return `${nombreCorto(ventana)} llena: ${v ? `vuelve ${horaVuelve(v, ahora)}` : "no se sabe cuándo vuelve"}`;
}

/**
 * ¿La tarea espera en cola a que vuelva la ventana? 5 h: si vuelve en ESPERA_MAX_H o menos. Semanal: sólo con Claude pedido con -m
 * (`claudeExplicito`) y el mismo plazo. Sin hora conocida, o con la hora ya pasada (el dato es viejo: ya volvió), nunca espera.
 */
export function esperaVentana(ventana: string, vuelve: unknown, ahora: Date, claudeExplicito = false): boolean {
  const v = fecha(vuelve);
  if (!v || v.getTime() <= ahora.getTime() || v.getTime() - ahora.getTime() > ESPERA_MAX_H * 3600_000) return false;
  return ventana === "5h" || (ventana === "7d" && claudeExplicito);
}

export type VentanaTabla = { id?: unknown; libre?: unknown; vuelve?: unknown };

/**
 * La ventana que frena a un modelo según su fila de `reparto --tabla` (`ventanas: [{id, libre, vuelve}]`): de las llenas (libre por debajo
 * de `llena`), la que vuelve más tarde. null si ninguna está llena.
 */
export function frenoDeVentanas(ventanas: unknown, llena = 0.03): { ventana: string; vuelve: string | null } | null {
  if (!Array.isArray(ventanas)) return null;
  let mejor: { ventana: string; vuelve: string | null; t: number } | null = null;
  for (const w of ventanas as VentanaTabla[]) {
    if (!w || typeof w.id !== "string" || typeof w.libre !== "number" || w.libre >= llena) continue;
    const v = typeof w.vuelve === "string" ? w.vuelve : null;
    const t = v ? Date.parse(v) : Infinity;
    if (mejor === null || (Number.isFinite(t) ? t : Infinity) > mejor.t) mejor = { ventana: w.id, vuelve: v, t: Number.isFinite(t) ? t : Infinity };
  }
  return mejor ? { ventana: mejor.ventana, vuelve: mejor.vuelve } : null;
}
