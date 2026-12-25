// Se toca «Uso» y sube la hoja con todas las suscripciones.
import { Check, Hand, Plus, Search } from "lucide-react";
import { t } from "../../i18n";
import { Marca } from "../../barra/Marca";
import type { DibujoProps, Escena } from "../tipos";
import { Celular, Dedo, HojaUso, Lienzo, TiraUso } from "./partes";

const ANCHO = 360;
const ALTO = 480;

function Contenido() {
  const chats = [
    { icono: <Hand size={20} />, nombre: t("qc.e.lista.peluqueria"), estado: t("qc.e.lista.espera"), hora: "6 min", tono: "qce-av" },
    { icono: <i className="qce-rueda" />, nombre: t("qc.e.chat.titulo"), estado: t("qc.e.lista.trabajando"), hora: "12 min", tono: "" },
    { icono: <Check size={20} />, nombre: t("qc.e.lista.ajedrez"), estado: t("qc.e.lista.termino"), hora: "27 min", tono: "qce-ok" },
    { icono: <Check size={20} />, nombre: t("qc.e.lista.recetario"), estado: t("qc.e.lista.termino"), hora: t("qc.e.lista.ayer"), tono: "qce-ok" },
    { icono: <Check size={20} />, nombre: t("qc.e.lista.cumple"), estado: t("qc.e.lista.termino"), hora: t("qc.e.lista.lunes"), tono: "qce-ok" },
  ];
  return (
    <>
      <div className="qce-cab">
        <Marca className="qce-marca" />
        <b>Trama</b>
        <span className="qce-estira" />
        <Search size={21} />
        <Plus size={23} />
      </div>
      <div className="qce-chats">
        {chats.map((c) => (
          <div key={c.nombre} className={c.tono}>
            <span>{c.icono}</span>
            <b>{c.nombre}</b>
            <time>{c.hora}</time>
            <small>{c.estado}</small>
          </div>
        ))}
      </div>
      <TiraUso />
      <div className="qce-velo" />
      <div className="qce-hoja">
        <HojaUso d={0.85} />
      </div>
    </>
  );
}

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="usos" ancho={ANCHO} alto={ALTO}>
      <Celular encima={<Dedo d={0.15} x={ANCHO / 2} y={ALTO - 40} />}>
        <Contenido />
      </Celular>
    </Lienzo>
  );
}

export const usos: Escena = {
  id: "usos",
  version: "0.3.99",
  aparato: "ambos",
  frase: "qc.e.usos.frase",
  ayuda: "qc.e.usos.ayuda",
  destino: "uso",
  ancho: ANCHO,
  alto: ALTO,
  dura: 2.3,
  Dibujo,
};
