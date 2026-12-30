// «Mientras dormías»: al volver, la tarjeta con lo que trabajó cada chat y el botón de lo que quedó para elegir.
import { Moon } from "lucide-react";
import { t } from "../../i18n";
import type { DibujoProps, Escena } from "../tipos";
import { Cabecera, Celular, Dedo, Lienzo, desde } from "./partes";
import "./nuevas.css";

const ANCHO = 360;
const ALTO = 480;

function Contenido() {
  return (
    <>
      <Cabecera />
      <div className="qce-tarjeta qce-sube" style={desde(0.2)}>
        <Moon size={28} strokeWidth={1.8} aria-hidden="true" />
        <b>{t("dormias.titulo")}</b>
        <span>{t("dormias.trabajaronN", { n: 3 })}</span>
        <span>{t("dormias.termino")}</span>
        <span>{t("dormias.pregunta")}</span>
        <p>{t("dormias.paraElegir", { n: 1 })}</p>
      </div>
    </>
  );
}

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="dormias" ancho={ANCHO} alto={ALTO}>
      <Celular encima={<Dedo d={1.2} x={ANCHO / 2} y={ALTO - 120} />}>
        <Contenido />
      </Celular>
    </Lienzo>
  );
}

export const dormias: Escena = {
  id: "dormias",
  version: "0.4.22",
  aparato: "ambos",
  frase: "qc.e.dormias.frase",
  ayuda: "qc.e.dormias.ayuda",
  destino: "chat",
  ancho: ANCHO,
  alto: ALTO,
  dura: 1.8,
  Dibujo,
};
