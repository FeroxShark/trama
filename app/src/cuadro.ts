// Un solo cuadro para lo que cambia seguido. Con un turno corriendo llegan unos 20 pedazos de texto por segundo
// (electron/lider.ts, PARCIAL_MS) y el latido (src/barra/latido.ts) da 24 pasos por segundo con la ventana enfocada: sin
// ponerse de acuerdo eran ~40 cuadros por segundo, y cada cuadro es la ventana entera (estilo, layerize, commit, raster y
// composición) aunque cambie un renglón. Medido con scripts/prueba-chat-activo.mjs (2026-12-08): el renderer gastaba casi
// todo en eso, no en el script.
// Así: si el latido está corriendo y su próximo paso cae pronto (`ESPERA_MAX`, menos de lo que tarda en llegar otro pedazo),
// lo que avisa con `enElCuadro` se corre al empezar ese paso, en la misma tarea, y sale en el mismo cuadro. Si no, como
// antes: en el próximo `requestAnimationFrame`. Sin DOM (tests) es lo mismo que pedir el cuadro a mano.
// Muchas veces no hay nada latiendo (los aros y la luz del canto los mueve el compositor): sin foco, entonces, los cuadros que
// pide el texto van separados como los pasos del latido (`PASO_SIN_FOCO_MS`), no uno por pedazo (#2440).

/**
 * Más que esto no se espera al latido (ms). Entra un paso entero de los más lentos: 67 ms sin foco (15 por segundo) y 100 en batería
 * sin foco (10 por segundo). Con 50, uno de cada cuatro pedazos de texto pedía su propio cuadro sin foco (#2440). Con foco el paso
 * es de 42 ms: ahí no cambia nada.
 */
export const ESPERA_MAX = 70;
export const ESPERA_MAX_AHORRO = 105;
/** Sin foco y sin latido, lo menos que pasa entre un cuadro y el siguiente (ms): el paso del latido sin foco (15 por segundo). */
export const PASO_SIN_FOCO_MS = 1000 / 15;

/** Cuándo (`performance.now()`) toca el próximo paso del latido; 0: no está latiendo. */
let proximo = 0;
/** Cuánto se lo espera: lo dice el latido, que sabe si está en ahorro. */
let espera = ESPERA_MAX;
const pendientes = new Set<() => void>();
let cuadro = 0;
/** El próximo cuadro separado (`PASO_SIN_FOCO_MS`), si se está esperando uno. */
let separado: ReturnType<typeof setTimeout> | undefined;
/** Cuándo (`performance.now()`) corrió lo último. */
let ultimo = -Infinity;
/** A la vista y sin foco. Oculta no: ahí no hay cuadros, y un timer correría igual. */
const deReojo = () => typeof document !== "undefined" && typeof document.hasFocus === "function" && !document.hidden && !document.hasFocus();

/** El latido programó su próximo paso para `t` (0: se detuvo). `ahorro`: va a los pasos lentos de la batería. */
export function pasoEn(t: number, ahorro = false) {
  proximo = t;
  espera = ahorro ? ESPERA_MAX_AHORRO : ESPERA_MAX;
  if (t || !pendientes.size || cuadro || separado !== undefined) return;
  // Se detuvo con algo esperándolo: que no se quede sin correr.
  cuadro = requestAnimationFrame(correr);
}

/** El paso del latido arranca: corre lo que lo esperaba (antes de que mueva lo suyo, así va todo en el mismo cuadro). */
export function correrPendientes() {
  if (!pendientes.size) return;
  correr();
}

function correr() {
  if (cuadro) cancelAnimationFrame(cuadro);
  cuadro = 0;
  clearTimeout(separado);
  separado = undefined;
  ultimo = performance.now();
  const fs = [...pendientes];
  pendientes.clear();
  for (const f of fs) f();
}

/** Corre `f` una vez en el próximo cuadro (el del latido, si cae pronto); pedirla de nuevo antes no la duplica. */
export function enElCuadro(f: () => void) {
  pendientes.add(f);
  if (cuadro || separado !== undefined) return;
  const falta = proximo ? proximo - performance.now() : Infinity;
  if (falta <= espera) return;
  const resto = ultimo + PASO_SIN_FOCO_MS - performance.now();
  if (resto > 0 && deReojo()) {
    separado = setTimeout(correr, resto);
    return;
  }
  cuadro = requestAnimationFrame(correr);
}
