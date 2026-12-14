// Lo que el asistente de Privado espera de la persona: aprobar una herramienta o el plan, o contestar preguntas. Mismo
// lenguaje que las tarjetas del chat normal (hilo/), que acá no se pueden importar. Lo elegido vive sólo en memoria.
import { useId, useState, type ReactNode } from "react";
import { t } from "../i18n/index.ts";
import { diferencia } from "./diferencia.ts";
import type { PedidoPrivado, RespuestaPedido } from "./tipos.ts";
import { Tooltip } from "../ui/apoyo.tsx";

/** Lo que lee el modelo si la persona no contesta. */
const NO_CONTESTA = "The user declined to answer the questions.";

export type Eleccion = { elegidas: string[]; otro: string | null };
const NADA: Eleccion = { elegidas: [], otro: null };

type Pregunta = NonNullable<PedidoPrivado["preguntas"]>[number];

const respuestaDe = (e: Eleccion) =>
  [...e.elegidas, ...(e.otro?.trim() ? [e.otro.trim()] : [])].join(", ");

type Props = {
  pedido: PedidoPrivado;
  mandando: boolean;
  elecciones: Eleccion[] | undefined;
  elegir: (es: Eleccion[]) => void;
  contestar: (r: RespuestaPedido) => void;
  /** El markdown del chat, para el plan. */
  formatear: (texto: string) => ReactNode;
};

export function Pedido({ pedido, mandando, elecciones, elegir, contestar, formatear }: Props) {
  if (pedido.preguntas) {
    return <Preguntas preguntas={pedido.preguntas} mandando={mandando}
      elecciones={elecciones ?? pedido.preguntas.map(() => NADA)} elegir={elegir} contestar={contestar} />;
  }
  return pedido.plan !== null
    ? <Plan plan={pedido.plan} mandando={mandando} contestar={contestar} formatear={formatear} />
    : <Permiso pedido={pedido} mandando={mandando} contestar={contestar} />;
}

function Permiso({ pedido: p, mandando, contestar }: Pick<Props, "pedido" | "mandando" | "contestar">) {
  const id = useId();
  return <div className="pv-pide" role="group" aria-labelledby={id}>
    <p className="pv-pide-t" id={id} role="status">{t("permiso.titulo", { herramienta: p.herramienta })}</p>
    {p.texto && <pre className="pv-pide-detalle" tabIndex={0}>{p.texto}</pre>}
    {p.cambio && <>
      <p className="pv-pide-archivo">{p.cambio.archivo}</p>
      <pre className="pv-pide-detalle" tabIndex={0}>
        {diferencia(p.cambio.antes, p.cambio.despues).map((r, i) => <span key={i} data-signo={r.signo}>{`${r.signo} ${r.texto}\n`}</span>)}
      </pre>
    </>}
    <div className="pv-pide-b">
      <button type="button" className="pv-primario" disabled={mandando} onClick={() => contestar({ ok: true })}>{t("privado.permiso.aprobar")}</button>
      <button type="button" disabled={mandando} onClick={() => contestar({ ok: false })}>{t("privado.permiso.rechazar")}</button>
    </div>
  </div>;
}

function Plan({ plan, mandando, contestar, formatear }: { plan: string; mandando: boolean; contestar: Props["contestar"]; formatear: Props["formatear"] }) {
  const id = useId();
  const [planear, setPlanear] = useState(false);
  const [nota, setNota] = useState("");
  const seguir = () => contestar({ ok: false, mensaje: nota.trim() || undefined });
  return <div className="pv-pide" data-clase="plan" role="group" aria-labelledby={id}>
    <p className="pv-pide-t" id={id} role="status">{t("plan.titulo")}</p>
    <div className="pv-pide-plan pv-mensaje" tabIndex={0}>{formatear(plan)}</div>
    {planear && <textarea className="pv-pide-nota" rows={1} autoFocus spellCheck={false} autoComplete="off" value={nota}
      placeholder={t("plan.notaPh")} aria-label={t("plan.seguir")} onChange={(e) => setNota(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") setPlanear(false);
        if (e.key !== "Enter" || e.shiftKey) return;
        e.preventDefault();
        seguir();
      }} />}
    <div className="pv-pide-b">
      <button type="button" className="pv-primario" disabled={mandando} onClick={() => contestar({ ok: true })}>{t("plan.aprobar")}</button>
      <button type="button" disabled={mandando} onClick={() => (planear ? seguir() : setPlanear(true))}>
        {t(planear ? "plan.mandarNota" : "plan.seguir")}
      </button>
      {planear && <button type="button" disabled={mandando} onClick={() => setPlanear(false)}>{t("privado.plan.atras")}</button>}
    </div>
  </div>;
}

function Preguntas({ preguntas, mandando, elecciones, elegir, contestar }: {
  preguntas: Pregunta[]; mandando: boolean; elecciones: Eleccion[]; elegir: Props["elegir"]; contestar: Props["contestar"];
}) {
  const id = useId();
  const listo = preguntas.every((_, i) => respuestaDe(elecciones[i] ?? NADA));
  const cambiar = (i: number, e: Eleccion) => elegir(elecciones.map((x, k) => (k === i ? e : x)));
  const enviar = () => {
    if (listo && !mandando) contestar({ ok: true, respuestas: Object.fromEntries(preguntas.map((q, i) => [q.question, respuestaDe(elecciones[i]!)])) });
  };
  return <div className="pv-pide" data-clase="preguntas" role="group" aria-labelledby={id}>
    <p className="pv-pide-t" id={id} role="status">{t("privado.pregunta.titulo")}</p>
    <div className="pv-pide-cuerpo">
      {preguntas.map((q, i) => {
        const e = elecciones[i] ?? NADA;
        const rol = q.multiSelect ? "checkbox" : "radio";
        const opcion = (clave: string, activa: boolean, etiqueta: string, detalle: string, alElegir: () => void) =>
          <button key={clave} type="button" role={rol} aria-checked={activa} className="pv-op" data-multi={q.multiSelect ? "" : undefined} onClick={alElegir}>
            <span className="pv-op-marca" aria-hidden />
            <span className="pv-op-texto">
              <span>{etiqueta}</span>
              {detalle && <span className="pv-op-detalle">{detalle}</span>}
            </span>
          </button>;
        return <div className="pv-pregunta" key={q.question}>
          {(q.header || q.multiSelect) && <p className="pv-pregunta-cab">
            {q.header && <span className="pv-pregunta-chip">{q.header}</span>}
            {q.multiSelect && <span>{t("pregunta.varias")}</span>}
          </p>}
          <p>{q.question}</p>
          <div className="pv-ops" role={q.multiSelect ? "group" : "radiogroup"} aria-label={q.header || q.question}>
            {q.options.map((o) => opcion(o.label, e.elegidas.includes(o.label), o.label, o.description, () => cambiar(i, q.multiSelect
              ? { ...e, elegidas: e.elegidas.includes(o.label) ? e.elegidas.filter((x) => x !== o.label) : [...e.elegidas, o.label] }
              : { elegidas: [o.label], otro: null })))}
            {opcion("\0otro", e.otro !== null, t("pregunta.otro"), "", () => cambiar(i, e.otro !== null
              ? { ...e, otro: null }
              : { elegidas: q.multiSelect ? e.elegidas : [], otro: "" }))}
          </div>
          {e.otro !== null && <textarea className="pv-pide-nota" rows={1} autoFocus spellCheck={false} autoComplete="off" value={e.otro}
            placeholder={t("pregunta.otroPh")} aria-label={t("pregunta.otro")} onChange={(ev) => cambiar(i, { ...e, otro: ev.currentTarget.value })}
            onKeyDown={(ev) => {
              if (ev.nativeEvent.isComposing || ev.key !== "Enter" || ev.shiftKey) return;
              ev.preventDefault();
              enviar();
            }} />}
        </div>;
      })}
    </div>
    <div className="pv-pide-b">
      <Tooltip texto={listo ? undefined : t("pregunta.falta")}>
        <button type="button" className="pv-primario" disabled={!listo || mandando} onClick={enviar}>{t("pregunta.enviar")}</button>
      </Tooltip>
      <button type="button" disabled={mandando} onClick={() => contestar({ ok: false, mensaje: NO_CONTESTA })}>{t("pregunta.saltar")}</button>
    </div>
  </div>;
}
