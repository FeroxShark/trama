// El campo propio de una pregunta (Preguntas.tsx): crece con lo escrito hasta el 40 % del alto de la pantalla y ahí se desliza adentro, para
// leer y seleccionar todo lo que se escribió. La cruz lo borra entero, con «Deshacer» unos segundos. Con el dedo, Enter hace un renglón (se
// manda con el botón); en la computadora manda y Mayús+Enter hace el renglón. El micrófono es el de la caja del chat (Dictar.tsx), con una
// clave propia: lo dictado entra acá y no en la caja.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { esTactil } from "../angosto";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { escucharBorrador, leerBorrador, ponerBorrador, soltarBorrador } from "./borradores";
import { Dictar } from "./Dictar";
import { agregarDictado } from "./dictado";

/** Cuánto se ofrece «Deshacer» después de borrar todo. */
const DESHACER_MS = 8000;

export const claveDictado = (chat: string, pregunta: string) => `dictado-pregunta:${chat}:${pregunta}`;
/** Contestada la pregunta, lo que se estaba dictando para ella ya no tiene dónde ir. */
export const soltarDictado = (chat: string, pregunta: string) => soltarBorrador(claveDictado(chat, pregunta));

type Props = {
  valor: string;
  alCambiar: (v: string) => void;
  /** Enter en la computadora. */
  alMandar: () => void;
  alFoco: (si: boolean) => void;
  ayuda: string;
  apagado: boolean;
  /** La clave del micrófono; sin ella no hay. */
  dictado?: string;
  /** Lo que va al lado (el botón de mandar). */
  children?: ReactNode;
  icono?: ReactNode;
  guardada?: boolean;
};

export function CampoPregunta({ valor, alCambiar, alMandar, alFoco, ayuda, apagado, dictado, children, icono, guardada }: Props) {
  useIdioma();
  const campo = useRef<HTMLTextAreaElement>(null);
  const [borrado, setBorrado] = useState("");
  const [nota, setNota] = useState<string | null>(null);
  // Sin `field-sizing` (Safari, Firefox) el alto se mide a mano.
  useLayoutEffect(() => {
    const el = campo.current;
    if (!el || typeof CSS === "undefined" || CSS.supports("field-sizing", "content")) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [valor]);
  useEffect(() => {
    if (!borrado) return;
    const id = setTimeout(() => setBorrado(""), DESHACER_MS);
    return () => clearTimeout(id);
  }, [borrado]);
  const ultimo = useRef({ valor, alCambiar });
  ultimo.current = { valor, alCambiar };
  useEffect(() => {
    if (!dictado) return;
    const tomar = () => {
      const { texto } = leerBorrador(dictado);
      if (!texto) return;
      ponerBorrador(dictado, { texto: "" });
      const junto = agregarDictado(ultimo.current.valor, texto);
      ultimo.current.valor = junto;
      ultimo.current.alCambiar(junto);
    };
    tomar(); // lo que se terminó de transcribir con la pregunta sin mirar
    return escucharBorrador(dictado, tomar);
  }, [dictado]);
  return (
    <>
      <div className="tp-campo-fila" data-guardada={guardada || undefined}>
        {icono}
        <div className="tp-campo-caja pozo" data-con={valor ? "" : undefined}>
          <textarea
            ref={campo}
            className="tp-campo"
            rows={1}
            enterKeyHint={esTactil() ? "enter" : "send"}
            value={valor}
            placeholder={ayuda}
            aria-label={ayuda}
            disabled={apagado}
            onFocus={() => alFoco(true)}
            onBlur={() => alFoco(false)}
            onChange={(ev) => {
              setBorrado("");
              alCambiar(ev.target.value);
            }}
            onKeyDown={(ev) => {
              if (ev.key !== "Enter" || ev.shiftKey || ev.nativeEvent.isComposing || esTactil()) return;
              ev.preventDefault();
              alMandar();
            }}
          />
          {valor ? (
            <button
              type="button"
              className="tp-campo-x"
              aria-label={t("pregunta.borrar")}
              data-tip={t("pregunta.borrar")}
              disabled={apagado}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setBorrado(valor);
                alCambiar("");
              }}
            >
              <X size={14} strokeWidth={2.4} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {dictado ? <Dictar clave={dictado} alError={setNota} alNota={setNota} alListo={() => {}} /> : null}
        {children}
      </div>
      {borrado && !valor ? (
        <p className="tp-campo-nota" role="status">
          <span>{t("pregunta.borrado")}</span>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              alCambiar(borrado);
              setBorrado("");
            }}
          >
            {t("plegado.deshacer")}
          </button>
        </p>
      ) : nota ? (
        <p className="tp-campo-nota" role="status">
          {nota}
        </p>
      ) : null}
    </>
  );
}
