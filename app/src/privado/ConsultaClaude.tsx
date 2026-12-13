// «Consultar a Claude»: la tarjeta con el texto exacto que saldría de la máquina (se puede editar; sólo sale con el toque) y,
// en el hilo, cómo terminó cada consulta. La aprobación la impone el host (electron/privado/delegar.ts): esto la muestra.
import { useId, type ReactNode } from "react";
import { Ban, CircleCheck, Cloud, Send, ShieldAlert, TriangleAlert } from "lucide-react";
import { t } from "../i18n/index.ts";
import type { Consulta, ModeloConsulta, MotivoFiltro, RespuestaConsulta } from "./tipos.ts";

export type BorradorConsulta = { texto: string; modelo: ModeloConsulta };

const MODELOS: readonly [ModeloConsulta, string][] = [["sonnet", "Sonnet"], ["opus", "Opus"]];
const nombreModelo = (m: ModeloConsulta | null) => MODELOS.find(([id]) => id === m)?.[1] ?? "";
export const textoMotivo = (m: MotivoFiltro) => t(`privado.consulta.motivo.${m}`);

export function TarjetaConsulta({ consulta: c, borrador, cambiar, mandando, frenada, responder }: {
  consulta: Consulta;
  borrador: BorradorConsulta;
  cambiar: (b: BorradorConsulta) => void;
  mandando: boolean;
  /** Por qué el host no dejó salir lo editado. */
  frenada: MotivoFiltro | null;
  responder: (r: RespuestaConsulta) => void;
}) {
  const id = useId();
  const sale = c.estado === "enviando";
  return <div className="pv-pide" data-clase="consulta" role="group" aria-labelledby={`${id}-t`}>
    <p className="pv-consulta-t" id={`${id}-t`} role="status">
      <Cloud size={16} aria-hidden /> <strong>{t("privado.consulta.titulo")}</strong>
      <span>{t(sale ? "privado.consulta.enviando" : "privado.consulta.sinSalir")}</span>
    </p>
    {c.paraQue && <p className="pv-consulta-para"><span>{t("privado.consulta.paraQue")}</span> {c.paraQue}</p>}
    <label className="pv-consulta-rotulo" htmlFor={`${id}-texto`}>{t("privado.consulta.loQueVe")}</label>
    <textarea id={`${id}-texto`} className="pv-consulta-texto" rows={3} spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
      aria-describedby={`${id}-nota`} aria-invalid={frenada !== null || undefined} readOnly={sale || mandando}
      value={sale ? c.texto : borrador.texto} onChange={(e) => cambiar({ ...borrador, texto: e.currentTarget.value })} />
    <p className="pv-consulta-nota" id={`${id}-nota`}>
      {t("privado.consulta.nota", { n: String((sale ? c.texto : borrador.texto).length) })}
    </p>
    {frenada && !sale && <p className="pv-error pv-con-icono" role="alert">
      <ShieldAlert size={15} aria-hidden /> <span>{t("privado.consulta.noSale", { motivo: textoMotivo(frenada) })}</span>
    </p>}
    {!sale && <div className="pv-consulta-pie">
      <div className="pv-consulta-modelo" role="radiogroup" aria-label={t("privado.consulta.modelo")}>
        <span aria-hidden>{t("privado.consulta.modelo")}</span>
        {MODELOS.map(([m, nombre]) => <label key={m}>
          <input type="radio" name={`${id}-modelo`} checked={borrador.modelo === m} onChange={() => cambiar({ ...borrador, modelo: m })} /> {nombre}
        </label>)}
      </div>
      <div className="pv-pide-b">
        <button type="button" disabled={mandando} onClick={() => responder({ ok: false })}>{t("privado.consulta.rechazar")}</button>
        <button type="button" className="pv-primario" disabled={mandando || !borrador.texto.trim()}
          onClick={() => responder({ ok: true, texto: borrador.texto, modelo: borrador.modelo })}>
          <Send size={14} aria-hidden /> {t("privado.consulta.enviar")}
        </button>
      </div>
    </div>}
  </div>;
}

export function ConsultaHecha({ consulta: c, formatear }: { consulta: Consulta; formatear: (texto: string) => ReactNode }) {
  const enviado = <details className="pv-herramienta">
    <summary>{t(c.modelo ? "privado.consulta.verEnviado" : "privado.consulta.verPedido")}</summary>
    <pre tabIndex={0}>{c.texto}</pre>
  </details>;
  if (c.estado === "respondida") {
    return <article className="pv-consulta-respuesta" aria-label={t("privado.consulta.respuesta")}>
      <p className="pv-consulta-t"><CircleCheck size={16} aria-hidden /> <strong>{t("privado.consulta.respuesta")}</strong> <span>{nombreModelo(c.modelo)}</span></p>
      <div className="pv-mensaje">{formatear(c.respuesta ?? "")}</div>
      {enviado}
    </article>;
  }
  const Icono = c.estado === "rechazada" ? Ban : c.estado === "frenada" ? ShieldAlert : TriangleAlert;
  // Con modelo elegido ya se había mandado: no se promete que no salió.
  const clave = c.estado === "rechazada" ? "privado.consulta.rechazada"
    : c.estado === "frenada" ? "privado.consulta.frenada"
    : c.modelo ? "privado.consulta.sinRespuesta" : "privado.consulta.cancelada";
  return <div className="pv-consulta-cerrada">
    <p className="pv-con-icono pv-secundario">
      <Icono size={15} aria-hidden /> <span>{t(clave, { motivo: c.motivo ? textoMotivo(c.motivo) : "" })}</span>
    </p>
    {enviado}
  </div>;
}
