// Los filos del chat en el celular (hilo/Filos.tsx): dónde un toque los abre. Puro: lo prueba `tests/filos.test.ts`.

/** Lo que se toca de cada filo, en px: el dedo. */
export const TOQUE_FILO = 44;
/** El margen del chat: ahí no hay texto, y el filo se toca a cualquier altura. */
export const MARGEN_FILO = 14;

/** Dónde se dibujan: el rectángulo de la conversación. */
export type Zona = { izq: number; der: number; arriba: number; abajo: number };

/**
 * Qué filo se tocó: en el margen, a cualquier altura; al lado de la agarradera (al medio), en 44 px. `null`: ninguno.
 * Con la barra de rayitas a la derecha (`conBarraDerecha`), el margen derecho sólo abre Misión a la altura de la pestaña.
 * Sólo cuenta si abajo del dedo no había otra cosa para tocar: lo mira quien llama.
 */
export function filoTocado(x: number, y: number, z: Zona, opts?: { conBarraDerecha?: boolean }): "lista" | "mision" | null {
  if (y < z.arriba || y > z.abajo) return null;
  const cercaPestana = Math.abs(y - (z.arriba + z.abajo) / 2) <= TOQUE_FILO;
  const anchoIzq = cercaPestana ? TOQUE_FILO : MARGEN_FILO;
  if (x >= z.izq && x - z.izq <= anchoIzq) return "lista";
  const anchoDer = cercaPestana ? TOQUE_FILO : opts?.conBarraDerecha ? 0 : MARGEN_FILO;
  if (anchoDer > 0 && x <= z.der && z.der - x <= anchoDer) return "mision";
  return null;
}
