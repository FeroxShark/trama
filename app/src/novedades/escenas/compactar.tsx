// Un chat que se compacta: el logo se vuelve prensa, aprieta los mensajes y queda la tarjeta con el resumen. Es el dibujo de verdad.
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { Logo } from "../../hilo/Logos";
import type { FasePrensa } from "../../hilo/cerebro/prensa-logica";
import type { DibujoProps, Escena } from "../tipos";
import { Celular, Lienzo, desde, useCargado } from "./partes";
import "./nuevas.css";

const ANCHO = 360;
const ALTO = 480;
const LISTO = { n: 1, ok: true, antes: 820_000, despues: 40_000 };
const nada = () => {};

function Contenido({ activa, quieto }: DibujoProps) {
  const prensa = useCargado(() => import("../../hilo/cerebro/LogoPrensa"));
  const [fase, setFase] = useState<FasePrensa>(quieto ? "ok" : "logo");
  // Entra cuando la escena se ve; al salir de ella queda el final. Una sola vuelta y se queda en la tarjeta.
  useEffect(() => setFase((f) => (quieto ? "ok" : activa ? "entra" : f === "logo" ? f : "ok")), [activa, quieto]);
  const seguir = (f: FasePrensa) => setFase((x) => (f !== x ? x : f === "entra" ? "compacta" : f === "compacta" ? "ok" : x));
  const dibujo = (tam: "grande" | "mini") =>
    prensa ? <prensa.LogoPrensa empresa="anthropic" tam={tam} prensa={{ fase, desde: "logo", base: 0, cierre: fase === "logo" ? null : LISTO, alFin: tam === "grande" ? seguir : nada }} /> : <Logo empresa="anthropic" />;
  const listo = fase === "ok";
  return (
    <>
      <div className="qce-dos">
        <div className="qce-pieza qce-sube qce-prensa" style={desde(0)}>
          <span className="qce-logazo">{dibujo("grande")}</span>
          <b>{listo ? t("prensa.listo") : t("hace.compactandoConv")}</b>
          <small>{listo ? t("prensa.deA", { a: 820, b: 40 }) : "\u00a0"}</small>
        </div>
      </div>
      <div className="qce-filas">
        <div className="qce-pieza qce-sube" style={desde(0.25)}>
          <span className="qce-logito">{dibujo("mini")}</span>
          <b>{t("qc.e.chat.titulo")}</b>
          <small>{listo ? t("prensa.listo") : t("hace.compactando")}</small>
        </div>
        <div className="qce-pieza qce-sube" style={desde(0.37)}>
          <span className="qce-logito">
            <Logo empresa="openai" />
          </span>
          <b>{t("qc.e.lista.peluqueria")}</b>
          <small>{t("qc.e.lista.termino")}</small>
        </div>
      </div>
    </>
  );
}

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="compactar" ancho={ANCHO} alto={ALTO}>
      <Celular>
        <Contenido {...p} />
      </Celular>
    </Lienzo>
  );
}

export const compactar: Escena = {
  id: "compactar",
  version: "0.4.19",
  aparato: "ambos",
  frase: "qc.e.compactar.frase",
  ayuda: "qc.e.compactar.ayuda",
  destino: "chat",
  ancho: ANCHO,
  alto: ALTO,
  dura: 5.2,
  Dibujo,
};
