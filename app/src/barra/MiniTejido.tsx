// La barra plegada mientras Trama se actualiza (o espera, o falló): los cuatro tramos debajo del logo y el paso, o el ícono. Tocarlo abre
// el menú de avisos, donde está contado entero (CabeceraAct.tsx). Con una instalada o nada en marcha no dibuja nada.
import { Clock, TriangleAlert } from "lucide-react";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { hilosDe, hilosWindows, numeroDePaso, tramosDe } from "./tejido";
import { useTejido } from "./tejido-estado";
import "./cabecera-act.css";

export function MiniTejido({ alTocar }: { alTocar: () => void }) {
  useIdioma();
  const { act, ultimo, windows } = useTejido();
  const hilos = hilosDe(act, ultimo) ?? hilosWindows(windows);
  if (!hilos) return null;
  const tipo = act.fase === "error" ? "error" : act.fase === "esperando" ? "esperando" : "actualizando";
  const n = act.fase === "instalando" ? numeroDePaso(act.paso) : null;
  const etiqueta = tipo === "error" ? t("tj.error") : tipo === "esperando" ? t("tj.enEspera") : t("tj.actualizando");
  return (
    <button type="button" className="tj-mini" data-tipo={tipo} aria-label={n ? `${etiqueta}, ${t("tj.de4", { n })}` : etiqueta} data-tip={etiqueta} onClick={alTocar}>
      <span className="cab-tramos" aria-hidden="true">
        {tramosDe(hilos).map((x, i) => (
          <i key={i} data-e={x.estado} data-late={x.lleno === null ? "" : undefined} style={x.lleno === null ? undefined : ({ "--lleno": x.lleno } as React.CSSProperties)} />
        ))}
      </span>
      {tipo === "error" ? <TriangleAlert aria-hidden="true" /> : tipo === "esperando" ? <Clock aria-hidden="true" /> : <span aria-hidden="true">{n ? `${n}/4` : "…"}</span>}
    </button>
  );
}
