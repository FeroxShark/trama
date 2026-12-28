// Qué hay de nuevo, con sólo la lista de líderes (nada se lee para contarlo). Va en el arranque.
import type { Lider } from "../datos/contrato";
import { armarPasos, type Recorrido } from "./pasos";

export function pasosNuevos(lideres: readonly Lider[], vistos: Readonly<Record<string, number>>): { nuevos: Recorrido["pasos"]; siguen: Recorrido["siguen"] } {
  const r = armarPasos({ lideres, preguntas: {}, vistoHasta: 0, ahora: Date.now() });
  return { nuevos: r.pasos.filter((p) => p.ts > (vistos[p.id] ?? 0)), siguen: r.siguen };
}
