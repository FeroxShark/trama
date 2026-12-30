// La caja de escribir crece de golpe cuando cae un dictado (y se achica al mandarlo), y con ella salta todo lo que tiene pegado arriba.
// El bloque entero se desliza de donde estaba a donde queda: sólo `transform`, una vez por salto.
// Con la caja abajo, lo de arriba sube todo lo que creció; en un chat nuevo la caja va al medio y crece para los dos lados: sube la mitad.
import { useEffect, type RefObject } from "react";

/** Menos que esto es escribir de corrido: un renglón más no se anima. */
const SALTO_MIN = 40;

/** ¿La caja está al medio? Es lo que marca `.caja-bajo`, el aire de abajo en un chat nuevo (Lider.tsx). */
const alMedio = (bloque: HTMLElement) => !!bloque.closest(".caja-zona")?.nextElementSibling?.matches(".caja-bajo");

export function useCajaSuave(compo: RefObject<HTMLElement | null>, de: string) {
  useEffect(() => {
    const bloque = compo.current;
    const caja = bloque?.querySelector<HTMLElement>(":scope > .caja");
    if (!bloque || !caja || typeof ResizeObserver !== "function") return;
    let alto = caja.offsetHeight;
    let medio = alMedio(bloque);
    const ojo = new ResizeObserver(() => {
      const salto = caja.offsetHeight - alto;
      alto += salto;
      const antes = medio;
      medio = alMedio(bloque);
      // Al mandar el primer mensaje la caja baja del medio: ese viaje lo hace `.caja-zona` (Lider.tsx), y otro encima lo haría saltar.
      if (antes !== medio) return;
      if (Math.abs(salto) < SALTO_MIN || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      bloque.animate?.([{ transform: `translateY(${medio ? salto / 2 : salto}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(.2,.8,.2,1)" });
    });
    ojo.observe(caja);
    return () => ojo.disconnect();
  }, [compo, de]);
}
