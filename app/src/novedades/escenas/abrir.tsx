// El renglón tocado crece hasta ser el chat: su título viaja a la cabecera.
import { t } from "../../i18n";
import type { DibujoProps, Escena } from "../tipos";
import { Cabecera, Caja, Celular, Dedo, Lienzo, Mensajes, desde } from "./partes";
import "./abrir-estilos.css";

const ANCHO = 360;
const ALTO = 480;
/** Cuándo se toca el renglón; de ahí en más, se abre. */
const TOQUE = 0.7;

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="abrir" ancho={ANCHO} alto={ALTO}>
      <Celular
        encima={
          <>
            <div className="qce-ab-lista" style={desde(TOQUE + 0.55)}>
              <strong>Trama</strong>
              <div className="qce-ab-fila">{t("qc.e.abrir.otro")}</div>
              <div className="qce-ab-fila" />
              <div className="qce-ab-fila">{t("qc.e.abrir.otro2")}</div>
            </div>
            <i className="qce-ab-placa" style={desde(TOQUE + 0.35)} />
            <b className="qce-ab-titulo" style={desde(TOQUE + 0.35)}>
              {t("qc.e.chat.titulo")}
            </b>
            <Dedo d={TOQUE - 0.25} x={150} y={188} />
          </>
        }
      >
        <Cabecera />
        <div className="qce-msjs">
          <Mensajes />
        </div>
        <Caja />
      </Celular>
    </Lienzo>
  );
}

export const abrir: Escena = {
  id: "abrir",
  version: "0.4.22",
  aparato: "ambos",
  frase: "qc.e.abrir.frase",
  ayuda: "qc.e.abrir.ayuda",
  destino: "chat",
  ancho: ANCHO,
  alto: ALTO,
  dura: 2,
  Dibujo,
};
