// El panel «Misión»: resumen del líder, actividad y preguntas, Contexto en la misma columna y una línea de cupo al pie.
// El armado es puro (mision-logica.ts); la bitácora llega por datos/sesion.ts.
import { memo, useEffect, useLayoutEffect, useMemo, useId, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, CircleCheck, CircleHelp, ChevronDown, Crown, GitMerge, LoaderCircle, PanelRightClose, CircleDashed, Check, TriangleAlert, Hourglass, CircleSlash } from "lucide-react";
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
import { modeloDe, nombreModelo } from "../hilo/opciones";
import { useAngosto } from "../angosto";
import { cuando, duracion } from "../tiempo";
import { PanelTablero } from "./PanelTablero";
import { TODOS } from "./panel-tablero-logica";
import { mensaje } from "../puente";
import { MODO } from "../modo";
import { usePedidoSub } from "./contexto-pedido";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { armarMision, estaEnMarcha, guardarContextoAbierto, inicioMision, leerContextoAbierto, lineaCupo, preguntasDeMision, toqueDeshacer, TOPE_HECHO, TOPE_PUNTOS, type Hecho, type Marcha, type Mision } from "./mision-logica";
import { opcionesDe } from "./panel-tablero-logica";
import { PanelContexto } from "./PanelContexto";
import "./panel-mision.css";

/** Cada cuánto se relee la bitácora y se repinta lo que dice «hace N min». */
const RELEER_MS = 8000;
/** Cuánto queda pedido el segundo toque de «Deshacer». */
const ARMADO_MS = 5000;
/** Cuántas preguntas se ven a la vez: el resto está en el tablero del proyecto. */
const PREGUNTAS = 2;
const modeloCorto = (m: string | null | undefined) => (m ? nombreModelo(modeloDe(m) ?? m) : "");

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
  const capturaReposo = MODO.captura === "mision" && MODO.variante === "quieto";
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
    () => (lider ? armarMision({ sesion, nombreLider: lider.nombre || t("lider.sesionJefe"), hilos: corridas, todos: hilos, preguntas: preguntas.length, ahora, actividad: lider.actividad }) : null),
    [sesion, corridas, hilos, preguntas.length, lider?.id, lider?.nombre, lider?.actividad, ahora],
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
  const { pasos } = mision;
  const [todoHecho, setTodoHecho] = useState(false);
  const [ocupados, setOcupados] = useState<ReadonlySet<ItemId>>(new Set());
  const [contestadas, setContestadas] = useState<readonly Contestada[]>([]);
  const [falla, setFalla] = useState<string | null>(null);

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

  const abiertas = preguntas.filter((p) => !contestadas.some((c) => c.item.id === p.id));
  // Lo que no sale como tarjeta: lo suyo que no entra y lo que ya estaba en el tablero.
  const afuera = [...abiertas.slice(PREGUNTAS), ...otras.filter((p) => !contestadas.some((c) => c.item.id === p.id))];
  const hayCamino = mision.marcha.length + abiertas.length + contestadas.length > 0;
  const resumenBreve = !hayCamino;
  const espera = !!(lider.pide || lider.espera);
  const modelo = lider.titulo || modeloCorto(lider.modelo);
  const hace = lider.creado ? duracion(Math.max(0, ahora - lider.creado)) : "";

  const objetivo = (
    <section className="ms-mision" aria-label={t("mision.objetivo")}>
      <h3 data-viejo={mision.viejoDesde !== null ? "" : undefined}>
        <Recortable texto={mision.objetivo} />
      </h3>
      {mision.viejoDesde !== null ? <p className="ms-viejo">{t("mision.objetivoViejo", { t: duracion(Math.max(0, ahora - mision.viejoDesde)) })}</p> : null}
      {pasos.total > 0 ? (
        <>
          <div className="ms-pasos" data-continua={pasos.total > TOPE_PUNTOS ? "" : undefined} role="img" aria-label={t("mision.pasos.aria", { hechas: pasos.hechas, marcha: pasos.enMarcha, esperan: pasos.esperan, faltan: pasos.faltan, total: pasos.total })}>
            {pasos.total > TOPE_PUNTOS
              ? (["hecho", "marcha", "espera", "falta"] as const).map((s) => {
                  const n = pasos.segmentos.filter((x) => x === s).length;
                  return n ? <i key={s} data-s={s} style={{ flexGrow: n }} /> : null;
                })
              : pasos.segmentos.map((s, i) => <i key={i} data-s={s} />)}
          </div>
          <p className="ms-cuentas">
            <span data-s="hecho">
              <Check size={13} strokeWidth={2.4} aria-hidden />
              {t(pasos.hechas === 1 ? "mision.pasos.hecha" : "mision.pasos.hechas", { n: pasos.hechas })}
            </span>
            {pasos.enMarcha ? (
              <span data-s="marcha">
                <LoaderCircle size={13} strokeWidth={2} aria-hidden />
                {t("mision.pasos.marcha", { n: pasos.enMarcha })}
              </span>
            ) : null}
            {pasos.esperan ? (
              <span data-s="espera">
                <CircleHelp size={13} strokeWidth={2} aria-hidden />
                {t(pasos.esperan === 1 ? "mision.pasos.espera" : "mision.pasos.esperan", { n: pasos.esperan })}
              </span>
            ) : null}
            <b>{t("mision.pasos.faltan", { n: pasos.faltan, total: pasos.total })}</b>
          </p>
        </>
      ) : null}
    </section>
  );

  const hecho = mision.hecho.length ? (
    <section className="ms-hecho" aria-label={t("mision.hecho")}>
      <h4>
        {t("mision.hecho")}
        <span>{mision.hecho.length}</span>
      </h4>
      <ul id="ms-hecho-lista">
        {(todoHecho ? mision.hecho : mision.hecho.slice(0, TOPE_HECHO)).map((x) => (
          <FilaHecho key={x.clave} x={x} ahora={ahora} alAbrirHilo={alAbrirHilo} />
        ))}
      </ul>
      {mision.hecho.length > TOPE_HECHO ? (
        <button type="button" className="ms-link" aria-expanded={todoHecho} aria-controls="ms-hecho-lista" onClick={() => setTodoHecho((v) => !v)}>
          {todoHecho ? t("mision.verMenos") : t("mision.verMas", { n: mision.hecho.length - TOPE_HECHO })}
        </button>
      ) : null}
    </section>
  ) : null;

  return (
    <>
      {resumenBreve ? <h3 className="ms-chat-titulo"><Recortable texto={lider.nombre || t("lider.sesionJefe")} /></h3> : null}
      <p className="ms-lider">
        <Crown size={15} strokeWidth={1.9} aria-hidden />
        <b>{lider.ocupado ? t("mision.lider.trabajando") : espera ? t("mision.lider.teEspera") : t("mision.lider.quieto")}</b>
        <span>{[modelo, lider.effort].filter(Boolean).join(" · ")}</span>
        {hace && !resumenBreve ? (
          <span className="ms-lider-hace" data-tip={t("mision.lider.sesion", { t: hace })}>
            {hace}
          </span>
        ) : null}
      </p>

      {resumenBreve ? null : objetivo}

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

      {hayCamino ? (
        <ol className="ms-camino">
          {mision.marcha.map((m) => (
            <WorkerEnMarcha key={m.h.id} m={m} modeloLider={modeloCorto(lider.modelo) || lider.titulo} ahora={ahora} alAbrir={() => alAbrirHilo(m.h.id)} />
          ))}
          {abiertas.slice(0, PREGUNTAS).map((p) => (
            <Pregunta key={String(p.id)} p={p} ocupado={ocupados.has(p.id)} alContestar={contestar} />
          ))}
          {contestadas.map((c) => (
            <Nodo key={`c${c.item.id}`} s="marcha" icono={<Check size={14} strokeWidth={2.2} aria-hidden />}>
              <div className="ms-carta">
                <div className="ms-carta-cab">
                  <p className="ms-tit">
                    {titulo(c.item)}: {c.texto}
                  </p>
                  <button type="button" className="ms-link" disabled={ocupados.has(c.item.id)} onClick={() => void cambiar(c.item)}>
                    {t("mision.cambiar")}
                  </button>
                </div>
                <p className="ms-meta">{t("mision.contestada")}</p>
              </div>
            </Nodo>
          ))}
        </ol>
      ) : (
        <p className="ms-vacio">{t(espera || afuera.length ? "mision.sinNada" : "mision.enReposo")}</p>
      )}
      {afuera.length ? (
        <button type="button" className="ms-link ms-mas" onClick={() => alVerTablero(new Set(afuera.map((p) => p.proyecto.trim())).size > 1 ? TODOS : afuera[0]!.proyecto.trim())}>
          {t("mision.masPreguntas", { n: afuera.length })}
        </button>
      ) : null}

      {resumenBreve ? null : hecho}
      {contexto}
      {resumenBreve && (mision.objetivo !== (lider.nombre || t("lider.sesionJefe")) || pasos.total > 0 || hecho) ? (
        <details className="ms-historial">
          <summary>{t("mision.detalle")}</summary>
          {objetivo}
          {hecho}
        </details>
      ) : null}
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

/** Un punto del camino: el ícono sobre la línea punteada y, al lado, su tarjeta. */
function Nodo({ s, icono, children }: { s: "marcha" | "espera" | "mal"; icono: ReactNode; children: ReactNode }) {
  return (
    <li className="ms-nodo" data-s={s}>
      <span className="ms-punto">{icono}</span>
      {children}
    </li>
  );
}

const MARCHA = {
  trabajando: { icono: LoaderCircle, s: "marcha", clave: null },
  colgado: { icono: TriangleAlert, s: "espera", clave: "mision.worker.colgado" },
  cola: { icono: Hourglass, s: "marcha", clave: "mision.worker.cola" },
  frenado: { icono: CircleSlash, s: "mal", clave: "mision.worker.frenado" },
} as const;

function WorkerEnMarcha({ m, modeloLider, ahora, alAbrir }: { m: Marcha; modeloLider: string; ahora: number; alAbrir: () => void }) {
  const { h } = m;
  const e = MARCHA[m.estado];
  const Icono = e.icono;
  const nombre = h.titulo || h.tarea || t("comun.arrancando");
  const modelo = modeloCorto(h.modelo);
  const meta = [
    modelo === modeloLider ? null : modelo, // El del líder ya está en el encabezado.
    e.clave ? t(e.clave) : null,
    m.estado !== "cola" && h.inicio ? duracion(Math.max(0, ahora - h.inicio)) : null,
    h.commits ? t(h.commits === 1 ? "mision.worker.commit" : "mision.worker.commits", { n: h.commits }) : null,
  ].filter(Boolean);
  return (
    <Nodo s={e.s} icono={<Icono size={14} strokeWidth={2} aria-hidden />}>
      <Tooltip texto={nombre}>
        <button type="button" className="ms-carta ms-carta-boton" onClick={alAbrir}>
          <span className="ms-tit">{nombre}</span>
          <span className="ms-meta">{meta.join(" · ")}</span>
        </button>
      </Tooltip>
    </Nodo>
  );
}

function Pregunta({ p, ocupado, alContestar }: { p: ItemTablero; ocupado: boolean; alContestar: (i: ItemTablero, opcion: string, texto: string) => void }) {
  const ops = opcionesDe(p);
  return (
    <Nodo s="espera" icono={<CircleHelp size={14} strokeWidth={2} aria-hidden />}>
      <div className="ms-carta ms-pregunta">
        <p className="ms-tit">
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
              <button key={o.id} type="button" className="ms-op" data-sugerida={o.sugerida ? "" : undefined} disabled={ocupado} onClick={() => alContestar(p, o.id, o.texto)}>
                {o.texto}
                {o.sugerida ? <small>{t("ptab.sugerida")}</small> : null}
              </button>
            ))}
          </div>
        ) : (
          <p className="ms-meta">{t("ptab.sinBotones")}</p>
        )}
      </div>
    </Nodo>
  );
}

function FilaHecho({ x, ahora, alAbrirHilo }: { x: Hecho; ahora: number; alAbrirHilo: (id: string) => void }) {
  const [fase, setFase] = useState<"reposo" | "armado" | "yendo">("reposo");
  const [error, setError] = useState<string | null>(null);
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (reloj.current && clearTimeout(reloj.current)), []);
  const armadoEn = useRef(0);
  // Deshacer crea un revert: el primer toque lo arma (la palabra cambia) y el segundo lo hace; a los pocos segundos se desarma solo.
  const deshacer = async (detalle: number) => {
    if (!x.h || fase === "yendo") return;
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
      await fuentePaneles.rama("revertir", x.h);
    } catch (e) {
      setError(mensaje(e));
    }
    setFase("reposo");
  };
  const Icono = x.tipo === "integrado" ? GitMerge : x.tipo === "publicado" ? CircleCheck : CircleDashed;
  // En la última hora, cuántos minutos hace; antes, la hora o el día.
  const min = x.cuando ? Math.max(0, Math.round((ahora - x.cuando) / 60)) : null;
  const hace = min === null ? null : min < 60 ? t("tiempo.haceM", { n: Math.max(1, min) }) : cuando(x.cuando!);
  const sub = [x.tipo === "integrado" ? t("mision.integrado") : null, hace].filter(Boolean).join(" ");
  return (
    <li className="ms-fila" data-tipo={x.tipo}>
      <Icono size={16} strokeWidth={1.9} aria-hidden />
      <div>
        <p className="ms-tit" data-tip={x.titulo}>
          {x.titulo}
        </p>
        {sub ? <p className="ms-meta">{sub}</p> : null}
        {error ? (
          <p className="ms-aviso" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {x.acciones.includes("ver") && x.h ? (
        <button type="button" className="ms-link" aria-label={t("mision.verDe", { titulo: x.titulo })} onClick={() => alAbrirHilo(x.h!.id)}>
          {t("mision.ver")}
        </button>
      ) : null}
      {x.acciones.includes("deshacer") ? (
        <button type="button" className="ms-link" data-armado={fase === "armado" ? "" : undefined} disabled={fase === "yendo"} onClick={(e) => void deshacer(e.detail)}>
          {t(fase === "armado" ? "mision.deshacerOtra" : fase === "yendo" ? "mision.deshaciendo" : "mision.deshacer")}
        </button>
      ) : null}
    </li>
  );
}
