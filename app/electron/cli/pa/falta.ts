// Plazos de una corrida que frenó con `FALTA:`. Los usan `pa --hilos` (hilos.ts) y el recordatorio al líder (avisos-pendientes.ts).

/** Pasado esto sin respuesta, se le recuerda una vez a su líder. */
export const FALTA_RECUERDA_S = 20 * 60;
/** Pasado esto sin respuesta, deja de pedir (`falta_vencida`): se pliega con las que no terminaron; no se borra nada. */
export const FALTA_VENCE_S = 2 * 3600;
