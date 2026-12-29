// Los filos del chat en el celular: el borde de la lista asoma a la izquierda y el de Misión a la derecha, con una agarradera. Viven adentro
// de `.hilo`: se corren con el chat pegados al costado que entra, y la hoja de una pregunta los tapa. El arrastre es `useDeslizar`
// (src/deslizar.ts) y arranca en cualquier parte de la conversación, no en el borde, que en Android es del Atrás.
// No se quedan con el dedo (`pointer-events: none`): lo que está debajo se sigue desplazando y tocando. El toque lo mira la vista entera.
import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { filoTocado } from "../filos-logica";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import "./filos-celular.css";

/** La flecha sin el aire de los costados, para que entre en la pestaña sin achicar el trazo. */
const FLECHA = "3.6 3.6 16.8 16.8";
const TOCABLE = "a, button, input, textarea, select, summary, label, img, video, [role='button'], [contenteditable='true']";

export function Filos({ alLista, alMision }: { alLista: () => void; /** Sin función no hay Misión de este chat, y no asoma. */ alMision?: () => void }) {
  useIdioma();
  const uno = useRef<HTMLButtonElement>(null);
  const ir = useRef({ alLista, alMision });
  ir.current = { alLista, alMision };
  useEffect(() => {
    const hilo = uno.current?.closest<HTMLElement>(".hilo");
    if (!hilo) return;
    const toque = (e: MouseEvent) => {
      const de = e.target as Element;
      const zona = hilo.querySelector(".conv-zona");
      const enZona = !!zona && (zona.contains(de) || !!de.closest(".ray-tira"));
      if (e.defaultPrevented || !enZona || de.closest(TOCABLE) || !getSelection()?.isCollapsed) return;
      const r = zona.getBoundingClientRect();
      const cual = filoTocado(e.clientX, e.clientY, { izq: r.left, der: r.right, arriba: r.top, abajo: r.bottom }, { conBarraDerecha: !!hilo.querySelector(".ray[data-movil]") });
      if (cual === "lista") ir.current.alLista();
      else if (cual === "mision") ir.current.alMision?.();
    };
    hilo.addEventListener("click", toque);
    return () => hilo.removeEventListener("click", toque);
  }, []);
  return (
    <>
      <button ref={uno} type="button" className="filo" data-lado="lista" aria-label={t("filo.lista")} onClick={alLista}>
        <i>
          <ChevronRight viewBox={FLECHA} strokeWidth={2.6} aria-hidden="true" />
        </i>
      </button>
      {alMision ? (
        <button type="button" className="filo" data-lado="mision" aria-label={t("filo.mision")} onClick={alMision}>
          <i>
            <ChevronLeft viewBox={FLECHA} strokeWidth={2.6} aria-hidden="true" />
          </i>
        </button>
      ) : null}
    </>
  );
}
