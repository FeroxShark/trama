// La ficha de un proyecto: su monograma sobre su tono. Un chat abierto se reconoce por ella (llena); uno nuevo, por la hoja con «+».
import { monogramaDe, tonoRiel } from "../barra/logo-logica";
import type { ProyectoDestino } from "./destino";

export function Ficha({ proyecto, proyectos }: { proyecto: string; proyectos: readonly ProyectoDestino[] }) {
  const p = proyectos.find((x) => x.slug === proyecto);
  return (
    <span className="rc-ficha" style={{ background: tonoRiel(proyecto) }} aria-hidden="true">
      {monogramaDe({}, proyecto, p?.titulo || p?.nombre)}
    </span>
  );
}
