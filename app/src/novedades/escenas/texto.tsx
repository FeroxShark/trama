// Se escribe, se cierra la app, se vuelve a abrir y el mensaje sigue en la caja.
import { t } from "../../i18n";
import { Marca } from "../../barra/Marca";
import type { DibujoProps, Escena } from "../tipos";
import { Cabecera, Caja, Celular, Dedo, Lienzo, Mensajes, desde } from "./partes";

const ANCHO = 360;
const ALTO = 480;
const ESCRIBIR = 0.8;

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="texto" ancho={ANCHO} alto={ALTO}>
      <Celular>
        <Contenido />
      </Celular>
    </Lienzo>
  );
}

// Adentro del Lienzo, para que el idioma la vuelva a pintar.
function Contenido() {
  const letras = [...t("qc.e.borrador")];
  const paso = ESCRIBIR / letras.length;
  return (
    <>
      <div className="qce-inicio">
        <div className="qce-icono">
          <Marca />
        </div>
        <span>Trama</span>
      </div>
      <div className="qce-app">
        <Cabecera />
        <div className="qce-msjs">
          <Mensajes />
        </div>
        <Caja aro={2.45}>
          {letras.map((c, i) => (
            <span key={i} className="qce-tecleo" style={desde(i * paso, { "--paso": `${paso}s` })}>
              {c}
            </span>
          ))}
          <i className="qce-cursor" style={desde(ESCRIBIR)} />
        </Caja>
      </div>
      <Dedo d={1.65} x={ANCHO / 2} y={ALTO / 2 - 12} />
    </>
  );
}

export const texto: Escena = {
  id: "texto",
  version: "0.4.0",
  aparato: "ambos",
  frase: "qc.e.texto.frase",
  ayuda: "qc.e.texto.ayuda",
  destino: "chat",
  ancho: ANCHO,
  alto: ALTO,
  dura: 2.9,
  Dibujo,
};
