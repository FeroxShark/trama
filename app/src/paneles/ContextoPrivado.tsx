// El panel derecho mientras se mira Privado: en vez de la «Misión» de un líder, la del modelo local (estado, internet, consultas y contexto).
// El marco es el del panel de contexto; el contenido es de src/privado/ (que no puede importar estilos de acá).
import { ArrowLeft, PanelRightClose } from "lucide-react";
import { useAngosto } from "../angosto";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { ResumenModelo } from "../privado/Modelo";
import "./contexto-panel.css";

export function ContextoPrivado({ alCerrar, acoplado = false }: { alCerrar: () => void; acoplado?: boolean }) {
  useIdioma();
  const angosto = useAngosto();
  return (
    <aside className="cs cp" aria-label={t("mision.titulo")} data-privado="" data-acoplado={acoplado ? "" : undefined}>
      {acoplado ? null : (
        <header className="cp-cab">
          <button type="button" className="lado" aria-label={angosto ? t("comun.aLista") : t("mision.ocultar")} data-tip={angosto ? t("comun.aLista") : t("mision.ocultar")} onClick={alCerrar}>
            {angosto ? <ArrowLeft size={18} strokeWidth={1.8} /> : <PanelRightClose size={16} strokeWidth={1.8} />}
          </button>
          <b>{t("mision.titulo")}</b>
        </header>
      )}
      <ResumenModelo />
    </aside>
  );
}
