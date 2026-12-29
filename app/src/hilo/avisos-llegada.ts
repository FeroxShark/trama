// Cómo llega un aviso al chat (boceto A): vuela hasta el logo que trabaja, él lo agarra, reacciona y lo deja en la conversación
// como un renglón sin caja (lo dibujan Sistema.tsx y TarjetaRemitente.tsx con `marcaAviso` y `Llegada`). Sólo se anima lo que llega
// con el chat a la vista, de a un vuelo por vez: tres o más juntos son uno solo que dice cuántos (`useLlegadas`,
// avisos-llegada-logica.ts). Lo que llegó mientras no se miraba (otro aparato, de fondo, el chat cerrado) y lo que llega leyendo más
// arriba no se mueve: queda en su lugar y una sola cápsula dice cuántos son y lleva al primero (`AvisosNuevos`). Sin el logo a la
// vista, o con movimiento reducido, el renglón aparece quieto. Sólo `transform` y `opacity`, y al terminar no queda ningún reloj.
// Lo prueba `scripts/prueba-avisos-llegan.mjs`.
import { createElement, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { ArrowDown, ArrowUp, SquareTerminal, type LucideIcon } from "lucide-react";
import { t } from "../i18n";
import { fuente } from "../datos/fuente";
import { MarcaModelo } from "../ui/MarcaModelo";
import { cuantosAvisos, estaMirando, JUNTOS, queEs, repartir, turno, type Vuelo } from "./avisos-llegada-logica";
import { vistoDe } from "./estado-chat-abierto";
import { aireDeSalto } from "./scrollGuardado";
import { esAviso, type Sistema } from "./sistema-logica";
import "./avisos-llegada-estilo.css";

// ---------- quién avisa -------------------------------------------------------------------------------------------------------

/** El modelo de cada worker (por `id`) y de cada líder (por `sid`), de la lista de hilos. */
const modelos = new Map<string, string>();
const pedidos = new Set<string>();
const oyentesModelos = new Set<() => void>();
let leyendo = false;
let escuchando = false;

function anotarModelos(filas: readonly { id: string; modelo?: string | null }[]) {
  let cambio = false;
  for (const f of filas)
    if (f.modelo && modelos.get(f.id) !== f.modelo) {
      modelos.set(f.id, f.modelo);
      cambio = true;
    }
  if (cambio) for (const fn of oyentesModelos) fn();
}

/** Lee la lista una vez por tanda de desconocidos: la guardada, y si no alcanza, la de ahora. */
function leerModelos(clave: string) {
  if (leyendo || typeof window === "undefined") return;
  leyendo = true;
  const lideres = () => fuente.lideres().then((r) => anotarModelos([...r.lideres, ...(r.caidos ?? [])]));
  if (!escuchando) {
    escuchando = true;
    fuente.alCambiarLideres((r) => anotarModelos([...r.lideres, ...(r.caidos ?? [])]));
  }
  void fuente
    .hilosGuardados()
    .then((r) => r && anotarModelos(r.hilos))
    .then(() => (modelos.has(clave) ? undefined : Promise.all([fuente.hilos().then((r) => anotarModelos(r.hilos)), lideres()]).then(() => {})))
    .catch(() => {})
    .finally(() => {
      leyendo = false;
    });
}

const suscribirModelos = (fn: () => void) => {
  oyentesModelos.add(fn);
  return () => void oyentesModelos.delete(fn);
};

/** El modelo de quien avisa; `null` si no está en la lista (va el ícono genérico). */
export function useModeloDe(clave: string | undefined): string | null {
  const m = useSyncExternalStore(
    suscribirModelos,
    () => (clave ? (modelos.get(clave) ?? null) : null),
    () => null,
  );
  useEffect(() => {
    if (!clave || modelos.has(clave) || pedidos.has(clave)) return;
    pedidos.add(clave);
    leerModelos(clave);
  }, [clave]);
  return m;
}

// ---------- la marca: quién avisa, con lo que pasó colgado abajo ----------------------------------------------------------------

/** Cómo salió (o que es un mensaje): da el color de la chapa; su ícono y la palabra del renglón lo dicen sin color. */
export type ComoSalio = "ok" | "mal" | "msg" | "aviso" | "probar" | "corre" | "otro";

/** `quien`: «terminal» o el `id`/`sid` de quien avisa; `generico`: el ícono si no se sabe su modelo. */
export function MarcaAviso({ quien, n, generico, Chapa }: { quien: string | undefined; n: ComoSalio; generico: LucideIcon; Chapa?: LucideIcon }) {
  const modelo = useModeloDe(quien === "terminal" ? undefined : quien);
  const Generico = quien === "terminal" ? SquareTerminal : generico;
  return createElement(
    "span",
    { className: "av-marca", "data-av-marca": "", "aria-hidden": true },
    modelo
      ? createElement(MarcaModelo, { modelo, parte: "logo", className: "av-quien", tip: false })
      : createElement("span", { className: "av-quien", "data-generico": quien === "terminal" ? "terminal" : "" }, createElement(Generico, { strokeWidth: 1.8 })),
    Chapa ? createElement("span", { className: "av-chapa", "data-n": n }, createElement(Chapa, { strokeWidth: n === "msg" ? 2.4 : 3.6 })) : null,
  );
}

// ---------- si la persona está mirando -----------------------------------------------------------------------------------------

let gesto = Date.now();
const mirando = () => estaMirando({ visible: document.visibilityState === "visible", foco: document.hasFocus(), quieto: Date.now() - gesto });
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  const volvio = (e: Event) => {
    const estaba = mirando();
    gesto = Date.now();
    // Recién ahora mira: se vuelve a medir qué quedó a la vista.
    if (!estaba || e.type === "focus") for (const sid of sinVer.keys()) mirarPrimero(sid, true);
    // Lo que ya estaba a la vista con la cápsula puesta se da por visto recién cuando usa la conversación (o escribe).
    if (e.type === "focus" || e.type === "pointermove") return;
    const donde = e.target instanceof Element ? e.target : null;
    if (donde?.closest(".av-nuevos") || (e.type !== "keydown" && !donde?.closest(".conv-zona"))) return;
    for (const [sid, p] of [...sinVer]) if (p.aLaVista) verTodos(sid);
  };
  for (const g of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "focus"]) window.addEventListener(g, volvio, { capture: true, passive: true });
}

// ---------- qué apareció en el chat --------------------------------------------------------------------------------------------

/**
 * Un aviso que no estaba visto. `sinVer`: llegó sin que se mirara (va quieto y cuenta en la cápsula); si no, llegó a la vista:
 * `vuela` y cuántos dice (`cuantos`). `n`: cuántos avisos son este renglón; `abajo`: se estaba leyendo el final.
 */
export type DatosLlegada = { sid: string; llave: string; n: number; sinVer: boolean; vuela: boolean; cuantos: number; abajo: boolean };

const NADA: ReadonlyMap<string, DatosLlegada> = new Map();
const PEGADO = 8;

/** Los avisos de `items` que la persona no vio, por su `key`. Se decide al dibujar, antes de que la conversación cambie de alto. */
export function useLlegadas(
  sid: string,
  items: readonly { tipo: string; key: string; s?: Sistema }[],
  mensajes: readonly { i: number; ts: string | null }[],
  zona: RefObject<HTMLElement | null>,
): ReadonlyMap<string, DatosLlegada> {
  const ref = useRef<{ sid: string; desde: number; visto: number | null; vistas: Set<string> | null; llegan: Map<string, DatosLlegada> } | null>(null);
  if (!ref.current || ref.current.sid !== sid) ref.current = { sid, desde: Date.now(), visto: sid ? vistoDe(sid) : null, vistas: null, llegan: new Map() };
  const r = ref.current;
  if (!sid || !items.length) return NADA;
  const alAbrir = !r.vistas;
  const vistas = (r.vistas ??= new Set<string>());
  const vivas: { key: string; llave: string; n: number }[] = [];
  const z = zona.current;
  const abajo = !z || z.scrollHeight - z.scrollTop - z.clientHeight < PEGADO;
  for (const x of items) {
    if (vistas.has(x.key)) continue;
    vistas.add(x.key);
    if (x.tipo !== "sistema" || !x.s || !esAviso(x.s)) continue;
    const ts = mensajes.findLast((m) => `m${m.i}` === x.key)?.ts ?? null;
    const que = queEs(ts, { desde: r.desde, visto: r.visto, mirando: !alAbrir && mirando(), alAbrir });
    const llave = `${sid}:${x.key}`;
    const n = cuantosAvisos(x.s);
    if (que === "vivo") vivas.push({ key: x.key, llave, n });
    else if (que === "sinVer") r.llegan.set(x.key, { sid, llave, n, sinVer: true, vuela: false, cuantos: 0, abajo: false });
  }
  for (const { aviso, vuela, cuantos } of repartir(vivas)) r.llegan.set(aviso.key, { sid, llave: aviso.llave, n: aviso.n, sinVer: false, vuela, cuantos, abajo });
  return r.llegan;
}

// ---------- lo que falta ver: «N avisos nuevos» --------------------------------------------------------------------------------

type Falta = { n: number; llave: string; anunciar: boolean };
/** `salio`: el primero estuvo fuera de la vista (llegar a él ya es verlo); `aLaVista`: se ve desde el principio; `arriba`: quedó por encima. */
type Pendientes = { cajas: Map<Element, Falta>; primero: Element | null; salio: boolean; aLaVista: boolean; arriba: boolean; o: IntersectionObserver | null };
const sinVer = new Map<string, Pendientes>();
/** Los que ya se vieron: volver a montarlos no los vuelve a contar. */
const vistosYa = new Set<string>();
const oyentesSinVer = new Set<() => void>();
const avisarSinVer = () => {
  for (const fn of oyentesSinVer) fn();
};
const suscribirSinVer = (fn: () => void) => {
  oyentesSinVer.add(fn);
  return () => void oyentesSinVer.delete(fn);
};
const totalDe = (sid: string) => [...(sinVer.get(sid)?.cajas.values() ?? [])].reduce((a, x) => a + x.n, 0);

function verTodos(sid: string) {
  const p = sinVer.get(sid);
  if (!p) return;
  for (const x of p.cajas.values()) vistosYa.add(x.llave);
  p.o?.disconnect();
  sinVer.delete(sid);
  avisarSinVer();
}

/**
 * Sólo se vigila el primero sin ver. Si estaba fuera de la vista, la cápsula cumple cuando la persona llega a él; si ya se veía,
 * igual se muestra (es la que dice cuántos son) y se va cuando usa la conversación.
 */
function mirarPrimero(sid: string, denuevo = false) {
  const p = sinVer.get(sid);
  if (!p) return;
  let primero: Element | null = null;
  for (const c of p.cajas.keys()) if (!primero || c.compareDocumentPosition(primero) & Node.DOCUMENT_POSITION_FOLLOWING) primero = c;
  if (primero === p.primero && !denuevo) return;
  p.o?.disconnect();
  p.primero = primero;
  const zona = primero?.closest(".conv-zona");
  if (!primero || !zona) return;
  p.o = new IntersectionObserver(
    (es) => {
      const e = es.at(-1);
      if (!e) return;
      if (e.isIntersecting && p.salio && mirando()) return verTodos(sid);
      p.aLaVista = e.isIntersecting;
      if (!e.isIntersecting) p.salio = true;
      const arriba = !e.isIntersecting && !!e.rootBounds && e.boundingClientRect.bottom <= e.rootBounds.top;
      if (arriba === p.arriba) return;
      p.arriba = arriba;
      avisarSinVer();
    },
    { root: zona },
  );
  p.o.observe(primero);
}

function sacar(sid: string, caja: Element) {
  const p = sinVer.get(sid);
  if (!p?.cajas.delete(caja)) return;
  if (!p.cajas.size) {
    p.o?.disconnect();
    sinVer.delete(sid);
  } else mirarPrimero(sid);
  avisarSinVer();
}

function esperarQueSeVea(sid: string, caja: Element, falta: Falta) {
  const p = sinVer.get(sid) ?? { cajas: new Map<Element, Falta>(), primero: null, salio: false, aLaVista: false, arriba: false, o: null };
  sinVer.set(sid, p);
  p.cajas.set(caja, falta);
  mirarPrimero(sid);
  avisarSinVer();
}

const textoNuevos = (n: number) => (n === 1 ? t("av.nuevoUno") : t("av.nuevos", { n }));

/** La cápsula «N avisos nuevos», pegada al pie de la conversación: va dentro de la zona que se desplaza, sin ocupar lugar. */
export function AvisosNuevos({ sid }: { sid: string }) {
  // El signo dice para qué lado queda el primero.
  const v = useSyncExternalStore(
    suscribirSinVer,
    () => (sinVer.get(sid)?.arriba ? -totalDe(sid) : totalDe(sid)),
    () => 0,
  );
  const n = Math.abs(v);
  useEffect(() => () => verTodos(sid), [sid]);
  // El lector de pantalla lo dice una vez por tanda, con el total.
  useEffect(() => {
    const faltan = [...(sinVer.get(sid)?.cajas.values() ?? [])].filter((x) => x.anunciar);
    // En la pasada en que se registran, `n` todavía es el de antes.
    if (!faltan.length || n !== totalDe(sid) || !n) return;
    for (const x of faltan) x.anunciar = false;
    decir(textoNuevos(n));
  }, [sid, n]);
  if (!n) return null;
  return createElement(
    "div",
    { className: "av-nuevos" },
    createElement(
      "button",
      {
        type: "button",
        "data-avisos-nuevos": n,
        onClick: (e: { currentTarget: HTMLElement }) => {
          const z = e.currentTarget.closest<HTMLElement>(".conv-zona");
          const primero = sinVer.get(sid)?.primero;
          if (z && primero) z.scrollTop += primero.getBoundingClientRect().top - z.getBoundingClientRect().top - aireDeSalto(z);
          verTodos(sid);
        },
      },
      createElement(v < 0 ? ArrowUp : ArrowDown, { size: 14, strokeWidth: 2.2, "aria-hidden": true }),
      createElement("span", null, textoNuevos(n)),
    ),
  );
}

// ---------- el lector de pantalla ----------------------------------------------------------------------------------------------

let voz: HTMLElement | null = null;
/** Una sola región viva para toda la app: cada aviso que llega se dice una vez. */
function decir(texto: string) {
  if (!voz?.isConnected) {
    voz = document.createElement("div");
    voz.className = "av-oculto";
    voz.setAttribute("role", "status");
    voz.dataset.avVoz = "";
    document.body.append(voz);
  }
  const p = document.createElement("p");
  p.textContent = texto;
  // Se agrega (no se reemplaza): dos avisos seguidos se dicen los dos; quedan los últimos.
  voz.append(p);
  while (voz.childElementCount > 3) voz.firstElementChild!.remove();
}

/** Tres o más en pocos segundos se dicen una sola vez, con el total, cuando dejan de llegar. */
let porDecir = 0;
function decirJuntos(n: number) {
  window.clearTimeout(porDecir);
  porDecir = window.setTimeout(() => decir(textoNuevos(n)), 500);
}

// ---------- la llegada ---------------------------------------------------------------------------------------------------------

/** Las que ya llegaron: ni volver a montarlas las repite. */
const llegadas = new Set<string>();
const quieto = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const SUAVE = "cubic-bezier(0.22, 1, 0.36, 1)";
/** Cuánto se espera a que el logo salga a la escena (el turno recién empieza) antes de dejar el renglón quieto. */
const ESPERA_LOGO = 900;
const SIN_ESCENA = 300;
const PASO = 60;
/** Lo que dura un vuelo: mientras tanto, lo que llega no hace cola. */
const DURA = 1150;
let vuelo: Vuelo | null = null;
/** El vuelo en curso: el logo que lleva el número, y lo que se deshace si su renglón se desmonta. */
let enVuelo: { logo: HTMLElement; hecho: EnCurso } | null = null;

/** El número sobre el logo: cuántos avisos representa este vuelo. */
function contar(logo: HTMLElement, n: number, delay: number, ms: number, hecho: EnCurso) {
  const num = document.createElement("span");
  num.className = "av-llevo";
  num.textContent = String(n);
  logo.append(num);
  hecho.nodos.push(num);
  const a = num.animate(
    [{ opacity: 0, transform: "scale(0.5)" }, { opacity: 1, transform: "scale(1.25)", offset: 0.3 }, { opacity: 1, transform: "scale(1)", offset: 0.95 }, { opacity: 0, transform: "scale(1)" }],
    { duration: ms, delay, fill: "both" },
  );
  a.onfinish = () => num.remove();
  hecho.anims.push(a);
}

/** Otro aviso llegó en pleno vuelo: el número del logo lo suma. */
function sumar(n: number) {
  if (!enVuelo?.logo.isConnected || n < JUNTOS) return;
  const num = enVuelo.logo.querySelector(".av-llevo");
  if (num) num.textContent = String(n);
  else contar(enVuelo.logo, n, 0, 600, enVuelo.hecho);
}

const aLaVista = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight;
};

/** El logo que trabaja en el mismo chat que `caja`, si está afuera, desplegado y quieto en su lugar; `escena`: hay una escena. */
function buscarLogo(caja: Element): { logo: HTMLElement | null; escena: boolean; plegada: boolean } {
  let raiz: Element | null = caja.parentElement;
  while (raiz && !raiz.querySelector(".compo")) raiz = raiz.parentElement;
  const escena = raiz?.querySelector<HTMLElement>(".compo .lt") ?? null;
  const panel = escena?.closest<HTMLElement>(".lt-panel");
  const plegada = !!escena?.hasAttribute("data-plegada");
  const logo = escena && !plegada && escena.dataset.fase === "fuera" && panel?.style.overflow !== "hidden" ? escena.querySelector<HTMLElement>("[data-lt-agarra]") : null;
  return { logo: logo && aLaVista(logo) ? logo : null, escena: !!escena, plegada };
}

type Punto = { x: number; y: number; s: number };
const centro = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, ancho: r.width };
};

/** Un tramo en arco (a lo ancho y a lo alto con distinto ritmo) en un solo `transform`. */
function tramo(el: HTMLElement, a: Punto, b: Punto, ms: number, delay: number): Animation {
  const mitad = el.offsetWidth / 2;
  const suave = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
  const cuadros = Array.from({ length: 11 }, (_, k) => {
    const u = k / 10;
    const ux = suave(u);
    const uy = suave(u ** 1.5);
    return { transform: `translate(${(a.x + (b.x - a.x) * ux - mitad).toFixed(1)}px,${(a.y + (b.y - a.y) * uy - mitad).toFixed(1)}px) scale(${(a.s + (b.s - a.s) * ux).toFixed(3)})` };
  });
  return el.animate(cuadros, { duration: ms, delay, easing: "linear", fill: "both" });
}

/** [ms, x, y, giro, escalaX, escalaY] */
type Pose = [number, number?, number?, number?, number?, number?];
/** Contento salta, preocupado tiembla, atento se inclina. Desde que agarra (`t`) y durante `d`. */
const GESTO: Record<"ok" | "mal" | "msg", (t: number, d: number) => Pose[]> = {
  ok: (t, d) => [[t + d * 0.25, 0, -13, 0, 1.4], [t + d * 0.5, 0, 0, 0, 1.35, 1.15], [t + d * 0.75, 0, -6, 0, 1.3], [t + d]],
  mal: (t, d) => [[t + d * 0.25, -6, 0, -10, 1.2], [t + d * 0.45, 6, 0, 10, 1.2], [t + d * 0.65, -5, 0, -8, 1.2], [t + d * 0.82, 0, 3, 0, 1.25, 0.95], [t + d]],
  msg: (t, d) => [[t + d * 0.3, 3, -3, 22, 1.4], [t + d * 0.8, 3, -3, 22, 1.4], [t + d]],
};
const OJO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';

/** Todo lo que una llegada pone en marcha, para poder deshacerlo si el renglón se desmonta. */
type EnCurso = { anims: Animation[]; nodos: Element[]; relojes: number[] };

/** El logo agarra: hace el gesto entero y muestra en el medio la cara de lo que pasó. */
function reaccionar(logo: HTMLElement, pasos: Pose[], cara: { n: "ok" | "mal" | "msg"; desde: number; ms: number; dibujo: Element | null }, hecho: EnCurso) {
  const cuerpo = logo.querySelector<HTMLElement>(".lt-reacciona");
  if (!cuerpo) return;
  const total = pasos[pasos.length - 1][0];
  hecho.anims.push(
    cuerpo.animate(
      pasos.map(([ms, x = 0, y = 0, r = 0, sx = 1, sy = sx]) => ({ offset: ms / total, transform: `translate(${x}px,${y}px) rotate(${r}deg) scale(${sx},${sy})` })),
      { duration: total, easing: "ease-in-out" },
    ),
  );
  const el = document.createElement("span");
  el.className = "av-gesto";
  el.dataset.n = cara.n;
  el.setAttribute("aria-hidden", "true");
  if (cara.n !== "msg" && cara.dibujo) el.append(cara.dibujo.cloneNode(true));
  else el.innerHTML = OJO;
  cuerpo.append(el);
  hecho.nodos.push(el);
  const anim = el.animate(
    [{ opacity: 0, transform: "scale(0.4)" }, { opacity: 1, transform: "scale(1)", offset: 0.25 }, { opacity: 1, transform: "scale(1)", offset: 0.82 }, { opacity: 0, transform: "scale(0.7)" }],
    { duration: cara.ms, delay: cara.desde, fill: "both" },
  );
  anim.onfinish = () => el.remove();
  hecho.anims.push(anim);
}

/** La ficha que vuela: un mosaico con la misma marca que va a quedar en el renglón. */
function ficha(marca: Element, hecho: EnCurso): HTMLElement {
  const el = document.createElement("span");
  el.className = "av-ficha";
  el.setAttribute("aria-hidden", "true");
  el.append(document.createElement("i"), marca.cloneNode(true));
  document.body.append(el);
  hecho.nodos.push(el);
  return el;
}

/** El renglón aparece alrededor de la marca que acaba de aterrizar. */
function escribir(fila: Element, delay: number, hecho: EnCurso) {
  const poner = (sel: string, cuadros: Keyframe[], ms: number, mas = 0) => {
    for (const el of fila.querySelectorAll<HTMLElement>(sel)) hecho.anims.push(el.animate(cuadros, { duration: ms, delay: delay + mas, easing: SUAVE, fill: "backwards" }));
  };
  poner("[data-av-marca]", [{ opacity: 0 }, { opacity: 0 }], 1);
  poner(".av-tx", [{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "translateX(0px)" }], 170);
  poner(".av-botones, .av-flecha", [{ opacity: 0 }, { opacity: 1 }], 150, 20);
}

/**
 * La ficha entra por arriba a la derecha, el logo la sostiene a su lado y la baja al renglón. El segundo tramo se mide recién
 * al salir: la escena puede haber crecido mientras tanto y corrido la conversación.
 */
function volar(o: { zona: Element; logo: HTMLElement; marca: Element; fila: Element; i: number; entra: number; llega1: number; sale: number; aterriza: number }, hecho: EnCurso) {
  const l = centro(o.logo);
  const z = o.zona.getBoundingClientRect();
  const destino = centro(o.marca);
  const mano = { x: l.x + l.ancho / 2 + 22 + o.i * 40, y: l.y, s: o.i || o.entra ? 0.86 : 1.1 };
  const el = ficha(o.marca, hecho);
  const ida = tramo(el, { x: z.right + 20, y: l.y - 160, s: 0.6 }, mano, o.llega1 - o.entra, o.entra);
  hecho.anims.push(ida, el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 80, delay: o.entra, fill: "both" }));
  hecho.relojes.push(
    window.setTimeout(() => {
      const d = o.marca.isConnected ? centro(o.marca) : destino;
      const vuelta = tramo(el, mano, { x: d.x, y: d.y, s: 1 }, o.aterriza - o.sale, 0);
      hecho.anims.push(vuelta, el.firstElementChild!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, delay: 100, fill: "both" }));
      vuelta.onfinish = () => el.remove();
    }, o.sale),
  );
  escribir(o.fila, o.aterriza, hecho);
}

/** Lo de antes le hace lugar recién cuando el logo agarra el aviso: queda donde estaba (en pausa) hasta entonces. */
function sostener(caja: HTMLElement, px: number, hecho: EnCurso): Animation[] {
  const antes: Animation[] = [];
  for (let e = caja.previousElementSibling, n = 0; e && n < 10; e = e.previousElementSibling) {
    if (!(e instanceof HTMLElement) || !e.offsetHeight) continue;
    const a = e.animate([{ transform: `translateY(${px}px)` }, { transform: "translateY(0px)" }], { duration: 220, easing: SUAVE, fill: "backwards" });
    a.pause();
    antes.push(a);
    n++;
  }
  hecho.anims.push(...antes);
  return antes;
}

function animar(caja: HTMLElement, zona: HTMLElement, logo: HTMLElement, cuantos: number, antes: Animation[], hecho: EnCurso) {
  const filas = [...caja.querySelectorAll<HTMLElement>(".av-fila")].filter((f) => f.offsetHeight > 0);
  const marcas = filas.map((f) => f.querySelector("[data-av-marca]"));
  if (!filas.length || !marcas[0]) return false;
  const juntos = cuantos >= JUNTOS;
  const dos = !juntos && filas.length > 1;
  enVuelo = { logo, hecho };
  for (const a of antes) {
    a.effect?.updateTiming({ delay: dos ? 130 : 200 });
    a.play();
  }
  if (dos) {
    filas.forEach((fila, i) => {
      const marca = marcas[i];
      if (!marca) return;
      volar({ zona, logo, marca, fila, i, entra: i * 110, llega1: i * 110 + 290, sale: 620 + i * 55, aterriza: 920 + i * 55 }, hecho);
      contar(logo, i + 1, 280 + i * 110, i === filas.length - 1 ? 190 : 110, hecho);
    });
    const malas = filas.filter((f) => f.dataset.n === "mal").length;
    const n = malas * 2 > filas.length ? "mal" : "ok";
    const golpes: Pose[] = [[0], [260], [300, 0, 0, 0, 1.28, 0.76], [370], [410, 0, 0, 0, 1.28, 0.76], [480], ...GESTO[n](520, 320)];
    reaccionar(logo, golpes, { n, desde: 500, ms: 380, dibujo: caja.querySelector(`.av-fila[data-n="${n}"] .av-chapa svg`) }, hecho);
  } else {
    // Uno solo; si vienen tres o más, el que vuela los representa a todos y el logo dice cuántos.
    const fila = filas[0];
    const dicho = fila.dataset.n;
    const n = dicho === "ok" || dicho === "mal" ? dicho : "msg";
    volar({ zona, logo, marca: marcas[0], fila, i: 0, entra: 0, llega1: 360, sale: 680, aterriza: 950 }, hecho);
    reaccionar(logo, [[0], [320], [360, 0, 0, 0, 1.3, 0.74], [420], ...GESTO[n](420, 420)], { n, desde: 400, ms: 480, dibujo: fila.querySelector(".av-chapa svg") }, hecho);
    if (juntos) contar(logo, cuantos, 320, 800, hecho);
    for (const otra of filas.slice(1)) escribir(otra, 950, hecho);
  }
  for (const el of caja.querySelectorAll<HTMLElement>(".sis-aviso-h")) hecho.anims.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 760, fill: "backwards" }));
  for (const el of caja.querySelectorAll<HTMLElement>(".sis-aviso-pliegue")) hecho.anims.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay: 1000, fill: "backwards" }));
  return true;
}

/** Un aviso sin ver que se acaba de montar. Devuelve cómo deshacer lo que puso en marcha. */
function llegar(caja: HTMLElement, datos: DatosLlegada, texto: string): (() => void) | undefined {
  const zona = caja.closest<HTMLElement>(".conv-zona");
  if (!zona) return;
  const pendiente = () => {
    if (vistosYa.has(datos.llave)) return;
    esperarQueSeVea(datos.sid, caja, { n: datos.n, llave: datos.llave, anunciar: datos.sinVer });
    return () => sacar(datos.sid, caja);
  };
  // Ya se animó o se vio llegar en esta sesión: no vuelve a contar.
  if (llegadas.has(datos.llave)) return;
  if (datos.sinVer) return pendiente();
  llegadas.add(datos.llave);
  if (!aLaVista(zona)) return;
  // Llegó junto con otros y el que vuela habla por todos.
  if (!datos.vuela) return datos.abajo ? undefined : pendiente();
  const t0 = performance.now();
  const sigue = turno(vuelo, datos.cuantos, t0, DURA);
  vuelo = sigue.vuelo;
  if (vuelo.total >= JUNTOS) decirJuntos(vuelo.total);
  else decir(texto);
  if (!datos.abajo) return pendiente();
  if (quieto()) return;
  if (!sigue.vuela) return void sumar(vuelo.total);
  // Se baja ya (lo haría `useSeguir` antes de pintar) para saber cuánto sube lo de antes.
  const s0 = zona.scrollTop;
  zona.scrollTop = zona.scrollHeight;
  // Con otros que llegaron a la vez, lo de arriba no se sostiene: se correrían ellos.
  const corrido = datos.cuantos > datos.n ? 0 : zona.scrollTop - s0;
  const hecho: EnCurso = { anims: [], nodos: [], relojes: [] };
  const antes = corrido > 1 ? sostener(caja, corrido, hecho) : [];
  caja.dataset.llega = "espera";
  const soltar = () => delete caja.dataset.llega;
  /** Sin logo a la vista: el renglón aparece quieto en su lugar. */
  const dejarQuieto = () => {
    for (const a of antes) a.cancel();
    soltar();
  };
  const desde = performance.now();
  const probar = () => {
    const { logo, escena, plegada } = buscarLogo(caja);
    const pasado = performance.now() - desde;
    if (logo) {
      if (!animar(caja, zona, logo, datos.cuantos, antes, hecho)) dejarQuieto();
      else soltar();
    } else if (plegada || pasado >= ESPERA_LOGO || (!escena && pasado >= SIN_ESCENA)) dejarQuieto();
    else hecho.relojes.push(window.setTimeout(probar, PASO));
  };
  probar();
  return () => {
    for (const r of hecho.relojes) window.clearTimeout(r);
    for (const a of hecho.anims) a.cancel();
    for (const n of hecho.nodos) n.remove();
    // El que llegue ahora no le suma a un vuelo deshecho.
    if (enVuelo?.hecho === hecho) enVuelo = null;
    soltar();
  };
}

/** El lugar de un aviso en la conversación. `llega`: la persona no lo vio; `texto`: lo que se le dice al lector de pantalla. */
export function Llegada({ llega, texto, children }: { llega?: DatosLlegada; texto: string; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const dicho = useRef(texto);
  dicho.current = texto;
  useLayoutEffect(() => (llega && ref.current ? llegar(ref.current, llega, dicho.current) : undefined), [llega]);
  return createElement("div", { className: "av-lugar", ref }, children);
}
