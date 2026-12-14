// El panel derecho integrado, «Misión»: arriba el líder, el objetivo y la barra de pasos; en el medio lo que está en marcha, las preguntas y lo
// ya hecho; abajo, siempre a la vista, el contexto (las piezas y las cuentas del panel de contexto) y una línea de cupo. No hay forma de
// integrar ni de aprobar nada: eso lo hacen los agentes. El armado es puro (mision-logica.ts); la bitácora llega por datos/sesion.ts.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowLeft, CircleCheck, CircleHelp, ChevronUp, Crown, GitMerge, LoaderCircle, PanelRightClose, CircleDashed, Check, TriangleAlert, Hourglass, CircleSlash } from "lucide-react";
import type { Hilo, Lider } from "../datos/contrato";
import { fuenteContexto } from "../datos/contexto";
import { fuentePaneles } from "../datos/paneles";
import { fuenteTablero } from "../datos/fuenteTablero";
import { useTableroVivo } from "../datos/tablero-vivo";
import { leerSesion, SESION_VACIA, type SesionLider } from "../datos/sesion";
import type { Item as ItemTablero, ItemId } from "../datos/tablero";
import type { VistaApagados } from "../../electron/contexto-panel";
import type { Categoria, Desglose } from "../../electron/contexto-desglose";
import { useUso } from "../barra/useUso";
import { nombreMaquina, useMaquinas } from "../maquinas";
import { PanelCupo } from "../barra/PanelCupo";
import { Anillo, Info, Tooltip } from "../ui/apoyo";
import { useCompactar } from "../hilo/compactar";
import { leerUmbral, suscribirUmbral, umbralLeido } from "../hilo/contextoVivo";
import { modeloDe, nombreModelo } from "../hilo/opciones";
import { useAngosto } from "../angosto";
import { cuando, duracion } from "../tiempo";
import { PanelTablero } from "./PanelTablero";
import { TODOS } from "./panel-tablero-logica";
import { mensaje } from "../puente";
import { MODO } from "../modo";
import { usePedidoSub } from "./contexto-pedido";
import { locale, t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { armarMision, estaEnMarcha, inicioMision, lineaCupo, preguntasDeMision, toqueDeshacer, TOPE_HECHO, TOPE_PUNTOS, type Hecho, type Marcha, type Mision } from "./mision-logica";
import { opcionesDe } from "./panel-tablero-logica";
import { categorias, CON_ITEMS, itemsDe, lecturaUsada, porcentaje, usadoNeto } from "./contexto-vista";
import { Barra, FilaCompactar, Mapa, nombreSis, PanelContexto, useDesgloses } from "./PanelContexto";
import "./contexto-panel.css";
import "./panel-mision.css";

/** Cada cuánto se relee la bitácora y se repinta lo que dice «hace N min». */
const RELEER_MS = 8000;
/** Cuánto queda pedido el segundo toque de «Deshacer». */
const ARMADO_MS = 5000;
/** Cuántas preguntas se ven a la vez: el resto está en el tablero del proyecto. */
const PREGUNTAS = 2;
/** Bloques del mapa anclado: en esa altura, más son migas. */
const BLOQUES = 8;
/** Cuántas piezas entran en «Lo que más pesa». */
const PESADAS = 5;

const miles = (n: number) => n.toLocaleString(locale());
const nombreCat = (c: Categoria) => t(`ctxp.cat.${c}` as "ctxp.cat.mensajes");
const modeloCorto = (m: string | null | undefined) => (m ? nombreModelo(modeloDe(m) ?? m) : "");

type Vista = "mision" | "contexto" | "cupo" | "tablero";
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
  // El enlace de la burbuja de una llamada Agent: el subagente se ve en el panel de contexto, que acá adentro lo despliega.
  const pedido = usePedidoSub();
  useEffect(() => {
    if (pedido) setVista("contexto");
  }, [pedido?.n]);

  const corridas = useMemo(() => (lider ? hilos.filter((h) => h.jefe_id === lider.id) : []), [hilos, lider?.id]);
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
          ) : vista === "tablero" ? (
            <PanelTablero carpeta={deQuien ?? carpeta} slugs={slugs} datos={tablero.datos} error={tablero.error} alCambiar={tablero.releer} />
          ) : (
            <PanelContexto acoplado lider={lider} workers={workers} alCerrar={alCerrar} alAbrirHilo={alAbrirHilo} />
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
                alAbrirHilo={alAbrirHilo}
                alVerTablero={(p) => {
                  setDeQuien(p ? (slugs[p] ?? p) : null);
                  setVista("tablero");
                }}
              />
            )}
          </div>
          {lider ? <ContextoAnclado key={lider.id} lider={lider} alVerTodo={() => setVista("contexto")} /> : null}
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
  const modelo = lider.titulo || modeloCorto(lider.modelo);
  const hace = lider.creado ? duracion(Math.max(0, ahora - lider.creado)) : "";

  return (
    <>
      <p className="ms-lider">
        <Crown size={15} strokeWidth={1.9} aria-hidden />
        <b>{lider.ocupado ? t("mision.lider.trabajando") : lider.pide || lider.espera ? t("mision.lider.teEspera") : t("mision.lider.quieto")}</b>
        <span>{[modelo, lider.effort].filter(Boolean).join(" · ")}</span>
        {hace ? (
          <span className="ms-lider-hace" data-tip={t("mision.lider.sesion", { t: hace })}>
            {hace}
          </span>
        ) : null}
      </p>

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
        <p className="ms-vacio">{t("mision.sinNada")}</p>
      )}
      {afuera.length ? (
        <button type="button" className="ms-link ms-mas" onClick={() => alVerTablero(new Set(afuera.map((p) => p.proyecto.trim())).size > 1 ? TODOS : afuera[0]!.proyecto.trim())}>
          {t("mision.masPreguntas", { n: afuera.length })}
        </button>
      ) : null}

      {mision.hecho.length ? (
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

// --- El contexto anclado ------------------------------------------------------------------------------------------------------------------------

/** El `autoCompactWindow` del settings, igual que en el panel de contexto: el tope cuando el desglose no trae uno propio. */
function useAutoCompact(): number | null {
  useEffect(leerUmbral, []);
  return useSyncExternalStore(suscribirUmbral, umbralLeido).autoCompact;
}

function ContextoAnclado({ lider, alVerTodo }: { lider: Lider; alVerTodo: () => void }) {
  const [abierto, setAbierto] = useState(MODO.captura === "mision" && MODO.variante === "contexto");
  const [refresco, setRefresco] = useState(0);
  const [vista, setVista] = useState<VistaApagados | null>(null);
  useEffect(() => {
    let vivo = true;
    fuenteContexto.apagados().then(
      (a) => vivo && setVista(a),
      () => {},
    );
    return () => {
      vivo = false;
    };
  }, []);
  const antes = useRef(lider.ocupado);
  useEffect(() => {
    if (antes.current && !lider.ocupado) setRefresco((n) => n + 1);
    antes.current = lider.ocupado;
  }, [lider.ocupado]);
  const pedidos = useMemo(() => [{ clave: lider.id, quien: { lider: lider.id } }], [lider.id]);
  const carga = useDesgloses(pedidos, refresco).get(lider.id);
  const d = carga?.d ?? null;
  const maquinas = useMaquinas();
  return (
    <section className="ms-dock cp" aria-label={t("mision.contexto")} data-abierto={abierto ? "" : undefined}>
      {d ? (
        // El registro de apagados es de cada máquina: el de acá no le resta nada a un chat de la otra.
        <Medido d={d} lider={lider} vista={lider.maquina ? null : vista} abierto={abierto} alAlternar={() => setAbierto((a) => !a)} alAbrir={() => setAbierto(true)} alVerTodo={alVerTodo} alRefrescar={() => setRefresco((n) => n + 1)} />
      ) : (
        // Nunca el error crudo: qué pasa, en una línea. El motivo queda en «Ver todo».
        <div className="ms-dock-sin" role="status">
          <b>{t("mision.contexto")}</b>
          <span>
            {!carga?.error ? t("mision.contexto.leyendo") : lider.maquina ? t("mision.contexto.sinMaquina", { maquina: nombreMaquina(maquinas, lider.maquina) }) : t("mision.contexto.sinDato")}
          </span>
          {carga?.error ? (
            <button type="button" className="ms-link" onClick={() => setRefresco((n) => n + 1)}>
              {t("mision.contexto.reintentar")}
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}

function Medido({
  d,
  lider,
  vista,
  abierto,
  alAlternar,
  alAbrir,
  alVerTodo,
  alRefrescar,
}: {
  d: Desglose;
  lider: Lider;
  vista: VistaApagados | null;
  abierto: boolean;
  alAlternar: () => void;
  alAbrir: () => void;
  alVerTodo: () => void;
  alRefrescar: () => void;
}) {
  const apagados = vista?.apagados ?? null;
  const autoCompact = useAutoCompact();
  const lec = lecturaUsada(d, apagados, autoCompact);
  const usado = usadoNeto(d, apagados);
  const ventana = lec?.umbral ?? d.ventana;
  const cats = useMemo(() => categorias(d, apagados), [d, apagados]);
  const total = d.ventana ?? d.usado ?? 0;
  const compactar = useCompactar(lider, d, alRefrescar);
  const pct = lec ? Math.round(lec.pct) : null;
  const pesadas = useMemo(
    () =>
      cats
        .filter((c) => CON_ITEMS.has(c.id))
        .flatMap((c) => itemsDe(d, c.id, vista?.protegidas ?? [], { apagados, tokensCat: c.tokens }).map((it) => ({ it, cat: c.id })))
        .filter((x) => (x.it.tokens ?? 0) > 0 && !x.it.diferida && x.it.sis !== "resto")
        .sort((a, b) => (b.it.tokens ?? 0) - (a.it.tokens ?? 0))
        .slice(0, PESADAS),
    [cats, d, apagados, vista],
  );
  const nivel = lec?.nivel === "rojo" ? "lleno" : lec?.nivel === "ambar" ? "casi" : undefined;
  return (
    <>
      {/* Toda la cabecera pliega (el botón se estira sobre ella); el ⓘ va por encima, que un botón no puede ir adentro de otro. */}
      <div className="ms-dock-cab">
        <button type="button" className="ms-dock-abrir" aria-expanded={abierto} aria-controls="ms-desglose" onClick={alAlternar}>
          <b>{t("mision.contexto")}</b>
        </button>
        {autoCompact ? <Info>{t("mision.contexto.compactaSola")}</Info> : null}
        <ChevronUp size={15} strokeWidth={2} aria-hidden />
      </div>
      <div className="ms-dock-fila" data-nivel={nivel}>
        <div className="ms-anillo">
          <svg viewBox="0 0 36 36" aria-hidden>
            <circle className="cp-anillo-pista" cx="18" cy="18" r="15.5" pathLength="100" />
            {pct !== null ? <circle className="cp-anillo-arco" cx="18" cy="18" r="15.5" pathLength="100" strokeDasharray={`${Math.min(100, pct)} 100`} /> : null}
          </svg>
          <b aria-hidden>{pct === null ? "—" : `${pct} %`}</b>
          {pct !== null ? <span className="cp-sr">{t("ctxp.pctVentana", { pct })}</span> : null}
        </div>
        <Mapa d={d} apagados={apagados} alElegir={alAbrir} tope={BLOQUES} />
      </div>
      {usado !== null && ventana ? (
        <p className="ms-tokens">
          {d.estimado ? "≈" : ""}
          {t("ctxp.usadoDe", { usado: miles(usado), ventana: miles(ventana) })}
          {nivel ? <strong data-nivel={nivel}>{t(nivel === "lleno" ? "ctxp.ventanaLlena" : "ctxp.ventanaCasi")}</strong> : null}
        </p>
      ) : null}
      <div className="ms-desglose" id="ms-desglose" inert={!abierto}>
        <div>
          <Barra cats={cats} d={d} />
          <ul className="ms-leyenda">
            {cats.map((c) => (
              <li key={c.id} data-cat={c.id} data-tip={`${porcentaje(c.tokens, total)} %`}>
                <i className="cp-color" aria-hidden />
                <span>{nombreCat(c.id)}</span>
                <b>
                  {c.estimado ? "≈" : ""}
                  {miles(c.tokens)}
                </b>
              </li>
            ))}
          </ul>
          {pesadas.length ? (
            <>
              <h4>{t("mision.contexto.pesa")}</h4>
              <ul className="ms-pesa">
                {pesadas.map(({ it, cat }) => (
                  <li key={`${cat}-${it.clave}`}>
                    <span>{it.sis ? nombreSis(it.sis, it.nombre, it.detalle, it.seccion) : it.nombre}</span>
                    <b>{miles(it.tokens!)}</b>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <div className="ms-dock-pie">
            <FilaCompactar c={compactar} sinLider={false} />
            <button type="button" className="ms-link" onClick={alVerTodo}>
              {t("mision.contexto.todo")}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
