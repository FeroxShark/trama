// Ramas: lo que hicieron los workers y todavía no está en main. Integrar corre
// los tests antes de tocar main; Descartar pide un segundo clic; lo integrado
// hace poco se puede deshacer. B22: lo seguro se integra solo (electron/
// autointegrar.ts, con la llave de arriba); el analista (un líder de la app
// aparte, `rol: "analista"`) recibe el brief de todas y contesta un veredicto
// por rama, que se ve en la fila con su botón; lo que murió con commits se
// retoma con un líder nuevo (src/datos/retomar.ts). B25: lo integrado hace poco
// se ve sano (✓) o en rojo si causó problemas (src/datos/salud.ts: revertida,
// `bien=no` o tests rojos en main después), y lo rojo se manda a verificar y
// arreglar con un líder nuevo en ese proyecto (src/datos/arreglar.ts).
import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Brush, Check, ChevronDown, CircleCheck, CircleHelp, CircleX, CircleOff, Clock, Eye, GitBranch, GitCommitHorizontal, GitMerge, ListChecks, Loader, Minus, ShieldAlert, Skull, Sparkles, Trash2, RotateCcw, MoreHorizontal, Archive, Hourglass, X, type LucideIcon } from "lucide-react";
import { RESORTE } from "../barra/Fila";
import { copiarConAviso } from "../copiar";
import { soloCierra } from "../toque-afuera";
import { Reloj, tareaDe, tipoDe } from "../barra/piezas";
import { errorCorto } from "../barra/arbol";
import { tituloTarea } from "../../electron/titulo-tarea";
import type { Estado, Hilo, Lider } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { fuentePaneles, type AccionRama, type EstadoAuto, type EstadoSalud } from "../datos/paneles";
import { fueSola, salud as saludDe, type Salud } from "../datos/salud";
import { paraVer, veredictos, type Juicio } from "../datos/analista";
import { ChatLider } from "../hilo/Lider";
import { effortDe, fantasma, MODELO_DEFAULT, MODELOS_WORKER, modeloDe } from "../hilo/opciones";
import { auditorCruzado, habilitadoParaAuditar } from "../../electron/auditor-cruzado";
import { MODO } from "../modo";
import { pintorHace } from "../tiempo";
import type { Pintor } from "../reloj";
import { Info, Pastilla, Tooltip } from "../ui/apoyo";
import type { Tono } from "../ui/apoyo";
import { t as tr } from "../i18n";
import { mensaje } from "../puente";
import { pasoAuditar, pasoLider, pasoWorker } from "./PasoLanzar";
import { effortPara } from "../hilo/elegir";
import { effortsLeidos } from "../hilo/efforts";
import { conTexto, type Eleccion } from "./lanzar";
import { analisisVigente, avisoMaquina, ramas, conCuenta, correrLote, cuentas, filtroVigente, leerAnalisis, pasa, pasosDe, planAplicar, resumenLote, SITUACIONES, situacionDe, type Situacion, type Analisis, type FiltroRama, type PasoLote, type PlanLote } from "./ramas-vista";
import { alCambiarAplicarAuto, aplicarAuto, cambiarAplicarAuto } from "./aplicar-auto";
import { useNombreProyecto } from "../datos/proyectos";
import { useMaquinas } from "../maquinas";
import { LimpiezaPa } from "./AjustesLimpieza";
import "./ramas-tarjetas.css";

/** El título de una rama, como en la barra: el de `pa --titulo` o el objetivo del brief. El pedido entero va al desplegar la rama. */
const tituloDe = (h: Hilo) => h.titulo || tituloTarea(h.tarea) || tareaDe(h);

/** El ícono de cada veredicto: nunca sólo color. */
const ICONO_V: Record<string, LucideIcon> = { integrar: GitMerge, descartar: Trash2, retomar: RotateCcw, revisar: Eye };
/** El ícono del estado de la rama. */
const ICONO_E: Partial<Record<Estado, LucideIcon>> = { murio: Skull, listo: CircleCheck, entregado: CircleCheck, decision: CircleHelp, trabajando: Hourglass, colgado: Hourglass, archivado: Archive };

export type PropsRamas = {
  hilos: Hilo[] | null;
  /** Los mismos mapas de la barra: lo que se integra acá se ve cerrado allá. */
  optimista: Map<string, Estado>;
  errores: Map<string, string>;
  /** Acciones que `pa` todavía no terminó. */
  enCurso: Set<string>;
  alActuar: (id: string, accion: AccionRama) => void;
  alAbrir: (id: string) => void;
  /** Retomar (B22): un líder nuevo con el prompt de src/datos/retomar.ts, con lo elegido en el paso previo. Rechaza si no se pudo. */
  alRetomar: (h: Hilo, e: Eleccion) => Promise<void>;
  /** "Mandar a verificar y arreglar" (B25): un líder nuevo en ese proyecto, con lo elegido en el paso previo. Rechaza si no se pudo. */
  alArreglar: (h: Hilo, estado: Estado, e: Eleccion) => Promise<void>;
  /** Actualizar: un worker de `pa` que rebasa la rama sobre main y resuelve el choque, con lo elegido en el paso previo. Rechaza si no se pudo. */
  alActualizar: (h: Hilo, e: Eleccion) => Promise<void>;
  /** Las ramas cuyo Integrar chocó con main (80) hace un momento: ofrecen Actualizar. */
  conflictos: ReadonlySet<string>;
  /** El analista de Ramas del statusline (`null`: no hay). */
  analista: Lider | null;
};

type Item = { h: Hilo; estado: Estado };

/** El filtro de cada situación: ícono, tono y palabra. */
const FILTRO_S: Record<Situacion, { icono: LucideIcon; tono: Tono }> = {
  nec: { icono: CircleHelp, tono: "aviso" },
  lista: { icono: Check, tono: "ok" },
  falla: { icono: X, tono: "error" },
  curso: { icono: Hourglass, tono: "neutro" },
};

const VIVO: ReadonlySet<Estado> = new Set(["trabajando", "colgado"]);
/** Cuánto queda armado el Descartar esperando el segundo clic. */
const ARMADO_MS = 4000;
/** Qué líder analizó cada rama: en el navegador, para que "Ver el análisis" sobreviva a cambiar de conversación. */
const CLAVE_ANALISIS = "trama.ramas.analisis";
const leerGuardado = (): Analisis => {
  try {
    return leerAnalisis(localStorage.getItem(CLAVE_ANALISIS));
  } catch {
    return {};
  }
};
const guardarAnalisis = (a: Analisis) => {
  try {
    localStorage.setItem(CLAVE_ANALISIS, JSON.stringify(a));
  } catch {
    /* sin almacenamiento: vale en esta sesión */
  }
};

const commits = (n: number) => tr(n === 1 ? "comun.commit" : "comun.commits", { n });

/** La hora de la fila, corta («13 m», «1 h»): el ícono de reloj ya dice que es hace cuánto. Pasada una semana, la fecha. */
const pintorCorto =
  (desde: number): Pintor =>
  (a) => {
    const d = Math.max(0, a - desde);
    const t = (n: number, u: "tiempo.unidadMinCorta" | "tiempo.unidadH" | "tiempo.unidadD", paso: number) => ({ texto: `${n} ${tr(u)}`, en: paso - (d % paso) });
    if (d < 60) return { texto: `<1 ${tr("tiempo.unidadMinCorta")}`, en: 60 - d };
    if (d < 3600) return t(Math.floor(d / 60), "tiempo.unidadMinCorta", 60);
    if (d < 86400) return t(Math.floor(d / 3600), "tiempo.unidadH", 3600);
    if (d >= 2 * 86400 && d < 7 * 86400) return t(Math.floor(d / 86400), "tiempo.unidadD", 86400);
    return pintorHace(desde)(a);
  };

/** "Integrar solo lo seguro": lo que dice el main, y lo que cambia. */
function useAuto(): [EstadoAuto | null, (si: boolean) => void] {
  const [auto, setAuto] = useState<EstadoAuto | null>(null);
  useEffect(() => {
    let vivo = true;
    void fuentePaneles.auto.leer().then((e) => vivo && setAuto(e), () => {});
    const soltar = fuentePaneles.auto.alCambiar((e) => vivo && setAuto(e));
    return () => {
      vivo = false;
      soltar();
    };
  }, []);
  const prender = useCallback((si: boolean) => {
    setAuto((a) => a && { ...a, prendido: si });
    fuentePaneles.auto.prender(si).catch(() => setAuto((a) => a && { ...a, prendido: !si }));
  }, []);
  return [auto, prender];
}

/** La salud de lo integrado (B25): lo que dice el main, y cada cambio. */
function useSalud(): EstadoSalud | null {
  const [s, setS] = useState<EstadoSalud | null>(null);
  useEffect(() => {
    let vivo = true;
    void fuentePaneles.salud.leer().then((e) => vivo && setS(e), () => {});
    const soltar = fuentePaneles.salud.alCambiar((e) => vivo && setS(e));
    return () => {
      vivo = false;
      soltar();
    };
  }, []);
  return s;
}

export function Ramas({ hilos, optimista, errores, enCurso, alActuar, alAbrir, alRetomar, alArreglar, alActualizar, conflictos, analista }: PropsRamas) {
  const nombreProy = useNombreProyecto();
  // Un worker en una máquina sin conexión (o con otra versión): sin acciones, con su aviso (mismo criterio que la barra).
  const maquinas = useMaquinas();
  const { pendientes, integradas } = useMemo(() => ramas(hilos ?? [], optimista), [hilos, optimista]);
  // Descartar: el primer clic lo arma, el segundo sobre el mismo botón descarta.
  const [armado, setArmado] = useState<string | null>(() =>
    MODO.captura === "ramas-confirmar" ? (pendientes[0]?.filas.find((f) => !VIVO.has(f.estado))?.h.id ?? null) : null,
  );
  useEffect(() => {
    if (!armado || MODO.captura) return;
    const t = window.setTimeout(() => setArmado(null), ARMADO_MS);
    return () => clearTimeout(t);
  }, [armado]);
  const [auto, prenderAuto] = useAuto();
  // La limpieza de worktrees y ramas viejos: la misma de Ajustes > Proyectos (AjustesLimpieza), a un clic de acá. Tirar sigue pidiendo confirmar ahí.
  const [limpiando, setLimpiando] = useState(MODO.captura === "ramas-limpieza");
  const sanas = useSalud();
  const [filtro, setFiltro] = useState<FiltroRama>("todas");
  // Los de arriba (en qué está cada rama) y los del analista (su veredicto) se excluyen: hay un solo filtro puesto.
  const [situacion, setSituacion] = useState<Situacion | null>(null);
  const filtrarVeredicto = (f: FiltroRama) => (setFiltro(f), setSituacion(null));
  const filtrarSituacion = (s: Situacion | null) => (setSituacion(s), setFiltro("todas"));
  // Los proyectos plegados (clic en su encabezado).
  const [plegados, setPlegados] = useState<ReadonlySet<string>>(new Set());
  const plegar = (p: string) =>
    setPlegados((a) => {
      const n = new Set(a);
      if (!n.delete(p)) n.add(p);
      return n;
    });

  // El analista: el del statusline o, hasta que aparezca ahí, el recién lanzado.
  const [nacido, setNacido] = useState<Lider | null>(null);
  // El recién lanzado manda sobre el del statusline: ése puede ser el viejo, recién cerrado.
  const an = nacido && analista?.id !== nacido.id ? nacido : (analista ?? nacido);
  const [abierto, setAbierto] = useState(MODO.captura === "ramas-analista");
  const [lanzando, setLanzando] = useState(false);
  const [errorAn, setErrorAn] = useState<string | null>(null);
  const [respuesta, setRespuesta] = useState("");
  const [analisis, setAnalisis] = useState<Analisis>(leerGuardado);
  const seccionAnalista = useRef<HTMLElement>(null);
  const filas = useMemo(() => pendientes.flatMap((g) => g.filas.map((f) => f.h)), [pendientes]);
  const juicios = useMemo(() => {
    const ids = new Set(filas.map((h) => h.id));
    return (an && veredictos(respuesta, ids)) || new Map<string, Juicio>();
  }, [an, respuesta, filas]);

  const cuenta = useMemo(() => cuentas(filas.map((h) => h.id), juicios), [filas, juicios]);
  const vigente = filtroVigente(filtro, cuenta);

  // Revisión adversaria: qué modelos de Ajustes > Modelos sirven para auditar (la tabla de reparto trae `permitido`). Sin tabla: sólo Claude.
  const [permitidos, setPermitidos] = useState<Map<string, boolean> | null>(null);
  useEffect(() => {
    const cargar = () =>
      void fuentePaneles.repartoTabla().then(
        (tb) => setPermitidos(tb ? new Map(tb.modelos.map((f): [string, boolean] => [f.id, f.permitido])) : null),
        () => setPermitidos(null),
      );
    cargar();
    return fuentePaneles.alTablaNueva(cargar);
  }, []);
  const habilitados = useMemo(() => MODELOS_WORKER.map((m) => m.id).filter((id) => habilitadoParaAuditar(id, permitidos)), [permitidos]);
  // El auditor de una rama: de otra familia que la que la escribió, entre los habilitados. `null`: no hay, y «Auditar» queda como antes.
  const auditorDe = (h: Hilo) => {
    const id = auditorCruzado(h.modelo, habilitados);
    return id ? { id, nombre: MODELOS_WORKER.find((m) => m.id === id)?.nombre ?? id } : null;
  };
  // Auditar: el paso previo arranca con ese auditor y lanza `pa --auditar … --async`.
  const auditar = (h: Hilo) => pasoAuditar((e) => fuentePaneles.auditar({ id: h.id, proyecto: h.proyecto, modelo: e.modelo }), permitidos, auditorDe(h)?.id);

  // "Aplicar todos los veredictos": el plan sale de los veredictos y del estado de cada fila; correr = las acciones de cada fila, de a una.
  const aplicarSolo = useSyncExternalStore(alCambiarAplicarAuto, aplicarAuto);
  const ramasPlan = useMemo(
    () =>
      pendientes.flatMap((g) =>
        g.filas.map(({ h, estado }) => ({
          id: h.id,
          libre: !VIVO.has(estado) && estado !== "integrado" && !enCurso.has(h.id) && !avisoMaquina(h, maquinas) && !(h.rama && (auto?.enCurso ?? []).some((e) => e.rama === h.rama)),
          choco: conflictos.has(h.id) || (auto?.fallas ?? []).some((f) => f.id === h.id && f.rc === 80),
          conError: errores.has(h.id),
          murio: estado === "murio",
          sinVerificar: h.verificado === false,
        })),
      ),
    [pendientes, enCurso, auto, conflictos, errores, maquinas],
  );
  const plan = useMemo(() => planAplicar(ramasPlan, juicios), [ramasPlan, juicios]);
  const [confirmando, setConfirmando] = useState<PlanLote | null>(null);
  const [lote, setLote] = useState<PasoLote[] | null>(null);
  // Los títulos al armar la tanda: una rama integrada sale de la lista y su fila ya no está para preguntarle.
  const titulos = useRef(new Map<string, string>());
  const [corriendo, setCorriendo] = useState(false);
  const ref = useRef({ enCurso, errores, hilos, alActuar, alRetomar });
  ref.current = { enCurso, errores, hilos, alActuar, alRetomar };
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => void (montado.current = false);
  }, []);
  const esperar = async (cond: () => boolean, tope: number) => {
    for (let t0 = Date.now(); Date.now() - t0 < tope && montado.current; ) {
      if (cond()) return true;
      await new Promise((r) => setTimeout(r, 120));
    }
    return cond();
  };
  const ejecutarPaso = async (p: PasoLote): Promise<string | null> => {
    const h = ref.current.hilos?.find((x) => x.id === p.id);
    if (!h) return tr("ramas.aplicarNoEsta");
    if (p.accion === "retomar") {
      try {
        await ref.current.alRetomar(h, { modelo: MODELO_DEFAULT, effort: effortPara(MODELO_DEFAULT, effortsLeidos() ?? {}), texto: "" });
        return null;
      } catch (e) {
        return mensaje(e);
      }
    }
    ref.current.alActuar(p.id, p.accion);
    if (!(await esperar(() => ref.current.enCurso.has(p.id), 2500))) return ref.current.errores.get(p.id) ?? tr("ramas.aplicarNoArranco");
    await esperar(() => !ref.current.enCurso.has(p.id), 25 * 60_000);
    return ref.current.errores.get(p.id) ?? null;
  };
  const aplicarPlan = async (pl: PlanLote) => {
    const pasos = pasosDe(pl);
    if (!pasos.length) return;
    for (const h of filas) titulos.current.set(h.id, tituloDe(h));
    setConfirmando(null);
    setCorriendo(true);
    setLote(pasos);
    await correrLote(pasos, ejecutarPaso, (x) => montado.current && setLote(x), () => !montado.current);
    if (montado.current) setCorriendo(false);
  };
  // Con la llave prendida: tras cada análisis nuevo se integra y se retoma solo; los descartes siguen pidiendo una confirmación por tanda.
  const hecho = useRef("");
  useEffect(() => {
    if (!aplicarSolo || corriendo || !respuesta || hecho.current === respuesta || !plan.total) return;
    hecho.current = respuesta;
    const sinDescartes = { ...plan, descartar: [], total: plan.total - plan.descartar.length };
    if (sinDescartes.total) void aplicarPlan(sinDescartes);
    if (plan.descartar.length) setConfirmando({ ...plan, integrar: [], retomar: [], total: plan.descartar.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aplicarSolo, respuesta, plan]);
  // Capturas: `ramas-analista` con la variante `aplicar` abre el resumen; con `aplicar-corrida`, aplica y se ve el avance por rama.
  useEffect(() => {
    if (MODO.captura !== "ramas-analista" || !MODO.variante?.startsWith("aplicar") || !plan.total || confirmando || lote) return;
    if (MODO.variante === "aplicar-corrida") void aplicarPlan(plan);
    else setConfirmando(plan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);

  /** Lanza al analista (o le manda el brief al que ya está) con lo elegido. Rechaza si no se pudo. */
  const lanzarAnalista = async ({ modelo, effort, texto: extra }: Eleccion) => {
    const quietas = filas.filter((h) => !VIVO.has(optimista.get(h.id) ?? h.estado));
    if (lanzando || !quietas.length || an?.ocupado) return;
    setLanzando(true);
    setErrorAn(null);
    try {
      const texto = conTexto(await fuentePaneles.brief(quietas, false), extra);
      // Siempre una conversación nueva: reusar la anterior falla al cambiar de motor (Claude, Gemini, DeepSeek...).
      if (an) await fuente.liderCerrar(an.id, "analista").catch(() => {});
      const e = { texto, modelo, effort, rol: "analista" as const };
      const sid = await fuente.liderNuevo(e);
      // Cada rama que este líder analiza tiene su enlace "Ver el análisis" (mientras corre y después).
      const nuevo = Object.fromEntries(quietas.map((h) => [h.id, sid]));
      guardarAnalisis(nuevo);
      setAnalisis(nuevo);
      setNacido(fantasma(sid, e));
      setRespuesta("");
      setAbierto(true);
    } finally {
      setLanzando(false);
    }
  };
  // Analizar no lanza nada solo: abre el paso previo (el modelo del analista que ya está, o el de routing).
  const analizar = () => {
    if (lanzando || an?.ocupado) return;
    pasoLider("analizar", lanzarAnalista, { modelo: modeloDe(an?.modelo) ?? undefined, effort: effortDe(an?.effort) ?? undefined });
  };
  const cerrarAnalista = useCallback(() => {
    if (an) void fuente.liderCerrar(an.id, "analista").catch(() => {});
    setNacido(null);
    setRespuesta("");
    guardarAnalisis({});
    setAnalisis({});
  }, [an]);
  // "Ver el análisis": abre la sección del analista (la conversación) con su chat a la vista.
  const verAnalisis = () => {
    setAbierto(true);
    seccionAnalista.current?.scrollIntoView({ block: "start" });
  };
  const sinCrear = useCallback(() => {}, []);
  // Una respuesta sin bloque json (seguir charlando) no borra los veredictos de antes.
  const guardarRespuesta = useCallback((t: string) => /```json/.test(t) && setRespuesta(t), []);
  // Captura `ramas-analista`: el analista ya contestó (con fixtures, un veredicto de cada uno).
  useEffect(() => {
    if (MODO.captura === "ramas-analista" && hilos && !an) lanzarAnalista({ modelo: MODELO_DEFAULT, effort: "high", texto: "" }).catch((e) => setErrorAn(mensaje(e)));
  }, [hilos]);

  if (!hilos) return <div className="pn-aviso">{tr("ramas.leyendo")}</div>;

  const total = pendientes.reduce((s, g) => s + g.filas.length, 0);
  const autoPorRama = new Map((auto?.enCurso ?? []).map((e) => [e.rama, e.fase]));
  const fallas = new Map((auto?.fallas ?? []).map((f) => [f.id, f]));
  const solas = new Set((auto?.integradas ?? []).map((x) => x.id));
  const ultimaSola = integradas.find((x) => x.estado === "integrado" && fueSola(x.h.id, sanas, solas));
  const situaciones = new Map(
    pendientes.flatMap((g) =>
      g.filas.map(({ h, estado }): [string, Situacion | null] => {
        const f = fallas.get(h.id);
        // Lo que quedó a medias y nadie sigue espera que lo decidan, como lo que pide algo.
        const tipo = h.a_medias && !h.continua && estado === "entregado" ? "nec" : tipoDe(h, estado)?.tipo;
        return [h.id, situacionDe(tipo, { conError: errores.has(h.id) || Boolean(f), choco: conflictos.has(h.id) || f?.rc === 80, sinVerificar: h.verificado === false })];
      }),
    ),
  );
  const nSituacion = (s: Situacion) => [...situaciones.values()].filter((x) => x === s).length;
  // Un filtro que se quedó sin ramas vuelve a "Todas" (como los del analista).
  const sitVigente = situacion && nSituacion(situacion) > 0 ? situacion : null;
  const fila = ({ h, estado }: Item) => {
    const f = fallas.get(h.id);
    return (
      <FilaRama
        key={h.id}
        h={h}
        estado={estado}
        error={errores.get(h.id) ?? (f && estado !== "integrado" ? f.error || tr("ramas.autoFallo", { rc: f.rc }) : null)}
        enCurso={enCurso.has(h.id)}
        auto={(h.rama && autoPorRama.get(h.rama)) || null}
        sola={fueSola(h.id, sanas, solas)}
        salud={estado === "integrado" || estado === "revertido" ? saludDe(h.id, estado, sanas) : null}
        alArreglar={alArreglar}
        juicio={juicios.get(h.id) ?? null}
        armado={armado === h.id}
        alArmar={setArmado}
        alActuar={alActuar}
        alAbrir={alAbrir}
        alRetomar={alRetomar}
        alActualizar={alActualizar}
        alAuditar={auditar}
        auditor={auditorDe(h)}
        aviso={avisoMaquina(h, maquinas)}
        choco={conflictos.has(h.id) || f?.rc === 80}
        lista={situaciones.get(h.id) === "lista"}
        testsRojos={f?.rc === 93 || errores.get(h.id) === tr("error.testsRojos")}
        alVerAnalisis={analisisVigente(analisis, h.id, an?.id) ? verAnalisis : null}
      />
    );
  };

  return (
    <>
      <div className="pn-ramas-cab">
        {total === 0 ? (
          <div className="pn-nota">{tr("ramas.ninguna")}</div>
        ) : (
          <div className="pn-situaciones" role="group" aria-label={tr("ramas.filtrarEstado")}>
            <Pastilla icono={GitBranch} contador={total} aria-pressed={!sitVigente && vigente === "todas"} onClick={() => filtrarSituacion(null)}>
              {tr("ramas.f.todas")}
            </Pastilla>
            {SITUACIONES.filter((s) => nSituacion(s) > 0).map((s) => (
              <Pastilla key={s} icono={FILTRO_S[s].icono} tono={FILTRO_S[s].tono} contador={nSituacion(s)} data-situacion={s} aria-pressed={sitVigente === s} onClick={() => filtrarSituacion(sitVigente === s ? null : s)}>
                {tr(`ramas.s.${s}`)}
              </Pastilla>
            ))}
          </div>
        )}
        {auto ? (
          <div className="pn-auto-grupo">
            <Pastilla className="pn-llave" icono={auto.prendido ? Check : CircleOff} tono={auto.prendido ? "ok" : "neutro"} aria-pressed={auto.prendido} onClick={() => prenderAuto(!auto.prendido)}>
              {tr("ramas.auto", { estado: tr(auto.prendido ? "ramas.autoOn" : "ramas.autoOff") })}
            </Pastilla>
            <Info lado="abajo">{tr("ramas.autoExplica")}</Info>
          </div>
        ) : null}
      </div>

      <div className="pn-limpiar">
        <button
          type="button"
          className="pn-analista-btn pn-limpiar-btn"
          data-limpiar-ramas
          data-guia="limpiar-ramas"
          aria-expanded={limpiando}
          aria-controls="pn-limpieza"
          data-tip={tr("ramas.limpiarQue")}
          onClick={() => setLimpiando((a) => !a)}
        >
          <Brush size={13} strokeWidth={1.8} aria-hidden="true" />
          {tr("ramas.limpiar")}
          <ChevronDown className="pn-limpiar-flecha" size={13} strokeWidth={1.8} aria-hidden="true" />
        </button>
        {limpiando ? (
          <section id="pn-limpieza" className="pn-sec pn-limpieza" data-limpieza-ramas>
            <LimpiezaPa />
          </section>
        ) : null}
      </div>

      <section ref={seccionAnalista} className="pn-analista" data-abierto={abierto && an ? "" : undefined}>
        <div className="pn-analista-cab">
          <button
            type="button"
            className="pn-analista-btn"
            disabled={lanzando || !!an?.ocupado || total === 0}
            onClick={analizar}
          >
            <Sparkles size={13} strokeWidth={1.8} />
            {lanzando ? tr("ramas.analizando") : an ? tr("ramas.reanalizar") : tr("ramas.analizar")}
          </button>
          {plan.total > 0 && !corriendo && !confirmando ? (
            <button type="button" className="pn-analista-btn" data-aplicar onClick={() => setConfirmando(plan)} data-tip={tr("ramas.aplicarQue")}>
              <ListChecks size={13} strokeWidth={1.8} aria-hidden="true" />
              {tr("ramas.aplicarN", { n: plan.total })}
            </button>
          ) : null}
          <button type="button" className="pn-llave" aria-pressed={aplicarSolo} data-tip={tr("ramas.aplicarAutoQue")} onClick={() => cambiarAplicarAuto(!aplicarSolo)}>
            <span className="pn-llave-punto" />
            {tr("ramas.aplicarAutoCorto")}
          </button>
          {an ? (
            <>
              <button
                type="button"
                className="pn-ico pn-analista-pliegue"
                aria-expanded={abierto}
                aria-label={tr(abierto ? "ramas.analistaOcultar" : "ramas.analistaVer")}
                data-tip={tr(abierto ? "ramas.analistaOcultar" : "ramas.analistaVer")}
                onClick={() => setAbierto((a) => !a)}
              >
                <ChevronDown size={14} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="pn-ico"
                aria-label={tr("ramas.analistaCerrar")}
                data-tip={tr("ramas.analistaCerrar")}
                onClick={cerrarAnalista}
              >
                <X size={14} strokeWidth={1.8} />
              </button>
            </>
          ) : null}
        </div>
        {errorAn ? <div className="pn-error">{errorAn}</div> : null}
        {confirmando ? (
          <ResumenAplicar plan={confirmando} titulo={(id) => tituloDe(filas.find((h) => h.id === id) ?? ({ tarea: id } as Hilo))} alAplicar={() => void aplicarPlan(confirmando)} alCancelar={() => setConfirmando(null)} />
        ) : null}
        {lote ? (
          <ResultadoLote pasos={lote} corriendo={corriendo} titulo={(id) => titulos.current.get(id) ?? id} alCerrar={() => setLote(null)} />
        ) : null}
        {an ? (
          <div className="pn-analista-chat" hidden={!abierto}>
            <ChatLider key={an.id} l={an} alCreado={sinCrear} alNuevo={cerrarAnalista} mirar={false} mostrar={paraVer} alRespuesta={guardarRespuesta} />
          </div>
        ) : null}
      </section>

      {juicios.size > 0 && total > 0 ? (
        <div className="pn-filtros" role="group" aria-label={tr("ramas.filtrar")}>
          {conCuenta(cuenta).map((v) => (
            <Pastilla key={v} icono={ICONO_V[v]} contador={cuenta[v]} data-veredicto={v} aria-pressed={vigente === v} onClick={() => filtrarVeredicto(vigente === v ? "todas" : v)}>
              {tr(`ramas.f.${v}`)}
            </Pastilla>
          ))}
          {cuenta.sin > 0 ? (
            <Pastilla icono={Minus} contador={cuenta.sin} aria-pressed={vigente === "sin"} onClick={() => filtrarVeredicto(vigente === "sin" ? "todas" : "sin")}>
              {tr("ramas.f.sin")}
            </Pastilla>
          ) : null}
        </div>
      ) : null}

      <AnimatePresence mode="popLayout" initial={false}>
        {pendientes.map((g) => {
          const visibles = g.filas.filter((f) => pasa(f.h.id, juicios, vigente) && (!sitVigente || situaciones.get(f.h.id) === sitVigente));
          if (!visibles.length) return null;
          const cerrado = plegados.has(g.proyecto);
          const cs = cuentas(visibles.map((f) => f.h.id), juicios);
          return (
          <motion.section
            key={g.proyecto}
            layout="position"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={RESORTE}
            className="pn-sec"
            aria-label={nombreProy(g.proyecto)}
          >
            <h2 className="pn-h pn-h-plegable">
              <button type="button" className="pn-plegar" aria-expanded={!cerrado} onClick={() => plegar(g.proyecto)}>
                <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" data-cerrado={cerrado ? "" : undefined} />
                {nombreProy(g.proyecto)} <span className="cuenta">{visibles.length}</span>
              </button>
              {conCuenta(cs).map((v) => {
                const I = ICONO_V[v];
                return (
                  <span key={v} className="pn-mini-v" data-veredicto={v} data-tip={tr(`ramas.f.${v}`)}>
                    <I size={11} strokeWidth={2} aria-hidden="true" />
                    {cs[v]}
                    <span className="pn-sr">{tr(`ramas.f.${v}`)}</span>
                  </span>
                );
              })}
            </h2>
            {cerrado ? null : (
              <ul className="pn-ramas">
                <AnimatePresence mode="popLayout" initial={false}>
                  {visibles.map(fila)}
                </AnimatePresence>
              </ul>
            )}
          </motion.section>
          );
        })}

        {integradas.length > 0 ? (
          <motion.section
            key=" integradas"
            layout="position"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={RESORTE}
            className="pn-sec"
          >
            <h2 className="pn-h">{tr("ramas.integradas")}</h2>
            {ultimaSola ? <div className="pn-nota pn-sola">{tr("ramas.integradoSolo", { v: tituloDe(ultimaSola.h) })}</div> : null}
            <ul className="pn-ramas">
              <AnimatePresence mode="popLayout" initial={false}>
                {integradas.map(fila)}
              </AnimatePresence>
            </ul>
          </motion.section>
        ) : null}
      </AnimatePresence>
    </>
  );
}

const ICONO_ACCION: Record<string, LucideIcon> = { integrar: GitMerge, descartar: Trash2, retomar: RotateCcw };

/** La confirmación de "Aplicar todos": cuántas ramas van a cada acción (con sus nombres) y cuáles quedan para el usuario. */
function ResumenAplicar({ plan, titulo, alAplicar, alCancelar }: { plan: PlanLote; titulo: (id: string) => string; alAplicar: () => void; alCancelar: () => void }) {
  const grupos = (["integrar", "retomar", "descartar"] as const).filter((a) => plan[a].length > 0);
  return (
    <div className="pn-aplicar" role="group" aria-label={tr("ramas.aplicarTitulo")}>
      <div className="pn-aplicar-t">{tr("ramas.aplicarTitulo")}</div>
      {grupos.map((a) => {
        const I = ICONO_ACCION[a];
        return (
          <div key={a} className="pn-aplicar-g" data-accion={a}>
            <div className="pn-aplicar-gt">
              <I size={13} strokeWidth={2} aria-hidden="true" />
              {tr(`ramas.aplicar.${a}`, { n: plan[a].length })}
            </div>
            <ul>
              {plan[a].map((id) => (
                <li key={id}>{titulo(id)}</li>
              ))}
            </ul>
          </div>
        );
      })}
      {plan.descartar.length ? (
        <div className="pn-aplicar-aviso">
          <ShieldAlert size={13} strokeWidth={2} aria-hidden="true" />
          {tr("ramas.aplicarAviso")}
        </div>
      ) : null}
      {plan.aparte.length ? (
        <div className="pn-nota">
          {tr("ramas.aplicarAparte", { n: plan.aparte.length })}
          {": "}
          {plan.aparte.map((x) => `${titulo(x.id)} (${tr(`ramas.aparte.${x.motivo}`)})`).join(" · ")}
        </div>
      ) : null}
      <div className="pn-aplicar-pie">
        <button type="button" className="mini" onClick={alCancelar}>
          {tr("ramas.aplicarCancelar")}
        </button>
        <button type="button" className="mini pn-primario" data-aplicar-ok onClick={alAplicar}>
          {tr("ramas.aplicarConfirmar", { n: plan.total })}
        </button>
      </div>
    </div>
  );
}

const ICONO_FASE: Record<PasoLote["fase"], LucideIcon> = { espera: Minus, curso: Loader, ok: Check, error: CircleX };

/** El avance de "Aplicar todos", rama por rama (ícono y texto en cada una), y el resumen cuando termina. */
function ResultadoLote({ pasos, corriendo, titulo, alCerrar }: { pasos: PasoLote[]; corriendo: boolean; titulo: (id: string) => string; alCerrar: () => void }) {
  const r = resumenLote(pasos);
  return (
    <div className="pn-aplicar" role="status" aria-live="polite">
      <div className="pn-aplicar-t">{corriendo ? tr("ramas.aplicando", { hecho: r.ok + r.mal, total: pasos.length }) : tr("ramas.aplicado", { ok: r.ok, mal: r.mal })}</div>
      <ul className="pn-aplicar-lista">
        {pasos.map((p) => {
          const I = ICONO_FASE[p.fase];
          return (
            <li key={p.id + p.accion} data-fase={p.fase}>
              <I size={13} strokeWidth={2} aria-hidden="true" data-gira={p.fase === "curso" ? "" : undefined} />
              <span className="pn-aplicar-acc">{tr(`ramas.paso.${p.accion}`)}</span>
              <span className="pn-aplicar-nom">{titulo(p.id)}</span>
              <span className="pn-aplicar-fase">{tr(`ramas.fase.${p.fase}`)}</span>
              {p.error ? <span className="pn-error pn-aplicar-err">{errorCorto(p.error)}</span> : null}
            </li>
          );
        })}
      </ul>
      {corriendo ? null : (
        <div className="pn-aplicar-pie">
          <button type="button" className="mini" onClick={alCerrar}>
            {tr("ramas.aplicarCerrar")}
          </button>
        </div>
      )}
    </div>
  );
}

type PropsFila = {
  /** Lo pone AnimatePresence (popLayout). */
  ref?: Ref<HTMLLIElement>;
  h: Hilo;
  estado: Estado;
  error: string | null;
  enCurso: boolean;
  /** Lo que hace con ella "Integrar solo lo seguro", si algo. */
  auto: "integrando" | "actualizando" | null;
  /** Se integró sola. */
  sola: boolean;
  /** Integrada o revertida: si causó problemas (B25). */
  salud: Salud | null;
  alArreglar: PropsRamas["alArreglar"];
  /** El veredicto del analista. */
  juicio: Juicio | null;
  armado: boolean;
  alArmar: (id: string | null) => void;
  alActuar: PropsRamas["alActuar"];
  alAbrir: PropsRamas["alAbrir"];
  alRetomar: PropsRamas["alRetomar"];
  alActualizar: PropsRamas["alActualizar"];
  /** Auditar: abre el paso previo (el modelo de Claude) y lanza el revisor de sólo lectura. */
  alAuditar: (h: Hilo) => void;
  /** El auditor de otra familia que sugiere la revisión adversaria (se nombra en el botón); `null`: «Auditar» a secas. */
  auditor: { id: string; nombre: string } | null;
  /** Chocó con main (80): ofrece Actualizar. */
  choco: boolean;
  /** Terminada sin nada pendiente: sólo así su Integrar es el primario; si pide una decisión, es secundario. */
  lista: boolean;
  /** Integrar dio tests en rojo (main no se tocó). */
  testsRojos: boolean;
  /** El análisis de esta rama sigue abierto en Ramas: el enlace "Ver el análisis" (`null`: no hay). */
  alVerAnalisis: (() => void) | null;
  /** Su máquina no está conectada (o tiene otra versión): sin acciones, con este aviso en vez de ellas. */
  aviso: { maquina: string; soloLectura: boolean } | null;
};

function FilaRama({ ref, h, estado, error, enCurso, auto, sola, salud, alArreglar, juicio, armado, alArmar, alActuar, alAbrir, alRetomar, alActualizar, alAuditar, auditor, choco, lista, testsRojos, alVerAnalisis, aviso }: PropsFila) {
  const vivo = VIVO.has(estado);
  const nombreProy = useNombreProyecto();
  // Retomar, Arreglar y Actualizar no lanzan al tocarlos: abren el paso previo (modelo, esfuerzo y un texto) y lanza "Lanzar".
  const retomar = () => pasoLider("retomar", (e) => alRetomar(h, e));
  const integrada = estado === "integrado";
  const arreglar = () => pasoLider("arreglar", (e) => alArreglar(h, estado, e));
  const actualizar = () => pasoWorker("actualizar", (e) => alActualizar(h, e));
  const rojo = salud?.rojo ? salud : null;
  // Lo que murió con commits: lo primero es retomarlo (integrar queda, pero no adelante).
  const murio = estado === "murio";
  const desde = vivo ? h.inicio : h.inicio + (h.duracion_s ?? 0);
  const hace = useMemo(() => pintorCorto(desde), [desde]);
  const t = tipoDe(h, estado);
  const err = error;
  const corto = err ? errorCorto(err) : null;
  const descartar = (clase = "mini pn-descartar") => (
    <button
      type="button"
      className={clase}
      data-armado={armado ? "" : undefined}
      onClick={() => {
        if (!armado) return alArmar(h.id);
        alArmar(null);
        alActuar(h.id, "descartar");
      }}
      onBlur={() => armado && alArmar(null)}
      onPointerLeave={() => armado && alArmar(null)}
    >
      {armado ? tr("ramas.descartarSeguro") : tr("ramas.descartar")}
    </button>
  );
  const botonRetomar = (clase: string) => (
    <button type="button" className={clase} onClick={retomar}>
      {tr("ramas.retomar")}
    </button>
  );
  const botonIntegrar = (clase: string) => (
    <button type="button" className={clase} onClick={() => alActuar(h.id, "integrar")}>
      {tr("ramas.integrar")}
    </button>
  );
  const botonActualizar = (clase: string) => (
    <button type="button" className={clase} data-actualizar data-tip={tr("ramas.actualizarQue")} onClick={actualizar}>
      {tr("ramas.actualizar")}
    </button>
  );
  const botonAbrir = (clase: string) => (
    <button type="button" className={clase} onClick={() => alAbrir(h.id)}>
      {tr("ramas.revisar")}
    </button>
  );
  const botonAuditar = (clase: string) => (
    <button type="button" className={clase} data-auditar data-tip={tr(auditor ? "ramas.auditarCruzadoQue" : "ramas.auditarQue")} onClick={() => alAuditar(h)}>
      {auditor ? tr("ramas.auditarCruzado", { modelo: auditor.nombre }) : tr("ramas.auditar")}
    </button>
  );
  // Un primario por rama (el del veredicto, o el que toca según cómo terminó); lo demás, en el menú "más". Integrar sólo es
  // primario en las listas: en la que pide una decisión o falló, es secundario.
  const M = "pn-mas-it";
  const P = "mini pn-primario";
  const libre = !vivo && !integrada && !enCurso && !auto && !aviso;
  const [primario, secundarias]: [ReactNode, ReactNode[]] = !libre
    ? [null, []]
    : juicio
      ? juicio.veredicto === "integrar"
        ? [botonIntegrar(lista ? P : "mini"), [descartar(M)]]
        : juicio.veredicto === "descartar"
          ? [descartar("mini pn-descartar pn-primario"), [botonIntegrar(M)]]
          : juicio.veredicto === "retomar"
            ? [botonRetomar(P), [botonIntegrar(M), descartar(M)]]
            : [botonAbrir("mini"), [botonIntegrar(M), descartar(M)]]
      : murio
        ? [botonRetomar(P), [botonIntegrar(M), descartar(M)]]
        : choco
          ? [botonActualizar(P), [botonIntegrar(M), descartar(M)]]
          : [botonIntegrar(lista ? P : "mini"), [descartar(M)]];
  if (libre && h.rama) secundarias.push(botonAuditar(M));
  // El pedido entero sólo se muestra al desplegar (desde el menú), y sólo si el título no es ya el pedido.
  const [verPedido, setVerPedido] = useState(false);
  const pedidoLargo = Boolean(h.tarea) && tituloDe(h) !== h.tarea;
  // La fila es una sola línea: lo que no es la acción de la rama va al menú "más", también cuando no hay acciones.
  const extras: ReactNode[] = [];
  if (alVerAnalisis)
    extras.push(
      <button key="analisis" type="button" className={M} data-ver-analisis onClick={alVerAnalisis}>
        {tr("ramas.verAnalisis")}
      </button>,
    );
  if (pedidoLargo)
    extras.push(
      <button key="pedido" type="button" className={M} data-ver-pedido aria-expanded={verPedido} aria-controls={`pedido-${h.id}`} onClick={() => setVerPedido((x) => !x)}>
        {tr(verPedido ? "ramas.ocultarPedido" : "ramas.verPedido")}
      </button>,
    );
  // La rama y el «sin verificar» también van en el menú: en la fila sólo se leen en una burbuja.
  const sinVerificar = h.verificado === false && !vivo;
  if (h.rama)
    extras.push(
      <button key="rama" type="button" className={M} data-copiar-rama onClick={() => void copiarConAviso(h.rama!)}>
        {tr("ramas.copiarRama")}
        <span className="pn-mas-dato">{h.rama}</span>
      </button>,
    );
  if (sinVerificar)
    extras.push(
      <p key="sinverif" className="pn-mas-nota">
        <span>{tr("ramas.sinVerificar")}</span>
        {tr("ramas.sinVerificarQue")}
      </p>,
    );
  const Ie = ICONO_E[estado] ?? CircleCheck;
  const Iv = juicio ? ICONO_V[juicio.veredicto] : null;
  const malo = Boolean(rojo || err);
  const tono = malo || t?.tipo === "fallo" ? "error" : t?.tipo === "nec" || t?.tipo === "falta" ? "aviso" : t?.tipo === "term" || salud ? "ok" : "neutro";
  const IconoEstado = tono === "error" ? X : Ie;
  const palabra = t?.texto ?? (salud ? tr(rojo ? `ramas.salud.${rojo.motivo}` : "cierre.integrado") : "");
  const verificando = salud?.rojo === false && salud.verificando;
  const accion = vivo ? null : auto ? (
    <span className="pn-espera">{tr(auto === "integrando" ? "ramas.autoIntegrando" : "ramas.autoActualizando")}</span>
  ) : enCurso ? (
    <span className="pn-espera">{integrada ? tr("ramas.integrando") : "…"}</span>
  ) : aviso ? (
    <span className="pn-espera" data-sin-maquina>{tr(aviso.soloLectura ? "maquina.soloLectura" : "maquina.sinConexion", { maquina: aviso.maquina })}</span>
  ) : salud ? (
    <>
      {rojo ? (
        <button type="button" className="mini pn-primario" data-arreglar data-tip={tr("ramas.arreglarQue")} onClick={arreglar}>
          {tr("ramas.arreglar")}
        </button>
      ) : null}
      {integrada ? (
        <button type="button" className="mini" onClick={() => alActuar(h.id, "revertir")}>
          {tr("ramas.deshacer")}
        </button>
      ) : null}
    </>
  ) : (
    primario
  );
  const menu = [...(libre ? secundarias : []), ...extras];
  return (
    <motion.li
      ref={ref}
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={RESORTE}
      className="pn-rama pn-linea"
      data-salud={salud ? (rojo ? "mal" : "bien") : undefined}
      data-atencion={t?.tipo === "fallo" || murio || rojo ? "fallo" : t?.tipo === "nec" ? "decision" : undefined}
    >
      <div className="pn-linea-fila">
        <Tooltip texto={palabra}>
          <span className="pn-est" data-tono={tono} tabIndex={0}>
            <IconoEstado size={14} strokeWidth={2} aria-hidden="true" />
            <span className="pn-sr">{palabra}</span>
          </span>
        </Tooltip>
        <div className="pn-linea-centro">
          <Tooltip
            texto={
              <>
                <span className="pn-tip-titulo">{tituloDe(h)}</span>
                {h.rama ? <span className="pn-tip-rama">{h.rama}</span> : null}
              </>
            }
          >
            <button type="button" className="pn-tarea" data-id={h.id} onClick={() => alAbrir(h.id)}>
              {tituloDe(h)}
            </button>
          </Tooltip>
          {salud ? <span className="pn-proy">{nombreProy(h.proyecto)}</span> : null}
          {sinVerificar ? (
            <Tooltip texto={tr("ramas.sinVerificarQue")}>
              <span className="pn-sinverif" tabIndex={0}>
                <ShieldAlert size={12} strokeWidth={2} aria-hidden="true" />
                {tr("ramas.sinVerificar")}
              </span>
            </Tooltip>
          ) : null}
          {juicio && Iv ? (
            <Tooltip
              alClic
              texto={
                <>
                  <span className="pn-tip-titulo">{tr("ramas.veredictoDe", { v: tr(`ramas.v.${juicio.veredicto}`).toLowerCase() })}</span>
                  {juicio.motivo}
                </>
              }
            >
              <button type="button" className="pn-veredicto" data-veredicto={juicio.veredicto} aria-label={tr("ramas.veredictoDe", { v: tr(`ramas.v.${juicio.veredicto}`).toLowerCase() })}>
                <Iv size={11} strokeWidth={2} aria-hidden="true" />
                {tr(`ramas.v.${juicio.veredicto}`)}
              </button>
            </Tooltip>
          ) : null}
          {sola ? (
            <Tooltip texto={tr("ramas.autoQue")}>
              <span className="pn-auto" tabIndex={0}>{tr("ramas.autoBadge")}</span>
            </Tooltip>
          ) : null}
          {rojo ? (
            <Tooltip
              texto={
                <>
                  <span className="pn-tip-titulo">{tr(`ramas.salud.${rojo.motivo}`)}</span>
                  {rojo.cola ? <span className="pn-tip-cola">{rojo.cola}</span> : rojo.rc != null ? tr("ramas.salud.rc", { rc: rojo.rc }) : null}
                </>
              }
            >
              <span className="pn-error pn-rojo" tabIndex={0}>
                {rojo.motivo === "tests" ? tr("ramas.testsRojos") : tr(`ramas.salud.${rojo.motivo}`)}
              </span>
            </Tooltip>
          ) : verificando ? (
            <span className="pn-verificando">{tr("ramas.salud.verificando")}</span>
          ) : null}
          {err ? (
            <Tooltip texto={err}>
              <span className="pn-error" tabIndex={0}>
                {testsRojos ? tr("ramas.testsRojos") : corto}
              </span>
            </Tooltip>
          ) : null}
        </div>
        {h.commits ? (
          <Tooltip texto={commits(h.commits)}>
            <span className="pn-dato-n" tabIndex={0}>
              <GitCommitHorizontal size={14} strokeWidth={1.8} aria-hidden="true" />
              <span aria-hidden="true">{h.commits}</span>
              <span className="pn-sr">{commits(h.commits)}</span>
            </span>
          </Tooltip>
        ) : (
          <span className="pn-dato-n" aria-hidden="true" />
        )}
        <span className="pn-dato-n pn-dato-hora">
          <Clock size={13} strokeWidth={1.8} aria-hidden="true" />
          <Reloj pintor={hace} />
        </span>
        <div className="pn-acc" data-ancho={salud ? undefined : ""}>
          {accion}
          {menu.length && !enCurso && !auto ? <MenuMas>{menu}</MenuMas> : <span className="pn-mas-hueco" aria-hidden="true" />}
        </div>
      </div>
      {pedidoLargo ? (
        <p className="pn-pedido" id={`pedido-${h.id}`} hidden={!verPedido}>
          {h.tarea}
        </p>
      ) : null}
    </motion.li>
  );
}

/** El menú de lo secundario de una rama ("más"): teclado completo (flechas, Esc) y se cierra al tocar afuera. */
function MenuMas({ children }: { children: ReactNode[] }) {
  const [abierto, setAbierto] = useState(false);
  const [caja, setCaja] = useState<HTMLDivElement | null>(null);
  const lista = useRef<HTMLDivElement>(null);
  // La lista va en un portal con `position: fixed`: ninguna tarjeta ni lista con overflow la recorta. Si abajo no entra, se abre hacia arriba.
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const colocar = useCallback(() => {
    const b = caja?.querySelector<HTMLElement>(".pn-mas-btn")?.getBoundingClientRect();
    const l = lista.current;
    if (!b) return;
    const alto = l?.offsetHeight ?? 0;
    const cabeAbajo = b.bottom + 4 + alto <= window.innerHeight - 8;
    setPos({ top: cabeAbajo ? b.bottom + 4 : Math.max(8, b.top - 4 - alto), right: Math.max(8, window.innerWidth - b.right) });
  }, [caja]);
  useLayoutEffect(() => {
    if (!abierto) return setPos(null);
    colocar();
    window.addEventListener("resize", colocar);
    window.addEventListener("scroll", colocar, true);
    return () => {
      window.removeEventListener("resize", colocar);
      window.removeEventListener("scroll", colocar, true);
    };
  }, [abierto, colocar]);
  useEffect(() => {
    if (!abierto || !caja) return;
    const fuera = (e: PointerEvent) => {
      if (caja.contains(e.target as Node) || lista.current?.contains(e.target as Node)) return;
      soloCierra(e);
      setAbierto(false);
    };
    document.addEventListener("pointerdown", fuera, true);
    return () => document.removeEventListener("pointerdown", fuera, true);
  }, [abierto, caja]);
  const items = () => [...(lista.current?.querySelectorAll<HTMLElement>("button") ?? [])];
  return (
    <div
      className="pn-mas"
      ref={setCaja}
      onKeyDown={(e) => {
        if (e.key === "Escape" && abierto) {
          e.stopPropagation();
          setAbierto(false);
          caja?.querySelector<HTMLElement>(".pn-mas-btn")?.focus();
        } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && abierto) {
          e.preventDefault();
          const xs = items();
          const i = xs.indexOf(document.activeElement as HTMLElement);
          xs[(i + (e.key === "ArrowDown" ? 1 : xs.length - 1)) % xs.length]?.focus();
        }
      }}
    >
      <button
        type="button"
        className="mini pn-mas-btn"
        aria-expanded={abierto}
        aria-label={tr("ramas.mas")}
        data-tip={tr("ramas.mas")}
        onClick={() => {
          setAbierto((a) => !a);
          if (!abierto) setTimeout(() => items()[0]?.focus(), 0);
        }}
      >
        <MoreHorizontal size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {abierto
        ? createPortal(
            <div
              ref={lista}
              className="pn-mas-lista"
              role="group"
              aria-label={tr("ramas.mas")}
              style={{ top: pos?.top ?? 0, right: pos?.right ?? 0, visibility: pos ? "visible" : "hidden" }}
              onClick={(e) => (e.target as HTMLElement).closest("button") && !(e.target as HTMLElement).closest(".pn-descartar:not([data-armado])") && setAbierto(false)}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
