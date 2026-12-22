// El contexto de una pregunta en una lista (el panel Tablero): dos renglones y, si hay más, «ver más». Nunca queda cortado sin salida.
import { useId, useLayoutEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import "./tarjeta-pregunta.css";

export function ContextoPlegable({ texto, clase }: { texto: string; clase: string }) {
  useIdioma();
  const id = useId();
  const p = useRef<HTMLParagraphElement>(null);
  const [largo, setLargo] = useState(false);
  const [abierto, setAbierto] = useState(false);
  useLayoutEffect(() => {
    const el = p.current;
    if (!el || abierto) return;
    const medir = () => setLargo(el.scrollHeight > el.clientHeight + 1);
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [texto, abierto]);
  return (
    <>
      <p className={clase} id={id} ref={p} data-abierto={abierto || undefined}>
        {texto}
      </p>
      {largo || abierto ? (
        <button type="button" className="tp-mas" aria-expanded={abierto} aria-controls={id} onClick={() => setAbierto((a) => !a)}>
          {t(abierto ? "pregunta.verMenos" : "pregunta.verMas")}
        </button>
      ) : null}
    </>
  );
}
