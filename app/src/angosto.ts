// El celular: Trama por el navegador, unos 400 px de ancho y con el dedo. Dos preguntas
// distintas: si la ventana es angosta (se ve una cosa a la vez, la lista o lo abierto) y si se
// maneja con el dedo (no hay hover ni atajos). El CSS de las dos está al final de src/index.css.
import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

/** La misma consulta que el bloque angosto de src/index.css (35rem de media query: 560 px, sea cual sea la letra). */
const ANGOSTO = "(max-width: 35rem)";
const DEDO = "(pointer: coarse)";

const consulta = (q: string) => (typeof matchMedia === "function" ? matchMedia(q) : null);
const angosto = consulta(ANGOSTO);
const dedo = consulta(DEDO);

export const esAngosto = () => angosto?.matches ?? false;
/** Con el dedo: sin hover, sin atajos, y enfocar un campo abre el teclado en pantalla. */
export const esTactil = () => dedo?.matches ?? false;

const suscribir = (fn: () => void) => {
  angosto?.addEventListener("change", fn);
  return () => angosto?.removeEventListener("change", fn);
};

export function useAngosto() {
  return useSyncExternalStore(suscribir, esAngosto, () => false);
}

/**
 * El ancho intermedio: entre el celular y el escritorio holgado (67rem = 1072 px; misma consulta que el bloque de
 * src/paneles/contexto-panel.css). Con la barra y el panel de contexto a la vez, la conversación quedaría de menos de 450 px.
 */
const MEDIO = "(max-width: 67rem)";
const medio = consulta(MEDIO);
export const esMedio = () => medio?.matches ?? false;
const suscribirMedio = (fn: () => void) => {
  medio?.addEventListener("change", fn);
  return () => medio?.removeEventListener("change", fn);
};
export function useMedio() {
  return useSyncExternalStore(suscribirMedio, () => medio?.matches ?? false, () => false);
}

/**
 * Con menos de 57rem (912 px: la ventana de fábrica es de 900) el riel ancho, la lista de chats y la conversación (26rem) no
 * entran juntos: la lista quedaba plegada. Ahí el riel se muestra angosto y la lista se ve.
 */
const JUSTO = "(max-width: 57rem)";
const justo = consulta(JUSTO);
const suscribirJusto = (fn: () => void) => {
  justo?.addEventListener("change", fn);
  return () => justo?.removeEventListener("change", fn);
};
export function useJusto() {
  return useSyncExternalStore(suscribirJusto, () => justo?.matches ?? false, () => false);
}

const MARCA = "abierto";
let volverMenu: (() => void) | null = null;

function cerrarMenuAlVolver() {
  const cerrar = volverMenu;
  if (!cerrar) return false;
  volverMenu = null;
  cerrar();
  return true;
}

/** El mapa de flujo del celular (hilo/flujo/FlujoCelular.tsx): la única hoja que deja pasar a los paneles de los costados. */
export const CAPA_FLUJO = "flujo";

/**
 * El "atrás" del celular (el gesto o el botón de Android): con algo abierto hay una entrada de más
 * en el historial, y volver la gasta en vez de irse de Trama. Devuelve el volver del botón de la app,
 * que va por el mismo camino.
 */
export function useAtras(abierto: boolean, volver: () => void, capa?: string) {
  useEffect(() => {
    if (!abierto) return;
    if (history.state?.trama !== MARCA) history.pushState({ trama: MARCA }, "");
    // Los detalles de un panel tienen una entrada propia encima de la del panel.
    if (capa && history.state?.tramaCapa !== capa) history.pushState({ ...history.state, tramaCapa: capa }, "");
    // Si después del atrás seguimos en la entrada propia, el atrás era de algo abierto encima (el visor): no se vuelve.
    const alVolver = (e: PopStateEvent) => {
      if (cerrarMenuAlVolver()) {
        e.stopImmediatePropagation();
        return;
      }
      if (capa ? history.state?.tramaCapa !== capa : history.state?.trama !== MARCA) volver();
    };
    addEventListener("popstate", alVolver);
    return () => removeEventListener("popstate", alVolver);
  }, [abierto, volver, capa]);
  return useCallback(() => {
    // Con el mapa de flujo bajado hay dos entradas propias, la del chat y la suya: ir a la lista gasta las dos.
    if (!capa && history.state?.trama === MARCA && history.state.tramaCapa === CAPA_FLUJO) history.go(-2);
    else if (capa ? history.state?.tramaCapa === capa : history.state?.trama === MARCA) history.back();
    else volver();
  }, [volver, capa]);
}

let gastando: ReturnType<typeof setTimeout> | null = null;
/** Se pidió gastar una entrada y el navegador todavía no avisó: poner otra ahora se cruzaría con ese paso atrás. */
let yendo = false;

/** Gasta la entrada de una capa que se cerró sin el atrás. */
function gastar(capa: string) {
  gastando = setTimeout(() => {
    gastando = null;
    if (history.state?.tramaCapa !== capa) return;
    yendo = true;
    addEventListener("popstate", () => (yendo = false), { once: true });
    history.back();
  }, 0);
}

/**
 * Algo que se abre encima de lo que se mira en el celular (una hoja, Misión): lleva su propia entrada en el historial, así el atrás lo cierra
 * a él y no se va de Trama ni del chat. Al cerrarlo de otra forma la entrada se gasta; si en el acto se abrió otra capa o un chat, la usan ellos.
 */
export function useAtrasHoja(abierta: boolean, cerrar: () => void, capa: string) {
  const ref = useRef(cerrar);
  ref.current = cerrar;
  useEffect(() => {
    if (!abierta) return;
    const sobra = gastando !== null;
    if (gastando !== null) clearTimeout(gastando);
    gastando = null;
    const alVolver = () => history.state?.tramaCapa !== capa && ref.current();
    const entrar = () => {
      if (history.state?.tramaCapa !== capa) history[sobra ? "replaceState" : "pushState"]({ ...history.state, tramaCapa: capa }, "");
      addEventListener("popstate", alVolver);
    };
    if (yendo) addEventListener("popstate", entrar, { once: true });
    else entrar();
    return () => {
      removeEventListener("popstate", entrar);
      removeEventListener("popstate", alVolver);
      if (history.state?.tramaCapa === capa) gastar(capa);
    };
  }, [abierta, capa]);
  /** Cerrar desde la app: va por el mismo camino que el atrás. */
  return useCallback(() => (history.state?.tramaCapa === capa ? history.back() : ref.current()), [capa]);
}

const MARCA_VISOR = "visor";

/**
 * El visor (una foto o un archivo a pantalla completa) lleva su propia entrada en el historial, encima de la del chat:
 * el atrás del celular (gesto o botón) lo cierra a él y deja el chat como estaba, en vez de irse de Trama.
 * Devuelve el cerrar de la app (botón, Esc, tocar afuera), que va por el mismo camino.
 */
export function useAtrasVisor(cerrar: () => void) {
  const ref = useRef(cerrar);
  ref.current = cerrar;
  useEffect(() => {
    // Una sola entrada aunque el efecto corra dos veces (StrictMode en desarrollo).
    if (history.state?.trama !== MARCA_VISOR) history.pushState({ trama: MARCA_VISOR }, "");
    const alVolver = (e: PopStateEvent) => {
      if (cerrarMenuAlVolver()) {
        e.stopImmediatePropagation();
        return;
      }
      if (history.state?.trama !== MARCA_VISOR) ref.current();
    };
    addEventListener("popstate", alVolver);
    return () => removeEventListener("popstate", alVolver);
  }, []);
  return useCallback(() => (history.state?.trama === MARCA_VISOR ? history.back() : ref.current()), []);
}


/** Si hay una vista abierta bajo el menú, su entrada se conserva al gastar un Atrás en el menú.
 * Los manejadores de Atrás consultan el menú antes de volver. Cerrar por toque o elegir una acción no toca el historial.
 */
export function useAtrasMenu(cerrar: () => void) {
  const ref = useRef(cerrar);
  ref.current = cerrar;
  useLayoutEffect(() => {
    if (!esAngosto()) return;
    const entrada = history.state;
    const url = location.href;
    if (entrada?.trama !== MARCA && entrada?.trama !== MARCA_VISOR) return;
    const alVolver = () => {
      history.pushState(entrada, "", url);
      ref.current();
    };
    volverMenu = alVolver;
    return () => {
      if (volverMenu === alVolver) volverMenu = null;
    };
  }, []);
}
