// Los cuadros del viaje del logo (vuelo-logo.ts), sin DOM: `tests/gesto-chat.test.ts`.
export type Caja = { x: number; y: number; lado: number };

/** Los cuadros del viaje: en arco y en un solo `transform` (a lo ancho se adelanta, a lo alto se demora). `lado`: el tamaño final de la copia. */
export function cuadrosDeViaje(de: Caja, a: Caja): Keyframe[] {
  const en = (px: number, py: number, pl: number) => {
    const x = de.x + (a.x - de.x) * px;
    const y = de.y + (a.y - de.y) * py;
    const lado = de.lado + (a.lado - de.lado) * pl;
    return `translate(${(x - lado / 2).toFixed(1)}px, ${(y - lado / 2).toFixed(1)}px) scale(${(lado / a.lado).toFixed(3)})`;
  };
  return [{ transform: en(0, 0, 0) }, { transform: en(0.72, 0.36, 0.5), offset: 0.5 }, { transform: en(1, 1, 1) }];
}
