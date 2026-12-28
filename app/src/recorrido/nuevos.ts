// Qué hay de nuevo, con sólo la lista de líderes (nada se lee para contarlo). Va en el arranque.
import type { Lider } from "../datos/contrato.ts";
import { estadoRecorrido } from "./control.ts";
import { armarPasos, esNuevo, type Recorrido } from "./pasos.ts";

export function pasosNuevos(lideres: readonly Lider[], vistos: Readonly<Record<string, number>>, desde = estadoRecorrido().desde): { nuevos: Recorrido["pasos"]; siguen: Recorrido["siguen"] } {
  const r = armarPasos({ lideres, preguntas: {}, vistoHasta: 0, ahora: Date.now() });
  return { nuevos: r.pasos.filter((p) => esNuevo(p, vistos, desde)), siguen: r.siguen };
}
