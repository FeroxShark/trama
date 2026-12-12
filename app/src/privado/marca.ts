// La señal de si la bóveda de Privado está abierta, para la barra (el botón del pie y «Reportar un bug»).
// Vive sólo en memoria, sin almacenamiento del navegador. La vista de Privado (`Privado.tsx`) la pone cada vez que su estado cambia;
// la barra la lee con `usePrivadoAbierto` y se redibuja al cambiar.
import { useSyncExternalStore } from "react";

let abierta = false;
const oyentes = new Set<() => void>();

/** Fija si la bóveda está abierta y avisa a quien la mira (sólo si cambió). */
export function marcarAbierto(v: boolean): void {
  if (v === abierta) return;
  abierta = v;
  for (const fn of [...oyentes]) fn();
}

/** ¿Está abierta la bóveda ahora? */
export function privadoAbierto(): boolean {
  return abierta;
}

/** Avisa cada cambio de la marca. Devuelve la función que deja de avisar. */
export function suscribirAbierto(fn: () => void): () => void {
  oyentes.add(fn);
  return () => {
    oyentes.delete(fn);
  };
}

/** La marca dentro de un componente: se redibuja cuando cambia. */
export function usePrivadoAbierto(): boolean {
  return useSyncExternalStore(suscribirAbierto, privadoAbierto, privadoAbierto);
}
