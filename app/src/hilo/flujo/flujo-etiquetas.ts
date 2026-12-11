import type { GrafoFlujo } from "./flujo-logica";

export function etiquetarWorkersSinLider(grafo: GrafoFlujo, liderId: string, etiqueta: string): GrafoFlujo {
  if (!liderId) return grafo;

  // El mapa ya filtró los workers: los de otro jefe entraron como lanzados sin líder.
  const nodos = grafo.nodos.map((nodo) =>
    nodo.hilo && nodo.hilo.jefe_id !== liderId
      ? { ...nodo, subtitulo: `${etiqueta} · ${nodo.subtitulo}` }
      : nodo,
  );
  return { ...grafo, nodos };
}
