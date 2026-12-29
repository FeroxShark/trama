// Cómo llega un aviso al chat (boceto A): vuela hasta el logo que trabaja, él lo agarra, reacciona y lo deja en la conversación
// como un renglón sin caja (lo dibujan Sistema.tsx y TarjetaRemitente.tsx con `marcaAviso` y `Llegada`). Sólo se anima lo que llega
// con el chat abierto y a la vista, una vez (`useLlegadas`). Leyendo más arriba no se mueve nada y sale «1 aviso nuevo»
// (`AvisosNuevos`). Sin el logo a la vista, o con movimiento reducido, el renglón aparece quieto. Sólo `transform` y `opacity`, y al
// terminar no queda ningún reloj. Lo prueba `scripts/prueba-avisos-llegan.mjs`.
import { createElement, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { ArrowDown, SquareTerminal, type LucideIcon } from "lucide-react";
import { t } from "../i18n";
import { fuente } from "../datos/fuente";
import { MarcaModelo } from "../ui/MarcaModelo";
import { esAviso, llegoAhora, type Sistema } from "./sistema-logica";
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

// ---------- qué llegó con el chat abierto --------------------------------------------------------------------------------------

/** Un aviso que llegó con el chat abierto; `abajo`: se estaba leyendo el final cuando llegó. */
export type DatosLlegada = { sid: string; llave: string; abajo: boolean };

const NADA: ReadonlyMap<string, DatosLlegada> = new Map();
const PEGADO = 8;

/**
 * Los avisos de `items` que aparecieron con este chat ya abierto, por su `key`. Lo que estaba al abrir (o al volver) nunca está,
 * ni lo que se escribió antes y recién se lee ahora. Se decide al dibujar, antes de que la conversación cambie de alto.
 */
export function useLlegadas(
  sid: string,
  items: readonly { tipo: string; key: string; s?: Sistema }[],
  mensajes: readonly { i: number; ts: string | null }[],
  zona: RefObject<HTMLElement | null>,
): ReadonlyMap<string, DatosLlegada> {
  const ref = useRef<{ sid: string; desde: number; vistas: Set<string> | null; llegan: Map<string, DatosLlegada> } | null>(null);
  if (!ref.current || ref.current.sid !== sid) ref.current = { sid, desde: Date.now(), vistas: null, llegan: new Map() };
  const r = ref.current;
  if (!sid || !items.length) return NADA;
  if (!r.vistas) {
    r.vistas = new Set(items.map((x) => x.key));
    return NADA;
  }
  for (const x of items) {
    if (r.vistas.has(x.key)) continue;
    r.vistas.add(x.key);
    if (x.tipo !== "sistema" || !x.s || !esAviso(x.s)) continue;
    const ts = mensajes.findLast((m) => `m${m.i}` === x.key)?.ts ?? null;
    if (!llegoAhora(ts, r.desde)) continue;
    const z = zona.current;
    r.llegan.set(x.key, { sid, llave: `${sid}:${x.key}`, abajo: !z || z.scrollHeight - z.scrollTop - z.clientHeight < PEGADO });
  }
  return r.llegan;
}

// ---------- leyendo más arriba: «1 aviso nuevo» --------------------------------------------------------------------------------

const sinVer = new Map<string, Map<Element, IntersectionObserver>>();
const oyentesSinVer = new Set<() => void>();
const avisarSinVer = () => {
  for (const fn of oyentesSinVer) fn();
};
const suscribirSinVer = (fn: () => void) => {
  oyentesSinVer.add(fn);
  return () => void oyentesSinVer.delete(fn);
};

function verTodos(sid: string) {
  const m = sinVer.get(sid);
  if (!m) return;
  for (const o of m.values()) o.disconnect();
  sinVer.delete(sid);
  avisarSinVer();
}

function sacar(sid: string, caja: Element) {
  const m = sinVer.get(sid);
  const o = m?.get(caja);
  if (!m || !o) return;
  o.disconnect();
  m.delete(caja);
  if (!m.size) sinVer.delete(sid);
  avisarSinVer();
}

function esperarQueSeVea(sid: string, caja: Element, zona: Element) {
  const o = new IntersectionObserver(
    (es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      if (zona.scrollHeight - zona.scrollTop - zona.clientHeight < PEGADO) verTodos(sid);
      else sacar(sid, caja);
    },
    { root: zona },
  );
  const m = sinVer.get(sid) ?? new Map<Element, IntersectionObserver>();
  sinVer.set(sid, m);
  m.set(caja, o);
  o.observe(caja);
  avisarSinVer();
}

/** La cápsula «N avisos nuevos», pegada al pie de la conversación: va dentro de la zona que se desplaza, sin ocupar lugar. */
export function AvisosNuevos({ sid }: { sid: string }) {
  const n = useSyncExternalStore(
    suscribirSinVer,
    () => sinVer.get(sid)?.size ?? 0,
    () => 0,
  );
  useEffect(() => () => verTodos(sid), [sid]);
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
          const z = e.currentTarget.closest(".conv-zona");
          if (z) z.scrollTop = z.scrollHeight;
          verTodos(sid);
        },
      },
      createElement(ArrowDown, { size: 14, strokeWidth: 2.2, "aria-hidden": true }),
      createElement("span", null, n === 1 ? t("av.nuevoUno") : t("av.nuevos", { n })),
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

// ---------- la llegada ---------------------------------------------------------------------------------------------------------

/** Las que ya llegaron: ni volver a montarlas las repite. */
const llegadas = new Set<string>();
const quieto = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const SUAVE = "cubic-bezier(0.22, 1, 0.36, 1)";
/** Cuánto se espera a que el logo salga a la escena (el turno recién empieza) antes de dejar el renglón quieto. */
const ESPERA_LOGO = 900;
const SIN_ESCENA = 300;
const PASO = 60;
/** Cuándo termina de usar el logo el último aviso: los que llegan juntos van uno detrás del otro. */
let libreEn = 0;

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
function volar(o: { zona: Element; logo: HTMLElement; marca: Element; fila: Element; i: number; entra: number; llega1: number; sale: number; aterriza: number; arranca: number }, hecho: EnCurso) {
  const l = centro(o.logo);
  const z = o.zona.getBoundingClientRect();
  const destino = centro(o.marca);
  const mano = { x: l.x + l.ancho / 2 + 22 + o.i * 40, y: l.y, s: o.i || o.entra ? 0.86 : 1.1 };
  const el = ficha(o.marca, hecho);
  const ida = tramo(el, { x: z.right + 20, y: l.y - 160, s: 0.6 }, mano, o.llega1 - o.entra, o.arranca + o.entra);
  hecho.anims.push(ida, el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 80, delay: o.arranca + o.entra, fill: "both" }));
  hecho.relojes.push(
    window.setTimeout(() => {
      const d = o.marca.isConnected ? centro(o.marca) : destino;
      const vuelta = tramo(el, mano, { x: d.x, y: d.y, s: 1 }, o.aterriza - o.sale, 0);
      hecho.anims.push(vuelta, el.firstElementChild!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, delay: 100, fill: "both" }));
      vuelta.onfinish = () => el.remove();
    }, o.arranca + o.sale),
  );
  escribir(o.fila, o.arranca + o.aterriza, hecho);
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

function animar(caja: HTMLElement, zona: HTMLElement, logo: HTMLElement, antes: Animation[], hecho: EnCurso) {
  const filas = [...caja.querySelectorAll<HTMLElement>(".av-fila")].filter((f) => f.offsetHeight > 0);
  const marcas = filas.map((f) => f.querySelector("[data-av-marca]"));
  if (!filas.length || !marcas[0]) return false;
  const arranca = Math.max(0, libreEn - performance.now());
  const varios = filas.length > 1;
  libreEn = performance.now() + arranca + (varios ? 1150 : 950);
  for (const a of antes) {
    a.effect?.updateTiming({ delay: arranca + (varios ? 130 : 200) });
    a.play();
  }
  if (varios) {
    const vuelan = filas.slice(0, 3);
    vuelan.forEach((fila, i) => {
      const marca = marcas[i];
      if (!marca) return;
      volar({ zona, logo, marca, fila, i, entra: i * 110, llega1: i * 110 + 290, sale: 620 + i * 55, aterriza: 920 + i * 55, arranca }, hecho);
      const num = document.createElement("span");
      num.className = "av-llevo";
      num.textContent = String(i + 1);
      logo.append(num);
      hecho.nodos.push(num);
      const a = num.animate(
        [{ opacity: 0, transform: "scale(0.5)" }, { opacity: 1, transform: "scale(1.25)", offset: 0.3 }, { opacity: 1, transform: "scale(1)", offset: 0.95 }, { opacity: 0, transform: "scale(1)" }],
        { duration: i === vuelan.length - 1 ? 190 : 110, delay: arranca + 280 + i * 110, fill: "both" },
      );
      a.onfinish = () => num.remove();
      hecho.anims.push(a);
    });
    for (const fila of filas.slice(3)) escribir(fila, arranca + 920, hecho);
    const malas = filas.filter((f) => f.dataset.n === "mal").length;
    const n = malas * 2 > filas.length ? "mal" : "ok";
    const golpes: Pose[] = [[0], [arranca + 260], [arranca + 300, 0, 0, 0, 1.28, 0.76], [arranca + 370], [arranca + 410, 0, 0, 0, 1.28, 0.76], [arranca + 480], [arranca + 520, 0, 0, 0, 1.3, 0.74], ...GESTO[n](arranca + 580, 320)];
    reaccionar(logo, golpes, { n, desde: arranca + 560, ms: 380, dibujo: caja.querySelector(`.av-fila[data-n="${n}"] .av-chapa svg`) }, hecho);
    for (const el of caja.querySelectorAll<HTMLElement>(".sis-aviso-h")) hecho.anims.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: arranca + 760, fill: "backwards" }));
    for (const el of caja.querySelectorAll<HTMLElement>(".sis-aviso-pliegue")) hecho.anims.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay: arranca + 1000, fill: "backwards" }));
  } else {
    const fila = filas[0];
    const dicho = fila.dataset.n;
    const n = dicho === "ok" || dicho === "mal" ? dicho : "msg";
    volar({ zona, logo, marca: marcas[0], fila, i: 0, entra: 0, llega1: 360, sale: 680, aterriza: 950, arranca }, hecho);
    reaccionar(logo, [[0], [arranca + 320], [arranca + 360, 0, 0, 0, 1.3, 0.74], [arranca + 420], ...GESTO[n](arranca + 420, 420)], { n, desde: arranca + 400, ms: 480, dibujo: fila.querySelector(".av-chapa svg") }, hecho);
  }
  return true;
}

/** Un aviso que se acaba de montar y llegó con el chat abierto. Devuelve cómo deshacer lo que puso en marcha. */
function llegar(caja: HTMLElement, datos: DatosLlegada, texto: string): (() => void) | undefined {
  if (llegadas.has(datos.llave)) return;
  llegadas.add(datos.llave);
  const zona = caja.closest<HTMLElement>(".conv-zona");
  if (!zona || document.visibilityState !== "visible" || !aLaVista(zona)) return;
  decir(texto);
  if (!datos.abajo) {
    esperarQueSeVea(datos.sid, caja, zona);
    return () => sacar(datos.sid, caja);
  }
  if (quieto()) return;
  // Se baja ya (lo haría `useSeguir` antes de pintar) para saber cuánto sube lo de antes.
  const s0 = zona.scrollTop;
  zona.scrollTop = zona.scrollHeight;
  const corrido = zona.scrollTop - s0;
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
      if (!animar(caja, zona, logo, antes, hecho)) dejarQuieto();
      else soltar();
    } else if (plegada || pasado >= ESPERA_LOGO || (!escena && pasado >= SIN_ESCENA)) dejarQuieto();
    else hecho.relojes.push(window.setTimeout(probar, PASO));
  };
  probar();
  return () => {
    for (const r of hecho.relojes) window.clearTimeout(r);
    for (const a of hecho.anims) a.cancel();
    for (const n of hecho.nodos) n.remove();
    soltar();
  };
}

/** El lugar de un aviso en la conversación. `llega`: llegó con el chat abierto; `texto`: lo que se le dice al lector de pantalla. */
export function Llegada({ llega, texto, children }: { llega?: DatosLlegada; texto: string; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const dicho = useRef(texto);
  dicho.current = texto;
  useLayoutEffect(() => (llega && ref.current ? llegar(ref.current, llega, dicho.current) : undefined), [llega]);
  return createElement("div", { className: "av-lugar", ref }, children);
}
