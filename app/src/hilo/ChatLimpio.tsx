// «Seguir en un chat limpio» (electron/chat-limpio.ts), lo que se ve: la línea que lo ofrece debajo de la caja (la misma `caja-aviso` de los
// demás avisos), y la tarjeta con que arranca el chat nuevo (la base `.rv` de TarjetaRevision). El enlace del viejo al nuevo es `Sigue` (Posta.tsx).
import { memo, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { LoaderCircle, MessageSquarePlus, TriangleAlert, X } from "lucide-react";
import { ofrecerLimpio, type LimpioVista } from "../../electron/chat-limpio";
import type { Lider } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { locale, t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { mensaje } from "../puente";
import { leerUmbral, suscribirUmbral, umbralLeido } from "./contextoVivo";
import { MaquinaDelChat } from "./maquina-chat";
import { Texto } from "./Texto";
import "./tarjeta-revision.css";
import "./chat-limpio.css";

/** `compactaciones` y `dejo`: cuántas veces compactó y lo que quedó después de la última. Descartada, no vuelve hasta que compacte otra vez. */
export function OfertaLimpio({ l, compactaciones, dejo, ocupado, alAceptar }: { l: Lider; compactaciones: number; dejo: number | null; ocupado: boolean; alAceptar: () => Promise<void> }) {
  useIdioma();
  const { limpio } = useSyncExternalStore(suscribirUmbral, umbralLeido);
  const [descartada, setDescartada] = useState(l.limpioNo ?? -1);
  const [abriendo, setAbriendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(leerUmbral, []);
  if (!limpio || l.sigueEn || compactaciones <= Math.max(descartada, l.limpioNo ?? -1) || !ofrecerLimpio({ compactaciones, dejo })) return null;
  const seguir = () => {
    setAbriendo(true);
    setError(null);
    alAceptar().catch((e) => {
      setAbriendo(false);
      setError(mensaje(e));
    });
  };
  return (
    <div className="caja-aviso limpio-oferta" data-estado={error ? "error" : "limpio"} role={error ? "alert" : "status"}>
      {error ? <TriangleAlert size={12} strokeWidth={2.2} aria-hidden="true" /> : null}
      <span className="caja-aviso-t">{error ?? t("limpio.oferta")}</span>
      <span className="caja-aviso-acc">
        <button type="button" className="btn2 caja-aviso-b" data-limpio-seguir disabled={abriendo || ocupado} aria-busy={abriendo || undefined} data-tip={t(ocupado ? "limpio.ocupado" : "limpio.tip")} onClick={seguir}>
          {abriendo ? <LoaderCircle className="gira" size={12} strokeWidth={2.2} aria-hidden="true" /> : <MessageSquarePlus size={12} strokeWidth={2} aria-hidden="true" />}
          {t(abriendo ? "limpio.abriendo" : "limpio.seguir")}
        </button>
        <button
          type="button"
          className="btn2 caja-aviso-b limpio-no"
          data-limpio-no
          disabled={abriendo}
          aria-label={t("limpio.no")}
          data-tip={t("limpio.no")}
          onClick={() => {
            setDescartada(compactaciones);
            // Si no se pudo guardar, queda descartada en esta ventana.
            fuente.liderLimpioNo(l.id, compactaciones).catch(() => {});
          }}
        >
          <X size={13} strokeWidth={2} aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}

/** El primer mensaje del chat nuevo: de cuál sigue (con el enlace), qué trajo y, plegado, el texto entero que recibió el líder. */
export const TarjetaLimpio = memo(function TarjetaLimpio({ r, alAbrir }: { r: LimpioVista; alAbrir: ((id: string) => void) | undefined }) {
  useIdioma();
  const maquina = useContext(MaquinaDelChat);
  const que = [
    r.workers ? (r.workers === 1 ? t("limpio.worker") : t("limpio.workers", { n: r.workers })) : null,
    r.pendientes ? (r.pendientes === 1 ? t("limpio.pendiente") : t("limpio.pendientes", { n: r.pendientes })) : null,
    r.preguntas ? (r.preguntas === 1 ? t("limpio.pregunta") : t("limpio.preguntas", { n: r.preguntas })) : null,
  ].filter((x) => x !== null);
  const titulo = t("limpio.viene", { n: r.titulo });
  return (
    <section className="rv limpio-t" aria-label={titulo}>
      <header className="rv-cab">
        <span className="rv-ico" aria-hidden="true">
          <MessageSquarePlus size={14} strokeWidth={2} />
        </span>
        <div className="rv-txt">
          <h4 className="rv-t">{titulo}</h4>
          <p className="rv-s">{t("limpio.trajo", { que: new Intl.ListFormat(locale(), { type: "conjunction" }).format([t("limpio.resumen"), ...que]) })}</p>
        </div>
        {alAbrir ? (
          <button type="button" className="btn2" data-limpio-anterior onClick={() => alAbrir(maquina ? `${maquina}:${r.de}` : r.de)}>
            {t("limpio.anterior")}
          </button>
        ) : null}
      </header>
      {r.cuerpo ? (
        <details className="rv-plan">
          <summary>{t("limpio.ver")}</summary>
          <Texto texto={r.cuerpo} />
        </details>
      ) : null}
    </section>
  );
});
