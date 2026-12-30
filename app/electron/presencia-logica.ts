// «¿Hace cuánto que la persona no usa Trama?», en cualquier aparato: la ventana y el celular le avisan al mismo motor. Puro y sin imports
// de Node (lo comparte la ventana): lo prueba tests/dormias.test.ts.

/** Sin usar Trama este rato, volver cuenta como una ausencia: «Mientras dormías» (src/hilo/dormias/). */
export const AUSENCIA_LARGA_S = 4 * 3600;

/**
 * Un uso en `ahora` (epoch s) con el último en `ultimo` (`null`: nunca se anotó). `desde`: desde cuándo no estaba, sólo en el primer uso
 * después de una ausencia larga. Como ese uso queda anotado, la misma ausencia no se cuenta dos veces, ni en otro aparato.
 */
export function tocar(ultimo: number | null, ahora: number): { ultimo: number; desde: number | null } {
  const volvio = ultimo !== null && ahora - ultimo >= AUSENCIA_LARGA_S;
  return { ultimo: ultimo === null ? ahora : Math.max(ultimo, ahora), desde: volvio ? ultimo : null };
}
