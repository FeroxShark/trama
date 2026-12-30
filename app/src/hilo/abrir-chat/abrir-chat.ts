// «Se abre»: al tocar un chat de la lista, su renglón crece hasta ser el chat y su logo y su título terminan en los de la cabecera. En el
// celular, al volver con Atrás o el botón, lo mismo al revés.
//
// Nunca demora: el chat se abre igual que siempre y todo esto es una capa suelta encima (una superficie lisa, la copia del logo y la del
// título), sin copiar la conversación. Se mide una sola vez al arrancar; después sólo se mueven `transform`, `opacity` y `clip-path`.
// La capa no recibe toques, no tapa la caja de escribir, y un toque o una tecla la cortan.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { esAngosto } from "../../angosto";
import { aLaVista, agujeros, cuadros, empujes, puesto, sinCaja, unir, type Caja } from "./geometria";
import "./abrir-chat-estilos.css";

/** El renglón de un chat en la lista (la de islas, la de un renglón o la clásica). */
const FILA = ".lista button[data-lider]";
const TITULO = ".cal-tit-chat, [data-titulo], .nom";
const CHAT = "main.hilo:not(.rc-centro)";

/** Lo que se anima (o se anima ahora): una sola vez por vez. */
let enCurso: (() => void) | null = null;
/** El próximo paso a la lista va sin animar: lo trajo el dedo (o el navegador ya animó lo suyo). */
let sinVuelta: ReturnType<typeof setTimeout> | null = null;

/** El que volvió fue el dedo, deslizando: manda el gesto de siempre. */
export function volverSinAnimar() {
  if (sinVuelta) clearTimeout(sinVuelta);
  sinVuelta = setTimeout(() => (sinVuelta = null), 700);
}

const puede = () => document.hasFocus() && !matchMedia("(prefers-reduced-motion: reduce)").matches && typeof document.body.animate === "function";

const caja = (n: Element): Caja => {
  const r = n.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

/** El color de fondo que se ve en `n` o en lo que lo envuelve (sin pasar de `hasta`). */
function fondoDe(n: Element | null, hasta: string): string | null {
  for (let p = n; p && !p.matches(hasta); p = p.parentElement) {
    const color = getComputedStyle(p).backgroundColor;
    if (color !== "transparent" && !/(,|\/)\s*0\)$/.test(color)) return color;
  }
  return null;
}

/** Las esquinas de lo que se ve como «el renglón»: las del botón o las de la pieza que lo envuelve. */
function esquinas(fila: HTMLElement): number {
  for (let p: Element | null = fila; p && !p.matches(".lista"); p = p.parentElement) {
    const r = parseFloat(getComputedStyle(p).borderTopLeftRadius);
    if (r) return r;
  }
  return 0;
}

/** Del renglón: dónde está, cómo se ve y lo que viaja (el logo y el título). Se mide antes de abrir. */
type Origen = { sid: string; fila: Caja; radio: number; logo: { caja: Caja; dibujo: Node } | null; titulo: { caja: Caja; letra: number } | null; nodos: HTMLElement[] };

function leerFila(fila: HTMLElement): Origen {
  const titulo = fila.querySelector<HTMLElement>(TITULO);
  const hueco = fila.querySelector<HTMLElement>(".lch-logo");
  const svg = hueco?.querySelector("svg");
  return {
    sid: fila.dataset.lider!,
    fila: caja(fila),
    radio: esquinas(fila),
    logo: hueco && svg ? { caja: caja(hueco), dibujo: svg.cloneNode(true) } : null,
    titulo: titulo ? { caja: caja(titulo), letra: parseFloat(getComputedStyle(titulo).fontSize) } : null,
    nodos: [hueco, titulo].filter((n): n is HTMLElement => !!n),
  };
}

/** Los vecinos del renglón, subiendo hasta la barra: lo que está antes va para arriba y lo que está después, para abajo. */
function vecinos(fila: HTMLElement, barra: Element) {
  const arriba: HTMLElement[] = [];
  const abajo: HTMLElement[] = [];
  for (let n: Element = fila; n !== barra && n.parentElement; n = n.parentElement) {
    for (let v = n.previousElementSibling; v; v = v.previousElementSibling) arriba.push(v as HTMLElement);
    for (let v = n.nextElementSibling; v; v = v.nextElementSibling) abajo.push(v as HTMLElement);
  }
  const seVe = (n: HTMLElement) => {
    const r = n.getBoundingClientRect();
    return r.height > 0 && r.bottom > 0 && r.top < innerHeight;
  };
  return { arriba: arriba.filter(seVe), abajo: abajo.filter(seVe) };
}

/**
 * Arma la capa y la echa a andar. `ida`: del renglón al chat. `app` queda marcada mientras dura (`data-abre`: sin las transiciones de
 * siempre, que si no se encimarían).
 */
function animar(app: HTMLElement, origen: Origen, fila: HTMLElement | null, ida: boolean) {
  enCurso?.();
  const hilo = app.querySelector<HTMLElement>(CHAT);
  if (!hilo) return app.removeAttribute("data-abre");
  const celu = esAngosto();
  const raiz = getComputedStyle(document.documentElement);
  const escrito = raiz.getPropertyValue("--t-abrir").trim();
  const dura = parseFloat(escrito) * (escrito.endsWith("ms") ? 1 : 1000) || 260;
  const curva = raiz.getPropertyValue("--curva-abrir").trim() || "ease-out";
  const anims: Animation[] = [];
  const tapados: (HTMLElement | SVGElement)[] = [];
  const nodos: HTMLElement[] = [];
  const anda = (n: Element, k: Keyframe[], que: KeyframeAnimationOptions = {}) => anims.push(n.animate(k, { duration: dura, easing: "linear", fill: "both", ...que }));
  const conCurva = { easing: curva };
  const tapar = (n: HTMLElement | SVGElement) => {
    n.style.opacity = "0";
    tapados.push(n);
  };

  app.setAttribute("data-abre", ida ? "ida" : "vuelta");
  // A la vuelta lo de siempre ya sacó el chat de la pantalla: se lo deja donde estaba hasta que termine de achicarse.
  const enSuLugar = { transform: "none", visibility: "visible" };
  if (!ida) for (const n of app.querySelectorAll(":scope > .ctx-boton, main.hilo:not(.rc-centro)")) anda(n, [enSuLugar, enSuLugar]);

  const chat = caja(hilo);
  // La caja y no su zona: lo que la acompaña arriba (una pregunta, un aviso) puede llegar después.
  const cajaEscribir = hilo.querySelector<HTMLElement>(".caja-zona .caja");
  const hasta = sinCaja(chat, cajaEscribir ? cajaEscribir.getBoundingClientRect().top : null);
  const marco = unir(origen.fila, hasta);
  const radioChat = parseFloat(getComputedStyle(hilo).borderTopLeftRadius) || 0;
  const radios = { fila: origen.radio, chat: radioChat };
  const k = cuadros(marco, origen.fila, hasta, radios, ida);
  const colorChat = fondoDe(hilo.querySelector(".conv-zona") ?? hilo, "html");
  const colorFila = fondoDe(fila, ".lista");
  const cabecera = hilo.querySelector(":scope > .migas")?.getBoundingClientRect();
  const logoCab = hilo.querySelector<SVGElement>(".migas .cab-modelo .mm-logo svg");
  const logoA = origen.logo && logoCab ? caja(logoCab) : null;
  const titCab = hilo.querySelector<HTMLElement>(".migas .ruta-tit");
  const titA = origen.titulo && titCab ? caja(titCab) : null;
  const titEstilo = titA && titCab ? getComputedStyle(titCab) : null;
  const letra = titEstilo && { fontFamily: titEstilo.fontFamily, fontSize: titEstilo.fontSize, fontWeight: titEstilo.fontWeight, fontStretch: titEstilo.fontStretch, letterSpacing: titEstilo.letterSpacing, lineHeight: titEstilo.lineHeight, color: titEstilo.color };
  const barra = celu ? app.querySelector<HTMLElement>(":scope > .barra") : null;
  const cuerpo = barra?.querySelector<HTMLElement>(":scope > .barra-cuerpo");
  const lista = barra ? caja(barra) : null;
  // Los vecinos le hacen lugar sólo a la ida: a la vuelta la lista ya se toca, y un renglón en movimiento se come el toque.
  const lados = ida && fila && cuerpo ? vecinos(fila, cuerpo) : null;

  const poner = (clase: string) => {
    const n = document.createElement("div");
    n.className = clase;
    n.setAttribute("aria-hidden", "true");
    nodos.push(n);
    return n;
  };

  const capa = poner("abrir-capa");
  Object.assign(capa.style, { left: `${marco.x}px`, top: `${marco.y}px`, width: `${marco.w}px`, height: `${marco.h}px` });
  if (colorChat) capa.style.setProperty("--abrir-chat", colorChat);
  const fondo = document.createElement("i");
  const color = document.createElement("i");
  color.className = "abrir-fila";
  if (colorFila) color.style.background = colorFila;
  // La franja de la cabecera: va pegada al borde de arriba (y de la izquierda) de lo que crece.
  const franja = document.createElement("i");
  franja.className = "abrir-franja";
  Object.assign(franja.style, { left: `${chat.x - marco.x}px`, top: `${chat.y - marco.y}px`, width: `${chat.w}px`, height: `${cabecera ? cabecera.bottom - chat.y : 0}px` });
  // El color del renglón va arriba de todo: la superficie sale con su cara.
  capa.append(fondo, franja, color);
  document.body.append(capa);
  anda(capa, k.forma, conCurva);
  anda(capa, k.vidrio);
  anda(fondo, k.fondo);
  anda(color, k.color);
  anda(franja, k.franja);
  const enLaFila = { translate: `${origen.fila.x - chat.x}px ${origen.fila.y - chat.y}px` };
  anda(franja, ida ? [enLaFila, { translate: "0px 0px" }] : [{ translate: "0px 0px" }, enLaFila], conCurva);

  /** Una copia que va del renglón (`de`, con escala `e`) a su lugar en la cabecera (`a`, sin escala), o al revés. */
  const viajar = (n: HTMLElement, de: Caja, e: number, a: Caja) => {
    Object.assign(n.style, { width: `${Math.ceil(a.w)}px`, height: `${a.h}px` });
    document.body.append(n);
    const cuadrosDe = [{ transform: puesto(de, a, e) }, { transform: puesto(a, a, 1) }];
    anda(n, ida ? cuadrosDe : cuadrosDe.reverse(), conCurva);
  };

  if (origen.logo && logoCab && logoA && logoA.w > 0) {
    const n = poner("abrir-logo");
    n.append(origen.logo.dibujo);
    viajar(n, origen.logo.caja, origen.logo.caja.h / logoA.h, logoA);
    tapar(logoCab);
  }
  if (origen.titulo && titCab && titA && letra && titA.w > 0) {
    const n = poner("abrir-titulo");
    n.textContent = titCab.textContent;
    Object.assign(n.style, letra);
    viajar(n, origen.titulo.caja, origen.titulo.letra / parseFloat(letra.fontSize), titA);
    tapar(titCab);
  }

  if (barra && cuerpo && lista) {
    // La lista de siempre, quieta en su lugar (no se desliza), delante del chat y con un agujero del tamaño de lo que crece: por ahí se
    // ve el chat. A la ida deja libre desde el primer cuadro la caja de escribir.
    const enPantalla = { transform: "none", visibility: "visible" };
    anda(cuerpo, [enPantalla, enPantalla]);
    anda(cuerpo, k.piezas);
    const libre = ida && hasta.h < chat.h ? hasta.y + hasta.h : lista.y + lista.h;
    anda(barra, agujeros(lista, origen.fila, hasta, radios, libre, ida), conCurva);
    if (lados) {
      const d = empujes(origen.fila, chat);
      for (const [grupo, y] of [[lados.arriba, d.arriba], [lados.abajo, d.abajo]] as const) for (const n of grupo) anda(n, [{ translate: "0 0" }, { translate: `0 ${y}px` }], conCurva);
    }
    for (const n of origen.nodos) tapar(n);
  }

  let reloj: ReturnType<typeof setTimeout> | null = null;
  const cortar = () => {
    if (enCurso !== cortar) return;
    enCurso = null;
    if (reloj) clearTimeout(reloj);
    for (const a of anims) a.cancel();
    for (const n of nodos) n.remove();
    for (const n of tapados) n.style.opacity = "";
    app.removeAttribute("data-abre");
    for (const e of CORTAN) removeEventListener(e, cortar, true);
    visualViewport?.removeEventListener("resize", cortar);
  };
  enCurso = cortar;
  for (const e of CORTAN) addEventListener(e, cortar, { capture: true, passive: true });
  visualViewport?.addEventListener("resize", cortar);
  // Todas duran lo mismo; el reloj cubre una ventana que dejó de dibujar.
  void anims.at(-1)?.finished.then(() => requestAnimationFrame(cortar)).catch(() => {});
  reloj = setTimeout(cortar, dura + 150);
}

const CORTAN = ["pointerdown", "keydown", "wheel", "resize"] as const;

/**
 * Escucha los toques en la lista y, cuando el chat tocado ya está dibujado (antes de pintarlo), lo anima. `sid`: el chat abierto;
 * `enLista`: en el celular, se ve la lista y no el chat; `panel`: hay un panel en el lugar del chat.
 */
export function useAbrirChat(app: RefObject<HTMLElement | null>, { sid, enLista, panel }: { sid: string | null; enLista: boolean; panel: string | null }) {
  const tocado = useRef<Origen | null>(null);
  const antes = useRef({ sid, enLista, panel });

  useEffect(() => {
    const el = app.current;
    if (!el) return;
    const tomar = (e: MouseEvent) => {
      // Sólo un toque o un clic (`detail`): con el teclado, un aviso o el buscador se abre como siempre.
      if (!e.detail || e.button || e.ctrlKey || e.metaKey || e.shiftKey || !puede()) return;
      const fila = (e.target as Element).closest<HTMLElement>(FILA);
      if (!fila) return;
      tocado.current = leerFila(fila);
      // El chat se abre dentro de este mismo toque: si no se abrió, lo medido no vale para otra cosa.
      setTimeout(() => (tocado.current = null), 0);
    };
    // El navegador que ya mostró su propia animación al ir atrás (iPhone) no recibe otra encima.
    const atras = (e: PopStateEvent) => {
      if ((e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition) volverSinAnimar();
    };
    el.addEventListener("click", tomar, true);
    addEventListener("popstate", atras, true);
    return () => {
      el.removeEventListener("click", tomar, true);
      removeEventListener("popstate", atras, true);
      enCurso?.();
    };
  }, [app]);

  useLayoutEffect(() => {
    const a = antes.current;
    if (a.sid === sid && a.enLista === enLista && a.panel === panel) return;
    antes.current = { sid, enLista, panel };
    const origen = tocado.current;
    tocado.current = null;
    const raiz = app.current;
    if (!raiz) return;
    const filaDe = (id: string) => raiz.querySelector<HTMLElement>(`.lista button[data-lider="${CSS.escape(id)}"]`);
    if (origen && !enLista && !panel && origen.sid === sid) return animar(raiz, origen, filaDe(sid), true);
    enCurso?.();
    const delDedo = sinVuelta !== null;
    if (enLista && !a.enLista) {
      if (sinVuelta) clearTimeout(sinVuelta);
      sinVuelta = null;
    }
    if (!enLista || a.enLista || a.panel || !sid || delDedo || !puede()) return;
    const fila = filaDe(sid);
    const lista = fila?.closest(".lista");
    // Sin su renglón a la vista se vuelve como siempre.
    if (!fila || !lista || !aLaVista(caja(fila), caja(lista))) return;
    // La lista viene entrando: se la para en su lugar antes de medir adónde llega.
    raiz.setAttribute("data-abre", "vuelta");
    animar(raiz, leerFila(fila), fila, false);
  }, [app, sid, enLista, panel]);
}
