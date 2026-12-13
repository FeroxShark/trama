// Cuánto se ve en la lista un worker que falló. Pasados 5 min se va de la lista, pero sigue en el chip «N fallaron» y en el
// detalle del chat. El reloj cuenta desde que la ventana tuvo el foco: si el fallo pasó sin foco, desde que el usuario volvió
// (que no se pierda el aviso por no estar mirando). Puro, sin DOM: lo prueba `tests/fallos-vista.test.ts`. El historial de foco
// lo guarda `ventana-foco.ts`.

/** Cuánto se ve un fallo en la lista, en segundos. */
export const FALLO_VISTA_S = 5 * 60;

/** Un cambio de foco de la ventana: cuándo (epoch s) y si quedó con el foco. Ordenados por `t`. */
export type Transicion = { t: number; enFoco: boolean };

/**
 * Desde cuándo corre el reloj de un fallo ocurrido en `fin`: `fin` si la ventana tenía el foco entonces; si no, el primer foco
 * después. `null`: el usuario todavía no volvió a la ventana, así que el fallo se sigue viendo. Sin historial, también `null`.
 */
export function inicioConteoFallo(fin: number, transiciones: readonly Transicion[]): number | null {
  let enFoco = false;
  let i = 0;
  // Lo que pasó hasta `fin`: con qué estaba la ventana en ese momento. Sin registro antes del primero, se asume sin foco.
  for (; i < transiciones.length && transiciones[i].t <= fin; i++) enFoco = transiciones[i].enFoco;
  if (enFoco) return fin;
  for (; i < transiciones.length; i++) if (transiciones[i].enFoco) return transiciones[i].t;
  return null;
}

/** ¿El fallo sigue en la lista? Sí mientras no empezó a contar, y hasta 5 min después de que empezó. */
export function falloEnLista(fin: number, ahora: number, transiciones: readonly Transicion[]): boolean {
  const desde = inicioConteoFallo(fin, transiciones);
  return desde === null || ahora < desde + FALLO_VISTA_S;
}

/**
 * Cuándo deja de verse el próximo fallo que todavía se ve (epoch s), para despertar la lista justo entonces. `null`: ninguno vence
 * (los que no empezaron a contar no vencen hasta que el usuario vuelva a la ventana, y eso lo avisa el historial de foco).
 */
export function proximoVencimientoFallo(fines: readonly number[], ahora: number, transiciones: readonly Transicion[]): number | null {
  let proximo: number | null = null;
  for (const fin of fines) {
    const desde = inicioConteoFallo(fin, transiciones);
    if (desde === null) continue;
    const vence = desde + FALLO_VISTA_S;
    if (vence > ahora && (proximo === null || vence < proximo)) proximo = vence;
  }
  return proximo;
}
