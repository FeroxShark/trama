// El modelo del líder en la cabecera: su marca única (logo, nombre corto, barritas y palabra del esfuerzo, `ui/MarcaModelo.tsx`).
// Un modelo que no se pudo nombrar sigue leyéndose por su título.
import { marcaModelo } from "../ui/marca-modelo";
import { MarcaModelo } from "../ui/MarcaModelo";

export function CabeceraModelo({ modelo, titulo, effort, niveles }: { modelo: string | null; titulo: string; effort: string | null; niveles: readonly string[] }) {
  // Un modelo sin niveles (local, sin esfuerzo que elegir) va sin barritas.
  const nivel = effort && niveles.length ? effort : null;
  if (!marcaModelo(modelo, nivel)) return titulo ? <span className="cab-modelo">{titulo}</span> : null;
  return (
    <span className="cab-modelo">
      <MarcaModelo modelo={modelo} effort={nivel} />
    </span>
  );
}
