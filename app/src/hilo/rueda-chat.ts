// El chat en la computadora: la rueda sobre lo que flota encima (las pastillas, la tarjeta de estado, los avisos, la cola,
// los márgenes de la caja) mueve la conversación, y la barra del chat (barra-chat.css) se puede arrastrar y tocar en la pista.
// Mientras se la tiene agarrada (`seg.agarrado`) no se sigue el fondo ni se carga lo anterior.
// Lo que decide está en rueda-logica.ts; el resto lo prueba scripts/prueba-rueda-chat.mjs.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { soltarScroll } from "./scrollGuardado";
import { ANCHO_BARRA, CERCA, leToca, saltoEnPista, type Capa } from "./rueda-logica";
import { anotar, type Seguidor } from "./seguir";

/** Los avisos y menús que tapan el chat se quedan con su rueda. */
const APARTE = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"]';

/** `zona` es el `.conv-zona`; su hermana `.caja-zona` (con sus márgenes en barra-chat.css) lleva el oyente de rueda. */
export function useChatEscritorio(zona: RefObject<HTMLElement | null>, seg: Seguidor, clave: string) {
  const deQuien = useRef(clave);
  deQuien.current = clave;
  // El chat se vuelve a crear entero sin que su dueño se monte de nuevo (uno de terminal que pasa a ser de la app, `Lider.tsx`):
  // los oyentes dependen del elemento, no de la referencia, o quedan en el que ya no está.
  const [z, setZ] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setZ(zona.current));
  useEffect(() => {
    const panel = z?.parentElement;
    if (!z || !panel) return;
    // El oyente no pasivo vive sólo en `.caja-zona` (nunca en `panel`): puesto en el padre obligaba a Chromium a esperar
    // al hilo principal en cada giro sobre `.conv-zona`, trabando el scroll mientras el chat trabaja.
    const caja = panel.querySelector<HTMLElement>(":scope > .caja-zona");

    const rueda = (e: WheelEvent) => {
      const t = e.target;
      if (!(t instanceof Element) || t.closest(APARTE)) return;
      const capas: Capa[] = [];
      for (let x: Element | null = t; x && x !== panel; x = x.parentElement) {
        if (x.scrollHeight - x.clientHeight <= 1) continue;
        const desplaza = /auto|scroll/.test(getComputedStyle(x).overflowY);
        capas.push({ scrollTop: x.scrollTop, scrollHeight: x.scrollHeight, clientHeight: x.clientHeight, desplaza });
      }
      // `deltaMode` 1 son líneas y 2 páginas (algunos ratones): a píxeles.
      const paso = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? z.clientHeight : 1;
      if (leToca({ dx: e.deltaX, dy: e.deltaY, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, yaUsada: e.defaultPrevented }, capas) !== "chat") return;
      e.preventDefault();
      soltarScroll(deQuien.current);
      z.scrollBy({ top: e.deltaY * paso, behavior: "instant" });
    };
    // Un oyente nativo: los de React son pasivos y no dejan frenar el desplazamiento de otro.
    caja?.addEventListener("wheel", rueda, { passive: false });

    // Con el dedo no hay barra.
    if (window.matchMedia("(pointer: coarse)").matches) return () => caja?.removeEventListener("wheel", rueda);

    const sobreBarra = (e: PointerEvent | MouseEvent) => e.target === z && e.clientX >= z.getBoundingClientRect().right - ANCHO_BARRA;
    const cerca = (si: boolean) => z.toggleAttribute("data-cerca", si);
    const soltar = () => {
      if (!seg.agarrado) return;
      seg.agarrado = false;
      anotar(z, seg);
      // Lo anterior no se pide con la barra agarrada (cada página la devolvería arriba de todo, y el lugar saltaría):
      // al soltarla cerca del principio se pide por el `onScroll` de siempre.
      z.dispatchEvent(new Event("scroll"));
    };
    const mover = (e: PointerEvent) => {
      if (seg.agarrado && !e.buttons) soltar();
      cerca(!!seg.agarrado || e.clientX >= z.getBoundingClientRect().right - CERCA);
    };
    const salir = () => cerca(false);
    // Agarrar la barra suelta el fondo ya: mientras se la tiene, lo que llega no la mueve.
    const tomar = (e: PointerEvent) => {
      if (e.button !== 0 || !sobreBarra(e)) return;
      seg.agarrado = true;
      seg.pegado = false;
      soltarScroll(deQuien.current);
    };
    // Clic en la pista: salta ahí (la nativa avanzaría de a una pantalla).
    const saltar = (e: MouseEvent) => {
      if (e.button !== 0 || !sobreBarra(e)) return;
      const a = saltoEnPista(e.clientY - z.getBoundingClientRect().top, z);
      if (a === null) return;
      e.preventDefault();
      z.scrollTop = a;
    };
    z.addEventListener("pointerdown", tomar);
    z.addEventListener("mousedown", saltar);
    z.addEventListener("pointermove", mover);
    z.addEventListener("pointerleave", salir);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", soltar);
    window.addEventListener("blur", soltar);
    return () => {
      caja?.removeEventListener("wheel", rueda);
      z.removeEventListener("pointerdown", tomar);
      z.removeEventListener("mousedown", saltar);
      z.removeEventListener("pointermove", mover);
      z.removeEventListener("pointerleave", salir);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", soltar);
      window.removeEventListener("blur", soltar);
      seg.agarrado = false;
    };
  }, [z, seg]);
}
