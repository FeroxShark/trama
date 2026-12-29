// La pantalla de un ayudante: qué le pidieron, su logo trabajando, lo que tiene entre manos y lo que ya hizo.
import { ArrowLeft, Ellipsis, Eye, Pencil, Search } from "lucide-react";
import { t } from "../../i18n";
import { Logo } from "../../hilo/Logos";
import type { DibujoProps, Escena } from "../tipos";
import { Celular, Lienzo, desde, useCargado, useEntrada } from "./partes";
import "./nuevas.css";

const ANCHO = 360;
const ALTO = 480;

function Contenido({ activa, quieto }: DibujoProps) {
  const cerebro = useCargado(() => import("../../hilo/cerebro/LogoCerebro"));
  const piensa = useEntrada(activa, quieto, "piensa" as const);
  const hechos = [
    { Icono: Eye, texto: t("qc.e.ayudante.leyo") },
    { Icono: Pencil, texto: t("qc.e.ayudante.cambio") },
    { Icono: Search, texto: t("qc.e.ayudante.revisa") },
  ];
  return (
    <>
      <div className="qce-cab">
        <ArrowLeft size={22} />
        <span>
          <b>{t("qc.e.pc.precios")}</b>
          <small>{t("qc.e.ayudante.estado")}</small>
        </span>
        <span className="qce-estira" />
        <Ellipsis size={20} />
      </div>
      <p className="qce-pidio">{t("qc.e.ayudante.pedido")}</p>
      <div className="qce-escenario">
        <span className="qce-logazo">{cerebro ? <cerebro.LogoCerebro empresa="anthropic" estado={piensa} tam="grande" /> : <Logo empresa="anthropic" />}</span>
        <div className="qce-mano qce-sube" style={desde(0.4)}>
          <p>
            <Pencil size={15} />
            <b>{t("qc.e.ayudante.archivo")}</b>
          </p>
          <span data-que="menos">− {t("qc.e.ayudante.antes")}</span>
          <span data-que="mas">+ {t("qc.e.ayudante.despues")}</span>
        </div>
        <b className="qce-frase-mano">{t("qc.e.ayudante.haciendo")}</b>
      </div>
      <div className="qce-linea-t">
        <b>{t("qc.e.ayudante.hizo")}</b>
        <div>
          {hechos.map(({ Icono, texto }, i) => (
            <span key={i} className="qce-sube" style={desde(0.8 + i * 0.4)} data-ahora={i === hechos.length - 1 ? "" : undefined}>
              <i>
                <Icono size={17} />
              </i>
              <small>{texto}</small>
            </span>
          ))}
        </div>
      </div>
    </>
  );
}

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="ayudante" ancho={ANCHO} alto={ALTO}>
      <Celular>
        <Contenido {...p} />
      </Celular>
    </Lienzo>
  );
}

export const ayudante: Escena = {
  id: "ayudante",
  version: "0.4.18",
  aparato: "ambos",
  frase: "qc.e.ayudante.frase",
  ayuda: "qc.e.ayudante.ayuda",
  destino: null,
  ancho: ANCHO,
  alto: ALTO,
  dura: 2.3,
  Dibujo,
};
