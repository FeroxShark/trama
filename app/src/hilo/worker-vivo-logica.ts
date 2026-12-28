// Cuál de los workers que corren se ve en la escena y cuándo se cambia (src/hilo/useWorkerVivo.ts). Puro: lo prueba
// tests/worker-vivo-logica.test.ts.
import type { VistaWorkerVivo } from "../../electron/worker-vivo-tipos.ts";

/** Lo que dura como mínimo lo que se muestra, para que se llegue a leer (ms). */
export const MINIMO_VIVO_MS = 4000;

export type Elegido = { vista: VistaWorkerVivo; desde: number };

/**
 * Lo que se muestra ahora. Lo mismo que avanzó (llegó su resultado) entra en el acto. Otra cosa (otro paso u otro worker) espera a que
 * la de ahora cumpla el mínimo, y de otro worker sólo si hizo algo más nuevo que lo que se ve.
 */
export function elegirVivo(antes: Elegido | null, vistas: readonly VistaWorkerVivo[], ahora: number): Elegido | null {
  const nueva = vistas.reduce<VistaWorkerVivo | null>((a, v) => (!a || v.t > a.t ? v : a), null);
  if (!nueva) return null;
  const suya = antes && vistas.find((v) => v.id === antes.vista.id);
  if (!antes || !suya) return { vista: nueva, desde: ahora };
  const mismoPaso = suya.paso?.id === antes.vista.paso?.id;
  const cumplido = ahora - antes.desde >= MINIMO_VIVO_MS;
  if (cumplido) {
    if (nueva.id !== suya.id && nueva.t > antes.vista.t) return { vista: nueva, desde: ahora };
    if (!mismoPaso) return { vista: suya, desde: ahora };
  }
  return mismoPaso && suya.sello !== antes.vista.sello ? { vista: suya, desde: antes.desde } : antes;
}
