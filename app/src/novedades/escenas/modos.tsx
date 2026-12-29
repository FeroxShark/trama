// Ultracode y Fast en el logo del botón del modelo: los dos modos grandes, y abajo donde de verdad se ven. El dibujo es el de la app.
import { ArrowUp, Mic, Paperclip } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "../../i18n";
import { Logo } from "../../hilo/Logos";
import type { DibujoProps, Escena } from "../tipos";
import { Celular, Lienzo, desde, useCargado } from "./partes";
import "./nuevas.css";

const ANCHO = 360;
const ALTO = 480;

function Contenido({ activa, quieto }: DibujoProps) {
  const modos = useCargado(() => import("../../hilo/ModosLogo"));
  const logo = <Logo empresa="anthropic" />;
  const poner = (estado: { ultracode?: boolean; fast?: boolean }, linea?: ReactNode) =>
    modos ? (
      <modos.ModosLogo chat="novedades" modelo="claude-opus-5-5" tapado={false} estado={activa || quieto ? estado : {}} linea={linea}>
        {logo}
      </modos.ModosLogo>
    ) : (
      logo
    );
  const tarjetas = [
    { estado: { ultracode: true }, nombre: t("esfuerzo.ultracode"), que: t("qc.e.modos.ultracode") },
    { estado: { fast: true }, nombre: t("esfuerzo.fast"), que: t("qc.e.modos.fast") },
  ];
  return (
    <>
      <div className="qce-modos">
        {tarjetas.map((m, i) => (
          <div key={m.nombre} className="qce-pieza qce-sube" style={desde(i * 0.15)}>
            <span className="qce-logo-modo">{poner(m.estado)}</span>
            <b>{m.nombre}</b>
            <small>{m.que}</small>
          </div>
        ))}
      </div>
      <div className="qce-caja">
        <div className="qce-texto">
          <span className="qce-vacio">{t("qc.e.caja.vacia")}</span>
        </div>
        <div className="qce-botones">
          <span className="qce-bt">
            <Paperclip size={21} />
          </span>
          <span className="qce-logo-caja">{poner({ ultracode: true, fast: true }, <b>Opus 5.5</b>)}</span>
          <span className="qce-estira" />
          <span className="qce-bt">
            <Mic size={21} />
          </span>
          <span className="qce-bt qce-enviar">
            <ArrowUp size={22} />
          </span>
        </div>
      </div>
    </>
  );
}

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="modos" ancho={ANCHO} alto={ALTO}>
      <Celular>
        <Contenido {...p} />
      </Celular>
    </Lienzo>
  );
}

export const modos: Escena = {
  id: "modos",
  version: "0.4.18",
  aparato: "ambos",
  frase: "qc.e.modos.frase",
  ayuda: "qc.e.modos.ayuda",
  destino: "chat",
  ancho: ANCHO,
  alto: ALTO,
  dura: 2,
  Dibujo,
};
