// El panel derecho de contexto: del líder que se está mirando y de sus workers, en qué se va la ventana de contexto y qué se puede apagar.
// Cada uno tiene una barra apilada (usado / ventana, partido por categoría, con palabra y número), un mapa de bloques con lo más pesado y la
// lista por categoría; tocar una categoría o un bloque abre sus ítems (tokens, cuántas veces se usó, "nunca usada" destacada) con su
// interruptor. Apagar vale para TODO Trama (`apagados:fijar`): se aplica a workers nuevos y al líder desde el próximo mensaje. La otra pestaña
// es el catálogo de skills (buscar, filtrar, ver tokens, prender y apagar). Los datos: src/datos/contexto.ts; la cuenta y el mapa: contexto-vista.ts.
// En el celular ocupa la pantalla y sólo se mira (apagar es de la PC).
import { createContext, Fragment, memo, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, Check, ChevronRight, CircleCheck, CircleDashed, CircleHelp, CircleMinus, Eye, Lock, Minimize2, PanelRightClose, Pin, Recycle, RefreshCw, Scissors, Search, TriangleAlert, X, Zap } from "lucide-react";
import type { Hilo, Lider } from "../datos/contrato";
import type { Categoria, Desglose } from "../../electron/contexto-desglose";
import type { UsosCatalogo } from "../../electron/skills-catalogo";
import type { SkillCatalogo } from "../../electron/skills-catalogo";
import type { Catalogo, VistaApagados } from "../../electron/contexto-panel";
import type { VistaPrevia } from "../../electron/contexto-previa";
import type { SubagenteGasto } from "../../electron/subagentes-gasto";
import { fuenteContexto, type Quien } from "../datos/contexto";
import { crearRefresco, mismoDesglose } from "./contexto-refresco";
import { tareaDe, tipoDe } from "../barra/piezas";
import { leerUmbral, suscribirUmbral, umbralLeido } from "../hilo/contextoVivo";
import { useResumenContextoLider } from "../hilo/flujo/ResumenLiderCab";
import { MODELO_DEFAULT, MODELOS, modeloDe, nombreModelo, useModelosVivos } from "../hilo/opciones";
import { useCompactar } from "../hilo/compactar";
import { useGastoSubagentes } from "../hilo/gasto-sub";
import { claveEstadoSub, ordenSubs, pctContexto, tipoEstadoSub } from "../hilo/gasto-sub-logica";
import { useAngosto } from "../angosto";
import { Anillo, Info, Pastilla, Tooltip } from "../ui/apoyo";
import { esVentana, mensaje } from "../puente";
import { MODO } from "../modo";
import { AuditoriaContexto } from "./AuditoriaContexto";
import { consumirPedidoSub, usePedidoSub } from "./contexto-pedido";
import { tokens as tokensCorto } from "./resumen";
import { locale, t } from "../i18n";
import { useIdioma } from "../i18n/react";
import {
  bloques,
  carpetaPadre,
  categorias,
  CON_ITEMS,
  estaApagado,
  filtrarSkills,
  fraccionUsada,
  lecturaUsada,
  itemsDe,
  nombreLegible,
  ordenarPorVeredicto,
  resumenFijo,
  usadoNeto,
  veredictoDe,
  pluginDeSkill,
  pluginsDe,
  porcentaje,
  treemap,
  usadas,
  type FiltroSkills,
  type FilaCat,
  type Item,
  type TipoApagado,
  alDia,
} from "./contexto-vista";
import "./contexto-panel.css";

const miles = (n: number) => n.toLocaleString(locale());
const nombreCat = (c: Categoria) => t(`ctxp.cat.${c}` as "ctxp.cat.mensajes");
/** El alto del mapa de bloques en las mismas unidades que su ancho (100): el CSS le da esa proporción. */
const ALTO_MAPA = 40;
/** Cuántas skills se pintan de entrada en el catálogo. */
const PAGINA_SKILLS = 40;

// --- Lo que comparten todas las filas: el registro de apagados y cómo cambiarlo -----------------------------------------------------------

type Acciones = {
  apagados: VistaApagados["apagados"] | null;
  protegidas: readonly string[];
  /** Apagar y prender sólo se puede desde la PC. */
  puede: boolean;
  /** El chat que se mira corre en otra máquina: su registro de apagados es el de allá, acá sólo se mira. */
  ajeno?: boolean;
  /** Se está mirando un subagente: nada se apaga desde ahí (los interruptores quedan quietos). */
  lectura?: boolean;
  pendientes: ReadonlySet<string>;
  fijar: (x: { tipo: TipoApagado; nombre: string }, apagar: boolean) => void;
  /** Lo que se usó en las sesiones recientes de la persona (`null`: no se sabe todavía: no se afirma "nunca usada"). */
  recientes: UsosCatalogo | null;
  /** Renderizado dentro del panel Misión (piel «Islas»): interruptores más chicos y calmos, pestañas segmentadas. */
  enMision?: boolean;
};
const Acc = createContext<Acciones>({ apagados: null, protegidas: [], puede: false, pendientes: new Set(), fijar: () => {}, recientes: null });

type Carga = { d: Desglose | null; error: string | null };

const ESPERA_DESGLOSE_MS = 250;

/**
 * Los desgloses de un grupo de sesiones, todos juntos. Al cambiar quiénes son o con `refresco` (Actualizar, el fin de un turno, Compactar)
 * se piden de nuevo sin lo guardado (`fresco`). Mientras el panel se ve (`visible`: pestaña y ventana visibles, no minimizada), un reloj de
 * 3 s pide lo guardado del main: si nada cambió no sale nada del mapa. Si lo que llega es lo mismo que ya estaba, el mapa no cambia: no se
 * re-pinta ni se mueve nada. `undefined` = leyendo.
 */
export function useDesgloses(pedidos: { clave: string; quien: Quien }[], refresco: number): ReadonlyMap<string, Carga> {
  const [mapa, setMapa] = useState<ReadonlyMap<string, Carga>>(new Map());
  const llave = JSON.stringify(pedidos);
  const ultimaLlave = useRef(llave);
  const montado = useRef(false);
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  useEffect(() => {
    montado.current = true;
    const cambio = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", cambio);
    return () => {
      montado.current = false;
      document.removeEventListener("visibilitychange", cambio);
    };
  }, []);
  useEffect(() => {
    ultimaLlave.current = llave;
  });
  const pedir = useCallback((lista: { clave: string; quien: Quien }[], fresco: boolean) => {
    for (const p of lista)
      fuenteContexto.desglose(fresco ? { ...p.quien, fresco } : p.quien).then(
        (d) => {
          if (montado.current) setMapa((m) => (mismoDesglose(m.get(p.clave)?.d, d) && !m.get(p.clave)?.error ? m : new Map(m).set(p.clave, { d, error: null })));
        },
        (e) => {
          if (!montado.current) return;
          const msg = mensaje(e);
          setMapa((m) => (m.get(p.clave)?.error === msg ? m : new Map(m).set(p.clave, { d: m.get(p.clave)?.d ?? null, error: msg })));
        },
      );
  }, []);
  // Un instante después: medir el contexto de un transcript grande ocupa el motor, y primero va la conversación que se está abriendo.
  // De paso, al recorrer la lista no se mide lo que ya se dejó.
  useEffect(() => {
    const r = setTimeout(() => pedir(JSON.parse(llave) as typeof pedidos, true), ESPERA_DESGLOSE_MS);
    return () => clearTimeout(r);
  }, [llave, refresco, pedir]);
  // El refresco automático: el reloj no cambia el estado del panel (sólo llegan los desgloses), así que no re-pinta por cada tick.
  useEffect(() => {
    const r = crearRefresco({ alTick: () => pedir(JSON.parse(ultimaLlave.current) as typeof pedidos, false) });
    r.ver(visible);
    return () => r.parar();
  }, [visible, pedir]);
  return mapa;
}

// --- Piezas ----------------------------------------------------------------------------------------------------------------------------------

/** Prendido / apagado para todo Trama. El estado va en `aria-checked`, la posición y forma de la perilla (llena vs aro hueco en Misión), no sólo en el color. */
function Interruptor({ x, nombre, protegida }: { x: { tipo: TipoApagado; nombre: string } | null; nombre: string; protegida?: boolean }) {
  const { apagados, puede, pendientes, fijar, lectura, ajeno, enMision } = useContext(Acc);
  const apagado = x && apagados ? estaApagado(apagados, x) : false;
  const ocupado = x ? pendientes.has(`${x.tipo}:${x.nombre}`) : false;
  const sin = !x || !apagados || !puede || protegida || lectura;
  const tip = ajeno ? t("ctxp.otraMaquina") : lectura ? t("ctxp.subSoloLectura") : protegida ? t("ctxp.protegida") : !x ? t("ctxp.sinRuta") : !puede ? t("ctxp.soloPc") : apagado ? t("ctxp.prenderItem", { nombre }) : t("ctxp.apagarItem", { nombre });
  return (
    <button
      type="button"
      role="switch"
      className="cp-sw"
      aria-checked={!apagado}
      aria-label={nombre}
      aria-busy={ocupado || undefined}
      disabled={!!sin || ocupado}
      data-protegida={protegida ? "" : undefined}
      data-tip={tip}
      onClick={() => x && fijar(x, !apagado)}
    >
      <span className="cp-sw-p">
        {protegida ? <Lock size={enMision ? 9 : 10} strokeWidth={2.4} aria-hidden /> : enMision ? null : apagado ? <X size={10} strokeWidth={2.6} aria-hidden /> : <Check size={10} strokeWidth={2.6} aria-hidden />}
      </span>
    </button>
  );
}

/** El ⓘ de una categoría o de una pieza: una explicación de una o dos líneas en palabras simples. */
function Ayuda({ k, nombre }: { k: string; nombre: string }) {
  return <Info etiqueta={t("ctxp.ayuda.abrir", { nombre })}>{t(k as "ctxp.ayuda.mensajes")}</Info>;
}

/** Arriba de los interruptores: hasta dónde llega apagar. No se dibuja donde sólo se mira. */
function Alcance() {
  const { puede, lectura, ajeno } = useContext(Acc);
  if (!puede || lectura || ajeno) return null;
  return (
    <p className="cp-alcance">
      {t("ctxp.alcance")}
      <Info lado="abajo">{t("ctxp.aviso")}</Info>
    </p>
  );
}

/** La barra apilada: un tramo por categoría, tan ancho como lo que ocupa de la ventana; el hueco es lo libre. */
export function Barra({ cats, d, fina }: { cats: FilaCat[]; d: Desglose; fina?: boolean }) {
  const suma = cats.reduce((n, c) => n + c.tokens, 0);
  const libre = d.ventana ? Math.max(0, d.ventana - suma) : 0;
  const lista = cats.map((c) => `${nombreCat(c.id)} ${miles(c.tokens)}`).join(", ");
  return (
    <div className="cp-barra" data-fina={fina ? "" : undefined} role="img" aria-label={t("ctxp.barra", { lista: lista || "—" })}>
      {cats.map((c) => (
        <i key={c.id} data-cat={c.id} style={{ flexGrow: c.tokens }} />
      ))}
      {libre > 0 ? <i data-cat="libre" style={{ flexGrow: libre }} /> : null}
    </div>
  );
}

/** Las secciones del prompt que la vista sabe nombrar y explicar (`electron/contexto-sesion.ts`, `SECCIONES_CONOCIDAS`). */
const SECCIONES = new Set(["intro", "arnes", "sesion", "memoria", "entorno", "contexto", "historial"]);
/** Las que escribe Trama, en español: su título ya se nombra traducido, así que la vista no repite el original. */
const TITULO_PROPIO = new Set(["historial"]);

/** El nombre de un bloque o de un ítem del sistema, en el idioma de la vista. Del prompt: la sección conocida, o su título tal cual, o "instrucción suelta". */
export function nombreSis(sis: Item["sis"], nombre: string, detalle: string | null, seccion?: string | null): string {
  switch (sis) {
    case "prompt":
      return seccion && SECCIONES.has(seccion) ? t(`ctxp.sis.sec.${seccion}` as "ctxp.sis.sec.intro") : nombre || t(seccion === "suelta" ? "ctxp.sis.suelta" : "ctxp.sis.prompt");
    case "hook":
      return t("ctxp.sis.hook", { nombre });
    case "diferidas":
      return t("ctxp.sis.diferidas", { n: detalle ?? "0" });
    case "entorno":
      return t("ctxp.sis.entorno");
    case "resto":
      return t("ctxp.sis.resto");
    default:
      return nombre;
  }
}

/** La explicación de una pieza del sistema: la de su sección si es del prompt, o la de su tipo. */
const ayudaSis = (it: Pick<Item, "sis" | "seccion">): string =>
  it.sis === "prompt"
    ? it.seccion && SECCIONES.has(it.seccion)
      ? `ctxp.ayuda.sec.${it.seccion}`
      : it.seccion === "suelta"
        ? "ctxp.ayuda.suelta"
        : "ctxp.ayuda.secOtra"
    : `ctxp.ayuda.${it.sis}`;

/** El mapa de bloques: lo más pesado de un vistazo. Cada bloque dice su nombre y lleva a su detalle; tocarlo abre la categoría. Clic derecho en Mensajes: compactar. */
export function Mapa({ d, apagados, alElegir, alMenu, tope = 14 }: { d: Desglose; apagados: VistaApagados["apagados"] | null; alElegir: (cat: Categoria, clave: string | null) => void; alMenu?: (cat: Categoria) => void; tope?: number }) {
  const total = d.ventana ?? d.usado ?? 1;
  const colocados = useMemo(() => treemap(bloques(d, tope, apagados), 100, ALTO_MAPA), [d, apagados, tope]);
  if (!colocados.length) return null;
  return (
    <div className="cp-mapa" role="group" aria-label={t("ctxp.mapa")}>
      {colocados.map((b) => {
        const nombre = b.resto ? "" : b.nombre === "…" ? t("ctxp.mapaCat", { cat: nombreCat(b.cat) }) : b.sis ? nombreSis(b.sis, b.nombre, null, b.seccion) : nombreLegible(b.nombre, b.cat) || nombreCat(b.cat);
        const caja = {
          left: `${b.x}%`,
          top: `${(b.y / ALTO_MAPA) * 100}%`,
          width: `${b.w}%`,
          height: `${(b.h / ALTO_MAPA) * 100}%`,
        };
        // Con lugar: nombre y tokens; con poco: sólo el nombre; sin lugar: nada (queda el aria-label y el tooltip).
        const lugar = b.w >= 17 && b.h >= 12 ? "todo" : b.w >= 10 && b.h >= 7 ? "nombre" : "nada";
        const txt = (
          <>
            {lugar !== "nada" && !b.resto ? <b>{nombre}</b> : null}
            {lugar === "todo" ? <span>{miles(b.tokens)}</span> : null}
          </>
        );
        if (b.resto)
          return (
            <div key={b.id} className="cp-bq" data-resto="" style={caja} role="img" aria-label={t("ctxp.mapaResto", { tokens: miles(b.tokens) })} data-tip={t("ctxp.mapaResto", { tokens: miles(b.tokens) })}>
              {lugar !== "nada" ? <b>{t("ctxp.resto")}</b> : null}
              {lugar === "todo" ? <span>{miles(b.tokens)}</span> : null}
            </div>
          );
        const dice = t("ctxp.mapaBloque", { nombre, cat: nombreCat(b.cat), tokens: miles(b.tokens), pct: porcentaje(b.tokens, total) });
        return (
          <button
            key={b.id}
            type="button"
            className="cp-bq"
            data-cat={b.cat}
            style={caja}
            aria-label={dice}
            data-tip={dice}
            onClick={() => alElegir(b.cat, b.clave)}
            onContextMenu={
              alMenu && b.cat === "mensajes"
                ? (e) => {
                    e.preventDefault();
                    alMenu(b.cat);
                  }
                : undefined
            }
          >
            {txt}
          </button>
        );
      })}
    </div>
  );
}

/** Cuántas veces se usó (o que nunca) y si la mete un hook: la palabra va siempre, el ícono acompaña. */
function Uso({ it }: { it: Item }) {
  const rec = it.recientes && it.recientes > 0 ? <span className="cp-uso">{it.recientes === 1 ? t("ctxp.recientes1", { dias: DIAS }) : t("ctxp.recientesN", { n: it.recientes, dias: DIAS })}</span> : null;
  if (it.porHook)
    return (
      <>
        <span className="cp-uso" data-hook="" data-tip={t("ctxp.porHookTip")}>
          <Zap size={11} strokeWidth={2.2} aria-hidden />
          {t("ctxp.porHook")}
        </span>
        {rec}
      </>
    );
  if (it.usos === null) return rec;
  if (it.nunca)
    return (
      <span className="cp-uso" data-nunca="">
        <CircleDashed size={11} strokeWidth={2.2} aria-hidden />
        {t("ctxp.usos0")}
      </span>
    );
  return (
    <>
      <span className="cp-uso">{it.usos === 0 ? (rec ? null : t("ctxp.usos0")) : it.usos === 1 ? t("ctxp.usos1") : t("ctxp.usosN", { n: it.usos })}</span>
      {rec}
    </>
  );
}

/** `t` con una clave y variables que se arman en `contexto-vista.ts` (el tipado fino no alcanza a una razón que viene de la regla). */
const tLibre = t as (k: string, v?: Record<string, string | number>) => string;

/** El veredicto de la fila: palabra e ícono (nunca sólo el color) y la razón en una línea. */
function Veredicto({ it, cat }: { it: Item; cat: Categoria }) {
  const j = veredictoDe({ ...it, cat });
  if (!j) return null;
  const Icono = j.veredicto === "vale" ? CircleCheck : j.veredicto === "dudoso" ? CircleHelp : CircleMinus;
  return (
    <>
      <span className="cp-vd" data-v={j.veredicto}>
        <Icono size={11} strokeWidth={2.2} aria-hidden />
        {t(`ctxp.vd.${j.veredicto}` as "ctxp.vd.vale")}
      </span>
      <span className="cp-vd-razon">{tLibre(j.razon.clave, { dias: DIAS, ...j.razon.vars })}</span>
    </>
  );
}

/** Los días que mira el historial de usos (electron/skills-catalogo.ts, `DIAS_USOS`). */
const DIAS = 30;

function FilaItem({ it, uid, foco, estimado, cat, hijo, padre, tabla }: { it: Item; uid: string; foco: boolean; estimado: boolean; cat?: Categoria; hijo?: boolean; padre?: string | null; tabla?: boolean }) {
  const { apagados, enMision } = useContext(Acc);
  const [hijos, setHijos] = useState(false);
  const [texto, setTexto] = useState(false);
  const apagado = it.apaga && apagados ? estaApagado(apagados, it.apaga) : false;
  const idHijos = useId();
  const idTexto = useId();
  const nombre = nombreSis(it.sis, it.nombre, it.detalle, it.seccion);
  const visible = nombreLegible(nombre, cat);
  // De una sección conocida del prompt se ve también su título original (salvo los que escribe Trama); de la suelta, sus primeras palabras.
  const detalle =
    it.sis === "diferidas" || it.sis === "resto"
      ? null
      : it.sis === "prompt" && it.seccion && SECCIONES.has(it.seccion)
        ? TITULO_PROPIO.has(it.seccion)
          ? null
          : it.nombre || null
        : it.detalle;
  const tipNombre = tabla ? [nombre, detalle && detalle !== nombre ? detalle : null].filter(Boolean).join(" · ") : visible !== nombre ? nombre : undefined;
  const interruptor = it.sis || it.cortados !== null ? <span className="cp-sw-hueco" /> : <Interruptor x={it.apaga} nombre={visible} protegida={it.protegida} />;
  return (
    <li id={`${uid}-${it.clave}`} className="cp-it" data-apagado={apagado ? "" : undefined} data-foco={foco ? "" : undefined} data-fantasma={it.fantasma ? "" : undefined}>
      <div className="cp-it-nom" data-tip={tipNombre || undefined}>
        <b>{visible}</b>
        {tabla && padre ? <small className="cp-it-padre">{padre}</small> : null}
        {tabla && apagado ? <span className="cp-it-off">{t("ctxp.apagada")}</span> : null}
        {detalle && !tabla ? (
          <Tooltip texto={detalle}>
            <small>{detalle}</small>
          </Tooltip>
        ) : null}
      </div>
      <span className="cp-num" data-tip={apagado ? t("ctxp.noSuma") : estimado ? t("ctxp.estimado") : undefined}>
        {it.tokens === null ? (it.fantasma ? "—" : t(it.diferida ? "ctxp.soloNombre" : "ctxp.sinTokens")) : `${estimado ? "≈" : ""}${miles(it.tokens)}`}
      </span>
      {tabla ? <span className="cp-it-control">{interruptor}</span> : interruptor}
      {tabla ? null : <div className="cp-it-det">
        {/* Con veredicto, su razón ya dice los usos (o que nunca, o que la carga un hook): no se repite. Sin veredicto (apagada, hija de un MCP) sigue el uso de siempre. */}
        {cat && !hijo && !apagado && veredictoDe({ ...it, cat }) ? <Veredicto it={it} cat={cat} /> : <Uso it={it} />}
        {it.sis ? <Ayuda k={ayudaSis(it)} nombre={visible} /> : null}
        {it.nunca && !it.porHook ? <Ayuda k="ctxp.ayuda.nunca" nombre={t("ctxp.usos0")} /> : null}
        {it.cortados ? (
          <span className="cp-etq" data-recortada="" data-tip={t("ctxp.recortadaTip")}>
            <Scissors size={10} strokeWidth={2.2} aria-hidden />
            {t("ctxp.recortada", { tokens: miles(it.cortados) })}
          </span>
        ) : null}
        {it.diferida ? <span className="cp-etq">{t("ctxp.diferida")}</span> : null}
        {it.diferida ? <Ayuda k="ctxp.ayuda.diferida" nombre={t("ctxp.diferida")} /> : null}
        {it.diferidos ? <span className="cp-etq">{t("ctxp.diferidosDe", { tokens: miles(it.diferidos) })}</span> : null}
        {it.resultados ? <span className="cp-etq">{t("ctxp.resultadosEn", { tokens: miles(it.resultados) })}</span> : null}
        {it.protegida ? (
          <span className="cp-etq">
            <Lock size={10} strokeWidth={2.2} aria-hidden />
            {t("ctxp.protegida")}
          </span>
        ) : null}
        {apagado ? (
          <span className="cp-etq" data-apagada="">
            {enMision ? null : <X size={10} strokeWidth={2.6} aria-hidden />}
            {it.fantasma ? t("ctxp.fantasma") : t("ctxp.apagada")}
          </span>
        ) : null}
        {it.hijos.length ? (
          <button type="button" className="cp-link" aria-expanded={hijos} aria-controls={idHijos} onClick={() => setHijos(!hijos)}>
            {hijos ? t("ctxp.ocultarHerramientas") : t("ctxp.verHerramientas", { n: it.hijos.length })}
          </button>
        ) : null}
        {it.texto ? (
          <button type="button" className="cp-link" aria-expanded={texto} aria-controls={idTexto} onClick={() => setTexto(!texto)}>
            {texto ? t("ctxp.ocultarTexto") : t("ctxp.verTexto")}
          </button>
        ) : null}
      </div>}
      {texto && it.texto ? (
        <div id={idTexto} className="cp-texto">
          <pre tabIndex={0} aria-label={t("ctxp.textoDe", { nombre: visible })}>
            {it.texto}
          </pre>
          {it.truncado ? <small>{t("ctxp.textoCortado", { n: miles(it.texto.length) })}</small> : null}
        </div>
      ) : null}
      {hijos ? (
        <ul id={idHijos} className="cp-hijos" aria-label={t("ctxp.herramientasDe", { srv: visible })}>
          {it.hijos.map((h) => (
            <FilaItem key={h.clave} it={h} uid={`${uid}-${it.clave}`} foco={false} estimado={estimado} hijo />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

const motivoDe = (d: Desglose) =>
  d.fuente !== "sin-desglose" && d.motivo === null ? null : t(d.motivo === "sin-transcript" ? "ctxp.sinDesglose.sinTranscript" : d.motivo === "sin-uso" ? "ctxp.sinDesglose.sinUso" : "ctxp.sinDesglose.motor");

/** La fila de Compactar bajo el título de Mensajes: botón, confirmación de una línea y el resultado. */
export function FilaCompactar({ c, sinLider }: { c: ReturnType<typeof useCompactar>; sinLider: boolean }) {
  const { enMision } = useContext(Acc);
  const { fase } = c;
  const trabajando = fase === "enviando" || fase === "esperando" || fase === "compactando" || fase === "midiendo";
  const claseBtn = enMision ? "capsula cp-compactar-btn" : "btn2 cp-compactar-btn";
  return (
    <div className="cp-compactar">
      {fase === "preguntando" ? (
        <div className="cp-confirmar" role="alertdialog" aria-label={t("ctxp.compactarPregunta")}>
          <span>{t("ctxp.compactarPregunta")}</span>
          <button type="button" className={enMision ? "capsula" : "btn2"} autoFocus onClick={c.confirmar}>
            {t("ctxp.compactarSi")}
          </button>
          <button type="button" className="cp-link" onClick={c.cancelar}>
            {t("ctxp.cancelar")}
          </button>
        </div>
      ) : (
        <button type="button" className={claseBtn} disabled={!c.puede} aria-busy={trabajando || undefined} data-tip={c.porque} onClick={c.pedir}>
          <Minimize2 size={13} strokeWidth={1.9} aria-hidden />
          {trabajando ? t("ctxp.compactandoAhora") : t("ctxp.compactar")}
        </button>
      )}
      {sinLider ? <small>{t("ctxp.compactarWorker")}</small> : null}
      <p className="cp-vivo" role={c.nota && !c.nota.ok ? "alert" : "status"} data-error={c.nota && !c.nota.ok ? "" : undefined}>
        {c.nota?.texto}
      </p>
    </div>
  );
}

/** El `autoCompactWindow` del settings (el que lee el anillo): el tope del panel cuando el desglose no trae uno propio (CTX-43). */
function useAutoCompact(): number | null {
  useEffect(leerUmbral, []);
  return useSyncExternalStore(suscribirUmbral, umbralLeido).autoCompact;
}

/** Lo que mide el líder, para el resumen de «Misión»: el anillo, cuánto va de la ventana y la barra de colores. Sin listas. */
export function ResumenContexto({ d, apagados }: { d: Desglose | null; apagados: VistaApagados["apagados"] | null }) {
  const autoCompact = useAutoCompact();
  const usado = d ? usadoNeto(d, apagados) : null;
  if (!d || usado === null) return <p className="ms-res-nada">{t("mision.contexto.midiendo")}</p>;
  const lec = lecturaUsada(d, apagados, autoCompact);
  const umbral = d.ventana ? (lec?.umbral ?? d.ventana) : null;
  const cats = categorias(d, apagados).filter((c) => c.tokens > 0);
  return (
    <div className="cp ms-res-ctx">
      {lec ? (
        <Anillo fraccion={lec.pct / 100} tamano={40} tono={lec.nivel === "rojo" ? "error" : lec.nivel === "ambar" ? "aviso" : "acento"}>
          {Math.round(lec.pct)}%
        </Anillo>
      ) : null}
      <p>
        <b>
          {d.estimado ? "≈" : ""}
          {umbral !== null ? t("mision.contexto.usadoCorto", { usado: tokensCorto(usado), ventana: tokensCorto(umbral) }) : t("ctxp.usado", { usado: miles(usado) })}
        </b>
        {lec && lec.nivel !== "normal" ? (
          <span data-nivel={lec.nivel}>
            <TriangleAlert size={13} strokeWidth={2} aria-hidden />
            {t(lec.nivel === "rojo" ? "ctxp.ventanaLlena" : "ctxp.ventanaCasi")}
          </span>
        ) : null}
      </p>
      <Barra cats={cats} d={d} fina />
    </div>
  );
}

const CATEGORIAS_ABIERTAS: readonly Categoria[] = ["mcp", "skills", "memoria"];
const FILAS_INICIALES = 3;
const PESADAS = 5;

/** El desglose entero de uno: resumen, barra, mapa y las categorías con sus ítems. `lider`: si es el de un líder, deja compactarlo; `sub`: es el de un subagente (no se compacta). */
function Detalle({ d, uid, inicial, lider, alRefrescar, sub, accion, tabla = false }: { d: Desglose; uid: string; inicial?: Categoria | null; lider?: Lider | null; alRefrescar: () => void; sub?: boolean; accion?: ReactNode; tabla?: boolean }) {
  const { protegidas, apagados, recientes, enMision } = useContext(Acc);
  const islaResumen = tabla || !!enMision;
  const [abiertas, setAbiertas] = useState<ReadonlySet<Categoria>>(() => new Set(tabla ? CATEGORIAS_ABIERTAS : inicial ? [inicial] : []));
  const [extendidas, setExtendidas] = useState<ReadonlySet<Categoria>>(new Set());
  const alternar = (id: Categoria) => setAbiertas((v) => {
    const n = new Set(tabla ? v : []);
    if (v.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const [foco, setFoco] = useState<string | null>(null);
  const cats = useMemo(() => {
    const medidas = categorias(d, apagados);
    if (!tabla) return medidas;
    const neto = new Map(medidas.map((c) => [c.id, c]));
    // Una categoría que llegó a cero sigue a mano para volver a prender sus piezas.
    const filas = categorias(d).map((c) => neto.get(c.id) ?? { ...c, tokens: 0, pct: 0 });
    const sistema = filas.findIndex((c) => c.id === "sistema");
    const mcp = filas.findIndex((c) => c.id === "mcp");
    if (sistema > mcp && mcp !== -1) filas.splice(mcp, 0, ...filas.splice(sistema, 1));
    return filas;
  }, [d, apagados, tabla]);
  const autoCompact = useAutoCompact();
  const lec = lecturaUsada(d, apagados, autoCompact);
  const frac = lec === null ? null : lec.pct / 100;
  const usado = usadoNeto(d, apagados);
  const total = d.ventana ?? d.usado ?? 0;
  const compactar = useCompactar(lider ?? null, d, alRefrescar);
  const fijo = useMemo(() => (tabla || motivoDe(d) ? null : resumenFijo(d, { apagados, recientes }, protegidas)), [d, apagados, recientes, protegidas, tabla]);
  const elegir = useCallback((c: Categoria, clave: string | null) => {
    setAbiertas(new Set([c]));
    setFoco(clave);
  }, []);
  // Al venir de un bloque, el ítem se ve sin tener que buscarlo en la lista.
  useEffect(() => {
    if (foco) document.getElementById(`${uid}-${foco}`)?.scrollIntoView({ block: "nearest" });
  }, [foco, abiertas, uid]);
  // Captura `contexto-prefacio-codex`: baja hasta las partes del prefacio, que quedan debajo del anillo y el mapa.
  useEffect(() => {
    if (MODO.captura !== "contexto-prefacio-codex" || inicial !== "prefacio") return;
    const x = setTimeout(() => document.getElementById(`${uid}-cat-prefacio`)?.scrollIntoView({ block: "center" }), 150);
    return () => clearTimeout(x);
  }, [inicial, uid]);
  const vacio = motivoDe(d);
  if (vacio && !cats.length) return <p className="cp-nada">{vacio}</p>;
  const baja = d.usado !== null && usado !== null && usado < d.usado;
  const menuMensajes = () => {
    elegir("mensajes", null);
    compactar.pedir();
  };
  const menuTitulo = (e: ReactMouseEvent) => {
    e.preventDefault();
    menuMensajes();
  };
  const pct = frac === null ? null : Math.round(frac * 100);
  const aro = pct === null ? null : (
    <svg className="cp-anillo" viewBox="0 0 36 36" aria-hidden>
      <circle className="cp-anillo-pista" cx="18" cy="18" r="15" pathLength="100" />
      <circle className="cp-anillo-arco" cx="18" cy="18" r="15" pathLength="100" strokeDasharray={`${Math.min(100, pct)} 100`} />
    </svg>
  );
  const filas = cats.map((c) => {
    const crudo = d.categorias.filter((x) => x.id === c.id && !x.diferido).reduce((n, x) => n + x.tokens, 0);
    const items = CON_ITEMS.has(c.id) ? ordenarPorVeredicto(itemsDe(d, c.id, protegidas, { apagados, recientes, tokensCat: crudo }), c.id) : [];
    return { c, items };
  });
  const pesadas = tabla
    ? filas.flatMap(({ c, items }) => items.filter((it) => (it.tokens ?? 0) > 0 && !it.diferida && it.sis !== "resto" && !(it.apaga && apagados && estaApagado(apagados, it.apaga))).map((it) => ({ c, it })))
        .sort((a, b) => (b.it.tokens ?? 0) - (a.it.tokens ?? 0)).slice(0, PESADAS)
    : [];
  const umbral = d.ventana ? (lec?.umbral ?? d.ventana) : null;
  const libreUmbral = umbral !== null && usado !== null ? Math.max(0, umbral - usado) : null;
  const detallesMedicion: string[] = [];
  if (islaResumen && usado !== null && umbral !== null && d.ventana) {
    detallesMedicion.push(`${d.estimado ? "≈" : ""}${t("ctxp.usadoDe", { usado: miles(usado), ventana: miles(umbral) })}`);
    if (baja && d.usado !== null) detallesMedicion.push(t("ctxp.sinLoApagado", { medido: miles(d.usado), neto: miles(usado) }));
    if (autoCompact) detallesMedicion.push(t("mision.contexto.compactaSola"));
    if (lec && lec.umbral < d.ventana) detallesMedicion.push(t("ctxp.ventanaModelo", { ventana: miles(d.ventana) }));
    if (d.estimado) detallesMedicion.push(t("ctxp.estimado"));
    if (d.ventanaEstimada) detallesMedicion.push(t("ctxp.ventanaSupuesta"));
    if (d.desactualizado && d.medidoEn) detallesMedicion.push(t("ctxp.medidoA", { hora: new Date(d.medidoEn).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) }));
  }
  return (
    <div className="cp-det" data-tabla={tabla ? "" : undefined}>
      <div className="cp-det-izq">
      {fijo && fijo.fijo > 0 ? (
        <div className="cp-fijo">
          <Tooltip texto={t("ctxp.vd.fijoTip")} lado="abajo">
            <Pastilla icono={Pin} contador={tokensCorto(fijo.fijo)} tabIndex={0}>
              {t("ctxp.vd.fijo")}
            </Pastilla>
          </Tooltip>
          <Tooltip texto={t("ctxp.vd.recuperableTip")} lado="abajo">
            <Pastilla icono={Recycle} tono="acento" contador={tokensCorto(fijo.recuperable)} tabIndex={0}>
              {t("ctxp.vd.recuperable")}
            </Pastilla>
          </Tooltip>
        </div>
      ) : null}
      {islaResumen ? (
        <div className="cp-ventana isla" data-nivel={lec?.nivel === "rojo" ? "lleno" : lec?.nivel === "ambar" ? "casi" : undefined}>
          <div className="cp-ventana-top">
            {usado !== null && d.ventana && umbral !== null ? (
              <>
                {pct !== null ? (
                  <div className="cp-aro-tabla">
                    {aro}
                    <b aria-hidden>{pct} %</b>
                  </div>
                ) : aro}
                <div className="cp-uso-total">
                  {pct !== null ? <span className="cp-sr">{t("ctxp.pctVentana", { pct })}</span> : null}
                  <b className="cp-cifra-pri">
                    {d.estimado ? "≈" : ""}
                    {t("mision.contexto.usadoCorto", { usado: tokensCorto(usado), ventana: tokensCorto(umbral) })}
                    {d.ventanaEstimada ? "*" : ""}
                  </b>
                  <span className="cp-cifra-sec">
                    <span>{libreUmbral !== null && libreUmbral > 0 ? t("mision.contexto.libres", { libre: tokensCorto(libreUmbral) }) : t("mision.contexto.sinLibres")}</span>
                    {baja && d.usado !== null ? <span className="cp-ahorro-chip">{t("mision.contexto.ahorroProximo", { ahorro: tokensCorto(d.usado - usado) })}</span> : null}
                    {detallesMedicion.length ? (
                      <Info etiqueta={t("mision.contexto.detalleMedicion")}>
                        <span className="cp-med-det">
                          {detallesMedicion.map((linea, i) => (
                            <span key={i}>{linea}</span>
                          ))}
                        </span>
                      </Info>
                    ) : null}
                  </span>
                </div>
              </>
            ) : usado !== null ? (
              <p className="cp-uso-total">
                <b className="cp-cifra-pri">{t("ctxp.usado", { usado: miles(usado) })}</b>
              </p>
            ) : null}
            {accion ? <span className="cp-ventana-acc">{accion}</span> : null}
          </div>
          {lec && lec.nivel !== "normal" ? (
            <p className="cp-nivel">
              <TriangleAlert size={13} strokeWidth={2} aria-hidden />
              {t(lec.nivel === "rojo" ? "ctxp.ventanaLlena" : "ctxp.ventanaCasi")}
            </p>
          ) : null}
          <Barra cats={cats.filter((c) => c.tokens > 0)} d={d} fina={tabla} />
        </div>
      ) : (
        <>
          {usado !== null && d.ventana ? (
            <div className="cp-ventana" data-nivel={lec?.nivel === "rojo" ? "lleno" : lec?.nivel === "ambar" ? "casi" : undefined}>
              {aro}
              <p className="cp-uso-total">
                {pct !== null ? <span className="cp-sr">{t("ctxp.pctVentana", { pct })}</span> : null}
                {pct !== null ? <b className="cp-pct-grande" aria-hidden>{pct} %</b> : null}
                <span className="cp-num" data-tip={lec && lec.umbral < d.ventana ? t("ctxp.ventanaModelo", { ventana: miles(d.ventana) }) : undefined}>
                  {d.estimado ? <span data-tip={t("ctxp.estimado")}>≈</span> : null}
                  {t("ctxp.usadoDe", { usado: miles(usado), ventana: miles(lec?.umbral ?? d.ventana) })}
                  {d.ventanaEstimada ? <span data-tip={t("ctxp.ventanaSupuesta")}>*</span> : null}
                </span>
                {lec && lec.nivel !== "normal" ? <span className="cp-nivel">{t(lec.nivel === "rojo" ? "ctxp.ventanaLlena" : "ctxp.ventanaCasi")}</span> : null}
              </p>
            </div>
          ) : usado !== null ? (
            <p className="cp-uso-total">
              <b className="cp-num">{t("ctxp.usado", { usado: miles(usado) })}</b>
            </p>
          ) : null}
          {baja && d.usado !== null && usado !== null ? <p className="cp-nota">{t("ctxp.sinLoApagado", { medido: miles(d.usado), neto: miles(usado) })}</p> : null}
          {d.desactualizado && d.medidoEn ? <p className="cp-nota">{t("ctxp.medidoA", { hora: new Date(d.medidoEn).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) })}</p> : null}
          <Barra cats={cats} d={d} />
        </>
      )}
      {tabla ? null : <Mapa d={d} apagados={apagados} alElegir={elegir} alMenu={lider ? menuMensajes : undefined} />}
      </div>
      <ul className="cp-cats" aria-label={tabla ? t("mision.contexto.desglose") : undefined}>
        {filas.map(({ c, items }) => {
          const abre = abiertas.has(c.id);
          const idCuerpo = `${uid}-cat-${c.id}`;
          const nombre = tabla && c.id === "sistema" ? t("mision.contexto.sistema") : nombreCat(c.id);
          const cantidad = d.fuente === "previa" && c.id === "mcp" ? (
            // Los MCP se conectan al arrancar: en la vista previa no tienen número (no es un cero).
            <span className="cp-num" data-tip={t("ctxp.previa.mcp")}>{t("ctxp.previa.sinDato")}</span>
          ) : (
            <span className="cp-num" data-tip={c.estimado ? t("ctxp.estimado") : undefined}>
              {c.estimado ? "≈" : ""}{miles(c.tokens)}
            </span>
          );
          const mas = Math.max(0, items.length - FILAS_INICIALES);
          const extendida = extendidas.has(c.id);
          const cuentasNom = c.id === "memoria"
            ? items.reduce((m, it) => m.set(it.nombre, (m.get(it.nombre) ?? 0) + 1), new Map<string, number>())
            : null;
          const botonCat = (
            <button
              type="button"
              aria-expanded={abre}
              aria-controls={abre ? idCuerpo : undefined}
              data-tip={islaResumen ? undefined : t("ctxp.verDetalle", { cat: nombre })}
              onClick={() => alternar(c.id)}
            >
              <i className="cp-color" aria-hidden />
              <span className="cp-cat-n">{nombre}</span>
              {islaResumen ? (
                <ChevronRight size={13} strokeWidth={2} className="cp-chev" aria-hidden />
              ) : (
                <>
                  {cantidad}
                  {!(d.fuente === "previa" && c.id === "mcp") ? <span className="cp-pct">{porcentaje(c.tokens, total)} %</span> : null}
                  <ChevronRight size={14} strokeWidth={2} className="cp-chev" aria-hidden />
                </>
              )}
            </button>
          );
          return (
            <li key={c.id} className="cp-cat" data-cat={c.id} data-abierta={abre ? "" : undefined}>
              <div className="cp-cat-cab">
                <h4 onContextMenu={c.id === "mensajes" && lider ? menuTitulo : undefined}>
                  {islaResumen ? (
                    <Tooltip texto={t(`ctxp.ayuda.${c.id}` as "ctxp.ayuda.mensajes")} alPaso>
                      {botonCat}
                    </Tooltip>
                  ) : botonCat}
                </h4>
                {islaResumen ? (
                  <>
                    <span className="cp-cat-ayuda"><Ayuda k={`ctxp.ayuda.${c.id}`} nombre={nombre} /></span>
                    {!tabla && !(d.fuente === "previa" && c.id === "mcp") ? <span className="cp-pct">{porcentaje(c.tokens, total)} %</span> : null}
                    {cantidad}
                  </>
                ) : <Ayuda k={`ctxp.ayuda.${c.id}`} nombre={nombre} />}
              </div>
              {c.id === "mensajes" && !sub && !tabla ? <FilaCompactar c={compactar} sinLider={!lider} /> : null}
              {abre && tabla ? (
                <div id={idCuerpo} className="cp-pozo pozo">
                  {items.length ? (
                    <ul className="cp-items" aria-label={nombre}>
                      {items.slice(0, extendida ? undefined : FILAS_INICIALES).map((it) => {
                        const padre = cuentasNom && (cuentasNom.get(it.nombre) ?? 0) > 1 ? carpetaPadre(it.detalle) : null;
                        return <FilaItem key={it.clave} it={it} uid={`${uid}-${c.id}`} foco={false} estimado={c.estimado || d.estimado} cat={c.id} padre={padre} tabla />;
                      })}
                    </ul>
                  ) : (
                    <p className="cp-nada">{t(`ctxp.catDesc.${c.id}` as "ctxp.catDesc.sistema")}</p>
                  )}
                  {mas ? (
                    <div className="cp-tabla-mas">
                      <button type="button" className="cp-ver-mas" aria-expanded={extendida} aria-controls={idCuerpo} onClick={() => setExtendidas((v) => {
                        const n = new Set(v);
                        if (!n.delete(c.id)) n.add(c.id);
                        return n;
                      })}>
                        {extendida ? t("mision.verMenos") : t("mision.verMas", { n: mas })}
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : abre ? (
                <div id={idCuerpo} className={enMision ? "cp-cuerpo cp-pozo pozo" : "cp-cuerpo"}>
                  {c.id === "prefacio" ? <p className="cp-nota">{t("ctxp.prefacio.nota")}</p> : null}
                  {c.id === "sistema" && d.sistema.some((p) => p.tipo === "prompt") ? <p className="cp-nota">{d.promptVersion ? t("ctxp.sis.notaVersion", { version: d.promptVersion }) : t("ctxp.sis.nota")}</p> : null}
                  {items.some((it) => !it.sis && it.cortados === null) ? <Alcance /> : null}
                  {items.length ? (
                    <ul className="cp-items" aria-label={nombreCat(c.id)}>
                      {items.map((it, k) => (
                        <Fragment key={it.clave}>
                          {c.id === "herramientas" && (k === 0 || items[k - 1].diferida !== it.diferida) ? (
                            <li className="cp-sub" aria-hidden="true">
                              {t(it.diferida ? "ctxp.herr.diferidas" : "ctxp.herr.cargadas", { n: items.filter((x) => x.diferida === it.diferida).length })}
                            </li>
                          ) : null}
                          <FilaItem it={it} uid={`${uid}-${c.id}`} foco={foco === it.clave} estimado={c.estimado || d.estimado} cat={c.id} />
                        </Fragment>
                      ))}
                    </ul>
                  ) : (
                    <p className="cp-nada">{t(`ctxp.catDesc.${c.id}` as "ctxp.catDesc.sistema")}</p>
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {tabla ? <FilaCompactar c={compactar} sinLider={!lider} /> : null}
      {pesadas.length ? (
        <details className="cp-pesadas">
          <summary>
            <ChevronRight size={13} strokeWidth={2} className="cp-chev" aria-hidden />
            {t("mision.contexto.pesa")}
          </summary>
          <ul className="pozo">
            {pesadas.map(({ c, it }) => (
              <li key={`${c.id}-${it.clave}`}>
                <span data-tip={nombreLegible(nombreSis(it.sis, it.nombre, it.detalle, it.seccion), c.id) !== it.nombre ? it.nombre : undefined}>
                  {nombreLegible(nombreSis(it.sis, it.nombre, it.detalle, it.seccion), c.id)}
                </span>
                <b className="cp-num">{miles(it.tokens!)}</b>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {vacio ? <p className="cp-nada">{vacio}</p> : null}
    </div>
  );
}

// --- Líder y workers ------------------------------------------------------------------------------------------------------------------------

function Cargando({ carga, alReintentar }: { carga: Carga | undefined; alReintentar: () => void }) {
  if (!carga) return <p className="cp-nada">{t("ctxp.leyendo")}</p>;
  return (
    <div className="cp-error" role="alert">
      <p>{t("ctxp.error", { motivo: carga.error ?? "?" })}</p>
      <button type="button" className="btn2" onClick={alReintentar}>
        {t("ctxp.reintentar")}
      </button>
    </div>
  );
}

function FilaWorker({ h, carga, abierto, alAlternar, alAbrir, alReintentar, alRefrescar, inicial }: { h: Hilo; carga: Carga | undefined; abierto: boolean; alAlternar: () => void; alAbrir: () => void; alReintentar: () => void; alRefrescar: () => void; inicial?: Categoria | null }) {
  const id = useId();
  const { apagados } = useContext(Acc);
  const d = carga?.d ?? null;
  const cats = useMemo(() => (d ? categorias(d, apagados) : []), [d, apagados]);
  const autoCompact = useAutoCompact();
  const frac = d ? fraccionUsada(d, apagados, autoCompact) : null;
  const tipo = h.en_cola ? "cola" : (tipoDe(h, h.estado)?.tipo ?? "");
  const estado = h.en_cola ? t("ctxp.enCola") : (tipoDe(h, h.estado)?.texto ?? h.estado);
  return (
    <li className="cp-w" data-abierto={abierto ? "" : undefined} data-tipo={tipo || undefined}>
      <div className="cp-w-cab">
        <button type="button" className="cp-w-btn" aria-expanded={abierto} aria-controls={id} onClick={alAlternar}>
          <ChevronRight size={14} strokeWidth={2} className="cp-chev" aria-hidden />
          <span className="cp-w-nom">
            <b>{tareaDe(h)}</b>
            <span className="cp-w-est" data-tipo={tipo}>
              <i aria-hidden />
              {estado}
            </span>
          </span>
          {d && d.fuente !== "sin-desglose" && d.ventana ? (
            <span className="cp-w-mini">
              <span className="cp-pct" data-tip={d.estimado ? t("ctxp.estimado") : undefined}>
                {d.estimado ? "≈" : ""}
                {frac !== null ? Math.round(frac * 100) : 0} %
              </span>
              <Barra cats={cats} d={d} fina />
            </span>
          ) : (
            <span className="cp-w-mini">
              <span className="cp-pct">{carga ? t("comun.sinDato") : "…"}</span>
            </span>
          )}
        </button>
        <button type="button" className="cp-ico" aria-label={t("ctxp.abrirHilo", { n: tareaDe(h) })} data-tip={t("ctxp.abrirHilo", { n: tareaDe(h) })} onClick={alAbrir}>
          <ArrowUpRight size={14} strokeWidth={1.8} />
        </button>
      </div>
      {abierto ? (
        <div id={id} className="cp-w-cuerpo">
          {d ? <Detalle d={d} uid={`w-${h.id}`} inicial={inicial} alRefrescar={alRefrescar} /> : <Cargando carga={carga} alReintentar={alReintentar} />}
        </div>
      ) : null}
    </li>
  );
}

// --- Subagentes ---------------------------------------------------------------------------------------------------------------------------

/** El gasto de un subagente: entrada, caché escrito, caché leído y salida, en una línea (sin color solo: son palabras). */
const gastoEnLinea = (g: SubagenteGasto["tokens"]) => t("consumo.desglose", { e: miles(g.entrada), c: miles(g.cacheCreado), l: miles(g.cacheLeido), s: miles(g.salida) });

/** Un subagente que el líder lanzó con la herramienta Agent: su gasto y, al abrirlo, el desglose de su contexto (sólo lectura). */
function FilaSubagente({ s, abierto, foco, refresco, alAlternar }: { s: SubagenteGasto; abierto: boolean; foco: boolean; refresco: number; alAlternar: () => void }) {
  const id = useId();
  const raiz = useRef<HTMLLIElement>(null);
  const acc = useContext(Acc);
  const [carga, setCarga] = useState<Carga | undefined>();
  // Solo al abrirlo se lee su desglose; mientras corre y sigue creciendo (más pedidos) o con Actualizar, se vuelve a leer.
  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    fuenteContexto.desglose({ subagente: { lider: s.sid, id: s.id } }).then(
      (d) => vivo && setCarga({ d, error: null }),
      (e) => vivo && setCarga((a) => ({ d: a?.d ?? null, error: mensaje(e) })),
    );
    return () => {
      vivo = false;
    };
  }, [abierto, s.sid, s.id, s.pedidos, refresco]);
  useEffect(() => {
    if (foco) raiz.current?.scrollIntoView({ block: "start" });
  }, [foco]);
  const pct = pctContexto(s);
  const lectura = useMemo(() => ({ ...acc, lectura: true }), [acc]);
  const etq = [s.tipo, s.modelo].filter(Boolean).join(" · ");
  const ctx = s.contexto ?? 0;
  return (
    <li ref={raiz} id={`cp-sub-${s.id}`} className="cp-w cp-sub" data-abierto={abierto ? "" : undefined} data-foco={foco ? "" : undefined}>
      <div className="cp-w-cab">
        <button type="button" className="cp-w-btn" aria-expanded={abierto} aria-controls={id} onClick={alAlternar}>
          <ChevronRight size={14} strokeWidth={2} className="cp-chev" aria-hidden />
          <span className="cp-w-nom">
            <Tooltip texto={s.descripcion}>
              <b>{s.descripcion}</b>
            </Tooltip>
            <span className="cp-w-est" data-tipo={tipoEstadoSub(s.estado)}>
              <i aria-hidden />
              {t(claveEstadoSub(s.estado))}
              {etq ? <small>{etq}</small> : null}
            </span>
          </span>
          <span className="cp-w-mini">
            <span className="cp-pct cp-num" data-tip={`${t("ctxp.subGasto", { tokens: miles(s.tokens.total) })}: ${gastoEnLinea(s.tokens)}`}>
              {t("sub.tokens", { n: tokensCorto(s.tokens.total) })}
            </span>
            {pct !== null ? (
              <span className="cp-barra" data-fina="" role="img" aria-label={t("ctxp.subContexto", { pct })} data-tip={t("ctxp.subContexto", { pct })}>
                <i data-cat="mensajes" style={{ flexGrow: ctx }} />
                <i data-cat="libre" style={{ flexGrow: Math.max(0, s.ventana - ctx) }} />
              </span>
            ) : null}
          </span>
        </button>
      </div>
      {abierto ? (
        <div id={id} className="cp-w-cuerpo">
          <h4 className="cp-sub-t">{t("ctxp.subLo")}</h4>
          <dl className="cp-sub-gasto">
            <dt>{t("contexto.nuevos")}</dt>
            <dd className="cp-num">{miles(s.tokens.entrada)}</dd>
            <dt>{t("contexto.creada")}</dt>
            <dd className="cp-num">{miles(s.tokens.cacheCreado)}</dd>
            <dt>{t("contexto.leida")}</dt>
            <dd className="cp-num">{miles(s.tokens.cacheLeido)}</dd>
            <dt>{t("contexto.salida")}</dt>
            <dd className="cp-num">{miles(s.tokens.salida)}</dd>
            <dt className="cp-sub-total">{t("ctxp.subTotalFila")}</dt>
            <dd className="cp-num cp-sub-total">{miles(s.tokens.total)}</dd>
            <dt>{t("ctxp.subPedidos")}</dt>
            <dd className="cp-num">{miles(s.pedidos)}</dd>
            <dt>{t("ctxp.subHerramientas")}</dt>
            <dd className="cp-num">{miles(s.herramientas)}</dd>
          </dl>
          <h4 className="cp-sub-t">{t("ctxp.subDesglose")}</h4>
          <Acc.Provider value={lectura}>
            {carga?.d ? <Detalle d={carga.d} uid={`sub-${s.id}`} sub alRefrescar={() => {}} /> : carga ? <Cargando carga={carga} alReintentar={() => setCarga(undefined)} /> : <p className="cp-nada">{t("ctxp.subLeyendo")}</p>}
          </Acc.Provider>
        </div>
      ) : null}
    </li>
  );
}

/** La lista de subagentes del líder, con lo que gastaron entre todos. Sólo se pinta con alguno: sin ellos queda la frase de que no hubo. */
function SeccionSubagentes({ lista, abiertos, foco, refresco, alAlternar }: { lista: readonly SubagenteGasto[] | null; abiertos: ReadonlySet<string>; foco: string | null; refresco: number; alAlternar: (id: string) => void }) {
  const ordenados = useMemo(() => ordenSubs(lista ?? []), [lista]);
  const total = useMemo(
    () => ordenados.reduce((n, s) => ({ entrada: n.entrada + s.tokens.entrada, cacheCreado: n.cacheCreado + s.tokens.cacheCreado, cacheLeido: n.cacheLeido + s.tokens.cacheLeido, salida: n.salida + s.tokens.salida, total: n.total + s.tokens.total }), { entrada: 0, cacheCreado: 0, cacheLeido: 0, salida: 0, total: 0 }),
    [ordenados],
  );
  return (
    <section className="cp-sesion" aria-label={t("ctxp.subagentes", { n: ordenados.length })}>
      <h3 className="cp-h">
        <span>{t("ctxp.subagentes", { n: ordenados.length })}</span>
      </h3>
      {lista === null ? (
        <p className="cp-nada">{t("ctxp.leyendo")}</p>
      ) : ordenados.length === 0 ? (
        <p className="cp-nada">{t("ctxp.sinSubagentes")}</p>
      ) : (
        <>
          <p className="cp-nota" data-tip={t("ctxp.subTotalDesglose")}>
            <b className="cp-num">{t("ctxp.subTotal", { tokens: miles(total.total) })}</b>
            <span>{gastoEnLinea(total)}</span>
          </p>
          <ul className="cp-ws">
            {ordenados.map((s) => (
              <FilaSubagente key={s.id} s={s} abierto={abiertos.has(s.id)} foco={foco === s.id} refresco={refresco} alAlternar={() => alAlternar(s.id)} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

// --- Catálogo de skills ---------------------------------------------------------------------------------------------------------------------

function FilaSkill({ s, nunca, porHook, veces }: { s: SkillCatalogo; nunca: boolean; porHook: boolean; veces: number }) {
  const { apagados, enMision } = useContext(Acc);
  const apagada = s.estado === "apagada" || (apagados ? estaApagado(apagados, { tipo: "skills", nombre: s.clave }) : false);
  const origen = s.origen === "plugin" || s.origen === "claudeai" ? pluginDeSkill(s) : s.origen === "proyecto" && s.de ? `${t("ctxp.origen.proyecto")}: ${s.de}` : t(`ctxp.origen.${s.origen}` as "ctxp.origen.usuario");
  const pluginOff = s.estado === "plugin-apagado";
  const nombreMostrar = enMision && s.origen === "plugin" ? s.nombre : s.clave;
  return (
    <li className="cp-it cp-sk" data-apagado={apagada || pluginOff ? "" : undefined}>
      <div className="cp-it-nom" data-tip={nombreMostrar !== s.clave ? s.clave : undefined}>
        <b>{nombreMostrar}</b>
        <small>{origen}</small>
      </div>
      <span className="cp-num" data-tip={s.tokensEstimado ? t("ctxp.estimado") : undefined}>
        {s.tokensEstimado ? "≈" : ""}
        {miles(s.tokens)}
      </span>
      {pluginOff ? <span className="cp-sw-hueco" /> : <Interruptor x={{ tipo: "skills", nombre: s.clave }} nombre={nombreMostrar} />}
      <p className="cp-sk-desc">{s.descripcion}</p>
      <div className="cp-it-det">
        {porHook && !apagada && !pluginOff ? (
          <span className="cp-uso" data-hook="" data-tip={t("ctxp.porHookTip")}>
            <Zap size={11} strokeWidth={2.2} aria-hidden />
            {t("ctxp.porHook")}
          </span>
        ) : null}
        {veces > 0 ? <span className="cp-uso">{veces === 1 ? t("ctxp.recientes1", { dias: DIAS }) : t("ctxp.recientesN", { n: veces, dias: DIAS })}</span> : null}
        {nunca && !porHook && !apagada && !pluginOff ? (
          <span className="cp-uso" data-nunca="">
            <CircleDashed size={11} strokeWidth={2.2} aria-hidden />
            {t("ctxp.usos0")}
          </span>
        ) : null}
        {apagada ? (
          <span className="cp-etq" data-apagada="">
            {enMision ? null : <X size={10} strokeWidth={2.6} aria-hidden />}
            {t("ctxp.apagada")}
          </span>
        ) : null}
        {pluginOff ? <span className="cp-etq">{t("ctxp.pluginApagado")}</span> : null}
      </div>
    </li>
  );
}

function CatalogoSkills({ cat, error, alReintentar, desgloses, accion }: { cat: Catalogo | null; error: string | null; alReintentar: () => void; desgloses: Desglose[]; accion?: ReactNode }) {
  const [f, setF] = useState<FiltroSkills>(() => ({ q: MODO.captura === "contexto-panel-skills" && MODO.variante === "buscar" ? "nube" : "", solo: MODO.captura === "contexto-panel-skills" && MODO.variante !== "buscar" ? "nunca" : "todas", plugin: "" }));
  const [limite, setLimite] = useState(PAGINA_SKILLS);
  const { apagados, enMision } = useContext(Acc);
  const entrada = useId();
  const usos = cat?.usos ?? null;
  // "Nunca usada" sólo se afirma con el historial de todas las sesiones recientes; sin él, no se sabe (nada de adivinar con la sesión abierta).
  const sabe = !!usos;
  const vistas = useMemo(() => usadas(desgloses, usos), [desgloses, usos]);
  // Lo que se muestra como apagado sale del registro (cambia al instante con un interruptor), no de lo leído.
  const lista = useMemo(
    () =>
      (cat?.skills ?? []).map((s): SkillCatalogo =>
        s.estado === "plugin-apagado" ? s : { ...s, estado: apagados && (apagados.skills.includes(s.clave) || apagados.skills.includes(s.nombre)) ? "apagada" : "activa" },
      ),
    [cat, apagados],
  );
  const plugins = useMemo(() => pluginsDe(lista), [lista]);
  const mostradas = useMemo(() => filtrarSkills(lista, f, { sabe, usadas: vistas }), [lista, f, sabe, vistas]);
  const pesan = useMemo(() => lista.filter((s) => s.estado === "activa").reduce((n, s) => n + s.tokens, 0), [lista]);
  const activas = lista.filter((s) => s.estado === "activa").length;
  useEffect(() => setLimite(PAGINA_SKILLS), [f]);
  if (error && !cat) return <Cargando carga={{ d: null, error }} alReintentar={alReintentar} />;
  if (!cat) return <p className="cp-nada">{t("ctxp.leyendo")}</p>;
  const filtros: [FiltroSkills["solo"], string][] = [
    ["todas", "ctxp.f.todas"],
    ["apagadas", "ctxp.f.apagadas"],
    ["nunca", "ctxp.f.nunca"],
  ];
  return (
    <div className="cp-cat-skills">
      <div className="cp-buscar-fila">
        <label className="cp-buscar" htmlFor={entrada}>
          <Search size={14} strokeWidth={1.8} aria-hidden />
          <input id={entrada} type="search" value={f.q} placeholder={t("ctxp.buscar")} aria-label={t("ctxp.buscarEtq")} spellCheck={false} autoComplete="off" onChange={(e) => setF({ ...f, q: e.target.value })} />
        </label>
        {accion}
      </div>
      <div className="cp-filtros" role="group" aria-label={t("ctxp.filtros")}>
        {filtros.map(([k, etq]) => (
          <button key={k} type="button" className={enMision ? "capsula cp-chip" : "cp-chip"} aria-pressed={f.solo === k} onClick={() => setF({ ...f, solo: k })}>
            {t(etq as "ctxp.f.todas")}
          </button>
        ))}
        {plugins.length ? (
          <label className="cp-plugin">
            <span className="cp-sr">{t("ctxp.plugin")}</span>
            <select value={f.plugin} onChange={(e) => setF({ ...f, plugin: e.target.value })}>
              <option value="">{t("ctxp.pluginTodos")}</option>
              {plugins.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <p className="cp-cuenta" role="status">
        {t("ctxp.cuenta", { n: mostradas.length, total: lista.length })}
        <span>{t("ctxp.activasPesan", { n: activas, tokens: miles(pesan) })}</span>
      </p>
      {usos ? <p className="cp-nota">{t("ctxp.usosRecientes", { dias: usos.dias, n: usos.sesiones })}</p> : <p className="cp-nota">{t("ctxp.sinUsosRecientes")}</p>}
      {f.solo === "nunca" && !sabe ? <p className="cp-nada">{t("ctxp.nuncaSinDato")}</p> : null}
      {mostradas.length === 0 && !(f.solo === "nunca" && !sabe) ? <p className="cp-nada">{t("ctxp.sinResultados")}</p> : null}
      {mostradas.length ? <Alcance /> : null}
      <ul className="cp-items">
        {mostradas.slice(0, limite).map((s) => (
          <FilaSkill
            key={s.id}
            s={s}
            nunca={sabe && !vistas.has(s.clave) && !vistas.has(s.nombre)}
            porHook={!!usos && (usos.porHook.includes(s.clave) || usos.porHook.includes(s.nombre))}
            veces={usos ? (usos.skills[s.clave] ?? usos.skills[s.nombre] ?? 0) : 0}
          />
        ))}
      </ul>
      {mostradas.length > limite ? (
        <button type="button" className={enMision ? "capsula cp-mas" : "btn2 cp-mas"} onClick={() => setLimite(limite + PAGINA_SKILLS)}>
          {t("ctxp.masSkills", { n: mostradas.length - limite })}
        </button>
      ) : null}
    </div>
  );
}

// --- El panel ------------------------------------------------------------------------------------------------------------------------------

type Props = {
  /** El líder que se mira (o el del worker que se mira); `null`: ninguno. */
  lider: Lider | null;
  /** Sus workers (los vivos primero). */
  workers: Hilo[];
  alCerrar: () => void;
  alAbrirHilo: (id: string) => void;
  acoplado?: boolean;
  enMision?: boolean;
  /** Cada vez que cambia lo medido del líder: con esto «Misión» arma su resumen sin pedirlo dos veces. */
  alMedir?: (d: Desglose | null, apagados: VistaApagados["apagados"] | null) => void;
};

type Pestana = "desglose" | "sesiones" | "skills" | "previa";

// --- Vista previa: qué cargaría un líder o un worker nuevo -------------------------------------------------------------------------------

const fechaCorta = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString(locale(), { day: "numeric", month: "short" }) : "—");

/**
 * Elegir qué lanzar (líder o worker nuevo), en qué proyecto y con qué modelo, y ver lo que cargaría sin lanzar nada. Reusa el detalle de una
 * sesión (barra, mapa, categorías, interruptores): apagar o prender vale para todo Trama y la cuenta se rehace sola. Si falta el prompt base de
 * esta versión de Claude Code se captura una vez (contexto-base.ts); sin la PC sólo se mira.
 */
function VistaPreviaTab({ refresco, accion }: { refresco: number; accion?: ReactNode }) {
  useModelosVivos();
  const { apagados, puede, enMision } = useContext(Acc);
  const [tipo, setTipo] = useState<"lider" | "worker">("lider");
  const [proyecto, setProyecto] = useState(MODO.captura === "contexto-panel-previa" || MODO.captura === "contexto-auditoria" ? "/home/persona/proyectos/atlas" : "");
  const [modelo, setModelo] = useState(MODELO_DEFAULT);
  const [carga, setCarga] = useState<{ v: VistaPrevia | null; error: string | null } | null>(null);
  const [capturando, setCapturando] = useState(false);
  const [errCaptura, setErrCaptura] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const sola = useRef(false);
  const uid = useId();
  const llaveApagados = JSON.stringify(apagados);

  // Se rehace al cambiar la elección, lo apagado o con Actualizar; mientras tanto se sigue viendo lo anterior.
  useEffect(() => {
    let vivo = true;
    fuenteContexto.previa({ tipo, proyecto, modelo }).then(
      (v) => vivo && setCarga({ v, error: null }),
      (e) => vivo && setCarga((a) => ({ v: a?.v ?? null, error: mensaje(e) })),
    );
    return () => {
      vivo = false;
    };
  }, [tipo, proyecto, modelo, llaveApagados, refresco, intento]);

  const capturar = useCallback(async (forzar: boolean) => {
    setCapturando(true);
    setErrCaptura(null);
    try {
      await fuenteContexto.capturarBase(forzar);
    } catch (e) {
      setErrCaptura(mensaje(e));
    } finally {
      setCapturando(false);
      setIntento((n) => n + 1);
    }
  }, []);

  // Sin prompt base se captura solo, una vez; si falla queda el botón. (Las capturas de pantalla muestran el estado "falta" tal cual.)
  const base = carga?.v?.base ?? null;
  useEffect(() => {
    if (base?.estado !== "falta" || !puede || sola.current || MODO.captura) return;
    sola.current = true;
    void capturar(false);
  }, [base?.estado, puede, capturar]);

  const v = carga?.v ?? null;
  const proyectos = v?.proyectos ?? [];
  const modelos = MODELOS.filter((m) => m.id.startsWith("claude-") && !m.plegado);
  const sinModelo = !modelos.some((m) => m.id === modelo);
  const tipos: ["lider" | "worker", string][] = [
    ["lider", "ctxp.previa.lider"],
    ["worker", "ctxp.previa.worker"],
  ];

  return (
    <div className="cp-previa">
      <div className="cp-ay-fila">
        <p className="cp-nota">{t("ctxp.previa.intro")}</p>
        <Ayuda k="ctxp.previa.ayuda" nombre={t("ctxp.previa")} />
      </div>
      <div className="cp-previa-form">
        <div className="cp-previa-tipos-fila">
          <div className="cp-previa-tipos" role="group" aria-label={t("ctxp.previa.tipo")}>
            {tipos.map(([k, etq]) => (
              <button key={k} type="button" className={enMision ? "capsula cp-chip" : "cp-chip"} aria-pressed={tipo === k} onClick={() => setTipo(k)}>
                {t(etq as "ctxp.previa.lider")}
              </button>
            ))}
          </div>
          {accion}
        </div>
        <label className="cp-previa-campo" htmlFor={`${uid}-proy`}>
          <span>{t("ctxp.previa.proyecto")}</span>
          <select id={`${uid}-proy`} value={proyecto} onChange={(e) => setProyecto(e.target.value)}>
            <option value="">{t("ctxp.previa.home")}</option>
            {proyectos.map((p) => (
              <option key={p.ruta} value={p.ruta}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="cp-previa-campo" htmlFor={`${uid}-mod`}>
          <span>{t("ctxp.previa.modelo")}</span>
          <select id={`${uid}-mod`} value={modelo} onChange={(e) => setModelo(e.target.value)}>
            {sinModelo ? <option value={modelo}>{nombreModelo(modelo)}</option> : null}
            {modelos.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nombre}
              </option>
            ))}
          </select>
        </label>
      </div>
      {base ? (
        <div className="cp-previa-base" data-estado={base.estado} role="status">
          <p>
            {capturando
              ? t("ctxp.previa.capturando")
              : base.estado === "falta"
                ? t("ctxp.previa.base.falta")
                : base.estado === "lista"
                  ? t("ctxp.previa.base.lista", { version: base.version ?? "?", fecha: fechaCorta(base.capturadoEn) })
                  : t("ctxp.previa.base.vieja", { version: base.version ?? "?", fecha: fechaCorta(base.capturadoEn), instalada: base.instalada ?? "?" })}
          </p>
          {errCaptura ? <p className="cp-previa-err" role="alert">{t("ctxp.previa.capturaError", { motivo: errCaptura })}</p> : null}
          {base.estado !== "lista" && !capturando ? (
            puede ? (
              <button type="button" className="btn2" onClick={() => void capturar(base.estado === "vieja")}>
                {t(base.estado === "falta" ? "ctxp.previa.capturar" : "ctxp.previa.recapturar")}
              </button>
            ) : (
              <p>{t("ctxp.soloPc")}</p>
            )
          ) : null}
        </div>
      ) : null}
      {carga?.error ? (
        <div className="cp-error" role="alert">
          <p>{t("ctxp.error", { motivo: carga.error })}</p>
          <button type="button" className="btn2" onClick={() => setIntento((n) => n + 1)}>
            {t("ctxp.reintentar")}
          </button>
        </div>
      ) : null}
      {!carga ? <p className="cp-nada">{t("ctxp.leyendo")}</p> : null}
      {v?.desglose ? (
        <>
          <Detalle key={`${tipo}:${proyecto}:${modelo}`} d={v.desglose} uid={`previa-${uid}`} alRefrescar={() => setIntento((n) => n + 1)} />
          {tipo === "worker" ? <p className="cp-nota">{t("ctxp.previa.notaWorker")}</p> : v.desglose.mcp.length ? <p className="cp-nota">{t("ctxp.previa.mcp")}</p> : null}
        </>
      ) : null}
      {v ? (
        <section className="cp-previa-hooks" aria-label={t("ctxp.previa.hooks", { n: v.hooks.length })}>
          <h4 className="cp-h">
            <span>{t("ctxp.previa.hooks", { n: v.hooks.length })}</span>
          </h4>
          {v.hooks.length ? (
            <ul className="cp-hooks">
              {v.hooks.map((h, i) => (
                <li key={`${h.evento}:${h.nombre}:${i}`}>
                  <code>{h.evento}</code>
                  <span>{h.nombre}</span>
                  <small>{h.origen}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="cp-nada">{t("ctxp.previa.sinHooks")}</p>
          )}
          <p className="cp-nota">{t("ctxp.previa.hooksNota")}</p>
        </section>
      ) : null}
      {v ? <AuditoriaContexto proyecto={proyecto} puede={puede} /> : null}
    </div>
  );
}

export const PanelContexto = memo(function PanelContexto({ lider, workers, alCerrar, alAbrirHilo, acoplado = false, enMision = false, alMedir }: Props) {
  useIdioma();
  const angosto = useAngosto();
  const [pestana, setPestana] = useState<Pestana>(() => {
    if (MODO.captura === "contexto-panel-skills" || (MODO.captura === "mision" && MODO.variante === "contexto-skills")) return "skills";
    if (MODO.captura === "contexto-panel-previa" || MODO.captura === "contexto-auditoria" || (MODO.captura === "mision" && MODO.variante === "contexto-previa")) return "previa";
    if (MODO.captura === "mision" && MODO.variante === "contexto-sesiones") return "sesiones";
    return enMision ? "desglose" : "sesiones";
  });
  const idTabs = useId();
  const [apagados, setApagados] = useState<VistaApagados | null>(null);
  const [pendientes, setPendientes] = useState<ReadonlySet<string>>(new Set());
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [refresco, setRefresco] = useState(0);
  // En la captura "contexto-panel-cat" el primer worker viene abierto y el líder con una categoría a la vista.
  const [abiertos, setAbiertos] = useState<ReadonlySet<string>>(() => new Set(MODO.captura === "contexto-panel-cat" && workers[0] ? [workers[0].id] : []));
  const ajeno = !!lider?.maquina;
  const puede = (esVentana() || MODO.fixtures) && !ajeno;
  // Los subagentes del líder (herramienta Agent): su gasto y cuáles están desplegados. En la captura "contexto-panel-sub" el primero viene abierto.
  const [subAbiertos, setSubAbiertos] = useState<ReadonlySet<string>>(() => new Set(MODO.captura === "contexto-panel-sub" ? ["a1b2c3d4e5f60718"] : []));
  const [subFoco, setSubFoco] = useState<string | null>(MODO.captura === "contexto-panel-sub" ? "a1b2c3d4e5f60718" : null);

  useEffect(() => {
    let vivo = true;
    fuenteContexto.apagados().then(
      (a) => vivo && setApagados(a),
      () => {},
    );
    return () => {
      vivo = false;
    };
  }, []);

  const fijar = useCallback<Acciones["fijar"]>(async (x, apagar) => {
    const k = `${x.tipo}:${x.nombre}`;
    setPendientes((p) => new Set(p).add(k));
    try {
      setApagados(await fuenteContexto.fijar(x.tipo, x.nombre, apagar));
      setAviso({ ok: true, texto: t(apagar ? "ctxp.fijadoApagado" : "ctxp.fijadoPrendido", { nombre: x.nombre }) });
    } catch (e) {
      setAviso({ ok: false, texto: t("ctxp.fijarError", { nombre: x.nombre, motivo: mensaje(e) }) });
    } finally {
      setPendientes((p) => {
        const n = new Set(p);
        n.delete(k);
        return n;
      });
    }
  }, []);

  const refrescar = useCallback(() => setRefresco((n) => n + 1), []);
  // Captura "contexto-panel" con HILOS_VARIANTE=refrescado: toca Actualizar solo, para comparar las cifras antes y después.
  useEffect(() => {
    if (MODO.captura !== "contexto-panel" || MODO.variante !== "refrescado") return;
    const x = setTimeout(refrescar, 300);
    return () => clearTimeout(x);
  }, [refrescar]);

  // El catálogo se lee acá (no en la pestaña) porque lo que se usó en las sesiones recientes también lo necesitan los ítems de cada sesión.
  // El historial puede estar indexando: si `usos` vino vacío se reintenta cada 15 s, hasta 6 veces.
  const sid = lider?.id ?? null;
  const [cat, setCat] = useState<Catalogo | null>(null);
  const [catError, setCatError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const reintentosUsos = useRef(0);
  useEffect(() => {
    let vivo = true;
    fuenteContexto.catalogo(sid ?? undefined).then(
      (c) => {
        if (!vivo) return;
        setCat(c);
        setCatError(null);
      },
      (e) => vivo && setCatError(mensaje(e)),
    );
    return () => {
      vivo = false;
    };
  }, [sid, intento, refresco]);
  useEffect(() => {
    reintentosUsos.current = 0;
  }, [sid, refresco]);
  useEffect(() => {
    if (!cat || cat.usos || reintentosUsos.current >= 6) return;
    const x = setTimeout(() => {
      reintentosUsos.current += 1;
      setIntento((n) => n + 1);
    }, 15000);
    return () => clearTimeout(x);
  }, [cat]);

  const acciones = useMemo<Acciones>(
    () => ({ ajeno, apagados: ajeno ? null : (apagados?.apagados ?? null), protegidas: apagados?.protegidas ?? ["Bash", "Read", "Edit", "Write"], puede, pendientes, fijar, recientes: cat?.usos ?? null, enMision }),
    [ajeno, apagados, puede, pendientes, fijar, cat?.usos, enMision],
  );

  // El líder y sus workers, todos juntos: de nuevo al terminar el líder de responder, al cambiar quiénes son o con Actualizar.
  const topeWorkers = workers.slice(0, 12);
  const pedidos = useMemo(
    () => [...(lider ? [{ clave: lider.id, quien: { lider: lider.id } }] : []), ...topeWorkers.map((h) => ({ clave: h.id, quien: { worker: h.id } }))],
    [lider?.id, topeWorkers.map((h) => h.id).join(",")],
  );
  const ocupado = lider?.ocupado ?? false;
  const antes = useRef(ocupado);
  useEffect(() => {
    if (antes.current && !ocupado) setRefresco((n) => n + 1);
    antes.current = ocupado;
  }, [ocupado]);
  const pedidas = useDesgloses(pedidos, refresco);
  const enVivo = useResumenContextoLider(lider ?? null).usados;
  const cargas = useMemo(() => {
    const x = lider ? pedidas.get(lider.id) : undefined;
    return x?.d ? new Map(pedidas).set(lider!.id, { ...x, d: alDia(x.d, enVivo) }) : pedidas;
  }, [pedidas, lider?.id, enVivo]);
  const gasto = useGastoSubagentes(sid, refresco);
  // El enlace de la burbuja de una llamada Agent: despliega al subagente en esta lista (y la lista se desplaza hasta él).
  const pedido = usePedidoSub();
  useEffect(() => {
    if (!pedido) return;
    if (pedido.sid !== sid) return;
    consumirPedidoSub(pedido.n);
    setPestana("sesiones");
    setSubAbiertos((a) => new Set(a).add(pedido.id));
    setSubFoco(pedido.id);
  }, [pedido?.n]);
  const deLider = lider ? cargas.get(lider.id) : undefined;
  const medido = deLider?.d ?? null;
  const sinApagados = acciones.apagados;
  useEffect(() => alMedir?.(medido, sinApagados), [alMedir, medido, sinApagados]);
  const todos = useMemo(() => [...cargas.values()].map((c) => c.d).filter((d): d is Desglose => !!d), [cargas]);

  const pestanas: [Pestana, "mision.contexto.desglose" | "ctxp.sesiones" | "ctxp.catalogo" | "ctxp.previa"][] = [
    ["sesiones", "ctxp.sesiones"],
    ["skills", "ctxp.catalogo"],
    ["previa", "ctxp.previa"],
  ];
  if (enMision) pestanas.unshift(["desglose", "mision.contexto.desglose"]);
  const tecla = (e: KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = pestanas.findIndex(([k]) => k === pestana);
    const sig: Pestana = pestanas[(i + (e.key === "ArrowRight" ? 1 : pestanas.length - 1)) % pestanas.length][0];
    setPestana(sig);
    (e.currentTarget.parentElement?.querySelector(`[data-pestana="${sig}"]`) as HTMLElement | null)?.focus();
  };
  const alternarSub = (id: string) => {
    setSubFoco(null);
    setSubAbiertos((a) => {
      const n = new Set(a);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  };
  const alternar = (id: string) =>
    setAbiertos((a) => {
      const n = new Set(a);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  const botonRefrescar = (
    <button type="button" className="cp-ico" aria-label={t("ctxp.actualizar")} data-tip={t("ctxp.actualizar")} onClick={refrescar}>
      <RefreshCw size={14} strokeWidth={1.8} />
    </button>
  );
  // Captura "contexto-panel-ayuda": abre el primer ⓘ de la lista, cuando ya llegó el desglose.
  useEffect(() => {
    if (MODO.captura !== "contexto-panel-ayuda") return;
    const x = setTimeout(() => document.querySelector<HTMLElement>(".cp-cats .apoyo-info")?.click(), 400);
    return () => clearTimeout(x);
  }, []);
  const tablist = (
    <div className="cp-pestanas" role="tablist" aria-label={t("ctxp.pestanas")}>
      {pestanas.map(([k, etq]) => (
        <button key={k} type="button" role="tab" id={`${idTabs}-tab-${k}`} data-pestana={k} aria-selected={pestana === k} aria-controls={`${idTabs}-pan-${k}`} tabIndex={pestana === k ? 0 : -1} onClick={() => setPestana(k)} onKeyDown={tecla}>
          {t(etq)}
        </button>
      ))}
    </div>
  );

  const Marco = enMision ? "div" : "aside";
  return (
    <Acc.Provider value={acciones}>
      <Marco className={enMision ? "cp cp-en-mision" : "cs cp"} aria-label={enMision ? undefined : t("ctxp.titulo")} data-acoplado={acoplado ? "" : undefined}>
        {acoplado || enMision ? null : (
        <header className="cp-cab">
          <button type="button" className="lado" aria-label={angosto ? t("comun.aLista") : t("ctxp.ocultar")} data-tip={angosto ? t("comun.aLista") : t("ctxp.ocultar")} onClick={alCerrar}>
            {angosto ? <ArrowLeft size={18} strokeWidth={1.8} /> : <PanelRightClose size={16} strokeWidth={1.8} />}
          </button>
          <b>{t("ctxp.titulo")}</b>
          {botonRefrescar}
        </header>
        )}
        <div className="cp-arriba">
          {puede ? null : (
            <p className="cp-solo">
              <Pastilla icono={Eye}>{t("ctxp.soloMirar")}</Pastilla>
              <Info lado="abajo">{ajeno ? t("ctxp.otraMaquina") : t("ctxp.soloPc")}</Info>
            </p>
          )}
          <p className="cp-vivo" role={aviso && !aviso.ok ? "alert" : "status"} data-error={aviso && !aviso.ok ? "" : undefined}>
            {aviso?.texto}
          </p>
        </div>
        {acoplado && !enMision ? (
          <div className="cp-barra-tabs">
            {tablist}
            {botonRefrescar}
          </div>
        ) : (
          tablist
        )}
        <div className="cp-cuerpo-panel" role="tabpanel" id={`${idTabs}-pan-${pestana}`} aria-labelledby={`${idTabs}-tab-${pestana}`}>
          {pestana === "desglose" ? (
            lider ? (
              deLider?.d ? <Detalle key={lider.id} d={deLider.d} uid={`${idTabs}-desglose`} lider={lider} alRefrescar={refrescar} accion={botonRefrescar} tabla /> : <Cargando carga={deLider} alReintentar={refrescar} />
            ) : <p className="cp-nada">{t("ctxp.sinLider")}</p>
          ) : pestana === "sesiones" ? (
            !lider ? (
              <p className="cp-nada">{t("ctxp.sinLider")}</p>
            ) : (
              <>
                <section className="cp-sesion" aria-label={t("ctxp.lider")}>
                  <h3 className="cp-h">
                    <span>{t("ctxp.lider")}</span>
                    <b>{lider.nombre || t("lider.sesionJefe")}</b>
                    {lider.modelo ? <small>{nombreModelo(modeloDe(lider.modelo) ?? lider.modelo)}</small> : null}
                  </h3>
                  {deLider?.d ? <Detalle key={lider.id} d={deLider.d} uid={`${idTabs}-l-${lider.id}`} lider={lider} alRefrescar={refrescar} accion={enMision ? botonRefrescar : undefined} inicial={MODO.captura === "contexto-panel-cat" ? "skills" : MODO.captura === "contexto-prefacio-codex" ? "prefacio" : null} /> : <Cargando carga={deLider} alReintentar={refrescar} />}
                </section>
                <section className="cp-sesion" aria-label={t("ctxp.workers", { n: workers.length })}>
                  <h3 className="cp-h">
                    <span>{t("ctxp.workers", { n: workers.length })}</span>
                  </h3>
                  {workers.length === 0 ? (
                    <p className="cp-nada">{t("ctxp.sinWorkers")}</p>
                  ) : (
                    <ul className="cp-ws">
                      {topeWorkers.map((h) => (
                        <FilaWorker
                          key={h.id}
                          h={h}
                          carga={cargas.get(h.id)}
                          abierto={abiertos.has(h.id)}
                          alAlternar={() => alternar(h.id)}
                          alAbrir={() => alAbrirHilo(h.id)}
                          alReintentar={refrescar}
                          alRefrescar={refrescar}
                          inicial={MODO.captura === "contexto-panel-cat" ? "memoria" : null}
                        />
                      ))}
                    </ul>
                  )}
                </section>
                <SeccionSubagentes lista={gasto?.subagentes ?? null} abiertos={subAbiertos} foco={subFoco} refresco={refresco} alAlternar={alternarSub} />
              </>
            )
          ) : pestana === "previa" ? (
            <VistaPreviaTab refresco={refresco} accion={enMision ? botonRefrescar : undefined} />
          ) : (
            <CatalogoSkills cat={cat} error={catError} alReintentar={() => setIntento((n) => n + 1)} desgloses={todos} accion={enMision ? botonRefrescar : undefined} />
          )}
        </div>
      </Marco>
    </Acc.Provider>
  );
});
