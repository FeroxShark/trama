// La pantalla «Qué cambió»: las novedades de a una, a pantalla entera. Cada escena sólo se dibuja; acá se escala, se pasa y se sale.
// Se baja aparte (control.ts). Sin vueltas de requestAnimationFrame: el pase es una transición de `transform` y el tramo, una animación CSS.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as Puntero } from "react";
import { X } from "lucide-react";
import { useAtrasHoja, useAngosto } from "../angosto";
import { useFoco } from "../foco";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { useReducido } from "../movimiento";
import { alDeslizar, escalaDe } from "./logica";
import type { Destino, Escena } from "./tipos";
import "./que-cambio.css";

export type Salida = Destino | "historial" | null;
export type PropsQueCambio = {
  escenas: readonly Escena[];
  mas: number;
  alSalir: (salida: Salida) => void;
};

const CAPA = "que-cambio";
/** La captura abre en otra lámina con `HILOS_VARIANTE=paso3` (se junta con otras con un guion). */
const pasoDeCaptura = () => (MODO.captura === "que-cambio" ? Number(/paso(\d)/.exec(MODO.variante ?? "")?.[1] ?? 1) - 1 : 0);

export default function QueCambio({ escenas, mas, alSalir }: PropsQueCambio) {
  useIdioma();
  const n = escenas.length;
  const [paso, setI] = useState(pasoDeCaptura);
  const i = Math.min(Math.max(paso, 0), n - 1);
  const quieto = useReducido();
  const angosto = useAngosto();
  const raiz = useRef<HTMLDivElement>(null);
  const pista = useRef<HTMLDivElement>(null);

  // Todas las salidas pasan por el mismo lugar; en el celular, además, gastan la entrada del historial («atrás»).
  const salida = useRef<Salida>(null);
  const saliendo = useRef(false);
  const irse = () => alSalir(salida.current);
  useAtrasHoja(true, irse, CAPA);
  const salir = (a: Salida = null) => {
    if (saliendo.current) return;
    saliendo.current = true;
    salida.current = a;
    if (history.state?.tramaCapa === CAPA) history.back();
    else irse();
  };

  const ir = (j: number) => setI(Math.min(Math.max(j, 0), n - 1));
  const seguir = () => (i === n - 1 ? salir() : ir(i + 1));

  useFoco(raiz, { alCerrar: () => salir(), enfocar: "raiz" });
  const teclas = useRef((_: KeyboardEvent) => {});
  teclas.current = (e) => {
    // La pregunta de salir va encima de todo: sus teclas son de ella.
    if (document.querySelector("[data-encima]") !== raiz.current || e.ctrlKey || e.metaKey || e.altKey || e.key === "Tab" || e.key === "Escape") return;
    // Lo de abajo (la barra y sus atajos) no se mueve a ciegas.
    e.stopPropagation();
    if (e.key === "ArrowRight") ir(i + 1);
    else if (e.key === "ArrowLeft") ir(i - 1);
    else if (e.key === "Enter" && document.activeElement === raiz.current) seguir();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => teclas.current(e);
    addEventListener("keydown", f, true);
    return () => removeEventListener("keydown", f, true);
  }, []);

  // Deslizar: la lámina sigue al dedo (sin pasar por React) y al soltar pasa o vuelve.
  const desde = useRef<number | null>(null);
  const correr = (e: Puntero) => {
    if (desde.current === null || !pista.current) return;
    const dx = e.clientX - desde.current;
    // En las puntas cede un tercio: se nota que no hay más.
    const frena = (i === 0 && dx > 0) || (i === n - 1 && dx < 0) ? 0.33 : 1;
    pista.current.style.setProperty("--qc-arr", `${dx * frena}px`);
    pista.current.toggleAttribute("data-arrastra", Math.abs(dx) > 4);
  };
  const soltar = (e: Puntero, vale: boolean) => {
    if (desde.current === null) return;
    const dx = e.clientX - desde.current;
    desde.current = null;
    pista.current?.style.removeProperty("--qc-arr");
    pista.current?.removeAttribute("data-arrastra");
    if (vale) ir(alDeslizar(i, n, dx));
  };

  const e = escenas[i];
  const ultima = i === n - 1;
  const aca = e.aparato === "ambos" || e.aparato === (angosto ? "celu" : "compu");
  const probar = aca ? e.destino : null;

  return (
    <div ref={raiz} className="qc" role="dialog" aria-modal="true" aria-label={t("qc.nombre")} tabIndex={-1} data-encima>
      <div className="qc-arriba">
        <div className="qc-tramos" aria-hidden="true">
          {escenas.map((x, j) => (
            <i key={x.id} data-tramo={j < i ? "hecho" : j === i ? "actual" : "falta"} style={{ "--qc-dura": `${x.dura}s` } as CSSProperties} />
          ))}
        </div>
        <button type="button" className="qc-salir" onClick={() => salir()}>
          <X size="1.1rem" strokeWidth={2.4} aria-hidden="true" />
          {t("qc.salir")}
        </button>
      </div>
      <p className="qc-voz" aria-live="polite">
        {`${t("qc.paso", { i: i + 1, n })}. ${t(e.frase)}`}
      </p>
      <div
        ref={pista}
        className="qc-pista"
        onPointerDown={(ev) => {
          if (ev.button !== 0) return;
          desde.current = ev.clientX;
          ev.currentTarget.setPointerCapture?.(ev.pointerId);
        }}
        onPointerMove={correr}
        onPointerUp={(ev) => soltar(ev, true)}
        onPointerCancel={(ev) => soltar(ev, false)}
      >
        {escenas.map((x, j) => (
          <Lamina key={x.id} escena={x} lugar={j - i} quieto={quieto} tope={angosto ? 1.08 : 1.25} />
        ))}
      </div>
      <div className="qc-abajo">
        <div className="qc-nota">
          {probar ? null : <p>{t(e.ayuda)}</p>}
          {ultima && mas > 0 ? (
            <button type="button" className="qc-mas" onClick={() => salir("historial")}>
              {t(mas === 1 ? "qc.mas1" : "qc.mas", { n: mas })}
            </button>
          ) : null}
        </div>
        <div className="qc-botones">
          {probar ? (
            <button type="button" className="qc-b qc-probar" onClick={() => salir(probar)}>
              {t("qc.probar")}
            </button>
          ) : null}
          <button type="button" className="qc-b qc-sig" onClick={seguir}>
            {t(ultima ? "qc.listo" : "qc.siguiente")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** `lugar`: 0 la que se ve, -1 la de antes, 1 la que sigue. */
function Lamina({ escena, lugar, quieto, tope }: { escena: Escena; lugar: number; quieto: boolean; tope: number }) {
  const hueco = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0);
  const { ancho, alto, Dibujo } = escena;
  useLayoutEffect(() => {
    const el = hueco.current;
    if (!el) return;
    const medir = () => setK(escalaDe({ ancho: el.clientWidth, alto: el.clientHeight }, { ancho, alto }, tope));
    medir();
    if (typeof ResizeObserver !== "function") return;
    const ojo = new ResizeObserver(medir);
    ojo.observe(el);
    return () => ojo.disconnect();
  }, [ancho, alto, tope]);
  const activa = lugar === 0;
  return (
    <section className="qc-lamina" data-activa={activa || undefined} data-vecina={Math.abs(lugar) === 1 || undefined} aria-hidden={!activa} style={{ "--qc-d": lugar } as CSSProperties}>
      <div ref={hueco} className="qc-hueco">
        {/* El dibujo se hace a su tamaño y se escala; es una ilustración: ni se lee ni se enfoca. */}
        <div className="qc-caja" style={{ width: ancho * k, height: alto * k }} aria-hidden="true" inert>
          <div className="qc-escena" style={{ width: ancho, height: alto, transform: `scale(${k})` }}>
            <Dibujo activa={activa} quieto={quieto} />
          </div>
        </div>
      </div>
      <h2 className="qc-frase">{t(escena.frase)}</h2>
    </section>
  );
}
