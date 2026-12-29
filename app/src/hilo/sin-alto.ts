// Con el chat bajito (el panel de contexto abajo, una ventana petisa) la escena de arriba de la caja empujaba la caja de escribir afuera
// de la vista. Lo que manda es el alto que le queda al chat, no el de la ventana: abajo de este tope la escena queda en su renglón.
import { useLayoutEffect, useState, type RefObject } from "react";

/** En rem: la caja (4,5), la línea de lo que corre (3), la escena abierta (11) y unos renglones de conversación. */
export const ALTO_MINIMO_REM = 22;

export const faltaAlto = (alto: number, rem: number) => alto > 0 && alto < ALTO_MINIMO_REM * rem;

/** `de` cambia cuando el bloque de la caja se vuelve a montar (otro chat). */
export function useSinAlto(compo: RefObject<HTMLElement | null>, de: string): boolean {
  const [falta, setFalta] = useState(false);
  useLayoutEffect(() => {
    const chat = compo.current?.closest<HTMLElement>(".flujo-lugar-chat");
    if (!chat || typeof ResizeObserver !== "function") return;
    const medir = () => setFalta(faltaAlto(chat.clientHeight, parseFloat(getComputedStyle(document.documentElement).fontSize) || 16));
    medir();
    const ojo = new ResizeObserver(medir);
    ojo.observe(chat);
    return () => ojo.disconnect();
  }, [compo, de]);
  return falta;
}
