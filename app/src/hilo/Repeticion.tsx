// La repetición de un turno terminado: «Ver cómo lo hizo» abre encima del chat (que no se mueve) los momentos que salen de sus pasos
// (./repeticion-logica.ts). Nunca arranca sola; se pausa, se adelanta y se cierra con el dedo o con el teclado. Avanza con una sola
// animación (la barra del momento): sin abrirla no hay timers. Con movimiento reducido son cuadros fijos con «Siguiente».
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "motion/react";
import { Check, ChevronLeft, ChevronRight, Eye, FlaskConical, Globe, Image, Pause, Pencil, Play, RotateCcw, Search, Square, Terminal, Users, Wrench, X, type LucideIcon } from "lucide-react";
import type { Herramienta } from "../datos/contrato";
import { useFoco } from "../foco";
import { useAngosto } from "../angosto";
import { t, type Clave } from "../i18n";
import { useIdioma } from "../i18n/react";
import { decir } from "./actividad-logica";
import { urlDe } from "./adjuntos";
import { hayRepeticion, MAX_COSAS, momentosDe, duraciones, type Actividad, type Cierre, type Clase, type Comparacion, type Momento } from "./repeticion-logica";
import "./repeticion-estilos.css";

const ICONOS: Record<Clase, LucideIcon> = { leyo: Eye, miro: Image, busco: Search, web: Globe, cambio: Pencil, probo: FlaskConical, corrio: Terminal, delego: Users, otro: Wrench };
/** Cuántas tildes se dibujan como mucho, una por prueba que pasó. */
const TILDES = 24;

type Datos = { pasos: readonly Herramienta[]; respuesta?: string; parado?: boolean };

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tx = (clave: string) => (t as (k: Clave) => string)(clave as Clave);
/** «1 archivo leído» / «6 archivos leídos», sin el número: va aparte y grande. */
const rotulo = (clase: string, n: number) => tx(`rep.${clase}.${n === 1 ? "1" : "n"}`);

/** Lo que dice un momento, para quien lo escucha. */
function enPalabras(m: Momento): string {
  if (m.tipo === "comparo") return `${t("rep.comparo")}: ${m.nombre}`;
  if (m.tipo === "quedo") return [t("rep.quedo"), m.parado ? t("rep.parado") : "", m.texto].filter(Boolean).join(". ");
  if (m.tipo === "probo") {
    const c = m.cuentas;
    return [t("rep.probo"), c ? `${c.pasaron} ${rotulo("bien", c.pasaron)}` : "", c?.fallaron ? `${c.fallaron} ${rotulo("mal", c.fallaron)}` : "", m.fallo ? t("rep.fallo") : ""].filter(Boolean).join(", ");
  }
  return `${tx(`rep.${m.tipo}`)}: ${m.n} ${rotulo(m.tipo, m.n)}`;
}

function Titulo({ icono: I, children }: { icono: LucideIcon; children: string }) {
  return (
    <h3 className="rep-tit">
      <I size={16} strokeWidth={2.2} aria-hidden="true" />
      {children}
    </h3>
  );
}

const Cifra = ({ n, de }: { n: number; de: string }) => (
  <p className="rep-cifra">
    <b>{n}</b>
    <span>{de}</span>
  </p>
);

function Cosas({ m }: { m: Actividad }) {
  const archivos = m.tipo === "leyo" || m.tipo === "cambio" || m.tipo === "miro";
  const van = m.cosas.slice(0, MAX_COSAS);
  const mas = m.cosas.length - van.length;
  if (!van.length) return null;
  return (
    <ul className="rep-cosas" data-forma={archivos ? "fichas" : "renglones"}>
      {van.map((c, i) => (
        <li key={i} style={{ animationDelay: `${i * 80}ms` }}>
          {archivos ? decir(c, "v") : mayuscula(decir(c, "v"))}
        </li>
      ))}
      {mas > 0 ? <li className="rep-mas" style={{ animationDelay: `${van.length * 80}ms` }}>{t("rep.mas", { n: mas })}</li> : null}
    </ul>
  );
}

function Activo({ m }: { m: Actividad }) {
  if (m.tipo === "probo") {
    const c = m.cuentas;
    return (
      <>
        <Titulo icono={ICONOS.probo}>{t("rep.probo")}</Titulo>
        {c ? <Cifra n={c.pasaron} de={rotulo("bien", c.pasaron)} /> : null}
        {c && c.pasaron ? (
          <span className="rep-tildes" aria-hidden="true">
            {Array.from({ length: Math.min(TILDES, c.pasaron) }, (_, i) => (
              <Check key={i} size={14} strokeWidth={3} style={{ animationDelay: `${Math.min(i, 8) * 80}ms` }} />
            ))}
          </span>
        ) : null}
        {m.fallo || c?.fallaron ? (
          <p className="rep-aviso">
            <X size={14} strokeWidth={3} aria-hidden="true" />
            {c?.fallaron ? `${c.fallaron} ${rotulo("mal", c.fallaron)}` : t("rep.fallo")}
          </p>
        ) : null}
        {m.antesFallo ? <p className="rep-nota">{t("rep.antesFallo")}</p> : null}
        {m.n > 1 ? <p className="rep-nota">{t("rep.veces", { n: m.n })}</p> : null}
      </>
    );
  }
  return (
    <>
      <Titulo icono={ICONOS[m.tipo]}>{tx(`rep.${m.tipo}`)}</Titulo>
      <Cifra n={m.n} de={rotulo(m.tipo, m.n)} />
      <Cosas m={m} />
      {m.fallos ? (
        <p className="rep-aviso">
          <X size={14} strokeWidth={3} aria-hidden="true" />
          {m.fallos === 1 ? t("rep.error1") : t("rep.errores", { n: m.fallos })}
        </p>
      ) : null}
    </>
  );
}

/** La cortina: «ahora» entra desde la derecha y lo de adentro va al revés, así la imagen no se mueve. */
function Comparar({ m, quieta }: { m: Comparacion; quieta: boolean }) {
  return (
    <>
      <Titulo icono={Image}>{t("rep.comparo")}</Titulo>
      {quieta ? (
        <div className="rep-lado">
          <figure>
            <img src={urlDe(m.antes)} alt={`${t("rep.antes")}: ${m.nombre}`} />
            <figcaption>{t("rep.antes")}</figcaption>
          </figure>
          <figure>
            <img src={urlDe(m.ahora)} alt={`${t("rep.ahora")}: ${m.nombre}`} />
            <figcaption>{t("rep.ahora")}</figcaption>
          </figure>
        </div>
      ) : (
        <>
          <div className="rep-cortina">
            <img src={urlDe(m.antes)} alt={`${t("rep.antes")}: ${m.nombre}`} />
            <span className="rep-corte">
              <img src={urlDe(m.ahora)} alt={`${t("rep.ahora")}: ${m.nombre}`} />
            </span>
          </div>
          <p className="rep-cual" aria-hidden="true">
            <span data-cual="antes">{t("rep.antes")}</span>
            <span data-cual="ahora">{t("rep.ahora")}</span>
          </p>
        </>
      )}
      <p className="rep-nota rep-nombre">{m.nombre}</p>
    </>
  );
}

function Quedo({ m }: { m: Cierre }) {
  const p = m.pruebas;
  return (
    <>
      <Titulo icono={m.parado ? Square : Check}>{t("rep.quedo")}</Titulo>
      <ul className="rep-totales">
        {m.leidos ? (
          <li>
            <Eye size={15} aria-hidden="true" />
            {m.leidos} {rotulo("leyo", m.leidos)}
          </li>
        ) : null}
        {m.cambiados ? (
          <li>
            <Pencil size={15} aria-hidden="true" />
            {m.cambiados} {rotulo("cambio", m.cambiados)}
          </li>
        ) : null}
        {p ? (
          <li data-mal={p.fallo ? "" : undefined}>
            {p.fallo ? <X size={15} aria-hidden="true" /> : <FlaskConical size={15} aria-hidden="true" />}
            {p.cuentas
              ? [`${p.cuentas.pasaron} ${rotulo("bien", p.cuentas.pasaron)}`, p.cuentas.fallaron ? `${p.cuentas.fallaron} ${rotulo("mal", p.cuentas.fallaron)}` : ""].filter(Boolean).join(", ")
              : p.fallo
                ? t("rep.pruebaFallo")
                : t("rep.probo")}
          </li>
        ) : null}
        {m.fallos ? (
          <li data-mal="">
            <X size={15} aria-hidden="true" />
            {m.fallos === 1 ? t("rep.error1") : t("rep.errores", { n: m.fallos })}
          </li>
        ) : null}
        {m.parado ? (
          <li>
            <Square size={13} aria-hidden="true" />
            {t("rep.parado")}
          </li>
        ) : null}
      </ul>
      {m.texto ? (
        <div className="rep-dijo">
          <span>{t("rep.contesto")}</span>
          <p>{m.texto}</p>
        </div>
      ) : null}
    </>
  );
}

const frenar = (e: SyntheticEvent) => e.stopPropagation();

function Capa({ datos, alCerrar }: { datos: Datos; alCerrar: () => void }) {
  useIdioma();
  const quieta = !!useReducedMotion();
  // Una foto al abrir: si el chat sigue, lo que se está mirando no cambia debajo.
  const [momentos] = useState(() => momentosDe(datos.pasos, datos));
  const [ms] = useState(() => duraciones(momentos));
  const [k, setK] = useState(0);
  const [pausa, setPausa] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const barra = useRef<HTMLElement>(null);
  const principal = useRef<HTMLButtonElement>(null);
  const reloj = useRef<Animation | null>(null);
  const ultimo = momentos.length - 1;
  const fin = k >= ultimo;
  const ir = (n: number) => setK(Math.max(0, Math.min(ultimo, n)));

  useFoco(caja, { alCerrar, enfocar: false });
  useEffect(() => principal.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    const b = barra.current;
    if (quieta || fin || !b || typeof b.animate !== "function") return;
    const a = b.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: ms[k]!, easing: "linear", fill: "both" });
    a.onfinish = () => setK((x) => x + 1);
    reloj.current = a;
    return () => {
      a.onfinish = null;
      a.cancel();
      reloj.current = null;
    };
  }, [k, quieta, fin, ms]);
  useEffect(() => {
    if (pausa) reloj.current?.pause();
    else reloj.current?.play();
  }, [pausa, k]);

  const m = momentos[k];
  if (!m) return null;
  return createPortal(
    // Lo que pasa acá adentro no es del chat: por el portal, React se lo llevaría igual a sus manejadores.
    <div
      className="rep-velo"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) alCerrar();
      }}
      onPointerDown={frenar}
      onPointerOver={frenar}
      onWheel={frenar}
      onTouchStart={frenar}
      onTouchMove={frenar}
      onTouchEnd={frenar}
      onContextMenu={frenar}
    >
      <div
        ref={caja}
        className="rep"
        role="dialog"
        aria-modal="true"
        aria-label={t("rep.boton")}
        tabIndex={-1}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "ArrowRight") ir(k + 1);
          else if (e.key === "ArrowLeft") ir(k - 1);
          else if (e.key === " " && !(e.target as Element).closest("button")) setPausa((p) => !p);
          else return;
          e.preventDefault();
        }}
      >
        <div className="rep-segs" aria-hidden="true">
          {momentos.map((_, i) => (
            <span key={i} className="rep-seg" data-estado={i < k || (i === k && (fin || quieta)) ? "visto" : i === k ? "ahora" : undefined}>
              <i ref={i === k ? barra : undefined} />
            </span>
          ))}
        </div>
        <div className="rep-cab">
          <span className="rep-donde">{t("rep.de", { i: k + 1, n: momentos.length })}</span>
          <button type="button" className="rep-ctl" aria-label={t("rep.cerrar")} data-tip={t("rep.cerrar")} onClick={alCerrar}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {/* Un toque en el cuadro adelanta; con el teclado están los botones y las flechas. */}
        <div key={k} className="rep-escena" data-tipo={m.tipo} onClick={() => ir(k + 1)}>
          {m.tipo === "comparo" ? <Comparar m={m} quieta={quieta} /> : m.tipo === "quedo" ? <Quedo m={m} /> : <Activo m={m} />}
        </div>
        <span className="rep-oculto" role="status">
          {enPalabras(m)}
        </span>
        <div className="rep-pie">
          <button type="button" className="rep-ctl" disabled={k === 0} onClick={() => ir(k - 1)}>
            <ChevronLeft size={16} aria-hidden="true" />
            {t("rep.anterior")}
          </button>
          {quieta ? null : (
            <button
              ref={principal}
              type="button"
              className="rep-ctl"
              onClick={() => {
                if (!fin) return setPausa((p) => !p);
                setPausa(false);
                setK(0);
              }}
            >
              {fin ? <RotateCcw size={16} aria-hidden="true" /> : pausa ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
              {fin ? t("rep.otraVez") : pausa ? t("rep.seguir") : t("rep.pausar")}
            </button>
          )}
          <button ref={quieta ? principal : undefined} type="button" className="rep-ctl" onClick={() => (fin ? alCerrar() : ir(k + 1))}>
            {fin ? t("rep.cerrar") : t("rep.siguiente")}
            {fin ? <X size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** El botón chico y, al tocarlo, la repetición. Sin pasos no hay nada. `visible`: en un turno viejo sólo se ofrece con su lista abierta. */
export function BotonRepeticion({ visible = true, enRenglon = false, ...datos }: Datos & { visible?: boolean; enRenglon?: boolean }) {
  useIdioma();
  const angosto = useAngosto();
  const [abierta, setAbierta] = useState(false);
  if ((!visible && !abierta) || !hayRepeticion(datos.pasos)) return null;
  return (
    <div className="rep-fila" onClick={frenar}>
      <button
        type="button"
        className="rep-boton"
        aria-haspopup="dialog"
        aria-label={t("rep.boton")}
        onClick={(e) => {
          e.stopPropagation();
          setAbierta(true);
        }}
      >
        <RotateCcw size={13} strokeWidth={2.4} aria-hidden="true" />
        {/* Al lado del renglón de pasos, en el celular no entra la frase entera. */}
        <span>{enRenglon && angosto ? t("rep.corto") : t("rep.boton")}</span>
      </button>
      {abierta ? <Capa datos={datos} alCerrar={() => setAbierta(false)} /> : null}
    </div>
  );
}
