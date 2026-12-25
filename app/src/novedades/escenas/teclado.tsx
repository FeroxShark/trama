// El teclado sube y la caja sube con él: el botón de mandar queda a la vista.
import { Cpu } from "lucide-react";
import { t } from "../../i18n";
import type { DibujoProps, Escena } from "../tipos";
import { Cabecera, Caja, Celular, Dedo, Lienzo, Mensajes } from "./partes";

const ANCHO = 360;
const ALTO = 480;
const FILAS = ["qwertyuiop", "asdfghjklñ", "zxcvbnm"];

function Contenido() {
  return (
    <>
      <Cabecera />
      <div className="qce-avisos">
        <i className="qce-fondo-alto" />
        <i className="qce-fondo-bajo" />
        <p>
          <Cpu size={16} />
          {t("qc.e.teclado.ayudantes")}
        </p>
        <p className="qce-segunda">{t("qc.e.teclado.tarea")}</p>
      </div>
      <div className="qce-msjs">
        <Mensajes />
      </div>
      <Caja aro={1}>
        {t("qc.e.borrador")}
        <i className="qce-cursor" />
      </Caja>
      <div className="qce-teclas">
        {FILAS.map((f, i) => (
          <div key={f}>
            {i === 2 && <kbd className="qce-k2">⇧</kbd>}
            {[...f].map((c) => (
              <kbd key={c}>{c}</kbd>
            ))}
            {i === 2 && <kbd className="qce-k2">⌫</kbd>}
          </div>
        ))}
        <div>
          <kbd className="qce-k2">?123</kbd>
          <kbd>,</kbd>
          <kbd className="qce-espacio">{t("qc.e.teclado.espacio")}</kbd>
          <kbd>.</kbd>
          <kbd className="qce-k2">↵</kbd>
        </div>
      </div>
      {/* Sobre el botón de mandar, ya con el teclado arriba. */}
      <Dedo d={1.55} x={ANCHO - 38} y={ALTO - 221 - 8 - 28} />
    </>
  );
}

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="teclado" ancho={ANCHO} alto={ALTO}>
      <Celular>
        <Contenido />
      </Celular>
    </Lienzo>
  );
}

export const teclado: Escena = {
  id: "teclado",
  version: "0.3.99",
  aparato: "celu",
  frase: "qc.e.teclado.frase",
  ayuda: "qc.e.teclado.ayuda",
  destino: null,
  ancho: ANCHO,
  alto: ALTO,
  dura: 2.2,
  Dibujo,
};
