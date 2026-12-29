// Lo que comparten las escenas: el lienzo que manda la animación y las piezas de Trama redibujadas. Todo es decorativo.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, ArrowUp, Check, Cpu, Ellipsis, Mic, PanelRight, Paperclip, TriangleAlert } from "lucide-react";
import { t } from "../../i18n";
import { useIdioma } from "../../i18n/react";
import type { DibujoProps } from "../tipos";
import "./comun.css";

/** La demora de una pieza, en segundos, como estilo. */
export const desde = (s: number, extra?: Record<string, string | number>) => ({ "--d": `${s}s`, ...extra }) as CSSProperties;

/**
 * El CSS dibuja el cuadro final; las animaciones (`from` → eso) sólo existen fuera de él.
 * `corre`: la escena que se ve. `inicio`: todavía no se vio (pausada en cero). `final`: quieta, o ya se vio.
 */
export function Lienzo({ id, ancho, alto, activa, quieto, children }: DibujoProps & { id: string; ancho: number; alto: number; children: ReactNode }) {
  useIdioma();
  const [vista, setVista] = useState(activa);
  if (activa && !vista) setVista(true);
  const cuadro = quieto ? "final" : activa ? "corre" : vista ? "final" : "inicio";
  return (
    <div className={`qce qce-e-${id}`} data-cuadro={cuadro} style={{ width: ancho, height: alto }} aria-hidden="true">
      {children}
    </div>
  );
}

/** Un dibujo real de Trama (cerebro, consola, modos), pedido recién cuando la escena se dibuja; mientras, no hay nada. */
export function useCargado<T>(cargar: () => Promise<T>): T | null {
  const [modulo, setModulo] = useState<T | null>(null);
  useEffect(() => {
    let vivo = true;
    void cargar().then((m) => vivo && setModulo(() => m), () => {});
    return () => {
      vivo = false;
    };
  }, []);
  return modulo;
}

/** El estado del cerebro o la consola: entra cuando la escena se ve, queda puesto al salir de ella y antes de verla es el logo. */
export function useEntrada<E extends string>(activa: boolean, quieto: boolean, puesto: E): E | "entra" | "logo" {
  const [vista, setVista] = useState(activa);
  if (activa && !vista) setVista(true);
  if (quieto) return puesto;
  return activa ? "entra" : vista ? puesto : "logo";
}

/** El toque: un dedo que aparece, aprieta y se va. */
export const Dedo = ({ d, x, y }: { d: number; x: number; y: number }) => <i className="qce-dedo" style={desde(d, { left: x, top: y })} />;

/** El teléfono: `detras` es lo que queda a la vista si la app se va; `encima`, lo que no se mueve con ella. */
export const Celular = ({ children, detras, encima }: { children: ReactNode; detras?: ReactNode; encima?: ReactNode }) => (
  <div className="qce-cel">
    {detras}
    <div className="qce-app">{children}</div>
    {encima}
  </div>
);

/** El encabezado y los avisos del chat abierto. */
export const Cabecera = () => (
  <div className="qce-cab">
    <ArrowLeft size={22} />
    <span>
      <b>{t("qc.e.chat.titulo")}</b>
      <small>{t("qc.e.chat.proyecto")}</small>
    </span>
    <span className="qce-estira" />
    <PanelRight size={20} />
    <Ellipsis size={20} />
  </div>
);

/** La franja de ayudantes; `abiertos` muestra también en qué andan. */
export const Avisos = ({ abiertos }: { abiertos?: boolean }) => (
  <div className={abiertos ? "qce-avisos qce-abiertos" : "qce-avisos"}>
    <i className="qce-fondo-alto" />
    <i className="qce-fondo-bajo" />
    <p>
      <Cpu size={16} />
      {t("qc.e.teclado.ayudantes")}
    </p>
    <p className="qce-segunda">{t("qc.e.teclado.tarea")}</p>
  </div>
);

export const Mensajes = () => (
  <>
    <div className="qce-yo">{t("qc.e.chat.pregunta")}</div>
    <div className="qce-el">{t("qc.e.chat.respuesta")}</div>
  </>
);

/** La caja de escribir. `aro`: el resalte que entra al final. */
export function Caja({ children, aro, className = "" }: { children?: ReactNode; aro?: number; className?: string }) {
  return (
    <div className={`qce-caja ${className}`}>
      <div className="qce-texto">{children ?? <span className="qce-vacio">{t("qc.e.caja.vacia")}</span>}</div>
      <div className="qce-botones">
        {aro !== undefined && <i className="qce-aro" style={desde(aro)} />}
        <span className="qce-bt">
          <Paperclip size={21} />
        </span>
        <span className="qce-modelo">
          Opus <small>{t("qc.e.caja.esfuerzo")}</small>
        </span>
        <span className="qce-estira" />
        <span className="qce-bt">
          <Mic size={21} />
        </span>
        <span className="qce-bt qce-enviar">
          <ArrowUp size={22} />
        </span>
      </div>
    </div>
  );
}

const SUBS = [
  { nombre: "Claude", letra: "C", color: "var(--carpeta)", usado: 42 },
  { nombre: "ChatGPT", letra: "G", color: "var(--texto-2)", usado: 91 },
  { nombre: "Gemini", letra: "✦", color: "var(--acento)", usado: 18 },
  { nombre: null, letra: "O", color: "var(--ok)", usado: 0 },
];

const Letra = ({ s }: { s: (typeof SUBS)[number] }) => (
  <i className="qce-letra" style={{ background: s.color }}>
    {s.letra}
  </i>
);

/** La tira «Uso» del pie de la lista. */
export const TiraUso = () => (
  <div className="qce-uso">
    <b>{t("qc.e.uso.tira")}</b>
    {SUBS.map((s) => (
      <span key={s.letra}>
        <Letra s={s} />
        <em>
          <u className={s.usado > 80 ? "qce-poco" : ""} style={{ height: `${s.usado}%` }} />
        </em>
        <small>{s.usado || "–"}</small>
      </span>
    ))}
  </div>
);

/** La hoja con una fila por suscripción; las barras se llenan de a una desde `d`. */
export function HojaUso({ d }: { d: number }) {
  const estados = [t("qc.e.uso.lunes"), t("qc.e.uso.poco"), t("qc.e.uso.sobra"), t("qc.e.uso.sinTope")];
  const vuelve = [t("qc.e.uso.vuelveHora"), t("qc.e.uso.vuelveSabado"), t("qc.e.uso.vuelveJueves"), ""];
  return (
    <>
      <strong>{t("qc.e.uso.titulo")}</strong>
      {SUBS.map((s, i) => {
        const poco = s.usado > 80;
        return (
          <div key={s.letra} className={`qce-sub ${poco ? "qce-poco" : ""}`}>
            <Letra s={s} />
            <b>{s.nombre ?? t("qc.e.uso.gratis")}</b>
            <span className="qce-estado">
              {poco ? <TriangleAlert size={15} /> : <Check size={15} />}
              {estados[i]}
            </span>
            <span className="qce-barra">
              <i style={desde(d + i * 0.09, { "--p": s.usado / 100 })} />
            </span>
            <small>{s.usado ? t("qc.e.uso.usado", { n: s.usado }) : t("qc.e.uso.gratis")}</small>
            <small className="qce-vuelve">{vuelve[i]}</small>
          </div>
        );
      })}
    </>
  );
}
