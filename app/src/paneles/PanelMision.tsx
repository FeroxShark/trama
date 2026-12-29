// El panel «Misión»: dice con palabras qué pasa en el chat y qué le toca a la persona. Entra entero sin desplazar: la franja de estado, un
// resumen por tema («Tu turno», tareas, workers, imágenes y contexto) y una línea de cupo al pie. El detalle de cada bloque sale en una
// tarjeta al costado (TarjetaMision.tsx).
// El armado es puro (mision-logica.ts); la bitácora llega por datos/sesion.ts.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useId, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Check, ChevronDown, Circle, CircleAlert, CircleCheck, CircleHelp, Clock, FolderOpen, Hand, PanelRightClose, Pause, Moon, TriangleAlert, Zap, ShieldQuestion } from "lucide-react";
import type { Hilo, Lider } from "../datos/contrato";
import { fuentePaneles } from "../datos/paneles";
import { useTableroVivo } from "../datos/tablero-vivo";
import { useSesion } from "../datos/sesion-viva";
import type { Item as ItemTablero } from "../datos/tablero";
import { useUso } from "../barra/useUso";
import { nombreMaquina, useMaquinas } from "../maquinas";
import { PanelCupo } from "../barra/PanelCupo";
import { Anillo, Info, Tooltip } from "../ui/apoyo";
import { Girando } from "../ui/Girando";
import { useAngosto } from "../angosto";
import { cuando } from "../tiempo";
import { PanelTablero } from "./PanelTablero";
import { TODOS } from "./panel-tablero-logica";
import { mensaje } from "../puente";
import { MODO } from "../modo";
import { usePedidoSub } from "./contexto-pedido";
import { t, textoMain } from "../i18n";
import { useIdioma } from "../i18n/react";
import { armarMision, contarEspera, estaEnMarcha, estadoCache, estadoMision, filaImagenes, imagenesDelChat, inicioMision, lineaCupo, mismasImagenes, miniaturasDe, pendientesDelChat, preguntasDeMision, renglonesDeTurno, resumenWorkers, tareaEnCurso, toqueDeshacer, totalEspera, TOPE_HECHO, TOPE_PUNTOS, type Espera, type EstadoCache, type EstadoMision, type ImagenChat, type Marcha, type Mision, type RenglonTurno, type Tarea, type Tareas, type Tramo } from "./mision-logica";
import { suscribir } from "../hilo/vivo";
import { paginasLider } from "../hilo/paginas-lider";
import { vivoDeMision } from "./mision-vivo";
import { alCambiarRefs, refsPublicadas } from "../datos/chat-abierto";
import { fuente } from "../datos/fuente";
import { VerFotos } from "../hilo/VerArchivo";
import { urlDe } from "../hilo/adjuntos";
import { DetalleWorker, globoWorker, MotivoCola } from "../barra/DetalleWorker";
import { PanelContexto, ResumenContexto } from "./PanelContexto";
import { Bloque, useTarjetas } from "./TarjetaMision";
import { MarcaModelo } from "../ui/MarcaModelo";
import { tareaDe, textoEstado as textoWorker } from "../barra/piezas";
import { tituloTarea } from "../../electron/titulo-tarea";
import type { Desglose } from "../../electron/contexto-desglose";
import type { VistaApagados } from "../../electron/contexto-panel";
import "./mision.css";

/** Cuánto queda pedido el segundo toque de «Deshacer». */
const ARMADO_MS = 5000;

type Vista = "mision" | "cupo" | "tablero";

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
  /** En el celular espera al costado del chat: lee una vez y no se vuelve a dibujar hasta que se la trae. */
  dormida?: boolean;
};

function useAhora(): number {
  const [ahora, setAhora] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const reloj = setInterval(() => setAhora(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(reloj);
  }, []);
  return ahora;
}

/** Dormida sólo le importa de qué chat es; despierta, cualquier cambio. */
function igualDormida(a: PropsMision, b: PropsMision): boolean {
  if (a.dormida && b.dormida) return a.lider?.id === b.lider?.id;
  return (Object.keys({ ...a, ...b }) as (keyof PropsMision)[]).every((k) => Object.is(a[k], b[k]));
}

/** Lo que la conversación abierta dejó en el tablero, para contar lo mismo que «Cómo va». */
const useRefsDelChat = (sid: string | null) => useSyncExternalStore(alCambiarRefs, () => refsPublicadas(sid));

export const PanelMision = memo(function PanelMision({ lider, workers, hilos, carpeta, slugs, alCerrar, alAbrirHilo, acoplado = false, dormida = false }: PropsMision) {
  useIdioma();
  const [leido, setLeido] = useState<string | null>(null);
  const lee = !dormida || leido !== (lider?.id ?? null);
  const angosto = useAngosto();
  const ahora = useAhora();
  const [vista, setVista] = useState<Vista>("mision");
  const { uso } = useUso();
  // El enlace desde el chat vuelve a Misión; la tarjeta de Contexto la abre `Contenido`.
  const pedido = usePedidoSub();
  useEffect(() => {
    if (pedido && pedido.sid === lider?.id) setVista("mision");
  }, [pedido?.n, lider?.id]);

  // La captura de Misión también puede mostrar el mismo líder entre tandas.
  const capturaReposo = MODO.captura === "mision" && (MODO.variante === "quieto" || MODO.variante === "vacio");
  const corridas = useMemo(() => (lider && !capturaReposo ? hilos.filter((h) => h.jefe_id === lider.id) : []), [hilos, lider?.id, capturaReposo]);
  const firma = corridas.map((h) => `${h.id}:${h.estado}`).join(",");
  const { s: sesion, lista: conSesion, falla: sinBitacora } = useSesion(lider?.id ?? null, firma, lee);
  const maquinas = useMaquinas();
  const tablero = useTableroVivo(lee);
  const yaLeyo = (conSesion || sinBitacora) && !!(tablero.datos || tablero.error);
  useEffect(() => {
    if (yaLeyo) setLeido(lider?.id ?? null);
  }, [yaLeyo, lider?.id]);
  const refs = useRefsDelChat(lider?.id ?? null);
  const idVivo = lider?.id ?? "";
  const pide = useSyncExternalStore(useCallback((f: () => void) => suscribir(idVivo, f), [idVivo]), () => vivoDeMision(idVivo).pide);
  const { suyas: preguntas, otras } = useMemo(
    () => preguntasDeMision(lider ? tablero.datos : null, { sesion, corridas, slugs, desde: inicioMision(sesion, ahora), maquina: lider?.maquina, refs, pide }),
    [tablero.datos, sesion, corridas, slugs, lider?.id, ahora, refs, pide],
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
          <button type="button" className="lado" aria-label={angosto ? t("comun.alChat") : t("mision.ocultar")} data-tip={angosto ? t("comun.alChat") : t("mision.ocultar")} onClick={alCerrar}>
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
                dormida={dormida}
                mision={mision}
                preguntas={preguntas}
                otras={otras}
                errorTablero={tablero.error}
                ahora={ahora}
                workers={capturaReposo ? [] : workers}
                alCerrar={alCerrar}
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
}, igualDormida);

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
  const refs = useRefsDelChat(lider?.id ?? null);
  const preguntas = useMemo(
    () => preguntasDeMision(lider ? tablero.datos : null, { sesion, corridas, slugs, desde: inicioMision(sesion, ahora), maquina: lider?.maquina, refs }).suyas.length,
    [tablero.datos, sesion, corridas, slugs, lider?.id, ahora, refs],
  );
  if (!lider) return null;
  // El permiso o la pregunta que el líder tiene abiertos en su chat también son algo que espera.
  const esperan = preguntas + (lider.pide || (lider.espera?.motivo === "pide" && !preguntas) ? 1 : 0);
  const marcha = corridas.filter(estaEnMarcha);
  const corre = marcha.length > 0 || lider.ocupado;
  if (!esperan && !corre) return null;
  const vivo = lider.ocupado || marcha.some((h) => h.estado === "trabajando" && !h.en_cola && !h.frenado_en);
  const textoEsperan = t(esperan === 1 ? "mision.pasos.espera" : "mision.pasos.esperan", { n: esperan });
  const textoCorre = marcha.length ? t("mision.pasos.marcha", { n: marcha.length }) : t("mision.lider.trabajando");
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
          <Girando activo={vivo} size={14} strokeWidth={2.2} />
          {marcha.length || null}
        </span>
      ) : null}
    </span>
  );
}

// --- El medio -----------------------------------------------------------------------------------------------------------------------------------

const ICONO_TAREA = { espera: Hand, falta: Circle, hecha: Check } as const;

/** Sin mouse (celular o pantalla táctil) no hay «encima»: el detalle se despliega adentro del bloque. */
function useSinMouse(): boolean {
  const angosto = useAngosto();
  const [tactil, setTactil] = useState(() => typeof matchMedia === "function" && matchMedia("(hover: none)").matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const q = matchMedia("(hover: none)");
    const cambio = () => setTactil(q.matches);
    q.addEventListener("change", cambio);
    return () => q.removeEventListener("change", cambio);
  }, []);
  return angosto || tactil;
}

/** Los bloques que una captura pide abiertos: `HILOS_VARIANTE=real-abierto-<bloque>[+<bloque>]` o las pestañas de Contexto (`contexto-*`). */
function tarjetaDeCaptura(): string[] {
  if (MODO.tarjeta) return MODO.tarjeta.split("+");
  return MODO.captura === "mision" && MODO.variante?.startsWith("contexto") ? ["contexto"] : [];
}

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

const ICONO_ESTADO = { espera: Hand, termino: CircleCheck, fallo: CircleAlert, reposo: Moon } as const;

function IconoFranja({ tipo }: { tipo: EstadoMision["tipo"] }) {
  if (tipo === "trabajando") return <Girando className="ms-franja-icono ico-renglon" size={18} strokeWidth={2} />;
  const Icono = ICONO_ESTADO[tipo];
  return <Icono className="ms-franja-icono ico-renglon" size={18} strokeWidth={2} aria-hidden />;
}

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
  return (
    <section className="ms-franja isla" data-s={estado.tipo} aria-label={t("mision.titulo")}>
      <IconoFranja tipo={estado.tipo} />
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

/** Siempre la misma: una lista nueva en cada render volvería a armar las miniaturas. */
const SIN_IMAGENES: ImagenChat[] = [];

/** Cuántas imágenes lleva el chat; se relee cuando el líder hizo algo nuevo (y si el chat está abierto, las toma de él sin pedirlas dos veces). */
function useImagenes(sid: string | null, actividad: number, fines: number): ImagenChat[] {
  const [leidas, setLeidas] = useState<{ sid: string; lista: ImagenChat[] } | null>(() => {
    const p = sid ? paginasLider.ver(sid, false) : undefined;
    return sid && p ? { sid, lista: imagenesDelChat(p.mensajes) } : null;
  });
  useEffect(() => {
    if (!sid) return;
    let vivo = true;
    const poner = (lista: ImagenChat[]) => {
      if (!vivo) return;
      setLeidas((v) => (v && v.sid === sid && mismasImagenes(v.lista, lista) ? v : { sid, lista }));
    };
    const deCache = () => {
      const p = paginasLider.ver(sid, false);
      if (p) poner(imagenesDelChat(p.mensajes));
    };
    deCache();
    const soltar = paginasLider.suscribir(sid, deCache);
    // Si `ChatLider` está montado para este `sid`, él ya trae el texto y luego las imágenes: no repetimos el pedido pesado.
    if (!paginasLider.estaAbierto(sid)) {
      if (MODO.fixtures) {
        fuente.liderConversacion(sid, null).then((r) => poner(imagenesDelChat(r.mensajes)), () => {});
      } else {
        fuente.liderImagenes(sid, null).then(
          (r) => {
            if (Array.isArray(r?.imagenes)) {
              const imgs = r.imagenes.flatMap((x) => [...(x.imagenes ?? []), ...Object.values(x.det ?? {}).flat()]);
              poner(imagenesDelChat([{ imagenes: imgs }]));
            } else if (Array.isArray((r as { mensajes?: unknown } | null)?.mensajes)) {
              poner(imagenesDelChat((r as unknown as { mensajes: Parameters<typeof imagenesDelChat>[0] }).mensajes));
            }
          },
          () => {},
        );
      }
    }
    return () => {
      vivo = false;
      soltar();
    };
  }, [sid, actividad, fines]);
  return leidas && (!sid || leidas.sid === sid) ? leidas.lista : SIN_IMAGENES;
}

function Contenido({
  bitacoraEn,
  lider,
  dormida,
  mision,
  preguntas,
  otras,
  errorTablero,
  ahora,
  workers,
  alCerrar,
  alAbrirHilo,
  alVerTablero,
}: {
  /** El nombre de la otra máquina cuando su bitácora no se pudo leer. */
  bitacoraEn: string | null;
  lider: Lider;
  dormida: boolean;
  mision: Mision;
  preguntas: ItemTablero[];
  /** Las que ya estaban en el tablero: sólo se cuentan. */
  otras: ItemTablero[];
  errorTablero: string | null;
  ahora: number;
  /** Los workers sin cerrar, para Contexto. */
  workers: Hilo[];
  alCerrar: () => void;
  alAbrirHilo: (id: string) => void;
  alVerTablero: (proyecto: string) => void;
}) {
  const { tareas } = mision;
  const vivo = useSyncExternalStore(
    useCallback((f: () => void) => suscribir(lider.id, f), [lider.id]),
    () => vivoDeMision(lider.id),
  );
  const [verHechas, setVerHechas] = useState(false);
  const [verWorkers, setVerWorkers] = useState(true);
  const [visor, setVisor] = useState<number | null>(null);
  const tarjetas = useTarjetas(useSinMouse(), tarjetaDeCaptura());
  const [medido, setMedido] = useState<{ d: Desglose | null; apagados: VistaApagados["apagados"] | null }>({ d: null, apagados: null });
  const alMedir = useCallback((d: Desglose | null, apagados: VistaApagados["apagados"] | null) => setMedido({ d, apagados }), []);
  // El enlace de la burbuja de una llamada Agent deja fija la tarjeta de Contexto (adentro, Sesiones despliega el subagente).
  const pedido = usePedidoSub();
  useEffect(() => {
    if (pedido && pedido.sid === lider.id) tarjetas.fijar("contexto");
  }, [pedido?.n]);
  const idListaWorkers = useId();
  const idListaHechas = useId();

  // --- Tu turno: lo que hay que contestar en el chat y las preguntas del tablero ---
  // Las preguntas del tablero de este chat se cuentan acá; las de otros chats, sólo en el enlace de abajo.
  const delChat = useMemo(() => pendientesDelChat(vivo.pide), [vivo.pide]);
  // Un líder de terminal dice que pide algo y no se sabe qué: se cuenta una cosa y se lleva a su ventana.
  // La mano por preguntas del tablero ya está contada abajo: no suma «una cosa» aparte.
  const sinDetalle = !!(lider.pide || (lider.espera?.motivo === "pide" && !preguntas.length)) && delChat.length === 0;
  const espera = contarEspera(delChat, preguntas.length, sinDetalle);
  const hayTurno = totalEspera(espera) > 0;
  const turno = useMemo(() => renglonesDeTurno(delChat, preguntas.map((p) => ({ id: String(p.id), texto: titulo(p) })), sinDetalle, Infinity), [delChat, preguntas, sinDetalle]);

  // --- La franja ---
  const marcha = mision.marcha;
  const falloTexto =
    lider.caido ? (textoMain(lider.motivo?.trim() ?? "") || t(lider.caido === "murio" ? "mision.fallo.murio" : "mision.fallo.cerro")) : vivo.fin?.estado === "error" ? (vivo.avisos.flatMap((a) => (a.clase === "error" || a.clase === "salio" ? [textoMain(a.texto ?? "")] : [])).find(Boolean) ?? t("mision.fallo.turno")) : null;
  const estado = estadoMision({ fallo: falloTexto, espera, ocupado: lider.ocupado, marcha, desde: vivo.desde, actividad: lider.actividad, ahora });
  const cache = lider.caido ? null : estadoCache({ modelo: lider.modelo, vence: lider.cache_vence, ahora });

  // --- Imágenes ---
  const leidas = useImagenes(dormida ? null : lider.id, lider.actividad, vivo.fines);
  const total = useMemo(() => imagenesDelChat([{ imagenes: leidas }, ...vivo.tanda]), [leidas, vivo.tanda]);
  const minis = useMemo(() => miniaturasDe(total), [total]);
  const fila = filaImagenes(minis, total.length);
  const verImagen = (k: number) => {
    tarjetas.cerrar();
    setVisor(k);
  };

  const hechasVisibles = verHechas ? tareas.lista.filter((x) => x.estado === "hecha") : tareas.lista.filter((x) => x.estado === "hecha").slice(0, TOPE_HECHO);
  const pendientes = tareas.lista.filter((x) => x.estado !== "hecha");
  const hechasTodas = tareas.lista.filter((x) => x.estado === "hecha").length;
  const objetivo = mision.objetivo && mision.objetivo !== (lider.nombre || t("lider.sesionJefe")) ? mision.objetivo : null;
  const enCursoTarea = tareaEnCurso(tareas);
  const equipo = resumenWorkers(marcha);
  const primero = turno.visibles[0];
  // En el celular Misión tapa el chat: primero se va ella y después sube la hoja con lo que pide.
  const angosto = useAngosto();
  const responder = () => {
    if (!angosto) return irAlChat();
    alCerrar();
    setTimeout(() => {
      const pildora = document.querySelector<HTMLElement>(".hoja-lugar.pide .hoja-pil");
      if (!pildora) irAlChat();
      else if (pildora.getAttribute("aria-expanded") !== "true") pildora.click();
    }, 260);
  };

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

      <div className="ms-resumen">
        {hayTurno && primero ? (
          <Bloque
            id="turno"
            titulo={t("mision.turno")}
            tarjetas={tarjetas}
            resumen={
              <div className="ms-res-turno">
                <p className="ms-res-pregunta">{escribirTurno(primero)}</p>
                <div className="ms-turno-acciones">
                  {turno.visibles.length > 1 ? <span className="ms-res-mas">{t("mision.mas", { n: turno.visibles.length - 1 })}</span> : null}
                  <button type="button" className="capsula ms-responder" onClick={responder}>
                    {t("mision.turno.responder")}
                  </button>
                </div>
              </div>
            }
          >
            <section className="ms-sec">
              <h4>{t("mision.turno")}</h4>
              <div className="ms-turno">
                <ul className="ms-turno-lista">
                  {turno.visibles.map((x) => (
                    <li key={x.clave}>
                      {x.tipo === "pregunta" || x.tipo === "abierto" ? <CircleHelp size={14} strokeWidth={2} aria-hidden /> : <ShieldQuestion size={14} strokeWidth={2} aria-hidden />}
                      <span>{escribirTurno(x)}</span>
                    </li>
                  ))}
                </ul>
                <div className="ms-turno-acciones">
                  {otras.length ? (
                    <button type="button" className="ms-link" onClick={() => alVerTablero(new Set(otras.map((p) => p.proyecto.trim())).size > 1 ? TODOS : otras[0]!.proyecto.trim())}>
                      {t("mision.masPreguntas", { n: otras.length })}
                    </button>
                  ) : null}
                  <button type="button" className="capsula ms-responder" onClick={responder}>
                    {t("mision.turno.responder")}
                  </button>
                </div>
              </div>
            </section>
          </Bloque>
        ) : null}

        {tareas.total > 0 ? (
          <Bloque
            id="tareas"
            titulo={t("mision.tareas", { hechas: tareas.hechas, total: tareas.total })}
            tarjetas={tarjetas}
            resumen={
              <>
                <BarraTareas tareas={tareas} />
                {enCursoTarea ? <RenglonTarea x={enCursoTarea} /> : null}
              </>
            }
          >
            <section className="ms-sec">
              <h4>{t("mision.tareas", { hechas: tareas.hechas, total: tareas.total })}</h4>
              {objetivo ? (
                <p className="ms-objetivo" data-viejo={mision.viejoDesde !== null ? "" : undefined}>
                  <Recortable texto={objetivo} />
                </p>
              ) : null}
              <BarraTareas tareas={tareas} />
              {tareas.hechas !== tareas.total ? <p className="ms-leyenda">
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
            </p> : null}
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
          </Bloque>
        ) : null}

        {marcha.length + mision.terminados > 0 ? (
          <Bloque
            id="workers"
            titulo={t("mision.workers")}
            tarjetas={tarjetas}
            resumen={
              <div className="ms-res-equipo">
                <p className="ms-res-cuantos">{equipo.corriendo ? t("mision.workers.corriendo", { n: equipo.corriendo }) : t("mision.workers.ninguno")}</p>
                {equipo.visibles.length ? (
                  <ul className="ms-res-workers">
                    {equipo.visibles.map((m) => (
                      <RenglonWorker key={m.h.id} m={m} />
                    ))}
                  </ul>
                ) : null}
                {equipo.resto > 0 ? <p className="ms-res-mas">{t("mision.mas", { n: equipo.resto })}</p> : null}
              </div>
            }
          >
          <section className="ms-sec ms-equipo">
            <h4>{t("mision.workers")}</h4>
            <button type="button" className="ms-workers" disabled={marcha.length === 0} aria-expanded={marcha.length ? verWorkers : undefined} aria-controls={idListaWorkers} onClick={() => setVerWorkers((v) => !v)}>
              {marcha.length ? (
                <span data-s="marcha">
                  <Girando activo={marcha.some((m) => m.estado === "trabajando")} size={14} strokeWidth={2} />
                  {t(marcha.some((m) => m.estado !== "trabajando") ? "mision.workers.activos" : "mision.workers.corriendo", { n: marcha.length })}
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
                <WorkerEnMarcha key={m.h.id} m={m} alAbrir={() => alAbrirHilo(m.h.id)} />
              ))}
            </ul>
          </section>
          </Bloque>
        ) : null}

        {minis.length > 0 ? (
          <Bloque
            id="imagenes"
            titulo={t("mision.imagenes")}
            tarjetas={tarjetas}
            resumen={
              <div className="ms-res-minis">
                {fila.visibles.map((img, k) => {
                  const tapa = fila.mas > 0 && k === fila.visibles.length - 1;
                  const nombre = tapa ? t("mision.imagenes.todas", { n: total.length }) : t("adjunto.ver");
                  return (
                    <button key={k} type="button" className="ms-mini" aria-label={nombre} data-tip={nombre} onClick={() => (tapa ? tarjetas.fijar("imagenes") : verImagen(k))}>
                      <img src={urlDe(img)} alt="" loading="lazy" decoding="async" />
                      {tapa ? <span className="ms-mini-mas">{t("mision.mas", { n: fila.mas })}</span> : null}
                    </button>
                  );
                })}
              </div>
            }
          >
            <section className="ms-sec">
              <h4>{t("mision.imagenes")}</h4>
              <div className="ms-minis">
                {minis.map((img, k) => (
                  <button key={k} type="button" className="ms-mini" aria-label={t("adjunto.ver")} data-tip={t("adjunto.ver")} onClick={() => verImagen(k)}>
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
            </section>
          </Bloque>
        ) : null}

        <Bloque id="contexto" titulo={t("mision.contexto")} tarjetas={tarjetas} resumen={<ResumenContexto d={medido.d} apagados={medido.apagados} />}>
          <PanelContexto enMision lider={lider} workers={workers} alCerrar={alCerrar} alAbrirHilo={alAbrirHilo} alMedir={alMedir} />
        </Bloque>
      </div>
      {/* Las miniaturas van de la más nueva a la más vieja; el visor las recorre en el orden del chat. */}
      {visor !== null && minis[visor] ? <VerFotos lista={total.map(urlDe)} indice={total.length - 1 - visor} alCerrar={() => setVisor(null)} /> : null}
    </>
  );
}

/** Lo que dice un renglón de «Tu turno». */
function escribirTurno(x: RenglonTurno): string {
  if (x.tipo === "pregunta") return x.texto ?? t("mision.que.pregunta", { n: 1 });
  if (x.tipo === "abierto") return t("mision.turno.abierto");
  if (x.tipo === "plan") return x.texto ? t("mision.turno.plan", { que: x.texto }) : t("mision.turno.planSolo");
  return t("mision.turno.permiso", { que: x.texto ?? "?" });
}

function BarraTareas({ tareas }: { tareas: Tareas }) {
  return (
    <div className="ms-barra" data-continua={tareas.total > TOPE_PUNTOS ? "" : undefined} role="img" aria-label={t("mision.tareas.aria", { hechas: tareas.hechas, esperan: tareas.esperan, faltan: tareas.faltan, total: tareas.total })}>
      {tareas.total > TOPE_PUNTOS
        ? (["hecho", "espera", "falta"] as const).map((s) => {
            const n = tareas.segmentos.filter((x) => x === s).length;
            return n ? <i key={s} data-s={s} style={{ flexGrow: n }} /> : null;
          })
        : tareas.segmentos.map((s, i) => <i key={i} data-s={s} />)}
    </div>
  );
}

/** La tarea en curso, en un renglón: su ícono, su palabra (a la vista sólo si te espera) y su texto. */
function RenglonTarea({ x }: { x: Tarea }) {
  const Icono = ICONO_TAREA[x.estado];
  return (
    <p className="ms-res-tarea" data-s={x.estado}>
      <Icono size={14} strokeWidth={2} aria-hidden />
      <span className={x.estado === "espera" ? "ms-res-estado" : "ms-solo-lector"}>{t(`mision.tarea.${x.estado}`)}: </span>
      <span className="ms-res-texto">{x.texto}</span>
    </p>
  );
}

const ICONO_WORKER = { trabajando: Girando, colgado: TriangleAlert, cola: Clock, frenado: Pause } as const;

/** Un worker en un renglón: nombre corto, modelo y estado en palabras (en cola, con su motivo). */
function RenglonWorker({ m }: { m: Marcha }) {
  const { h } = m;
  const Icono = ICONO_WORKER[m.estado];
  const nombre = (h.titulo || tituloTarea(h.tarea) || tareaDe(h)).replace(/\s+/g, " ").trim();
  const estado = m.estado === "frenado" ? t("mision.worker.frenado") : textoWorker(h, m.estado === "colgado" ? "colgado" : "trabajando");
  return (
    <li className="ms-res-worker" data-s={m.estado}>
      <Icono size={14} strokeWidth={2} aria-hidden />
      <span className="ms-res-texto">{nombre}</span>
      <span className="ms-res-estado">{estado}</span>
      {/* En cola importa el motivo, no el modelo: la palabra con su motivo ocupa el segundo renglón. */}
      {m.estado === "cola" ? null : <MarcaModelo modelo={h.modelo} effort={h.effort} tam="compacto" tip={false} />}
    </li>
  );
}

const titulo = (i: ItemTablero): string => i.tituloSimple.trim() || i.titulo;

/** Un texto a lo sumo en `renglones` (dos, o tres en las tareas): entero en el tooltip o al tocarlo. */
function Recortable({ texto, renglones = 2 }: { texto: string; renglones?: 2 | 3 }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [todo, setTodo] = useState(false);
  const [cortado, setCortado] = useState(false);
  const boton = cortado || todo;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || todo) return;
    const medir = () => setCortado(el.scrollHeight > el.clientHeight + 1);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
    // `boton` cambia la envoltura y con ella el nodo que se mide.
  }, [texto, todo, boton]);
  const cuerpo = (
    <span ref={ref} className="ms-recorte-t" data-renglones={renglones === 3 ? 3 : undefined}>
      {texto}
    </span>
  );
  // Sólo es botón si hay algo que abrir: lo que entra entero no se toca (ni pide un blanco de dedo).
  if (!boton) return <span className="ms-recorte">{cuerpo}</span>;
  return (
    <Tooltip texto={todo ? null : texto}>
      <button type="button" className="ms-recorte" aria-expanded={todo} onClick={() => setTodo((v) => !v)}>
        {cuerpo}
      </button>
    </Tooltip>
  );
}

function WorkerEnMarcha({ m, alAbrir }: { m: Marcha; alAbrir: () => void }) {
  const { h } = m;
  const estado = m.estado === "cola" ? "trabajando" : m.estado === "frenado" ? "murio" : m.estado;
  return (
    <li>
      <Tooltip texto={<span className="dw-tip">{globoWorker(h, estado)}</span>}>
        <button type="button" className="ms-worker" data-s={m.estado} onClick={alAbrir}>
          <DetalleWorker h={h} estado={estado} />
        </button>
      </Tooltip>
      <MotivoCola h={h} estado={estado} />
    </li>
  );
}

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
          <Recortable texto={x.texto} renglones={3} />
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
