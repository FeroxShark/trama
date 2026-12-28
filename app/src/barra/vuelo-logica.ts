// Los cuadros del viaje del logo (vuelo-logo.ts), sin DOM: `tests/gesto-chat.test.ts`.
export type Caja = { x: number; y: number; lado: number };

/** El tamaño del logo en el medio del viaje: el de adentro mide 24 px en el celular y así no se notaba que crece. */
export const PICO = 56;
export const ladoDeCopia = (de: Caja, a: Caja) => Math.max(PICO, de.lado, a.lado);

/**
 * Los cuadros del viaje: en arco y en un solo `transform` (a lo ancho se adelanta, a lo alto se demora). Crece hasta `ladoDeCopia`, que es
 * también el tamaño al que se dibuja la copia (nunca se estira), y asienta en el tamaño del destino.
 */
export function cuadrosDeViaje(de: Caja, a: Caja): Keyframe[] {
  const pico = ladoDeCopia(de, a);
  const en = (px: number, py: number, lado: number) => {
    const x = de.x + (a.x - de.x) * px;
    const y = de.y + (a.y - de.y) * py;
    return `translate(${(x - lado / 2).toFixed(1)}px, ${(y - lado / 2).toFixed(1)}px) scale(${(lado / pico).toFixed(3)})`;
  };
  return [{ transform: en(0, 0, de.lado) }, { transform: en(0.6, 0.28, pico), offset: 0.4 }, { transform: en(0.93, 0.78, pico), offset: 0.68 }, { transform: en(1, 1, a.lado) }];
}
