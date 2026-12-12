import { useEffect, type RefObject } from "react";

type Punto = { x: number; y: number };

export function direccionDeslizar(inicio: Punto, fin: Punto, duracionMs: number): "derecha" | "izquierda" | null {
  const dx = fin.x - inicio.x;
  const horizontal = Math.abs(dx);
  const vertical = Math.abs(fin.y - inicio.y);
  if (horizontal < 60 || horizontal < 2 * vertical || duracionMs >= 600) return null;
  return dx > 0 ? "derecha" : "izquierda";
}

function inicioReservado(origen: Element, limite: HTMLElement): boolean {
  if ((origen instanceof HTMLInputElement || origen instanceof HTMLTextAreaElement) && origen.selectionStart !== origen.selectionEnd) return true;

  // El dedo puede caer en el texto o en un ícono dentro de la caja que se desplaza.
  for (let el: Element | null = origen; el; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth) {
      const { overflowX } = getComputedStyle(el);
      if (overflowX === "auto" || overflowX === "scroll") return true;
    }
    if (el === limite) break;
  }
  return false;
}

type Opciones = {
  activo: boolean;
  alDerecha?: () => void;
  alIzquierda?: () => void;
};

export function useDeslizar(elemento: RefObject<HTMLElement | null>, { alDerecha, alIzquierda, activo }: Opciones) {
  useEffect(() => {
    const el = elemento.current;
    if (!activo || !el) return;

    let inicio: PointerEvent | null = null;
    const bajar = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return;
      inicio = e.isPrimary && e.target instanceof Element && !inicioReservado(e.target, el) ? e : null;
    };
    const cancelar = (e: PointerEvent) => {
      if (inicio?.pointerId === e.pointerId) inicio = null;
    };
    const subir = (e: PointerEvent) => {
      if (!inicio || inicio.pointerId !== e.pointerId) return;
      const direccion = direccionDeslizar(inicio, e, e.timeStamp - inicio.timeStamp);
      inicio = null;
      if (direccion === "derecha") alDerecha?.();
      if (direccion === "izquierda") alIzquierda?.();
    };

    // El navegador conserva el scroll vertical y cancela el puntero si se lo queda.
    el.addEventListener("pointerdown", bajar, { capture: true, passive: true });
    el.addEventListener("pointerup", subir, { passive: true });
    el.addEventListener("pointercancel", cancelar, { passive: true });
    el.addEventListener("lostpointercapture", cancelar, { passive: true });
    return () => {
      el.removeEventListener("pointerdown", bajar, true);
      el.removeEventListener("pointerup", subir);
      el.removeEventListener("pointercancel", cancelar);
      el.removeEventListener("lostpointercapture", cancelar);
    };
  }, [elemento, alDerecha, alIzquierda, activo]);
}
