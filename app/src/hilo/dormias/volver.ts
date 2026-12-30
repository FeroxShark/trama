// Avisa al motor que la persona está usando Trama (un gesto o el foco, a lo sumo una vez por minuto) y, si vuelve de una ausencia larga
// en todos los aparatos, lo dice una vez (electron/presencia.ts).
import { useEffect, useRef } from "react";
import { fuente } from "../../datos/fuente";
import { MODO } from "../../modo";

const CADA_MS = 60_000;

export function useVolver(alVolver: (desde: number) => void): void {
  const ref = useRef(alVolver);
  ref.current = alVolver;
  useEffect(() => {
    if (MODO.datosFijos) return;
    let ultimo = 0;
    const tocar = () => {
      const ahora = Date.now();
      if (document.hidden || ahora - ultimo < CADA_MS) return;
      ultimo = ahora;
      fuente.presenciaTocar().then(
        (r) => r.desde !== null && ref.current(r.desde),
        // No llegó (el celular recién despierta, sin red): el próximo gesto lo vuelve a intentar.
        () => (ultimo = 0),
      );
    };
    // Con la ventana de fondo (se abrió sola tras un reinicio) no cuenta: espera al foco.
    if (document.hasFocus()) tocar();
    const o = { passive: true, capture: true } as const;
    const gestos = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    for (const g of gestos) window.addEventListener(g, tocar, o);
    window.addEventListener("focus", tocar);
    return () => {
      for (const g of gestos) window.removeEventListener(g, tocar, o);
      window.removeEventListener("focus", tocar);
    };
  }, []);
}
