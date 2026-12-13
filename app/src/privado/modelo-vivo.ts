// El modelo de Privado tal como lo lee la vista abierta, para el panel de la derecha. Vive sólo en memoria (como marca.ts):
// lo publica `Privado.tsx` y se vacía al bloquear. `null` = no hay vista abierta.
import { useSyncExternalStore } from "react";
import type { InfoModelo } from "./tipos.ts";

export type ModeloVivo = {
  info: InfoModelo | null;
  chat: string | null;
  compactar?: (() => void) | null;
  ocupado?: boolean;
  /** Los ajustes de la bóveda: internet del agente y «Consultar a Claude». `null`: todavía no se sabe. */
  internet?: boolean | null;
  consultas?: boolean | null;
  /** Lo más urgente entre los chats: alguno te espera, o alguno trabaja. */
  actividad?: "espera" | "trabajando" | "termino" | null;
};

let actual: ModeloVivo | null = null;
const oyentes = new Set<() => void>();

export function publicarModelo(v: ModeloVivo | null): void {
  actual = v;
  for (const fn of [...oyentes]) fn();
}

function suscribir(fn: () => void): () => void {
  oyentes.add(fn);
  return () => {
    oyentes.delete(fn);
  };
}

const leer = () => actual;

export function useModeloVivo(): ModeloVivo | null {
  return useSyncExternalStore(suscribir, leer, leer);
}
