// Marca geométrica de 8 px por familia de modelo para el chip de la barra lateral.
// Cada familia tiene forma propia (rombo, círculo, triángulo o cuadrado; Fable, el logo de Anthropic)
// además de su token de color: nunca depende sólo del color.
import { TRAZO_ANTHROPIC } from "../hilo/Logos";
import type { Familia } from "./marca-familia";

const TRAZOS: Partial<Record<Familia, string>> = {
  opus: "M4 0.3L7.7 4L4 7.7L0.3 4Z",
  haiku: "M4 0.6L7.7 7.3H0.3Z",
};

export function MarcaFamilia({ familia }: { familia: Familia }) {
  const d = TRAZOS[familia];
  // Fable es de Anthropic: va con su «A» (más grande que las formas, para que se lea), en el color de la familia.
  if (familia === "fable")
    return (
      <svg className="mf" data-familia={familia} width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d={TRAZO_ANTHROPIC} />
      </svg>
    );
  return (
    <svg className="mf" data-familia={familia} width="8" height="8" viewBox="0 0 8 8" fill="currentColor" aria-hidden="true">
      {d ? <path d={d} /> : familia === "sonnet" ? <circle cx="4" cy="4" r="3.4" /> : <rect x="1" y="1" width="6" height="6" />}
    </svg>
  );
}
