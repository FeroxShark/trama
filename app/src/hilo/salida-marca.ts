// En qué chats quedó algo sin salir (salida.ts), para la marca de la barra. Aparte y sin nada del chat: la barra no arrastra la salida.
import { useSyncExternalStore } from "react";

let claves: ReadonlySet<string> = new Set();
const oyentes = new Set<() => void>();
const escuchar = (fn: () => void) => {
  oyentes.add(fn);
  return () => void oyentes.delete(fn);
};

export function marcarSinSalir(hay: readonly string[]) {
  if (hay.length === claves.size && hay.every((c) => claves.has(c))) return;
  claves = new Set(hay);
  oyentes.forEach((f) => f());
}

export const useSinSalir = (clave: string): boolean => useSyncExternalStore(escuchar, () => claves.has(clave), () => false);
