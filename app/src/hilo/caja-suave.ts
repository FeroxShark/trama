// La caja de escribir crece de golpe cuando cae un dictado (y se achica al mandarlo), y con ella salta todo lo que tiene pegado arriba.
// El bloque entero se desliza de donde estaba a donde queda: sólo `transform`, una vez por salto.
import { useEffect, type RefObject } from "react";

/** Menos que esto es escribir de corrido: un renglón más no se anima. */
const SALTO_MIN = 40;

export function useCajaSuave(compo: RefObject<HTMLElement | null>, de: string) {
  useEffect(() => {
    const bloque = compo.current;
    const caja = bloque?.querySelector<HTMLElement>(":scope > .caja");
    if (!bloque || !caja || typeof ResizeObserver !== "function") return;
    let alto = caja.offsetHeight;
    const ojo = new ResizeObserver(() => {
      const salto = caja.offsetHeight - alto;
      alto += salto;
      if (Math.abs(salto) < SALTO_MIN || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      bloque.animate?.([{ transform: `translateY(${salto}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(.2,.8,.2,1)" });
    });
    ojo.observe(caja);
    return () => ojo.disconnect();
  }, [compo, de]);
}
