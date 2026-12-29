// El logo pasa a ser cerebro cuando piensa y consola cuando trabaja: grande, y chico en la lista. Son los dibujos de verdad.
import { t } from "../../i18n";
import { Logo } from "../../hilo/Logos";
import type { DibujoProps, Escena } from "../tipos";
import { Celular, Lienzo, desde, useCargado, useEntrada } from "./partes";
import "./nuevas.css";

const ANCHO = 360;
const ALTO = 480;

function Contenido({ activa, quieto }: DibujoProps) {
  const cerebro = useCargado(() => import("../../hilo/cerebro/LogoCerebro"));
  const consola = useCargado(() => import("../../hilo/cerebro/LogoConsola"));
  const piensa = useEntrada(activa, quieto, "piensa" as const);
  const corre = useEntrada(activa, quieto, "corre" as const);
  const Cerebro = (tam: "grande" | "mini") => (cerebro ? <cerebro.LogoCerebro empresa="anthropic" estado={piensa} tam={tam} /> : <Logo empresa="anthropic" />);
  const Consola = (tam: "grande" | "mini") => (consola ? <consola.LogoConsola empresa="openai" estado={corre} tam={tam} /> : <Logo empresa="openai" />);
  const grandes = [
    { dibujo: Cerebro("grande"), palabra: t("qc.e.logo.piensa") },
    { dibujo: Consola("grande"), palabra: t("qc.e.logo.corre") },
  ];
  const chats = [
    { dibujo: Cerebro("mini"), nombre: t("qc.e.chat.titulo"), estado: t("qc.e.logo.piensa") },
    { dibujo: Consola("mini"), nombre: t("qc.e.lista.peluqueria"), estado: t("qc.e.logo.corre") },
  ];
  return (
    <>
      <div className="qce-dos">
        {grandes.map((g, i) => (
          <div key={i} className="qce-pieza qce-sube" style={desde(i * 0.12)}>
            <span className="qce-logazo">{g.dibujo}</span>
            <b>{g.palabra}</b>
          </div>
        ))}
      </div>
      <div className="qce-filas">
        {chats.map((c, i) => (
          <div key={i} className="qce-pieza qce-sube" style={desde(0.5 + i * 0.12)}>
            <span className="qce-logito">{c.dibujo}</span>
            <b>{c.nombre}</b>
            <small>{c.estado}</small>
          </div>
        ))}
      </div>
    </>
  );
}

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="logo" ancho={ANCHO} alto={ALTO}>
      <Celular>
        <Contenido {...p} />
      </Celular>
    </Lienzo>
  );
}

export const logo: Escena = {
  id: "logo",
  version: "0.4.18",
  aparato: "ambos",
  frase: "qc.e.logo.frase",
  ayuda: "qc.e.logo.ayuda",
  destino: "chat",
  ancho: ANCHO,
  alto: ALTO,
  dura: 2.4,
  Dibujo,
};
