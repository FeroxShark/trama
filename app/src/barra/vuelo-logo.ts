// En el celular, al tocar un chat su logo viaja de la fila al lugar del logo de adentro (la escena, LogoTrabaja.tsx) y, al volver, hace el camino
// inverso. Es una copia suelta encima de todo: no atrasa nada (el chat se abre igual) y si el destino no está a la vista en el primer cuadro no
// hay viaje. En la computadora la lista y el chat se ven a la vez: no viaja.
import { useLayoutEffect, useRef } from "react";
import { esAngosto } from "../angosto";
import { cuadrosDeViaje, ladoDeCopia, type Caja } from "./vuelo-logica";

export const VIAJE_MS = 520;
/** El logo de la escena, sólo cuando se ve (no en la caja ni volando). */
const DENTRO = '.lt:is([data-fase="fuera"], [data-fase="despide"]) .lt-actor .lt-as-caja';

const puede = () => typeof document !== "undefined" && esAngosto() && document.hasFocus() && !matchMedia("(prefers-reduced-motion: reduce)").matches;

/** La caja de un elemento a la vista, o `null`. `lado`: el suyo, o el que se le diga. */
function cajaDe(n: Element | null | undefined, lado?: number): Caja | null {
  const r = n?.getBoundingClientRect();
  if (!r || r.width <= 0 || r.bottom <= 0 || r.top >= innerHeight) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, lado: lado ?? r.width };
}

/** Cuánto le falta correrse todavía a lo que envuelve a `n` (el chat entra deslizándose): se le resta para llegar a su lugar final. */
function corrido(n: Element | null) {
  let x = 0;
  let y = 0;
  for (let p = n as HTMLElement | null; p; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.transform !== "none") {
      const m = new DOMMatrixReadOnly(s.transform);
      x += m.m41;
      y += m.m42;
    }
    if (s.translate !== "none") {
      const [tx = "0", ty = "0"] = s.translate.split(" ");
      x += tx.endsWith("%") ? (parseFloat(tx) / 100) * p.offsetWidth : parseFloat(tx);
      y += ty.endsWith("%") ? (parseFloat(ty) / 100) * p.offsetHeight : parseFloat(ty);
    }
  }
  return { x, y };
}

function volar(dibujo: Node, de: Caja, a: Caja, tapar: (HTMLElement | null)[]) {
  const n = document.createElement("span");
  n.className = "lch-vuela";
  n.setAttribute("aria-hidden", "true");
  n.style.width = n.style.height = `${ladoDeCopia(de, a)}px`;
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
  // Antes del primer cuadro sólo se marca la raíz, que tapa el logo de adentro (logo-chat.css): medirlo ahí obligaría a acomodar todo el chat
  // antes de pintarlo. Se mide y se arma la copia recién con el chat ya pintado.
  const raiz = document.documentElement;
  raiz.dataset.lchViaja = "";
  requestAnimationFrame(() =>
    setTimeout(() => {
      const dentro = document.querySelector<HTMLElement>(DENTRO);
      const falta = corrido(dentro?.closest(".lt")?.parentElement ?? null);
      // A la vista se juzga con el lugar final: mientras entra puede estar todavía fuera de la pantalla.
      const r = dentro?.getBoundingClientRect();
      const a = r && r.width > 0 ? { x: r.left + r.width / 2 - falta.x, y: r.top + r.height / 2 - falta.y, lado: r.width } : null;
      if (a && a.y > 0 && a.y < innerHeight && a.x > 0 && a.x < innerWidth) volar(copia, de, a, [dentro, hueco]);
      delete raiz.dataset.lchViaja;
    }, 0),
  );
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
