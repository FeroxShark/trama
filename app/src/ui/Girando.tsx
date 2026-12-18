// Anillo de actividad: una pista entera y tenue y un arco encima que gira con el reloj compartido (src/barra/latido-compositor.ts,
// clase `gira-arco` en el `<svg>` raíz — no en el `<path>` interno, porque Chromium no compone transformaciones de un `<path>` SVG
// y caía al hilo principal con layout y pintado en cada cuadro). La pista es un círculo centrado, así que girar el `<svg>` se ve igual.
// Con movimiento reducido, o con `activo={false}`, queda un anillo completo quieto, no uno roto. Hereda `currentColor`.
import { useEffect } from "react";
import { latir } from "../barra/latido";
import "./girando-estilos.css";

type Props = {
  /** Tamaño en px (como los íconos de lucide; por defecto 24, y el CSS puede fijarlo). */
  size?: number;
  /** Grosor del trazo en unidades del viewBox 24×24. */
  strokeWidth?: number;
  /** Si algo corre de verdad: con `false` queda un anillo completo quieto, sin `gira-arco` ni `latir()`. */
  activo?: boolean;
  className?: string;
};

export function Girando({ size = 24, strokeWidth = 2, activo = true, className }: Props) {
  useEffect(() => {
    if (activo) latir();
  }, [activo]);
  const clases = [className ? `ui-girando ${className}` : "ui-girando", activo ? "gira-arco" : ""].filter(Boolean).join(" ");
  return (
    <svg
      className={clases}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle className={activo ? "ui-girando-pista" : undefined} cx="12" cy="12" r="9" />
      {activo ? <path className="ui-girando-arco" d="M12 3a9 9 0 0 1 9 9" /> : null}
    </svg>
  );
}
