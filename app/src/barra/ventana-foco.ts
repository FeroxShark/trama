// El historial de foco de la ventana: cuándo la tuvo y cuándo la perdió. Lo usa el reloj de los fallos (`fallos-vista.ts`) para
// saber desde cuándo corren sus 5 min. Sólo guarda los últimos cambios; al arrancar la app, lo primero que anota es si tiene el foco.
import { useEffect, useSyncExternalStore } from "react";
import type { Transicion } from "./fallos-vista.ts";

/** Cuántos cambios de foco se guardan: sobra para los fallos de una sesión. */
const MAXIMO = 200;

let historial: Transicion[] = [];
const oyentes = new Set<() => void>();

const ahora = () => Math.floor(Date.now() / 1000);

/** Anota un cambio de foco; repetir el mismo estado no hace nada. */
export function registrarFoco(enFoco: boolean, t: number = ahora()) {
  const ultima = historial[historial.length - 1];
  if (ultima && ultima.enFoco === enFoco) return;
  historial = [...historial, { t, enFoco }].slice(-MAXIMO);
  for (const f of oyentes) f();
}

/** El historial actual (la misma referencia hasta el próximo cambio). */
export const transicionesFoco = (): Transicion[] => historial;

function suscribir(alCambiar: () => void) {
  oyentes.add(alCambiar);
  return () => void oyentes.delete(alCambiar);
}

/**
 * Lleva el historial de foco de la ventana y devuelve el historial para que la lista se vuelva a armar cuando cambia. Se monta una
 * sola vez, en la barra. El foco va por los eventos de la ventana (lo mismo que `useEspera`).
 */
export function useFocoVentana(): Transicion[] {
  useEffect(() => {
    const enFoco = typeof document === "undefined" || typeof document.hasFocus !== "function" || document.hasFocus();
    registrarFoco(enFoco);
    const alFocus = () => registrarFoco(true);
    const alBlur = () => registrarFoco(false);
    window.addEventListener("focus", alFocus);
    window.addEventListener("blur", alBlur);
    return () => {
      window.removeEventListener("focus", alFocus);
      window.removeEventListener("blur", alBlur);
    };
  }, []);
  return useSyncExternalStore(suscribir, transicionesFoco, transicionesFoco);
}
