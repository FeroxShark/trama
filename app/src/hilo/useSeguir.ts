// El chat sigue su fondo mientras llega contenido (src/hilo/seguir.ts): el
// evento `scroll` de la zona dice si el usuario subió o volvió al final, y un
// ResizeObserver sobre lo de adentro la deja al fondo cada vez que crece (un
// paso nuevo, el texto que llega, una imagen que termina de cargar, el "qué
// hace" que aparece). El observer corre antes de pintar: no se ve el salto.
import { useEffect, useRef, type RefObject } from "react";
import { alScroll, seguidor, seguir, type Seguidor } from "./seguir";

const TECLAS = new Set(["PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End", " "]);
const escribe = (n: EventTarget | null) => n instanceof HTMLElement && (n.isContentEditable || /^(?:TEXTAREA|INPUT|SELECT)$/.test(n.tagName));

/** Anota cuándo la persona hizo algo que puede mover el chat: así lo que lo mueve solo no se toma por ella (`recortado`, seguir.ts). */
function mirarGestos(z: HTMLElement, seg: Seguidor): () => void {
  seg.gesto = -Infinity;
  const ahora = () => void (seg.gesto = performance.now());
  const tecla = (e: KeyboardEvent) => void (TECLAS.has(e.key) && !escribe(e.target) && ahora());
  // Apretado sigue siendo un gesto (seleccionar arrastrando); con el botón del medio, en Windows, también después de soltarlo.
  const aprieta = () => void (seg.gesto = Infinity);
  const suelta = (e: PointerEvent) => void (seg.gesto === Infinity && e.button !== 1 && ahora());
  const cual = { passive: true, capture: true } as const;
  z.addEventListener("wheel", ahora, cual);
  z.addEventListener("touchmove", ahora, cual);
  z.addEventListener("pointerdown", aprieta, cual);
  window.addEventListener("pointerup", suelta, cual);
  window.addEventListener("pointercancel", suelta, cual);
  window.addEventListener("keydown", tecla, cual);
  return () => {
    z.removeEventListener("wheel", ahora, cual);
    z.removeEventListener("touchmove", ahora, cual);
    z.removeEventListener("pointerdown", aprieta, cual);
    window.removeEventListener("pointerup", suelta, cual);
    window.removeEventListener("pointercancel", suelta, cual);
    window.removeEventListener("keydown", tecla, cual);
  };
}

export function useSeguir(zona: RefObject<HTMLElement | null>): Seguidor {
  const s = useRef<Seguidor | null>(null);
  s.current ??= seguidor();
  const seg = s.current;
  useEffect(() => {
    const z = zona.current;
    const adentro = z?.firstElementChild;
    if (!z || !adentro) return;
    // El chat puede sostener el lugar de quien lee (src/hilo/seguir.ts); en las listas de adentro no hace falta.
    const chat = adentro instanceof HTMLElement && adentro.classList.contains("conv");
    if (chat)
      seg.piso = { poner: (px) => void (adentro.style.minHeight = `${adentro.offsetHeight + px}px`), sacar: () => void (adentro.style.minHeight = "") };
    seg.anclaje = (pegado) => void (z.style.overflowAnchor = pegado ? "none" : "");
    seg.anclaje(seg.pegado);
    const mover = () => alScroll(z, seg);
    z.addEventListener("scroll", mover, { passive: true });
    const ro = new ResizeObserver(() => seguir(z, seg));
    ro.observe(adentro);
    // Si cambia el alto de la zona (la caja crece, la ventana se achica), el fondo también se corre.
    ro.observe(z);
    const sinGestos = chat ? mirarGestos(z, seg) : null;
    return () => {
      sinGestos?.();
      z.removeEventListener("scroll", mover);
      ro.disconnect();
      z.style.overflowAnchor = "";
    };
  }, [zona, seg]);
  return seg;
}
