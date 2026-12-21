// La carga de «Qué modelo conviene»: pide `curva:leer` y lo vuelve a pedir con cada `reparto:tablaNueva` (el motor avisa cuando bajó
// Artificial Analysis o Priors; acá no hay temporizador ni red propia). Un fallo deja lo que ya se veía. Lo cubre tests/curva-repintado.test.ts.
import type { VistaCurva } from "../../electron/curva-modelos";

export type FuenteCurva = { curva(): Promise<VistaCurva>; alTablaNueva(fn: () => void): () => void };

/** `poner(null)`: no se pudo leer y no había nada. Devuelve cómo dejar de seguir. */
export function seguirCurva(f: FuenteCurva, poner: (v: VistaCurva | null) => void): () => void {
  let pedido = 0;
  let hay = false;
  let vivo = true;
  const leer = () => {
    const mio = ++pedido;
    void f.curva().then(
      (v) => {
        if (!vivo || mio !== pedido) return;
        hay = true;
        poner(v);
      },
      () => vivo && mio === pedido && !hay && poner(null),
    );
  };
  const soltar = f.alTablaNueva(leer);
  leer();
  return () => {
    vivo = false;
    soltar();
  };
}
