// La hoja que se abre al tocar el chat o una tarea: «Que elija Trama» (diciendo con qué modelo), el gráfico de calidad contra gasto de
// la suscripción (GraficoElegir), el esfuerzo, hasta 3 modelos fijados para comparar, la frase que dice cuál conviene y «Usar». En una
// tarea además se suman varios modelos para que Trama elija entre ellos. Sin datos del plan se dice y no se dibuja el punto.
// Con `mirar` es sólo para comparar: no elige nada.
import { useMemo, useState, type ReactNode } from "react";
import { Ban, Check, Plus, Sparkle, Star, Table2, ChartSpline, X } from "lucide-react";
import { conectarEmpresa } from "../../hilo/conectar";
import { defDe } from "../../hilo/modelos";
import { effortsDeMenu } from "../../hilo/opciones";
import { t, type ClaveSola } from "../../i18n";
import { MODO } from "../../modo";
import { esClaude } from "../../../electron/modelos-tipos";
import { reglaDeExcluir } from "../../../electron/reparto-claude";
import { motivoVedadoCelular } from "../../../electron/modelos-celular";
import { contextoPlanes } from "../../../electron/costo-planes-texto";
import { puntosDe, type VistaCurva } from "../../../electron/curva-modelos";
import { dibujable, gastoDe, lineaDe, medidaDe, veredicto, type Comparable, type Linea, type Medida, type PuntoLinea } from "../../../electron/comparar-modelos";
import { AtribucionAA } from "../AjustesWorkersAA";
import { AtribucionPriors } from "../AjustesWorkers";
import { nombreDe, type Eleccion, type Local, type Modelo, type Proveedor } from "../modelos-borrador";
import { conectada, empresaDe, empresaTexto, Hoja, LogoDe } from "./ElegirModelo";
import { agrupar, partirEsfuerzo, soloNombre, type Familia } from "./equipo-logica";
import { calidad, cantidad, nivel, parteSemana, porSemanaCorto, veces } from "./formato";
import { FORMAS, GraficoElegir, MarcaSuelta, type LineaDibujo } from "./GraficoElegir";

export const OPCIONES_MAX = 6;
const FIJOS_MAX = 3;
const ORDEN = ["minimal", "low", "medium", "high", "xhigh", "max"];
const orden = (a: string, b: string) => ORDEN.indexOf(a) - ORDEN.indexOf(b);

/** Un modelo (con todos sus esfuerzos) como lo compara la cuenta. */
export function comparableDe(f: Familia): Comparable {
  const variantes = esClaude(f.base)
    ? effortsDeMenu(f.base).map((o) => ({ effort: o.id, eleccion: { modelo: f.base, effort: o.id } }))
    : Object.entries(f.ids).map(([effort, modelo]) => ({ effort, eleccion: { modelo } }));
  return {
    base: f.base,
    proveedor: f.modelo.proveedor,
    variantes: variantes.length ? variantes.sort((a, b) => orden(a.effort, b.effort)) : [{ effort: "", eleccion: { modelo: f.base } }],
  };
}

/** El esfuerzo que dice una elección: el escrito o el que va pegado al id. */
export const effortDe = (e: Eleccion): string => e.effort ?? partirEsfuerzo(e.modelo).effort ?? "";
export const baseDe = (e: Eleccion): string => partirEsfuerzo(e.modelo).base;

/** El punto de una elección en su línea: el de su esfuerzo, o el que más se le parece. */
export function puntoDe(l: Linea | undefined, effort: string): PuntoLinea | null {
  if (!l) return null;
  return l.puntos.find((p) => p.effort === effort) ?? l.puntos.find((p) => p.effort === (defDe(l.base)?.effortDefecto ?? "high")) ?? l.puntos.find((p) => p.effort === "medium") ?? l.puntos[0] ?? null;
}

/** Con qué esfuerzo se muestra un modelo que no es el elegido: el más liviano que llega a la calidad `q`; si ninguno llega, el mejor hasta «muy alto». */
function effortComparable(l: Linea, q: number | null): string {
  const hay = l.puntos.filter((p) => p.inteligencia !== null && p.effort !== "max");
  const llega = q === null ? undefined : hay.find((p) => p.inteligencia! >= q);
  return (llega ?? hay.reduce<PuntoLinea | undefined>((a, p) => (!a || p.inteligencia! > a.inteligencia! ? p : a), undefined) ?? puntoDe(l, ""))?.effort ?? "";
}

export type Planes = Record<string, string>;

/** Las líneas de todos los modelos con los datos que haya, y en qué se mide el gasto. */
export function useLineas(modelos: readonly Modelo[], curva: VistaCurva | null | "cargando", planesElegidos: Planes) {
  return useMemo(() => {
    const v = curva === "cargando" ? null : curva;
    const puntos = v?.aa ? puntosDe(v.aa.modelos, v.planes.datos, contextoPlanes(v.planes, planesElegidos).planes) : [];
    const familias = agrupar(modelos);
    const lineas = new Map(familias.map((f) => [f.base, lineaDe(comparableDe(f), puntos, v?.planes.datos ?? null)]));
    return { familias, lineas, medida: medidaDe([...lineas.values()]) };
  }, [modelos, curva, planesElegidos]);
}

const nombreBase = (f: Familia, locales: Local[]) => soloNombre(f.modelo.proveedor === "ollama" ? nombreDe(f.base, locales) : f.modelo.nombre);
/** «Claude» / «Google»: de qué suscripción es la semana que se gasta. */
const suscripcion = (p: Proveedor) => (p === "anthropic" ? "Claude" : p === "google" ? "Google" : p === "grok" ? "Grok" : "");

/** Por qué no hay dato de gasto, o `null` si lo hay. */
function sinDato(p: PuntoLinea | null, f: Familia): string | null {
  if (f.modelo.proveedor === "ollama") return t("elegir.local");
  if (p?.costo != null) return null;
  return t("elegir.sinDato");
}

export function HojaModelo({
  titulo,
  origen,
  modelos,
  locales,
  curva,
  planes,
  elegido,
  opciones,
  varios,
  hoy,
  forma,
  agy,
  grok,
  excluidos = [],
  alTrama,
  alUsar,
  alAlternar,
  cerrar,
  mirar = false,
  soloPc = false,
}: {
  titulo: string;
  origen?: ReactNode;
  modelos: Modelo[];
  locales: Local[];
  curva: VistaCurva | null | "cargando";
  /** Los planes elegidos en Ajustes (proveedor → plan); los demás salen de lo detectado. */
  planes: Planes;
  /** Lo que eligió la persona (el primero, si hay varios); `undefined`: lo elige Trama. */
  elegido: Eleccion | undefined;
  /** Los modelos entre los que dejó elegir a Trama. */
  opciones: Eleccion[];
  /** Se pueden sumar varios (las tareas sí; el chat es uno solo). */
  varios: boolean;
  /** El modelo que Trama usaría hoy. */
  hoy: Eleccion;
  /** El nombre de la forma de trabajo puesta. */
  forma: string;
  agy: boolean;
  grok: boolean;
  /** `excluir` de modelos.json: lo que la persona apagó para los ayudantes. El chat no lo usa. */
  excluidos?: string[];
  alTrama: () => void;
  alUsar: (e: Eleccion) => void;
  alAlternar: (e: Eleccion) => void;
  cerrar: () => void;
  mirar?: boolean;
  /** Se entró desde el celular: lo que se paga aparte no se elige por tarea (lo usarían los ayudantes solos). */
  soloPc?: boolean;
}) {
  const { familias, lineas, medida } = useLineas(modelos, curva, planes);
  const porBase = new Map(familias.map((f) => [f.base, f]));
  const inicial = elegido ?? hoy;
  const baseInicial = porBase.has(baseDe(inicial)) ? baseDe(inicial) : (familias[0]?.base ?? "");
  // Lo que la persona tocó acá; sin tocar sigue al puesto (`pa` puede contestar con la hoja ya abierta).
  const [tocado, setActivoBase] = useState<string | null>(null);
  const activoBase = tocado ?? baseInicial;
  // El esfuerzo puesto en cada modelo; sin entrada vale el del puesto o el calculado.
  const [elegidos, setPuestos] = useState<Record<string, string>>({});
  const puestos: Record<string, string> = { ...Object.fromEntries([inicial, ...opciones].filter((e) => effortDe(e)).map((e) => [baseDe(e), effortDe(e)])), ...elegidos };
  const [fijosMano, setFijos] = useState<string[] | null>(null);
  const [todos, setTodos] = useState(false);
  const [anteriores, setAnteriores] = useState(false);
  const [tabla, setTabla] = useState(MODO.variante === "mdl-comparar-tabla");

  const hay = (f: Familia) => conectada(f.modelo.proveedor, agy, grok);
  const apagado = (base: string) => reglaDeExcluir(excluidos, base, /^claude-([a-z]+)/.exec(base)?.[1] ?? base) !== null;
  const enOpciones = (base: string) => opciones.find((o) => baseDe(o) === base);
  const enUso = (base: string) => base === (elegido ? baseDe(elegido) : null) || !!enOpciones(base);
  const pagaAparte = (base: string) => !mirar && soloPc && motivoVedadoCelular(base) === "api";
  const vieja = (f: Familia) => defDe(f.base)?.anterior === true && !enUso(f.base) && f.base !== baseInicial;
  const visibles = familias.filter((f) => (todos || enUso(f.base) || (hay(f) && !apagado(f.base))) && (anteriores || !vieja(f)));
  const hayViejas = familias.some((f) => (todos || (hay(f) && !apagado(f.base))) && vieja(f));

  const q0 = puntoDe(lineas.get(baseInicial), effortDe(inicial))?.inteligencia ?? null;
  const effortPuesto = (base: string): string => puestos[base] ?? (lineas.get(base) ? effortComparable(lineas.get(base)!, q0) : "");
  const punto = (base: string): PuntoLinea | null => puntoDe(lineas.get(base), effortPuesto(base));

  // Lo que se compara de entrada: el puesto y el mejor de los otros con dato (primero, de su misma suscripción).
  const sugeridos = (): string[] => {
    const dato = (f: Familia) => lineas.get(f.base)!.puntos.some(dibujable);
    const mejor = (f: Familia) => Math.max(...lineas.get(f.base)!.puntos.map((p) => p.inteligencia ?? 0));
    const otros = visibles
      .filter((f) => f.base !== baseInicial && hay(f) && !apagado(f.base) && dato(f))
      .sort((a, b) => Number(b.modelo.proveedor === porBase.get(baseInicial)?.modelo.proveedor) - Number(a.modelo.proveedor === porBase.get(baseInicial)?.modelo.proveedor) || mejor(b) - mejor(a));
    const ya = opciones.map(baseDe).filter((b) => b !== baseInicial);
    return [...new Set([...ya.slice(0, FIJOS_MAX - 1), ...otros.slice(0, ya.length ? 0 : 1).map((f) => f.base), baseInicial])].filter((b) => porBase.has(b)).slice(-FIJOS_MAX);
  };
  const fijos = fijosMano ?? sugeridos();

  // Forma y color de cada modelo: estables, por su lugar en la lista.
  const tonos = new Map<string, number>();
  const dibujo: LineaDibujo[] = familias.map((f, i) => {
    const empresa = empresaDe(f.modelo.proveedor);
    const tono = tonos.get(empresa) ?? 0;
    tonos.set(empresa, tono + 1);
    return { linea: lineas.get(f.base)!, nombre: nombreBase(f, locales), empresa, tono: tono % 3, forma: FORMAS[i % FORMAS.length]!, fija: fijos.includes(f.base), effort: effortPuesto(f.base) };
  });
  const dibujoDe = new Map(dibujo.map((d) => [d.linea.base, d]));
  const enGrafico = dibujo.filter((d) => d.linea.puntos.some(dibujable) && (visibles.some((f) => f.base === d.linea.base) || d.fija));

  const activar = (base: string, effort: string) => {
    setActivoBase(base);
    setPuestos((x) => ({ ...x, [base]: effort }));
    if (!fijos.includes(base)) setFijos([...fijos, base].slice(-FIJOS_MAX));
    else if (!fijosMano) setFijos(fijos);
  };
  const tocarChip = (f: Familia) => {
    if (!hay(f)) {
      cerrar();
      return conectarEmpresa(empresaDe(f.modelo.proveedor));
    }
    const fijo = fijos.includes(f.base);
    if (fijo && activoBase !== f.base) return setActivoBase(f.base);
    const nuevos = fijo ? fijos.filter((b) => b !== f.base) : [...fijos, f.base].slice(-FIJOS_MAX);
    setFijos(nuevos);
    setActivoBase(fijo ? (nuevos.at(-1) ?? baseInicial) : f.base);
  };

  const rotulo = (base: string, effort: string) => [dibujoDe.get(base)?.nombre ?? base, effort ? nivel(effort) : ""].filter(Boolean).join(" · ");
  const resumen = (p: PuntoLinea | null, f: Familia): string => {
    const q = calidad(p);
    const falta = sinDato(p, f);
    return [q === null ? t("elegir.sinCalidad") : t("elegir.calidadN", { n: q }), falta ?? porSemanaCorto(p) ?? t("elegir.sinPrecio")].join(", ");
  };

  const activo = porBase.get(activoBase) ?? porBase.get(baseInicial);
  const pa = activo ? punto(activo.base) : null;

  // La frase: el de más calidad entre el activo y el mejor de los otros fijados.
  const rival = fijos
    .filter((b) => b !== activo?.base && punto(b)?.inteligencia != null)
    .sort((a, b) => punto(b)!.inteligencia! - punto(a)!.inteligencia!)[0];
  const frase = activo && pa && rival ? fraseDe(activo.base, rival) : null;
  function fraseDe(a: string, b: string): string | null {
    const lado = (base: string) => ({ p: punto(base)!, plan: lineas.get(base)?.plan ?? null });
    const v = veredicto(lado(a), lado(b), medida);
    if (!v) return null;
    const [xb, yb] = v.x === 0 ? [a, b] : [b, a];
    const x = rotulo(xb, effortPuesto(xb));
    const y = rotulo(yb, effortPuesto(yb));
    const semana = suscripcion(porBase.get(xb)!.modelo.proveedor);
    if (v.veces === null) return t(v.mas ? "elegir.v.masSin" : "elegir.v.igualSin", { x, y, n: v.mas });
    const parejo = v.veces > 0.95 && v.veces < 1.05;
    const cuanto = veces(v.veces >= 1 ? v.veces : 1 / v.veces);
    if (!v.mismoPlan) {
      const otra = suscripcion(porBase.get(yb)!.modelo.proveedor);
      const clave = parejo ? "elegir.v.planesParejo" : v.veces > 1 ? "elegir.v.planesMas" : "elegir.v.planesMenos";
      return t(clave, { x, y, n: v.mas, v: cuanto, a: semana, b: otra });
    }
    if (!v.mas) return t(parejo ? "elegir.v.igualParejo" : v.veces > 1 ? "elegir.v.igualMas" : "elegir.v.igualMenos", { x, y, v: cuanto, s: semana });
    return t(parejo ? "elegir.v.parejo" : v.veces > 1 ? "elegir.v.mas" : "elegir.v.menos", { x, n: v.mas, v: cuanto, s: semana });
  }

  const usariaTexto = [soloNombre(nombreDe(hoy.modelo, locales)), effortDe(hoy) ? nivel(effortDe(hoy)) : ""].filter(Boolean).join(" · ");
  const sinGrafico = !enGrafico.length;
  const cargando = curva === "cargando";
  const efforts = (base: string) => lineas.get(base)?.puntos.filter((p) => p.effort) ?? [];

  const fila = (base: string) => {
    const f = porBase.get(base);
    if (!f) return null;
    const d = dibujoDe.get(base)!;
    const p = punto(base);
    const opcion = enOpciones(base);
    const puesto = effortPuesto(base);
    // Elegido como único: el mismo modelo y el mismo esfuerzo.
    const usado = opciones.length < 2 && !!elegido && baseDe(elegido) === base && (effortDe(elegido) || puesto) === puesto;
    const variante = p?.eleccion ?? { modelo: f.base };
    const libre = !!opcion && esClaude(f.base) && !opcion.effort;
    const lleno = !opcion && opciones.length >= OPCIONES_MAX;
    const poner = (effort: string, eleccion: Eleccion) => {
      activar(base, effort);
      // Una opción ya sumada cambia de esfuerzo sin salir de la lista.
      if (opcion && opciones.length > 1 && (opcion.modelo !== eleccion.modelo || opcion.effort !== eleccion.effort)) {
        alAlternar(opcion);
        alAlternar(eleccion);
      }
    };
    return (
      <li key={base} ref={MODO.variante === "mdl-pago-cel" && pagaAparte(base) ? (n) => n?.scrollIntoView({ block: "center" }) : undefined} className="el-fila" data-base={base} data-activo={base === activo?.base ? "" : undefined}>
        <div className="el-fila-cab">
          <span className="orq-logo" aria-hidden>
            <LogoDe id={f.base} proveedor={f.modelo.proveedor} />
          </span>
          <button type="button" className="el-fila-txt" aria-pressed={base === activo?.base} onClick={() => activar(base, puesto)}>
            <span className="el-fila-nom">
              <MarcaSuelta d={d} />
              {d.nombre}
            </span>
            <span className="el-fila-que">
              {/* Acá sólo va lo que hay: lo que falta se dice una sola vez, arriba, en el modelo elegido. */}
              {calidad(p) === null ? null : <span>{t("elegir.calidadN", { n: calidad(p)! })}</span>}
              {f.modelo.proveedor === "ollama" || porSemanaCorto(p) ? <span>{porSemanaCorto(p) ?? t("elegir.local")}</span> : null}
              <span>{f.modelo.proveedor === "ollama" ? "" : suscripcion(f.modelo.proveedor)}</span>
            </span>
          </button>
          {mirar ? null : pagaAparte(base) && !enUso(base) ? (
            <button type="button" className="el-usar" disabled aria-describedby={`el-pago-${base}`}>
              <Ban size={15} aria-hidden />
              {t("elegir.usar")}
            </button>
          ) : apagado(base) && !usado ? (
            <button type="button" className="el-usar" disabled>
              {t("elegir.apagado")}
            </button>
          ) : (
            <button type="button" className="el-usar" aria-pressed={usado} aria-label={t(usado ? "elegir.enUsoDe" : "elegir.usarDe", { modelo: rotulo(base, puesto) })} onClick={() => alUsar(variante)}>
              {usado ? <Check size={15} aria-hidden /> : null}
              {t(usado ? "elegir.enUso" : "elegir.usar")}
            </button>
          )}
        </div>
        {efforts(base).length > 1 ? (
          <div className="el-niveles" role="group" aria-label={t("elegir.esfuerzoDe", { modelo: d.nombre })}>
            {opcion && esClaude(f.base) && opciones.length > 1 ? (
              <button type="button" className="el-nivel" data-effort="" aria-pressed={libre} onClick={() => !libre && (alAlternar(opcion), alAlternar({ modelo: f.base }))}>
                {t("elegir.segunTarea")}
              </button>
            ) : null}
            {efforts(base).map((x) => (
              <button key={x.effort} type="button" className="el-nivel" data-effort={x.effort} aria-pressed={!libre && x.effort === puesto} onClick={() => poner(x.effort, x.eleccion)}>
                {nivel(x.effort)}
              </button>
            ))}
          </div>
        ) : null}
        {pagaAparte(base) && !enUso(base) ? (
          <p className="el-pago" id={`el-pago-${base}`}>
            {t("elegir.pagaAparte")}
          </p>
        ) : null}
        {!mirar && varios && (opcion || (!apagado(base) && !pagaAparte(base))) ? (
          <button
            type="button"
            className="el-sumar"
            aria-pressed={!!opcion}
            disabled={lleno}
            // Sumado sin esfuerzo: en Claude lo decide Trama según la tarea (se fija abajo si se quiere).
            onClick={() => alAlternar(opcion ?? (esClaude(f.base) ? { modelo: f.base } : variante))}
          >
            {opcion ? <Check size={14} aria-hidden /> : <Plus size={14} aria-hidden />}
            {lleno ? t("elegir.topeOpciones", { n: OPCIONES_MAX }) : t(opcion ? "elegir.sumado" : "elegir.sumar")}
          </button>
        ) : null}
      </li>
    );
  };

  return (
    <Hoja
      titulo={titulo}
      lado
      debajo={
        <>
          <p className="el-sub">{t(mirar ? "elegir.subMirar" : "elegir.sub")}</p>
          {origen}
        </>
      }
      cerrar={cerrar}
    >
      <div className="el-raiz">
        {mirar ? null : (
          <button type="button" className="orq-fila el-trama" aria-pressed={!elegido} onClick={alTrama} autoFocus={!elegido}>
            <span className="orq-logo orq-logo-trama" aria-hidden>
              <Sparkle size={18} />
            </span>
            <span className="orq-fila-txt">
              <span className="orq-fila-nom">{t("orq.queElija")}</span>
              <span className="orq-fila-que">{t("elegir.usaria", { modelo: usariaTexto, forma })}</span>
            </span>
            {!elegido ? <Check className="orq-tilde" size={18} aria-hidden /> : null}
          </button>
        )}

        {opciones.length > 1 ? (
          <div className="el-varios">
            <p role="status">{t("elegir.varios")}</p>
            <ul>
              {opciones.map((o) => {
                const nombre = soloNombre(nombreDe(o.modelo, locales));
                const como = effortDe(o) ? nivel(effortDe(o)) : "";
                return (
                  <li key={o.modelo}>
                    <span aria-hidden="true" className="el-varios-logo">
                      <LogoDe id={o.modelo} />
                    </span>
                    <span>{[nombre, como].filter(Boolean).join(" · ")}</span>
                    <button type="button" className="el-quitar" aria-label={t("elegir.quitarOpcion", { modelo: nombre })} onClick={() => alAlternar(o)}>
                      <X size={14} aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {activo ? (
          <div className="el-activo" aria-live="polite">
            <span className="orq-logo" aria-hidden>
              <LogoDe id={activo.base} proveedor={activo.modelo.proveedor} />
            </span>
            <span className="el-activo-txt">
              <span className="el-activo-nom">{rotulo(activo.base, effortPuesto(activo.base))}</span>
              <span className="el-activo-que">
                {[empresaTexto(activo.modelo.proveedor), pa?.porSemana ? t("elegir.deTuSemana", { pct: parteSemana(pa.porSemana), s: suscripcion(activo.modelo.proveedor) }) : ""].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="el-activo-num">
              {calidad(pa) === null ? null : <strong>{t("elegir.calidadN", { n: calidad(pa)! })}</strong>}
              <span className="el-activo-gasto">{calidad(pa) === null && pa?.costo == null && activo.modelo.proveedor !== "ollama" ? t("elegir.sinDatos") : (sinDato(pa, activo) ?? (pa?.porSemana ? t("elegir.tareas", { n: cantidad(pa.porSemana) }) : t("elegir.sinPrecio")))}</span>
              {pa?.preliminar ? <span>{t("elegir.estimado")}</span> : null}
            </span>
          </div>
        ) : null}

        {cargando ? <span className="pn-cargando-barra" aria-hidden /> : null}
        {!cargando && sinGrafico ? (
          <p className="el-vacio" role="status">
            {t("elegir.sinGrafico")}
          </p>
        ) : null}
        {!cargando && !sinGrafico ? (
          <figure className="el-figura">
            {tabla ? (
              <Tabla lineas={enGrafico} medida={medida} />
            ) : (
              <GraficoElegir
                lineas={enGrafico}
                medida={medida}
                activo={{ base: activo?.base ?? "", effort: activo ? effortPuesto(activo.base) : "" }}
                alElegir={activar}
                rotulo={rotulo}
                dicho={activo ? `${rotulo(activo.base, effortPuesto(activo.base))}: ${resumen(pa, activo)}` : ""}
              />
            )}
            <figcaption>
              {tabla ? null : <span>{t("elegir.arrastra")}</span>}
              {tabla ? null : <span>{t("elegir.punteada")}</span>}
              <button type="button" className="el-ver" onClick={() => setTabla(!tabla)}>
                {tabla ? <ChartSpline size={15} aria-hidden /> : <Table2 size={15} aria-hidden />}
                {t(tabla ? "elegir.verGrafico" : "elegir.verTabla")}
              </button>
            </figcaption>
          </figure>
        ) : null}

        {activo && !sinGrafico && efforts(activo.base).length > 1 ? (
          <div className="el-segmentos" role="group" aria-label={t("elegir.esfuerzoDe", { modelo: dibujoDe.get(activo.base)!.nombre })}>
            {efforts(activo.base).map((x) => (
              <button key={x.effort} type="button" aria-pressed={x.effort === effortPuesto(activo.base)} data-effort={x.effort} onClick={() => activar(activo.base, x.effort)}>
                {nivel(x.effort)}
              </button>
            ))}
          </div>
        ) : null}

        <div className="el-cuales">
          <div className="orq-filtro" role="group" aria-label={t("orq.filtro")}>
            {([false, true] as const).map((v) => (
              <button key={String(v)} type="button" className="orq-chip" aria-pressed={todos === v} onClick={() => setTodos(v)}>
                {todos === v ? <Check size={13} aria-hidden /> : null}
                {t((v ? "orq.todos" : "orq.disponibles") as ClaveSola)}
              </button>
            ))}
          </div>
          <p id="el-fija">{t("elegir.fija", { n: FIJOS_MAX })}</p>
          <ul className="el-chips" aria-labelledby="el-fija">
            {visibles.map((f) => {
              const d = dibujoDe.get(f.base)!;
              return (
                <li key={f.base}>
                  <button type="button" className="el-chip" data-base={f.base} aria-pressed={fijos.includes(f.base)} data-sin-conectar={hay(f) ? undefined : ""} onClick={() => tocarChip(f)}>
                    <MarcaSuelta d={d} />
                    <span>{d.nombre}</span>
                    {!hay(f) ? <span className="el-chip-nota">{t("elegir.sinConectar")}</span> : apagado(f.base) ? <span className="el-chip-nota">{t("elegir.apagado")}</span> : pagaAparte(f.base) ? <span className="el-chip-nota">{t("elegir.pagaAparteCorto")}</span> : null}
                  </button>
                </li>
              );
            })}
            {hayViejas ? (
              <li>
                <button type="button" className="orq-texto-b" aria-expanded={anteriores} onClick={() => setAnteriores(!anteriores)}>
                  {t(anteriores ? "orq.ocultarAnteriores" : "orq.verAnteriores")}
                </button>
              </li>
            ) : null}
          </ul>
        </div>

        {frase ? (
          <p className="el-frase" role="status">
            <Star size={14} aria-hidden />
            <span>{frase}</span>
          </p>
        ) : null}

        {/* Lo que desde acá no se puede elegir por tarea se ve siempre, apagado y con el motivo. */}
        <ul className="el-filas">{[...new Set([...[...fijos].sort((a, b) => Number(b === activo?.base) - Number(a === activo?.base)), ...visibles.filter((f) => pagaAparte(f.base)).map((f) => f.base)])].map(fila)}</ul>

        <p className="el-pie">
          <span>{t("elegir.nota")}</span>
          {curva !== "cargando" && curva?.aa ? <AtribucionAA /> : null}
          {curva !== "cargando" && curva?.planes.datos ? <AtribucionPriors /> : null}
        </p>
      </div>
    </Hoja>
  );
}

/** Los mismos datos del gráfico, para leerlos sin verlo. */
function Tabla({ lineas, medida }: { lineas: LineaDibujo[]; medida: Medida }) {
  const puntos = lineas.flatMap((d) => d.linea.puntos.filter(dibujable).map((p) => ({ d, p })));
  const minimo = Math.min(...puntos.map(({ p }) => gastoDe(p, medida) ?? Infinity));
  return (
    <div className="el-tabla" tabIndex={0} role="region" aria-label={t("elegir.tablaAria")}>
      <table>
        <thead>
          <tr>
            <th scope="col">{t("elegir.colModelo")}</th>
            <th scope="col">{t("elegir.colEsfuerzo")}</th>
            <th scope="col" data-num="">{t("elegir.colCalidad")}</th>
            <th scope="col" data-num="">{t(medida === "semana" ? "elegir.colTareas" : "elegir.colGasto")}</th>
          </tr>
        </thead>
        <tbody>
          {puntos.map(({ d, p }) => (
            <tr key={`${d.linea.base}-${p.effort}`}>
              <th scope="row">{d.nombre}</th>
              <td>{p.effort ? nivel(p.effort) : ""}</td>
              <td data-num="">{Math.round(p.inteligencia)}</td>
              <td data-num="">{medida === "semana" ? (p.porSemana ? cantidad(p.porSemana) : t("elegir.sinDato")) : `${veces(gastoDe(p, medida)! / minimo)}×`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
