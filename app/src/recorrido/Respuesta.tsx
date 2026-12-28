// La franja para contestar, pegada a la imagen: las opciones del líder y siempre «Otro», donde se escribe o se dicta la propia.
// El texto de «Otro» vive en los borradores (hilo/borradores.ts): el dictado de la caja del chat (Dictar) escribe ahí.
import { ArrowUp, Check, Undo2 } from "lucide-react";
import { useEffect, useRef, type CSSProperties } from "react";
import type { Foto } from "../datos/tablero";
import { Dictar } from "../hilo/Dictar";
import { t } from "../i18n";
import { esTactil } from "../angosto";
import { colorDe } from "./logica";
import { respuestaPropia, type Paso } from "./pasos";
import { useBorrador } from "./useBorrador";

export type SrcDe = (foto: Foto) => string | null;

type Props = {
  paso: Paso;
  nombre: string;
  srcDe: SrcDe;
  /** Lo que ya contestó; `null` si todavía no. */
  dicho: string | null;
  /** Todavía se puede deshacer (no salió). */
  deshacible: boolean;
  elegidas: readonly string[];
  alElegir: (etiquetas: string[]) => void;
  alContestar: (texto: string) => void;
  alDeshacer: () => void;
  alAviso: (m: string | null) => void;
  /** Por qué no se contesta desde acá (se abre el chat); `null`: se contesta. */
  soloAbrir?: string | null;
  alAbrir?: () => void;
};

export const claveOtro = (id: string) => `recorrido:otro:${id}`;

export function Respuesta({ paso, nombre, srcDe, dicho, deshacible, elegidas, alElegir, alContestar, alDeshacer, alAviso, soloAbrir, alAbrir }: Props) {
  const clave = claveOtro(paso.id);
  const [propia, setPropia] = useBorrador(clave);
  const caja = useRef<HTMLTextAreaElement>(null);
  const deshacer = useRef<HTMLButtonElement>(null);
  const lista = respuestaPropia(propia);
  const color = lista ? colorDe(lista) : null;
  const pregunta = paso.pregunta ?? (paso.tipo === "pregunta" ? t("recorrido.permiso") : null);

  useEffect(() => {
    if (dicho !== null && deshacible) deshacer.current?.focus({ preventScroll: true });
  }, [dicho !== null]);

  const mandar = () => {
    if (!lista) return;
    setPropia("");
    alContestar(lista);
  };
  const tocar = (etiqueta: string) => {
    if (!paso.varias) return alContestar(etiqueta);
    alElegir(elegidas.includes(etiqueta) ? elegidas.filter((e) => e !== etiqueta) : [...elegidas, etiqueta]);
  };

  if (dicho !== null)
    return (
      <div className="rc-resp">
        <div className="rc-dije">
          <span className="rc-dije-ok" aria-hidden="true">
            <Check size={20} strokeWidth={2.4} />
          </span>
          <span className="rc-dije-t">
            <small>{t("recorrido.leDijiste", { chat: nombre })}</small>
            <b>{dicho}</b>
          </span>
          {deshacible ? (
            <button ref={deshacer} type="button" className="rc-boton" data-ac="deshacer" onClick={alDeshacer}>
              <Undo2 size={16} aria-hidden />
              {t("recorrido.deshacer")}
            </button>
          ) : null}
        </div>
      </div>
    );

  if (soloAbrir)
    return (
      <div className="rc-resp">
        {paso.pregunta ? <p className="rc-preg">{paso.pregunta}</p> : null}
        <div className="rc-solo">
          <p>{soloAbrir}</p>
          <button type="button" className="rc-boton" data-ac="abrirSolo" onClick={alAbrir}>
            {t("recorrido.abrirChat")}
          </button>
        </div>
      </div>
    );

  return (
    <div className="rc-resp">
      {pregunta ? <p className="rc-preg">{pregunta}</p> : null}
      <div className="rc-ops" data-n={Math.min(paso.opciones.length, 3)} data-propia={lista ? "" : undefined}>
        {paso.opciones.map((o) => {
          const src = o.foto ? srcDe(o.foto) : null;
          return (
            <button
              key={o.id}
              type="button"
              className="rc-op"
              data-op={o.id}
              data-foto-op={src ? "" : undefined}
              aria-pressed={paso.varias ? elegidas.includes(o.etiqueta) : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => tocar(o.etiqueta)}
            >
              {src ? <img className="rc-op-img" src={src} alt="" draggable={false} /> : null}
              <span className="rc-op-t">
                <b>{o.etiqueta}</b>
                {o.sugerida ? <small className="rc-op-sub">{t("recorrido.recomendado")}</small> : o.detalle ? <small className="rc-op-sub" title={o.detalle}>{o.detalle}</small> : null}
              </span>
              {paso.varias && elegidas.includes(o.etiqueta) ? <Check className="rc-op-ok" size={18} strokeWidth={2.6} aria-hidden /> : null}
            </button>
          );
        })}
        <div className="rc-otro" data-con={lista ? "" : undefined} onClick={(e) => (e.target as HTMLElement).closest("button") || caja.current?.focus()}>
          {color ? <span className="rc-punto" style={{ "--c": color } as CSSProperties} aria-hidden="true" /> : null}
          <label className="rc-otro-t">
            {lista ? null : <b>{paso.opciones.length ? t("recorrido.otro") : t("recorrido.contestar")}</b>}
            <textarea
              ref={caja}
              className="rc-otro-tx"
              rows={1}
              value={propia}
              placeholder={t("recorrido.otroEjemplo")}
              onChange={(e) => setPropia(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !esTactil()) {
                  e.preventDefault();
                  mandar();
                }
              }}
            />
            {lista ? (
              <small className="rc-otro-va">{t("recorrido.leLlega", { chat: nombre, texto: lista })}</small>
            ) : null}
          </label>
          <Dictar clave={clave} alError={alAviso} alNota={alAviso} alListo={() => caja.current?.focus({ preventScroll: true })} />
          {lista ? (
            <button type="button" className="rc-mandar" data-ac="mandarPropia" aria-label={t("recorrido.mandarA", { chat: nombre })} onClick={mandar}>
              <ArrowUp size={20} strokeWidth={2} aria-hidden />
            </button>
          ) : null}
        </div>
      </div>
      {paso.varias && elegidas.length ? (
        <button type="button" className="rc-enviar" data-ac="enviarVarias" onClick={() => alContestar(elegidas.join(", "))}>
          <ArrowUp size={18} strokeWidth={2} aria-hidden />
          {t("recorrido.enviarElegidas", { n: elegidas.length })}
        </button>
      ) : null}
    </div>
  );
}
