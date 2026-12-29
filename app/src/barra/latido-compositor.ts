// Lo que viaja o gira a la vista y se mueve sólo con `transform`/`translate`/`opacity`: la luz del canto de una tarjeta que corre
// (`recorre-canto`), el arco de los anillos de actividad (`gira-arco`), los aros que giran (`gira`) y la lanzadera de un worker.
// Lo mueve el compositor con una animación web (WAAPI), no el timer de src/barra/latido.ts: cada paso del timer es un cuadro
// entero del hilo principal (estilo, commit, capas, composición) y, con `--recorrido-canto` heredada, recalculaba el estilo
// de toda la tarjeta. Acá el hilo principal no hace nada entre paso y paso y la pieza va en su propia capa.
//
// Con foco la animación corre sola y no es continua: son escalones (`PASOS_COMPOSITOR_FOCO` por segundo) y entre escalón y
// escalón no cambia nada que presentar. Pero Chromium igual prepara un dibujo en cada vblank mientras haya UNA animación
// corriendo, cambie o no el valor (medido, #2440: 60 por segundo a 60 Hz y 200 a 200 Hz, igual con 84 escalones que con 1).
// Por eso a la vista SIN foco la animación queda en pausa (en pausa no pide nada) y la adelanta el timer de src/barra/latido.ts
// (`moverSinFoco`), en el mismo cuadro que lo que late y que el texto de un turno: se dibuja sólo cuando algo se movió.
// Mismo reloj siempre (el del documento, `startTime = 0`): todas las piezas van en fase aunque hayan aparecido en momentos
// distintos, y al volver el foco la animación sigue desde donde está, sin saltar.
// Oculta (`document.hidden`) Chromium no compone; con movimiento reducido no se anima nada (la pieza queda en la pose del CSS).
//
// Cada pieza se anota con su clase y avisa con `latir()` al montarse; un barrido cada medio segundo suma las nuevas y suelta las que
// ya no están o perdieron la clase (una animación sobre algo que no se ve igual pide cuadros).

import { MODO } from "../modo.ts";

/** Escalones por segundo con foco (lo que viaja o gira se ve a 60). Sin foco los pasos son los del timer (`PASOS_SIN_FOCO`, latido.ts). */
export const PASOS_COMPOSITOR_FOCO = 60;
/** En batería (si el navegador lo informa), vuelven los valores bajos de antes para cuidar autonomía. */
export const PASOS_AHORRO_FOCO = 24;
export const PASOS_AHORRO_SIN_FOCO = 10;
/** Cada cuánto se revisa qué piezas siguen y cuáles ya no (ms). */
export const BARRIDO_MS = 500;
/** Nombre de las animaciones de este archivo (la prueba de reposo las distingue de una animación CSS infinita colada). */
export const ID_ANIMACION = "latido-compositor";

const de = (clase: string) => document.getElementsByClassName(clase) as HTMLCollectionOf<HTMLElement>;
/** Mismo vaivén que antes con `--recorrido-canto`: va y vuelve por el canto sin saltar de una punta a la otra. */
const cantoDe = (p: number) => 50 - 78 * Math.cos(2 * Math.PI * p);
/** Parecida a cubic-bezier(.4,0,.2,1). */
const suave = (p: number) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);

type Pieza = {
  clase: string;
  vivas: HTMLCollectionOf<HTMLElement>;
  /** Duración de una vuelta (ms). */
  ms: number;
  /** Lo que se anima: la luz del canto es el `::after` de la tarjeta. */
  pseudo?: "::after";
  /** La pose en la fase `p` (0..1). */
  pose: (p: number) => Keyframe;
  /** Un giro parejo: con dos poses (principio y fin) alcanza, sin muestrear. */
  lineal?: boolean;
  /** Menos escalones que el resto (los gestos van cada 80 ms, como la escena del chat). */
  pasos?: number;
  /** Adentro de algo así no se mueve: la pieza está a la vista para el navegador pero no se ve. */
  salvo?: string;
};

/** Los gestos del logo de un chat en la lista (LogoChat.tsx): los mismos que en la escena del chat (escena-trabaja.css), una pieza por logo. */
const onda = (p: number) => Math.sin(2 * Math.PI * p);
const n2 = (x: number) => +x.toFixed(2);
const PASOS_GESTO = 12.5;
const gesto = (nombre: string, ms: number, pose: (p: number) => string, lineal = false): Pieza => ({
  clase: `gm-${nombre}`,
  vivas: de(`gm-${nombre}`),
  ms,
  pasos: PASOS_GESTO,
  lineal,
  pose: (p) => ({ transform: pose(p) }),
});
const GESTOS: Pieza[] = [
  gesto("piensa", 5760, (p) => `rotate(${p * 360}deg)`, true),
  gesto("corre", 1600, (p) => `rotate(${p * 360}deg)`, true),
  gesto("lee", 1600, (p) => `translateX(${n2(12 * onda(p))}%) rotate(${n2(32 * onda(p))}deg)`),
  gesto("escribe", 960, (p) => `translateY(${n2(10 * onda(p))}%) rotate(${n2(14 * onda(p))}deg)`),
  gesto("busca", 1600, (p) => `translate(${n2(16 * onda(p))}%, ${n2(10 * onda(2 * p))}%) rotate(${n2(20 * onda(p))}deg)`),
  gesto("reparte", 960, (p) => `scale(${n2(1 + 0.18 * onda(p))}) rotate(${n2(30 * Math.max(0, onda(p)))}deg)`),
];

/** El cursor de la consola en sus 15 cuadros: nueve prendido, uno a medias, cuatro apagado y uno a medias. */
const parpadeo = (i: number) => (i < 9 ? 1 : i === 9 || i === 14 ? 0.55 : 0.18);

/** El logo del botón del modelo mientras está afuera (dictado o escena de trabajo) no gira en vacío; tampoco en la escena de
 *  «Qué cambió» que está en pausa. */
const LOGO_AFUERA = '.ml[data-prestado], .barra-c[data-dic-logo] .cm-casa, .qce-e-modos:not([data-cuadro="corre"])';

const PIEZAS: Pieza[] = [
  {
    clase: "recorre-canto",
    vivas: de("recorre-canto"),
    ms: 2400,
    pseudo: "::after",
    // 1.6316: el mismo factor del CSS (`translate` en % de su propio ancho, que mide el 38 % del canto libre).
    pose: (p) => ({ translate: `${(cantoDe(p) * 1.6316).toFixed(2)}% 0` }),
  },
  { clase: "gira-arco", vivas: de("gira-arco"), ms: 1400, lineal: true, pose: (p) => ({ transform: `rotate(${p * 360}deg)` }) },
  { clase: "gira", vivas: de("gira"), ms: 5000, lineal: true, pose: (p) => ({ transform: `rotate(${p * 360}deg)` }) },
  {
    clase: "lanzadera",
    vivas: de("lanzadera"),
    ms: 2000,
    // Baja por su tramo (un tramo mide unas tres lanzaderas) en el 70 % del ciclo y descansa el resto: se ve pasar, no vibrar.
    pose: (p) => {
      const la = Math.min(1, p / 0.7);
      return { transform: `translateY(${(-100 + 400 * suave(la)).toFixed(1)}%)`, opacity: la < 1 ? "1" : "0" };
    },
  },
  ...GESTOS,
  // Los modos en el logo del botón del modelo (src/hilo/ModosLogo.tsx): el equipo de Ultracode gira y las estelas de Fast laten.
  { clase: "ml-orbita-mueve", vivas: de("ml-orbita-mueve"), ms: 7680, pasos: PASOS_GESTO, lineal: true, salvo: LOGO_AFUERA, pose: (p) => ({ transform: `rotate(${p * 360}deg)` }) },
  {
    clase: "ml-estela-mueve",
    vivas: de("ml-estela-mueve"),
    ms: 960,
    pasos: PASOS_GESTO,
    salvo: LOGO_AFUERA,
    pose: (p) => {
      const k = 1 - Math.abs(2 * p - 1);
      return { transform: `scaleX(${n2(1 - 0.3 * k)})`, opacity: String(n2(1 - 0.35 * k)) };
    },
  },
  // La prensa que compacta (LogoPrensa.tsx): una tira de 40 cuadros, contada desde su `data-origen` para arrancar en el primero.
  { clase: "cp-vida-mueve", vivas: de("cp-vida-mueve"), ms: 3200, pasos: PASOS_GESTO, lineal: true, pose: (p) => ({ transform: `translateX(${n2(-100 * p)}%)` }) },
  // El cerebro que piensa (src/hilo/cerebro): una tira de 48 cuadros que sólo se corre, un cuadro cada 80 ms.
  { clase: "cb-vida-mueve", vivas: de("cb-vida-mueve"), ms: 3840, pasos: PASOS_GESTO, lineal: true, pose: (p) => ({ transform: `translateX(${n2(-100 * p)}%)` }) },
  // La consola que corre un comando (LogoConsola.tsx): los renglones son una tira de 30 cuadros y el cursor parpadea.
  { clase: "co-lineas-mueve", vivas: de("co-lineas-mueve"), ms: 2400, pasos: PASOS_GESTO, lineal: true, pose: (p) => ({ transform: `translateX(${n2(-100 * p)}%)` }) },
  { clase: "co-cursor-mueve", vivas: de("co-cursor-mueve"), ms: 1200, pasos: PASOS_GESTO, pose: (p) => ({ opacity: parpadeo(Math.round(p * 15) % 15) }) },
];

const quieto = matchMedia("(prefers-reduced-motion: reduce)");
const enfocada = () => typeof document.hasFocus !== "function" || document.hasFocus();

/** Si el equipo está corriendo en batería (Chromium expone `navigator.getBattery` en Linux y Windows). */
let enBateria = false;
export const ahorroActivo = () => enBateria;

type Bateria = { charging: boolean; addEventListener?: (t: string, f: () => void) => void };
let bateriaIniciada = false;
const oyentesAhorro = new Set<() => void>();
export function suscribirAhorro(f: () => void) {
  oyentesAhorro.add(f);
  if (bateriaIniciada) return;
  bateriaIniciada = true;
  const nav = typeof navigator === "undefined" ? null : (navigator as Navigator & { getBattery?: () => Promise<Bateria> });
  if (typeof nav?.getBattery !== "function") return;
  void nav.getBattery().then(
    (b) => {
      const actualizar = () => {
        const ahora = !b.charging;
        if (ahora === enBateria) return;
        enBateria = ahora;
        for (const fn of oyentesAhorro) fn();
      };
      actualizar();
      b.addEventListener?.("chargingchange", actualizar);
    },
    () => {},
  );
}

/** Escalones por segundo de la animación según el modo ahorro (batería). Pura para poder probarla aparte. */
export const pasosCompositor = (ahorro: boolean) => (ahorro ? PASOS_AHORRO_FOCO : PASOS_COMPOSITOR_FOCO);

/**
 * Si la pieza se dibuja de verdad. Un elemento con `display: none` (ej. un ícono oculto por `@container`) no tiene caja
 * propia y Chromium baja su animación WAAPI al hilo principal (60 recalcs de estilo y >150 pintados por segundo).
 */
function visible(n: HTMLElement): boolean {
  if (!n.isConnected) return false;
  if (typeof n.checkVisibility === "function") return n.checkVisibility({ visibilityProperty: true });
  if (typeof n.getClientRects === "function") return n.getClientRects().length > 0;
  return true;
}

const HOLD = "steps(1, jump-end)";
function cuadros(p: Pieza, pasos: number): { keyframes: Keyframe[]; easing: string } {
  const n = Math.max(2, Math.round((pasos * p.ms) / 1000));
  if (p.lineal) return { keyframes: [p.pose(0), p.pose(1)], easing: `steps(${n}, jump-end)` };
  // Cada escalón sostiene su pose hasta el siguiente: nada cambia entre uno y otro.
  const keyframes: Keyframe[] = [];
  for (let k = 0; k < n; k++) keyframes.push({ offset: k / n, easing: HOLD, ...p.pose(k / n) });
  keyframes.push({ offset: 1, ...p.pose(0) });
  return { keyframes, easing: "linear" };
}

/** `origen`: desde cuándo cuenta su reloj; 0 (el del documento) salvo una pieza con `data-origen`, que arranca en su primer cuadro. */
type Viva = { animacion: Animation; clase: string; pasos: number; enPausa: boolean; origen: number };
const registro = new Map<HTMLElement, Viva>();
let barrido = 0;
/** Arranca el timer de latido.ts si no está andando: sin foco, las piezas las mueve él. */
let despertar = () => {};
export const alMoverSinFoco = (f: () => void) => {
  despertar = f;
};

function soltar(n: HTMLElement) {
  registro.get(n)?.animacion.cancel();
  registro.delete(n);
}

/** Con foco la animación corre sola; sin foco queda en pausa en la fase del reloj y la adelanta `moverSinFoco`. */
function ritmo(v: Viva, aMano: boolean, ahora: number) {
  if (aMano) {
    v.animacion.pause();
    v.animacion.currentTime = ahora - v.origen;
  } else v.animacion.startTime = v.origen; // en pausa, poner `startTime` también la larga
  v.enPausa = aMano;
}

/** Si hay piezas que hoy tiene que mover el timer: a la vista y sin foco. */
export const hayQueMover = () => registro.size > 0 && !MODO.quieto && !document.hidden && !enfocada();

/** Un paso del timer sin foco: todas las piezas a la fase del reloj `t` (`performance.now()`). */
export function moverSinFoco(t: number) {
  if (hayQueMover()) for (const v of registro.values()) if (v.enPausa) v.animacion.currentTime = t - v.origen;
}

/**
 * Suma las piezas nuevas, las pausa o las larga si cambió el foco, ajusta los escalones si cambió la batería y suelta las que ya no están o quedaron ocultas.
 * Devuelve si queda alguna andando. Barato de más (cuatro colecciones vivas), así que lo llama cada `latir()` y el barrido.
 */
export function sincronizarCompositor(): boolean {
  if (barrido) {
    window.clearTimeout(barrido);
    barrido = 0;
  }
  suscribirAhorro(sincronizarCompositor);
  const vivas = new Set<HTMLElement>();
  if (!document.hidden && !quieto.matches) {
    for (const pieza of PIEZAS) for (const n of pieza.vivas) if (!(pieza.salvo && n.closest(pieza.salvo)) && visible(n)) vivas.add(n);
  }
  for (const n of [...registro.keys()]) if (!vivas.has(n)) soltar(n);
  const maximos = pasosCompositor(enBateria);
  const aMano = !enfocada();
  const ahora = performance.now();
  for (const pieza of PIEZAS) {
    const pasos = Math.min(maximos, pieza.pasos ?? maximos);
    for (const n of pieza.vivas) {
      if (!vivas.has(n) || typeof n.animate !== "function") continue;
      const hay = registro.get(n);
      // La misma pieza puede cambiar de gesto sin desmontarse: con otra clase, otra animación.
      if (hay && hay.pasos === pasos && hay.clase === pieza.clase) {
        if (!MODO.quieto && hay.enPausa !== aMano) ritmo(hay, aMano, ahora);
        continue;
      }
      hay?.animacion.cancel();
      const { keyframes, easing } = cuadros(pieza, pasos);
      const animacion = n.animate(keyframes, {
        id: ID_ANIMACION,
        duration: pieza.ms,
        iterations: Infinity,
        easing,
        ...(pieza.pseudo ? { pseudoElement: pieza.pseudo } : {}),
      });
      // Con el reloj quieto de las capturas comparadas (src/reloj-fijo.ts) la fase es siempre la misma.
      if (MODO.quieto) {
        animacion.pause();
        animacion.currentTime = 0;
      }
      const viva: Viva = { animacion, clase: pieza.clase, pasos, enPausa: false, origen: Number(n.dataset?.origen ?? 0) };
      if (!MODO.quieto) ritmo(viva, aMano, ahora);
      registro.set(n, viva);
    }
  }
  if (hayQueMover()) despertar();
  if (!document.hidden && !quieto.matches && !MODO.quieto && PIEZAS.some((p) => p.vivas.length > 0)) {
    barrido = window.setTimeout(sincronizarCompositor, BARRIDO_MS);
  }
  return registro.size > 0;
}

/** Cuántas piezas mueve hoy el compositor (la prueba de reposo y los tests). */
export const piezasDelCompositor = () => registro.size;
