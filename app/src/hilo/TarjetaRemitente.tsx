// Lo que un agente le mandó a este líder por el MCP de Trama: un renglón de aviso (avisos-llegada.ts), con quién lo
// mandó, el enlace a su chat y el texto, plegado si es largo. Sin Editar ni Reenviar: no lo escribió la persona.
import { useState } from "react";
import { Mail, MessagesSquare } from "lucide-react";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import type { Remitente } from "../../electron/mensaje-lider.ts";
import { esLargo } from "./remitente-logica";
import { Texto } from "./Texto";
import { Llegada, MarcaAviso, type DatosLlegada } from "./avisos-llegada";
import "./tarjeta-remitente.css";

export const nombreRemitente = (r: Remitente): string => {
  if (r.worker) return r.worker.proyecto ? t("remitente.worker", { p: r.worker.proyecto }) : t("remitente.workerSin");
  return r.nombre ?? t("remitente.otro");
};

export function TarjetaRemitente({ remitente, texto, enCola, alAbrir, llega }: { remitente: Remitente; texto: string; enCola?: true; alAbrir?: (id: string) => void; llega?: DatosLlegada }) {
  useIdioma();
  const [abierta, setAbierta] = useState(() => MODO.captura !== null && MODO.variante === "remitente-abierto");
  const largo = esLargo(texto);
  const nombre = nombreRemitente(remitente);
  const sid = remitente.sid;
  const de = t("remitente.de", { n: nombre });
  return (
    <Llegada llega={llega} texto={`${de}. ${texto.replace(/\s+/g, " ").slice(0, 280)}`}>
      <div className="av av-fila av-msg sis-rem" data-n="msg" data-remitente="">
        <MarcaAviso quien={sid ?? remitente.worker?.corrida} n="msg" generico={MessagesSquare} Chapa={Mail} />
        <div className="av-tx">
          <div className="av-l1">
            <span className="av-pal sis-rem-de">{de}</span>
            {enCola ? <span className="sis-rem-cola">{t("remitente.cola")}</span> : null}
          </div>
          {largo && !abierta ? <p className="sis-rem-corte">{texto.replace(/\s+/g, " ")}</p> : <div className="el sis-rem-t"><Texto texto={texto} vivo={false} /></div>}
          {largo ? (
            <button type="button" className="sis-rem-mas" aria-expanded={abierta} onClick={() => setAbierta((v) => !v)}>
              {t(abierta ? "remitente.menos" : "remitente.mas")}
            </button>
          ) : null}
        </div>
        {sid && alAbrir ? (
          <span className="av-botones">
            <button type="button" className="sis-aviso-ver sis-rem-abrir" aria-label={t("remitente.abrirChat", { n: nombre })} onClick={() => alAbrir(sid)}>
              {t("remitente.abrir")}
            </button>
          </span>
        ) : null}
      </div>
    </Llegada>
  );
}
