// La franja de etapas: los ayudantes pasan de buscar a escribir, probar y terminar, arriba del chat.
import { t } from "../../i18n";
import { Logo } from "../../hilo/Logos";
import { ETAPAS } from "../../hilo/etapas/etapas-logica";
import { ICONO_LUGAR } from "../../hilo/etapas/iconos";
import "../../hilo/etapas/franja-estilos.css";
import type { DibujoProps, Escena } from "../tipos";
import { Celular, Lienzo, desde } from "./partes";
import "./nuevas.css";

const ANCHO = 360;
const ALTO = 480;
/** En qué etapa queda cada uno al final. */
const DONDE = { busca: ["google"], escribe: ["anthropic"], prueba: ["openai"], revisa: [], listo: ["anthropic"] } as const;

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="etapas" ancho={ANCHO} alto={ALTO}>
      <Celular>
        <div className="qce-cab">
          <span>
            <b>{t("qc.e.pc.precios")}</b>
          </span>
        </div>
        <div className="franja qce-franja">
          <div className="fr-cinta">
            {ETAPAS.map((e, i) => {
              const Icono = ICONO_LUGAR[e];
              return (
                <span key={e} className="fr-paso qce-sube" style={desde(0.2 + i * 0.25)} data-lugar={e} data-hay={DONDE[e].length ? "" : undefined}>
                  <span className="fr-nodo">
                    <Icono size={14} strokeWidth={2.2} />
                  </span>
                  <span className="fr-txt">
                    <b>{t(`etapas.${e}`)}</b>
                    <span className="fr-logos">
                      {DONDE[e].map((empresa, k) => (
                        <span key={k} className="fr-logo">
                          <Logo empresa={empresa} />
                        </span>
                      ))}
                    </span>
                  </span>
                </span>
              );
            })}
          </div>
        </div>
        <p className="qce-pidio">{t("qc.e.etapas.pedido")}</p>
      </Celular>
    </Lienzo>
  );
}

export const etapas: Escena = {
  id: "etapas",
  version: "0.4.22",
  aparato: "ambos",
  frase: "qc.e.etapas.frase",
  ayuda: "qc.e.etapas.ayuda",
  destino: null,
  ancho: ANCHO,
  alto: ALTO,
  dura: 2,
  Dibujo,
};
