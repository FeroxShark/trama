// Las rayitas del chat en el celular: una por mensaje tuyo y un rombo por decisión. Se toca la que espera y sale su tarjeta.
import { t } from "../../i18n";
import type { DibujoProps, Escena } from "../tipos";
import { Cabecera, Celular, Dedo, Lienzo, Mensajes, desde } from "./partes";
// Las marcas son las de verdad: las mismas clases que dibuja el chat.
import "../../hilo/tira-rayitas.css";
import "./nuevas.css";

const ANCHO = 360;
const ALTO = 480;
/** Dónde va cada marca, de arriba abajo; la que espera es la que se toca. */
const MARCAS = ["yo", "yo", "lista", "yo", "yo", "espera", "yo"] as const;
const PRIMERA = 96;
const PASO = 30;

const Marca = ({ que }: { que: (typeof MARCAS)[number] }) => (
  <span className={`ray-mk ray-mk-${que}`}>{que === "espera" ? <b>?</b> : null}</span>
);

function Contenido() {
  return (
    <>
      <Cabecera />
      <div className="qce-msjs qce-msjs-rayitas">
        <Mensajes />
      </div>
      <div className="qce-tira">
        {MARCAS.map((m, i) => (
          <span key={i} className="qce-aparecer" style={desde(i * 0.07, { top: PRIMERA + i * PASO })}>
            <Marca que={m} />
          </span>
        ))}
      </div>
      <div className="qce-tarjeta qce-sube" style={desde(1.35)}>
        <b>{t("qc.e.rayitas.pregunta")}</b>
        <span>{t("qc.e.rayitas.si")}</span>
        <span>{t("qc.e.rayitas.no")}</span>
        <p>
          <Marca que="espera" />
          {t("qc.e.rayitas.espera")}
        </p>
      </div>
      <div className="qce-clave">
        {([["yo", "qc.e.rayitas.yo"], ["espera", "qc.e.rayitas.espera"], ["lista", "qc.e.rayitas.lista"]] as const).map(([m, clave]) => (
          <span key={m}>
            <Marca que={m} />
            {t(clave)}
          </span>
        ))}
      </div>
    </>
  );
}

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="rayitas" ancho={ANCHO} alto={ALTO}>
      <Celular encima={<Dedo d={0.8} x={ANCHO - 18} y={PRIMERA + MARCAS.indexOf("espera") * PASO} />}>
        <Contenido />
      </Celular>
    </Lienzo>
  );
}

export const rayitas: Escena = {
  id: "rayitas",
  version: "0.4.18",
  aparato: "celu",
  frase: "qc.e.rayitas.frase",
  ayuda: "qc.e.rayitas.ayuda",
  destino: "chat",
  ancho: ANCHO,
  alto: ALTO,
  dura: 2.1,
  Dibujo,
};
