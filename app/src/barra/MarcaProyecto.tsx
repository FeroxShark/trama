import { descartar, useIconos, useMonogramas } from "./Logo";
import { monogramaDe } from "./logo-logica";
import "./marca-proyecto.css";

/** El logo del proyecto o su monograma: en Calientes y en Anteriores. */
export function MarcaProyecto({ proyecto, nombre }: { proyecto: string; nombre: string }) {
  const iconos = useIconos();
  const monogramas = useMonogramas();
  const src = iconos?.[proyecto];
  return (
    <span className="lp-proy" aria-hidden="true">
      {src ? <img src={src} alt="" draggable={false} onError={() => descartar(proyecto)} /> : monogramaDe(monogramas, proyecto, nombre)}
    </span>
  );
}
