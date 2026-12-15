// El panel «Misión»: dice con palabras qué pasa en el chat y qué le toca a la persona (franja de estado, «Tu turno», tareas, workers e imágenes),
// con Contexto en la misma columna y una línea de cupo al pie.
// El armado es puro (mision-logica.ts); la bitácora llega por datos/sesion.ts.
import { memo, useEffect, useLayoutEffect, useMemo, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, Circle, CircleAlert, CircleCheck, CircleHelp, CircleSlash, FolderOpen, Hand, Hourglass, LoaderCircle, PanelRightClose, Moon, TriangleAlert, Zap, ShieldQuestion } from "lucide-react";
import type { Hilo, Lider } from "../datos/contrato";
import { fuentePaneles } from "../datos/paneles";
import { fuenteTablero } from "../datos/fuenteTablero";
import { useTableroVivo } from "../datos/tablero-vivo";
import { leerSesion, SESION_VACIA, type SesionLider } from "../datos/sesion";
import type { Item as ItemTablero, ItemId } from "../datos/tablero";
import { useUso } from "../barra/useUso";
import { nombreMaquina, useMaquinas } from "../maquinas";
import { PanelCupo } from "../barra/PanelCupo";
import { Anillo, Info, Tooltip } from "../ui/apoyo";
import { useAngosto } from "../angosto";
import { cuando } from "../tiempo";
import { PanelTablero } from "./PanelTablero";
import { TODOS } from "./panel-tablero-logica";
import { mensaje } from "../puente";
import { MODO } from "../modo";
import { usePedidoSub } from "./contexto-pedido";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { armarMision, contarEspera, estaEnMarcha, estadoCache, estadoMision, guardarContextoAbierto, imagenesDelChat, inicioMision, leerContextoAbierto, lineaCupo, mismasImagenes, miniaturasDe, pendientesDelChat, preguntasDeMision, toqueDeshacer, totalEspera, tramo, TOPE_HECHO, TOPE_PUNTOS, type Espera, type EstadoCache, type EstadoMision, type ImagenChat, type Marcha, type Mision, type Tarea, type Tramo } from "./mision-logica";
import { enCurso, suscribir } from "../hilo/vivo";
import { fuente } from "../datos/fuente";
import { Visor } from "../hilo/Imagenes";
import { urlDe } from "../hilo/adjuntos";
import { MarcaModelo } from "../ui/MarcaModelo";
import { opcionesDe } from "./panel-tablero-logica";
import { PanelContexto } from "./PanelContexto";
import "./mision.css";

/** Cada cuánto se relee la bitácora y se repinta lo que dice «hace N min». */
const RELEER_MS = 8000;
/** Cuánto queda pedido el segundo toque de «Deshacer». */
const ARMADO_MS = 5000;
/** Cuántas preguntas se ven a la vez: el resto está en el tablero del proyecto. */
const PREGUNTAS = 2;

type Vista = "mision" | "cupo" | "tablero";
type Contestada = { item: ItemTablero; texto: string };

export type PropsMision = {
  lider: Lider | null;
  /** Los workers sin cerrar del líder (los del panel de contexto). */
  workers: Hilo[];
  /** Todos los hilos: de acá salen las corridas del líder, también las integradas. */
  hilos: readonly Hilo[];
  /** El slug de la carpeta del chat abierto y el mapa nombre → slug (como los usa el panel Tablero). */
  carpeta: string | null;
  slugs: Record<string, string>;
  alCerrar: () => void;
  alAbrirHilo: (id: string) => void;
  acoplado?: boolean;
};

/** La bitácora del líder que se mira: al cambiar de líder, cada tanto y cuando cambian sus corridas. `falla`: nunca se pudo leer. */
function useSesion(id: string | null, firma: string): { s: SesionLider; falla: boolean } {
  const [leida, setLeida] = useState<{ id: string; s: SesionLider } | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    let vivo = true;
    const leer = () => {
      if (document.visibilityState === "hidden") return;
      leerSesion(id).then(
        (s) => {
          if (!vivo) return;
          setFallo(null);
          setLeida((v) => (v?.id === id && JSON.stringify(v.s) === JSON.stringify(s) ? v : { id, s }));
        },
        () => vivo && setFallo(id), // Se queda con la última lectura buena.
      );
    };
    leer();
    const reloj = setInterval(leer, RELEER_MS);
    return () => {
      vivo = false;
      clearInterval(reloj);
    };
  }, [id, firma]);
  const hay = leida !== null && leida.id === id;
  return { s: hay ? leida.s : SESION_VACIA, falla: !hay && fallo !== null && fallo === id };
}

function useAhora(): number {
  const [ahora, setAhora] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const reloj = setInterval(() => setAhora(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(reloj);
  }, []);
  return ahora;
}

export const PanelMision = memo(function PanelMision({ lider, workers, hilos, carpeta, slugs, alCerrar, alAbrirHilo, acoplado = false }: PropsMision) {
  useIdioma();
  const angosto = useAngosto();
  const ahora = useAhora();
  const [vista, setVista] = useState<Vista>("mision");
  const { uso } = useUso();
  const [contextoAbierto, setContextoAbierto] = useState(() => leerContextoAbierto());
  const contextoId = useId();
  useEffect(() => guardarContextoAbierto(contextoAbierto), [contextoAbierto]);
  // El enlace desde el chat abre la sección y su pestaña Sesiones despliega el subagente.
  const pedido = usePedidoSub();
  useEffect(() => {
    if (!pedido || pedido.sid !== lider?.id) return;
    setVista("mision");
    setContextoAbierto(true);
  }, [pedido?.n, lider?.id]);

  // La captura de Misión también puede mostrar el mismo líder entre tandas.
  const capturaReposo = MODO.captura === "mision" && (MODO.variante === "quieto" || MODO.variante === "vacio");
  const corridas = useMemo(() => (lider && !capturaReposo ? hilos.filter((h) => h.jefe_id === lider.id) : []), [hilos, lider?.id, capturaReposo]);
  const firma = corridas.map((h) => `${h.id}:${h.estado}`).join(",");
  const { s: sesion, falla: sinBitacora } = useSesion(lider?.id ?? null, firma);
  const maquinas = useMaquinas();
  const tablero = useTableroVivo(true);
  const { suyas: preguntas, otras } = useMemo(
    () => preguntasDeMision(lider ? tablero.datos : null, { sesion, corridas, slugs, desde: inicioMision(sesion, ahora), maquina: lider?.maquina }),
    [tablero.datos, sesion, corridas, slugs, lider?.id, ahora],
  );
  const mision = useMemo(
    () => (lider ? armarMision({ sesion, nombreLider: lider.nombre || t("lider.sesionJefe"), hilos: corridas, todos: hilos, preguntas: preguntas.map((p) => ({ id: String(p.id), texto: titulo(p) })), maquina: lider.maquina, ahora, actividad: lider.actividad }) : null),
    [sesion, corridas, hilos, preguntas, lider?.id, lider?.nombre, lider?.actividad, lider?.maquina, ahora],
  );
  /** La carpeta del tablero que abre «Más preguntas»: la de las que quedaron afuera, o todas si son de varios proyectos. */
  const [deQuien, setDeQuien] = useState<string | null>(null);
  const cupo = lineaCupo(uso, ahora);

  const sub = vista !== "mision";
  return (
    <aside className="cs ms" aria-label={t("mision.titulo")} data-acoplado={acoplado ? "" : undefined}>
      {acoplado ? null : (
        <header className="cp-cab">
          <button type="button" className="lado" aria-label={angosto ? t("comun.aLista") : t("mision.ocultar")} data-tip={angosto ? t("comun.aLista") : t("mision.ocultar")} onClick={alCerrar}>
            {angosto ? <ArrowLeft size={18} strokeWidth={1.8} /> : <PanelRightClose size={16} strokeWidth={1.8} />}
          </button>
          <b>{t("mision.titulo")}</b>
        </header>
      )}
      {sub ? (
        <div className="ms-sub">
          <button type="button" className="ms-volver" onClick={() => setVista("mision")}>
            <ArrowLeft size={14} strokeWidth={2} aria-hidden />
            {t("mision.volver")}
          </button>
          {vista === "cupo" ? (
            <PanelCupo />
          ) : (
            <PanelTablero carpeta={deQuien ?? carpeta} slugs={slugs} datos={tablero.datos} error={tablero.error} alCambiar={tablero.releer} />
          )}
        </div>
      ) : (
        <>
          <div className="ms-cuerpo">
            {!lider || !mision ? (
              <p className="ms-vacio">{t("mision.sinLider")}</p>
            ) : (
              <Contenido
                bitacoraEn={sinBitacora && lider.maquina ? nombreMaquina(maquinas, lider.maquina) : null}
                key={lider.id}
                lider={lider}
                mision={mision}
                preguntas={preguntas}
                otras={otras}
                releerTablero={tablero.releer}
                errorTablero={tablero.error}
                ahora={ahora}
                contexto={
                  <section className="ms-contexto" aria-label={t("mision.contexto")}>
                    <button type="button" className="ms-contexto-abrir" aria-expanded={contextoAbierto} aria-controls={contextoId} onClick={() => setContextoAbierto((v) => !v)}>
                      {t("mision.contexto")}
                      <ChevronDown size={14} strokeWidth={2} aria-hidden />
                    </button>
                    <div id={contextoId} hidden={!contextoAbierto}>
                      <PanelContexto enMision lider={lider} workers={capturaReposo ? [] : workers} alCerrar={alCerrar} alAbrirHilo={alAbrirHilo} />
                    </div>
                  </section>
                }
                alAbrirHilo={alAbrirHilo}
                alVerTablero={(p) => {
                  setDeQuien(p ? (slugs[p] ?? p) : null);
                  setVista("tablero");
                }}
              />
            )}
          </div>
          {/* A la vista el anillo, la cifra y de qué ventana es; la frase entera, en el ⓘ. */}
          <div className="ms-cupo-fila">
            <button type="button" className="ms-cupo" data-alto={cupo?.alto ? "" : undefined} onClick={() => setVista("cupo")}>
              <Anillo fraccion={cupo ? cupo.pct / 100 : null}>{cupo ? t("mision.cupo.pct", { pct: cupo.pct }) : null}</Anillo>
              {cupo?.alto ? <TriangleAlert size={14} strokeWidth={2} aria-hidden /> : null}
              <span>{!cupo ? t("mision.cupo.sinDato") : t(cupo.ventana === "7d" ? "mision.cupo.semanaCorta" : "mision.cupo.cincoCorta")}</span>
              {cupo?.otra ? <span className="ms-cupo-otra">{t("mision.cupo.otra", { nombre: cupo.otra.nombre, pct: cupo.otra.libre })}</span> : null}
            </button>
            {cupo ? <Info>{t(cupo.ventana === "7d" ? "mision.cupo.semana" : "mision.cupo.cinco", { pct: cupo.pct })}</Info> : null}
          </div>
        </>
      )}
    </aside>
  );
});

/**
 * «Misión» plegada en la tira: las preguntas que esperan y lo que está corriendo, con las mismas cuentas que el panel abierto. Cada una con su
 * ícono, su número y sus palabras (tooltip y lector de pantalla). Sin nada, no dibuja.
 */
export function IndicadorMision({ lider, hilos, slugs }: Pick<PropsMision, "lider" | "hilos" | "slugs">) {
  useIdioma();
  const ahora = useAhora();
  const corridas = useMemo(() => (lider ? hilos.filter((h) => h.jefe_id === lider.id) : []), [hilos, lider?.id]);
  const firma = corridas.map((h) => `${h.id}:${h.estado}`).join(",");
  const { s: sesion } = useSesion(lider?.id ?? null, firma);
  const tablero = useTableroVivo(true);
  const preguntas = useMemo(
    () => preguntasDeMision(lider ? tablero.datos : null, { sesion, corridas, slugs, desde: inicioMision(sesion, ahora), maquina: lider?.maquina }).suyas.length,
    [tablero.datos, sesion, corridas, slugs, lider?.id, ahora],
  );
  if (!lider) return null;
  // El permiso o la pregunta que el líder tiene abiertos en su chat también son algo que espera.
  const esperan = preguntas + (lider.pide || lider.espera?.motivo === "pide" ? 1 : 0);
  const marcha = corridas.filter(estaEnMarcha).length;
  const corre = marcha > 0 || lider.ocupado;
  if (!esperan && !corre) return null;
  const textoEsperan = t(esperan === 1 ? "mision.pasos.espera" : "mision.pasos.esperan", { n: esperan });
  const textoCorre = marcha ? t("mision.pasos.marcha", { n: marcha }) : t("mision.lider.trabajando");
  return (
    <span className="ms-tira">
      {esperan ? (
        <span className="ms-tira-dato" data-s="espera" role="img" aria-label={textoEsperan} data-tip={textoEsperan}>
          <CircleHelp size={14} strokeWidth={2.2} aria-hidden />
          {esperan}
        </span>
      ) : null}
      {corre ? (
        <span className="ms-tira-dato" data-s="marcha" role="img" aria-label={textoCorre} data-tip={textoCorre}>
          <LoaderCircle size={14} strokeWidth={2.2} aria-hidden />
          {marcha || null}
        </span>
      ) : null}
    </span>
  );
}

// --- El medio -----------------------------------------------------------------------------------------------------------------------------------

/** Una duración o un cuánto hace, con las palabras del idioma. */
function escribirTramo(x: Tramo): string {
  if (x.d > 0) return t("mision.t.d", { n: x.d });
  if (x.h > 0) return x.m > 0 ? t("mision.t.hm", { h: x.h, m: x.m }) : t("mision.t.h", { h: x.h });
  return x.m > 0 ? t("mision.t.min", { n: x.m }) : t("mision.t.menos");
}
const escribirHace = (x: Tramo): string => (x.d + x.h + x.m === 0 ? t("mision.haceAhora") : t("mision.hace", { t: escribirTramo(x) }));

/** «1 pregunta», «2 permisos», «3 cosas»: de una sola clase, su nombre; de varias, «cosas». */
function escribirEspera(e: Espera): string {
  const clases = [
    ["pregunta", e.preguntas],
    ["permiso", e.permisos],
    ["plan", e.planes],
  ] as const;
  const con = clases.filter(([, n]) => n > 0);
  const total = totalEspera(e);
  if (con.length === 1 && e.otros === 0) {
    const [clave, n] = con[0]!;
    return t(n === 1 ? `mision.que.${clave}` : clave === "plan" ? "mision.que.planes" : `mision.que.${clave}s`, { n });
  }
  return t(total === 1 ? "mision.que.cosa" : "mision.que.cosas", { n: total });
}

const ICONO_ESTADO = { espera: Hand, trabajando: LoaderCircle, termino: CircleCheck, fallo: CircleAlert, reposo: Moon } as const;

function textoEstado(e: EstadoMision): string {
  switch (e.tipo) {
    case "espera":
      return t("mision.estado.espera", { que: escribirEspera(e.espera) });
    case "trabajando":
      return t("mision.estado.trabajando", { t: escribirTramo(e.hace) });
    case "termino":
      return t("mision.estado.termino", { t: escribirHace(e.hace) });
    case "fallo":
      return t("mision.estado.fallo", { motivo: e.motivo });
    default:
      return t("mision.estado.reposo");
  }
}

/** La franja de estado: qué pasa en el chat y, si el motor lo informa, cómo está el caché. Con palabra e ícono: nunca sólo el color. */
function Franja({ estado, cache }: { estado: EstadoMision; cache: EstadoCache | null }) {
  const Icono = ICONO_ESTADO[estado.tipo];
  return (
    <section className="ms-franja isla" data-s={estado.tipo} aria-label={t("mision.titulo")}>
      <Icono className="ms-franja-icono" size={18} strokeWidth={2} aria-hidden />
      <div className="ms-franja-texto" role="status">
        <p className="ms-franja-estado">{textoEstado(estado)}</p>
        {cache ? (
          <p className="ms-franja-cache">
            <Zap size={12} strokeWidth={2} aria-hidden />
            {cache.tipo === "tibia" ? t("mision.cache.tibia", { t: escribirTramo(cache.queda) }) : t("mision.cache.fria")}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** Lleva al lugar del chat donde se contesta (la tarjeta del permiso, del plan o de las preguntas) y le da el foco; sin tarjeta, a la caja. */
function irAlChat(): void {
  const tarjeta = document.querySelector<HTMLElement>(".caja-zona .pide");
  const destino = tarjeta?.querySelector<HTMLElement>("button:not(:disabled)") ?? tarjeta ?? document.querySelector<HTMLElement>(".caja-zona textarea, .caja textarea");
  if (!destino) return;
  if (!destino.hasAttribute("tabindex") && !/^(BUTTON|TEXTAREA|INPUT|A)$/.test(destino.tagName)) destino.tabIndex = -1;
  destino.scrollIntoView({ block: "nearest", behavior: "smooth" });
  destino.focus({ preventScroll: true });
}

/** Cuántas imágenes lleva el chat; se relee cuando el líder hizo algo nuevo. */
function useImagenes(sid: string, actividad: number, fines: number): ImagenChat[] {
  const [leidas, setLeidas] = useState<{ sid: string; lista: ImagenChat[] } | null>(null);
  useEffect(() => {
    let vivo = true;
    fuente.liderConversacion(sid, null).then(
      (r) => {
        if (!vivo) return;
        const lista = imagenesDelChat(r.mensajes);
        setLeidas((v) => (v && v.sid === sid && mismasImagenes(v.lista, lista) ? v : { sid, lista }));
      },
      () => {}, // Sin transcript legible, sin miniaturas: el resto del panel sigue igual.
    );
    return () => {
      vivo = false;
    };
  }, [sid, actividad, fines]);
  return leidas && leidas.sid === sid ? leidas.lista : [];
}

function Contenido({
  bitacoraEn,
  lider,
  mision,
  preguntas,
  otras,
  releerTablero,
  errorTablero,
  ahora,
  contexto,
  alAbrirHilo,
  alVerTablero,
}: {
  /** El nombre de la otra máquina cuando su bitácora no se pudo leer. */
  bitacoraEn: string | null;
  lider: Lider;
  mision: Mision;
  preguntas: ItemTablero[];
  /** Las que ya estaban en el tablero: sólo se cuentan. */
  otras: ItemTablero[];
  releerTablero: () => void;
  errorTablero: string | null;
  ahora: number;
  contexto: ReactNode;
  alAbrirHilo: (id: string) => void;
  alVerTablero: (proyecto: string) => void;
}) {
  const { tareas } = mision;
  const vivo = useSyncExternalStore(
    (f) => suscribir(lider.id, f),
    () => enCurso(lider.id),
  );
  const [ocupados, setOcupados] = useState<ReadonlySet<ItemId>>(new Set());
  const [contestadas, setContestadas] = useState<readonly Contestada[]>([]);
  const [falla, setFalla] = useState<string | null>(null);
  const [verHechas, setVerHechas] = useState(false);
  const [verWorkers, setVerWorkers] = useState(false);
  const [visor, setVisor] = useState<number | null>(null);
  const idTareas = useId();
  const idWorkers = useId();
  const idImagenes = useId();
  const idTurno = useId();
  const idListaWorkers = useId();
  const idListaHechas = useId();

  const tocarPregunta = async (id: ItemId, accion: () => Promise<void>, despues: () => void) => {
    if (ocupados.has(id)) return;
    setOcupados((s) => new Set(s).add(id));
    setFalla(null);
    try {
      await accion();
      despues();
      releerTablero();
    } catch (e) {
      setFalla(t("ptab.error.accion", { motivo: mensaje(e) }));
    } finally {
      setOcupados((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
  };
  const contestar = (item: ItemTablero, opcion: string, texto: string) =>
    tocarPregunta(
      item.id,
      () => fuenteTablero.responder(item.id, { tipo: "pregunta", opcion }),
      () => setContestadas((l) => [...l.filter((c) => c.item.id !== item.id), { item, texto }]),
    );
  const cambiar = (item: ItemTablero) =>
    tocarPregunta(
      item.id,
      () => fuenteTablero.responder(item.id, null),
      () => setContestadas((l) => l.filter((c) => c.item.id !== item.id)),
    );

  // --- Tu turno: lo que hay que contestar en el chat y las preguntas del tablero ---
  const abiertas = preguntas.filter((p) => !contestadas.some((c) => c.item.id === p.id));
  // Lo que no sale como tarjeta: lo suyo que no entra y lo que ya estaba en el tablero.
  const afuera = [...abiertas.slice(PREGUNTAS), ...otras.filter((p) => !contestadas.some((c) => c.item.id === p.id))];
  const delChat = useMemo(() => pendientesDelChat(vivo.pide), [vivo.pide]);
  // Un líder de terminal dice que pide algo y no se sabe qué: se cuenta una cosa y se lleva a su ventana.
  const sinDetalle = !!(lider.pide || lider.espera?.motivo === "pide") && delChat.length === 0;
  const espera = contarEspera(delChat, abiertas.length, sinDetalle);
  const hayTurno = totalEspera(espera) > 0 || contestadas.length > 0;

  // --- La franja ---
  const marcha = mision.marcha;
  const falloTexto =
    lider.caido ? (lider.motivo?.trim() || t(lider.caido === "murio" ? "mision.fallo.murio" : "mision.fallo.cerro")) : vivo.fin?.estado === "error" ? (vivo.avisos.flatMap((a) => (a.clase === "error" || a.clase === "salio" ? [a.texto ?? ""] : [])).find(Boolean) ?? t("mision.fallo.turno")) : null;
  const estado = estadoMision({ fallo: falloTexto, espera, ocupado: lider.ocupado, marcha, desde: vivo.desde, actividad: lider.actividad, ahora });
  const cache = lider.caido ? null : estadoCache({ modelo: lider.modelo, vence: lider.cache_vence, ahora });

  // --- Imágenes ---
  const todas = [...useImagenes(lider.id, lider.actividad, vivo.fines), ...imagenesDelChat(vivo.tanda)];
  const total = imagenesDelChat([{ imagenes: todas }]);
  const minis = miniaturasDe(total);

  const hechasVisibles = verHechas ? tareas.lista.filter((x) => x.estado === "hecha") : tareas.lista.filter((x) => x.estado === "hecha").slice(0, TOPE_HECHO);
  const pendientes = tareas.lista.filter((x) => x.estado !== "hecha");
  const hechasTodas = tareas.lista.filter((x) => x.estado === "hecha").length;
  const objetivo = mision.objetivo && mision.objetivo !== (lider.nombre || t("lider.sesionJefe")) ? mision.objetivo : null;

  return (
    <>
      <Franja estado={estado} cache={cache} />

      {bitacoraEn ? (
        <p className="ms-aviso" role="status">
          {t("mision.bitacoraEn", { maquina: bitacoraEn })}
        </p>
      ) : null}
      {errorTablero ? (
        <p className="ms-aviso" role="status">
          {t("ptab.errorLeer", { motivo: errorTablero })}
        </p>
      ) : null}
      {falla ? (
        <p className="ms-aviso" role="alert">
          {falla}
        </p>
      ) : null}

      {/* Las secciones 2 a 5 comparten una sola superficie: la del panel, con aire entre ellas. */}
      <div className="ms-hoja">
        {hayTurno ? (
          <section className="ms-sec" aria-labelledby={idTurno}>
            <h4 id={idTurno}>{t("mision.turno")}</h4>
            {delChat.length || sinDetalle ? (
              <div className="ms-turno isla">
                <ul className="ms-turno-lista">
                  {delChat.slice(0, 3).map((x) => (
                    <li key={x.clave}>
                      {x.tipo === "pregunta" ? <CircleHelp size={14} strokeWidth={2} aria-hidden /> : <ShieldQuestion size={14} strokeWidth={2} aria-hidden />}
                      <span>
                        {x.tipo === "pregunta"
                          ? (x.texto ?? t("mision.que.pregunta", { n: 1 }))
                          : x.tipo === "plan"
                            ? x.texto
                              ? t("mision.turno.plan", { que: x.texto })
                              : t("mision.turno.planSolo")
                            : t("mision.turno.permiso", { que: x.texto ?? "?" })}
                      </span>
                    </li>
                  ))}
                  {sinDetalle ? (
                    <li>
                      <CircleHelp size={14} strokeWidth={2} aria-hidden />
                      <span>{t("mision.turno.abierto")}</span>
                    </li>
                  ) : null}
                  {delChat.length > 3 ? <li className="ms-turno-mas">{t("mision.turno.mas", { n: delChat.length - 3 })}</li> : null}
                </ul>
                <button type="button" className="capsula ms-responder" onClick={irAlChat}>
                  {t("mision.turno.responder")}
                </button>
              </div>
            ) : null}
            <ol className="ms-preguntas">
              {abiertas.slice(0, PREGUNTAS).map((p) => (
                <Pregunta key={String(p.id)} p={p} ocupado={ocupados.has(p.id)} alContestar={contestar} />
              ))}
              {contestadas.map((c) => (
                <li key={`c${c.item.id}`} className="ms-pregunta isla">
                  <div className="ms-carta-cab">
                    <p className="ms-tit">
                      <Check size={14} strokeWidth={2.2} aria-hidden /> {titulo(c.item)}: {c.texto}
                    </p>
                    <button type="button" className="ms-link" disabled={ocupados.has(c.item.id)} onClick={() => void cambiar(c.item)}>
                      {t("mision.cambiar")}
                    </button>
                  </div>
                  <p className="ms-meta">{t("mision.contestada")}</p>
                </li>
              ))}
            </ol>
            {afuera.length ? (
              <button type="button" className="ms-link ms-mas" onClick={() => alVerTablero(new Set(afuera.map((p) => p.proyecto.trim())).size > 1 ? TODOS : afuera[0]!.proyecto.trim())}>
                {t("mision.masPreguntas", { n: afuera.length })}
              </button>
            ) : null}
          </section>
        ) : null}

        {tareas.total > 0 ? (
          <section className="ms-sec" aria-labelledby={idTareas}>
            <h4 id={idTareas}>{t("mision.tareas", { hechas: tareas.hechas, total: tareas.total })}</h4>
            {objetivo ? (
              <p className="ms-objetivo" data-viejo={mision.viejoDesde !== null ? "" : undefined}>
                <Recortable texto={objetivo} />
              </p>
            ) : null}
            <div className="ms-barra" data-continua={tareas.total > TOPE_PUNTOS ? "" : undefined} role="img" aria-label={t("mision.tareas.aria", { hechas: tareas.hechas, esperan: tareas.esperan, faltan: tareas.faltan, total: tareas.total })}>
              {tareas.total > TOPE_PUNTOS
                ? (["hecho", "espera", "falta"] as const).map((s) => {
                    const n = tareas.segmentos.filter((x) => x === s).length;
                    return n ? <i key={s} data-s={s} style={{ flexGrow: n }} /> : null;
                  })
                : tareas.segmentos.map((s, i) => <i key={i} data-s={s} />)}
            </div>
            <p className="ms-leyenda">
              <span data-s="hecho">
                <Check size={13} strokeWidth={2.4} aria-hidden />
                {t(tareas.hechas === 1 ? "mision.tareas.hecha" : "mision.tareas.hechas", { n: tareas.hechas })}
              </span>
              {tareas.esperan ? (
                <span data-s="espera">
                  <Hand size={13} strokeWidth={2} aria-hidden />
                  {t(tareas.esperan === 1 ? "mision.tareas.espera" : "mision.tareas.esperan", { n: tareas.esperan })}
                </span>
              ) : null}
              {tareas.faltan ? (
                <span data-s="falta">
                  <Circle size={13} strokeWidth={2} aria-hidden />
                  {t(tareas.faltan === 1 ? "mision.tareas.falta" : "mision.tareas.faltan", { n: tareas.faltan })}
                </span>
              ) : null}
            </p>
            <ul className="ms-tareas" id={idListaHechas}>
              {pendientes.map((x) => (
                <FilaTarea key={x.clave} x={x} ahora={ahora} alAbrirHilo={alAbrirHilo} />
              ))}
              {hechasVisibles.map((x) => (
                <FilaTarea key={x.clave} x={x} ahora={ahora} alAbrirHilo={alAbrirHilo} />
              ))}
            </ul>
            {hechasTodas > TOPE_HECHO ? (
              <button type="button" className="ms-link ms-plegar" aria-expanded={verHechas} aria-controls={idListaHechas} onClick={() => setVerHechas((v) => !v)}>
                {verHechas ? t("mision.verMenos") : t("mision.tareas.mas", { n: hechasTodas - TOPE_HECHO })}
                <ChevronDown size={13} strokeWidth={2} aria-hidden />
              </button>
            ) : null}
          </section>
        ) : null}

        {marcha.length + mision.terminados > 0 ? (
          <section className="ms-sec" aria-labelledby={idWorkers}>
            <h4 id={idWorkers}>{t("mision.workers")}</h4>
            <button type="button" className="ms-workers" disabled={marcha.length === 0} aria-expanded={marcha.length ? verWorkers : undefined} aria-controls={idListaWorkers} onClick={() => setVerWorkers((v) => !v)}>
              {marcha.length ? (
                <span data-s="marcha">
                  <LoaderCircle size={14} strokeWidth={2} aria-hidden />
                  {t("mision.workers.corriendo", { n: marcha.length })}
                </span>
              ) : null}
              {marcha.length && mision.terminados ? <span aria-hidden="true">·</span> : null}
              {mision.terminados ? (
                <span data-s="hecho">
                  <Check size={14} strokeWidth={2.2} aria-hidden />
                  {t(mision.terminados === 1 ? "mision.workers.terminado" : "mision.workers.terminados", { n: mision.terminados })}
                </span>
              ) : null}
              {marcha.length ? <ChevronDown className="ms-workers-flecha" size={14} strokeWidth={2} aria-hidden /> : null}
            </button>
            <ul id={idListaWorkers} className="ms-lista-workers" hidden={!verWorkers || marcha.length === 0}>
              {marcha.map((m) => (
                <WorkerEnMarcha key={m.h.id} m={m} ahora={ahora} alAbrir={() => alAbrirHilo(m.h.id)} />
              ))}
            </ul>
          </section>
        ) : null}

        {minis.length > 0 ? (
          <section className="ms-sec" aria-labelledby={idImagenes}>
            <h4 id={idImagenes}>{t("mision.imagenes")}</h4>
            <div className="ms-minis">
              {minis.map((img, k) => (
                <button key={k} type="button" className="ms-mini" aria-label={t("adjunto.ver")} data-tip={t("adjunto.ver")} onClick={() => setVisor(k)}>
                  <img src={urlDe(img)} alt="" loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
            <div className="ms-imagenes-pie">
              <span>{t(total.length === 1 ? "mision.imagenes.una" : "mision.imagenes.varias", { n: total.length })}</span>
              {lider.cwd ? (
                <button type="button" className="capsula" onClick={() => void fuente.carpetaAbrir(lider.cwd!).catch(() => {})}>
                  <FolderOpen size={14} strokeWidth={2} aria-hidden />
                  {t("mision.imagenes.carpeta")}
                </button>
              ) : null}
            </div>
            {visor !== null && minis[visor] ? <Visor img={minis[visor]} alCerrar={() => setVisor(null)} /> : null}
          </section>
        ) : null}
      </div>

      {contexto}
    </>
  );
}

const titulo = (i: ItemTablero): string => i.tituloSimple.trim() || i.titulo;

/** Un texto a lo sumo en dos renglones (la pista de una pregunta, en uno): entero en el tooltip o al tocarlo. */
function Recortable({ texto }: { texto: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [todo, setTodo] = useState(false);
  const [cortado, setCortado] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || todo) return;
    const medir = () => setCortado(el.scrollHeight > el.clientHeight + 1);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [texto, todo]);
  // Siempre adentro del `Tooltip` (envolverlo sólo al cortar lo remontaría); sin texto no hay burbuja.
  return (
    <Tooltip texto={cortado && !todo ? texto : null}>
      <button ref={ref} type="button" className="ms-recorte" aria-expanded={cortado || todo ? todo : undefined} onClick={() => setTodo((v) => !v)}>
        {texto}
      </button>
    </Tooltip>
  );
}

const MARCHA = {
  trabajando: { icono: LoaderCircle, clave: null },
  colgado: { icono: TriangleAlert, clave: "mision.worker.colgado" },
  cola: { icono: Hourglass, clave: "mision.worker.cola" },
  frenado: { icono: CircleSlash, clave: "mision.worker.frenado" },
} as const;

/** Un worker corriendo: su nombre, su marca de modelo (logo, nombre, barritas) y desde cuándo. */
function WorkerEnMarcha({ m, ahora, alAbrir }: { m: Marcha; ahora: number; alAbrir: () => void }) {
  const { h } = m;
  const e = MARCHA[m.estado];
  const Icono = e.icono;
  const nombre = h.titulo || h.tarea || t("comun.arrancando");
  const meta = [
    e.clave ? t(e.clave) : null,
    m.estado !== "cola" && h.inicio ? escribirTramo(tramo(ahora - h.inicio)) : null,
    h.commits ? t(h.commits === 1 ? "mision.worker.commit" : "mision.worker.commits", { n: h.commits }) : null,
  ].filter(Boolean);
  return (
    <li>
      <Tooltip texto={nombre}>
        <button type="button" className="ms-worker isla" data-s={m.estado} onClick={alAbrir}>
          <Icono size={14} strokeWidth={2} aria-hidden />
          <span className="ms-worker-texto">
            <span className="ms-tit">{nombre}</span>
            <span className="ms-meta">
              <MarcaModelo modelo={h.modelo} effort={h.effort} tam="compacto" />
              {meta.length ? <span>{meta.join(" · ")}</span> : null}
            </span>
          </span>
        </button>
      </Tooltip>
    </li>
  );
}

function Pregunta({ p, ocupado, alContestar }: { p: ItemTablero; ocupado: boolean; alContestar: (i: ItemTablero, opcion: string, texto: string) => void }) {
  const ops = opcionesDe(p);
  return (
    <li className="ms-pregunta isla" data-s="espera">
      <p className="ms-tit">
        <CircleHelp size={14} strokeWidth={2} aria-hidden />
        <Recortable texto={titulo(p)} />
      </p>
      {p.contexto.trim() ? (
        <p className="ms-meta">
          <Recortable texto={p.contexto.trim()} />
        </p>
      ) : null}
      {ops.length ? (
        <div className="ms-ops" role="group" aria-label={titulo(p)}>
          {ops.map((o) => (
            <button key={o.id} type="button" className="capsula ms-op" data-sugerida={o.sugerida ? "" : undefined} disabled={ocupado} onClick={() => alContestar(p, o.id, o.texto)}>
              {o.texto}
              {o.sugerida ? <small>{t("ptab.sugerida")}</small> : null}
            </button>
          ))}
        </div>
      ) : (
        <p className="ms-meta">{t("ptab.sinBotones")}</p>
      )}
    </li>
  );
}

const ICONO_TAREA = { espera: Hand, falta: Circle, hecha: Check } as const;

/**
 * Una tarea: su ícono y su palabra (Te espera, Falta, Hecha; la palabra sólo para el lector de pantalla y el ícono a la vista), su texto y,
 * en las hechas, la marca de cuándo («integrada 20:40»). Lo integrado con su worker a mano se puede ver y deshacer.
 */
function FilaTarea({ x, ahora, alAbrirHilo }: { x: Tarea; ahora: number; alAbrirHilo: (id: string) => void }) {
  const [fase, setFase] = useState<"reposo" | "armado" | "yendo">("reposo");
  const [error, setError] = useState<string | null>(null);
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (reloj.current && clearTimeout(reloj.current)), []);
  const armadoEn = useRef(0);
  const h = x.hecho;
  // Deshacer crea un revert: el primer toque lo arma (la palabra cambia) y el segundo lo hace; a los pocos segundos se desarma solo.
  const deshacer = async (detalle: number) => {
    if (!h?.h || fase === "yendo") return;
    const toque = toqueDeshacer(fase === "armado" ? armadoEn.current : null, Date.now(), detalle);
    if (toque === "nada") return;
    if (reloj.current) clearTimeout(reloj.current);
    if (toque === "armar") {
      armadoEn.current = Date.now();
      setFase("armado");
      reloj.current = setTimeout(() => setFase("reposo"), ARMADO_MS);
      return;
    }
    setFase("yendo");
    setError(null);
    try {
      await fuentePaneles.rama("revertir", h.h);
    } catch (e) {
      setError(mensaje(e));
    }
    setFase("reposo");
  };
  const Icono = ICONO_TAREA[x.estado];
  const marca = x.estado === "hecha" && x.cuando ? t(x.integrada ? "mision.tarea.marcaIntegrada" : "mision.tarea.marcaHecha", { t: cuando(x.cuando, ahora) }) : null;
  return (
    <li className="ms-tarea" data-s={x.estado}>
      <Icono size={15} strokeWidth={x.estado === "hecha" ? 2.4 : 2} aria-hidden />
      <div className="ms-tarea-cuerpo">
        <p className="ms-tit">
          <span className="ms-solo-lector">{t(`mision.tarea.${x.estado}`)}: </span>
          {x.texto}
        </p>
        {h?.acciones.length || error ? (
          <p className="ms-tarea-acciones">
            {h?.acciones.includes("ver") && h.h ? (
              <button type="button" className="ms-link" aria-label={t("mision.verDe", { titulo: x.texto })} onClick={() => alAbrirHilo(h.h!.id)}>
                {t("mision.ver")}
              </button>
            ) : null}
            {h?.acciones.includes("deshacer") ? (
              <button type="button" className="ms-link" data-armado={fase === "armado" ? "" : undefined} disabled={fase === "yendo"} onClick={(e) => void deshacer(e.detail)}>
                {t(fase === "armado" ? "mision.deshacerOtra" : fase === "yendo" ? "mision.deshaciendo" : "mision.deshacer")}
              </button>
            ) : null}
            {error ? (
              <span className="ms-aviso" role="alert">
                {error}
              </span>
            ) : null}
          </p>
        ) : null}
      </div>
      {marca ? <span className="ms-meta ms-marca">{marca}</span> : null}
    </li>
  );
}
