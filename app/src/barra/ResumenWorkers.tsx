// La línea que resume los workers de un chat cuando son más de dos («3 workers · 1 corriendo»). Lo que hay que mirar (falló, espera)
// va dicho con ícono y palabra, así plegado no se pierde. Tocarla los muestra u oculta.
import { ChevronDown } from "lucide-react";
import { t as tr } from "../i18n";
import { Glifo } from "./Glifo";
import type { ResumenWorkers as Resumen } from "./lista-logica";
import "./resumen-workers.css";

export function ResumenWorkers({ r, abierto, alPlegar }: { r: Resumen; abierto: boolean; alPlegar: () => void }) {
  return (
    <button type="button" className="mini-pliegue resumen-w" aria-expanded={abierto} onClick={alPlegar}>
      <span>{tr("barra.nWorkers", { n: r.n })}</span>
      {r.corriendo > 0 ? <span>{tr("barra.nCorriendo", { n: r.corriendo })}</span> : null}
      {r.fallaron > 0 ? (
        <span className="resumen-at" data-at="fallo">
          <Glifo g="falla" />
          {tr(r.fallaron === 1 ? "pend.fallo1" : "pend.falloN", { n: r.fallaron })}
        </span>
      ) : null}
      {r.esperan > 0 ? (
        <span className="resumen-at" data-at="decision">
          <Glifo g="pide" />
          {tr(r.esperan === 1 ? "pend.esperan1" : "pend.esperanN", { n: r.esperan })}
        </span>
      ) : null}
      <ChevronDown className="chevron" size={11} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}
