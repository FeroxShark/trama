// Windows: la palabra debajo del nombre mientras su actualizador baja (con el porcentaje de verdad) o instala. Sólo cuenta: allá se
// actualiza desde Ajustes > Trama para Windows.
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { palabraWindows } from "./tejido";
import { useTejido } from "./tejido-estado";
import "./marca-tejida.css";

export function TejidoWindows() {
  useIdioma();
  const p = palabraWindows(useTejido().windows);
  return p ? (
    <span className="tj-win" role="status">
      {t(p.clave as "tj.hay", p.vars as never)}
    </span>
  ) : null;
}
