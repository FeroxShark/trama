// Lo que viaja o gira a la vista y se mueve sólo con `transform`/`translate`/`opacity`: la luz del canto de una tarjeta que corre
// (`recorre-canto`), el arco de los anillos de actividad (`gira-arco`), los aros que giran (`gira`) y la lanzadera de un worker.
// Lo mueve el compositor con una animación web (WAAPI), no el timer de src/barra/latido.ts: cada paso del timer es un cuadro
// entero del hilo principal (estilo, commit, capas, composición) y, con `--recorrido-canto` heredada, recalculaba el estilo
// de toda la tarjeta. Acá el hilo principal no hace nada entre paso y paso y la pieza va en su propia capa.
//
// Para que Chromium no componga en cada vblank (a 200 Hz eran 13 % de CPU en reposo, B1) la animación no es continua: son
// escalones (`PASOS_COMPOSITOR_FOCO` por segundo con la ventana enfocada, `PASOS_COMPOSITOR_SIN_FOCO` a la vista sin foco) y
// entre escalón y escalón no cambia nada que dibujar. Mismo reloj que el timer (`startTime = 0` sobre el reloj del documento):
// todas las piezas, y las que mueve el timer, van en fase aunque hayan aparecido en momentos distintos.
// Oculta (`document.hidden`) Chromium no compone; con movimiento reducido no se anima nada (la pieza queda en la pose del CSS).
//
// Cada pieza se anota con su clase y avisa con `latir()` al montarse; un barrido cada medio segundo suma las nuevas y suelta las que
// ya no están o perdieron la clase (una animación sobre algo que no se ve igual pide cuadros).

import { MODO } from "../modo";

/** Escalones por segundo de lo que mueve el compositor: con foco (lo que viaja o gira se ve a 60) y a la vista sin foco (de reojo). */
export const PASOS_COMPOSITOR_FOCO = 60;
export const PASOS_COMPOSITOR_SIN_FOCO = 30;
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
};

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
];

const quieto = matchMedia("(prefers-reduced-motion: reduce)");
const enfocada = () => typeof document.hasFocus !== "function" || document.hasFocus();
const pasosAhora = () => (enfocada() ? PASOS_COMPOSITOR_FOCO : PASOS_COMPOSITOR_SIN_FOCO);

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

type Viva = { animacion: Animation; pasos: number };
const registro = new Map<HTMLElement, Viva & { pieza: Pieza }>();
let barrido = 0;

function soltar(n: HTMLElement) {
  registro.get(n)?.animacion.cancel();
  registro.delete(n);
}

/**
 * Suma las piezas nuevas, ajusta los escalones si cambió el foco y suelta las que ya no están. Devuelve si queda alguna andando.
 * Barato de más (tres o cuatro colecciones vivas), así que lo llama cada `latir()` y el barrido.
 */
export function sincronizarCompositor(): boolean {
  if (barrido) {
    clearTimeout(barrido);
    barrido = 0;
  }
  const vivas = new Set<HTMLElement>();
  if (!quieto.matches) for (const pieza of PIEZAS) for (const n of pieza.vivas) vivas.add(n);
  for (const n of [...registro.keys()]) if (!vivas.has(n) || !n.isConnected) soltar(n);
  const pasos = pasosAhora();
  for (const pieza of PIEZAS) {
    for (const n of pieza.vivas) {
      if (!vivas.has(n)) continue;
      const hay = registro.get(n);
      if (hay && hay.pasos === pasos) continue;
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
      } else animacion.startTime = 0;
      registro.set(n, { animacion, pasos, pieza });
    }
  }
  if (registro.size && !MODO.quieto) barrido = window.setTimeout(sincronizarCompositor, BARRIDO_MS);
  return registro.size > 0;
}

/** Cuántas piezas mueve hoy el compositor (la prueba de reposo y los tests). */
export const piezasDelCompositor = () => registro.size;
