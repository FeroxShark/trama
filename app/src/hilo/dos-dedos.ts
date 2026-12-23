// El pellizco de los visores de imágenes: dos dedos sobre `el` dan cuánto se separaron y cómo se corrió su punto medio. Con `puedeCorrer`,
// un solo dedo también corre (factor 1). Las cuentas, en `pellizco` (visor-zoom.ts).
import { useEffect, useRef, type RefObject } from "react";

type Punto = { x: number; y: number };
type Gesto = {
  empezar: () => void;
  mover: (factor: number, antes: Punto, ahora: Punto) => void;
  puedeCorrer?: () => boolean;
};

export function useDosDedos(el: RefObject<HTMLElement | null>, gesto: Gesto) {
  const ref = useRef(gesto);
  ref.current = gesto;
  useEffect(() => {
    const e = el.current;
    if (!e) return;
    let ini: { centro: Punto; lejos: number; dedos: number } | null = null;
    let movio = false;
    const medir = (ts: TouchList) => {
      const a = ts[0];
      const b = ts[1] ?? a;
      return {
        centro: { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 },
        lejos: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        dedos: Math.min(2, ts.length),
      };
    };
    // Cada vez que cambia cuántos dedos hay se vuelve a partir desde ahí: levantar uno no hace saltar la foto.
    const contar = (ev: TouchEvent) => {
      const x = ev.touches;
      const sirve = x.length >= 2 || (x.length === 1 && !!ref.current.puedeCorrer?.());
      ini = sirve ? medir(x) : null;
      if (ini) ref.current.empezar();
    };
    const baja = (ev: TouchEvent) => {
      if (ev.touches.length === 1) movio = false;
      contar(ev);
    };
    const mueve = (ev: TouchEvent) => {
      if (!ini) return;
      const ahora = medir(ev.touches);
      if (ahora.dedos !== ini.dedos) return;
      if (!movio && ahora.dedos === 1 && Math.hypot(ahora.centro.x - ini.centro.x, ahora.centro.y - ini.centro.y) < 6) return;
      movio = true;
      if (ev.cancelable) ev.preventDefault();
      ref.current.mover(ahora.dedos === 2 && ini.lejos > 0 ? ahora.lejos / ini.lejos : 1, ini.centro, ahora.centro);
    };
    const suelta = (ev: TouchEvent) => {
      // Después de mover, el navegador no tiene que convertir el levantar en un toque (cerraría el visor).
      if (movio && ev.cancelable) ev.preventDefault();
      contar(ev);
    };
    e.addEventListener("touchstart", baja, { passive: true });
    e.addEventListener("touchmove", mueve, { passive: false });
    e.addEventListener("touchend", suelta, { passive: false });
    e.addEventListener("touchcancel", suelta);
    return () => {
      e.removeEventListener("touchstart", baja);
      e.removeEventListener("touchmove", mueve);
      e.removeEventListener("touchend", suelta);
      e.removeEventListener("touchcancel", suelta);
    };
  }, [el]);
}
