// En el celular, al tocar un chat su logo viaja de la fila al lugar del logo de adentro (la escena, LogoTrabaja.tsx) y, al volver, hace el camino
// inverso. Es una copia suelta encima de todo: no atrasa nada (el chat se abre igual) y si el destino no está a la vista en el primer cuadro no
// hay viaje. En la computadora la lista y el chat se ven a la vez: no viaja.
import { useLayoutEffect, useRef } from "react";
import { esAngosto } from "../angosto";

export const VIAJE_MS = 420;
/** El logo de la escena, sólo cuando se ve (no en la caja ni volando). */
const DENTRO = '.lt:is([data-fase="fuera"], [data-fase="despide"]) .lt-actor .lt-as-caja';

export type Caja = { x: number; y: number; lado: number };

/** Los cuadros del viaje: en arco y en un solo `transform` (a lo ancho se adelanta, a lo alto se demora). `lado`: el tamaño final de la copia. */
export function cuadrosDeViaje(de: Caja, a: Caja): Keyframe[] {
  const en = (px: number, py: number, pl: number) => {
    const x = de.x + (a.x - de.x) * px;
    const y = de.y + (a.y - de.y) * py;
    const lado = de.lado + (a.lado - de.lado) * pl;
    return `translate(${(x - lado / 2).toFixed(1)}px, ${(y - lado / 2).toFixed(1)}px) scale(${(lado / a.lado).toFixed(3)})`;
  };
  return [{ transform: en(0, 0, 0) }, { transform: en(0.72, 0.36, 0.5), offset: 0.5 }, { transform: en(1, 1, 1) }];
}

const puede = () => typeof document !== "undefined" && esAngosto() && document.hasFocus() && !matchMedia("(prefers-reduced-motion: reduce)").matches;

/** La caja de un elemento a la vista, o `null`. `lado`: el suyo, o el que se le diga. */
function cajaDe(n: Element | null | undefined, lado?: number): Caja | null {
  const r = n?.getBoundingClientRect();
  if (!r || r.width <= 0 || r.bottom <= 0 || r.top >= innerHeight) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, lado: lado ?? r.width };
}

function volar(dibujo: Node, de: Caja, a: Caja, tapar: (HTMLElement | null)[]) {
  const n = document.createElement("span");
  n.className = "lch-vuela";
  n.setAttribute("aria-hidden", "true");
  n.style.width = n.style.height = `${a.lado}px`;
  n.append(dibujo);
  if (typeof n.animate !== "function") return;
  document.body.append(n);
  for (const t of tapar) if (t) t.style.opacity = "0";
  const fin = () => {
    n.remove();
    for (const t of tapar) if (t) t.style.opacity = "";
  };
  n.animate(cuadrosDeViaje(de, a), { duration: VIAJE_MS, easing: "cubic-bezier(.3,0,.1,1)", fill: "both" }).onfinish = fin;
  // Por si la animación no avisa (ventana oculta): nada queda tapado.
  setTimeout(fin, VIAJE_MS + 80);
}

/** Al tocar la fila de un chat: se mide de dónde sale (antes de abrir) y en el primer cuadro, adónde llega. */
export function prepararViaje(fila: HTMLElement) {
  if (!puede()) return;
  const hueco = fila.querySelector<HTMLElement>(".lch");
  const logo = hueco?.querySelector<HTMLElement>(".lch-logo");
  const svg = logo?.querySelector("svg");
  // `offsetWidth`: el gesto lo gira y la caja girada mide de más.
  const de = svg && cajaDe(hueco, logo!.offsetWidth);
  if (!de) return;
  const copia = svg.cloneNode(true);
  requestAnimationFrame(() => {
    const dentro = document.querySelector<HTMLElement>(DENTRO);
    const a = cajaDe(dentro);
    if (a) volar(copia, de, a, [dentro, hueco]);
  });
}

/** Al volver a la lista: del logo de la escena a la fila de ese chat. */
export function useViajeDeVuelta(enLista: boolean, sid: string | null) {
  const antes = useRef(enLista);
  useLayoutEffect(() => {
    const vuelve = enLista && !antes.current;
    antes.current = enLista;
    if (!vuelve || !sid || !puede()) return;
    const dentro = document.querySelector<HTMLElement>(DENTRO);
    const de = cajaDe(dentro);
    if (!de) return;
    requestAnimationFrame(() => {
      const hueco = document.querySelector<HTMLElement>(`.lista [data-lider="${CSS.escape(sid)}"] .lch`);
      const logo = hueco?.querySelector<HTMLElement>(".lch-logo");
      const svg = logo?.querySelector("svg");
      const lista = hueco?.closest<HTMLElement>(".barra-cuerpo");
      const a = svg && cajaDe(hueco, logo!.offsetWidth);
      if (!a || !lista?.parentElement) return;
      // La lista viene entrando: su lugar final es el de ahora menos lo que todavía le falta correr.
      a.x += lista.parentElement.getBoundingClientRect().left + lista.offsetLeft - lista.getBoundingClientRect().left;
      volar(svg.cloneNode(true), de, a, [hueco]);
    });
  }, [enLista, sid]);
}
