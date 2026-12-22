// Lo que queda detrás de «Ver todo» en una respuesta larga (respuesta-larga.ts) y su botón. Escondido sigue en la página con
// `hidden="until-found"`: la búsqueda del navegador lo encuentra, avisa (`beforematch`) y se abre; el foco y el lector de pantalla no entran.
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ChevronDown } from "lucide-react";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { recordarAbierta, respuestaAbierta } from "./respuesta-larga";
import "./ver-todo.css";

/** Hace un cambio que mueve el alto del chat dejando `ancla` a la misma altura de la pantalla. Lo da el chat, que es el dueño del scroll. */
export type Sostener = (cambio: () => void, ancla: Element) => void;
export const SostenerLectura = createContext<Sostener>((cambio) => flushSync(cambio));

export function VerTodo({ clave, children }: { clave: string; children: ReactNode }) {
  useIdioma();
  const [abierta, setAbierta] = useState(() => respuestaAbierta(clave));
  const sostener = useContext(SostenerLectura);
  const id = useId();
  const resto = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  // Al abrir, lo que se estaba leyendo queda quieto y lo nuevo aparece debajo; al cerrar, queda quieto el botón que se tocó.
  const poner = (si: boolean) => {
    const ancla = si ? resto.current : boton.current;
    if (!ancla) return;
    recordarAbierta(clave, si);
    sostener(() => setAbierta(si), ancla);
  };
  // React escribe `hidden` a secas (no se encuentra): el valor va a mano, después de cada pintada.
  useLayoutEffect(() => {
    if (!abierta) resto.current?.setAttribute("hidden", "until-found");
  }, [abierta]);
  const abrir = useRef(poner);
  abrir.current = poner;
  useEffect(() => {
    const r = resto.current;
    const hallado = () => abrir.current(true);
    r?.addEventListener("beforematch", hallado);
    return () => r?.removeEventListener("beforematch", hallado);
  }, []);
  return (
    <>
      <div ref={resto} id={id} className="vt-resto" hidden={!abierta}>
        {children}
      </div>
      <button ref={boton} type="button" className="vt-b" aria-expanded={abierta} aria-controls={id} onClick={() => poner(!abierta)}>
        <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
        {t(abierta ? "respuesta.verMenos" : "respuesta.verTodo")}
      </button>
    </>
  );
}
