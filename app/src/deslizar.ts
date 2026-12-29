import { useEffect, useRef, type RefObject } from "react";

// Celular: la lista de chats, lo abierto (chat o panel) y Misión van lado a lado y se arrastran con el dedo. `p` dice dónde se está:
// 1 la lista entera, 0 lo abierto, −1 Misión. La lista está en (p − 1)·ancho, lo abierto en p·ancho y Misión en (p + 1)·ancho, pegados.
// Esta parte es pura (la prueba `tests/deslizar.test.ts`); el DOM va más abajo.

/** Desde acá (px de costado) el panel ya sigue al dedo, de prestado: no se le quita nada al navegador y si era scroll, vuelve. */
export const ASOMA = 4;
export const DOMINIO_ASOMA = 1.2;
/** En cuánto (ms) el panel alcanza al dedo desde que empieza a seguirlo: sin salto y, pasado eso, sin atraso. */
export const ALCANCE_MS = 90;
/** Lo que hay que mover el dedo, en horizontal, para tomar el gesto (ahí el navegador se queda sin él). */
export const UMBRAL_TOMA = 12;
/** Cuánto tiene que pesar un eje sobre el otro para decidir: en diagonal el dedo sigue su camino. */
export const DOMINIO_TOMA = 1.5;
/** Velocidad (px/ms) desde la que lo del final cuenta como un envión. */
export const VELOCIDAD_ENVION = 0.2;
/** Desde esta velocidad (px/ms) el dedo no está quieto: si va volviendo, gana la vuelta. */
export const VELOCIDAD_VUELTA = 0.08;
/** Lo que el dedo tiene que haber recorrido (px) para que la velocidad del final cuente. */
export const RECORRIDO_ENVION = 40;
/** Proporción de la pantalla que hay que recorrer, sin envión, para cambiar de lugar. */
export const UMBRAL_FINAL = 0.5;
/** Cuánto más adelante (ms, a la velocidad que trae) se mira dónde iba a quedar un dedo lento. */
export const PROYECCION_MS = 120;
/** Lo más (px) que cede un tope, por mucho que se tire. */
export const GOMA_MAX = 56;
/** Cuánto cede al empezar a tirar de un tope. */
const GOMA_BLANDURA = 0.35;
/** Ventana (ms) del final del gesto con la que se mide la velocidad. */
const VENTANA_VELOCIDAD = 80;
/** Dentro de la ventana, desde cuántos px hacia atrás es una vuelta y no el temblor de levantar el dedo. */
const VUELTA_MINIMA = 6;
/** Cuántas veces el tiempo que faltaba a esa velocidad dura el frenado. */
const FRENADO = 2.5;
export const DURACION_MIN = 110;
export const DURACION_MAX = 300;

export type Toma = "esperar" | "tomar" | "ceder";
export type Muestra = { t: number; x: number };
/** Los tres lugares: la lista (1), lo abierto (0) y Misión (−1). */
export type Lugar = -1 | 0 | 1;

/**
 * Qué hacer con un dedo que se movió (dx, dy) desde que se apoyó: tomarlo (claramente horizontal), cederlo al navegador
 * (claramente vertical: es scroll) o seguir esperando. En diagonal no se decide: el eje que se escape primero manda.
 */
export function tomarGesto(dx: number, dy: number, umbral = UMBRAL_TOMA, dominio = DOMINIO_TOMA): Toma {
  const h = Math.abs(dx);
  const v = Math.abs(dy);
  if (h >= umbral && h >= v * dominio) return "tomar";
  if (v >= umbral && v >= h * dominio) return "ceder";
  return "esperar";
}

/** Si el dedo ya se mueve lo bastante de costado como para que el panel lo acompañe (todavía sin tomar el gesto). */
export function asomaGesto(dx: number, dy: number): boolean {
  return Math.abs(dx) >= ASOMA && Math.abs(dx) >= Math.abs(dy) * DOMINIO_ASOMA;
}

/**
 * Lo que el panel todavía le debe al dedo, `ms` después de empezar a seguirlo: arranca en todo lo que el dedo ya llevaba
 * (`deuda`, así no salta) y en `ALCANCE_MS` queda en nada.
 */
export function atraso(deuda: number, ms: number): number {
  const falta = 1 - Math.min(1, Math.max(0, ms / ALCANCE_MS));
  return deuda * falta * falta || 0;
}

const goma = (px: number) => (GOMA_MAX * px) / (px + GOMA_MAX / GOMA_BLANDURA);
const sinGomaPx = (px: number) => (px * (GOMA_MAX / GOMA_BLANDURA)) / Math.max(1, GOMA_MAX - px);

/** Pasado un tope (`min` o `max`) lo que se ve cede cada vez menos. `p` y los topes van en anchos de pantalla. */
export function conGoma(p: number, ancho: number, min: number, max: number): number {
  if (ancho <= 0 || (p >= min && p <= max)) return p;
  const tope = p > max ? max : min;
  return tope + (Math.sign(p - tope) * goma(Math.abs(p - tope) * ancho)) / ancho;
}

/** La inversa de `conGoma` para agarrar en el aire lo que está pasado de −1 o de 1: dónde tendría que estar el dedo. */
export function sinGoma(p: number, ancho: number): number {
  const sobra = Math.abs(p) - 1;
  return ancho <= 0 || sobra <= 0 ? p : Math.sign(p) * (1 + sinGomaPx(sobra * ancho) / ancho);
}

/** Dónde queda (−1 a 1) con el dedo `desplazamiento` px desde `p0`. No pasa de `min` ni de `max`: los lugares a los que se puede ir. */
export function progresoLista(p0: number, desplazamiento: number, ancho: number, min = 0, max = 1): number {
  if (ancho <= 0) return p0;
  return Math.min(max, Math.max(min, p0 + desplazamiento / ancho));
}

/** Hasta dónde llega un gesto que sale de `p0`: un lugar por vez, y a los costados sólo si hay algo. */
export function alcanceGesto(p0: number, hay: { lista: boolean; mision: boolean }): { min: number; max: number } {
  return { min: p0 > 0 || !hay.mision ? Math.min(0, p0) : -1, max: p0 < 0 || !hay.lista ? Math.max(0, p0) : 1 };
}

/** Una caja que se desplaza de costado (código, tabla) se queda con el dedo mientras le quede lugar hacia ese lado. */
export function cajaSeLoQueda(caja: { scrollLeft: number; scrollWidth: number; clientWidth: number }, dx: number): boolean {
  // El dedo a la derecha lleva el contenido hacia la izquierda: necesita lugar atrás; a la izquierda, lugar adelante.
  return dx > 0 ? caja.scrollLeft > 0 : caja.scrollLeft < caja.scrollWidth - caja.clientWidth - 1;
}

/**
 * Velocidad horizontal (px/ms, con signo) de los últimos 80 ms: 0 si el dedo estuvo quieto. Con la página ocupada el navegador junta
 * varios movimientos en uno y en la ventana queda uno solo: se mide desde el anterior, que si no el envión se pierde. Si el dedo
 * dio la vuelta adentro de la ventana, cuenta sólo la vuelta.
 */
export function velocidadFinal(muestras: readonly Muestra[], fin: number): number {
  let desde = muestras.findIndex((m) => fin - m.t <= VENTANA_VELOCIDAD);
  if (desde < 0) return 0;
  if (desde === muestras.length - 1) desde = Math.max(0, desde - 1);
  const recientes = muestras.slice(desde);
  const b = recientes[recientes.length - 1];
  // El último extremo (máximo o mínimo) antes del final: ahí dio la vuelta.
  let max = 0;
  let min = 0;
  for (let i = 1; i < recientes.length - 1; i++) {
    if (recientes[i].x >= recientes[max].x) max = i;
    if (recientes[i].x <= recientes[min].x) min = i;
  }
  const giro = recientes[Math.max(max, min)];
  const a = Math.abs(b.x - giro.x) >= VUELTA_MINIMA ? giro : recientes[0];
  return b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
}

/**
 * A dónde termina un gesto que salió de `p0` y se suelta en `p`: un envión decide por su sentido (hacia afuera el costado
 * entra, hacia adentro se va), y también una vuelta lenta; si no, la mitad, mirando un poco más adelante de donde quedó.
 */
export function destinoAlSoltar(p: number, velocidad: number, ancho = 0, p0 = 0): Lugar {
  const lado = p < 0 ? -1 : 1;
  const rapidez = Math.abs(velocidad);
  const vuelve = rapidez >= VELOCIDAD_VUELTA && velocidad * (p - p0) < 0;
  let entra: boolean;
  if (rapidez >= VELOCIDAD_ENVION || vuelve) entra = velocidad * lado > 0;
  else entra = Math.abs(p + (rapidez >= VELOCIDAD_VUELTA && ancho > 0 ? (velocidad * PROYECCION_MS) / ancho : 0)) > UMBRAL_FINAL;
  return p !== 0 && entra ? lado : 0;
}

/** Cuánto dura lo que falta (110 a 300 ms): según lo que resta y, si el dedo iba rápido hacia el destino, lo que dura frenar desde ahí. */
export function duracionFinal(p: number, destino: Lugar, velocidad: number, ancho: number): number {
  const falta = Math.abs(destino - p);
  const distancia = falta * Math.max(0, ancho);
  const hacia = destino > p ? velocidad : -velocidad;
  let ms = DURACION_MIN + (DURACION_MAX - DURACION_MIN) * Math.sqrt(Math.min(1, falta));
  if (hacia > 0.05 && distancia > 0) ms = Math.min(ms, (FRENADO * distancia) / hacia);
  return Math.round(Math.min(DURACION_MAX, Math.max(DURACION_MIN, ms)));
}

/** La curva del final: arranca a la velocidad que traía el dedo (o suave si se soltó quieto) y frena al llegar. */
export function curvaFinal(p: number, destino: Lugar, velocidad: number, ancho: number, duracion: number): string {
  const cambio = (destino - p) * Math.max(0, ancho);
  if (Math.abs(cambio) < 0.5 || duracion <= 0) return "cubic-bezier(0.2, 0.8, 0.2, 1)";
  const pendiente = (velocidad * duracion) / cambio;
  const y1 = Math.min(1, Math.max(0.02, pendiente * 0.2));
  return `cubic-bezier(0.2, ${Number(y1.toFixed(3))}, 0.2, 1)`;
}

// --- DOM ---------------------------------------------------------------------------------------

function cajasHorizontales(origen: Element, limite: HTMLElement): HTMLElement[] {
  const cajas: HTMLElement[] = [];
  for (let el: Element | null = origen; el; el = el.parentElement) {
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 1) {
      const { overflowX } = getComputedStyle(el);
      if (overflowX === "auto" || overflowX === "scroll") cajas.push(el);
    }
    if (el === limite) break;
  }
  return cajas;
}

function inicioReservado(origen: Element, raiz: HTMLElement): boolean {
  if ((origen instanceof HTMLInputElement || origen instanceof HTMLTextAreaElement) && origen.selectionStart !== origen.selectionEnd) return true;
  // La raíz reserva el paneo horizontal para este gesto; los controles de adentro pueden reservarlo para el suyo.
  for (let el: Element | null = origen; el && el !== raiz; el = el.parentElement) {
    if (el.matches('input[type="range"], [role="slider"], [data-agarre], [role="separator"][aria-valuenow]')) return true;
    const accion = getComputedStyle(el).touchAction;
    if (!accion.split(" ").some((a) => ["auto", "manipulation", "pan-x", "pan-left", "pan-right"].includes(a))) return true;
  }
  return false;
}

type Opciones = {
  activo: boolean;
  /** Qué está a la vista: la lista (1), lo abierto (0) o Misión (−1). */
  lugar: Lugar;
  /** Qué chat o panel ocupa la vista. */
  vista: string | null;
  /** Pasar de lo abierto a la lista (sin función no hay gesto hacia ese lado). */
  alMostrarLista?: () => void;
  /** Pasar de la lista o de Misión a lo abierto. */
  alMostrarChat?: () => void;
  /** Pasar de lo abierto a Misión (sin función, de ese lado no hay nada). */
  alMostrarMision?: () => void;
  /** Empieza a verse un costado (`hacia`): que esté listo. Todavía puede resultar que era scroll. */
  alAsomar?: (hacia: Lugar) => void;
  /** Se tomó el gesto: que nada más reaccione al mismo dedo (el toque largo, por ejemplo). */
  alTomar?: () => void;
};

type Fase = "reposo" | "pendiente" | "arrastre" | "suelta" | "asentando";

export function useDeslizar(elemento: RefObject<HTMLElement | null>, opciones: Opciones) {
  const op = useRef(opciones);
  const revision = useRef(0);
  if (op.current.lugar !== opciones.lugar || op.current.vista !== opciones.vista) revision.current++;
  op.current = opciones;
  const { activo } = opciones;

  useEffect(() => {
    const raiz = elemento.current;
    if (!activo || !raiz) return;

    let fase: Fase = "reposo";
    let id = -1;
    let x0 = 0;
    let y0 = 0;
    /** Dónde estaba (−1 a 1) al apoyar el dedo (o al agarrarlo en pleno movimiento). */
    let p0 = 0;
    let p = 0;
    /** Lo que lleva el dedo en horizontal desde que apoyó, y lo que el panel le debe desde que empezó a seguirlo. */
    let dx = 0;
    let deuda = 0;
    let desdeSigue = 0;
    /** El panel ya acompaña al dedo (tomado o todavía de prestado). */
    let siguiendo = false;
    let seleccion = "";
    let agarrado = false;
    let destinoEnCurso: Lugar = 0;
    let revisionInicial = 0;
    let cajas: HTMLElement[] = [];
    let muestras: Muestra[] = [];
    let cuadro = 0;
    let animaciones: Animation[] = [];
    let parar: (() => void) | null = null;
    let quitarClic: (() => void) | null = null;

    const ancho = () => raiz.clientWidth;
    const lista = () => raiz.querySelector<HTMLElement>(":scope > .barra > .barra-cuerpo");
    const vistas = () => [...raiz.querySelectorAll<HTMLElement>(":scope > .hilo, :scope > .ctx-boton")];
    const mision = () => (raiz.hasAttribute("data-panel") ? null : raiz.querySelector<HTMLElement>(":scope > .cs"));
    const estadoActual = (): Lugar => op.current.lugar;
    /** Cada pieza y cuántos anchos a la derecha de lo abierto vive. */
    const piezas = (): [HTMLElement, number][] => {
      const l = lista();
      const m = mision();
      return [...(l ? [[l, -1] as [HTMLElement, number]] : []), ...vistas().map((v) => [v, 0] as [HTMLElement, number]), ...(m ? [[m, 1] as [HTMLElement, number]] : [])];
    };

    const poner = (valor: number) => {
      const w = ancho();
      for (const [n, lugar] of piezas()) n.style.transform = `translate3d(${(valor + lugar) * w}px, 0, 0)`;
      // Misión puede llegar con el gesto ya empezado: se prepara igual que las demás.
      const m = mision();
      if (m) suelta(m);
    };
    const suelta = (n: HTMLElement) => {
      if (n.style.visibility === "visible") return;
      n.style.transition = "none";
      n.style.visibility = "visible";
      n.style.willChange = "transform";
    };
    // Sin `user-select` en la raíz: se hereda y rehace el estilo de toda la conversación (350 ms por gesto en un chat largo). La selección se frena en `selectstart`.
    const preparar = () => {
      raiz.setAttribute("data-arrastre", "");
      for (const [n] of piezas()) suelta(n);
    };
    const limpiar = () => {
      raiz.removeAttribute("data-arrastre");
      for (const [n] of piezas()) {
        n.style.removeProperty("transform");
        n.style.removeProperty("transition");
        n.style.removeProperty("visibility");
        n.style.removeProperty("will-change");
      }
    };
    const frenar = () => {
      for (const a of animaciones) {
        a.onfinish = null;
        a.cancel();
      }
      animaciones = [];
      parar?.();
      parar = null;
    };
    /** Dónde está ahora, leído de lo que se ve (para agarrarlo en pleno movimiento). */
    const leerProgreso = (): number => {
      const v = vistas().find((n) => n.getClientRects().length > 0);
      const w = ancho();
      if (!v || w <= 0) return estadoActual();
      return Math.min(1, Math.max(-1, new DOMMatrix(getComputedStyle(v).transform).m41 / w));
    };
    /** Entre qué lugares se mueve este gesto. */
    // El costado que ya se ve cuenta aunque falte su función: agarrado en el aire, ya se la llamó.
    const alcance = () => alcanceGesto(p0, { lista: p0 > 0 || !!op.current.alMostrarLista, mision: p0 < 0 || !!op.current.alMostrarMision });
    /** Dónde va el panel ahora: el dedo menos lo que falta alcanzar, cediendo en los topes. */
    const calcular = () => {
      const w = ancho();
      if (w <= 0) return;
      const { min, max } = alcance();
      p = conGoma(p0 + (dx - atraso(deuda, performance.now() - desdeSigue)) / w, w, min, max);
    };
    const comoSigue = () => {
      cuadro = 0;
      calcular();
      poner(p);
      // Con el dedo quieto a mitad del alcance, se sigue dibujando hasta llegar.
      if (deuda && performance.now() - desdeSigue < ALCANCE_MS) cuadro = requestAnimationFrame(comoSigue);
    };
    /** El panel empieza a acompañar: desde donde está, debiéndole al dedo lo que ya se movió. */
    const seguir = () => {
      siguiendo = true;
      deuda = dx;
      desdeSigue = performance.now();
      op.current.alAsomar?.(p0 !== 0 ? (p0 > 0 ? 1 : -1) : dx > 0 ? 1 : -1);
      preparar();
    };

    /** Termina el movimiento en `destino` desde donde esté: con animación, o de golpe si se pidió menos movimiento. */
    const terminarEn = (destino: Lugar, velocidad: number) => {
      if (cuadro) cancelAnimationFrame(cuadro);
      cuadro = 0;
      destinoEnCurso = destino;
      fase = "suelta";
      const w = ancho();
      const duracion = duracionFinal(p, destino, velocidad, w);
      const sinAnimar = matchMedia("(prefers-reduced-motion: reduce)").matches || duracion <= 0 || p === destino;
      const asentar = () => {
        // Si se usó «Atrás» (u otra navegación) mientras terminaba el gesto, manda la vista nueva.
        if (revision.current !== revisionInicial) {
          descartar();
          return;
        }
        p = destino;
        poner(destino);
        // Lo que se dibujó con `fill: forwards` taparía al CSS cuando se quite lo puesto a mano.
        for (const a of animaciones) a.cancel();
        animaciones = [];
        asentado(destino);
      };
      if (sinAnimar) {
        asentar();
        return;
      }
      const curva = curvaFinal(p, destino, velocidad, w, duracion);
      animaciones = piezas().map(([n, lugar]) =>
        n.animate(
          [{ transform: `translate3d(${(p + lugar) * w}px, 0, 0)` }, { transform: `translate3d(${(destino + lugar) * w}px, 0, 0)` }],
          { duration: duracion, easing: curva, fill: "forwards" },
        ),
      );
      if (animaciones.length) animaciones[0].onfinish = asentar;
      else asentar();
    };

    /** Ya está en su lugar: si cambia lo que se ve, avisa; lo puesto a mano se quita cuando React ya lo dibujó (sin segundo movimiento). */
    const asentado = (destino: Lugar) => {
      if (destino === estadoActual()) {
        fase = "reposo";
        limpiar();
        return;
      }
      fase = "asentando";
      const termina = () => {
        parar?.();
        parar = null;
        if (fase !== "asentando") return;
        fase = "reposo";
        limpiar();
      };
      const mira = new MutationObserver(() => requestAnimationFrame(() => requestAnimationFrame(termina)));
      mira.observe(raiz, { attributes: true, attributeFilter: ["data-oculta", "data-panel", "data-mision"] });
      const tope = window.setTimeout(termina, 600);
      parar = () => {
        mira.disconnect();
        clearTimeout(tope);
      };
      if (destino === 1) op.current.alMostrarLista?.();
      else if (destino === -1) op.current.alMostrarMision?.();
      else op.current.alMostrarChat?.();
    };

    const tragarClic = () => {
      quitarClic?.();
      const tragar = (e: Event) => {
        e.stopPropagation();
        e.preventDefault();
      };
      window.addEventListener("click", tragar, true);
      const reloj = window.setTimeout(() => quitarClic?.(), 350);
      quitarClic = () => {
        clearTimeout(reloj);
        window.removeEventListener("click", tragar, true);
        quitarClic = null;
      };
    };

    const soltarTodo = () => {
      id = -1;
      siguiendo = false;
      cajas = [];
      muestras = [];
    };
    // Si cambió el tamaño ya no vale la geometría medida al apoyar ni la animación en píxeles.
    const descartar = () => {
      if (cuadro) cancelAnimationFrame(cuadro);
      cuadro = 0;
      if (fase === "arrastre") tragarClic();
      fase = "reposo";
      if (id !== -1 && raiz.hasPointerCapture(id)) raiz.releasePointerCapture(id);
      soltarTodo();
      frenar();
      limpiar();
    };
    const alRedimensionar = () => {
      if (fase !== "reposo") descartar();
    };
    /** El dedo nunca se llegó a tomar (un recorrido corto, o era scroll): lo que acompañó vuelve suave. */
    const devolver = () => {
      const habia = siguiendo;
      if (habia) calcular();
      fase = "reposo";
      soltarTodo();
      if (habia) terminarEn(estadoActual(), 0);
    };
    const cancelar = () => {
      if (fase === "pendiente") devolver();
      else if (fase === "arrastre") {
        tragarClic();
        const vuelve = agarrado ? destinoEnCurso : estadoActual();
        soltarTodo();
        terminarEn(vuelve, 0);
      }
    };

    const bajar = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return;
      // Un segundo dedo (zoom): lo que se llevaba vuelve a donde estaba.
      if (!e.isPrimary) {
        cancelar();
        return;
      }
      // Un toque nuevo es otro gesto, aunque se lo quede un control: no se traga su clic.
      quitarClic?.();
      if (!(e.target instanceof Element) || inicioReservado(e.target, raiz)) return;
      // Ajustes con un detalle abierto tiene su propio «atrás».
      if (raiz.querySelector("[data-detalle]")) return;
      // Con una hoja del chat arriba (la pregunta, «Cómo va») los costados quedan quietos, también desde la caja de escribir.
      if (raiz.querySelector(".hoja-cel[data-abierta]")) return;
      // Sólo mientras se mueve. Asentando ya llegó y el cambio está pedido: abrir la lista es un `history.back()`, que avisa
      // después; agarrarla ahí dejaría que ese aviso pise lo que se decida ahora.
      if (fase === "suelta" && revision.current !== revisionInicial) descartar();
      // Lo poco que se había corrido y ya está volviendo no se agarra: este dedo puede ser de scroll.
      if (fase === "suelta" && destinoEnCurso === estadoActual() && Math.abs(leerProgreso() - destinoEnCurso) * ancho() <= RECORRIDO_ENVION) descartar();
      // Lo que se abrió con un toque todavía se está deslizando por CSS: también se agarra en el aire.
      const enVuelo = fase === "reposo" && Math.abs(leerProgreso() - estadoActual()) > 0.02;
      if (enVuelo) {
        revisionInicial = revision.current;
        destinoEnCurso = estadoActual();
      }
      if (fase === "suelta" || enVuelo) {
        // Se agarra desde donde va: sin esperar al umbral.
        p = leerProgreso();
        frenar();
        fase = "reposo";
        preparar();
        poner(p);
        agarrado = true;
      } else if (fase !== "reposo") return;
      else {
        agarrado = false;
        revisionInicial = revision.current;
        p = estadoActual();
      }
      id = e.pointerId;
      x0 = e.clientX;
      y0 = e.clientY;
      p0 = sinGoma(p, ancho());
      dx = 0;
      deuda = 0;
      siguiendo = agarrado;
      cajas = cajasHorizontales(e.target, raiz);
      seleccion = String(getSelection() ?? "");
      muestras = [{ t: e.timeStamp, x: e.clientX }];
      if (agarrado) {
        fase = "arrastre";
        op.current.alAsomar?.(p < 0 ? -1 : 1);
        op.current.alTomar?.();
        raiz.setPointerCapture(e.pointerId);
      } else fase = "pendiente";
    };

    const mover = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      if (revision.current !== revisionInicial) {
        descartar();
        return;
      }
      dx = e.clientX - x0;
      const dy = e.clientY - y0;
      muestras.push({ t: e.timeStamp, x: e.clientX });
      if (muestras.length > 24) muestras.shift();
      if (fase === "pendiente") {
        const toma = tomarGesto(dx, dy);
        if (toma === "ceder") {
          devolver();
          return;
        }
        if (toma === "esperar" && !siguiendo && !asomaGesto(dx, dy)) return;
        // Mantener apretado seleccionó texto: el dedo está eligiendo hasta dónde. Y una caja de costado con lugar se lo queda.
        const eligiendo = String(getSelection() ?? "") !== seleccion;
        if (eligiendo || (!siguiendo && cajas.some((c) => cajaSeLoQueda(c, dx)))) {
          devolver();
          return;
        }
        if (!siguiendo) seguir();
        if (toma === "tomar") {
          fase = "arrastre";
          op.current.alTomar?.();
          try {
            raiz.setPointerCapture(e.pointerId);
          } catch {
            // El puntero ya terminó: el gesto se cancela solo.
          }
        }
      }
      if (!cuadro) cuadro = requestAnimationFrame(comoSigue);
    };

    const subir = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      if (fase === "pendiente") {
        devolver();
        return;
      }
      if (fase !== "arrastre") return;
      tragarClic();
      calcular();
      const w = ancho();
      const { min, max } = alcance();
      // Decide por donde está el dedo, no por lo que el panel todavía no alcanzó.
      const donde = progresoLista(p0, dx, w, min, max);
      // Un toquecito rápido no es un envión: sin un mínimo corrido, «mueve un poco y aparece la otra».
      const v = agarrado || Math.abs(dx) >= RECORRIDO_ENVION ? velocidadFinal(muestras, e.timeStamp) : 0;
      // Agarrado y sin moverlo (un toque): sigue a donde iba.
      const quieto = agarrado && Math.abs(dx) < 4 && Math.abs(e.clientY - y0) < 4;
      const destino = quieto ? destinoEnCurso : (Math.min(max, Math.max(min, destinoAlSoltar(donde, v, w, p0))) as Lugar);
      soltarTodo();
      terminarEn(destino, quieto ? 0 : v);
    };

    const cancelado = (e: PointerEvent) => {
      if (e.pointerId === id) cancelar();
    };
    const perdido = (e: PointerEvent) => {
      if (e.target === raiz) cancelado(e);
    };
    // Con el gesto tomado, el navegador no se lleva el dedo (ni selecciona texto).
    const sinScroll = (e: TouchEvent) => {
      if (fase === "arrastre" && e.cancelable) e.preventDefault();
    };
    const sinSeleccion = (e: Event) => {
      if (fase === "arrastre") e.preventDefault();
    };

    // El navegador conserva el scroll vertical y cancela el puntero si se lo queda.
    raiz.addEventListener("pointerdown", bajar, { capture: true, passive: true });
    raiz.addEventListener("pointermove", mover, { passive: true });
    raiz.addEventListener("pointerup", subir, { passive: true });
    raiz.addEventListener("pointercancel", cancelado, { passive: true });
    // El toque se captura solo en lo que se apoyó: al pasarlo a la raíz éste avisa (y burbujea). Sólo cuenta el de la raíz.
    raiz.addEventListener("lostpointercapture", perdido, { passive: true });
    raiz.addEventListener("touchmove", sinScroll, { passive: false });
    raiz.addEventListener("selectstart", sinSeleccion);
    window.addEventListener("resize", alRedimensionar);
    window.visualViewport?.addEventListener("resize", alRedimensionar);
    return () => {
      raiz.removeEventListener("pointerdown", bajar, true);
      raiz.removeEventListener("pointermove", mover);
      raiz.removeEventListener("pointerup", subir);
      raiz.removeEventListener("pointercancel", cancelado);
      raiz.removeEventListener("lostpointercapture", perdido);
      raiz.removeEventListener("touchmove", sinScroll);
      raiz.removeEventListener("selectstart", sinSeleccion);
      window.removeEventListener("resize", alRedimensionar);
      window.visualViewport?.removeEventListener("resize", alRedimensionar);
      if (fase !== "reposo") descartar();
      quitarClic?.();
    };
  }, [elemento, activo]);
}
