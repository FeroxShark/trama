// La puerta al Recorrido en la barra: en la computadora, el botón «Lo que pasó · N»; en el celular, la tarjeta de arriba de la lista
// con «Ver» (ahí nunca se abre solo). Va en el arranque: sólo cuenta con lo que la lista ya trae.
import { History, RotateCcw } from "lucide-react";
import type { Lider } from "../datos/contrato";
import { t } from "../i18n";
import { locale } from "../i18n";
import { useIdioma } from "../i18n/react";
import { abrirRecorrido, useRecorridoEstado } from "./control";
import { pasosNuevos } from "./nuevos";
import "./barra-recorrido.css";

export function EntradaRecorrido({ lideres, celular }: { lideres: readonly Lider[]; celular: boolean }) {
  useIdioma();
  const e = useRecorridoEstado();
  const { nuevos, siguen } = pasosNuevos(lideres, e.vistos);
  const n = nuevos.length;
  const abrir = () => abrirRecorrido(nuevos.map((p) => p.id));
  const fallo = e.fallo && !e.abierto ? <small role="alert">{t("recorrido.fallo", { chat: e.fallo })}</small> : null;
  const nombres = (l: readonly { titulo: string }[]) => new Intl.ListFormat(locale(), { type: "conjunction" }).format(l.slice(0, 3).map((x) => x.titulo || t("recorrido.sinNombre")));

  if (!celular) {
    if (!n && !fallo) return null;
    return (
      <div className="rc-entrada">
        <button type="button" data-ac="loQuePaso" aria-pressed={e.abierto} aria-label={t("recorrido.botonAria", { n })} onClick={abrir}>
          <History size={14} strokeWidth={2} aria-hidden />
          <span>{t("recorrido.boton", { n })}</span>
        </button>
        {fallo}
      </div>
    );
  }
  if (!n && !e.recorrido) return null;
  return (
    <section className="rc-tarjeta" aria-label={t("recorrido.loQuePaso")}>
      <div>
        <b>{n === 0 ? t("recorrido.fin.alDia") : n === 1 ? t("recorrido.tarjeta.una") : t("recorrido.tarjeta.varias", { n })}</b>
        <small>
          {n ? t("recorrido.tarjeta.en", { quienes: nombres(nuevos) }) : siguen.length === 1 ? t("recorrido.marcha.sigue", { quien: nombres(siguen) }) : siguen.length ? t("recorrido.marcha.siguen", { quienes: nombres(siguen) }) : t("recorrido.marcha.nada")}
        </small>
        {fallo}
      </div>
      <button type="button" data-ac="verLoQuePaso" onClick={abrir}>
        {n ? <History size={16} aria-hidden /> : <RotateCcw size={16} aria-hidden />}
        {t("recorrido.tarjeta.ver")}
      </button>
    </section>
  );
}
