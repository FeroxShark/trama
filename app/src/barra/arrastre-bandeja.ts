// Arrastrar con la bandeja de logos de proyectos (`BandejaProyectos.tsx`), con el mismo gesto de `arrastre.ts` (botón izquierdo, mouse o lápiz, un
// umbral de unos píxeles para que un clic siga siendo un clic, Escape o soltar afuera lo cancela) y escribiendo directo en el DOM:
//  - una ficha (`data-ficha`) arrastrada entre otras dos reordena los proyectos; una línea vertical marca dónde cae. El home (`data-fijo`) y
//    «Todos» no se arrastran. Es la variante horizontal de `armarArrastre`: las fichas fluyen en filas, así que el hueco sale de la geometría
//    (`huecoEntre`, pura, en `bandeja-proyectos-logica.ts`).
//  - un chat (el elemento `data-lider` de una isla de «Calientes» o de un renglón de «Anteriores») soltado sobre una ficha se mueve a ese
//    proyecto. La ficha bajo el puntero lleva `data-destino` (anillo, y su globo dice «Mover a …»). Las filas de una carpeta (`data-mueve`)
//    las agarra `arrastre.ts`, que también apunta a las fichas.
import { fichaBajo, huecoEntre, ordenAlSoltar, destinoDeChat } from "./bandeja-proyectos-logica";

export type Opciones = {
  /** La raíz de la app: lleva `data-moviendo` mientras dura. */
  raiz: () => HTMLElement | null;
  /** La lista de chats: de ahí salen los chats que se sueltan sobre una ficha. */
  lista: () => HTMLElement | null;
  /** El proyecto en el que está hoy un chat (soltarlo sobre su propia ficha no hace nada). */
  proyectoDe: (sid: string) => string | undefined;
  /** Una ficha soltada entre otras: `junto` es el vecino y `antes` si va antes que él. */
  alReordenar: (proyecto: string, junto: string, antes: boolean) => void;
  alMoverChat: (sid: string, proyecto: string) => void;
  /** Cuándo empieza y cuándo termina un arrastre: mientras dura, la barra no reacomoda nada. */
  alArrastrar?: (si: boolean) => void;
};

const UMBRAL = 5;

export function armarArrastreBandeja(bandeja: HTMLElement, o: Opciones): () => void {
  let cortar: (() => void) | null = null;

  const fichas = () => [...bandeja.querySelectorAll<HTMLElement>("[data-ficha]")];
  const cajasFichas = () => fichas().map((el) => ({ el, proyecto: el.dataset.ficha ?? "", caja: el.getBoundingClientRect() }));

  const bajar = (e: PointerEvent) => {
    if (e.button !== 0 || e.pointerType === "touch" || !e.isPrimary || cortar) return;
    const blanco = e.target as Element | null;
    const ficha = blanco?.closest?.<HTMLElement>("[data-ficha]") ?? null;
    const lista = o.lista();
    // Un chat: el elemento `data-lider` (o la isla de «Calientes» que lo contiene, fuera de sus workers). No uno de carpeta (`data-mueve`).
    let chat: HTMLElement | null = null;
    if (!ficha && lista?.contains(blanco) && !blanco?.closest("[data-mueve]")) {
      const directo = blanco?.closest<HTMLElement>("[data-lider]") ?? null;
      const isla = blanco?.closest<HTMLElement>(".cal-isla:not(.cal-suelta)") ?? null;
      chat = directo ?? (isla && !blanco?.closest(".cal-w") ? isla.querySelector<HTMLElement>("[data-lider]") : null);
    }
    const sid = chat?.dataset.lider;
    if (ficha ? ficha.hasAttribute("data-fijo") || fichas().filter((f) => !f.hasAttribute("data-fijo")).length < 2 : !chat || !sid) return;
    const id = ficha?.dataset.ficha ?? "";
    const unidad = ficha ?? chat!;
    const linea = bandeja.querySelector<HTMLElement>(".bp-linea");

    const x0 = e.clientX;
    const y0 = e.clientY;
    let moviendo = false;
    let reorden: { junto: string; antes: boolean } | null = null;
    let aProyecto: string | null = null;
    let marcada: HTMLElement | null = null;

    const esconder = () => {
      reorden = null;
      aProyecto = null;
      linea?.removeAttribute("data-ve");
      marcada?.removeAttribute("data-destino");
      marcada = null;
    };

    // Dónde cae con el puntero en (x, y).
    const ubicar = (x: number, y: number) => {
      if (!unidad.isConnected) return terminar(false);
      const todas = cajasFichas();
      if (chat) {
        const bajo = destinoDeChat(fichaBajo(todas, x, y), o.proyectoDe(sid!));
        const el = todas.find((f) => f.proyecto === bajo)?.el ?? null;
        if (el !== marcada) {
          marcada?.removeAttribute("data-destino");
          marcada = el;
          marcada?.setAttribute("data-destino", "");
        }
        aProyecto = bajo;
        return;
      }
      // Reordenar: sólo con el puntero sobre la bandeja (o cerca); afuera cancela la línea.
      const B = bandeja.getBoundingClientRect();
      if (x < B.left - 12 || x > B.right + 12 || y < B.top - 12 || y > B.bottom + 12) return esconder();
      const sinYo = todas.filter((f) => f.el !== unidad);
      const hueco = huecoEntre(todas.map((f) => f.caja), x, y);
      const pedido = ordenAlSoltar(
        todas.map((f) => f.proyecto),
        id,
        hueco,
        new Set(todas.filter((f) => f.el.hasAttribute("data-fijo")).map((f) => f.proyecto)),
      );
      if (!pedido || !sinYo.length) return esconder();
      reorden = pedido;
      if (!linea) return;
      // La línea va pegada al vecino: antes de él, o después si es el último.
      const vecino = todas.find((f) => f.proyecto === pedido.junto)!.caja;
      const xl = pedido.antes ? vecino.left - 4 : vecino.right + 4;
      linea.style.height = `${vecino.bottom - vecino.top}px`;
      linea.style.transform = `translate(${xl - B.left - bandeja.clientLeft + bandeja.scrollLeft}px, ${vecino.top - B.top - bandeja.clientTop + bandeja.scrollTop}px)`;
      linea.setAttribute("data-ve", "");
    };

    const empezar = () => {
      moviendo = true;
      o.alArrastrar?.(true);
      try {
        (ficha ? bandeja : lista!).setPointerCapture(e.pointerId);
      } catch {
        // El puntero ya no está: se sigue por los eventos de la ventana.
      }
      o.raiz()?.setAttribute("data-moviendo", "");
      unidad.setAttribute("data-movida", "");
      window.addEventListener("keydown", tecla, true);
    };

    const mover = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!moviendo) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < UMBRAL) return;
        empezar();
      }
      ubicar(ev.clientX, ev.clientY);
    };

    const terminar = (soltado: boolean) => {
      const r = soltado && moviendo ? reorden : null;
      const a = soltado && moviendo ? aProyecto : null;
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", subir);
      window.removeEventListener("pointercancel", cancelar);
      window.removeEventListener("blur", cancelar);
      window.removeEventListener("keydown", tecla, true);
      cortar = null;
      if (moviendo) {
        o.alArrastrar?.(false);
        esconder();
        o.raiz()?.removeAttribute("data-moviendo");
        unidad.removeAttribute("data-movida");
        const capturador = ficha ? bandeja : lista;
        if (capturador?.hasPointerCapture(e.pointerId)) capturador.releasePointerCapture(e.pointerId);
        // El clic que cierra el arrastre no elige el proyecto ni abre el chat.
        const tragar = (c: MouseEvent) => {
          c.stopPropagation();
          c.preventDefault();
        };
        window.addEventListener("click", tragar, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", tragar, true), 0);
      }
      if (r) o.alReordenar(id, r.junto, r.antes);
      else if (a && sid) o.alMoverChat(sid, a);
    };
    const subir = (ev: PointerEvent) => {
      if (ev.pointerId === e.pointerId) terminar(true);
    };
    const cancelar = () => terminar(false);
    const tecla = (k: KeyboardEvent) => {
      if (k.key !== "Escape") return;
      k.preventDefault();
      k.stopImmediatePropagation();
      terminar(false);
    };

    cortar = cancelar;
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", subir);
    window.addEventListener("pointercancel", cancelar);
    window.addEventListener("blur", cancelar);
  };

  // Se escucha en la bandeja (fichas) y en la lista (chats).
  const lista = o.lista();
  bandeja.addEventListener("pointerdown", bajar);
  lista?.addEventListener("pointerdown", bajar);
  return () => {
    bandeja.removeEventListener("pointerdown", bajar);
    lista?.removeEventListener("pointerdown", bajar);
    cortar?.();
  };
}
