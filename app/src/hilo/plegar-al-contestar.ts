// Contestar escribiendo en la caja del chat también vale (lo decide el líder, electron/preguntas-chat.ts). Con UNA sola pregunta abierta,
// al mandar, «Te necesita» se pliega a su renglón en vez de quedar encima de lo que se acaba de escribir. El plegado vive adentro de
// LogoTrabaja: acá se usa su propio botón. Con el teclado del celular abierto la bandeja ya está plegada y sin botón, y se abriría sola al
// cerrarlo (o al terminar el turno): por eso se espera a que aparezca. Si la persona toca el renglón, manda ella y no se pliega más.
import { useCallback, useEffect, useRef, type RefObject } from "react";

export function usePlegarAlContestar(raiz: RefObject<HTMLElement | null>, claves: readonly string[]): () => void {
  const soltar = useRef<(() => void) | null>(null);
  const abiertas = claves.join("\n");
  const una = claves.length === 1;
  // Otra pregunta (o ninguna): lo que se esperaba era de la anterior.
  useEffect(() => () => soltar.current?.(), [abiertas]);
  return useCallback(() => {
    soltar.current?.();
    const el = raiz.current;
    if (!una || !el) return;
    const plegar = () => {
      const boton = el.querySelector<HTMLButtonElement>(".lt-necesita .lt-nec-plegar");
      if (!boton) return;
      apagar();
      boton.click();
    };
    const tocado = (e: Event) => {
      if (e.isTrusted && (e.target as Element | null)?.closest?.("[data-lt-plegar]")) apagar();
    };
    const mirando = new MutationObserver(plegar);
    const apagar = () => {
      mirando.disconnect();
      el.removeEventListener("click", tocado, true);
      soltar.current = null;
    };
    soltar.current = apagar;
    mirando.observe(el, { subtree: true, childList: true });
    el.addEventListener("click", tocado, true);
    // Fuera del manejador que está mandando: el botón pliega en su propio turno.
    queueMicrotask(() => soltar.current === apagar && plegar());
  }, [raiz, una]);
}
