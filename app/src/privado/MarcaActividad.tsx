// El estado de un chat de Privado con ícono y palabra (nunca sólo color): en la barra, en la lista y en el selector.
import { Check, Hand, LoaderCircle } from "lucide-react";
import { t } from "../i18n/index.ts";
import { CLAVE_ACTIVIDAD, type EstadoActividad } from "./actividad.ts";

const ICONOS = { espera: Hand, trabajando: LoaderCircle, termino: Check } as const;

export function IconoActividadChat({ estado, size = 12, className }: { estado: EstadoActividad; size?: number; className?: string }) {
  const Icono = ICONOS[estado];
  return <Icono className={className} size={size} strokeWidth={2.4} aria-hidden />;
}

export function MarcaActividad({ estado }: { estado: EstadoActividad }) {
  return <span className="pv-marca" data-estado={estado}>
    <IconoActividadChat estado={estado} /> {t(CLAVE_ACTIVIDAD[estado])}
  </span>;
}
