// «De mano en mano»: las copias que viajan por encima de la ventana. Son de adorno (`aria-hidden`, sin eventos): el mensaje, la
// imagen y el paso de verdad ya están en su lugar. Sólo `transform` y `opacity`; con «reducir movimiento» o sin foco no hay viaje
// (lo decide quien llama). La lógica está en ./manos-logica.ts.
import { arco, copiaCorta, VENCE_MS } from "./manos-logica.ts";
import { cuadrosDesdeLogo, cuadrosVueloOpcion, EMERGER_MS, VUELO_OPCION_MS } from "./necesita-logica.ts";

type Envio = { texto: string | null; de: { x: number; y: number }; cuando: number };
const envios = new Map<string, Envio>();

/** La persona mandó y el mensaje entra ya en la conversación: se anota de dónde salió. No toca cómo se manda. */
export function anunciarEnvio(sid: string, texto: string, caja: Element | null): void {
  if (!caja) return;
  const r = caja.getBoundingClientRect();
  envios.set(sid, { texto: copiaCorta(texto), de: { x: r.left, y: r.top }, cuando: performance.now() });
}

/** El envío que todavía espera al logo. */
export function envioPendiente(sid: string): Envio | null {
  const e = envios.get(sid);
  if (e && performance.now() - e.cuando > VENCE_MS) envios.delete(sid);
  return envios.get(sid) ?? null;
}
export const envioTomado = (sid: string) => void envios.delete(sid);

export const centro = (n: Element | null | undefined): { x: number; y: number } | null => {
  const r = n?.getBoundingClientRect();
  return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
};

const SVG = "http://www.w3.org/2000/svg";
/** La tilde de «ya está»: la misma forma que la de los pasos. */
function tilde(): SVGElement {
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  const p = document.createElementNS(SVG, "path");
  p.setAttribute("d", "M20 6 9 17l-5-5");
  s.append(p);
  return s;
}

/** Un papel que sale de `de` (su esquina de arriba a la izquierda, o la de abajo con `apoyado`) y entra en el punto `a`. */
export function volarPapel(o: { texto: string; hecho?: boolean; clase: string; de: { x: number; y: number }; apoyado?: boolean; a: { x: number; y: number }; ms: number; alLlegar?: () => void }): void {
  const n = document.createElement("div");
  n.className = `lt-papel ${o.clase}`;
  n.setAttribute("aria-hidden", "true");
  if (o.hecho) n.append(tilde());
  const s = document.createElement("span");
  s.textContent = o.texto;
  n.append(s);
  document.body.append(n);
  if (!n.animate) return n.remove();
  const w = n.offsetWidth;
  const h = n.offsetHeight;
  const de = { x: o.de.x + w / 2, y: o.de.y + (o.apoyado ? -h / 2 : h / 2) };
  const cuadros = arco(de, o.a).map(({ x, y, u }) => ({
    transform: `translate(${Math.round(x - w / 2)}px,${Math.round(y - h / 2)}px) scale(${Math.round((1 - 0.9 * u * u) * 100) / 100})`,
    opacity: u === 1 ? 0 : u < 0.8 ? 1 : 0.7,
  }));
  const an = n.animate(cuadros, { duration: o.ms, easing: "cubic-bezier(.4,0,.2,1)", fill: "both" });
  let fue = false;
  const fin = () => {
    if (fue) return;
    fue = true;
    window.clearTimeout(red);
    n.remove();
    o.alLlegar?.();
  };
  // El reloj, por si la animación no avisa (ventana oculta).
  const red = window.setTimeout(fin, o.ms + 80);
  an.onfinish = fin;
}

/** La miniatura de esa imagen en la conversación, si está entera a la vista. */
export function miniaturaALaVista(ruta: string, tope: Element): HTMLImageElement | null {
  const zona = tope.closest(".compo")?.parentElement?.querySelector(".conv-zona") ?? document.querySelector(".conv-zona");
  if (!zona) return null;
  const z = zona.getBoundingClientRect();
  const hasta = Math.min(z.bottom, tope.getBoundingClientRect().top);
  for (const b of zona.querySelectorAll(`[data-imagen-ruta="${CSS.escape(ruta)}"] img`)) {
    const r = b.getBoundingClientRect();
    if (r.width > 0 && r.top >= z.top && r.bottom <= hasta) return b as HTMLImageElement;
  }
  return null;
}

/** La imagen que está mirando llega a su marco: desde su miniatura, si se ve, o desde la mano del logo. */
export function traerImagen(marco: HTMLElement, mini: HTMLImageElement | null, mano: { x: number; y: number } | null): void {
  const a = marco.getBoundingClientRect();
  if (!a.width || !marco.animate) return;
  const ms = 440;
  const easing = "cubic-bezier(.2,.8,.2,1)";
  if (mini) {
    const de = mini.getBoundingClientRect();
    const n = document.createElement("img");
    n.src = mini.src;
    n.alt = "";
    n.className = "lt-papel lt-papel-foto";
    n.setAttribute("aria-hidden", "true");
    n.style.width = `${a.width}px`;
    n.style.height = `${a.height}px`;
    document.body.append(n);
    const an = n.animate(
      [{ transform: `translate(${de.left}px,${de.top}px) scale(${de.width / a.width},${de.height / a.height})` }, { transform: `translate(${a.left}px,${a.top}px) scale(1)` }],
      { duration: ms, easing, fill: "both" },
    );
    marco.animate([{ opacity: 0 }, { opacity: 0, offset: 0.98 }, { opacity: 1 }], { duration: ms });
    const red = window.setTimeout(() => n.remove(), ms + 80);
    an.onfinish = () => (window.clearTimeout(red), n.remove());
    return;
  }
  if (!mano) return;
  const dx = mano.x - (a.left + a.width / 2);
  const dy = mano.y - (a.top + a.height / 2);
  marco.animate(
    [{ transform: `translate(${dx}px,${dy}px) scale(.18)`, opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: "none", opacity: 1 }],
    { duration: ms, easing },
  );
}

/** El renglón del paso de ese archivo en la conversación, a la vista: el suyo o, si está junto con otros, la línea del hilo. */
export function lugarDelPaso(id: string, panel: Element): { x: number; y: number } | null {
  const zona = panel.closest(".compo")?.parentElement?.querySelector(".conv-zona") ?? document.querySelector(".conv-zona");
  if (!zona) return null;
  const z = zona.getBoundingClientRect();
  const hasta = Math.min(z.bottom, panel.getBoundingClientRect().top);
  const suyo = zona.querySelector(`.hp-paso[data-id="${CSS.escape(id)}"] .hp-nudo`);
  const otros = [...zona.querySelectorAll(".hp-vivo .hp-nudo, .hp-paso .hp-nudo, .hp-fin .hp-nudo")].reverse();
  for (const n of suyo ? [suyo, ...otros] : otros) {
    const r = n.getBoundingClientRect();
    if (r.width > 0 && r.top >= z.top && r.bottom <= hasta) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  return null;
}

/** La tarjeta de pregunta nace desde el centro del logo (un solo `transform` y `opacity`, ambas puntas escritas). */
export function emergerDesdeLogo(el: HTMLElement, desde: { x: number; y: number }, ms = EMERGER_MS): Animation | null {
  if (!el.animate) return null;
  const a = el.getBoundingClientRect();
  if (!a.width || !a.height) return null;
  // Con `transform-origin: 0 0` (necesita.css), la esquina superior izquierda arranca en el logo y nunca se recorta afuera.
  const dx = desde.x - a.left;
  const dy = desde.y - a.top;
  return el.animate(cuadrosDesdeLogo(dx, dy, 0.25), { duration: ms, easing: "linear", fill: "backwards" });
}

/**
 * Una copia chica de la opción (o respuesta escrita), con su foto si la tiene, vuela en arco hasta el logo y lo acusa al llegar.
 * Es sólo de adorno: la respuesta de verdad se manda en el mismo instante, sin esperar este viaje.
 */
export function volarOpcionAlLogo(o: {
  texto: string;
  fotoSrc?: string | null;
  de: { x: number; y: number };
  a: { x: number; y: number };
  ms?: number;
  alLlegar?: () => void;
}): void {
  const n = document.createElement("div");
  n.className = "lt-papel lt-papel-opcion";
  n.setAttribute("aria-hidden", "true");
  if (o.fotoSrc) {
    n.dataset.conFoto = "";
    const img = document.createElement("img");
    img.className = "lt-papel-mini";
    img.src = o.fotoSrc;
    img.alt = "";
    n.append(img);
  }
  const s = document.createElement("span");
  s.textContent = o.texto;
  n.append(s);
  document.body.append(n);
  if (!n.animate) return n.remove();
  const w = n.offsetWidth;
  const h = n.offsetHeight;
  const ms = o.ms ?? VUELO_OPCION_MS;
  const an = n.animate(cuadrosVueloOpcion(o.de, o.a, w, h), { duration: ms, easing: "linear", fill: "both" });
  let fue = false;
  const fin = () => {
    if (fue) return;
    fue = true;
    window.clearTimeout(red);
    n.remove();
    o.alLlegar?.();
  };
  const red = window.setTimeout(fin, ms + 80);
  an.onfinish = fin;
}

/** El logo visible de esa pieza acusa que recibió tu respuesta: un golpe corto y una onda turquesa que se apaga sola. */
export function pulsoLogoEn(compo: Element | null): void {
  if (!compo) return;
  const destino =
    compo.querySelector<HTMLElement>('.lt[data-fase="fuera"] .lt-as-caja') ??
    compo.querySelector<HTMLElement>(".lt-nec-sede") ??
    compo.querySelector<HTMLElement>(".caja .marca-modelo .mm-logo");
  if (!destino?.animate) return;
  destino.animate(
    [{ transform: "scale(1)" }, { transform: "scale(1.24)", offset: 0.4 }, { transform: "scale(1)" }],
    { duration: 280, composite: "add" },
  );
  if (typeof getComputedStyle === "function" && getComputedStyle(destino).position === "static") return;
  const onda = document.createElement("i");
  onda.className = "lt-nec-onda";
  onda.dataset.ok = "";
  onda.setAttribute("aria-hidden", "true");
  destino.append(onda);
  window.setTimeout(() => onda.remove(), 650);
}
