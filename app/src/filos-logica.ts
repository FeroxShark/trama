// Los filos del chat en el celular (hilo/Filos.tsx): dónde un toque los abre. Puro: lo prueba `tests/filos.test.ts`.

/** Lo que se toca de cada filo, en px: el dedo. */
export const TOQUE_FILO = 44;
/** El margen del chat: ahí no hay texto, y el filo se toca a cualquier altura. */
export const MARGEN_FILO = 14;

/** Dónde se dibujan: el rectángulo de la conversación. */
export type Zona = { izq: number; der: number; arriba: number; abajo: number };

/**
 * Qué filo se tocó: en el margen, a cualquier altura; al lado de la agarradera (al medio), en 44 px. `null`: ninguno.
 * Sólo cuenta si abajo del dedo no había otra cosa para tocar: lo mira quien llama.
 */
export function filoTocado(x: number, y: number, z: Zona): "lista" | "mision" | null {
  if (y < z.arriba || y > z.abajo) return null;
  const ancho = Math.abs(y - (z.arriba + z.abajo) / 2) <= TOQUE_FILO ? TOQUE_FILO : MARGEN_FILO;
  if (x >= z.izq && x - z.izq <= ancho) return "lista";
  if (x <= z.der && z.der - x <= ancho) return "mision";
  return null;
}
