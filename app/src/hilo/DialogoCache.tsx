// Con la caché vencida y un contexto grande, el primer mensaje espera a que la persona elija: seguir la misma sesión (relee todo),
// empezar con un resumen o compactar antes (en Claude con un modelo más barato conectado y no excluido donde entre el chat; en Gemini con el
// mismo modelo). «Seguir la misma sesión» va siempre primero, marcada y con el foco. Esc, el fondo o «Ahora no» = el mensaje sigue en la caja.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MessageCircle, MessageSquarePlus, Minimize2, ScrollText, Snowflake, type LucideIcon } from "lucide-react";
import { t } from "../i18n";
import { Info } from "../ui/apoyo";
import type { EleccionCache, VeredictoCache } from "../../electron/cache-pregunta";
import type { OpcionCompactarCache } from "./cache-compactar";

export type DatosCache = {
  veredicto: VeredictoCache;
  /** Claude abre una conversación nueva; agy sigue en la misma. */
  nueva: boolean;
  /** Nombre del modelo con que sigue la conversación. */
  modeloNombre: string;
  /** 3ª opción (compactar antes de seguir), si aplica. */
  compactar: OpcionCompactarCache;
};

const mil = (n: number) => Math.max(1, Math.round(n / 1000));

export function DialogoCache({
  datos,
  alElegir,
  alCompactar,
  alCancelar,
}: {
  datos: DatosCache;
  alElegir: (e: EleccionCache, recordar: boolean) => void;
  alCompactar?: (modeloCompactar: string) => void;
  alCancelar: () => void;
}) {
  const id = useId();
  const [recordar, setRecordar] = useState(false);
  const candidatos = datos.compactar?.tipo === "claude" ? datos.compactar.candidatos : [];
  const defectoId = datos.compactar?.tipo === "claude" ? datos.compactar.elegidoDefecto.id : "";
  const [barato, setBarato] = useState(defectoId);
  useEffect(() => setBarato(defectoId), [defectoId]);
  const elegido = candidatos.find((c) => c.id === barato) ?? (datos.compactar?.tipo === "claude" ? datos.compactar.elegidoDefecto : null);

  const dialogo = useRef<HTMLDivElement>(null);
  const seguir = useRef<HTMLButtonElement>(null);
  const { veredicto: v } = datos;
  useEffect(() => seguir.current?.focus(), []);
  const tecla = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return alCancelar();
    }
    if (e.key !== "Tab") return;
    e.preventDefault();
    const a = [...(dialogo.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)") ?? [])];
    if (!a.length) return;
    const i = a.indexOf(document.activeElement as HTMLElement);
    a[(i + (e.shiftKey ? a.length - 1 : 1)) % a.length]?.focus();
  };
  // Claude abre otra conversación: el ícono lo dice antes que el texto.
  const IconoResumen = datos.nueva ? MessageSquarePlus : ScrollText;
  const gemini = datos.compactar?.tipo === "gemini" ? datos.compactar : null;
  const maxTokens = Math.max(v.tokensSeguir, v.tokensResumen, 1);
  const detSeguir = t("cache.seguirDet", { k: mil(v.tokensSeguir), modelo: datos.modeloNombre });
  const detResumen = t("cache.resumenDet", { k: mil(v.tokensResumen), modelo: datos.modeloNombre });
  const detCompactar =
    datos.compactar?.tipo === "claude" && elegido
      ? t("cache.compactarClaudeDet", { k: mil(v.tokensSeguir), barato: elegido.nombre, modelo: datos.modeloNombre })
      : gemini
        ? t("cache.compactarGeminiDet", { k: mil(v.tokensSeguir), modelo: datos.modeloNombre })
        : null;
  // Cada opción en una línea: ícono, nombre y cuánto tiene que leer, comparado con la más cara. La frase entera va al ⓘ.
  const fila = (Icono: LucideIcon, titulo: string, tokens: number, detalle: string | null) => (
    <>
      <Icono className="cache-op-ico" size={18} strokeWidth={2} aria-hidden="true" />
      <span className="cache-op-t">{titulo}</span>
      <span className="cache-op-barra" aria-hidden="true">
        <span style={{ width: `${(tokens / maxTokens) * 100}%` }} />
      </span>
      <span className="cache-op-k" aria-hidden="true">{t("cache.miles", { k: mil(tokens) })}</span>
      <span className="oculto">{detalle}</span>
    </>
  );
  const opSeguir = (
    <button ref={seguir} type="button" className="cache-op cache-op-prim" data-cache-seguir onClick={() => alElegir("seguir", recordar)}>
      {fila(MessageCircle, t("cache.seguir"), v.tokensSeguir, detSeguir)}
    </button>
  );
  const opResumen = (
    <button type="button" className="cache-op" data-cache-resumen onClick={() => alElegir("resumen", recordar)}>
      {fila(IconoResumen, t(datos.nueva ? "cache.resumenNueva" : "cache.resumen"), v.tokensResumen, datos.nueva ? `${t("cache.resumenClaude")} ${detResumen}` : detResumen)}
    </button>
  );
  const opCompactar =
    datos.compactar?.tipo === "claude" && elegido ? (
      <div className="cache-op-comp">
        <button type="button" className="cache-op" data-cache-compactar onClick={() => alCompactar?.(elegido.id)}>
          {fila(Minimize2, candidatos.length > 1 ? t("cache.compactarGemini") : t("cache.compactarUno", { barato: elegido.nombre }), v.tokensSeguir, detCompactar)}
        </button>
        {candidatos.length > 1 ? (
          <div className="cache-op-sel" role="group" aria-label={t("cache.compactarCon")}>
            <span className="cache-op-sel-l">{t("cache.compactarCon")}</span>
            <div className="cache-chips">
              {candidatos.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="cache-chip"
                  data-activo={c.id === elegido.id ? "" : undefined}
                  aria-pressed={c.id === elegido.id}
                  onClick={() => setBarato(c.id)}
                >
                  {c.nombre}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    ) : gemini ? (
      <button type="button" className="cache-op" data-cache-compactar onClick={() => alCompactar?.(gemini.modelo)}>
        {fila(Minimize2, t("cache.compactarGemini"), v.tokensSeguir, detCompactar)}
      </button>
    ) : null;
  return createPortal(
    <div className="cambio-fondo" data-cache onMouseDown={(e) => e.target === e.currentTarget && alCancelar()}>
      <div ref={dialogo} className="cambio cache-dialogo" role="alertdialog" aria-modal="true" aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`} onKeyDown={tecla}>
        <h3 id={`${id}-t`} className="cambio-t">
          <Snowflake size={16} strokeWidth={2} aria-hidden="true" />
          {t("cache.titulo")}
        </h3>
        <div className="cambio-d cache-intro">
          <p id={`${id}-d`}>{t(v.ttlSupuesto ? "cache.cortoProbable" : "cache.corto")}</p>
          <Info lado="abajo">
            <span className="cache-ayuda">
              <span>{t(v.ttlSupuesto ? "cache.textoProbable" : "cache.texto")}</span>
              <span>
                <b>{t("cache.seguir")}.</b> {detSeguir}
              </span>
              <span>
                <b>{t("cache.resumen")}.</b> {datos.nueva ? `${t("cache.resumenClaude")} ` : ""}
                {detResumen}
              </span>
              {detCompactar ? (
                <span>
                  <b>{t("cache.compactarGemini")}.</b> {detCompactar}
                </span>
              ) : null}
            </span>
          </Info>
        </div>
        <div className="cache-col" aria-hidden="true">{t("cache.col")}</div>
        <div className="cache-opciones">
          {opSeguir}
          {opResumen}
          {opCompactar}
        </div>
        <label className="cache-recordar">
          <input type="checkbox" data-cache-recordar checked={recordar} onChange={(e) => setRecordar(e.target.checked)} />
          {t("cache.recordar")}
        </label>
        <div className="cambio-b">
          <button type="button" className="btn2" data-cache-no onClick={alCancelar}>
            {t("cache.ahoraNo")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
