// La ventana de la computadora pasa por los tres estilos y queda en el último; abajo, los tres a la vez.
import { Bug, ChartColumn, Circle, GitBranch, Hand, History, Plus, Search, Settings, SquareKanban, X } from "lucide-react";
import { t } from "../../i18n";
import { Marca } from "../../barra/Marca";
import type { DibujoProps, Escena } from "../tipos";
import { Caja, Lienzo, TiraUso, desde } from "./partes";

const ANCHO = 520;
const ALTO = 430;
const GRANDE = 504;
const CHICA = (GRANDE - 16) / 3;
const ESTILOS = ["vidrio", "ventana", "islas"] as const;
/** Cuándo entra cada estilo en la ventana grande (el primero ya está). */
const ENTRA = [0, 0.7, 1.6];

/** Trama a 1366×768, achicada al ancho pedido. */
function Ventana({ estilo, ancho }: { estilo: (typeof ESTILOS)[number]; ancho: number }) {
  const proyectos = [t("qc.e.pc.peluqueria"), t("qc.e.pc.ajedrez"), t("qc.e.pc.recetario"), t("qc.e.pc.cumple"), t("qc.e.pc.huerta")];
  return (
    <div className={`qce-pc qce-pc-${estilo}`} style={{ transform: `scale(${ancho / 1366})` }}>
      <div className="qce-riel">
        <div className="qce-titulo">
          <Marca className="qce-marca" />
          <b>Trama</b>
        </div>
        <div className="qce-buscar">
          <Search size={16} />
          {t("qc.e.pc.buscar")}
          <i>
            <Plus size={18} />
          </i>
        </div>
        <small className="qce-rotulo">{t("qc.e.pc.calientes")}</small>
        <div className="qce-sel">
          <b>{t("qc.e.chat.titulo")}</b>
          <small>{t("qc.e.pc.modelo")}</small>
        </div>
        <small className="qce-rotulo">{t("qc.e.pc.demas")}</small>
        {proyectos.map((n, i) => (
          <div key={n} className="qce-proy">
            <i>{n.slice(0, 2)}</i>
            {n}
            <time>{["2 h", "1 d", "3 d", "6 d", "8 d"][i]}</time>
          </div>
        ))}
        <TiraUso />
        <div className="qce-nav">
          {[GitBranch, ChartColumn, History, SquareKanban, Bug, Settings].map((I, i) => (
            <I key={i} size={18} />
          ))}
        </div>
      </div>
      <div className="qce-chat">
        <div className="qce-titulo">
          <span>
            <b>{t("qc.e.chat.titulo")}</b>
            <small>{t("qc.e.pc.subtitulo")}</small>
          </span>
          <span className="qce-estira" />
          <em>{t("qc.e.pc.comoVa")}</em>
          <em>{t("qc.e.pc.flujo")}</em>
          <em>{t("qc.e.pc.archivar")}</em>
        </div>
        <div className="qce-msjs">
          <div className="qce-yo">{t("qc.e.pc.msj1")}</div>
          <div className="qce-el">{t("qc.e.pc.msj2")}</div>
          <div className="qce-el">{t("qc.e.pc.msj3")}</div>
          <div className="qce-yo">{t("qc.e.pc.msj4")}</div>
        </div>
        <Caja />
      </div>
      <div className="qce-mision">
        <div className="qce-titulo">
          <Circle size={18} />
          <b>{t("qc.e.pc.mision")}</b>
          <span className="qce-estira" />
          <X size={18} />
        </div>
        <div className="qce-espera">
          <Hand size={20} />
          <b>{t("qc.e.pc.pregunta")}</b>
        </div>
        <b className="qce-h">{t("qc.e.pc.tareas")}</b>
        <div className="qce-tareas">
          <i />
          <i />
          <i />
        </div>
        <b className="qce-h">{t("qc.e.pc.ayudantes")}</b>
        <p>{t("qc.e.pc.fotos")}</p>
        <p>{t("qc.e.pc.precios")}</p>
        <b className="qce-h">{t("qc.e.pc.hecho")}</b>
        <div className="qce-minis">
          <i />
          <i />
          <i />
        </div>
      </div>
    </div>
  );
}

function Contenido() {
  const nombres = [t("qc.e.estilos.vidrio"), t("qc.e.estilos.ventana"), t("qc.e.estilos.islas")];
  return (
    <>
      <div className="qce-monitor" style={{ width: GRANDE, height: (GRANDE * 768) / 1366 }}>
        {ESTILOS.map((e, i) => (
          <div key={e} className={i ? "qce-capa qce-entra" : "qce-capa"} style={desde(ENTRA[i])}>
            <Ventana estilo={e} ancho={GRANDE} />
          </div>
        ))}
      </div>
      <div className="qce-tres">
        {ESTILOS.map((e, i) => {
          // El resalte entra con su estilo y se va cuando entra el siguiente; el último se queda.
          const clase = i === 2 ? "qce-marcada qce-queda" : "qce-marcada qce-pasa";
          const demora = desde(ENTRA[i], { "--dura": `${(ENTRA[i + 1] ?? 0) - ENTRA[i]}s` });
          return (
            <div key={e} style={{ width: CHICA }}>
              <div className="qce-mini" style={{ height: (CHICA * 768) / 1366 }}>
                <div className="qce-capa">
                  <Ventana estilo={e} ancho={CHICA} />
                </div>
                <i className={clase} style={demora} />
              </div>
              <span className="qce-nombre">
                {nombres[i]}
                <b className={clase} style={demora}>
                  {nombres[i]}
                </b>
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="estilos" ancho={ANCHO} alto={ALTO}>
      <Contenido />
    </Lienzo>
  );
}

export const estilos: Escena = {
  id: "estilos",
  version: "0.3.99",
  aparato: "compu",
  frase: "qc.e.estilos.frase",
  ayuda: "qc.e.estilos.ayuda",
  destino: "apariencia",
  ancho: ANCHO,
  alto: ALTO,
  dura: 2.5,
  Dibujo,
};
