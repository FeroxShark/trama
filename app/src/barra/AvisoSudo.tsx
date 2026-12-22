// «N comandos esperan sudo», arriba en el riel (AvisosRiel.tsx): abre la lista para resolverlos de corrido (hilo/ColaSudo.tsx), también en el
// celular. En Windows dice cuántos hay para copiar en una ventana de administrador. Sin nada esperando, o con el panel apagado, no se ve.
import { ShieldAlert } from "lucide-react";
import { memo } from "react";
import { abrirColaSudo, useEsperaSudo } from "../hilo/sudo-espera-vivo";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";

export const AvisoSudo = memo(function AvisoSudo() {
  useIdioma();
  const { espera } = useEsperaSudo();
  const n = espera ? espera.pedidos.length + espera.tablero.length : 0;
  if (!espera || !n) return null;
  const texto = espera.modo === "copiar" ? (n === 1 ? t("sudo.colaAdmin1") : t("sudo.colaAdmin", { n })) : n === 1 ? t("sudo.colaAviso1") : t("sudo.colaAviso", { n });
  return (
    <div className="avc" data-aviso-sudo={n}>
      <button type="button" className="avc-b" aria-haspopup="dialog" onClick={abrirColaSudo}>
        <ShieldAlert size={12} strokeWidth={2} aria-hidden="true" />
        {texto}
      </button>
    </div>
  );
});
