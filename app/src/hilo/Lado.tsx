// El botón de la izquierda de las migas (vista de hilo y paneles): muestra u oculta la barra.
// En el celular (src/angosto.ts) no hay barra al lado: es la flecha que vuelve a la lista.
import { ArrowLeft, PanelLeft } from "lucide-react";
import { useAngosto } from "../angosto";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";

/** `etq`: lo que dice en el escritorio (mostrar u ocultar la barra). */
export function Lado({ etq, alAlternar, esperan = 0 }: { etq: string; alAlternar: () => void; /** En el celular, cuántos otros chats esperan a la persona: el número sobre la flecha. */ esperan?: number }) {
  useIdioma();
  const angosto = useAngosto();
  const dice = !angosto ? etq : esperan ? t(esperan === 1 ? "cab.otros1" : "cab.otrosN", { n: esperan }) : t("comun.aLista");
  return (
    <button type="button" className="lado" data-desliza aria-label={dice} data-tip={dice} onClick={alAlternar}>
      {angosto ? <ArrowLeft size={18} strokeWidth={1.8} /> : <PanelLeft size={16} strokeWidth={1.8} />}
      {angosto && esperan ? (
        <b className="lado-n" aria-hidden="true">
          {esperan > 9 ? "9+" : esperan}
        </b>
      ) : null}
    </button>
  );
}
