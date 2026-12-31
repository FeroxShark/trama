// «Seguir con otro modelo» (#1791, parte 3): la ventana que abre la acción del menú de un hilo y la de los avisos de límite o de «sin
// cupo», y también la de «Revisar con otro modelo» y el debate. Un diálogo modal en un portal a <body> con un buscador, el filtro
// «Disponibles / Todos» y una grilla de cajas iguales: cada una dice el modelo y la empresa, y nada más. Al abrir no hay nada marcado.
// Tocar una disponible llama a `alElegir` (el host lanza `pa --seguir-con` o abre un líder nuevo con el resumen); tocar una que no se
// puede usar ya dice por qué, con «Conectar» o «Seguir igual». Mientras corre, la grilla queda quieta; si falla, el error se ve acá.
// Qué está disponible, el orden y las flechas: seguir-con.ts.
import { useSalida } from "../movimiento";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Ban, Check, ChevronRight, CircleHelp, Clock, CreditCard, MapPin, Search, Unplug, X, type LucideIcon } from "lucide-react";
import { fuente } from "../datos/fuente";
import type { Uso } from "../datos/contrato";
import { useFoco } from "../foco";
import { t, type ClaveSola } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { mensaje } from "../puente";
import { aLaHora, cuandoFuturo } from "../tiempo";
import { Boton, Interruptor } from "../ui/componentes";
import { conectarEmpresa } from "./conectar";
import { estadosCupoModelos, renuevaModelo, sinPlanModelo } from "./cupo-modelos.ts";
import { peorCasoLlamadas, sugeridosDebate } from "./debate-logica.ts";
import type { Empresa } from "./modelos";
import { claveResaltada, cuantosSeguir, listaSeguir, moverSeguir, noElegible, primeroQueVuelve, resaltadaInicial, rotulosSeguir, sinSesionDe, type DatosSeguir, type FilaSeguir, type FiltroSeguir, type Flecha, type Motivo, type OpcionSeguir } from "./seguir-con.ts";
import "./seguir-dialogo.css";
import "./debate.css";
import { MarcaModelo } from "../ui/MarcaModelo";

type Props = {
  /**
   * Qué se sigue: cambia lo que el diálogo dice que va a pasar. `revisar`: la segunda opinión sobre un plan (los mismos modelos, otro título y
   * otro verbo). `remota`: un chat que se maneja desde la app de Claude; se sigue acá en uno nuevo, también con el mismo modelo.
   */
  de: "worker" | "lider" | "revisar" | "remota";
  /** Los modelos entre los que se elige (los de un líder, o los de un worker). */
  opciones: readonly OpcionSeguir[];
  /** El modelo con el que venía (se ve en «Todos», pero no se elige). */
  actual: string | null;
  /** La cuenta de Claude del chat: el que sigue con otro Claude la conserva, así que el cupo que vale es el de ésa. */
  cuenta?: string;
  /** Elegir un modelo: devuelve cuando ya está hecho (el diálogo lo cierra el host) o rechaza con el motivo (se muestra acá). */
  alElegir: (modelo: string, effort?: string) => Promise<void>;
  /**
   * Sólo la revisión: los esfuerzos que se ofrecen para un modelo (`niveles`, ya sin los apagados en Ajustes) y el de entrada. Con esto, elegir
   * una caja sólo la marca (el selector de esfuerzo va abajo) y se confirma con «Revisar» o con Enter.
   */
  esfuerzos?: (modelo: string) => { niveles: readonly string[]; defecto: string };
  /**
   * Sólo la revisión: con esto aparece el interruptor «Debate». Prendido, se eligen 2 o 3 modelos (cada uno con su esfuerzo) y de 1 a 3
   * rondas, y «Empezar debate» llama a esto; el flujo de un solo revisor (`alElegir`) queda como estaba.
   */
  alDebatir?: (x: { participantes: { modelo: string; effort: string }[]; rondas: number; informe: boolean }) => Promise<void>;
  alCerrar: () => void;
  /** Captura: nace con esta búsqueda escrita. */
  busquedaInicial?: string;
};

/** La palabra y el ícono de una caja que no se puede usar ya. */
const ESTADOS: Record<Motivo, { Icono: LucideIcon; palabra: ClaveSola }> = {
  aca: { Icono: MapPin, palabra: "seguir.aca" },
  sinSesion: { Icono: Unplug, palabra: "seguir.sinSesion" },
  sinPlan: { Icono: CreditCard, palabra: "seguir.sinPlan" },
  sinCupo: { Icono: Ban, palabra: "seguir.sinCupo" },
  pocoCupo: { Icono: Clock, palabra: "seguir.pocoCupo" },
  sinDato: { Icono: CircleHelp, palabra: "seguir.sinDato" },
};
const FILTROS: readonly { id: FiltroSeguir; palabra: ClaveSola }[] = [
  { id: "disponibles", palabra: "seguir.disponibles" },
  { id: "todos", palabra: "seguir.todos" },
];
/** Cuándo vuelve un cupo, adentro de una frase: «hoy 17:40», «mañana 09:00» o «el mar 29 a las 15:15». */
const cuandoVuelve = (epoch: number) => (epoch - Date.now() / 1000 > 86_400 ? aLaHora(epoch) : cuandoFuturo(epoch));
/** Desde cuántas letras un nombre va más chico, para que entre en dos renglones también en el celular. */
const NOMBRE_LARGO = 24;

/** Cuántos modelos puede tener un debate y de cuántas rondas (los topes del moderador: electron/debate-texto.ts). */
const MODELOS_DEBATE = { min: 2, max: 3 } as const;
const RONDAS_DEBATE = [1, 2, 3] as const;
const RONDAS_DEFECTO = 2;

export function SeguirCon({ de, opciones, actual, cuenta, alElegir, alDebatir, alCerrar: alCerrarYa, busquedaInicial = "", esfuerzos }: Props) {
  // Se cierra con la salida corta (movimiento.ts): el fondo se funde y recién entonces se llama a alCerrar.
  const [alCerrar, saliendo] = useSalida(alCerrarYa);
  useIdioma();
  const id = useId();
  const raiz = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const grilla = useRef<HTMLDivElement>(null);
  const accion = useRef<HTMLButtonElement>(null);
  const [busqueda, setBusqueda] = useState(busquedaInicial);
  const [filtro, setFiltro] = useState<FiltroSeguir>(MODO.variante === "seguir-con-todos" ? "todos" : "disponibles");
  const [enviando, setEnviando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // El cupo de cada modelo: el mismo dato que la tarjeta de cupos de la barra (cupo-modelos.ts). `undefined`: todavía no llegó.
  const [uso, setUso] = useState<Uso | null | undefined>(undefined);
  useEffect(() => {
    let vivo = true;
    void fuente.uso().then((u) => vivo && setUso(u), () => vivo && setUso((u) => u ?? null));
    const soltar = fuente.alCambiarUso((u) => vivo && setUso(u));
    return () => {
      vivo = false;
      soltar();
    };
  }, []);
  // Sólo la revisión mira las sesiones: el mismo estado de cuentas que Ajustes > Cuentas (`fuente.cuentas()`).
  const [sinSesion, setSinSesion] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (de !== "revisar") return;
    let vivo = true;
    void fuente.cuentas().then((c) => vivo && setSinSesion(new Set(opciones.filter((o) => sinSesionDe(o.id, c)).map((o) => o.id))), () => {});
    return () => {
      vivo = false;
    };
  }, [de, opciones]);
  const buscando = busqueda.trim() !== "";
  // El debate: los modelos marcados (en el orden en que se marcaron), el esfuerzo de cada uno y las rondas.
  const [debate, setDebate] = useState(false);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [esfuerzosDeb, setEsfuerzosDeb] = useState<Record<string, string>>({});
  const [rondas, setRondas] = useState<number>(RONDAS_DEFECTO);
  const [informe, setInforme] = useState(true);
  const enDebate = debate && !!alDebatir;
  const rotulos = useMemo(() => rotulosSeguir(opciones), [opciones]);
  const nombreDe = (m: string) => rotulos.get(m)?.nombre ?? m;
  const datos = useMemo((): DatosSeguir => {
    const ids = opciones.map((o) => o.id);
    return { cupos: estadosCupoModelos(ids, uso, Date.now() / 1000, cuenta), actual, sinSesion, sinPlan: new Set(ids.filter((m) => sinPlanModelo(m, uso))) };
  }, [opciones, uso, cuenta, actual, sinSesion]);
  const enteras = useMemo(() => ({ disponibles: listaSeguir(opciones, datos, "disponibles"), todos: listaSeguir(opciones, datos, "todos") }), [opciones, datos]);
  const lista = useMemo(() => (buscando ? listaSeguir(opciones, datos, filtro, busqueda) : enteras[filtro]), [opciones, datos, filtro, busqueda, buscando, enteras]);
  // Las generaciones anteriores: abiertas a mano, por la búsqueda o porque una está marcada o es la de ahora.
  const [desplegadas, setDesplegadas] = useState<boolean | null>(null);
  const abiertas = lista.anteriores.length > 0 && (buscando || !lista.filas.length || (desplegadas ?? lista.anteriores.some((f) => f.motivo === "aca" || marcados.includes(f.opcion.id))));
  const filas = useMemo(() => (abiertas ? [...lista.filas, ...lista.anteriores] : lista.filas), [lista, abiertas]);
  const clave = claveResaltada(filas, busqueda);
  const [seleccion, setSeleccion] = useState<{ clave: string; indice: number } | null>(null);
  if (seleccion && seleccion.clave !== clave) setSeleccion(null);
  const resaltada = seleccion?.clave === clave ? seleccion.indice : resaltadaInicial();
  const setResaltada = (indice: number) => setSeleccion({ clave, indice });
  // La caja que se tocó sin que se pueda usar ya: abajo se dice por qué. `igual`: la que la persona eligió de todos modos (revisión).
  const [tocada, setTocada] = useState<string | null>(null);
  const [igual, setIgual] = useState<string | null>(null);
  const explicada = filas.find((f) => f.opcion.id === tocada && f.motivo);
  useEffect(() => {
    grilla.current?.querySelector("[data-foco]")?.scrollIntoView({ block: "nearest" });
  }, [resaltada, tocada]);

  // Con el dedo no se enfoca el buscador: el teclado taparía la grilla.
  useFoco(raiz, { alCerrar: enviando ? undefined : alCerrar, enfocar: matchMedia("(pointer: coarse)").matches ? "raiz" : "primero" });

  // Con selector de esfuerzo (la revisión): la caja marcada es la elegida y su esfuerzo es el que se ve; cambiar de modelo vuelve al de entrada.
  const conEsfuerzo = !!esfuerzos;
  const aMano = resaltada >= 0 ? filas[resaltada] : undefined;
  const marcada = aMano && (!aMano.motivo || (igual === aMano.opcion.id && !noElegible(aMano))) ? aMano.opcion.id : null;
  const ofrecidos = useMemo(() => (esfuerzos && marcada ? esfuerzos(marcada) : null), [esfuerzos, marcada]);
  const [esfuerzoElegido, setEsfuerzoElegido] = useState<{ modelo: string; nivel: string } | null>(null);
  const esfuerzo = ofrecidos && esfuerzoElegido?.modelo === marcada && ofrecidos.niveles.includes(esfuerzoElegido.nivel) ? esfuerzoElegido.nivel : (ofrecidos?.defecto ?? "");
  const esfuerzoDe = (m: string) => {
    const o = esfuerzos?.(m);
    const e = esfuerzosDeb[m];
    return o && e && o.niveles.includes(e) ? e : (o?.defecto ?? "");
  };
  const alternar = (modelo: string) => {
    if (enviando) return;
    setMarcados((m) => (m.includes(modelo) ? m.filter((x) => x !== modelo) : m.length < MODELOS_DEBATE.max ? [...m, modelo] : m));
  };
  const cambiarDebate = (activo: boolean) => {
    setDebate(activo);
    setTocada(null);
    if (!activo || marcados.length) return;
    setMarcados(sugeridosDebate([...enteras.disponibles.filas, ...enteras.disponibles.anteriores].map((f) => f.opcion.id)));
    setEsfuerzosDeb({});
  };
  const debatible = marcados.length >= MODELOS_DEBATE.min && marcados.length <= MODELOS_DEBATE.max;
  const empezarDebate = () => {
    if (enviando || !alDebatir || !debatible) return;
    setEnviando("debate");
    setError(null);
    alDebatir({ participantes: marcados.map((m) => ({ modelo: m, effort: esfuerzoDe(m) })), rondas, informe }).catch((e) => {
      setEnviando(null);
      setError(mensaje(e));
    });
  };
  const proveedores = [...new Set(marcados.map((m) => rotulos.get(m)?.empresa ?? "").filter(Boolean))];
  const elegir = (modelo: string, nivel?: string) => {
    if (enviando) return;
    setEnviando(modelo);
    setError(null);
    alElegir(modelo, conEsfuerzo ? (nivel ?? esfuerzos?.(modelo).defecto ?? "") : undefined).catch((e) => {
      setEnviando(null);
      setError(mensaje(e));
    });
  };
  const cambiarFiltro = (f: FiltroSeguir) => {
    setFiltro(f);
    setTocada(null);
  };

  /** Tocar una caja (o Enter sobre ella). */
  const tocar = (i: number, conTeclado = false) => {
    const f = filas[i];
    if (!f || enviando) return;
    const m = f.opcion.id;
    const yaMarcada = i === resaltada;
    setResaltada(i);
    if (enDebate && marcados.includes(m)) return alternar(m);
    if (f.motivo && !(conEsfuerzo && !enDebate && marcada === m)) {
      setTocada(m);
      // Con el teclado, el foco pasa al botón de la explicación: el lector la dice y Enter la confirma.
      if (conTeclado) requestAnimationFrame(() => accion.current?.focus());
      return;
    }
    setTocada(null);
    if (enDebate) alternar(m);
    else if (!conEsfuerzo) elegir(m);
    else if (conTeclado && yaMarcada) elegir(m, esfuerzo);
  };
  /** El botón de la explicación. */
  const seguirIgual = (f: FilaSeguir) => {
    setTocada(null);
    if (f.motivo === "sinSesion") {
      if (f.opcion.conectar) f.opcion.conectar();
      else conectarEmpresa(f.opcion.col as Empresa);
      return alCerrar();
    }
    if (!enDebate && !conEsfuerzo) return elegir(f.opcion.id);
    // El botón se va con la explicación: el foco se queda adentro.
    raiz.current?.focus({ preventScroll: true });
    if (enDebate) alternar(f.opcion.id);
    else setIgual(f.opcion.id);
  };
  const tecla = (e: KeyboardEvent) => {
    // Las flechas de los costados son del texto hasta que hay una caja marcada; en los demás controles, de cada uno.
    const enGrilla = e.target === campo.current || e.target === raiz.current || e.target === accion.current;
    const costado = e.key === "ArrowLeft" || e.key === "ArrowRight";
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || (costado && enGrilla && resaltada >= 0)) {
      e.preventDefault();
      const primera = grilla.current?.querySelector(".sgm-grilla");
      const columnas = primera ? getComputedStyle(primera).gridTemplateColumns.split(" ").length : 1;
      setResaltada(moverSeguir(abiertas ? [lista.filas.length, lista.anteriores.length] : [lista.filas.length], columnas, resaltada, e.key as Flecha));
      setTocada(null);
      if (e.target !== raiz.current) campo.current?.focus({ preventScroll: true });
    } else if (e.key === "Enter" && resaltada >= 0 && (e.target === campo.current || e.target === raiz.current)) {
      e.preventDefault();
      tocar(resaltada, true);
    }
  };

  const mirando = uso === undefined || (!!uso && "leyendo" in uso && uso.leyendo === true);
  /** Lo que va en lugar de la grilla si no hay ninguna caja. */
  const vacio = (): { texto: string; ver?: ClaveSola } | null => {
    if (cuantosSeguir(lista)) return null;
    const enTodos = buscando ? cuantosSeguir(listaSeguir(opciones, datos, "todos", busqueda)) : cuantosSeguir(enteras.todos);
    if (!enTodos) return { texto: t("seguir.sinResultados") };
    if (mirando) return { texto: t("seguir.mirando"), ver: "seguir.verTodos" };
    if (buscando) return { texto: t("seguir.soloEnTodos"), ver: "seguir.verEnTodos" };
    const ahora = Date.now() / 1000;
    const p = primeroQueVuelve(enteras.todos, new Map(opciones.flatMap((o) => { const h = renuevaModelo(o.id, uso, ahora, cuenta); return h === null ? [] : [[o.id, h] as const]; })));
    return { texto: p ? t("seguir.nadie", { modelo: nombreDe(p.opcion.id), cuando: cuandoVuelve(p.cuando) }) : t("seguir.nadieNoSe"), ver: "seguir.verTodos" };
  };
  /** Por qué no se puede usar ya, y cuándo vuelve. */
  const porQue = ({ opcion: o, motivo, cupo }: FilaSeguir): string => {
    const modelo = nombreDe(o.id);
    const empresa = rotulos.get(o.id)?.empresa ?? "";
    if (motivo === "aca") return t("seguir.pqAca", { modelo });
    if (motivo === "sinSesion") return t("seguir.pqSinSesion", { empresa, modelo });
    if (motivo === "sinPlan") return t("seguir.pqSinPlan");
    if (motivo === "sinCupo") return cupo?.vuelve != null ? t("seguir.pqSinCupo", { modelo, cuando: cuandoVuelve(cupo.vuelve) }) : t("seguir.pqSinCupoNoSe", { modelo });
    if (motivo === "pocoCupo") {
      const n = Math.round(cupo?.libre ?? 0);
      const cuando = renuevaModelo(o.id, uso, Date.now() / 1000, cuenta);
      return cuando !== null ? t("seguir.pqPocoCupo", { modelo, n, cuando: cuandoVuelve(cuando) }) : t("seguir.pqPocoCupoNoSe", { modelo, n });
    }
    const base = o.col === "local" ? t("seguir.pqLocal", { modelo }) : t("seguir.pqSinDato", { modelo });
    return o.datos ? `${base} ${t(o.datos === "entrena" ? "seguir.pqEntrena" : "seguir.pqEntrenaNoSe")}` : base;
  };

  const caja = (f: FilaSeguir, i: number) => {
    const m = f.opcion.id;
    const r = rotulos.get(m)!;
    const elegida = enDebate ? marcados.includes(m) : conEsfuerzo && marcada === m;
    const estado = enviando === m ? null : elegida ? { Icono: Check, palabra: "debate.elegido" as const } : f.motivo ? ESTADOS[f.motivo] : null;
    return (
      <div
        key={m}
        id={`${id}-o${i}`}
        className="sgm-caja"
        role="option"
        aria-selected={enDebate ? elegida : i === resaltada}
        data-motivo={f.motivo ?? undefined}
        data-elegida={elegida ? "" : undefined}
        data-foco={i === resaltada ? "" : undefined}
        onClick={() => tocar(i)}
      >
        <MarcaModelo modelo={m} parte="logo" className="sgm-logo" />
        <span className="sgm-nombre" data-largo={r.nombre.length > NOMBRE_LARGO ? "" : undefined}>
          {r.nombre}
        </span>
        <span className="sgm-empresa">{r.empresa}</span>
        {enviando === m ? (
          <span className="sgm-estado" role="status">
            {t(de === "revisar" ? "revision.revisando" : "seguir.continuando")}
          </span>
        ) : estado ? (
          <span className="sgm-estado">
            <estado.Icono size={13} strokeWidth={2.2} aria-hidden="true" />
            {t(estado.palabra)}
          </span>
        ) : null}
      </div>
    );
  };
  const nada = vacio();
  const conPie = !!explicada || !!error || !!alDebatir || conEsfuerzo;
  return createPortal(
    <div className="seg-fondo sgm-fondo" data-seguir data-saliendo={saliendo ? "" : undefined} onMouseDown={(e) => e.target === e.currentTarget && !enviando && alCerrar()}>
      <div ref={raiz} className="seg sgm" role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`} tabIndex={-1} onKeyDown={tecla}>
        <div className="sgm-cab">
          <h3 id={`${id}-t`} className="sgm-t">
            {t(enDebate ? "debate.titulo" : de === "revisar" ? "revision.titulo" : de === "remota" ? "lider.seguirAca" : "seguir.titulo")}
          </h3>
          <p id={`${id}-d`} className="sgm-d">
            {t(enDebate ? "debate.desc" : de === "revisar" ? "revision.desc" : de === "worker" ? "seguir.descWorker" : de === "remota" ? "seguir.descRemota" : "seguir.descLider")}
          </p>
        </div>
        <div className="sgm-mandos">
          <label className="seg-buscar sgm-buscar">
            <Search size={16} strokeWidth={2} aria-hidden="true" />
            <input
              ref={campo}
              value={busqueda}
              onChange={(e) => {
                setBusqueda(e.target.value);
                setTocada(null);
              }}
              placeholder={t("seguir.buscar")}
              aria-label={t("seguir.buscar")}
              role="combobox"
              aria-expanded="true"
              aria-controls={abiertas ? `${id}-l ${id}-la` : `${id}-l`}
              aria-activedescendant={resaltada >= 0 ? `${id}-o${resaltada}` : undefined}
              disabled={!!enviando}
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <div
            className="sgm-filtro"
            role="radiogroup"
            aria-label={t("seguir.filtro")}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              e.stopPropagation();
              cambiarFiltro(filtro === "todos" ? "disponibles" : "todos");
              (e.currentTarget.querySelector('[aria-checked="false"]') as HTMLElement | null)?.focus();
            }}
          >
            {FILTROS.map((f) => (
              <button key={f.id} type="button" role="radio" aria-checked={filtro === f.id} tabIndex={filtro === f.id ? 0 : -1} disabled={!!enviando} onClick={() => cambiarFiltro(f.id)}>
                {filtro === f.id ? <Check size={14} strokeWidth={2.4} aria-hidden="true" /> : null}
                {t(f.palabra)}
                <span className="sgm-n">{cuantosSeguir(enteras[f.id])}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="sgm-lista" ref={grilla}>
          {nada ? (
            <div className="sgm-vacio" role="status">
              <p>{nada.texto}</p>
              {nada.ver ? (
                <Boton onClick={() => cambiarFiltro("todos")}>{t(nada.ver)}</Boton>
              ) : null}
            </div>
          ) : null}
          <div id={`${id}-l`} className="sgm-grilla" role="listbox" aria-multiselectable={enDebate || undefined} aria-label={t("seguir.lista")} aria-busy={!!enviando}>
            {lista.filas.map(caja)}
          </div>
          {lista.anteriores.length && lista.filas.length && !buscando ? (
            <button type="button" className="sgm-plegar" aria-expanded={abiertas} disabled={!!enviando} onClick={() => setDesplegadas(!abiertas)}>
              <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
              {t("modelo.anteriores")}
              <span className="sgm-n">{lista.anteriores.length}</span>
            </button>
          ) : null}
          {abiertas ? (
            <div id={`${id}-la`} className="sgm-grilla" role="listbox" aria-multiselectable={enDebate || undefined} aria-label={t("modelo.anteriores")} aria-busy={!!enviando}>
              {lista.anteriores.map((f, k) => caja(f, lista.filas.length + k))}
            </div>
          ) : null}
        </div>
        {conPie ? (
          <div className="sgm-pie">
            {explicada ? (
              <div className="sgm-porque" data-motivo={explicada.motivo ?? undefined}>
                <p id={`${id}-pq`} role="status">
                  {porQue(explicada)}
                </p>
                {explicada.motivo !== "aca" ? (
                  <button ref={accion} type="button" className="ui-btn" aria-describedby={`${id}-pq`} disabled={!!enviando} onClick={() => seguirIgual(explicada)}>
                    {t(explicada.motivo === "sinSesion" ? "selector.conectar" : de === "revisar" ? "seguir.elegirIgual" : "seguir.igual")}
                  </button>
                ) : null}
              </div>
            ) : null}
            {error ? (
              <div className="caja-error" role="alert">
                {error}
              </div>
            ) : null}
            {enDebate ? (
              <>
                {marcados.length ? (
                  <ul className="dbt-elegidos" aria-label={t("debate.elegidos")}>
                    {marcados.map((m) => {
                      const o = esfuerzos?.(m);
                      const nivel = esfuerzoDe(m);
                      return (
                        <li key={m} className="dbt-el">
                          <span className="dbt-el-n">
                            <MarcaModelo modelo={m} effort={nivel} />
                          </span>
                          {o && o.niveles.length ? (
                            <div className="seg-esf" role="radiogroup" aria-label={t("revision.esfuerzoDe", { modelo: nombreDe(m) })}>
                              {o.niveles.map((n) => (
                                <button key={n} type="button" role="radio" aria-checked={n === nivel} className="seg-esf-b" disabled={!!enviando} onClick={() => setEsfuerzosDeb((x) => ({ ...x, [m]: n }))}>
                                  {n === nivel ? <Check size={11} strokeWidth={2.4} aria-hidden="true" /> : null}
                                  {n}
                                </button>
                              ))}
                            </div>
                          ) : null}
                          <button type="button" className="dbt-quitar" aria-label={t("debate.quitar", { modelo: nombreDe(m) })} disabled={!!enviando} onClick={() => alternar(m)}>
                            <X size={13} strokeWidth={2.4} aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                <div className="seg-esf" role="radiogroup" aria-label={t("debate.rondas")}>
                  <span className="seg-esf-t" aria-hidden="true">
                    {t("debate.rondas")}
                  </span>
                  {RONDAS_DEBATE.map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={n === rondas} className="seg-esf-b" disabled={!!enviando} onClick={() => setRondas(n)}>
                      {n === rondas ? <Check size={11} strokeWidth={2.4} aria-hidden="true" /> : null}
                      {n}
                    </button>
                  ))}
                </div>
                <p className="dbt-ayuda" role="status">
                  {debatible ? t("debate.ayudaCosto", { n: marcados.length, llamadas: peorCasoLlamadas(marcados.length, rondas, informe), proveedores: proveedores.join(", ") }) : t("debate.ayudaElegi", { n: marcados.length })}
                </p>
              </>
            ) : null}
            {!enDebate && conEsfuerzo && marcada && ofrecidos && ofrecidos.niveles.length ? (
              <div className="seg-esf" role="radiogroup" aria-label={t("revision.esfuerzoDe", { modelo: nombreDe(marcada) })}>
                <span className="seg-esf-t" aria-hidden="true">
                  {t("revision.esfuerzo")}
                </span>
                {ofrecidos.niveles.map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={n === esfuerzo} className="seg-esf-b" disabled={!!enviando} onClick={() => setEsfuerzoElegido({ modelo: marcada, nivel: n })}>
                    {n === esfuerzo ? <Check size={11} strokeWidth={2.4} aria-hidden="true" /> : null}
                    {n}
                  </button>
                ))}
              </div>
            ) : null}
            {alDebatir ? (
              <div className="dbt-modo">
                <label className="dbt-modo-t" htmlFor={`${id}-deb`}>
                  <span className="dbt-modo-n">{t("debate.modo")}</span>
                  <span className="dbt-modo-d">{t("debate.modoDesc")}</span>
                </label>
                <Interruptor id={`${id}-deb`} activo={debate} disabled={!!enviando} alCambiar={cambiarDebate} />
              </div>
            ) : null}
            {enDebate ? (
              <div className="dbt-modo">
                <label className="dbt-modo-t" htmlFor={`${id}-informe`}>
                  <span className="dbt-modo-n">{t("debate.informe")}</span>
                  <span className="dbt-modo-d">{t("debate.informeDesc")}</span>
                </label>
                <Interruptor id={`${id}-informe`} activo={informe} disabled={!!enviando} alCambiar={setInforme} />
              </div>
            ) : null}
            {enDebate ? (
              <div className="seg-pie">
                <Boton primario disabled={!!enviando || !debatible} onClick={empezarDebate}>
                  {enviando ? t("debate.iniciando") : t("debate.empezar")}
                </Boton>
              </div>
            ) : conEsfuerzo ? (
              <div className="seg-pie">
                <Boton primario disabled={!!enviando || !marcada} onClick={() => marcada && elegir(marcada, esfuerzo)}>
                  {t("revision.empezar")}
                </Boton>
              </div>
            ) : null}
          </div>
        ) : null}
        {/* Al final para el Tab (el foco abre en el buscador); se dibuja arriba a la derecha. */}
        <button type="button" className="sgm-cerrar" aria-label={t("seguir.cancelar")} data-tip={t("seguir.cancelar")} disabled={!!enviando} onClick={alCerrar}>
          <X size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
