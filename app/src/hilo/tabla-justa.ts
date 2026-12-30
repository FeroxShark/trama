// Una tabla con imágenes que no entra en su caja: se marca `data-justa` y el estilo (index.css, `.tabla[data-justa]`) la pasa a columnas
// iguales que achican las imágenes, o apiladas. En angosto se marca siempre; en la PC, sólo la que se sale: la que entra no cambia.
import { useLayoutEffect, type RefObject } from "react";
import { esAngosto } from "../angosto";

export function useTablaJusta(ref: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const caja = ref.current;
    if (!caja || typeof ResizeObserver === "undefined") return;
    let visto = "";
    let cuadro = 0;
    const imagenes = () => [...caja.querySelectorAll<HTMLElement>(".img-local")];
    // Se vuelve a medir sólo si cambió lo que decide: el ancho o las imágenes (no el alto, que cambia al marcarla).
    const clave = () => `${caja.clientWidth}|${esAngosto()}|${imagenes().map((e) => e.querySelector("img")?.naturalWidth ?? e.dataset.estado).join()}`;
    const medir = () => {
      // Sin ancho está fuera de pantalla (`content-visibility`): se mide cuando aparece.
      if (!caja.clientWidth || clave() === visto) return;
      // El alto se sostiene mientras se mide sin la marca: si se achicara, el chat saltaría.
      caja.style.minHeight = `${caja.offsetHeight}px`;
      delete caja.dataset.justa;
      if (imagenes().length && (esAngosto() || caja.scrollWidth > caja.clientWidth)) caja.dataset.justa = "";
      caja.style.minHeight = "";
      visto = clave();
    };
    const luego = () => {
      cancelAnimationFrame(cuadro);
      cuadro = requestAnimationFrame(medir);
    };
    medir();
    const o = new ResizeObserver(luego);
    o.observe(caja);
    caja.addEventListener("load", luego, true);
    return () => {
      o.disconnect();
      caja.removeEventListener("load", luego, true);
      cancelAnimationFrame(cuadro);
    };
  }, [ref]);
}
