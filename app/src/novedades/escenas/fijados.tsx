// Fijar un chat: se mantiene apretado, «Fijar arriba», el renglón sube a «Fijados»; los demás se enfrían y se van, él queda.
import { Pencil, Pin, Snowflake, Zap } from "lucide-react";
import { t } from "../../i18n";
import type { DibujoProps, Escena } from "../tipos";
import { Celular, Dedo, Lienzo, desde } from "./partes";
import "./nuevas.css";
import "./fijados-escena.css";

const ANCHO = 360;
const ALTO = 360;
/** Cuándo viaja el renglón, cuándo se enfrían los demás y cuándo se van. */
const [VIAJA, FRIO, SE_VAN] = [1.9, 2.9, 3.8];

const Calor = () => (
  <>
    <Zap size={14} />
    {t("qc.e.fijados.calor")}
  </>
);

/** Uno de los que quedan abajo: primero caliente, después frío, al final se va. */
const Otro = ({ k, color, n }: { k: "uno" | "dos"; color: string; n: number }) => (
  <div className={`qce-fj-fila qce-fj-frio qce-fj-${k}`} style={desde(SE_VAN + n * 0.15)}>
    <i className="qce-letra" style={{ background: color }} />
    <b>{t(`qc.e.fijados.${k}`)}</b>
    <small>
      <span className="qce-fj-antes" style={desde(FRIO + n * 0.15)}>
        <Calor />
      </span>
      <span className="qce-aparecer" style={desde(FRIO + n * 0.15)}>
        <Snowflake size={14} />
        {t("qc.e.fijados.frio")}
      </span>
    </small>
  </div>
);

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="fijados" ancho={ANCHO} alto={ALTO}>
      <Celular
        encima={
          <>
            <div className="qce-fj-menu" style={desde(0.8)}>
              <p>
                <Pin size={18} />
                {t("menu.anclar")}
              </p>
              <p>
                <Pencil size={18} />
                {t("menu.renombrar")}
              </p>
            </div>
            <Dedo d={0.35} x={150} y={264} />
            <Dedo d={1.3} x={214} y={176} />
          </>
        }
      >
        <strong>Trama</strong>
        <h3 className="qce-fj-tit qce-aparecer" style={desde(VIAJA)}>
          <Pin size={15} />
          {t("fijados.titulo")}
        </h3>
        <i className="qce-fj-caja qce-aparecer" style={desde(VIAJA)} />
        <div className="qce-fj-abajo" style={desde(VIAJA)}>
          <h3 className="qce-fj-tit qce-fj-frio" style={desde(SE_VAN)}>
            <Zap size={15} />
            {t("calientes.titulo")}
          </h3>
          <Otro k="uno" color="var(--probar)" n={0} />
          <Otro k="dos" color="var(--carpeta)" n={1} />
        </div>
        <div className="qce-fj-fila qce-fj-elegido" style={desde(VIAJA)}>
          <i className="qce-letra" style={{ background: "var(--acento)" }} />
          <b>{t("qc.e.fijados.fijado")}</b>
          <small>
            <span className="qce-fj-antes" style={desde(FRIO)}>
              <Calor />
            </span>
            <span className="qce-aparecer" style={desde(FRIO)}>
              {t("qc.e.fijados.hace")}
            </span>
          </small>
        </div>
      </Celular>
    </Lienzo>
  );
}

export const fijados: Escena = {
  id: "fijados",
  version: "0.4.24",
  aparato: "ambos",
  frase: "qc.e.fijados.frase",
  ayuda: "qc.e.fijados.ayuda",
  destino: "chat",
  ancho: ANCHO,
  alto: ALTO,
  dura: 4.5,
  Dibujo,
};
