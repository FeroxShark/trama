// La letra propia de una opción («B, Manta: …») y el orden en que se muestran. Puro y sin Node: lo usan la tarjeta, el historial y el Tablero.

/** La letra que la opción trae escrita adelante y, detrás, su nombre. */
export const CON_LETRA = /^\s*([A-Z])(?:\s*[,.:)]|\s+[—–-])\s*(\S[\s\S]*)$/;

/**
 * Las opciones en el orden en que se muestran: el original (la sugerida se marca donde esté, no se adelanta). Las que traen su letra van por
 * letra (quien pregunta suele poner primero la que sugiere: B, A, C), y las que no traen quedan detrás como estaban. Con menos de dos letras,
 * o con una repetida, no se toca nada. Lo que se manda sale del `id`, nunca del lugar.
 */
export function porLetra<T>(opciones: readonly T[], texto: (o: T) => string): T[] {
  const letras = opciones.map((o) => CON_LETRA.exec(texto(o))?.[1]);
  const puestas = letras.filter((l): l is string => !!l);
  if (puestas.length < 2 || new Set(puestas).size < puestas.length) return [...opciones];
  return opciones
    .map((o, k) => ({ o, letra: letras[k] ?? "[" })) // «[» va después de la Z
    .sort((a, b) => (a.letra < b.letra ? -1 : a.letra > b.letra ? 1 : 0))
    .map((x) => x.o);
}
