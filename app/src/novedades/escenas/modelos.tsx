// La hoja para elegir modelo: calidad contra gasto, una línea y una forma por suscripción. Un toque sube de un punto a otro mejor.
import { t } from "../../i18n";
import { Logo } from "../../hilo/Logos";
import type { DibujoProps, Escena } from "../tipos";
import { Celular, Dedo, Lienzo, desde } from "./partes";
import "./nuevas.css";

const ANCHO = 360;
const ALTO = 480;
type P = [number, number];
const LINEAS: { nombre: string; empresa: "anthropic" | "openai" | "google"; puntos: P[] }[] = [
  { nombre: "Claude", empresa: "anthropic", puntos: [[96, 118], [158, 78], [262, 48]] },
  { nombre: "ChatGPT", empresa: "openai", puntos: [[72, 140], [132, 122], [222, 100]] },
  { nombre: "Gemini", empresa: "google", puntos: [[42, 160], [88, 148], [168, 134]] },
];
const DE = LINEAS[0].puntos[1];
const A = LINEAS[0].puntos[2];

/** La forma de cada suscripción: círculo, rombo o cuadrado (no depende del color). */
const Forma = ({ i, x, y }: { i: number; x: number; y: number }) =>
  i === 0 ? <circle cx={x} cy={y} r="5" /> : i === 1 ? <path d={`M${x} ${y - 6}l6 6-6 6-6-6z`} /> : <rect x={x - 4.5} y={y - 4.5} width="9" height="9" />;

function Contenido() {
  return (
    <div className="qce-modelos">
      <b className="qce-tit">{t("qc.e.modelos.tarea")}</b>
      <div className="qce-grafico">
        <small>{t("qc.e.modelos.calidad")}</small>
        <svg viewBox="0 0 300 180" width="300" height="180">
          <path className="qce-eje" d="M16 6v168h278" />
          {LINEAS.map((l, i) => (
            <g key={l.nombre} className="qce-serie qce-aparecer" data-s={i} style={desde(0.1 + i * 0.2)}>
              <polyline points={l.puntos.map((p) => p.join(",")).join(" ")} />
              {l.puntos.map(([x, y]) => (
                <Forma key={x} i={i} x={x} y={y} />
              ))}
            </g>
          ))}
          {/* El aro va del punto de antes al elegido. */}
          <g transform={`translate(${A[0]} ${A[1]})`}>
            <circle className="qce-elegido" style={desde(1.15, { "--dx": `${DE[0] - A[0]}px`, "--dy": `${DE[1] - A[1]}px` })} r="11" />
          </g>
        </svg>
        <small className="qce-eje-x">{t("qc.e.modelos.gasto")}</small>
      </div>
      <div className="qce-leyenda">
        {LINEAS.map((l, i) => (
          <span key={l.nombre} data-s={i}>
            <svg viewBox="-7 -7 14 14" width="12" height="12">
              <Forma i={i} x={0} y={0} />
            </svg>
            <Logo empresa={l.empresa} />
            {l.nombre}
          </span>
        ))}
      </div>
      <p className="qce-veredicto qce-aparecer" style={desde(1.55)}>
        {t("qc.e.modelos.veredicto")}
      </p>
      <span className="qce-usar">{t("elegir.usar")}</span>
    </div>
  );
}

function Dibujo(p: DibujoProps) {
  // El dedo toca el punto al que se llega (el gráfico arranca en x 30, y 130 del lienzo).
  return (
    <Lienzo {...p} id="modelos" ancho={ANCHO} alto={ALTO}>
      <Celular encima={<Dedo d={0.9} x={30 + A[0]} y={121 + A[1]} />}>
        <Contenido />
      </Celular>
    </Lienzo>
  );
}

export const modelos: Escena = {
  id: "modelos",
  version: "0.4.18",
  aparato: "ambos",
  frase: "qc.e.modelos.frase",
  ayuda: "qc.e.modelos.ayuda",
  destino: "modelos",
  ancho: ANCHO,
  alto: ALTO,
  dura: 2,
  Dibujo,
};
