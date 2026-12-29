// Ajustes > Modelos > «Modelos para workers»: cada modelo que `reparto` conoce (reparto --tabla), agrupado por empresa, con su
// logo, un interruptor permitido/no (se guarda en `excluir` por id exacto), la inteligencia en unidades de Artificial Analysis (editable: se
// guarda en `calidad`), un chip por esfuerzo que se prende o apaga para los workers (se guarda en `efforts_permitidos`) y, sólo para leer, cuánto
// cupo queda y cuándo se reinicia. El número grande es la inteligencia al esfuerzo que `reparto` usaría (nunca el máximo por defecto). Trabaja sobre el borrador
// de AjustesModelos: nada se escribe hasta Guardar. Las reglas de `excluir` por familia o patrón siguen valiendo y se ven abajo.
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Clock, TriangleAlert } from "lucide-react";
import { Interruptor } from "../ui/componentes";
import { EFFORTS_CALIDAD } from "../../electron/efforts-calidad";
import type { FilaTabla } from "../../electron/reparto-tabla";
import { fuentePaneles, type TablaReparto } from "../datos/paneles";
import { useSabido } from "../datos/sabido";
import { EMPRESAS } from "../hilo/modelos";
import { Logo } from "../hilo/Logos";
import { Reloj } from "../barra/piezas";
import { PanelCargando } from "./PanelCargando";
import { Anillo, Info, Tooltip } from "../ui/apoyo";
import { tonoAuto } from "../ui/apoyo-logica";
import { idioma, t } from "../i18n";
import { Fijo } from "../i18n/Fijo";
import { MODO } from "../modo";
import { pintorVuelve } from "../tiempo";
import { AtribucionAA, ClaveArtificialAnalysis } from "./AjustesWorkersAA";
import { quitarExcluido, type Borrador } from "./modelos-borrador";
import { aplicarSugerencias, costoDe, dominados, paresDe, permitidosDe, ponerEffort, type Dominado } from "./efforts-dominados";
import { contextoPlanes, planCorto, ratioDeFila, URL_PRIORS, type ContextoPlanes, type VistaPlanes } from "../../electron/costo-planes-texto";
import {
  agrupar,
  calidadEnEffort,
  calidadEscrita,
  cifra,
  effortsMostrados,
  esEstimado,
  EMPRESA_DE_GRUPO,
  estadoDe,
  filasUnicas,
  filtrar,
  inteligenciaDe,
  nombreVisible,
  origenDe,
  ponerInteligencia,
  ponerPermitido,
  reglasSueltas,
  fechaCortaIdioma,
  procedenciaAA,
  usadoDe,
  type GrupoTabla,
} from "./modelos-workers";

/** Tokens por tarea en una palabra («850k», «1,2 M»). */
const tokensCorto = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));
/** Segundos por tarea («42 s», «3 min 10 s»). */
const tiempoTarea = (s: number): string => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`);
const dinero = (n: number): string => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`;

/** De dónde sale la cifra de un esfuerzo, con palabras (no sólo color): estimado, o medido por AA / en la tabla propia del dueño. */
function estadoEffort(f: FilaTabla, e: (typeof EFFORTS_CALIDAD)[number]): string {
  if (esEstimado(f, e)) return t("ajustes.mdlWkChipEstimado");
  const fu = f.fuentePorEffort?.[e];
  return fu === "suplemento" ? t("ajustes.mdlWkChipMedidoSup") : fu === "suplemento~" ? t("ajustes.mdlWkChipMedidoSupAprox") : t("ajustes.mdlWkChipMedido");
}

/** Qué parte del precio de API paga el plan, en el idioma («1,3 %», «1.3%»). */
export const pctPlan = (ratio: number, lengua = idioma()): string => {
  const n = ratio * 100;
  const cifraPct = new Intl.NumberFormat(lengua === "en" ? "en-US" : "es-AR", { maximumFractionDigits: n < 1 ? 2 : 1 }).format(n);
  return lengua === "en" ? `${cifraPct}%` : `${cifraPct} %`;
};

const CONFIANZAS = ["preliminary", "assumed", "estimated", "low", "medium", "high"] as const;
const textoConfianza = (c: string | null): string => (CONFIANZAS as readonly string[]).includes(c ?? "") ? t(`ajustes.planConf_${c as (typeof CONFIANZAS)[number]}`) : t("ajustes.planConf_otra");

/** El crédito de los datos de planes, con su enlace (va donde se usan: el pie de «Modelos para workers» y el selector de plan). */
export function AtribucionPriors() {
  return (
    <a className="wk-aa-enlace" data-priors href={URL_PRIORS} target="_blank" rel="noopener noreferrer" data-tip={t("ajustes.planesCreditoTip")}>
      {t("ajustes.planesCredito")}
    </a>
  );
}

/** El tooltip de un chip de esfuerzo: medido o estimado, código y agentes de AA (extras, si los hay), costo, tokens y tiempo por tarea. */
function tipChip(f: FilaTabla, e: (typeof EFFORTS_CALIDAD)[number], ctx: ContextoPlanes | null): string {
  const partes: string[] = [estadoEffort(f, e)];
  if (esEstimado(f, e)) partes.push(t("ajustes.mdlWkChipEstimadoQue"));
  const cod = f.codingPorEffort?.[e];
  if (cod !== undefined) partes.push(t("ajustes.mdlWkChipCodigo", { n: cifra(cod) }));
  const ag = f.agenticPorEffort?.[e];
  if (ag !== undefined) partes.push(t("ajustes.mdlWkChipAgentes", { n: cifra(ag) }));
  const c = f.costoPorEffort?.[e];
  partes.push(c !== undefined ? t("ajustes.mdlWkChipCosto", { n: dinero(c) }) : t("ajustes.mdlWkChipCostoEst"));
  if (c !== undefined) {
    const cp = costoDe(f, e, ctx);
    if (cp.plan) partes.push(t("ajustes.mdlWkChipCostoPlan", { n: dinero(cp.costo) }));
  }
  const k = f.tokensPorEffort?.[e];
  if (k !== undefined) partes.push(t("ajustes.mdlWkChipTokens", { n: tokensCorto(k) }));
  const m = f.tiempoPorEffort?.[e];
  if (m !== undefined) partes.push(t("ajustes.mdlWkChipTiempo", { n: tiempoTarea(m) }));
  return partes.join(" · ");
}

const nombreGrupo = (g: GrupoTabla): string => {
  if (g === "openai") return t("ajustes.mdlWkOpenai");
  if (g === "grok") return "Grok";
  const e = EMPRESA_DE_GRUPO[g];
  return e ? EMPRESAS[e] : g;
};

/** "vuelve en 20 h": lo escribe el reloj compartido (el valor llega en ms). */
function Vuelve({ ms }: { ms: number }) {
  const pintor = useMemo(() => pintorVuelve(Math.round(ms / 1000)), [ms]);
  return <Reloj pintor={pintor} className="wk-vuelve" />;
}

/** El cupo de un modelo que se gasta (ni gratis, ni agotado, ni sin dato); `null`: no hay cifra que mostrar. */
const cupoDe = (f: FilaTabla): { libre: number; vuelve: number | null } | null => (f.gratis || f.agotado || f.libre === null ? null : { libre: f.libre, vuelve: f.vuelve });

/** El cupo que comparten todos los modelos de un proveedor que tienen uno: va una sola vez, en su cabecera. `null`: difieren (cada fila dice el suyo). */
function cupoComun(filas: FilaTabla[]): { libre: number; vuelve: number | null } | null {
  const todos = filas.map(cupoDe).filter((c) => c !== null);
  const [uno] = todos;
  return uno && todos.every((c) => c.libre === uno.libre && c.vuelve === uno.vuelve) ? uno : null;
}

/** Cupo libre como anillo (ámbar y coral según lo ya usado) con la cifra al lado y cuándo vuelve. */
function Cupo({ libre, vuelve, texto }: { libre: number; vuelve: number | null; texto?: string }) {
  return (
    <span className="wk-cupo">
      <Anillo fraccion={libre / 100} tamano={16} tono={tonoAuto(1 - libre / 100)}>
        {texto ?? t("ajustes.mdlWkLibre", { pct: String(libre) })}
      </Anillo>
      {vuelve !== null ? (
        <span className="wk-vuelve-c">
          <Clock size={13} strokeWidth={2} aria-hidden />
          <Vuelve ms={vuelve} />
        </span>
      ) : null}
    </span>
  );
}

/** El campo de inteligencia: escribe unidades de AA, 0–200 con un decimal (vacío: vuelve a la estimada); lo que no vale queda marcado y no cambia el borrador. */
function CampoInteligencia({ f, valor, tip, disabled = false, alCambiar }: { f: FilaTabla; valor: number; tip: string; disabled?: boolean; alCambiar: (n: number | null) => void }) {
  const [texto, setTexto] = useState(cifra(valor));
  const [enfoque, setEnfoque] = useState(false);
  useEffect(() => {
    if (!enfoque) setTexto(cifra(valor));
  }, [valor, enfoque]);
  const n = calidadEscrita(texto);
  const mal = texto.trim() !== "" && n === null;
  return (
    <input
      className="pn-campo wk-num"
      inputMode="numeric"
      disabled={disabled}
      value={texto}
      maxLength={5}
      aria-invalid={mal || undefined}
      aria-label={t("ajustes.mdlWkInteligencia", { modelo: f.nombre })}
      data-tip={tip}
      onFocus={() => setEnfoque(true)}
      onBlur={() => {
        setEnfoque(false);
        setTexto(cifra(valor));
      }}
      onChange={(ev) => {
        const s = ev.target.value;
        setTexto(s);
        if (s.trim() === "") alCambiar(null);
        else {
          const v = calidadEscrita(s);
          if (v !== null) alCambiar(v);
        }
      }}
    />
  );
}

/**
 * Una fila: interruptor, nombre, barra de inteligencia (con «≈» si es estimada) y la parte del precio de API que paga el plan; debajo,
 * los chips de esfuerzo. `comun`: el cupo ya está en la cabecera del proveedor. `tope`: el valor que llena la barra.
 */
function Fila({ f, b, cambiar, dom, ctx, comun, tope, soloPc = false }: { f: FilaTabla; b: Borrador; cambiar: (n: Borrador) => void; dom: Dominado[]; ctx: ContextoPlanes | null; comun: boolean; tope: number; soloPc?: boolean }) {
  const rp = f.gratis ? null : ratioDeFila(ctx, f);
  const est = estadoDe(f, b);
  const q = inteligenciaDe(f, b);
  const u = usadoDe(f, b);
  const o = origenDe(f, b);
  const cupo = cupoDe(f);
  const sinMedir = o.tipo === "sup-estimada" || o.tipo === "estimada" || o.tipo === "defecto";
  const estimada = sinMedir || u.estimado;
  const queEstimada = o.tipo === "sup-estimada" ? t("ajustes.mdlWkSupEstimadaQue") : sinMedir ? t("ajustes.mdlWkSinDatoAAQue") : t("ajustes.mdlWkChipEstimadoQue");
  // Lo que se sabe del número, en su tooltip: de dónde sale, a qué esfuerzo y cómo cambiarlo.
  const tipNumero = [
    o.tipo === "usuario" ? t("ajustes.mdlWkOrigenUsuarioQue") : o.tipo === "aa" ? t("ajustes.mdlWkOrigenAAQue", { fecha: o.fecha ?? "" }) : null,
    u.efecto ? t("ajustes.mdlWkAlEsfuerzo", { effort: t(`ajustes.mdlWkEffort_${u.efecto}`) }) : null,
    q.fijada ? t("ajustes.mdlWkFijada") : t("ajustes.mdlWkInteligenciaQue"),
  ].filter(Boolean).join(" · ");
  const medidos = effortsMostrados(f);   // medidos + estimados (cada chip dice cuál es)
  const permitidos = permitidosDe(f, b);
  const ningunoPermitido = est.permitido && medidos.length > 0 && permitidos.length === 0;
  const dominadoDe = (e: (typeof EFFORTS_CALIDAD)[number]) => dom.find((d) => d.par.id === f.id && d.par.effort === e);
  return (
    <li className="wk-fila" data-id={f.id} data-off={est.permitido ? undefined : ""} style={est.permitido ? undefined : { opacity: 0.55 }}>
      <Interruptor
        activo={est.permitido}
        data-tip={est.regla !== null ? t("ajustes.mdlWkRegla", { regla: est.regla }) : undefined}
        aria-label={t("ajustes.mdlWkPermitir", { modelo: f.nombre })}
        alCambiar={(v) => cambiar(ponerPermitido(b, f, v))}
      />
      <div className="wk-datos">
        <span className="wk-nombre">{nombreVisible(f.nombre, idioma())}</span>
        <span className="wk-meta">
          {f.gratis ? <span className="wk-gratis" data-tip={f.libre === null ? t("ajustes.mdlWkSinCupo") : undefined}>{t("ajustes.mdlWkGratis")}</span> : null}
          {f.plan ? <span className="wk-gratis" data-plan={f.plan}>{t("selector.planGo")}</span> : null}
          {o.tipo === "usuario" ? <span>{t("ajustes.mdlWkOrigenUsuario")}</span> : null}
          {f.agotado ? (
            <span className="wk-agotado">
              <TriangleAlert size={12} strokeWidth={2} aria-hidden /> {t("ajustes.mdlWkAgotado")}
              {f.vuelve !== null ? <Vuelve ms={f.vuelve} /> : null}
            </span>
          ) : null}
          {/* «gratis» se dice una vez (la etiqueta): el cupo de uno gratis sólo se nombra si ya se gastó algo. */}
          {f.gratis && !f.agotado && f.libre !== null && f.libre < 100 ? <Cupo libre={f.libre} vuelve={f.vuelve} texto={t("ajustes.mdlWkQueda", { pct: String(f.libre) })} /> : null}
          {cupo && !comun ? <Cupo {...cupo} /> : null}
          {!f.gratis && !f.agotado && f.libre === null ? <span>{t("ajustes.mdlWkSinDato")}</span> : null}
        </span>
      </div>
      <div className="wk-q" data-origen={o.tipo}>
        {u.valor === null ? (
          <span className="wk-est" data-origen="excluido">{t("ajustes.mdlWkSinUso")}</span>
        ) : (
          <>
            <span className="wk-barra" aria-hidden>
              <span style={{ transform: `scaleX(${Math.min(1, u.valor / tope)})` }} />
            </span>
            {estimada ? (
              <Tooltip texto={queEstimada}>
                <span className="wk-aprox" role="img" tabIndex={0} aria-label={t("ajustes.mdlWkOrigenEstimada")}>≈</span>
              </Tooltip>
            ) : (
              <span className="wk-aprox" aria-hidden />
            )}
            <CampoInteligencia f={f} valor={u.valor} disabled={soloPc} tip={soloPc ? t("ajustes.aaSoloPc") : tipNumero} alCambiar={(n) => cambiar(ponerInteligencia(b, f, n))} />
          </>
        )}
      </div>
      <div className="wk-plan">
        {rp ? (
          <Tooltip texto={`${t("ajustes.mdlWkConPlan", { plan: planCorto(rp.plan), pct: pctPlan(rp.ratio) })}. ${t("ajustes.mdlWkConPlanTip", { plan: rp.plan, confianza: textoConfianza(rp.confianza) })}`}>
            <span className="wk-plan-p" data-wk-plan tabIndex={0}>
              {t("ajustes.mdlWkPlanCorto", { pct: pctPlan(rp.ratio) })}
            </span>
          </Tooltip>
        ) : null}
      </div>
      {/* Los excluidos no entran al reparto: la fila va atenuada (arriba) y sin el desglose por effort, que no se usa. */}
      {est.permitido && (o.tipo === "aa" || dom.some((d) => d.par.id === f.id && permitidos.includes(d.par.effort))) ? (
        <div className="wk-pie">
          {o.tipo === "aa" ? (
            medidos.length > 0 ? (
              <span className="wk-efforts" role="group" aria-label={t("ajustes.mdlWkEfforts", { modelo: f.nombre })}>
                {medidos.map((e) => {
                  const on = permitidos.includes(e);
                  const d = on ? dominadoDe(e) : undefined;
                  return (
                    <button
                      key={e}
                      type="button"
                      className="wk-chip"
                      aria-pressed={on}
                      data-on={on ? "si" : "no"}
                      data-usado={u.efecto === e ? "" : undefined}
                      data-dominado={d ? "" : undefined}
                      data-tip={tipChip(f, e, ctx)}
                      onClick={() => cambiar(ponerEffort(b, f, e, !on))}
                    >
                      <span className="wk-chip-n">{t(`ajustes.mdlWkEffort_${e}`)}</span> <span className="wk-chip-v">{esEstimado(f, e) ? "≈" : ""}{cifra(f.calidadPorEffort[e] ?? f.calidadEstimadaPorEffort[e] ?? calidadEnEffort(f.calidadPorEffort, e, f.calidad))}</span>
                      <span className="wk-chip-m">{!on ? ` · ${t("ajustes.mdlWkChipOff")}` : d ? ` · ${t("ajustes.mdlWkChipNoConviene")}` : u.efecto === e ? ` · ${t("ajustes.mdlWkChipUsado")}` : ""}</span>
                    </button>
                  );
                })}
              </span>
            ) : (
              <span className="wk-sin-efforts">{t("ajustes.mdlWkSinEfforts")}</span>
            )
          ) : null}
          {ningunoPermitido ? <span className="wk-hint" role="note">{t("ajustes.mdlWkNingunEffort")}</span> : null}
          {dom.filter((d) => d.par.id === f.id && permitidos.includes(d.par.effort)).map((d) => (
            <span className="wk-hint" role="note" key={d.par.effort}>
              {t("ajustes.mdlWkNoConviene", { effort: t(`ajustes.mdlWkEffort_${d.par.effort}`), alternativa: `${nombreVisible(d.por.nombre, idioma())} ${t(`ajustes.mdlWkEffort_${d.por.effort}`)}` })}
            </span>
          ))}
        </div>
      ) : null}
    </li>
  );
}

export function ModelosParaWorkers({ b, cambiar, planes = null, soloPc = false }: { b: Borrador; cambiar: (n: Borrador) => void; planes?: VistaPlanes | null; soloPc?: boolean }) {
  const [tabla, setTabla] = useSabido<TablaReparto | null | "cargando">("reparto-tabla", "cargando");
  const [q, setQ] = useState("");
  const [abiertos, setAbiertos] = useState<Partial<Record<GrupoTabla, boolean>>>(MODO.variante === "mdl-wk-todo" || MODO.variante === "mdl-wk-aa-todo" ? { anthropic: true, google: true, openai: true, grok: true, opencode: true, deepseek: true, ollama: true, local: true } : { anthropic: true });
  const [version, setVersion] = useState(0);
  const recargar = () => setVersion((v) => v + 1);
  useEffect(() => {
    let vivo = true;
    fuentePaneles.repartoTabla().then(
      (r) => vivo && setTabla(r),
      () => vivo && setTabla(null),
    );
    return () => void (vivo = false);
  }, [version]);
  // Artificial Analysis se bajó de fondo mientras estaba abierto el panel: se vuelve a pedir la tabla (sin esqueleto: la de antes se queda hasta que llegue).
  useEffect(() => fuentePaneles.alTablaNueva(recargar), []);

  const filas = useMemo(() => (tabla && tabla !== "cargando" ? filasUnicas(tabla.modelos) : []), [tabla]);
  const buscando = q.trim() !== "";
  const grupos = useMemo(() => agrupar(filtrar(filas, q), b), [filas, q, b]);
  const sueltas = reglasSueltas(b.excluir, filas);
  // Los pares modelo+esfuerzo dominados (otro permitido rinde igual o más por menos): se ven en cada fila y se desmarcan con «Aplicar sugerencias».
  // El costo de cada par con el plan de la persona (Priors): lo elegido en Plan y cupos o lo detectado.
  const ctx = useMemo(() => (planes ? contextoPlanes(planes, b.planes) : null), [planes, b.planes]);
  const dom = useMemo(() => dominados(paresDe(filas, b, ctx)), [filas, b, ctx]);
  const [confirmando, setConfirmando] = useState(false);
  const procedencia = procedenciaAA(filas);
  const hayAA = filas.some((f) => f.origen === "artificial-analysis");
  // La barra de inteligencia se llena con 100 (o con el número más alto, si alguien fijó uno mayor): así se comparan entre proveedores.
  const tope = Math.max(100, ...filas.map((f) => inteligenciaDe(f, b).valor));
  const nombreRegla = (id: string) => ({ fable: "Fable", opus: "Opus", sonnet: "Sonnet", haiku: "Haiku", neon: "Gemini Neon", helium: "Gemini Helium", argon: "Gemini Argon", hydrogen: "Gemini Hydrogen", "gpt-oss": "GPT-OSS" } as Record<string, string>)[id] ?? id;

  return (
    <div className="mdl-wk" data-wk data-opc="ajustes.mdlWk">
      <div className="wk-titulo">
        <h3 className="pn-sub-h">{t("ajustes.mdlWk")}</h3>
        <Info>{t("ajustes.mdlWkQue")}</Info>
      </div>
      <ClaveArtificialAnalysis alActualizar={recargar} medida={hayAA} soloPc={soloPc} />
      {soloPc ? <p className="pn-solo-pc">{t("ajustes.mdlWkNumeroSoloPc")}</p> : null}
      {tabla === "cargando" ? <PanelCargando enLinea /> : null}
      {tabla === null ? <Fijo k="ajustes.mdlWkSin" bloque className="pn-nota" /> : null}
      {filas.length > 0 ? (
        <>
          <input
            className="pn-campo wk-buscar"
            type="search"
            value={q}
            placeholder={t("ajustes.mdlWkBuscar")}
            aria-label={t("ajustes.mdlWkBuscarEt")}
            onChange={(ev) => setQ(ev.target.value)}
          />
          {grupos.length === 0 ? <div className="pn-nota">{t("ajustes.mdlWkNada")}</div> : null}
          {grupos.map((g) => {
            const abierto = buscando || abiertos[g.grupo] === true;
            const nombre = nombreGrupo(g.grupo);
            const emp = EMPRESA_DE_GRUPO[g.grupo];
            const Flecha = abierto ? ChevronDown : ChevronRight;
            const comun = cupoComun(g.filas);
            const sinDato = !comun && g.filas.every((f) => !f.gratis && !f.agotado && f.libre === null);
            return (
              <section className="wk-grupo" key={g.grupo} data-grupo={g.grupo}>
                <button
                  type="button"
                  className="wk-cab"
                  aria-expanded={abierto}
                  aria-label={t(abierto ? "ajustes.mdlWkGrupoCerrar" : "ajustes.mdlWkGrupoAbrir", { grupo: nombre })}
                  aria-describedby={comun || sinDato ? `wk-cupo-${g.grupo}` : undefined}
                  onClick={() => setAbiertos((a) => ({ ...a, [g.grupo]: !abierto }))}
                >
                  <Flecha size={14} aria-hidden />
                  {emp ? <Logo empresa={emp} /> : null}
                  <span className="wk-cab-n">{nombre}</span>
                  {comun || sinDato ? (
                    <span className="wk-cab-cupo" id={`wk-cupo-${g.grupo}`}>
                      {comun ? <Cupo {...comun} /> : t("ajustes.mdlWkSinDato")}
                    </span>
                  ) : null}
                  <span className="wk-cab-c">{t("ajustes.mdlWkGrupo", { n: String(g.permitidos), total: String(g.filas.length) })}</span>
                </button>
                {abierto ? (
                  <ul className="wk-lista" aria-label={nombre}>
                    {g.filas.map((f) => (
                      <Fila key={f.id} f={f} b={b} cambiar={cambiar} dom={dom} ctx={ctx} comun={comun !== null} tope={tope} soloPc={soloPc} />
                    ))}
                  </ul>
                ) : null}
              </section>
            );
          })}
        </>
      ) : null}

      {filas.length > 0 ? (
        <div className="wk-sugerencias">
          {/* La atribución de los datos queda a la vista (es obligatoria); cómo se calculan, en el ⓘ. */}
          <div className="wk-fuentes">
            <AtribucionAA />
            {planes?.datos ? <AtribucionPriors /> : null}
            <Info className="wk-fuentes-info">
              <span className="wk-tip-p">{t("ajustes.mdlWkIndice")}</span>
              {procedencia?.fecha ? <span className="wk-tip-p">{t(procedencia.sinClave ? "ajustes.mdlWkAaDatosFoto" : "ajustes.mdlWkAaDatos", { fecha: fechaCortaIdioma(procedencia.fecha, idioma()) ?? "" })}</span> : null}
              <span className="wk-tip-p">{t("ajustes.mdlWkCostoNota")}</span>
            </Info>
          </div>
          {dom.length > 0 ? (
            confirmando ? (
              <p className="pn-nota" role="alert">
                {t("ajustes.mdlWkAplicarPregunta", { n: String(dom.length) })}{" "}
                <button
                  type="button"
                  className="btn2"
                  onClick={() => {
                    cambiar(aplicarSugerencias(b, filas, dom));
                    setConfirmando(false);
                  }}
                >
                  {t("ajustes.mdlWkAplicarSi")}
                </button>{" "}
                <button type="button" className="btn2" onClick={() => setConfirmando(false)}>
                  {t("ajustes.cancelar")}
                </button>
              </p>
            ) : (
              <button type="button" className="btn2" onClick={() => setConfirmando(true)}>
                {t("ajustes.mdlWkAplicar", { n: String(dom.length) })}
              </button>
            )
          ) : hayAA ? (
            <p className="pn-nota">{t("ajustes.mdlWkNadaSugerir")}</p>
          ) : null}
        </div>
      ) : null}

      {sueltas.length ? (
        <p className="pn-nota wk-reglas-linea">
          {t("ajustes.mdlWkReglasLinea", { reglas: sueltas.map(nombreRegla).join(", ") })}{" "}
          <button type="button" className="btn2" onClick={() => cambiar(sueltas.reduce((x, id) => quitarExcluido(x, id), b))}>
            {t("accion.quitar")}
          </button>
        </p>
      ) : null}
    </div>
  );
}

