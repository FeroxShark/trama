// El equipo que se llena mientras se actualiza: su propio dibujo (monitor, notebook o servidor) tenue debajo y, encima, el mismo
// dibujo que sube con cada paso de verdad (los de `hilosDe`, tejido.ts). Un solo color; lo que dice en qué está es el texto de al
// lado, nunca sólo el dibujo. Los estilos están en actualizar-celu.css.
import { forwardRef } from "react";
import { Laptop, Monitor, Server, type LucideIcon } from "lucide-react";
import type { EquipoTrama } from "../datos/fuente";

const DIBUJOS: Record<EquipoTrama["tipo"], LucideIcon> = { pc: Monitor, laptop: Laptop, servidor: Server };

export type ModoAparato = "" | "corre" | "roto" | "onda";

export const Aparato = forwardRef<HTMLSpanElement, { tipo: EquipoTrama["tipo"]; pasos: number; modo?: ModoAparato; grande?: boolean }>(function Aparato(
  { tipo, pasos, modo = "", grande },
  ref,
) {
  const Dibujo = DIBUJOS[tipo];
  return (
    <span ref={ref} className="ac-ap" data-tipo={tipo} data-n={pasos} data-modo={modo || undefined} data-grande={grande || undefined} aria-hidden="true">
      <Dibujo className="ac-ap-f" strokeWidth={1.7} />
      <Dibujo className="ac-ap-m" strokeWidth={1.7} />
    </span>
  );
});
