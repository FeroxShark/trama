// El chat sigue su fondo mientras llega contenido (src/hilo/seguir.ts): el
// evento `scroll` de la zona dice si el usuario subió o volvió al final, y un
// ResizeObserver sobre lo de adentro la deja al fondo cada vez que crece (un
// paso nuevo, el texto que llega, una imagen que termina de cargar, el "qué
// hace" que aparece). El observer corre antes de pintar: no se ve el salto.
import { useEffect, useRef, type RefObject } from "react";
import { alScroll, seguidor, seguir, type Seguidor } from "./seguir";

export function useSeguir(zona: RefObject<HTMLElement | null>): Seguidor {
  const s = useRef<Seguidor | null>(null);
  s.current ??= seguidor();
  const seg = s.current;
  useEffect(() => {
    const z = zona.current;
    const adentro = z?.firstElementChild;
    if (!z || !adentro) return;
    // El chat puede sostener el lugar de quien lee (src/hilo/seguir.ts); en las listas de adentro no hace falta.
    if (adentro instanceof HTMLElement && adentro.classList.contains("conv"))
      seg.piso = { poner: (px) => void (adentro.style.minHeight = `${adentro.offsetHeight + px}px`), sacar: () => void (adentro.style.minHeight = "") };
    seg.anclaje = (pegado) => void (z.style.overflowAnchor = pegado ? "none" : "");
    seg.anclaje(seg.pegado);
    const mover = () => alScroll(z, seg);
    z.addEventListener("scroll", mover, { passive: true });
    const ro = new ResizeObserver(() => seguir(z, seg));
    ro.observe(adentro);
    // Si cambia el alto de la zona (la caja crece, la ventana se achica), el fondo también se corre.
    ro.observe(z);
    return () => {
      z.removeEventListener("scroll", mover);
      ro.disconnect();
      z.style.overflowAnchor = "";
    };
  }, [zona, seg]);
  return seg;
}
