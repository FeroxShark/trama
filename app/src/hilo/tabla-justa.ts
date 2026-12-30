// Una tabla con imágenes que no entra en su caja: se marca `data-justa` y el estilo (index.css, `.tabla[data-justa]`) la pasa a columnas
// iguales que achican las imágenes (`columnas`) o, si quedarían muy chicas, una celda debajo de la otra (`apilada`). En angosto se marca siempre; en la PC, sólo la que se sale: la que entra no cambia.
import { useLayoutEffect, type RefObject } from "react";
import { esAngosto } from "../angosto";

/** Lo que pide cada columna para no apilar: una imagen de 120 px y su margen. */
const COLUMNA = 138;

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
      if (imagenes().length && (esAngosto() || caja.scrollWidth > caja.clientWidth)) {
        // Primero en columnas: con la marca puesta el globo propio se ensancha, y ese ancho es el que se reparte.
        caja.dataset.justa = "columnas";
        const cabeza = caja.querySelector("thead");
        caja.toggleAttribute("data-sin-cabeza", !!caja.querySelector("tbody tr") && !cabeza?.querySelector(".img-local"));
        if (caja.clientWidth < COLUMNA * (cabeza?.querySelectorAll("th").length ?? 1)) caja.dataset.justa = "apilada";
      }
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
