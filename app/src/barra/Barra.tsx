// La app: la barra izquierda de la dirección "D · Minimal"
// (referencias/diseno-D-minimal.dc.html) y, a la derecha, la vista del hilo
// elegido. Cada proyecto con algo activo es una carpeta; adentro, cada líder
// con sus workers colgando en árbol (src/barra/arbol.ts). Lo cerrado que no
// cuelga de nadie va a "Cerrados", al fondo.
import { pausarMedios } from "../hilo/medio-sonando";
import { publicarSlugs } from "../datos/chat-abierto";
import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useContext,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as TeclaReact,
  type MouseEvent as RatonReact,
  type PointerEvent as PunteroReact,
  type ReactNode,
  type Ref,
  startTransition,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { flushSync } from "react-dom";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { Ellipsis, BarChart3, ChevronDown, Gauge, GitBranch, History, Layers, LoaderCircle, Moon, Pin, PinOff, Target, Lock, LockOpen, MessageSquare, PanelRight, Plus, Search, Settings, SquareKanban, Bug, type LucideIcon, ListFilter, X } from "lucide-react";
import { cerrable, cerrado, comoSettle, GENERAL, VERSION, type Caido, type ChatHistorial, type ConvClaudeCode, type Estado, type Hilo, type Leidos, type Lider, type Nombres, type Orden, type RespuestaLideres } from "../datos/contrato";
import { compactarFijo, escenaFija, escenaPasos, escenaTecho, fuente, type Maquinas } from "../datos/fuente";
import { nombreMaquina, puedeMaquina, useMaquinas } from "../maquinas";
import { datosWorker } from "./DetalleWorker";
import { ARRANCANDO, CALIENTES_ABIERTO, CALIENTES_ABIERTO_ANTERIORES, EN_COLA, FRENADO, imagenFija } from "../datos/fixtures";
import { agregarAdjuntos } from "../hilo/adjuntos";
import { fuentePaneles, type AccionRama } from "../datos/paneles";
import { idioma, t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { useCompartido } from "../compartir/almacen";
import { BORRADOR_LIDER, leerBorrador, llenarBorrador, soltarBorrador } from "../hilo/borradores";
import { llanaRuta } from "../hilo/carpeta-nueva";
import { pedirCarpeta } from "../hilo/carpeta-nueva-estado";
import { fuenteProyectos, useProyectos } from "../datos/proyectos";
import { dondeSeVe, mapaQuitados, mapaReemplazos } from "../../electron/reemplazos";
import { familiaDe } from "../hilo/modelos";
import { fantasma, MODELO_DEFAULT, MODELOS, MODELOS_WORKER, modeloDe, modeloVigente, primeraLinea, useModelosVivos } from "../hilo/opciones";
import { SeguirCon } from "../hilo/SeguirCon";
import { ClaudeCode } from "./ClaudeCode";
import { GRACIA_LLEGADO_S, llegadoDeEvento, reconciliarLlegados, unirHilos } from "./llegados-logica";
import { carpetaCorta, carpetasExtra, claveClaude, OTRAS, repartirClaude } from "./claude-code";
import { cuentaCorta } from "./cuenta";
import { effortPara } from "../hilo/elegir";
import { effortsLeidos } from "../hilo/efforts";
import { enviado } from "../hilo/vivo";
import type { LiderAviso } from "../datos/avisar";
import { modeloDeInicio, type LiderDe } from "../datos/iniciar";
import { armarMensaje, armarProyectos, sumarAlBorrador, tocadas } from "../datos/pendientes";
import { ELEGIDO_FRIO, ELEGIDO_LISTA_A, FRIA, LISTA_A, MUERTOS, PROYECTO_FRIO, PROYECTO_LISTA_A, PROYECTO_MUERTOS, WORKER_CORRE_LISTA_A } from "../datos/fixtures-celular";
import { vistas as vistasPasos } from "../hilo/adelanto";
import { tableroFijo } from "../datos/fixtures-tablero";
import { validar } from "../datos/tablero";
import { muestraTocada } from "../datos/tocado";
import { useEsperan } from "./esperan";
import { resueltosDe } from "./atencion-vigente";
import { MODO } from "../modo";
import { apariencia, LETRA_DEF } from "../tipografia";
import { esAngosto, esTactil, useAngosto, useAtras, useAtrasHoja, useJusto, useMedio } from "../angosto";
import { useDeslizar } from "../deslizar";
import { useMisionCerca } from "../mision-cerca";
import { correrGuionPaneles } from "../paneles/guion";
import { alPedirRegistro } from "../paneles/registro-pedido";
import { Panel, PANELES, precargarAjustes, type CualPanel } from "../paneles/Panel";
import { consumoALaVista, leeSlugsTablero } from "./consumo-logica";
import { actividadGeneral, anotarActividad, CLAVE_ACTIVIDAD, useActividad, type EstadoActividad } from "../privado/actividad";
import { IconoActividadChat } from "../privado/MarcaActividad";
import { claveBotonPrivado, mostrarBotonPrivado, panelParaVolver, puedeReportar } from "./privado-pie";
import { puentePrivadoDeCaptura } from "../privado/captura-privado";
import { marcarAbierto, usePrivadoAbierto } from "../privado/marca";
import { alPedirAjustes, alPedirRamas } from "../paneles/ajustes-nav";
import { alPedirItem } from "../paneles/tablero-abrir";
import { panelDeCaptura } from "../guia/registro";
import { usePedidoSub } from "../paneles/contexto-pedido";
import { ramas } from "../paneles/ramas-vista";
import { pasoLider, pasoWorker } from "../paneles/PasoLanzar";
import { conTexto, type Eleccion } from "../paneles/lanzar";
import { rcDe, RC_CONFLICTO } from "../datos/errorpa";
import { carcasa, carcasaActualiza } from "../carcasa";
import { esVentana, main, mensaje } from "../puente";
import {
  activo,
  aDesplegar,
  armarArbol,
  plegarTerminados,
  terminadosVisibles,
  claveDormidos,
  claveEspera,
  claveArchivados,
  deLider,
  estadoVisto,
  filasVisibles,
  fin,
  esFallo,
  lugarLider,
  nombreCarpeta,
  pendientes,
  comoQuitar,
  salidaDe,
  lideresSinProceso,
  salidaWorker,
  SETTLE,
  settleadosDe,
  settleLider,
  settleWorker,
  estadoLider,
  visiblesDe,
  ACTIVAS,
  type Arbol as DatosArbol,
  type Atencion,
  type Carpeta as DatosCarpeta,
  type Como,
  type Destino,
  type EstadoLider,
  type Item,
  type Lugar,
  type Rama,
} from "./arbol";
import { tituloTarea } from "../../electron/titulo-tarea";
import { armarArrastre, CARPETAS } from "./arrastre";
import { asignacionAlMover, carpetaDeLiderNuevo, carpetasParaMover, lideresUbicados } from "./mover-logica";
import { diferir, MOVIDO_MS, workerVivo, type Trabajador } from "./activas";
import { control } from "./control";
import { Acciones, AccionesWorker, CerrarLider, Fila, FilaLider, PliegueTerminados, RESORTE, SettleLider } from "./Fila";
import { Subagentes } from "./Subagentes";
import { archivarTodosSubs, claveSub, corriendo, deClaveSub, SubAbierto, useTicSubagentes, useTodosSubagentes } from "./subagentes-logica";
import type { Subagente } from "../../electron/subagentes";
import { correrGuion } from "./guion";
import { hayOrdenManual, modoOrden, ORDEN0, podar, prioridadPrendida, reordenar, reordenarPaso, type ModoOrden } from "./orden";
import { useRecientes } from "./useRecientes";
import type { Recientes } from "./recientes";
import { usePrioridad } from "./usePrioridad";
import { useTitulos } from "./titulos";
import { BorrarProyecto } from "./BorrarProyecto";
import { Limpiar } from "./Limpiar";
import { Historial } from "./Historial";
import { abreMemoria, BotonMemoria, MemoriaDeLaBarra } from "./memoria-enganche";
import { Reporte } from "./Reporte";
import { entradasLimpiar } from "./limpiar-logica";
import { accionesCarpeta, accionesLider, accionesWorker, type LugarMenu, type Opcion } from "./menu-logica";
import { Menu, Renombre, type ItemMenu } from "./Menu";
import { armarTips, cancelarToqueLargo } from "./tooltip";
import { useAvisosWorkers } from "./useAvisosWorkers";
import { useAvisoRepaso } from "./useAvisoRepaso";
import { useAvisoSenuelo } from "./useAvisoSenuelo";
import { Archivados } from "./Archivados";
import { Calientes, useVencimiento } from "./Calientes";
import { calientesDe, entradasCalientes, sinCalientes, sinSueltos, sueltosCalientes, workersRecorribles } from "./calientes-logica";
import { DeslizarChats } from "./deslizar-chats";
import { separarAnclados } from "./anclados-logica";
import { Fijados } from "./Fijados";
import { contextoDeslizar, entradasFirma, firmaTexto } from "./deslizar-chats-logica";
import { ResumenWorkers } from "./ResumenWorkers";
import { apartar, SIN_APARTAR } from "./sin-terminar";
import { Fallidos, SinTerminar, SinTerminarCtx, type Pliegues } from "./SinTerminar";
import { armarArchivados, buscarArchivados, claveWorkers, fallosVencidos, idsALaVista, resumenWorkers, retener, sePliegan, type Archivado } from "./lista-logica";
import { proximoVencimientoFallo } from "./fallos-vista";
import { registrarFoco, useFocoVentana } from "./ventana-foco";
import { useAlAbrirEspera, useEspera } from "./useEspera";
import { useProgramados } from "../programados";
import { sinPospuestas } from "../programados-logica";
import { AvisosRiel } from "./AvisosRiel";
import { alPedirChat, entrarQueCambio } from "../novedades/control";
import { cerrarRecorrido, useRecorridoEstado, verChat } from "../recorrido/control";
import { EntradaRecorrido } from "../recorrido/Entrada";
import { entrarRecorrido } from "../recorrido/entrar";
import { pasosNuevos } from "../recorrido/nuevos";
import type { PedidoNuevo } from "../recorrido/Conectado";
import { ColaSudoHost } from "../hilo/ColaSudo";
import { es } from "../atajos";
import { abrirSalir } from "../paneles/Salir";
import { abrirAtajos } from "../paneles/Atajos";
import { listaLista } from "../actualizando";
import { useReinicio } from "../reinicio";
import { huboCambio } from "../hilo/cambios";
import { paginasLider } from "../hilo/paginas-lider";
import { alLeerVista, vueltaInicial } from "../volver";
import { copiarConAviso } from "../copiar";
import { CuposRiel } from "./CuposRiel";
import { abiertoEnOtra, type EntradaContextoCupo } from "./cupos-riel-logica";
import { PanelCupo } from "./PanelCupo";
import { PanelTablero } from "../paneles/PanelTablero";
import { contadorPanel } from "../paneles/panel-tablero-logica";
import { useTableroVivo } from "../datos/tablero-vivo";
import { Glifo } from "./Glifo";
import { latir } from "./latido";
import { estiloProyecto, Riel } from "./Riel";
import { Acople, type PanelDef, type RielAcople } from "./Acople";
import { acopleInicialBarra, chatsAbiertoEn, contextoAbiertoEn } from "./acople-barra";
import { ANCHO_RIEL, zonaDe, type PanelId } from "./acople-logica";
import { useAcople, type UseAcople } from "./useAcople";
import { aRiel, actualizarOrdenProyectos, filtrarArbol, hilosArbol, hilosCarpeta, filasCarpeta, QUIETOS_VISTA, segunLista } from "./riel-logica";
import { ListaGrupos } from "./ListaGrupos";
import { armarGrupos, DEMAS, filasDeGrupos, firmaGrupos } from "./grupos-logica";
import { claveGrupo, entradasPlanas, type EntradaPlana } from "./lista-plana-logica";
import { fichasBandeja } from "./bandeja-proyectos-logica";
import { ariaProyecto, contarResumen, estaDesplegada, fichasRiel, filtrarResumen, guardarModo, leerAperturas, leerModo, modoVisto, muestraSinLider, paraIntegrar, proyectoAbierto, verDe, type FichaProyecto, type ModoRiel, type Resumen } from "./riel-lista-logica";
import { LogoCab } from "./Logo";
import { LoBuscado, Resalte } from "./Resalte";
import { pintorDura, pintorEdad } from "../tiempo";
import { Reloj } from "./piezas";
import { avisarVentana, irA, ponerLista, UMBRAL, useVentana } from "./ventana";
import { crearBuscador, ESPERA_TANDA_MS, repartirTope, TANDA, type Buscador } from "./buscador";
import { ubicarAbierto } from "./ver-abierto";
import { useGrafoLider } from "../hilo/flujo/useGrafoLider";
import { workersDelFlujo } from "../hilo/flujo/flujo-logica";
import { traer } from "../perezoso";
import "../hilo/flujo/flujo.css";
import { activosDe } from "../hilo/flujo/flujo-lugar";
import { useLugarFlujo } from "../hilo/flujo/useLugarFlujo";

// El panel de contexto va en un chunk aparte: se carga al abrirlo.
// La vista del hilo (chat del líder, worker, subagente) va en un chunk aparte.
const Dormias = lazy(() => traer("Dormias", () => import("../hilo/dormias/Dormias")).then((m) => ({ default: m.Dormias })));
const Vista = lazy(() => traer("Vista", () => import("../hilo/Vista")).then((m) => ({ default: m.Vista })));
const PantallaRecorrido = lazy(() => traer("Recorrido", () => import("../recorrido/Conectado")).then((m) => ({ default: m.PantallaRecorrido })));
const CompartirHoja = lazy(() => traer("CompartirHoja", () => import("../compartir/CompartirHoja")));
const PanelContexto = lazy(() => traer("PanelContexto", () => import("../paneles/PanelContexto")).then((m) => ({ default: m.PanelContexto })));
const PanelMision = lazy(() => traer("PanelMision", () => import("../paneles/PanelMision")).then((m) => ({ default: m.PanelMision })));
const IndicadorMision = lazy(() => traer("IndicadorMision", () => import("../paneles/PanelMision")).then((m) => ({ default: m.IndicadorMision })));
const ContextoPrivado = lazy(() => traer("ContextoPrivado", () => import("../paneles/ContextoPrivado")).then((m) => ({ default: m.ContextoPrivado })));

const CLAVE_COLAPSADOS = "hilos:barra:colapsados";
const CLAVE_ANCHO = "hilos:barra:ancho";
const CLAVE_ABIERTA = "hilos:barra:abierta";

const ANCHO = 340;
const ANCHO_MIN = 240;
/** Hasta este ancho (px de pantalla de la columna de chats, medida de verdad) es «estrecha»: los chips de modelo van abreviados. */
const ESTRECHA = 340;
/** Hasta este ancho el filtro y «buscar en todo» no entran en el buscador sin cortar su palabra: bajan al renglón de los contadores. */
const APRETADA = 300;
const ANCHO_MAX = 520;
/** Soltar el borde más acá de esto esconde la barra. */
const ANCHO_OCULTAR = 170;

const acotar = (w: number) => Math.max(ANCHO_MIN, Math.min(ANCHO_MAX, Math.round(w)));

function guardado<T>(clave: string, leer: (crudo: string) => T, defecto: T): T {
  if (MODO.datosFijos) return defecto;
  try {
    const crudo = localStorage.getItem(clave);
    return crudo === null ? defecto : leer(crudo);
  } catch {
    return defecto;
  }
}

const guardar = (clave: string, valor: string) => {
  if (!MODO.datosFijos) localStorage.setItem(clave, valor);
};
const anotarFlujoAbierto = (abierto: boolean) => guardar("hilos:flujo:abierto", abierto ? "1" : "0");

const plegadas = (proyectos: string[]) => new Map<string, boolean>(proyectos.map((p) => [p, false]));

type FiltroProyecto = { proyecto: string; plegado: boolean };

/** La ficha clásica se puede combinar con el resumen. El botón y el menú del árbol aíslan el proyecto. */
export function accionesFiltro(
  vigente: string | null,
  setFiltroProy: (filtro: FiltroProyecto | null) => void,
  setFiltroVer: (ver: Resumen | null) => void,
) {
  const verTodos = () => {
    setFiltroProy(null);
    setFiltroVer(null);
  };
  const filtrarProyecto = (proyecto: string | null) => {
    setFiltroProy(proyecto === null ? null : { proyecto, plegado: false });
  };
  const alternarProyecto = (proyecto: string) => {
    if (proyecto === vigente) return verTodos();
    setFiltroVer(null);
    filtrarProyecto(proyecto);
  };
  return { verTodos, filtrarProyecto, alternarProyecto };
}

/** Las cabeceras conservan su lugar aunque el árbol filtrado ya no tenga filas de ese proyecto. */
export function cabecerasDeLista(
  fichas: readonly FichaProyecto[],
  grupos: readonly DatosCarpeta[],
  extras: readonly string[],
) {
  const conResultados = new Set([...grupos.map((g) => g.proyecto), ...extras]);
  return new Map(fichas.map((f) => [f.proyecto, conResultados.has(f.proyecto) ? f : { ...f, apagado: true }]));
}

/** La cabecera y el recorrido del teclado usan la misma decisión. Los pliegues internos conservan sus reglas al filtrar. */
export function despliegueDeLista(
  grupos: readonly DatosCarpeta[],
  fichas: ReadonlyMap<string, FichaProyecto>,
  aperturas: ReadonlyMap<string, boolean>,
  pliegues: ReadonlySet<string>,
  vista: Omit<Parameters<typeof proyectoAbierto>[2], "manual"> & { plegadoEnFiltro?: boolean },
) {
  const carpetas = new Map(grupos.map((g) => [g.proyecto, g]));
  const colapsados = new Set<string>();
  for (const [p, ficha] of fichas) {
    // Plegar después de aislar el proyecto vale sólo mientras se mira ese filtro.
    const plegadoEnFiltro = p === vista.filtroProy && vista.plegadoEnFiltro;
    const manual = plegadoEnFiltro ? false : aperturas.get(p);
    const filtroProy = plegadoEnFiltro ? null : vista.filtroProy;
    if (ficha.apagado || !proyectoAbierto(ficha, carpetas.get(p), { ...vista, manual, filtroProy })) colapsados.add(p);
  }
  const internos = { buscando: vista.buscando, filtrando: !!vista.ver, filtroProy: vista.filtroProy, colapsados, pliegues };
  return (k: string) => k.includes(":") ? estaDesplegada(k, internos) : !colapsados.has(k);
}

/** Lo activo puede ser un hilo (su id) o un líder (`lider:<session_id>`). */
const LIDER = "lider:";
/** El chat de un líder que todavía no existe (Nuevo líder). */
const LIDER_NUEVO = "lider:+";



/** El menú del clic derecho abierto: dónde, sobre qué y en qué nivel. `origen`: a dónde vuelve el foco. */
type MenuAbierto = {
  x: number;
  y: number;
  de: { tipo: "worker"; id: string } | { tipo: "lider"; sid: string } | { tipo: "carpeta"; proyecto: string };
  mover?: boolean;
  origen: HTMLElement | null;
};

/** Renombrando una fila: el id (de un run o un session_id), dónde va el campo y con qué letra. */
type Renombrando = {
  id: string;
  /** Lo que dice ahora (el título puesto, si hay) y lo de siempre (la tarea, o el nombre que da el main). */
  valor: string;
  original: string;
  caja: { left: number; top: number; width: number; height: number };
  letra: string;
  origen: HTMLElement | null;
  /** Es el nombre de un proyecto (no el título de un hilo): se guarda con `fuenteProyectos.renombrar` por su slug. */
  proyecto?: boolean;
};

const NOMBRES0: Nombres = { titulos: {}, proyectos: {}, ocultos: [], anclados: [], orden: ORDEN0 };

/** La rama (el líder con sus workers) de un líder, o `null` si no está a la vista. */
function ramaDe(a: DatosArbol, sid: string): Rama | null {
  for (const r of a.activas) if (r.lider?.id === sid) return r;
  for (const g of a.carpetas) for (const r of [...g.ramas, ...g.espera, ...g.dormidos]) if (r.lider?.id === sid) return r;
  return null;
}

/** Cuánto se puede deshacer un «Quitar todos». */
const PLAZO_DESHACER_MS = 8000;

/** El Settle de un líder a la vista: `null` si no puede (responde o tiene workers vivos), si no las ramas sin integrar. */
function settleDe(r: Rama | null): number | null {
  if (!r?.lider) return null;
  const s = settleLider(r.lider, [...r.vivas, ...r.viejas, ...(r.fallidos ?? [])]);
  return s.puede ? s.ramas : null;
}

/** Lo que trae novedad para el usuario: va en negrita hasta que lo abre. Lo de un líder es para el líder. */
const NOVEDAD: ReadonlySet<Estado> = new Set(["decision", "falta-info", "listo", "murio"]);
const novedad = (h: Hilo, estado: Estado, leidos: Leidos) =>
  !deLider(h) && NOVEDAD.has(estado) && h.frenado_en == null && !((leidos[h.id] ?? 0) >= fin(h));

/** Cómo queda la rama si la acción del panel de Ramas sale bien. */
const TRAS: Record<AccionRama, Estado> = { integrar: "integrado", descartar: "descartado", revertir: "revertido" };

const BOTONES_PIE: [CualPanel, LucideIcon][] = [
  ["ramas", GitBranch],
  ["estadisticas", BarChart3],
  ["registro", History],
  ["tablero", SquareKanban],
];

/** Cómo se ordena lo que no se movió a mano: lo último que se usó arriba, por nombre o agrupado por proyecto. */
const MODOS: [ModoOrden, "orden.recientes" | "orden.az"][] = [
  ["recientes", "orden.recientes"],
  ["az", "orden.az"],
];
const SIN_FILAS: Item[] = [];

/** Siempre el último valor, para los manejadores que se registran una sola vez. */
/** Encargo en otra máquina que no está «conectada» (lo contrario del `manda` de `useRemoto`, Fila.tsx): no se le puede pedir nada. */
const sinMando = (h: Pick<Hilo, "maquina" | "jefe_maquina">, m: Maquinas) => !!h.maquina && !!h.jefe_maquina && !puedeMaquina(m, h.maquina);

/** Para lo que muestra el motivo del rechazo (Pasárselo, Retomar, Arreglar, Actualizar, Seguir con otro modelo). */
function exigirMando(h: Hilo, m: Maquinas) {
  if (sinMando(h, m)) throw new Error(tr(m.otras.find((o) => o.id === h.maquina)?.estado === "soloLectura" ? "maquina.soloLectura" : "maquina.sinConexion", { maquina: nombreMaquina(m, h.maquina) }));
}

function useUltimo<T>(valor: T) {
  const ref = useRef(valor);
  ref.current = valor;
  return ref;
}

/** Desplaza sólo Chats y deja la fila entera debajo de la cabecera fija. */
function mostrarFila(lista: HTMLElement, fila: HTMLElement) {
  const caja = lista.getBoundingClientRect();
  const cab = fila.closest(".proy")?.querySelector<HTMLElement>(".proy-cab");
  const arriba = caja.top + (cab?.offsetHeight ?? 0);
  const r = fila.getBoundingClientRect();
  if (r.top < arriba) lista.scrollTop += r.top - arriba;
  else if (r.bottom > caja.bottom) lista.scrollTop += r.bottom - caja.bottom;
}

export function Barra() {
  // Lo que no es `memo` se re-renderiza desde acá al cambiar de idioma.
  useIdioma();
  // Los selectores de modelo (Seguir con…) se repintan si cambia la tabla (catálogo nuevo, Ajustes).
  useModelosVivos();
  const [hilos, setHilos] = useState<Hilo[] | null>(null);
  const [lideres, setLideres] = useState<Lider[]>([]);
  const [caidos, setCaidos] = useState<Caido[]>([]);
  // El analista de Ramas (B22): viene con los líderes pero no va en la barra.
  const [analista, setAnalista] = useState<Lider | null>(null);
  const [fantasmas, setFantasmas] = useState(() => new Map<string, Lider>());
  const [errorDatos, setErrorDatos] = useState<string | null>(null);
  // Ya llegó la lista de verdad (no la guardada) de workers y de líderes: recién entonces se sabe si lo que quedó abierto sigue existiendo.
  const [listosPa, setListosPa] = useState(false);
  const [listosLideres, setListosLideres] = useState(false);
  const [optimista, setOptimista] = useState(() => new Map<string, Estado>());
  const [errores, setErrores] = useState(() => new Map<string, string>());
  // Lo que dijo `eventos.jsonl` antes de que la lista (~11 s) lo trajera: los que arrancan y los que se frenaron.
  const [llegados, setLlegados] = useState(() => new Map<string, Hilo>());
  const [frenos, setFrenos] = useState(() => new Map<string, number>());
  const [aperturas, setAperturas] = useState(() => {
    // Captura "claude-code": sólo queda abierta la carpeta que se mira.
    if (MODO.captura === "claude-code")
      return plegadas([ACTIVAS, GENERAL, "cauce", "brote", "duna", "eco", "atlas"]).set(MODO.variante === "otras" ? OTRAS : "atlas", true);
    return guardado(CLAVE_COLAPSADOS, leerAperturas, new Map<string, boolean>());
  });
  // Los pliegues abiertos: el "+N" de un líder o "N terminadas" (clave de la rama), o los "N líderes en espera" (`espera:<proyecto>`).
  const [pliegues, setPliegues] = useState(() => new Set<string>(MODO.captura === "claude-code" ? [claveClaude(MODO.variante === "otras" ? OTRAS : "atlas")] : []));
  // Las conversaciones de Claude Code que no son de Trama ("De Claude Code (N)" al final de cada carpeta) y las que se retomaron desde acá.
  const [convsCC, setConvsCC] = useState<ConvClaudeCode[]>([]);
  // El historial de chats: de ahí salen los «Archivados» de cada carpeta.
  const [historialBarra, setHistorialBarra] = useState<ChatHistorial[]>([]);
  const recargarHistorial = useCallback(() => void fuente.historialChats().then(setHistorialBarra, () => {}), []);
  const [abiertasCC, setAbiertasCC] = useState(() => new Set<string>());
  // El panel de consumo (a la derecha): arranca oculto y se recuerda en preferencias.json.
  // (Es el panel de contexto del líder que se mira y sus workers; la preferencia se sigue llamando "consumo".) En el celular nace cerrado.
  const [ancho, setAncho] = useState(() => guardado(CLAVE_ANCHO, (c) => acotar(Number(c) || ANCHO), MODO.variante?.endsWith("-angosta") ? ANCHO_MIN : MODO.variante?.endsWith("-300") ? 300 : ANCHO));
  const acopleInicial = useMemo(
    () =>
      acopleInicialBarra({
        captura: MODO.captura,
        variante: MODO.variante,
        datosFijos: MODO.datosFijos,
        consumo: MODO.consumo,
        vueltaAbierta: vueltaInicial()?.abierta,
        ancho,
        storage: (clave) => {
          try {
            return localStorage.getItem(clave);
          } catch {
            return null;
          }
        },
      }),
    [],
  );
  const acopleCtrl = useAcople(acopleInicial);
  const [consumo, setConsumo] = useState(() => (!esAngosto() ? contextoAbiertoEn(acopleInicial) : MODO.consumo && MODO.captura !== null && (!MODO.real || MODO.captura === "mision")));
  const [abierta, setAbierta] = useState(() => (!esAngosto() ? chatsAbiertoEn(acopleInicial) : vueltaInicial()?.abierta ?? guardado(CLAVE_ABIERTA, (c) => c !== "0", true)));
  const [cerradosAbiertos, setCerradosAbiertos] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  // Lo escrito en el campo vive en `buscador`: teclear repinta sólo el campo, y `busqueda` (lo filtrado) llega después.
  const [buscador] = useState(() => crearBuscador((q, ya) => (ya ? flushSync(() => setBusqueda(q)) : startTransition(() => setBusqueda(q)))));
  useEffect(() => buscador.soltar, [buscador]);
  const [cursor, setCursor] = useState<string | null>(null);
  // Tras un reinicio pedido (o una recarga en el celular) arranca en lo que estaba abierto (src/volver.ts).
  const [activa, setActiva] = useState<string | null>(() => vueltaInicial()?.activa ?? null);
  const [saltoPendiente, setSaltoPendiente] = useState<string | null>(null);
  // El panel del pie que tapa la vista del hilo (Ajustes, Ramas o Estadísticas).
  // «Reportar un bug»: la captura que se sacó al tocar el bicho (`null` si no hubo); sin diálogo abierto, `undefined`.
  const [reporte, setReporte] = useState<{ captura: string | null; origen: HTMLElement | null } | undefined>(MODO.captura === "reporte" ? { captura: null, origen: null } : undefined);
  // Con la bóveda de Privado abierta el reporte no saca captura (la captura se llevaría el chat privado).
  const privadoAbierto = usePrivadoAbierto();
  useActividad();
  const actividadPrivado = actividadGeneral();
  const abrirReporte = async (origen: HTMLElement | null) => {
    if (!puedeReportar(privadoAbierto)) return;
    const captura = await fuente.capturaVentana();
    setReporte({ captura, origen });
  };
  const [panel, setPanel] = useState<CualPanel | null>(() => {
    if (MODO.captura === "privado") return "privado";
    const p = vueltaInicial()?.panel;
    return p && p in PANELES ? (p as CualPanel) : null;
  });
  // El «Más» del pie en el celular: lo que no entra en una columna va a un menú.
  const [menuPie, setMenuPie] = useState<{ x: number; y: number; origen: HTMLElement } | null>(null);
  // Acciones de Ramas que `pa` todavía no terminó.
  const [enCurso, setEnCurso] = useState(() => new Set<string>());
  // Las ramas cuyo Integrar chocó con main: Ramas les ofrece Actualizar.
  const [conflictos, setConflictos] = useState(() => new Set<string>());
  // Qué abrió el usuario y cuándo: lo que terminó después vuelve a ser novedad.
  const [leidos, setLeidos] = useState<Leidos>({});
  // B20: títulos, carpetas elegidas y terminados ocultos (nombres.json), el menú del clic derecho y el renombrar en línea.
  const [nombres, setNombres] = useState<Nombres>(NOMBRES0);
  // `nombres.json` ya se leyó: antes de eso no se fija ninguna carpeta (se pisaría lo ya fijado).
  const [nombresListos, setNombresListos] = useState(false);
  const [carpetasReg, setCarpetasReg] = useState<string[]>([]);
  // Con qué nombre anota el tablero cada carpeta (nombre del registry → slug): se lee al abrir el Tablero.
  const [slugsReg, setSlugsReg] = useState<Record<string, string>>({});
  useEffect(() => publicarSlugs(slugsReg), [slugsReg]);
  const [menu, setMenu] = useState<MenuAbierto | null>(null);
  // El menú de "Recientes" (cómo se ordena y qué muestra la barra), y los filtros: un proyecto del riel y las píldoras de arriba.
  const [menuOrden, setMenuOrden] = useState<{ x: number; y: number; origen: HTMLElement } | null>(null);
  // «Limpiar chats»: el diálogo abierto, de toda la barra o de una carpeta (`proyecto`).
  const [limpiando, setLimpiando] = useState<{ proyecto?: string; origen: HTMLElement | null } | null>(null);
  // «Historial de chats»: la ventana abierta (Ctrl+H o el menú de orden). En la captura `historial` nace abierta.
  const [historial, setHistorial] = useState<{ origen: HTMLElement | null } | null>(MODO.captura === "historial" ? { origen: null } : null);
  // La búsqueda en la memoria (Ctrl+K o la lupa de arriba).
  const [memoria, setMemoria] = useState(false);
  // «Borrar proyecto…»: el diálogo abierto para un proyecto (slug). En la captura `borrar-proyecto` nace abierto.
  const [borrando, setBorrando] = useState<{ slug: string; origen: HTMLElement | null } | null>(MODO.captura === "borrar-proyecto" ? { slug: "atlas", origen: null } : null);
  const [filtroProy, setFiltroProy] = useState<FiltroProyecto | null>(null);
  const [filtroVer, setFiltroVer] = useState<Resumen | null>(null);
  // El riel ancho (lista con palabras) o angosto (fichas): se recuerda entre reinicios. Capturas: `HILOS_VARIANTE=riel-angosto`.
  const [modoRiel, setModoRiel] = useState<ModoRiel>(() => (MODO.datosFijos ? (MODO.variante?.includes("riel-angosto") ? "angosto" : "ancho") : leerModo()));
  // Sin lugar para todo (`useJusto`) el riel se ve angosto solo; agrandarlo ahí vale para esta sesión.
  const rielJusto = useRef(false);
  const [rielAgrandado, setRielAgrandado] = useState(false);
  const alternarModoRiel = useCallback(() => {
    if (rielJusto.current) return setRielAgrandado((a) => !a);
    setModoRiel((m) => {
      const sig = m === "ancho" ? "angosto" : "ancho";
      if (!MODO.datosFijos) guardarModo(sig);
      return sig;
    });
  }, []);
  const [renombrando, setRenombrando] = useState<Renombrando | null>(null);
  // «Seguir con otro modelo» (#1791), desde el menú de un hilo: de quién y con qué modelo venía; el selector se abre sobre la ventana.
  const [seguirDe, setSeguirDe] = useState<{ de: "worker"; id: string; modelo: string } | { de: "lider"; sid: string; modelo: string; proyecto: string; cuenta?: string } | null>(null);
  // "Nueva tarea aquí": la carpeta del líder que está por nacer.
  const nuevaEn = useRef<string | null>(null);
  // Las capturas `HILOS_VARIANTE=<x>-angosta` abren la barra en su ancho mínimo y `<x>-300`, a 300 px.
  const reinicio = useReinicio();
  // Cuántas preguntas esperan al usuario, sin las pruebas (el número del botón del Tablero, en el pie).
  const esperan = useEsperan();
  useEffect(() => alLeerVista(() => vistaAhora.current), []);
  // La entrada «Privado» del pie: sólo si la ventana la tiene (`estado().disponible`). Lee la marca de la bóveda al
  // arrancar y la baja cuando se bloquea, aunque su vista esté cerrada (la vista sólo escucha mientras está montada).
  const [puentePrivado] = useState(() => MODO.captura === "privado" ? puentePrivadoDeCaptura(MODO.variante) : main?.privado);
  const [privadoDisponible, setPrivadoDisponible] = useState(false);
  useEffect(() => {
    const p = puentePrivado;
    if (!p) return;
    let vivo = true;
    void p.estado().then((e) => {
      if (!vivo) return;
      setPrivadoDisponible(mostrarBotonPrivado(e));
      marcarAbierto(e.abierta);
    }, () => {});
    const salir = p.alEvento((e) => {
      anotarActividad(e);
      if (e.tipo === "bloqueada") marcarAbierto(false);
    });
    return () => {
      vivo = false;
      salir();
    };
  }, [puentePrivado]);
  // La pastilla "Falta configurar" abre Ajustes en la categoría que corresponde.
  useEffect(
    () =>
      alPedirAjustes(() => {
        if (esAngosto()) setAbierta(false);
        setPanel("ajustes");
      }),
    [],
  );
  useEffect(
    () =>
      alPedirRamas(() => {
        if (esAngosto()) setAbierta(false);
        setPanel("ramas");
      }),
    [],
  );
  // La tarjeta «Te dejé esto en el tablero» de un chat abre el tablero (él muestra el item, paneles/TableroNuevo.tsx).
  useEffect(
    () =>
      alPedirItem(() => {
        if (esAngosto()) setAbierta(false);
        setPanel("tablero");
      }),
    [],
  );
  // En el celular (src/angosto.ts) se ve una cosa a la vez y `abierta` dice cuál: la lista o lo abierto.
  const angosto = useAngosto();
  // Con ancho intermedio el panel de consumo no cabe al lado de la conversación: la reemplaza (CSS, `data-consumo`) y
  // abrir otra cosa lo suelta (sin tocar lo guardado: con la ventana ancha vuelve al costado).
  const medio = useMedio();
  const acoplado = !angosto;
  const chatsAbierto = chatsAbiertoEn(acopleCtrl.acople);
  const contextoAbierto = contextoAbiertoEn(acopleCtrl.acople);
  const abiertaVista = acoplado ? chatsAbierto : abierta;
  const pocoLugar = useJusto();
  rielJusto.current = pocoLugar && acoplado && chatsAbierto;
  // Con la columna única achicada (lo dice `Acople` al dibujar el riel) la lista no está: quien la abre agranda el riel.
  const rielPlegado = useRef(false);
  const consumoVista = acoplado ? contextoAbierto : consumo;
  // Con Privado abierto se anota como si no hubiera panel: la bóveda no se vuelve a abrir sola al reiniciar.
  const vistaAhora = useRef({ activa, panel: panelParaVolver(panel), abierta: abiertaVista });
  vistaAhora.current = { activa, panel: panelParaVolver(panel), abierta: abiertaVista };
  // Con Ajustes, Tablero, Ramas o Estadísticas abiertos el panel no se ve (queda montado, escondido por CSS: volver no lo recarga).
  const consumoVisible = consumoALaVista(consumoVista, panel);
  // En el celular Misión es el costado derecho del chat: se desliza (`data-mision`), no lo reemplaza.
  const misionAdelante = angosto && !panel && consumo && !abierta;
  const tapa = consumoVisible && medio && !(angosto && !panel);
  const abierto = useRef({ activa, panel });
  useEffect(() => {
    const a = abierto.current;
    abierto.current = { activa, panel };
    if (!acoplado && medio && !MODO.captura && (a.activa !== activa || a.panel !== panel)) setConsumo(false);
  }, [acoplado, medio, activa, panel]);
  const raiz = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const [pedirBuscador, setPedirBuscador] = useState(false);
  const lista = useRef<HTMLDivElement | null>(null);
  const [listaEl, setListaEl] = useState<HTMLDivElement | null>(null);
  // Sólo se desconecta al cambiar de nodo. El marco, el panel y el cajón comparten el punto de lectura.
  const desplazamiento = useRef(0);
  const ponerRefLista = useCallback((el: HTMLDivElement | null) => {
    if (lista.current === el) return;
    if (lista.current) desplazamiento.current = lista.current.scrollTop;
    lista.current = el;
    ponerLista(el);
    if (el) el.scrollTop = desplazamiento.current;
    setListaEl(el);
  }, []);

  // «Estrecha» sale del ancho real de la columna (no de `ancho`, que guarda 320 aunque la columna mida 416 en el marco de paneles).
  const [estrecha, setEstrecha] = useState(false);
  const [apretada, setApretada] = useState(false);
  useEffect(() => {
    if (!listaEl) return;
    const columna = listaEl.closest<HTMLElement>(".barra-col") ?? listaEl;
    const medir = () => {
      const w = columna.getBoundingClientRect().width;
      setEstrecha(w <= ESTRECHA);
      // Con la letra agrandada el buscador necesita más lugar: el corte crece con ella.
      setApretada(w <= APRETADA * Math.max(1, parseFloat(getComputedStyle(document.documentElement).fontSize) / 16));
    };
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(columna);
    // La cabecera mide en `rem`: si cambia la letra, cambia su alto aunque la columna no.
    const cab = columna.closest(".riel")?.querySelector(".riel-cab");
    if (cab) ro.observe(cab);
    return () => ro.disconnect();
  }, [listaEl]);

  // Datos: lo guardado de la vez anterior (si `pa` todavía no contestó), una
  // lectura al abrir y otra cada vez que `pa` avisa.
  useEffect(() => {
    let vivo = true;
    let frescos = false;
    const errorVersion = (v: number) => tr("error.version", { que: "pa --hilos", v, conozco: VERSION });
    void fuente.hilosGuardados().then((r) => {
      if (!vivo || !r || frescos) return;
      if (r.version !== VERSION) return setErrorDatos(errorVersion(r.version));
      setHilos(r.hilos);
    });
    void fuente.leidos().then((l) => vivo && setLeidos({ ...l }));
    void fuente.nombres().then((n) => {
      if (!vivo) return;
      setNombres(n);
      setNombresListos(true);
    });
    // El orden que se cambió arrastrando desde el otro lado (la ventana o el celular).
    const soltarOrden = fuente.alCambiarOrden((orden) => setNombres((n) => ({ ...n, orden })));
    // Lo que se movió, renombró u ocultó desde el otro lado.
    const soltarNombres = fuente.alCambiarNombres((c) => setNombres((n) => ({ ...n, ...c })));
    void fuente.carpetas().then((c) => vivo && setCarpetasReg(c));
    const leer = () => {
      void fuente.hilos().then(
        (r) => {
          if (!vivo) return;
          frescos = true;
          listaLista();
          if (r.version !== VERSION) return setErrorDatos(errorVersion(r.version));
          setErrorDatos(null);
          setListosPa(true);
          setHilos(r.hilos);
          // Lo que la lista ya trae deja de ser de los eventos; lo que pasó su gracia sin aparecer no tiene worker vivo.
          const ids = new Set(r.hilos.map((h) => h.id));
          setLlegados((m) => reconciliarLlegados(m, ids, Math.floor(Date.now() / 1000)));
          const yaFrenados = new Set(r.hilos.filter((h) => h.frenado_en != null || !["trabajando", "colgado", "murio"].includes(h.estado)).map((h) => h.id));
          setFrenos((m) => ([...m.keys()].some((id) => yaFrenados.has(id)) ? new Map([...m].filter(([id]) => !yaFrenados.has(id))) : m));
          // Lo que `pa` ya da por cerrado deja de ser optimista.
          // (Salvo lo que el panel de Ramas tiene a medio hacer: deshacer parte de algo ya cerrado.)
          const hechos = new Set(r.hilos.filter((h) => cerrado(h.estado) && !ultimo.current.enCurso.has(h.id)).map((h) => h.id));
          setOptimista((m) => ([...m.keys()].some((id) => hechos.has(id)) ? new Map([...m].filter(([id]) => !hechos.has(id))) : m));
        },
        (e) => vivo && setErrorDatos(mensaje(e)),
      );
    };
    leer();
    const soltar = fuente.alCambiarHilos(leer);
    // Un arranque que la lista todavía no nombra se revisa con la próxima lista leída después de su gracia (una sola lectura por
    // tanda: cada arranque corre el plazo). Así un worker que nunca llegó a existir deja de pintarse aunque no pase nada más.
    let repaso: number | undefined;
    const repasarArranques = () => {
      window.clearTimeout(repaso);
      repaso = window.setTimeout(leer, (GRACIA_LLEGADO_S + 1) * 1000);
    };
    const soltarEventos = fuente.alEventoPa((es) => {
      for (const e of es) {
        if (e.tipo === "inicio") {
          setLlegados((m) => (m.has(e.id) ? m : new Map(m).set(e.id, llegadoDeEvento(e))));
          repasarArranques();
        } else if (e.tipo === "parar") setFrenos((m) => (m.get(e.id) === e.ts ? m : new Map(m).set(e.id, e.ts)));
      }
    });
    // Líderes: del statusline, que avisa solo cuando cambia.
    const ponerLideres = (r: RespuestaLideres) => {
      if (!vivo) return;
      setListosLideres(true);
      setLideres(r.version === VERSION ? r.lideres : []);
      if (r.version === VERSION) paginasLider.depurar([...r.lideres, ...(r.caidos ?? [])].map((l) => l.id), ["", ...(r.maquinas ?? [])]);
      const cs = r.version === VERSION ? (r.caidos ?? []) : [];
      // Casi siempre los mismos (o ninguno): el arreglo de antes, para no rearmar el árbol.
      setCaidos((antes) => (JSON.stringify(antes) === JSON.stringify(cs) ? antes : cs));
      setAnalista(r.version === VERSION ? (r.analista ?? null) : null);
    };
    void fuente.lideres().then(ponerLideres, () => {});
    const soltarLideres = fuente.alCambiarLideres(ponerLideres);
    return () => {
      vivo = false;
      window.clearTimeout(repaso);
      soltar();
      soltarEventos();
      soltarLideres();
      soltarOrden();
      soltarNombres();
    };
  }, []);

  // Ajustes se baja en un rato libre, ya con la lista a la vista: abrirlo no espera al módulo. En el celular, recién al ir hacia su botón.
  const conLista = hilos !== null;
  useEffect(() => {
    if (!conLista || !esVentana() || typeof requestIdleCallback !== "function") return;
    const id = requestIdleCallback(precargarAjustes, { timeout: 3000 });
    return () => cancelIdleCallback(id);
  }, [conLista]);

  // Captura con datos de `pa`: el main saca la foto cuando ya están pintados.
  useEffect(() => {
    if (hilos && !MODO.fixtures && MODO.captura && !errorDatos) main?.pintado();
  }, [hilos, errorDatos]);

  // El título que puso el usuario gana sobre la tarea y el nombre en todos lados (barra, vista, Ramas, búsqueda).
  // Y se le suma lo que dijeron los eventos y la lista todavía no: el que arranca ("Arrancando…") y el que se frenó.
  const vistos = useMemo(() => {
    if (!hilos) return hilos;
    const ahora = Math.floor(Date.now() / 1000);
    return unirHilos(hilos, llegados, ahora).map((h) => {
      const t = frenos.get(h.id);
      // Frenar lo deja `murio` en la lista; hasta que llega, el evento ya lo dijo.
      if (t !== undefined && h.frenado_en == null && (h.estado === "trabajando" || h.estado === "colgado" || h.estado === "murio"))
        h = { ...h, estado: "murio", frenado_en: t, murio_en: h.murio_en ?? t, arrancando: false };
      if (nombres.titulos[h.id]) return { ...h, tarea: nombres.titulos[h.id] };
      // El que puso `pa --titulo` manda; sin él, un brief largo se ve por su objetivo (sin las líneas de reglas). La vista del worker sigue mostrando la tarea entera.
      if (h.titulo) return h;
      const titulo = tituloTarea(h.tarea);
      return titulo && titulo !== h.tarea ? { ...h, titulo } : h;
    });
  }, [hilos, llegados, frenos, nombres.titulos]);
  const todos = useMemo(() => vistos ?? [], [vistos]);
  // Con los que quedaron sin proceso y dejaron workers a la vista (`lideresSinProceso`): siguen en la barra.
  // Los subagentes que corren de cada sesión: con alguno, el líder está activo (no enfriándose).
  const subagentes = useTodosSubagentes();
  const ticSub = useTicSubagentes(subagentes);
  // Las conversaciones pospuestas (electron/programados.ts) no se ven hasta su hora: ni en la barra, ni en "te espera".
  const { pospuestos } = useProgramados();
  const lideresVistos = useMemo(() => {
    const ahora = Math.floor(Date.now() / 1000);
    const todosLideres = [...lideres, ...lideresSinProceso(todos, { lideres, caidos, optimista, ahora })].map((l) => {
      const n = corriendo(subagentes[l.id] ?? [], ahora).length;
      const nombre = nombres.titulos[l.id];
      return nombre || n ? { ...l, ...(nombre ? { nombre } : null), ...(n ? { subagentes: n } : null) } : l;
    });
    return sinPospuestas(todosLideres, pospuestos);
  }, [lideres, todos, caidos, optimista, nombres.titulos, subagentes, ticSub, pospuestos]);
  const mover = useMemo(() => new Map(Object.entries(nombres.proyectos)), [nombres.proyectos]);
  const fijadas = useMemo(() => new Map(Object.entries(nombres.fijadas ?? {})), [nombres.fijadas]);
  const ocultos = useMemo(() => new Set(nombres.ocultos), [nombres.ocultos]);
  // El `titulo` del registry de cada carpeta: se ve y se busca por él.
  const titulosReg = useTitulos();
  const titulos = useMemo(() => new Map(Object.entries(titulosReg)), [titulosReg]);
  // Los proyectos del registry (ruta y slug), y de ellos los retirados con reemplazo: lo que corrió ahí se ve en la carpeta del reemplazo.
  const proyectosReg = useProyectos();
  const reemplazos = useMemo(() => new Map([...mapaQuitados(proyectosReg, GENERAL), ...mapaReemplazos(proyectosReg)]), [proyectosReg]);
  // Los líderes settleados (en `leidos.json` con el prefijo `settle:`): no se ven hasta que tengan actividad nueva.
  const settleados = useMemo(() => settleadosDe(leidos), [leidos]);
  // "Activas" y proyectos que flotan (prendido de fábrica): no se reacomoda nada mientras el usuario mira la lista (mouse encima, foco adentro, un arrastre o un menú abierto).
  const [mirando, setMirando] = useState({ mouse: false, foco: false, arrastre: false });
  const porPrioridad = prioridadPrendida(nombres.orden);
  // Los workers que siguen en marcha: un líder con alguno es de "Activas", y su proyecto flota aunque no tenga líder caliente.
  const trabajadores = useMemo<Trabajador[]>(
    () => todos.map((h) => ({ jefe_id: h.jefe_id ?? null, proyecto: dondeSeVe(h.proyecto, reemplazos), vivo: workerVivo({ estado: estadoVisto(h, optimista.get(h.id)), en_cola: h.en_cola, espera_cupo: h.espera_cupo }) })).filter((w) => w.vivo),
    [todos, optimista, reemplazos],
  );
  // Cuántas veces se movió un chat desde la última calma: mientras no es 0, la lista no se congela (`diferir`).
  const [movido, setMovido] = useState(0);
  useEffect(() => {
    if (!movido) return;
    const id = setTimeout(() => setMovido(0), MOVIDO_MS);
    return () => clearTimeout(id);
  }, [movido]);
  const congelada = diferir({ ...mirando, menu: menu !== null, movido: movido > 0 });
  const prioridad = usePrioridad(porPrioridad, lideresVistos, trabajadores, congelada);
  // El orden por lo último que se usó (o por nombre): la actividad también se congela mientras se mira la lista.
  const ubicados = useMemo(() => lideresUbicados(lideresVistos, mover, fijadas, reemplazos), [lideresVistos, mover, fijadas, reemplazos]);
  const recientes = useRecientes(true, ubicados, todos, convsCC, congelada);
  // Lo compartido desde otra app del celular, que espera un chat.
  const [compartido, soltarCompartido] = useCompartido();
  // Sin polling: "en espera hace 30 min" se recalcula cuando cambia algo (datos, líderes, búsqueda).
  const arbolBruto = useMemo(
    () => armarArbol(todos, { optimista, lideres: lideresVistos, settleados, busqueda, mover, reemplazos, fijadas, ocultos, titulos, caidos, orden: nombres.orden, prioridad, recientes, sinActivas: true, ahora: Math.floor(Date.now() / 1000) }),
    [todos, optimista, busqueda, lideresVistos, settleados, mover, reemplazos, fijadas, ocultos, titulos, caidos, nombres.orden, prioridad, recientes],
  );
  // La carpeta que la barra decide sola (por los workers o el primer mensaje) se guarda con el líder y ya no se recalcula: no salta
  // cuando un worker aparece o se va, ni cuando el registry o el transcript no se pudieron leer un instante. Sólo con las listas ya cargadas.
  useEffect(() => {
    if (!listosPa || !listosLideres || !nombresListos || arbolBruto.decididas.size === 0) return;
    const nuevas = [...arbolBruto.decididas];
    setNombres((n) => ({ ...n, fijadas: { ...n.fijadas, ...Object.fromEntries(nuevas) } }));
    for (const [sid, slug] of nuevas) fuente.guardarFijada(sid, slug);
  }, [arbolBruto.decididas, listosPa, listosLideres, nombresListos]);
  // Lo ya resuelto (relanzado, integrado, descartado, visto, contestado) no pide atención: `atencion-vigente.ts`.
  const resueltos = useMemo(() => resueltosDe(todos.map((h) => ({ h, estado: estadoVisto(h, optimista.get(h.id)) })), leidos), [todos, optimista, leidos]);
  const buscando = busqueda.trim() !== "";
  /** Cuántos chats de esta búsqueda ya se dibujaron (`repartirTope`). */
  const [tanda, setTanda] = useState({ q: "", n: TANDA });
  // Los fallos se ven en la lista 5 min desde que la ventana tuvo el foco (`fallos-vista.ts`); después, sólo en el chip y en el chat.
  useEffect(() => {
    if (MODO.variante === "vencido") registrarFoco(true, 1);
  }, []);
  const foco = useFocoVentana();
  const [ticFallos, setTicFallos] = useState(0);
  const items = useMemo(() => todos.map((h) => ({ h, estado: estadoVisto(h, optimista.get(h.id)) })), [todos, optimista]);
  const vencidos = useMemo(() => fallosVencidos(items, Math.floor(Date.now() / 1000), foco), [items, foco, ticFallos]);
  useEffect(() => {
    const ahora = Math.floor(Date.now() / 1000);
    const proximo = proximoVencimientoFallo(items.filter((it) => esFallo(it, ahora)).map((it) => fin(it.h)), ahora, foco);
    if (proximo === null) return;
    const id = setTimeout(() => setTicFallos((n) => n + 1), Math.max(0, proximo * 1000 - Date.now()) + 100);
    return () => clearTimeout(id);
  }, [items, foco, ticFallos]);
  // Lo que no sube a la vista: lo resuelto y lo vencido. Filtrando por «falló» se ven todos.
  const resueltosLista = useMemo(
    () => filtroVer === "necesita" || vencidos.size === 0 ? resueltos : new Set([...resueltos, ...vencidos]),
    [resueltos, vencidos, filtroVer],
  );
  const pendienteAbierto = activa === saltoPendiente ? saltoPendiente : null;
  const resueltosParaFilas = useMemo(() => {
    // Al saltar a un fallo se marca visto enseguida. Conservá su fila mientras se mira ese chat.
    if (pendienteAbierto === null || !resueltosLista.has(pendienteAbierto)) return resueltosLista;
    const paraMostrar = new Set(resueltosLista);
    paraMostrar.delete(pendienteAbierto);
    return paraMostrar;
  }, [resueltosLista, pendienteAbierto]);
  // Un solo modo: debajo de cada líder, lo que trabaja o pide algo; lo terminado, plegado en "N terminados" (`plegarTerminados`).
  // Lo que falló queda a la vista igual (`aRiel`). Los proyectos que piden atención van primero, salvo mirando la lista: la foto se congela.
  const ordenProyectos = useRef<string[]>([]);
  const ordenVisto = useRef(nombres.orden);
  /** La carpeta de la barra de un líder (la elegida a mano o la que le tocó), `undefined` si está en la general. Para liderCreado. */
  const carpetaDeLider = useRef<(sid: string) => string | undefined>(() => undefined);
  // Lo que no terminó y no pide nada sale de la vista (`sin-terminar.ts`). Buscando no se aparta: los resultados van enteros.
  const fallosDeLider = useMemo(() => {
    if (pendienteAbierto === null || !resueltos.has(pendienteAbierto)) return resueltos;
    return new Set([...resueltos].filter((id) => id !== pendienteAbierto));
  }, [resueltos, pendienteAbierto]);
  const [arbol, apartados] = useMemo(() => {
    const entero = aRiel(plegarTerminados(arbolBruto), resueltosParaFilas);
    const aparte = buscando ? null : apartar(entero, fallosDeLider);
    const a = aparte?.arbol ?? entero;
    const ordenAnterior = ordenVisto.current;
    ordenVisto.current = nombres.orden;
    if (!porPrioridad || buscando) return [a, aparte ?? SIN_APARTAR] as const;
    ordenProyectos.current = actualizarOrdenProyectos(ordenProyectos.current, a.carpetas, congelada, ordenAnterior, nombres.orden, resueltosLista);
    return [{ ...a, carpetas: segunLista(a.carpetas, ordenProyectos.current) }, aparte ?? SIN_APARTAR] as const;
  }, [arbolBruto, resueltosLista, resueltosParaFilas, fallosDeLider, porPrioridad, buscando, congelada, nombres.orden]);
  carpetaDeLider.current = (sid) => {
    const p = nombres.proyectos[sid] ?? arbol.lideres.get(sid)?.proyecto;
    return p && p !== GENERAL ? p : undefined;
  };
  // El riel se arma sin buscar: buscando se apagan los proyectos sin resultados, no se van.
  const arbolSinBuscar = useMemo(() => {
    if (!buscando) return arbol;
    const a = armarArbol(todos, { optimista, lideres: lideresVistos, settleados, mover, reemplazos, fijadas, ocultos, titulos, caidos, orden: nombres.orden, prioridad, recientes, sinActivas: true, ahora: Math.floor(Date.now() / 1000) });
    const b = aRiel(plegarTerminados(a), resueltosLista);
    // Buscando, el riel conserva el orden que traía: los proyectos no saltan de lugar al escribir.
    return porPrioridad ? { ...b, carpetas: segunLista(b.carpetas, ordenProyectos.current) } : b;
  }, [buscando, arbol, porPrioridad, todos, optimista, lideresVistos, settleados, mover, reemplazos, ocultos, titulos, caidos, nombres.orden, prioridad, recientes, resueltosLista]);
  // Lo que pide atención (falló, pide decisión, un líder que espera): las píldoras de arriba de la lista. Buscando no cambian: siguen diciendo lo que hay.
  const pend = useMemo(() => pendientes(arbolSinBuscar, resueltos), [arbolSinBuscar, resueltos]);
  // Un filtro por algo que ya no existe no filtra (se integró el último, ya no falla nada).
  // Las ramas que quedaron para integrar y la cuenta de cada renglón del resumen: de todo, sin lo buscado.
  const integrar = useMemo(() => paraIntegrar(arbolSinBuscar.carpetas, arbolSinBuscar.cerrados), [arbolSinBuscar]);
  // La cuenta, las fichas del riel y el filtro miran lo mismo: un fallo de hace más de 5 min sigue contando y sigue con su ×.
  const ctxResumen = useMemo(() => ({ resueltos, integrar }), [resueltos, integrar]);
  const cuentasResumen = useMemo(() => contarResumen(arbolSinBuscar.carpetas, ctxResumen), [arbolSinBuscar, ctxResumen]);
  const verVigente = verDe(filtroVer, cuentasResumen);
  // En 0 se suelta del todo: si quedara guardado, volvería a filtrar solo (y a esconder chats) cuando aparezca otro.
  useEffect(() => {
    if (filtroVer && !verVigente) setFiltroVer(null);
  }, [filtroVer, verVigente]);
  // Las de Claude Code, cada una en su carpeta, sin las que ya son líderes de la barra; y las carpetas con conversaciones que todavía no tienen sección.
  const porCarpetaCC = useMemo(() => {
    const ocultas = new Set([...arbol.lideres.keys(), ...fantasmas.keys(), ...abiertasCC]);
    return repartirClaude(convsCC, ocultas);
  }, [convsCC, arbol.lideres, fantasmas, abiertasCC]);
  // Las carpetas que sólo tienen conversaciones de Claude Code: tienen su lugar en el riel aunque se esté buscando.
  // Los archivados a mano, por carpeta: del historial (los de la app) y los de terminal que esconde el Settle.
  const archivados = useMemo(
    () =>
      armarArchivados({
        historial: historialBarra,
        terminales: lideresVistos,
        settleados,
        ocultos: new Set([...arbol.lideres.keys(), ...fantasmas.keys(), ...abiertasCC]),
        carpetaDe: (sid, p) => dondeSeVe(nombres.proyectos[sid] ?? nombres.fijadas?.[sid] ?? p, reemplazos),
        titulos: nombres.titulos,
      }),
    [historialBarra, lideresVistos, settleados, arbol.lideres, fantasmas, abiertasCC, nombres.proyectos, nombres.fijadas, nombres.titulos, reemplazos],
  );
  const nombreDeTira = useCallback((p: string) => (p === OTRAS ? tr("barra.otrasCarpetas") : nombreCarpeta(p, MODO.usuario, tr("barra.home"), titulos.get(p))), [titulos]);
  const archivadosHallados = useMemo(() => (buscando ? buscarArchivados(archivados, busqueda, nombreDeTira) : archivados), [archivados, buscando, busqueda, nombreDeTira]);
  // Las carpetas que sólo tienen conversaciones de Claude Code o archivados: tienen su lugar en el riel aunque se esté buscando.
  const extrasRiel = useMemo(() => {
    const enBarra = new Set(arbolSinBuscar.carpetas.map((g) => g.proyecto));
    const cc = carpetasExtra(porCarpetaCC, enBarra);
    const solo = [...archivados.keys()].filter((k) => !enBarra.has(k) && !cc.includes(k));
    return [...cc, ...solo].sort((a, b) => Number(a === OTRAS) - Number(b === OTRAS));
  }, [porCarpetaCC, arbolSinBuscar, archivados]);
  const fichas = useMemo(
    () =>
      fichasRiel(arbolSinBuscar.carpetas, ctxResumen, {
        conResultados: buscando ? new Set([...arbol.carpetas.map((g) => g.proyecto), ...archivadosHallados.keys()]) : null,
        extras: extrasRiel,
        titulos: nombres.titulos,
      }),
    [arbolSinBuscar, buscando, arbol, archivadosHallados, ctxResumen, extrasRiel, nombres.titulos],
  );
  // La búsqueda también encuentra proyectos que sólo tienen hilos cerrados y no figuran en el riel.
  const fichasLista = useMemo(() => {
    if (!buscando) return fichas;
    const conocidas = new Set(fichas.map((f) => f.proyecto));
    const faltan = arbol.carpetas.filter((g) => !conocidas.has(g.proyecto));
    return [...fichas, ...fichasRiel(faltan, ctxResumen, { titulos: nombres.titulos })];
  }, [buscando, fichas, arbol, ctxResumen, nombres.titulos]);
  // Un proyecto que ya no está (se archivó lo último que tenía) deja de filtrar.
  const filtroVigente = filtroProy && fichasLista.some((x) => x.proyecto === filtroProy.proyecto) ? filtroProy.proyecto : null;
  // La bandeja de proyectos de arriba de la lista: todos los proyectos a la vista (también los que sólo se ven buscando).
  const bandeja = useMemo(
    () => fichasBandeja(arbolSinBuscar, { resueltos: resueltosLista, ahora: Math.floor(Date.now() / 1000) }, [...extrasRiel, ...fichasLista.map((f) => f.proyecto)], nombres.orden.carpetas),
    [arbolSinBuscar, resueltosLista, extrasRiel, fichasLista, nombres.orden.carpetas],
  );
  // Lo que se ve con los filtros. `arbol` sigue siendo el de todo: dice quién es quién, y lo abierto no depende de lo que se filtra.
  const arbolVisto = useMemo(
    () => filtrarResumen(filtrarArbol(arbol, filtroVigente), verVigente, { resueltos: resueltosParaFilas, integrar }),
    [arbol, filtroVigente, verVigente, resueltosParaFilas, integrar],
  );
  // Los fijados van arriba de todo y sólo ahí: «Calientes», los sueltos y los grupos parten de `arbolResto`. Con un filtro del resumen
  // puesto no se separan: esa vista es para actuar y cada chat tiene que mostrar sus workers.
  const { anclados: fijados, resto: arbolResto } = useMemo(
    () => (verVigente ? { anclados: [], resto: arbolVisto } : separarAnclados(arbolVisto, nombres.anclados)),
    [arbolVisto, nombres.anclados, verVigente],
  );
  // «Calientes» (arriba de la lista): los chats que esperan, corren o tienen el caché tibio, con lo que dejan los filtros. Buscando no hay
  // bloque (la búsqueda muestra todo en la lista). Cada chat va sólo ahí: la lista de abajo parte del árbol sin ellos.
  const ticCalientes = useVencimiento(lideresVistos, arbolVisto.carpetas);
  const calientes = useMemo(() => (buscando ? [] : calientesDe(arbolResto.carpetas, Math.floor(Date.now() / 1000))), [arbolResto, buscando, ticCalientes]);
  // Y los chats sueltos (sin líder) que esperan una decisión o corren: también arriba, con los calientes.
  const sueltos = useMemo(() => (buscando ? [] : sueltosCalientes(arbolResto.carpetas, resueltosParaFilas)), [arbolResto, buscando, resueltosParaFilas]);
  const arbolLista = useMemo(() => sinSueltos(sinCalientes(arbolResto, calientes), sueltos), [arbolResto, calientes, sueltos]);
  const [calPlegados, setCalPlegados] = useState<ReadonlySet<string>>(new Set());
  const plegarCaliente = useCallback((sid: string) => setCalPlegados((s) => (s.has(sid) ? new Set([...s].filter((k) => k !== sid)) : new Set(s).add(sid))), []);
  // Con el mouse encima nada se va de la lista: lo que se iba espera a que salga (`retener`).
  const vistosRef = useRef<ReadonlySet<string>>(new Set());
  const arbolQuieto = useMemo(() => {
    const a = mirando.mouse && !buscando && !verVigente ? retener(arbolLista, vistosRef.current) : arbolLista;
    vistosRef.current = idsALaVista(a);
    return a;
  }, [arbolLista, mirando.mouse, buscando, verVigente]);
  const { carpetas: grupos, cerrados } = arbolQuieto;
  // Filtrando por «falló» o «espera» los archivados no van.
  const archivadosDe = (p: string): readonly Archivado[] => (verVigente ? SIN_ARCHIVADOS : (archivadosHallados.get(p) ?? SIN_ARCHIVADOS));
  const extrasCC = useMemo(
    () => {
      if (verVigente) return [];
      const enLista = new Set(grupos.map((g) => g.proyecto));
      // Buscando sólo entran las carpetas con archivados que coinciden.
      const claves = buscando ? [...archivadosHallados.keys()] : extrasRiel;
      return claves.filter((k) => !enLista.has(k) && (!filtroVigente || k === filtroVigente));
    },
    [extrasRiel, grupos, archivadosHallados, buscando, verVigente, filtroVigente],
  );
  const sidActivo = activa?.startsWith(LIDER) && activa !== LIDER_NUEVO ? activa.slice(LIDER.length) : null;
  const deSub = deClaveSub(activa);
  const seleccion = sidActivo ?? deSub?.sid ?? (activa === LIDER_NUEVO ? null : activa);
  const fichaPorProyecto = useMemo(() => cabecerasDeLista(fichasLista, grupos, extrasCC), [fichasLista, grupos, extrasCC]);
  const grupoPorProyecto = useMemo(() => new Map(grupos.map((g) => [g.proyecto, g])), [grupos]);
  const desplegada = useMemo(
    () => despliegueDeLista(grupos, fichaPorProyecto, aperturas, pliegues, {
      seleccion, buscando, filtroProy: filtroVigente, plegadoEnFiltro: filtroProy?.plegado, ver: verVigente, ahora: Math.floor(Date.now() / 1000),
    }),
    [grupos, fichaPorProyecto, aperturas, pliegues, seleccion, buscando, filtroVigente, filtroProy, verVigente],
  );
  const verCerrados = cerradosAbiertos;
  // Los workers de un chat se pliegan en una línea cuando son más de 2 (no filtrando, ni con uno de ellos abierto).
  const workersPlegados = (r: Rama) => !verVigente && sePliegan(r) && !desplegada(claveWorkers(r.lider!.id)) && !r.vivas.some((it) => it.h.id === activa);
  // En la isla plana los workers de un líder van siempre en su línea «N workers», plegada de fábrica (salvo filtrando, o con uno de ellos abierto).
  const workersPlanaPlegados = (r: Rama) => !verVigente && !!r.lider && r.vivas.length > 0 && !desplegada(claveWorkers(r.lider.id)) && !r.vivas.some((it) => it.h.id === activa);
  // Con «Todos» elegido en la bandeja y sin buscar, debajo de «Calientes» va la isla plana «Anteriores»; con un proyecto elegido, sólo ese proyecto.
  const plano = !buscando && filtroVigente === null;
  const entradasPlana = useMemo(() => (plano ? entradasPlanas(grupos, nombres.orden, recientes) : []), [plano, grupos, nombres.orden, recientes]);
  // Cada proyecto una sola vez, con sus chats calientes a la vista; lo demás va plegado de fábrica y cada grupo recuerda lo que se eligió.
  const porNombre = modoOrden(nombres.orden) === "az";
  const { vivos, demas } = useMemo(() => {
    if (!plano) return { vivos: [], demas: [] };
    const proyectos = bandeja.map((f) => f.proyecto);
    if (porNombre) proyectos.sort((a, b) => nombreDeTira(a).localeCompare(nombreDeTira(b)));
    return armarGrupos({
      calientes, sueltos, frias: entradasPlana, proyectos, manual: nombres.orden.carpetas, lideres: nombres.orden.lideres,
      otros: verVigente ? undefined : (p) => (porCarpetaCC.get(p)?.length ?? 0) + (archivados.get(p)?.length ?? 0),
      noTerminados: verVigente ? undefined : (p) => apartados.porProyecto.get(p)?.length ?? 0,
      resueltos: resueltosParaFilas,
    });
  }, [plano, bandeja, porNombre, nombreDeTira, calientes, sueltos, entradasPlana, nombres.orden, verVigente, porCarpetaCC, archivados, apartados, resueltosParaFilas]);
  const grupoAbierto = (p: string) => !!verVigente || aperturas.get(claveGrupo(p)) === true;
  // «Demás proyectos» es un renglón que se despliega y recuerda cómo quedó. Sin elegir, arranca cerrado, salvo que no haya nada caliente ni
  // fijado (no quedaría nada a la vista). Filtrando por un resumen va abierto.
  const demasAbierto = !!verVigente || (aperturas.get(claveGrupo(DEMAS)) ?? (vivos.length === 0 && fijados.length === 0));
  const gruposDibujados = demasAbierto ? [...vivos, ...demas] : vivos;
  const ordenDibujado = [...vivos, ...demas].map((g) => g.proyecto);
  const manual = hayOrdenManual(nombres.orden);
  const ordenChats = useMemo(
    () => [
      ...fijados.map((f) => ({ clave: `l:${f.lider.id}`, bloque: "fij" as const })),
      ...(plano ? firmaGrupos(vivos, demasAbierto ? demas : [], grupoAbierto, activa) : entradasFirma(entradasCalientes(calientes, sueltos), [])),
    ],
    [fijados, calientes, sueltos, plano, vivos, demas, verVigente, aperturas, activa],
  );
  const firmaChats = useMemo(() => firmaTexto(ordenChats), [ordenChats]);
  const corteChats = useMemo(
    () =>
      contextoDeslizar({
        filtro: filtroVigente,
        ver: verVigente,
        modo: modoOrden(nombres.orden),
        prioridad: prioridadPrendida(nombres.orden),
        calPlegados,
        pliegues,
        aperturas,
        angosto,
      }),
    [filtroVigente, verVigente, nombres.orden, calPlegados, pliegues, aperturas, angosto],
  );
  const animarChats = Boolean(hilos) && listosLideres && nombresListos && (listosPa || errorDatos !== null) && !buscando && !mirando.arrastre && !MODO.captura;
  // El teclado recorre en el orden en que se ve: primero los workers de las islas de «Calientes» (y los sueltos que esperan), después la isla plana
  // o el proyecto elegido.
  const visibles = [
    ...(plano
      ? [...filasDeGrupos(gruposDibujados, { abierto: grupoAbierto, activa, calPlegados, plegados: workersPlanaPlegados }), ...(verCerrados ? cerrados : [])]
      : [...workersRecorribles(calientes, calPlegados, sueltos), ...filasVisibles(arbolQuieto, desplegada, verCerrados, buscando, workersPlegados)]),
  ];
  const virtual = visibles.length > UMBRAL;

  const maquinas = useMaquinas();
  const ultimo = useUltimo({ maquinas, hilos, optimista, visibles, grupos, desplegada, cursor, activa, busqueda, panel, enCurso, arbol, orden: nombres.orden, lideresVistos, carpetasReg, titulos, recientes, ordenDibujado, quietos: new Set(demas.map((g) => g.proyecto)) });

  // Integrar, Descartar y Deshacer del panel de Ramas: optimistas como Cerrar.
  const actuar = useCallback(
    (id: string, accion: AccionRama) => {
      const { hilos, enCurso, maquinas } = ultimo.current;
      const h = hilos?.find((x) => x.id === id);
      if (!h || enCurso.has(id) || sinMando(h, maquinas)) return;
      const sin = <V,>(m: Map<string, V>) => new Map([...m].filter(([k]) => k !== id));
      setOptimista((m) => new Map(m).set(id, TRAS[accion]));
      setErrores((m) => (m.has(id) ? sin(m) : m));
      setConflictos((c) => (c.has(id) ? new Set([...c].filter((k) => k !== id)) : c));
      setEnCurso((s) => new Set(s).add(id));
      fuentePaneles
        .rama(accion, h)
        .catch((e) => {
          // Chocó con main: la fila ofrece Actualizar.
          if (rcDe(e) === RC_CONFLICTO) setConflictos((c) => new Set(c).add(id));
          setOptimista(sin);
          setErrores((m) => new Map(m).set(id, mensaje(e)));
        })
        .finally(() => setEnCurso((s) => new Set([...s].filter((k) => k !== id))));
    },
    [ultimo],
  );

  const cerrar = useCallback(
    (id: string, como: Como = "settle") => {
      const { hilos, optimista, arbol, maquinas } = ultimo.current;
      const h = hilos?.find((x) => x.id === id);
      if (h && sinMando(h, maquinas)) return;
      const estado = h && (optimista.get(id) ?? h.estado);
      // Lo de un líder a la vista se va con el Settle del líder.
      if (!h || !estado || !settleWorker(h, estado, arbol.aCargo)) return;
      // Lo que murió no va por `--integrar --tests` a ciegas: Quitar, o Integrar si el usuario lo elige.
      const salida = salidaDe(h, estado);
      if (salida === "elegir" && como === "integrar") return actuar(id, "integrar");
      // Con commits, el Settle a secas (la tecla "c") no elige por el usuario.
      if (salida === "elegir" && como === "settle") return;
      if (salida !== "settle" && comoQuitar(h) === "descartar") return actuar(id, "descartar");
      // Settle optimista: la fila se va ya; si `pa` falla, vuelve con el error en línea.
      // Lo de un líder sólo se archiva (su rama es del líder); lo de la app con rama se integra.
      // Lo que murió sin rama también se archiva (`comoSettle` sin rama).
      setOptimista((m) => new Map(m).set(id, comoSettle(h) === "integrar" ? "integrado" : "archivado"));
      setErrores((m) => (m.has(id) ? new Map([...m].filter(([k]) => k !== id)) : m));
      fuente.cerrar(h).catch((e) => {
        setOptimista((m) => new Map([...m].filter(([k]) => k !== id)));
        setErrores((m) => new Map(m).set(id, mensaje(e)));
      });
    },
    [ultimo, actuar],
  );

  const puedeIntegrarHilo = useCallback(
    (id: string): boolean => {
      const { hilos, optimista, enCurso, arbol, maquinas } = ultimo.current;
      const h = hilos?.find((x) => x.id === id);
      if (!h || enCurso.has(id) || sinMando(h, maquinas)) return false;
      const estado = optimista.get(id) ?? h.estado;
      if (estado !== "listo" && estado !== "entregado") return false;
      return settleWorker(h, estado, arbol.aCargo) && salidaDe(h, estado) === "settle" && comoSettle(h) === "integrar";
    },
    [ultimo],
  );

  const integrarHilo = useCallback(
    async (id: string): Promise<void> => {
      if (!puedeIntegrarHilo(id)) return;
      const h = ultimo.current.hilos?.find((x) => x.id === id);
      if (!h) return;
      setOptimista((m) => new Map(m).set(id, "integrado"));
      setErrores((m) => (m.has(id) ? new Map([...m].filter(([k]) => k !== id)) : m));
      setEnCurso((s) => new Set(s).add(id));
      try {
        await fuente.cerrar(h);
      } catch (e) {
        setOptimista((m) => new Map([...m].filter(([k]) => k !== id)));
        setErrores((m) => new Map(m).set(id, mensaje(e)));
        throw e;
      } finally {
        setEnCurso((s) => new Set([...s].filter((k) => k !== id)));
      }
    },
    [ultimo, puedeIntegrarHilo],
  );

  const integrarAviso = useMemo(
    () => ({ puede: puedeIntegrarHilo, hacer: integrarHilo }),
    [puedeIntegrarHilo, integrarHilo, hilos, optimista, enCurso, arbol.aCargo, maquinas],
  );

  const fijarApertura = useCallback((proyecto: string, abierto: boolean) => {
    setAperturas((s) => {
      if (s.get(proyecto) === abierto) return s;
      const n = new Map(s).set(proyecto, abierto);
      guardar(CLAVE_COLAPSADOS, JSON.stringify(Object.fromEntries(n)));
      return n;
    });
  }, []);

  const alternar = useCallback((proyecto: string) => {
    const abrir = !ultimo.current.desplegada(proyecto);
    if (proyecto === filtroVigente) return setFiltroProy({ proyecto, plegado: !abrir });
    fijarApertura(proyecto, abrir);
  }, [ultimo, filtroVigente, fijarApertura]);

  const plegar = useCallback((clave: string) => {
    setPliegues((s) => {
      const n = new Set(s);
      if (!n.delete(clave)) n.add(clave);
      return n;
    });
  }, []);

  // Angosto: abrir algo saca la lista de adelante (también si ya era lo abierto).
  const alFrente = useCallback(() => {
    // Ir a un chat o a un panel saca el Recorrido del medio.
    cerrarRecorrido();
    if (esAngosto()) setAbierta(false);
  }, []);

  const abrir = useCallback((id: string, desdePendiente = false) => {
    nuevaEn.current = null;
    alFrente();
    setActiva(id);
    setSaltoPendiente(desdePendiente ? id : null);
    setPanel(null);
    const ts = Math.floor(Date.now() / 1000);
    fuente.marcarLeido(id, ts);
    setLeidos((l) => ({ ...l, [id]: ts }));
  }, []);

  const abrirLider = useCallback((id: string) => {
    nuevaEn.current = null;
    alFrente();
    setPanel(null);
    setActiva(LIDER + id);
  }, []);

  // El salto deja abierto el proyecto del pendiente y despliega los pliegues que esconden su fila.
  const irAPendiente = useCallback(
    (ds: Destino[]) => {
      if (!ds.length) return;
      const { activa } = ultimo.current;
      const i = ds.findIndex((d) => (d.lider ? LIDER + d.id : d.id) === activa);
      const d = ds[(i + 1) % ds.length];
      const [proyecto, ...pliegues] = d.abrir;
      fijarApertura(proyecto, true);
      fijarApertura(claveGrupo(proyecto), true);
      // Si su proyecto está dentro de «Demás proyectos», ese renglón también se abre.
      if (ultimo.current.quietos.has(proyecto)) fijarApertura(claveGrupo(DEMAS), true);
      if (!d.lider && !d.viva) pliegues.push(d.rama);
      if (pliegues.length) setPliegues((s) => (pliegues.every((k) => s.has(k)) ? s : new Set([...s, ...pliegues])));
      if (d.lider) abrirLider(d.id);
      else abrir(d.id, true);
      const ver = () => {
        const id = CSS.escape(d.id);
        const fila = lista.current?.querySelector<HTMLButtonElement>(d.lider ? `[data-lider="${id}"]` : `[data-fila="${id}"] .wbtn`);
        if (fila) {
          fila.focus({ preventScroll: true });
          fila.scrollIntoView({ block: "center" });
        } else if (irA(d.id)) setCursor(d.id);
      };
      requestAnimationFrame(() => requestAnimationFrame(ver));
    },
    [abrir, abrirLider, fijarApertura, ultimo],
  );

  const { verTodos, filtrarProyecto, alternarProyecto } = accionesFiltro(filtroVigente, setFiltroProy, setFiltroVer);

  // Un renglón del resumen: filtra por lo suyo («Te necesita» además abre el primero); otra vez, quita el filtro.
  const alternarVer = (v: Resumen) => {
    // Con la columna de chats cerrada el filtro no se vería. «Te necesita» no hace falta: abre el primero.
    if (v !== "necesita") abrirChats();
    if (verVigente === v) return setFiltroVer(null);
    setFiltroVer(v);
    setFiltroProy(null);
    if (v === "necesita") irAPendiente([...pend.fallos, ...pend.esperan]);
  };

  // "De Claude Code": la lista se lee de fondo (el main la cachea por mtime) cuando ya llegaron los líderes y de nuevo al volver a la ventana.
  useEffect(() => {
    if (!listosLideres) return;
    let ult = 0;
    const cargar = () => {
      ult = Date.now();
      void fuente.claudeCodeListar().then(setConvsCC, () => {});
      recargarHistorial();
    };
    const id = setTimeout(cargar, MODO.captura ? 0 : 1500);
    const alFoco = () => {
      if (document.visibilityState === "visible" && Date.now() - ult > 60_000) cargar();
    };
    window.addEventListener("focus", alFoco);
    return () => {
      clearTimeout(id);
      window.removeEventListener("focus", alFoco);
    };
  }, [listosLideres]);

  // Tocar una conversación de Claude Code: pasa a ser un líder de Trama (`--resume` en su carpeta, con el primer mensaje) y se abre. Devuelve por qué no, o `null`.
  const abrirClaude = useCallback(
    async (c: ConvClaudeCode): Promise<string | null> => {
      const modelo = modeloDe(c.modelo) ?? (familiaDe(MODELO_DEFAULT) === "claude" ? MODELO_DEFAULT : modeloVigente("claude-opus-5-6"));
      const effort = effortPara(modelo, effortsLeidos() ?? {});
      try {
        const r = await fuente.liderRetomar(c.sid, { modelo, effort });
        if (!r.ok) return tr(r.motivo === "abierto" ? "barra.claudeAbierta" : r.motivo === "sinCarpeta" ? "barra.claudeNoCarpeta" : "barra.claudeSinSesion", { c: carpetaCorta(c.cwd) });
        setAbiertasCC((a) => new Set(a).add(c.sid));
        fuente.marcarLeido(SETTLE + c.sid, 0);
        setLeidos((l) => {
          if (!(SETTLE + c.sid in l)) return l;
          const { [SETTLE + c.sid]: _, ...resto } = l;
          return resto;
        });
        // Hasta que la lista de líderes lo traiga: sin proceso, con la conversación que ya tiene.
        const f = fantasma(c.sid, { modelo, effort, texto: c.titulo }, c.proyecto ?? GENERAL);
        const ahora = Math.floor(Date.now() / 1000);
        const tsConv = Math.floor(c.ms / 1000);
        setFantasmas((m) => new Map(m).set(c.sid, { ...f, ocupado: false, vivo: false, cache_vence: null, actividad: Math.max(ahora, tsConv), creado: tsConv || ahora }));
        abrirLider(c.sid);
        return null;
      } catch (e) {
        return mensaje(e);
      }
    },
    [abrirLider],
  );

  // Desarchivar: un líder de terminal sólo se vuelve a mostrar (se borra su Settle); uno del historial se retoma como cualquier
  // conversación. Devuelve por qué no se pudo, o `null`.
  const desarchivar = useCallback(
    async (a: Archivado): Promise<string | null> => {
      if (a.chat) {
        if (!a.chat.existe) return tr("barra.claudeNoCarpeta", { c: carpetaCorta(a.chat.cwd) });
        if (a.chat.ajena) return tr("barra.claudeAjena");
        return abrirClaude(a.chat);
      }
      fuente.marcarLeido(SETTLE + a.sid, 0);
      setLeidos((l) => {
        const { [SETTLE + a.sid]: _, ...resto } = l;
        return resto;
      });
      abrirLider(a.sid);
      return null;
    },
    [abrirClaude, abrirLider],
  );

  // El enlace de «Registro» a un chat: su título si la barra lo tiene (si no, no hay enlace) y abrirlo por el camino de siempre.
  const chatsRegistro = useMemo(
    () => ({
      titulo: (id: string) =>
        nombres.titulos[id] ?? arbol.lideres.get(id)?.nombre ?? historialBarra.find((c) => c.sid === id)?.titulo ?? convsCC.find((c) => c.sid === id)?.titulo ?? null,
      abrir: async (id: string) => {
        const archivado = [...archivados.values()].flat().find((a) => a.sid === id);
        if (archivado) return desarchivar(archivado);
        if (arbol.lideres.has(id)) {
          abrirLider(id);
          return null;
        }
        const conv = convsCC.find((c) => c.sid === id);
        return conv ? abrirClaude(conv) : tr("reg.noEsta");
      },
    }),
    [nombres.titulos, arbol.lideres, historialBarra, convsCC, archivados, desarchivar, abrirLider, abrirClaude],
  );

  // Un subagente de un líder: sus pasos a la derecha (src/hilo/Subagente.tsx).
  const abrirSub = useCallback((sid: string, id: string) => {
    nuevaEn.current = null;
    alFrente();
    setPanel(null);
    setActiva(claveSub(sid, id));
  }, []);

  const abrirLiderNuevo = useCallback(() => {
    nuevaEn.current = null;
    pedirCarpeta(null);
    alFrente();
    setPanel(null);
    setActiva(LIDER_NUEVO);
  }, []);

  // Un chat nuevo ya con la carpeta de este proyecto (menú "Nueva tarea aquí" y el + de su encabezado).
  const nuevaAqui = useCallback(
    (p: string) => {
      abrirLiderNuevo();
      nuevaEn.current = p;
      pedirCarpeta(p);
    },
    [abrirLiderNuevo],
  );

  // Cerrar un líder de la app: sale de la barra cuando lideres.json cambia (statusline). `motivo` va al log (`MOTIVOS`, electron/lider.ts).
  const cerrarLider = useCallback((sid: string, motivo: string = "cerrar") => {
    setFantasmas((m) => {
      if (!m.has(sid)) return m;
      const n = new Map(m);
      n.delete(sid);
      return n;
    });
    setActiva((a) => (a === LIDER + sid ? null : a));
    // Borrado adrede: si dejó workers a la vista no vuelve como "Cerrado" hasta que alguno tenga novedad.
    const ts = Math.floor(Date.now() / 1000);
    fuente.marcarLeido(SETTLE + sid, ts);
    setLeidos((l) => ({ ...l, [SETTLE + sid]: ts }));
    // Lo que quedó escrito en su caja sin mandar no tiene a dónde volver: se suelta (si no, queda para siempre en borradores.json).
    soltarBorrador(`lider:${sid}`);
    // El main anota cómo salió antes de contestar: recién entonces está en el historial (y en «Archivados»).
    void fuente.liderCerrar(sid, motivo).then(recargarHistorial, () => {});
  }, [recargarHistorial]);

  /**
   * Settle de un líder quieto ("esta conversación terminó"): sus workers
   * terminados se archivan (nunca se integran: la rama es del líder) y él se
   * oculta hasta que tenga actividad nueva. A uno de la app además se lo
   * cierra (su historial queda en disco); a uno de terminal no se lo toca.
   * Optimista: si un `--archivar` falla, ese worker vuelve con el error.
   */
  const settleLiderYa = useCallback(
    (sid: string) => {
      const { hilos, arbol, maquinas } = ultimo.current;
      const r = ramaDe(arbol, sid);
      if (!r?.lider) return;
      const s = settleLider(r.lider, [...r.vivas, ...r.viejas, ...(r.fallidos ?? [])]);
      if (!s.puede) return;
      // Lo que está en una máquina a la que no se le puede pedir nada queda como está.
      const archivar = s.archivar.filter((id) => !hilos?.some((h) => h.id === id && sinMando(h, maquinas)));
      const ts = Math.floor(Date.now() / 1000);
      fuente.marcarLeido(SETTLE + sid, ts);
      setLeidos((l) => ({ ...l, [SETTLE + sid]: ts }));
      setOptimista((m) => {
        const n = new Map(m);
        for (const id of archivar) n.set(id, "archivado");
        return n;
      });
      for (const id of archivar) {
        const h = hilos?.find((x) => x.id === id);
        if (!h) continue;
        fuente.cerrar({ ...h, origen: "jefe" }).catch((e) => {
          setOptimista((m) => new Map([...m].filter(([k]) => k !== id)));
          setErrores((m) => new Map(m).set(id, mensaje(e)));
        });
      }
      if (r.lider.origen === "app") cerrarLider(sid, "archivar");
      else setActiva((a) => (a === LIDER + sid ? null : a));
      archivarTodosSubs(sid);
    },
    [ultimo, cerrarLider],
  );

  /** "Pasárselo a un líder": un líder nuevo con la caja llena (id, rama, commits, RESULTADO, DECISION). Rechaza si no se pudo armar. */
  const pasar = useCallback(
    async (h: Hilo) => {
      exigirMando(h, ultimo.current.maquinas);
      llenarBorrador(BORRADOR_LIDER, await fuentePaneles.pasar(h));
      abrirLiderNuevo();
    },
    [abrirLiderNuevo, ultimo],
  );

  /** Retomar (B22): un líder nuevo con el prompt de src/datos/retomar.ts, y se abre. Rechaza si no se pudo. */
  const retomar = useCallback(
    async (h: Hilo, el: Eleccion) => {
      exigirMando(h, ultimo.current.maquinas);
      const texto = conTexto(await fuentePaneles.retomar(h), el.texto);
      // El líder nuevo nace en la máquina del worker: ahí corre su `pa`.
      const e = { texto, modelo: el.modelo, effort: el.effort, ...(h.maquina ? { maquina: h.maquina } : {}) };
      const sid = await fuente.liderNuevo(e);
      setFantasmas((m) => new Map(m).set(sid, fantasma(sid, e, GENERAL)));
      alFrente();
      setPanel(null);
      setActiva(LIDER + sid);
    },
    [],
  );

  /**
   * "Mandar a verificar y arreglar" (B25): un líder nuevo con el prompt de
   * src/datos/arreglar.ts, en la carpeta del proyecto (como "Nueva tarea aquí"), y se abre.
   */
  const arreglar = useCallback(async (h: Hilo, estado: Estado, el: Eleccion) => {
    exigirMando(h, ultimo.current.maquinas);
    const texto = conTexto(await fuentePaneles.arreglar(h, estado), el.texto);
    const e = { texto, modelo: el.modelo, effort: el.effort, ...(h.maquina ? { maquina: h.maquina } : {}) };
    const sid = await fuente.liderNuevo(e);
    setNombres((n) => ({ ...n, proyectos: { ...n.proyectos, [sid]: h.proyecto } }));
    fuente.guardarProyecto(sid, h.proyecto);
    setFantasmas((m) => new Map(m).set(sid, fantasma(sid, e, h.proyecto)));
    alFrente();
    setPanel(null);
    setActiva(LIDER + sid);
  }, []);

  /**
   * Actualizar (Ramas, tras un choque con main): un worker de `pa` que rebasa la rama sobre main y resuelve el choque,
   * con el modelo y el esfuerzo del paso previo. Rechaza con lo que dijo `pa`; si sale, la fila deja de ofrecerlo.
   */
  const actualizarRama = useCallback(async (h: Hilo, el: Eleccion) => {
    exigirMando(h, ultimo.current.maquinas);
    await fuentePaneles.lanzar({ accion: "actualizar", id: h.id, proyecto: h.proyecto, modelo: el.modelo, effort: el.effort, ...(el.texto.trim() ? { texto: el.texto.trim() } : {}), ...(el.verificar?.trim() ? { verificar: el.verificar.trim() } : {}) });
    setConflictos((s) => new Set([...s].filter((k) => k !== h.id)));
    setErrores((m) => (m.has(h.id) ? new Map([...m].filter(([k]) => k !== h.id)) : m));
  }, []);

  /** Retomar desde la barra o la vista: no lanza al tocarlo, abre el paso previo; el error sale ahí. */
  const retomarId = useCallback(
    (id: string) => {
      const h = ultimo.current.hilos?.find((x) => x.id === id);
      if (h && !sinMando(h, ultimo.current.maquinas)) pasoLider("retomar", (el) => retomar(h, el));
    },
    [retomar, ultimo],
  );

  /**
   * "Iniciar" del tablero: las tareas van a ese líder (por su cola: a mitad de un turno esperan, y
   * libre salen ya) o a uno nuevo en la carpeta del proyecto (`null`: Inicio). Devuelve su id.
   */
  const iniciarTarea = useCallback(
    async ({ carpeta, lider, texto, modelo: elegido, maquina }: { carpeta: string | null; lider: string | null; texto: string; modelo: string | null; maquina?: string }) => {
      if (lider) {
        // Con su modelo y su esfuerzo: iniciar una tarea no le cambia el modelo con el caché vivo, salvo que el usuario elija otro (la confirmación se lo dice).
        const l = ultimo.current.arbol.lideres.get(lider);
        const m = modeloDeInicio(elegido, l ?? null, MODELO_DEFAULT, modeloDe);
        const effort = m.effort ?? effortPara(m.modelo, effortsLeidos() ?? {});
        await fuente.liderEncolar(lider, { texto, modelo: m.modelo, effort });
        return lider;
      }
      const modelo = modeloDeInicio(elegido, null, MODELO_DEFAULT, modeloDe).modelo;
      const e = { texto, modelo, effort: effortPara(modelo, effortsLeidos() ?? {}), ...(maquina ? { maquina } : {}) };
      const sid = await fuente.liderNuevo(e);
      if (carpeta) {
        setNombres((n) => ({ ...n, proyectos: { ...n.proyectos, [sid]: carpeta } }));
        fuente.guardarProyecto(sid, carpeta);
      }
      setFantasmas((m) => new Map(m).set(sid, fantasma(sid, e, carpeta ?? GENERAL)));
      enviado(sid, texto, 0);
      return sid;
    },
    [ultimo],
  );
  /** «Pedir algo nuevo» del Recorrido: un chat nuevo en su proyecto (sin uno, que lo decida el main por el texto), sin irse de la pantalla. */
  const pedirNuevo = useCallback(async ({ texto, modelo, effort, proyecto, imagenes }: PedidoNuevo) => {
    const e = { texto, modelo, effort, ...(imagenes.length ? { imagenes } : {}), ...(proyecto ? { carpeta: proyecto.ruta } : { auto: true }) };
    const sid = await fuente.liderNuevo(e);
    if (proyecto) {
      setNombres((n) => ({ ...n, proyectos: { ...n.proyectos, [sid]: proyecto.slug } }));
      fuente.guardarProyecto(sid, proyecto.slug);
    }
    setFantasmas((m) => new Map(m).set(sid, fantasma(sid, e, proyecto?.slug ?? GENERAL)));
    enviado(sid, texto, 0);
  }, []);
  // Los líderes a los que Iniciar les puede escribir: los de la app (uno de terminal no se toca; uno caído se retoma antes).
  const lideresTablero = useMemo<LiderDe[]>(
    () =>
      [...arbol.lideres.values()]
        .filter((l) => l.origen === "app" && !l.caido)
        .map((l) => ({ id: l.id, nombre: l.nombre, carpeta: l.proyecto, ocupado: l.ocupado, actividad: l.actividad, modelo: l.modelo, ...(l.maquina ? { maquina: l.maquina } : {}) })),
    [arbol],
  );
  // Los líderes a los que "Responder y avisar" les puede escribir: los de la app (no caídos) y los abiertos en una terminal que siguen vivos.
  const lideresAviso = useMemo<LiderAviso[]>(
    () =>
      [...arbol.lideres.values()]
        .filter((l) => !l.caido && (l.origen === "app" || l.vivo))
        .map((l) => ({ id: l.id, nombre: l.nombre, carpeta: l.proyecto, origen: l.origen, ocupado: l.ocupado, actividad: l.actividad, ...(l.maquina ? { maquina: l.maquina } : {}) })),
    [arbol],
  );
  const jefeDe = useCallback((worker: string) => ultimo.current.hilos?.find((h) => h.id === worker)?.jefe_id ?? null, [ultimo]);
  /** Por su cola, como la caja: a mitad de un turno espera, libre sale ya, y uno de terminal se trae primero. Con su modelo: no se lo cambia. */
  const avisarLider = useCallback(
    async (id: string, texto: string) => {
      const l = ultimo.current.arbol.lideres.get(id);
      const m = modeloDeInicio(null, l ?? null, MODELO_DEFAULT, modeloDe);
      const effort = m.effort ?? effortPara(m.modelo, effortsLeidos() ?? {});
      await fuente.liderEncolar(id, { texto, modelo: m.modelo, effort, ...(l?.origen === "terminal" && l.nombre ? { nombre: l.nombre } : {}) });
    },
    [ultimo],
  );
  // El panel acoplable «Tablero»: sólo con él a la vista (abierto o plegado) se lee el tablero y se mira cuándo cambia.
  // «Misión» también lee el tablero (sus preguntas) y necesita los slugs de las carpetas.
  // Con la columna derecha a la vista «Misión» está en ella (aunque sea sólo en la tira): su indicador lee lo mismo.
  const tableroAcoplado = acoplado && (zonaDe(acopleCtrl.acople, "tablero") !== null || zonaDe(acopleCtrl.acople, "mision") !== null || acopleCtrl.acople.zonas.der.length > 0);
  useEffect(() => {
    if (!leeSlugsTablero(panel, tableroAcoplado, consumoVista)) return;
    let vivo = true;
    void fuente.slugsPorNombre().then((s) => vivo && setSlugsReg(s));
    return () => {
      vivo = false;
    };
  }, [panel, tableroAcoplado, consumoVista]);

  /**
   * El tablero nuevo: deja el mensaje armado en la caja de ese líder (debajo de lo que ya tuviera escrito) o de uno
   * nuevo en la carpeta del proyecto, y abre su conversación. No envía nada.
   */
  const redactarTablero = useCallback(
    ({ carpeta, lider, texto }: { carpeta: string | null; lider: string | null; texto: string }) => {
      const clave = lider ? `lider:${lider}` : BORRADOR_LIDER;
      llenarBorrador(clave, sumarAlBorrador(leerBorrador(clave).texto, texto));
      if (lider) abrirLider(lider);
      else {
        abrirLiderNuevo();
        // Después de abrir: abrir un líder nuevo suelta la carpeta que quedó pedida.
        nuevaEn.current = carpeta;
        pedirCarpeta(carpeta);
      }
    },
    [abrirLider, abrirLiderNuevo],
  );

  // Un líder nuevo que arranca en la carpeta de un proyecto ya se ve en ese proyecto.
  const proyectosRef = useRef(proyectosReg);
  proyectosRef.current = proyectosReg;

  const liderCreado = useCallback((sid: string, e: { modelo: string; effort: string; modo?: string; texto?: string; maquina?: string; carpeta?: string; de?: string }) => {
    // Nació con "Nueva tarea aquí": va a esa carpeta (como un Mover a proyecto…), salvo que la caja lo haya mandado a la carpeta de otro proyecto.
    const deCarpeta = e.carpeta && !e.maquina ? proyectosRef.current.find((p) => llanaRuta(p.ruta) === llanaRuta(e.carpeta!))?.slug : undefined;
    // Salió de otro líder (empezar con resumen, ramificar): va a la carpeta en la que estaba ése, no al home.
    const en = carpetaDeLiderNuevo({ deCarpeta, nuevaEn: nuevaEn.current, de: e.de, carpetaDe: (s) => carpetaDeLider.current(s) });
    nuevaEn.current = null;
    // También si nació en la carpeta de un proyecto: el líder real (que reemplaza al fantasma) se agrupa por sus workers o por lo que nombra
    // su primer mensaje, no por su cwd, y sin esto saltaba de su proyecto a la carpeta del home apenas llegaba.
    if (en) {
      setNombres((n) => ({ ...n, proyectos: { ...n.proyectos, [sid]: en } }));
      fuente.guardarProyecto(sid, en);
    }
    setFantasmas((m) => new Map(m).set(sid, fantasma(sid, e, en ?? GENERAL)));
    // Si el usuario se fue a otro lado mientras arrancaba, no se lo lleva.
    setActiva((a) => (a === LIDER_NUEVO ? LIDER + sid : a));
  }, []);

  // Mostrar/ocultar: el ancho de la barra cambia de golpe y su cuerpo entra o
  // sale deslizando (CSS). Lo del panel derecho que cambió de lugar lo acompaña
  // con un FLIP a mano: sólo `transform`.
  const antes = useRef<Map<HTMLElement, number> | null>(null);
  // Desde el celular o la tailnet se abre y se cierra sin guardar: sería cambiarle la preferencia a la PC.
  const abrirChats = useCallback(() => {
    if (acoplado && rielPlegado.current) alternarModoRiel();
    if (acoplado) acopleCtrl.abrir("chats", true);
    setAbierta(true);
  }, [acoplado, acopleCtrl.abrir]);
  const cerrarChats = useCallback(() => {
    if (acoplado) acopleCtrl.cerrar("chats");
    setAbierta(false);
  }, [acoplado, acopleCtrl.cerrar]);
  const alternarConsumo = useCallback(() => {
    const sig = !consumoVista;
    if (acoplado) {
      if (sig) acopleCtrl.abrir("mision", true);
      else {
        acopleCtrl.cerrar("mision");
        acopleCtrl.cerrar("contexto");
      }
    }
    setConsumo(sig);
    if (esVentana()) fuente.guardarConsumo(sig);
    if (esAngosto() && (sig || panel === "privado")) setAbierta(!sig);
  }, [panel, acoplado, consumoVista, acopleCtrl.abrir, acopleCtrl.cerrar]);
  const pedidoSub = usePedidoSub();
  useEffect(() => {
    if (pedidoSub && !consumoVista) alternarConsumo();
  }, [pedidoSub?.n]);
  const alternarBarra = useCallback(() => {
    if (acoplado) {
      if (chatsAbierto) cerrarChats();
      else abrirChats();
      return;
    }
    const el = raiz.current;
    if (el && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      antes.current = new Map(
        // El botón de la vista está escondido con la barra abierta: sin caja, no hay de dónde deslizar.
        [...el.querySelectorAll<HTMLElement>("[data-desliza]")]
          .filter((n) => n.getClientRects().length > 0)
          .map((n) => [n, n.getBoundingClientRect().left]),
      );
    setAbierta((a) => !a);
  }, [acoplado, chatsAbierto, abrirChats, cerrarChats]);
  useEffect(() => {
    if (!acoplado) return;
    setAbierta(chatsAbierto);
    setConsumo(contextoAbierto);
  }, [acoplado]);
  useLayoutEffect(() => {
    const m = antes.current;
    antes.current = null;
    if (!m) return;
    for (const [n, x] of m) {
      if (n.getClientRects().length === 0) continue;
      const dx = x - n.getBoundingClientRect().left;
      if (Math.abs(dx) > 0.5)
        n.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], {
          duration: 220,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        });
    }
  }, [abierta]);

  // En el celular, al abrir el panel (la lista pasa a verse) el chat abierto queda a la vista: si cae fuera de pantalla, la lista ya
  // aparece desplazada hasta él, sin animar (`ubicarAbierto`: se asigna `scrollTop` antes de pintar). Si el panel se abre con el dedo
  // se hace al tomar el gesto (`alTomar`, más abajo), antes de que la lista empiece a entrar.
  useLayoutEffect(() => {
    if (angosto && abierta) ubicarAbierto(lista.current);
  }, [angosto, abierta]);

  useEffect(() => {
    guardar(CLAVE_ANCHO, String(ancho));
    // Angosto, `abierta` es qué se está viendo: no pisa lo que el usuario eligió en el escritorio.
    if (!angosto) guardar(CLAVE_ABIERTA, abiertaVista ? "1" : "0");
  }, [ancho, abiertaVista, angosto]);

  // Al achicarse a angosto queda adelante lo abierto (o la lista, si no hay nada); al volver a
  // ancho, la barra como estaba. Sin nada abierto no hay qué mostrar: la lista.
  useLayoutEffect(() => {
    if (!angosto) return;
    const escritorio = abierta;
    setAbierta(!(activa || panel));
    // El panel de contexto del escritorio (acoplado, aunque esté plegado) no se abre solo al achicar la ventana: angosto
    // se ve una cosa a la vez y es lo abierto. Lo guardado no se toca: al volver a ancho, el acople lo repone.
    if (!MODO.captura) setConsumo(false);
    return () => setAbierta(escritorio);
  }, [angosto]);
  useEffect(() => {
    if (angosto && !activa && !panel) setAbierta(true);
  }, [angosto, activa, panel]);
  const aLista = useCallback(() => {
    setPanel(null);
    setAbierta(true);
  }, []);
  const volverALista = useAtras(angosto && !abierta, aLista);
  // Al irse del chat (la lista o un panel lo tapan sin desmontarlo) se corta lo que estuviera sonando.
  const tapado = angosto && abierta;
  useEffect(() => pausarMedios(), [tapado, panel]);
  // Arrastrar el borde: mientras dura se escribe directo en el DOM (ni un
  // render de React por movimiento); el estado se asienta al soltar.
  const arrastrar = (e: PunteroReact<HTMLDivElement>) => {
    const el = raiz.current;
    if (e.button !== 0 || !el) return;
    e.preventDefault();
    const tirador = e.currentTarget;
    const x0 = e.clientX;
    let w = ancho;
    let oculta = false;
    tirador.setPointerCapture(e.pointerId);
    el.setAttribute("data-arr", "");
    const mover = (ev: PointerEvent) => {
      // `ancho` son px de la letra 13 (el CSS lo multiplica): el arrastre se lleva a esa escala.
      const crudo = ancho + ((ev.clientX - x0) * LETRA_DEF) / apariencia().letra;
      oculta = crudo < ANCHO_OCULTAR;
      if (!oculta) el.style.setProperty("--ancho-barra", `${(w = acotar(crudo))}px`);
      el.toggleAttribute("data-oculta", oculta);
    };
    const soltar = () => {
      tirador.removeEventListener("pointermove", mover);
      tirador.removeEventListener("pointerup", soltar);
      tirador.removeEventListener("pointercancel", soltar);
      el.removeAttribute("data-arr");
      setAncho(w);
      setAbierta(!oculta);
    };
    tirador.addEventListener("pointermove", mover);
    tirador.addEventListener("pointerup", soltar);
    tirador.addEventListener("pointercancel", soltar);
  };

  const teclaTirador = (e: TeclaReact) => {
    const paso = ({ ArrowLeft: -16, ArrowRight: 16 } as Record<string, number>)[e.key];
    if (paso) setAncho((w) => acotar(w + paso));
    else if (e.key === "Home") setAncho(ANCHO_MIN);
    else if (e.key === "End") setAncho(ANCHO_MAX);
    else return;
    e.preventDefault();
  };

  // Ctrl+F primero despliega Chats. Si el ancho lo fuerza a tira, su botón abre el cajón temporal
  // sin cambiar el acople guardado. Cuando se monta la lista, el cajón ya tomó su foco inicial.
  useEffect(() => {
    if (!pedirBuscador) return;
    if (!campo.current) {
      const boton = raiz.current?.querySelector<HTMLButtonElement>('[data-forzado-tira] [data-panel="chats"] .acople-panel-plegar[aria-expanded="false"]');
      if (boton) return boton.click();
    }
    campo.current?.focus();
    campo.current?.select();
    setPedirBuscador(false);
  }, [pedirBuscador, listaEl]);

  // El cursor viaja con la lista. En Inicio/Fin puede estar fuera del tramo pintado: primero
  // se acerca la ventana virtual y recién entonces se enfoca la fila, debajo de la cabecera fija.
  useEffect(() => {
    if (!cursor || !listaEl || MODO.captura || pedirBuscador) return;
    const enfocar = () => {
      const fila = listaEl.querySelector<HTMLButtonElement>(`[data-fila="${CSS.escape(cursor)}"] .wbtn[data-cursor]`);
      if (!fila) return false;
      fila.focus({ preventScroll: true });
      mostrarFila(listaEl, fila);
      return true;
    };
    if (enfocar() || !irA(cursor)) return;
    // El cambio de tramo puede tardar más de un cuadro. Esperá el montaje de esta fila
    // y dejá de observar también si se mueve el cursor o se desmonta la lista.
    const montaje = new MutationObserver(() => {
      if (enfocar()) montaje.disconnect();
    });
    montaje.observe(listaEl, { childList: true, subtree: true });
    avisarVentana();
    return () => montaje.disconnect();
  }, [cursor, listaEl, pedirBuscador]);

  // Teclado: un solo listener para toda la barra.
  useEffect(() => {
    const mover = (id: string | null | undefined) => {
      if (id !== undefined) setCursor(id);
    };
    const tecla = (e: KeyboardEvent) => {
      // Una letra más no apura el filtro; todo lo demás (flechas, Enter, Esc, un atajo) mira la lista de lo que dice el campo.
      if (e.key.length > 1 && e.key !== "Backspace" && e.key !== "Delete" && !["Shift", "Control", "Alt", "Meta", "AltGraph", "Dead"].includes(e.key)) buscador.alDia();
      const { visibles, cursor, activa, busqueda, panel, arbol } = ultimo.current;
      const ids = visibles.map((f) => f.h.id);
      const donde = e.target as HTMLElement;
      const enCampo = donde === campo.current;
      if (es("salir", e)) {
        e.preventDefault();
        abrirSalir();
        return;
      }
      if (es("buscar", e)) {
        // La ventana del historial no se apila: se cierra y entra la memoria. Con otro diálogo adelante, la tecla no hace nada.
        const abre = abreMemoria(e, !!document.querySelector('[aria-modal="true"]:not([data-historial] *)'));
        e.preventDefault();
        if (!abre) return;
        setMenu(null);
        setMenuOrden(null);
        setHistorial(null);
        setMemoria(true);
        return;
      }
      // Con el foco en el modal de la memoria, las teclas son suyas: la barra no actúa por detrás.
      if (donde.closest?.(".bm-fondo")) return;
      if (es("filtrar", e)) {
        e.preventDefault();
        abrirChats();
        setCursor(null);
        setPedirBuscador(true);
        return;
      }
      if (es("riel", e)) {
        e.preventDefault();
        if (!esAngosto()) alternarModoRiel();
        return;
      }
      if (es("historial", e)) {
        e.preventDefault();
        setMenu(null);
        setMenuOrden(null);
        setHistorial({ origen: (document.activeElement as HTMLElement | null) ?? null });
        return;
      }
      // Ctrl+N (y Ctrl+Shift+N, el de antes): Nueva tarea es siempre un líder; los workers los lanza él.
      if (es("nuevo", e)) {
        e.preventDefault();
        abrirLiderNuevo();
        return;
      }
      // Una tecla ya atendida por otro control (por ejemplo el deslizador de esfuerzo) no mueve el foco a Chats.
      if (e.defaultPrevented || (!enCampo && donde.closest?.('input, textarea, [contenteditable], [role="listbox"], [role="menu"], [role="slider"], [role="separator"]'))) return;
      if (es("atras", e)) {
        if (enCampo) {
          if (busqueda) buscador.fijar("");
          else campo.current?.blur();
        } else if (panel) setPanel(null);
        else if (cursor) setCursor(null);
        else setActiva(null);
        return;
      }
      if (enCampo) {
        if (e.key !== "Enter" && e.key !== "ArrowDown") return;
        campo.current?.blur();
        mover(ids[0]);
        return e.preventDefault();
      }
      if (es("atajos", e)) {
        e.preventDefault();
        abrirAtajos();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const i = ids.indexOf(cursor ?? activa ?? "");
      if (es("siguiente", e)) mover(ids[Math.min(ids.length - 1, i + 1)]);
      else if (es("anterior", e)) mover(ids[i < 0 ? ids.length - 1 : Math.max(0, i - 1)]);
      else if ((e.key === "Home" || e.key === "End") && lista.current && ids.length && (cursor || lista.current.contains(donde))) {
        mover(e.key === "Home" ? ids[0] : ids.at(-1));
      } else if (es("abrir", e)) {
        // Sobre un botón con foco, Enter es de ese botón.
        if (!cursor || donde.closest?.("button, summary")) return;
        abrir(cursor);
      } else if (es("cerrar", e)) {
        // Lo que murió con commits no se va con una tecla: Integrar o Quitar, a mano.
        if (!cursor || i < 0 || sinMando(visibles[i].h, ultimo.current.maquinas) || (salidaWorker(visibles[i].h, visibles[i].estado, arbol.aCargo) ?? "elegir") === "elegir") return;
        cerrar(cursor);
        mover(ids[i + 1] ?? ids[i - 1] ?? null);
      } else if (es("consumo", e)) {
        // El panel de consumo (tokens), a la derecha.
        alternarConsumo();
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [ultimo, cerrar, abrir, abrirLiderNuevo, alternarConsumo, abrirChats]);

  useEffect(() => {
    // En captura el mouse real no cuenta: el estado es el forzado.
    // En `calientes` interactiva también: ahí los mide `scripts/prueba-renglones.mjs`.
    if (!MODO.captura || (MODO.captura === "calientes" && MODO.interactivo)) armarTips();
    control.actual = {
      grupos: () => ultimo.current.grupos.map((g) => g.proyecto),
      cerrables: () => {
        const { visibles, arbol, maquinas } = ultimo.current;
        // Como la tecla "c": lo que murió con commits no se va sin que el usuario elija.
        return visibles.filter((f) => !sinMando(f.h, maquinas) && (salidaWorker(f.h, f.estado, arbol.aCargo) ?? "elegir") !== "elegir").map((f) => f.h.id);
      },
      cerrar,
      alternar,
    };
    if (MODO.guion === "barra") void correrGuion();
    if (MODO.guion === "paneles") void correrGuionPaneles();
    return () => {
      control.actual = null;
    };
  }, [ultimo, cerrar, alternar]);

  // Capturas: el estado se fuerza acá, sin mouse ni teclado.
  const forzado = useRef(false);
  useEffect(() => {
    const c = MODO.captura;
    if (!hilos || forzado.current || !c) return;
    forzado.current = true;
    const primero = (e: Estado) => hilos.find((h) => estadoVisto(h) === e)?.id ?? null;
    const proyectos = grupos.map((g) => g.proyecto);
    // La caja (modelo, esfuerzo, aviso de cambiar de modelo), el indicador y los avisos: en el líder de la app.
    const app = lideres.find((l) => l.origen === "app" && l.vivo)?.id ?? lideres[0]?.id ?? "";
    const enApp = ["lider", "lider-limpio", "modelo", "esfuerzo", "local-esfuerzo", "local-ctx", "aviso", "lider-aviso-cambio", "lider-trabajando", "lider-techo", "lider-trabaja", "lider-avisos", "lider-plan", "lider-revision", "lider-revision-vivo", "lider-revision-sin-sesion", "lider-revision-chat", "lider-debate", "lider-debate-acuerdo", "lider-cierre", "lider-permiso", "lider-sudo", "lider-preguntas", "lider-preguntas-dos", "lider-comandos", "lider-mcp", "lider-dictado", "programar", "lider-valores", "lider-sistema", "lider-tablero-dejado", "lider-estado", "lider-cambio-motor", "cuenta-lider", "lider-compactando", "lider-relevo", "lider-imagenes", "lider-cache", "lider-cache-compactar", "lider-nota-compactar", "lider-editar", "lider-puntos", "lider-tabla", "lider-formato", "lider-larga", "lider-listas", "lider-hover", "lider-pensando", "lider-intermedios", "lider-pasos", "lider-registro", "lider-cola", "lider-gemini", "te-espera", "tablero-nuevo-chat", "foco-caja", "acople-tablero", "acople-app-tira"].includes(c) || c === "mision" || c.startsWith("contexto") || c.startsWith("acople-angosto");
    // Las guías del chat y de su caja piden el líder de la app abierto.
    const guiaLider = c === "guia-lider" || c === "guia-caja" || c === "guia-modelo";
    if (enApp || guiaLider) setActiva(LIDER + app);
    if (c === "tablero-nuevo-chat") {
      // El tablero nuevo: el mensaje con las respuestas de muestra, armado en la caja del líder y sin enviar.
      const ahora = Date.now();
      const p = armarProyectos(validar(tableroFijo(ahora, true)), ahora).find((x) => x.nombre === "atlas");
      if (p) llenarBorrador(`lider:${app}`, armarMensaje(p.nombre, tocadas(p, muestraTocada())));
    }
    if (MODO.real && (c === "lider-trabajando" || c === "lider-cola")) {
      // En la foto de la cola se ven también los chats anteriores. Misión mantiene los cuatro workers desplegados.
      if (c === "lider-cola") setCalPlegados(new Set([app]));
      // El reloj arranca al recibir los eventos, igual que en la captura de un paso largo.
      const real = Date.now;
      try {
        Date.now = () => real() - 42_000;
        enviado(app, "Dale, fijate también que se lean bien los nombres.", 6);
        escenaFija(app, c === "lider-cola" ? "cola" : "trabajando");
      } finally {
        Date.now = real;
      }
    } else if (c === "lider-trabajando" || c === "lider-hover") escenaFija(app, "trabajando");
    if (c === "lider-techo") escenaTecho(app);
    if (c === "lider-pasos" && !/terminado|abierto/.test(MODO.variante ?? "")) escenaPasos(app);
    if (c === "lider-avisos") escenaFija(app, "avisos");
    // `celu`: el chat del Pixel: el líder trabajando, un mensaje en cola y las preguntas del tablero abiertas.
    if (c === "lider-tablero-dejado" && (MODO.variante === "celu" || MODO.variante === "celu-pregunta")) {
      enviado(app, "Lo del cronograma lo consultamos con alguien del equipo de diseño", 6);
      escenaFija(app, "cola");
    }
    if (c === "lider-cola" && !MODO.real) {
      enviado(app, idioma() === "en" ? "Run the cauce suite and tell me what fails before you touch anything." : "Corré la suite de cauce y decime qué falla antes de tocar nada.", 6);
      escenaFija(app, "cola");
    }
    if (c === "lider-pensando" && MODO.variante === "vivo") {
      // El usuario acaba de pedir algo y el líder razona: el pedido, "Pensando…" y el texto que va llegando (la charla de siempre tiene 6 mensajes).
      enviado(app, "Mirá por qué falla el índice de cauce y arreglalo.", 6);
      escenaFija(app, "pensando");
    }
    if (c === "lider-gemini") {
      enviado(app, "Mirá por qué falla el índice de cauce y arreglalo.", 6);
      escenaFija(app, "gemini");
    }
    if (c === "lider-plan" || c.startsWith("lider-revision-") || c.startsWith("lider-debate")) escenaFija(app, "plan");
    if (c === "lider-permiso") escenaFija(app, "permiso");
    if (c === "lider-preguntas") escenaFija(app, "preguntas");
    if (c === "lider-preguntas-dos") escenaFija(app, "preguntas-dos");
    if (c === "lider-compactando") escenaFija(app, "compactando");
    if (c === "lider-imagenes") agregarAdjuntos(`lider:${app}`, [imagenFija(900, 600, 140)]);
    if (c === "lider-relevo") escenaFija(app, MODO.variante === "hecho" ? "relevado" : "relevo");
    if (c === "settle-confirmar") {
      const r = [...arbol.lideres.keys()].find((sid) => (settleDe(ramaDe(arbol, sid)) ?? 0) > 0);
      if (r) setActiva(LIDER + r);
    }
    // Compactan un worker que trabaja y el líder de terminal (la marca del hook, de mentira).
    const terminal = lideres.find((l) => l.origen === "terminal" && !l.caido)?.id ?? null;
    if (c === "compactando") {
      const w = primero("trabajando");
      if (w) compactarFijo(w, true);
      if (terminal) compactarFijo(terminal, true);
    }
    if (c === "lider-terminal") setActiva(LIDER + (lideres.find((l) => l.origen === "terminal")?.id ?? ""));
    if (c === "lider-celular") setActiva(LIDER + (lideres.find((l) => l.remota)?.id ?? ""));
    if (c === "lider-muerto" || c === "lider-app-muerto") setActiva(LIDER + (lideres.find((l) => l.caido)?.id ?? ""));
    if (c === "maquinas-lider") setActiva(LIDER + (lideres.find((l) => l.maquina)?.id ?? ""));
    // «Calientes»: el chat abierto (un tibio; con `abierto-anteriores`, uno frío de «Anteriores»), para ver cómo se marca.
    if (MODO.boceto) setActiva(LIDER + (lideres[0]?.id ?? ""));
    else if (LISTA_A && (c === "calientes" || c === "lista-celular")) {
      vistasPasos.poner(WORKER_CORRE_LISTA_A, {
        id: WORKER_CORRE_LISTA_A,
        hay: true,
        gen: 1,
        v: 1,
        omitidos: 0,
        encabezado: { tarea: null, cwd: null, modelo: null, effort: null, turnos: 1, tokens: { entrada: 0, cacheCreado: 0, cacheLeido: 0, salida: 0 }, total: 0, cache: null, inicio: null, fin: null, dur: null, compactaciones: 0, pasos: 1, archivos: [], mas: 0, menos: 0 },
        pasos: [{ n: 1, v: 1, id: "p1", t: null, dur: null, tipo: "correr", estado: "corriendo", error: null, titulo: "Une los que se repiten", detalle: { clase: "correr", comando: { t: "node merge.mjs", total: 14, recortado: false }, descripcion: "Une los que se repiten", salida: null, codigo: null, interrumpido: false, fondo: false } }],
      });
      setAperturas(new Map([[claveGrupo(PROYECTO_LISTA_A), true]]));
      setActiva(LIDER + ELEGIDO_LISTA_A);
    }
    else if (c === "calientes" && !MODO.real) setActiva(LIDER + (MODO.variante === "abierto-anteriores" ? CALIENTES_ABIERTO_ANTERIORES : CALIENTES_ABIERTO));
    // La lista del celular: un chat abierto detrás; `chat`, `mision` y `pregunta` muestran esa pantalla en vez de la lista.
    const celu = c === "lista-celular" ? (/chat|mision|pregunta/.exec(MODO.variante ?? "")?.[0] ?? "lista") : null;
    // `fria`: todo quieto, con un proyecto abierto y su primer chat elegido.
    if (celu && LISTA_A) {
      // Ya quedó abierto y elegido arriba.
    } else if (celu && FRIA) {
      setAperturas(new Map([[claveGrupo(PROYECTO_FRIO), true]]));
      setPliegues(new Set([claveWorkers(ELEGIDO_FRIO)]));
      setActiva(LIDER + ELEGIDO_FRIO);
    } else if (celu && MUERTOS) {
      setAperturas(new Map([[claveGrupo(PROYECTO_MUERTOS), true]]));
      // `abierto` despliega los renglones; `quitados` además toca «Quitar todos».
      const tocar = (css: string) => lista.current?.querySelectorAll<HTMLElement>(css).forEach((el) => el.click());
      if (/abierto|quitados/.test(MODO.variante ?? "")) setTimeout(() => tocar(".st-tog"), 700);
      if (MODO.variante?.includes("quitados")) setTimeout(() => tocar(".st-quitar"), 1100);
    } else if (celu && !MODO.variante?.includes("sin-abrir")) setActiva(`${LIDER}s-act-${celu === "pregunta" ? "c1" : "c2"}`);
    if (celu === "mision") setConsumo(true);
    if (c === "arrancando") setActiva(ARRANCANDO.id);
    else if (c === "frenado") setActiva(FRENADO.id);
    else if (c === "worker-en-cola") setActiva(EN_COLA.id);
    else if (c === "worker-vista") setActiva(primero(MODO.variante === "falla" ? "murio" : MODO.variante === "decision" ? "decision" : MODO.variante === "falta-info" ? "falta-info" : "listo"));
    else if (c === "worker-vista-vivo") setActiva(primero("trabajando"));
    else if (c === "worker-vista-hilo") setActiva(primero(MODO.variante === "trabado" ? "colgado" : MODO.variante === "termino" ? "listo" : MODO.variante === "fallo" ? "murio" : "trabajando"));
    else if (c === "worker-vista-rutas") setActiva(primero("listo"));
    else if (c === "subagente-vista") setActiva(claveSub("s-fix-a3", MODO.variante === "terminado" ? "c2e3f4a5b6c7d8e9" : "b1d2e3f4a5b6c7d8"));
    else if (c === "leyendo" && MODO.variante === "lider") setActiva(LIDER + app);
    else if (c === "leyendo") setActiva(primero("decision"));
    if (c === "lider-nuevo" || c === "lider-nuevo-carpeta" || c === "lider-nuevo-proyecto" || c === "local-esfuerzo" || c === "local-ctx" || c.startsWith("maquinas-selector")) setActiva(LIDER_NUEVO);
    else if (c === "compactando" && MODO.variante === "lider") setActiva(LIDER + (terminal ?? ""));
    else if (c !== "vacio" && !celu && c !== "calientes" && !enApp && !guiaLider && !c.startsWith("lider") && c !== "settle-confirmar" && c !== "arrancando" && c !== "frenado" && c !== "worker-en-cola" && !c.startsWith("worker-vista") && c !== "subagente-vista" && c !== "leyendo" && c !== "maquinas-lider" && !c.startsWith("maquinas-selector")) setActiva(primero(c === "trabajando" || c === "compactando" ? "trabajando" : "decision"));
    if (c === "buscar") {
      queueMicrotask(() => buscador.fijar("yaml"));
      campo.current?.focus();
    }
    if (c === "hover") setCursor(primero("listo"));
    // `atencion`: el líder que tiene el fallo, con sus workers desplegados (lo que murió va plegado en "N terminados").
    if (c === "atencion") setPliegues(new Set([`${LIDER}s-act-t1`]));
    // El anillo de foco, como lo deja el teclado (`data-anillo`: una ventana de captura sin foco no dibuja `:focus-visible`).
    if (c === "foco-barra") setTimeout(() => lista.current?.querySelector<HTMLElement>("[data-fila] button")?.setAttribute("data-anillo", ""), 400);
    if (c === "foco-caja") setTimeout(() => document.querySelector<HTMLElement>(".caja button")?.setAttribute("data-anillo", ""), 600);
    // El orden a mano: lo que se ve a mitad de un arrastre (lo que se lleva apagado en su lugar y la línea
    // donde cae, como la deja `arrastre.ts`) y el menú de una carpeta del medio con Subir / Bajar / Orden por defecto.
    // Estas dos capturas apagan "Activas" para que cada líder se vea en su carpeta, en el orden que se arrastra.
    if (c === "orden-arrastrando") {
      setNombres((n) => ({ ...n, orden: { ...n.orden, prioridad: false } }));
      setTimeout(() => {
        const lis = lista.current;
        if (!lis || !linea.current) return;
        const L = lis.getBoundingClientRect();
        const unidades = (css: string) => [...lis.querySelectorAll<HTMLElement>(css)];
        const propia = unidades(".proy").find((p) => p.querySelectorAll(".lider").length >= 2);
        const hs = propia ? [...propia.querySelectorAll<HTMLElement>(".lider")].map((x) => x.closest<HTMLElement>("[data-lider]") ?? x) : unidades(".proy").slice(1);
        if (hs.length < 2) return;
        const quien = hs[hs.length - 1];
        const caja = hs[0].getBoundingClientRect();
        quien.setAttribute("data-movida", "");
        raiz.current?.setAttribute("data-moviendo", "");
        linea.current.style.width = `${caja.width}px`;
        linea.current.style.transform = `translate(${caja.left - L.left - lis.clientLeft + lis.scrollLeft}px, ${caja.top - 3 - L.top - lis.clientTop + lis.scrollTop}px)`;
        linea.current.setAttribute("data-ve", "");
      }, 700);
    }
    if (c === "orden-menu") {
      const medio = grupos.map((g) => g.proyecto).filter((p) => p !== GENERAL)[1];
      setNombres((n) => ({ ...n, orden: { carpetas: grupos.map((g) => g.proyecto).filter((p) => p !== GENERAL), lideres: {}, prioridad: false } }));
      setTimeout(() => {
        const el = lista.current?.querySelector<HTMLElement>(`[data-carpeta="${CSS.escape(medio ?? "")}"]`);
        if (!el) return;
        const r = el.getBoundingClientRect();
        setMenu({ x: r.left + 24, y: r.bottom - 4, de: { tipo: "carpeta", proyecto: medio }, origen: el });
      }, 500);
    }
    if (c === "activas" && MODO.variante === "plegada") setAperturas(plegadas([ACTIVAS]));
    if (c === "activas" && MODO.variante === "fijo") setNombres((n) => ({ ...n, orden: { ...n.orden, prioridad: false } }));
    if (MODO.porProyecto) setNombres((n) => ({ ...n, orden: { ...n.orden, modo: "proyecto" } }));
    if (c === "orden-prioridad") setNombres((n) => ({ ...n, orden: { ...n.orden, prioridad: true } }));
    if (c === "mover-menu") {
      setTimeout(() => {
        const el = lista.current?.querySelector<HTMLElement>("[data-lider]");
        const sid = el?.getAttribute("data-lider");
        if (!el || !sid) return;
        const r = el.getBoundingClientRect();
        setMenu({ x: r.left + 24, y: r.bottom - 4, de: { tipo: "lider", sid }, origen: el, mover: true });
      }, 500);
    }
    if (c === "colapsado") setAperturas(plegadas(proyectos.slice(1, 2)));
    if (c === "oculta") cerrarChats();
    // Angosto se ve lo abierto; la lista, con HILOS_VARIANTE=lista (o si no hay nada que abrir).
    if (esAngosto()) setAbierta((MODO.real && c === "lider") || !!MODO.variante?.endsWith("lista") || celu === "lista" || c === "vacio" || c === "calientes" || c === "foco-barra" || c === "orden-arrastrando" || c === "orden-menu" || c === "orden-prioridad" || c === "proyectos" || c === "activas" || c === "mover-menu" || (c.startsWith("maquinas") && c !== "maquinas-lider" && !c.startsWith("maquinas-selector")));
    if (c === "ajustes" || c === "ajustes-cierre" || c === "ajustes-sin-contestar" || c === "ajustes-sudo") setPanel("ajustes");
    // Las guías de pantalla: el panel que cada una necesita abierto.
    const pg = c.startsWith("guia-") ? panelDeCaptura(c.slice(5)) : null;
    if (pg) setPanel(pg.panel);
    if (c === "estadisticas" || c === "estadisticas-30" || c === "estadisticas-medido" || c === "estadisticas-vacia") setPanel("estadisticas");
    if (c === "registro") setPanel("registro");
    if (c.startsWith("tablero") && c !== "tablero-nuevo-chat") setPanel("tablero");
    if (c === "ramas" || c === "ramas-confirmar" || c === "ramas-analista" || c === "ramas-limpieza" || c === "ramas-conflicto" || c === "ramas-lanzar" || c === "ramas-lanzar-error") setPanel("ramas");
    if (c === "ramas-conflicto" || c === "ramas-lanzar" || c === "ramas-lanzar-error") {
      // Una rama que chocó con main: su fila ofrece Actualizar, y el paso previo se ve abierto (con el error de pa en la última).
      const quieta = ramas(hilos, new Map()).pendientes.flatMap((g) => g.filas).find((f) => f.estado !== "trabajando" && f.estado !== "colgado");
      if (quieta) {
        setConflictos(new Set([quieta.h.id]));
        setErrores(new Map([[quieta.h.id, "pa: conflicts merging into main. A worker can resolve it: pa atlas --actualizar 20261003-100900-13131"]]));
        if (c !== "ramas-conflicto") {
          const fallar = c === "ramas-lanzar-error";
          pasoWorker("actualizar", fallar ? () => Promise.reject(new Error("pa: effort 'max' with 'claude-opus-5-5' needs --ok-dueno")) : () => Promise.resolve());
        }
      }
    }
    if (c === "ramas-confirmar") {
      // Una rama con el Descartar armado (lo arma el panel) y otra a la que le fallaron los tests.
      const roja = ramas(hilos, new Map()).pendientes.flatMap((g) => g.filas)[1];
      if (roja) setErrores(new Map([[roja.h.id, tr("error.testsRojos")]]));
    }
    if (c === "arbol") {
      setAperturas(plegadas(proyectos.slice(0, 2)));
      setPliegues(new Set(grupos.flatMap((g) => g.ramas.map((r) => r.clave))));
    }
    if (c === "ocultos") {
      // El líder con más terminados escondidos, con su "N terminados" desplegado.
      const r = grupos
        .flatMap((g) => g.ramas)
        .filter((x) => x.tipo === "lider")
        .sort((x, y) => y.viejas.length - x.viejas.length)[0];
      if (r) setPliegues(new Set([r.clave]));
    }
    if (c === "cerrados") {
      setAperturas(plegadas(proyectos.slice(1, 4)));
      setCerradosAbiertos(true);
      setTimeout(() => lista.current?.scrollTo(0, lista.current.scrollHeight), 400);
    }
  }, [hilos, grupos, lideres, arbol]);

  // Virtualizada: lo que se movió (datos, colapsar, ancho) puede cambiar qué filas caen a la vista.
  useLayoutEffect(() => {
    if (virtual) avisarVentana();
  });
  useLayoutEffect(() => {
    if (!listaEl) return;
    const ro = new ResizeObserver(() => {
      // Al volver al riel, el resumen y Uso pueden achicar la lista después de restaurar el foco.
      const fila = listaEl.querySelector<HTMLElement>(".wbtn[data-cursor]:focus");
      if (fila) mostrarFila(listaEl, fila);
      avisarVentana();
    });
    ro.observe(listaEl);
    return () => ro.disconnect();
  }, [listaEl]);

  const hiloActivo = activa ? (todos.find((h) => h.id === activa) ?? null) : null;
  const liderActivo = sidActivo ? (arbol.lideres.get(sidActivo) ?? fantasmas.get(sidActivo) ?? null) : null;
  const recorrido = useRecorridoEstado();
  const lideresRecorrido = useMemo(() => [...arbol.lideres.values()], [arbol]);
  // Un chat abierto está visto: no vuelve a salir en el Recorrido.
  useEffect(() => verChat(liderActivo), [sidActivo, liderActivo?.espera?.desde]);
  const volverDelRecorrido = useAtras(angosto && recorrido.abierto, cerrarRecorrido, "recorrido");
  // Posponer la conversación que está abierta la saca de la barra: la vista se suelta (vuelve a su hora, con un aviso).
  useEffect(() => {
    if (sidActivo && pospuestos.some((p) => p.sid === sidActivo)) setActiva(null);
  }, [sidActivo, pospuestos]);
  // El subagente abierto: lo último que se supo de él queda aunque su sesión deje de seguirse (se cerró el líder).
  const ultimoSub = useRef<Subagente | null>(null);
  const uSub = deSub ? (subagentes[deSub.sid]?.find((u) => u.id === deSub.id) ?? null) : null;
  if (uSub || !deSub) ultimoSub.current = uSub;
  const subActivo = useMemo(
    () => (deSub && activa ? { clave: activa, u: uSub ?? (ultimoSub.current?.sid === deSub.sid && ultimoSub.current.id === deSub.id ? ultimoSub.current : null), lider: arbol.lideres.get(deSub.sid) ?? fantasmas.get(deSub.sid) ?? null } : null),
    [activa, uSub, arbol.lideres, fantasmas],
  );
  const subAbierto = useMemo(() => ({ abierta: deSub ? activa : null, abrir: abrirSub }), [activa, abrirSub]);
  const liderParaCupos = liderActivo ?? (subActivo ? (subActivo.lider ?? (subActivo.u ? { modelo: subActivo.u.modelo, titulo: "", actividad: subActivo.u.ultimo_en } : null)) : null);
  const workerParaCupos = useMemo(
    () =>
      hiloActivo
        ? {
            modelo: hiloActivo.modelo || (hiloActivo.jefe_id ? (arbol.lideres.get(hiloActivo.jefe_id)?.modelo ?? "") : ""),
            inicio: hiloActivo.inicio,
          }
        : null,
    [hiloActivo, arbol.lideres],
  );
  const cuposDeEsta = abiertoEnOtra(liderActivo?.maquina ?? hiloActivo?.maquina ?? subActivo?.lider?.maquina, maquinas.esta.id);
  const contextoCupos = useMemo<EntradaContextoCupo>(
    () => ({
      liderActivo: liderParaCupos,
      workerActivo: workerParaCupos,
      lideres: lideresVistos,
      workers: todos,
    }),
    [liderParaCupos, workerParaCupos, lideresVistos, todos],
  );
  // El panel de contexto mira al líder abierto, o al de lo abierto (un worker o un subagente), y a sus workers sin cerrar: los vivos primero.
  const liderContexto = liderActivo ?? subActivo?.lider ?? (hiloActivo?.jefe_id ? (arbol.lideres.get(hiloActivo.jefe_id) ?? fantasmas.get(hiloActivo.jefe_id) ?? null) : null);
  const corridasActivo = useMemo(() => (liderActivo ? todos.filter((h) => h.jefe_id === liderActivo.id) : []), [todos, liderActivo?.id]);
  const workersContexto = useMemo(() => {
    if (!liderContexto) return [];
    const vivo = (h: Hilo) => h.estado === "trabajando" || h.estado === "colgado";
    return todos
      .filter((h) => h.jefe_id === liderContexto.id && !["archivado", "integrado", "descartado", "revertido"].includes(h.estado))
      .sort((a, b) => Number(vivo(b)) - Number(vivo(a)) || b.inicio - a.inicio);
  }, [todos, liderContexto?.id]);

  // Misión del chat que se mira: sin líder (un chat nuevo, un worker suelto) no hay qué mostrar, y ni asoma ni se arrastra.
  const hayMision = angosto && !panel && liderContexto !== null;
  const misionCerca = useMisionCerca(hayMision && !abierta, misionAdelante);
  // Misión lleva su entrada encima de la del chat: el atrás la cierra a ella primero.
  const cerrarMision = useAtrasHoja(
    misionAdelante,
    useCallback(() => setConsumo(false), []),
    "mision",
  );
  const alternarMision = misionAdelante ? cerrarMision : alternarConsumo;
  const deslizarActivo = angosto && esTactil() && (!!activa || !!panel) && !tapa;
  useDeslizar(raiz, {
    activo: deslizarActivo,
    lugar: abierta ? 1 : misionAdelante ? -1 : 0,
    vista: panel ?? activa,
    // Deslizando manda el gesto: no se le anima nada encima.
    alMostrarLista: abierta || misionAdelante ? undefined : () => volverALista(),
    alMostrarChat: abierta ? cerrarChats : misionAdelante ? cerrarMision : undefined,
    alMostrarMision: hayMision && !abierta && !misionAdelante ? alternarConsumo : undefined,
    // Mantener apretado y después mover es arrastrar: si en el medio salió el menú de la fila, se va.
    alTomar: () => {
      cancelarToqueLargo();
      setMenu(null);
    },
    alAsomar: (hacia) => {
      if (hacia === -1) misionCerca.despertar();
      // Con la lista todavía escondida, que entre con el dedo ya ubicada en el chat abierto.
      else if (!abierta) ubicarAbierto(lista.current);
    },
  });

  // Mapa de flujo B3 al costado del chat del líder + Inspector compartido con Contexto en el dock derecho.
  const [nodoFlujoId, setNodoFlujoId] = useState<string | null>(null);
  const [flujoMaximizado, setFlujoMaximizado] = useState(false);

  const workersFlujo = useMemo(() => {
    // Los del líder y los lanzados sin jefe en su carpeta (`ssh pc pa …`, `pa` sin líder), como en la barra.
    const conocidos = new Set([...lideresVistos.map((l) => l.id), ...caidos.map((c) => c.id)]);
    return workersDelFlujo(todos, liderActivo, conocidos, (h) => dondeSeVe(h.proyecto, reemplazos));
  }, [todos, liderActivo, lideresVistos, caidos, reemplazos]);
  const subsFlujo = useMemo(() => (liderActivo ? (subagentes[liderActivo.id] ?? []) : []), [subagentes, liderActivo?.id]);
  const estadoWorkerFlujo = useCallback((h: Hilo) => estadoVisto(h, optimista.get(h.id)), [optimista]);
  const grafoLider = useGrafoLider({
    lider: liderActivo,
    liderNuevo: activa === LIDER_NUEVO,
    workers: workersFlujo,
    estadoWorker: estadoWorkerFlujo,
    subagentes: subsFlujo,
  });
  const nodoSeleccionado = useMemo(
    () => grafoLider.nodos.find((n) => n.id === nodoFlujoId) ?? null,
    [grafoLider.nodos, nodoFlujoId],
  );
  // Al cambiar de líder el mapa arranca limpio, sin cajón abierto.
  useEffect(() => {
    setNodoFlujoId(null);
  }, [liderActivo?.id]);
  // En el celular no va al costado: baja desde la cabecera del chat (hilo/flujo/FlujoCelular.tsx).
  const flujoDisponible = angosto ? Boolean(liderActivo) : !medio && Boolean(liderActivo || activa === LIDER_NUEVO);
  const { ve: flujoVe, guardado: flujoGuardado, alternar: alternarFlujo } = useLugarFlujo({
    chat: liderActivo?.id ?? (activa === LIDER_NUEVO ? LIDER_NUEVO : null),
    hay: activosDe(grafoLider.resumen) > 0,
    enUso: nodoSeleccionado !== null || flujoMaximizado,
    abiertoAntes: () => !MODO.datosFijos && guardado("hilos:flujo:abierto", (s) => s !== "0", true),
    alElegir: anotarFlujoAbierto,
  });
  const seleccionarNodoFlujo = useCallback((id: string) => {
    setNodoFlujoId((prev) => (prev === id ? null : id));
  }, []);
  const alternarMaximizarFlujo = useCallback(() => {
    setFlujoMaximizado((prev) => {
      const entrar = !prev;
      if (acoplado) {
        const chatsPlegado = acopleCtrl.acople.plegados.includes("chats");
        const ctxPanel = zonaDe(acopleCtrl.acople, "mision") ? "mision" : "contexto";
        const ctxPlegado = acopleCtrl.acople.plegados.includes(ctxPanel);
        if (entrar) {
          if (!chatsPlegado && zonaDe(acopleCtrl.acople, "chats")) acopleCtrl.plegar("chats");
          if (!ctxPlegado && zonaDe(acopleCtrl.acople, ctxPanel)) acopleCtrl.plegar(ctxPanel);
        } else {
          if (chatsPlegado) acopleCtrl.plegar("chats");
          if (ctxPlegado) acopleCtrl.plegar(ctxPanel);
        }
      }
      return entrar;
    });
  }, [acoplado, acopleCtrl]);
  // Cerrado con el mapa agrandado, los paneles que se plegaron para hacerle lugar vuelven.
  useEffect(() => {
    if (!flujoVe && flujoMaximizado) alternarMaximizarFlujo();
  }, [flujoVe, flujoMaximizado, alternarMaximizarFlujo]);
  // Lo abierto cambia: se guarda para volver (demorado, src/volver.ts).
  useEffect(huboCambio, [activa, panel, abierta]);
  // Lo que quedó abierto de la vez anterior y ya no existe (se archivó, se quitó, pasó más de un día): se abre normal, sin conversación.
  const porVerificar = useRef(vueltaInicial()?.activa ?? null);
  useEffect(() => {
    const a = porVerificar.current;
    if (!a || !listosPa || !listosLideres) return;
    porVerificar.current = null;
    if (a === activa && a !== LIDER_NUEVO && !hiloActivo && !liderActivo && !subActivo) setActiva(null);
  }, [listosPa, listosLideres, activa, hiloActivo, liderActivo, subActivo]);
  // La carpeta de lo que se está viendo (un líder, o un worker: la de su líder si cuelga de uno): se marca su marco.
  // "Te espera": título, bandeja y notificación; apagarlo al mirar esa conversación; la notificación abre la conversación.
  const workersPorJefe = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of trabajadores) if (w.jefe_id) m.set(w.jefe_id, (m.get(w.jefe_id) ?? 0) + 1);
    return m;
  }, [trabajadores]);
  useEspera(lideresVistos, sidActivo, workersPorJefe);
  useAlAbrirEspera(abrirLider);
  useAvisosWorkers();
  useAvisoRepaso();
  useAvisoSenuelo();

  const carpetaActiva = liderActivo
    ? liderActivo.proyecto
    : subActivo?.lider
      ? subActivo.lider.proyecto
      : hiloActivo && !cerrados.some((it) => it.h.id === hiloActivo.id)
      ? (arbol.lideres.get(hiloActivo.jefe_id ?? "")?.proyecto ?? dondeSeVe(hiloActivo.proyecto, reemplazos))
      : null;
  const tableroVivo = useTableroVivo(tableroAcoplado);
  const esperanEnTablero = useMemo(() => contadorPanel(tableroVivo.datos, carpetaActiva, slugsReg), [tableroVivo.datos, carpetaActiva, slugsReg]);

  // Al elegir o mover al líder, desplegá su grupo de espera. La carpeta la decide proyectoAbierto.
  const lugar = sidActivo ? lugarLider(arbol, sidActivo) : null;
  const desplegado = useRef<Lugar | null>(null);
  useLayoutEffect(() => {
    if (desplegado.current?.sid !== sidActivo) desplegado.current = null;
    // Buscando nadie está en espera: se decide al salir de la búsqueda.
    if (!lugar || buscando) return;
    const claves = aDesplegar(desplegado.current, lugar);
    desplegado.current = lugar;
    if (!claves.length) return;
    const espera = claves.filter((k) => k.includes(":"));
    if (espera.length) setPliegues((s) => (espera.every((k) => s.has(k)) ? s : new Set([...s, ...espera])));
    const sid = lugar.sid;
    requestAnimationFrame(() => lista.current?.querySelector(`[data-lider="${CSS.escape(sid)}"]`)?.scrollIntoView({ block: "nearest" }));
  }, [sidActivo, lugar?.proyecto, lugar?.espera, lugar?.dormido, buscando]);
  // --- B20: clic derecho y renombrar ----------------------------------------------

  /** Clic derecho (o Shift+F10 / la tecla de menú) sobre un worker, un líder o una carpeta. */
  const abrirMenu = (e: RatonReact) => {
    const el = e.target as HTMLElement;
    const w = el.closest<HTMLElement>("[data-fila]");
    const l = el.closest<HTMLElement>("[data-lider]");
    const c = el.closest(".proy-cab, .gl-cab-fila")?.querySelector<HTMLElement>("[data-carpeta]") ?? null;
    const de: MenuAbierto["de"] | null = w
      ? { tipo: "worker", id: w.dataset.fila! }
      : l
        ? { tipo: "lider", sid: l.dataset.lider! }
        : c
          ? { tipo: "carpeta", proyecto: c.dataset.carpeta! }
          : null;
    if (!de) return;
    e.preventDefault();
    const origen = w?.querySelector<HTMLElement>("button") ?? l ?? c;
    let { clientX: x, clientY: y } = e;
    // Desde el teclado puede no traer dónde: abajo de la fila.
    if (x === 0 && y === 0 && origen) {
      const r = origen.getBoundingClientRect();
      x = r.left + 16;
      y = r.bottom;
    }
    setRenombrando(null);
    setMenu({ x, y, de, origen });
  };

  /** Al proyecto se le puede poner logo si es una carpeta de verdad (no el home ni «otras») y hay selector de archivos (la ventana). */
  /** «Borrar proyecto…» sólo para un proyecto del registry (no el home ni «otras»). */
  const puedeBorrar = (proyecto: string) => proyecto !== GENERAL && proyecto !== OTRAS && proyectosReg.some((x) => x.slug === proyecto);
  const puedeLogo = (proyecto: string) => proyecto !== GENERAL && proyecto !== OTRAS && !!main?.archivo;

  /** Clic derecho en el ícono del riel: el mismo menú de la carpeta, abierto junto al ícono. */
  const menuDeRiel = (proyecto: string, e: RatonReact) => {
    e.preventDefault();
    const origen = e.currentTarget as HTMLElement;
    const r = origen.getBoundingClientRect();
    setRenombrando(null);
    setMenu({ x: r.right + 4, y: r.top, de: { tipo: "carpeta", proyecto }, origen });
  };

  /** Renombrar un proyecto (sólo cambia cómo se muestra): el campo aparece sobre el ícono o el encabezado desde el que se abrió el menú. */
  const renombrarProyecto = (slug: string, origen: HTMLElement | null) => {
    setMenu(null);
    if (!origen) return;
    const reg = proyectosReg.find((x) => x.slug === slug);
    const r = origen.getBoundingClientRect();
    setRenombrando({
      id: slug,
      valor: reg?.titulo ?? reg?.nombre ?? slug,
      original: reg?.nombre ?? slug,
      caja: { left: r.left, top: r.top, width: Math.max(r.width, 200), height: Math.max(r.height, 32) },
      letra: getComputedStyle(origen).font,
      origen,
      proyecto: true,
    });
  };

  /** Elegir el logo a mano (selector nativo) o volver al automático; el resultado se ve al toque en el riel. */
  const cambiarLogo = async (proyecto: string, quitar: boolean) => {
    try {
      if (quitar) return void (await fuenteProyectos.logo(proyecto, null));
      const url = await main?.archivo?.elegirLogo();
      if (url) await fuenteProyectos.logo(proyecto, url);
    } catch {
      // Si no se pudo, queda el logo de antes; el detalle del motivo está en Ajustes > Proyectos.
    }
  };

  const cerrarMenu = () => {
    menu?.origen?.focus();
    setMenu(null);
  };

  const empezarRenombre = (id: string, sel: string, original: string, valor: string, origen: HTMLElement | null) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) return;
    const r = el.getBoundingClientRect();
    // El campo llega hasta el borde de la fila: el título puede crecer.
    const f = (el.closest<HTMLElement>(".w, .lw, .lp-chat, .cal-isla, .cal-w, .fj-fila") ?? el).getBoundingClientRect();
    const caja = { left: r.left, top: r.top, width: Math.max(r.width, f.right - r.left - 8), height: r.height };
    setRenombrando({ id, valor, original, caja, letra: getComputedStyle(el).font, origen });
  };

  /** Guardar un título: vacío o igual al de siempre lo borra (vuelve la tarea o el nombre). */
  const guardarTitulo = (r: Renombrando, texto: string) => {
    setRenombrando(null);
    r.origen?.focus();
    const t = primeraLinea(texto).slice(0, 200);
    if (r.proyecto) {
      if (t !== r.valor) void fuenteProyectos.renombrar(r.id, !t || t === r.original ? null : t).catch(() => {});
      return;
    }
    const quitar = !t || t === r.original;
    // Un chat de otra máquina puede tener el nombre sólo allá: el borrado se manda igual aunque acá no haya nada guardado.
    const remoto = maquinas.otras.some((m) => r.id.startsWith(`${m.id}:`));
    if (t === r.valor || (quitar && !remoto && !nombres.titulos[r.id])) return;
    setNombres((n) => {
      const titulos = { ...n.titulos };
      if (quitar) delete titulos[r.id];
      else titulos[r.id] = t;
      return { ...n, titulos };
    });
    fuente.guardarTitulo(r.id, quitar ? "" : t);
  };

  /**
   * Mueve un líder a una carpeta de la barra (arrastrando o desde su menú). Si es la que le tocaría sin nada elegido, se borra la
   * asignación; si no, queda a mano (gana sobre el cwd y el primer worker). La carpeta de trabajo del líder no cambia.
   */
  const moverA = (sid: string, destino: string) => {
    const sinMano = new Map(mover);
    sinMano.delete(sid);
    const natural = armarArbol(todos, { optimista, lideres: lideresVistos, settleados, mover: sinMano, reemplazos, fijadas, ocultos, titulos, caidos, ahora: Math.floor(Date.now() / 1000) }).lideres.get(sid)?.proyecto;
    moverLider(sid, asignacionAlMover(natural, destino));
  };
  // Los oyentes duran lo que dure el nodo de la lista y usan la última versión de moverA.
  const moverARef = useRef(moverA);
  moverARef.current = moverA;

  /** Fijar un chat arriba de la barra, o soltarlo. Archivarlo o cerrarlo lo suelta solo (`leidos:marcar`, electron/nucleo.ts). */
  const anclarChat = (sid: string, si: boolean) => {
    setNombres((n) => ({ ...n, anclados: n.anclados.filter((x) => x !== sid).concat(si ? [sid] : []) }));
    fuente.guardarAnclado(sid, si);
  };

  /** La chinche del renglón fijado. Sin mouse, el foco sigue al chat hasta donde vuelve a quedar en la lista. */
  const soltarFijado = useCallback((sid: string, teclado: boolean) => {
    anclarChat(sid, false);
    if (teclado) requestAnimationFrame(() => lista.current?.querySelector<HTMLElement>(`[data-lider="${CSS.escape(sid)}"]`)?.focus());
  }, []);

  const moverLider = (sid: string, slug: string | null) => {
    setNombres((n) => {
      const proyectos = { ...n.proyectos };
      if (slug) proyectos[sid] = slug;
      else delete proyectos[sid];
      const { [sid]: _, ...fijadas } = n.fijadas ?? {};
      return { ...n, proyectos, fijadas };
    });
    fuente.guardarProyecto(sid, slug);
    setMovido((n) => n + 1);
  };
  // La fila enfocada puede irse del DOM (se movió de proyecto, terminó) y React no avisa ese `blur`: sin esto la lista queda
  // congelada hasta que algo vuelva a tomar y soltar el foco adentro.
  useEffect(() => {
    if (mirando.foco && !lista.current?.contains(document.activeElement)) setMirando((m) => ({ ...m, foco: false }));
  });

  // Reordenar arrastrando (`arrastre.ts`): un líder dentro de su carpeta, o una carpeta entre las demás.
  // Se guarda la lista entera de ese grupo, ya sin los líderes y las carpetas que no existen más.
  const linea = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // En captura el mouse real no cuenta.
    if (!listaEl || MODO.captura) return;
    return armarArrastre(listaEl, {
      raiz: () => raiz.current,
      linea: () => linea.current,
      puede: () => !ultimo.current.busqueda.trim(),
      // Mientras se arrastra, "Activas" y los proyectos no se reacomodan (`diferir`): lo que se agarra no se mueve de lugar.
      alArrastrar: (si) => setMirando((m) => (m.arrastre === si ? m : { ...m, arrastre: si })),
      alSoltar: (m) => {
        // Soltado sobre otra carpeta: el líder se mueve ahí (no se reordena).
        if (m.aCarpeta) return moverARef.current(m.id, m.aCarpeta);
        const { orden, grupos, titulos, recientes, ordenDibujado } = ultimo.current;
        const carpeta = m.grupo === CARPETAS ? null : m.grupo.slice(m.grupo.indexOf(":") + 1);
        const visibles = carpeta === null && ordenDibujado.length ? ordenDibujado.filter((p) => p !== GENERAL) : visiblesDe(grupos, orden, titulos, carpeta, recientes);
        if (!visibles) return;
        asentarOrden(reordenar(orden, carpeta, visibles, m.id, m.junto, m.antes));
      },
    });
  }, [ultimo, listaEl]);

  /** Guarda el orden que quedó (arrastrando o desde el menú), ya sin lo que no existe más. Sin cambio (`null`), nada. */
  const asentarOrden = (movido: Orden | null) => {
    if (!movido) return;
    const { lideresVistos, carpetasReg, grupos } = ultimo.current;
    const nuevo = podar(movido, {
      lideres: lideresVistos.length ? new Set(lideresVistos.map((l) => l.id)) : null,
      carpetas: carpetasReg.length ? new Set([...carpetasReg, ...grupos.map((x) => x.proyecto)]) : null,
    });
    setNombres((n) => ({ ...n, orden: nuevo }));
    fuente.guardarOrden(nuevo);
  };

  /** Vuelve al orden automático: borra lo que se acomodó a mano (carpetas y líderes); el interruptor de prioridad queda como estaba. */
  const ordenPorDefecto = () => {
    const sin = { ...ultimo.current.orden, carpetas: [], lideres: {} };
    setNombres((n) => ({ ...n, orden: sin }));
    fuente.guardarOrden(sin);
  };

  /** Elige cómo se ordena (Recientes, A-Z o Por proyecto): lo acomodado a mano se borra, así el modo se ve entero. */
  const ponerModo = (modo: ModoOrden) => {
    const nuevo: Orden = { ...ultimo.current.orden, carpetas: [], lideres: {}, modo };
    setNombres((n) => ({ ...n, orden: nuevo }));
    fuente.guardarOrden(nuevo);
  };

  /** Prende o apaga "Activas" y los proyectos que flotan (de fábrica, prendido); el orden puesto a mano rige en los dos casos. */
  const alternarPrioridad = () => {
    const nuevo: Orden = { ...ultimo.current.orden, prioridad: !prioridadPrendida(ultimo.current.orden) };
    setNombres((n) => ({ ...n, orden: nuevo }));
    fuente.guardarOrden(nuevo);
  };

  /**
   * Un lugar arriba o abajo desde el menú (`dir`), con el mismo `reordenar` que al soltar. El vecino es el
   * que se ve junto a la fila (un líder plegado en "en espera" no cuenta para uno que está a la vista).
   */
  const pasoOrden = (de: MenuAbierto["de"], dir: -1 | 1): Orden | null => {
    const { orden, grupos, titulos, recientes, ordenDibujado } = ultimo.current;
    if (de.tipo === "worker") return null;
    if (de.tipo === "carpeta" && ordenDibujado.length) {
      // En la lista por carpetas el vecino es el de su misma parte: «Calientes» o «Demás proyectos».
      const libres = ordenDibujado.filter((p) => p !== GENERAL);
      const parte = vivos.some((g) => g.proyecto === de.proyecto) ? vivos : demas;
      return de.proyecto === GENERAL ? null : reordenarPaso(orden, null, libres, de.proyecto, dir, parte.map((g) => g.proyecto).filter((p) => p !== GENERAL));
    }
    if (de.tipo === "carpeta") {
      const visibles = visiblesDe(grupos, orden, titulos, null, recientes);
      return visibles && de.proyecto !== GENERAL ? reordenarPaso(orden, null, visibles, de.proyecto, dir) : null;
    }
    const g = grupos.find((x) => [...x.ramas, ...x.espera, ...x.dormidos].some((r) => r.lider?.id === de.sid));
    const visibles = g && visiblesDe(grupos, orden, titulos, g.proyecto, recientes);
    if (!g || !visibles) return null;
    const mios = [g.ramas, g.espera, g.dormidos].find((rs) => rs.some((r) => r.lider?.id === de.sid))!;
    const juntos = new Set(mios.flatMap((r) => (r.lider ? [r.lider.id] : [])));
    return reordenarPaso(orden, g.proyecto, visibles, de.sid, dir, visibles.filter((id) => juntos.has(id)));
  };

  const ocultarTerminados = (proyecto: string, si: boolean) => {
    setNombres((n) => ({ ...n, ocultos: [...n.ocultos.filter((x) => x !== proyecto), ...(si ? [proyecto] : [])] }));
    fuente.guardarOculto(proyecto, si);
  };

  /** Borrar un worker terminado: `pa --archivar` (aunque tenga rama: para tirarla, Descartar). Optimista. */
  const borrarWorker = (h: Hilo) => {
    const id = h.id;
    setOptimista((m) => new Map(m).set(id, "archivado"));
    setErrores((m) => (m.has(id) ? new Map([...m].filter(([k]) => k !== id)) : m));
    fuente.cerrar({ ...h, origen: "jefe" }).catch((e) => {
      setOptimista((m) => new Map([...m].filter(([k]) => k !== id)));
      setErrores((m) => new Map(m).set(id, mensaje(e)));
    });
  };

  const copiar = (id: string) => void copiarConAviso(id);

  // «Quitar todos»: salen de la vista ya y se archivan al vencer el plazo de «Deshacer» (`pa` no tiene cómo desarchivar).
  const [porQuitar, setPorQuitar] = useState<ReadonlyMap<string, readonly string[]>>(new Map());
  const plazos = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const archivarQuitados = useRef((_ids: readonly string[]) => {});
  archivarQuitados.current = (ids) => {
    for (const id of ids) {
      const h = ultimo.current.hilos?.find((x) => x.id === id);
      if (h) borrarWorker(h);
    }
  };
  const soltarPlazo = (proyecto: string) => {
    clearTimeout(plazos.current.get(proyecto));
    plazos.current.delete(proyecto);
    setPorQuitar((m) => new Map([...m].filter(([p]) => p !== proyecto)));
  };
  const quitarTodos = (proyecto: string, items: readonly Item[]) => {
    const ids = [...(porQuitar.get(proyecto) ?? []), ...items.filter((it) => !sinMando(it.h, ultimo.current.maquinas)).map((it) => it.h.id)];
    soltarPlazo(proyecto);
    setPorQuitar((m) => new Map(m).set(proyecto, ids));
    plazos.current.set(proyecto, setTimeout(() => {
      archivarQuitados.current(ids);
      soltarPlazo(proyecto);
    }, PLAZO_DESHACER_MS));
  };

  const hacer = (m: MenuAbierto, o: Opcion) => {
    const { hilos, optimista, arbol } = ultimo.current;
    const listo = () => {
      setMenu(null);
      m.origen?.focus();
    };
    if (m.de.tipo === "worker") {
      const id = m.de.id;
      const h = hilos?.find((x) => x.id === id);
      if (!h) return listo();
      const visto = todos.find((x) => x.id === id) ?? h;
      if (o.a === "renombrar") {
        setMenu(null);
        return empezarRenombre(id, `[data-fila="${CSS.escape(id)}"] :is(.l1 .t, [data-titulo])`, h.tarea, visto.tarea, m.origen);
      }
      listo();
      // El menú pudo quedar abierto mientras se cortaba la conexión.
      if (o.a !== "copiar" && sinMando(h, ultimo.current.maquinas)) return;
      if (o.a === "settle") cerrar(id);
      else if (o.a === "parar") fuente.parar(h).catch((e) => setErrores((x) => new Map(x).set(id, mensaje(e))));
      else if (o.a === "seguir") setSeguirDe({ de: "worker", id, modelo: h.modelo });
      else if (o.a === "copiar") copiar(id);
      else if (o.a === "borrar" && cerrable(estadoVisto(h, optimista.get(id)))) borrarWorker(h);
      else if (o.a === "descartar") actuar(id, "descartar");
      return;
    }
    if (m.de.tipo === "lider") {
      const sid = m.de.sid;
      if (o.a === "mover") return setMenu({ ...m, mover: true });
      if (o.a === "renombrar") {
        setMenu(null);
        const original = lideres.find((l) => l.id === sid)?.nombre ?? "";
        return empezarRenombre(sid, `[data-lider="${CSS.escape(sid)}"] :is(.nom, [data-titulo])`, original, arbol.lideres.get(sid)?.nombre ?? original, m.origen);
      }
      listo();
      if (o.a === "subir" || o.a === "bajar") asentarOrden(pasoOrden(m.de, o.a === "subir" ? -1 : 1));
      else if (o.a === "defecto") ordenPorDefecto();
      else if (o.a === "prioridad") alternarPrioridad();
      else if (o.a === "anclar" || o.a === "soltar") anclarChat(sid, o.a === "anclar");
      else if (o.a === "settle") settleLiderYa(sid);
      else if (o.a === "parar") void fuente.liderParar(sid).catch(() => {});
      else if (o.a === "seguir") {
        const l = arbol.lideres.get(sid);
        setSeguirDe({ de: "lider", sid, modelo: l?.modelo ?? "", cuenta: l?.cuenta, proyecto: nombres.proyectos[sid] ?? l?.proyecto ?? GENERAL });
      } else if (o.a === "copiar") copiar(sid);
      else if (o.a === "borrar") cerrarLider(sid, "borrar");
      return;
    }
    const p = m.de.proyecto;
    if (o.a === "limpiar") {
      setMenu(null);
      setLimpiando({ proyecto: p, origen: m.origen });
      return;
    }
    if (o.a === "borrarProyecto") {
      setMenu(null);
      setBorrando({ slug: p, origen: m.origen });
      return;
    }
    if (o.a === "nueva") {
      setMenu(null);
      nuevaAqui(p);
      return;
    }
    listo();
    if (o.a === "renombrar") return renombrarProyecto(p, m.origen);
    if (o.a === "logo") void cambiarLogo(p, false);
    else if (o.a === "logoQuitar") void cambiarLogo(p, true);
    else if (o.a === "subir" || o.a === "bajar") asentarOrden(pasoOrden(m.de, o.a === "subir" ? -1 : 1));
    else if (o.a === "defecto") ordenPorDefecto();
    else if (o.a === "prioridad") alternarPrioridad();
    else if (o.a === "ocultar" || o.a === "mostrar") ocultarTerminados(p, o.a === "ocultar");
  };

  /** Qué puede hacer una fila con el orden a mano: sin buscar (ahí el orden es el de la búsqueda) y sólo líderes y carpetas. */
  const lugarMenu = (de: MenuAbierto["de"]): LugarMenu | undefined =>
    buscando || de.tipo === "worker" ? undefined : { sube: pasoOrden(de, -1) !== null, baja: pasoOrden(de, 1) !== null, defecto: hayOrdenManual(nombres.orden), prioridad: porPrioridad };

  /**
   * Elegido el modelo de «Seguir con otro modelo»: un worker sigue con `pa --seguir-con` (en su puesto y rama; aparece solo en la barra); un
   * líder abre uno nuevo en su misma carpeta con el resumen como primer mensaje y se va a él. Rechaza con el motivo (el selector lo muestra).
   */
  const seguirElegido = async (modelo: string) => {
    const s = seguirDe;
    if (!s) return;
    if (s.de === "worker") {
      const h = ultimo.current.hilos?.find((x) => x.id === s.id);
      if (h) exigirMando(h, ultimo.current.maquinas);
      await fuente.seguirConWorker(s.id, modelo);
      return setSeguirDe(null);
    }
    const effort = effortPara(modelo, effortsLeidos() ?? {});
    const sid = await fuente.liderSeguirCon(s.sid, { modelo, effort });
    // Queda en la misma carpeta de la barra que el original (si ésa se la había elegido a mano, se recuerda también para el nuevo).
    if (s.proyecto !== GENERAL) {
      setNombres((n) => ({ ...n, proyectos: { ...n.proyectos, [sid]: s.proyecto } }));
      fuente.guardarProyecto(sid, s.proyecto);
    }
    setFantasmas((m) => new Map(m).set(sid, fantasma(sid, { texto: "", modelo, effort }, s.proyecto)));
    alFrente();
    setPanel(null);
    setActiva(LIDER + sid);
    setSeguirDe(null);
  };

  /** Lo que se ve en el menú abierto, en el idioma de ahora. */
  /** En la computadora, el menú de un worker arranca con lo que su renglón no escribe: así se llega sin mouse. */
  const datosMenu = (m: MenuAbierto) => {
    const { de } = m;
    const h = de.tipo === "worker" && !esAngosto() ? todos.find((x) => x.id === de.id) : undefined;
    if (!h) return {};
    const lineas = datosWorker(h, estadoVisto(h, optimista.get(h.id)), h.maquina && h.jefe_maquina ? nombreMaquina(maquinas, h.maquina) : null);
    return {
      ariaLabel: `${tr("menu.aria")}: ${lineas.join(", ")}`,
      datos: (
        <div className="dw-menu-datos">
          {lineas.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      ),
    };
  };
  const itemsMenu = (m: MenuAbierto): ItemMenu[] => {
    const { de } = m;
    if (de.tipo === "lider" && m.mover) {
      const ya = nombres.proyectos[de.sid] ?? null;
      const donde = arbol.lideres.get(de.sid)?.proyecto ?? null;
      const [casa, ...lista] = carpetasParaMover({ registro: carpetasReg, enBarra: grupos.map((g) => g.proyecto), ya, nombre: (p) => nombreCarpeta(p, MODO.usuario, tr("barra.home"), titulosReg[p]) });
      return [
        { clave: "auto", texto: tr("menu.moverAuto"), marcado: ya === null, fijo: true, alElegir: () => (moverLider(de.sid, null), cerrarMenu()) },
        ...[casa, ...lista].map(({ p, texto }) => ({
          clave: `a:${p}`,
          texto,
          marcado: ya === p,
          nota: ya === null && donde === p ? tr("menu.moverActual") : undefined,
          alElegir: () => (moverA(de.sid, p), cerrarMenu()),
        })),
      ];
    }
    let ops: Opcion[] = [];
    let settle = 0;
    // Lo que hace el botón de cerrar de esta fila: integrar su rama, o sólo sacarla de la lista.
    let como: "integrar" | "archivar" = "archivar";
    let ocupado = false;
    if (de.tipo === "worker") {
      const h = hilos?.find((x) => x.id === de.id);
      if (h) {
        const e = estadoVisto(h, optimista.get(h.id));
        ops = accionesWorker(h, e, settleWorker(h, e, arbol.aCargo));
        // Sin conexión sólo queda lo que es de acá.
        if (sinMando(h, maquinas)) ops = ops.filter((o) => o.a === "renombrar" || o.a === "copiar");
        como = comoSettle(h);
      }
    } else if (de.tipo === "lider") {
      const l = arbol.lideres.get(de.sid);
      if (l) {
        const s = settleDe(ramaDe(arbol, de.sid));
        settle = s ?? 0;
        ocupado = l.ocupado;
        const lugar = lugarMenu(de);
        // Arriba van en el orden en que se fijaron: ahí no hay qué subir ni bajar.
        const fijado = fijados.some((f) => f.lider.id === de.sid);
        ops = accionesLider(l, s, lugar && fijado ? { ...lugar, sube: false, baja: false } : lugar, nombres.anclados.includes(de.sid));
      }
    } else ops = accionesCarpeta(ocultos.has(de.proyecto), lugarMenu(de), puedeLogo(de.proyecto) ? { propio: !!proyectosReg.find((x) => x.slug === de.proyecto)?.logo } : undefined, puedeBorrar(de.proyecto));
    const texto: Record<Opcion["a"], string> = {
      renombrar: tr("menu.renombrar"),
      mover: tr("menu.mover"),
      anclar: tr("menu.anclar"),
      soltar: tr("menu.soltar"),
      settle: tr(como === "integrar" ? "accion.integrar" : "accion.archivar"),
      parar: tr("accion.parar"),
      seguir: tr("menu.seguir"),
      copiar: tr("menu.copiar"),
      borrar: tr("menu.borrar"),
      descartar: tr("menu.descartar"),
      nueva: tr("menu.nueva"),
      limpiar: tr("limpiar.menu"),
      ocultar: tr("menu.ocultar"),
      mostrar: tr("menu.mostrar"),
      subir: tr("menu.subir"),
      bajar: tr("menu.bajar"),
      defecto: tr("menu.ordenDefecto"),
      prioridad: tr(porPrioridad ? "menu.ordenFijo" : "menu.ordenPrioridad"),
      logo: tr("pry.logoCambiar"),
      logoQuitar: tr("pry.logoQuitar"),
      borrarProyecto: tr("menu.borrarProyecto"),
    };
    const seguro: Partial<Record<Opcion["a"], string>> = {
      settle: tr(settle > 0 ? "menu.settleSeguro" : "menu.archivarLiderSeguro", { n: settle }),
      borrar: tr(ocupado ? "menu.borrarOcupadoSeguro" : "menu.borrarSeguro"),
      descartar: tr("menu.descartarSeguro"),
    };
    const items: ItemMenu[] = ops.map((o) => ({
      clave: o.a,
      texto: texto[o.a],
      seguro: o.confirmar ? seguro[o.a] : undefined,
      peligro: o.peligro,
      sub: o.a === "mover",
      icono: o.a === "anclar" ? <Pin size={14} aria-hidden /> : o.a === "soltar" ? <PinOff size={14} aria-hidden /> : undefined,
      alElegir: () => hacer(m, o),
    }));
    if (de.tipo === "carpeta") {
      items.splice(1, 0, {
        clave: "filtrar",
        texto: tr(de.proyecto === filtroVigente ? "riel.todoTip" : "riel.verSolo"),
        alElegir: () => {
          cerrarMenu();
          abrirChats();
          alternarProyecto(de.proyecto);
        },
      });
    }
    return items;
  };

  const fila = (it: Item, quieta?: boolean) => (
    <Fila
      key={it.h.id}
      quieta={quieta}
      h={it.h}
      estado={it.estado}
      apagada={deLider(it.h) && !activo(it)}
      cursor={cursor === it.h.id}
      activa={activa === it.h.id}
      nuevo={novedad(it.h, it.estado, leidos)}
      resuelto={resueltos.has(it.h.id)}
      error={errores.get(it.h.id) ?? null}
      settle={salidaWorker(it.h, it.estado, arbol.aCargo)}
      alAbrir={abrir}
      alCerrar={cerrar}
      alRetomar={retomarId}
    />
  );

  /** Los botones que salen con el hover de un worker (Integrar, Archivar, Retomar…): los mismos de su fila, para las islas de «Calientes» y «Anteriores». */
  const botonesWorker = (it: Item): ReactNode => {
    const salida = salidaWorker(it.h, it.estado, arbol.aCargo);
    if (!salida || sinMando(it.h, maquinas)) return null;
    return (
      <Acciones>
        <AccionesWorker id={it.h.id} salida={salida} como={comoSettle(it.h)} alCerrar={cerrar} alRetomar={retomarId} className="mini" />
      </Acciones>
    );
  };
  /** Y los de un renglón de «Anteriores»: los de un worker o, sin él, Settle o Cerrar líder (los de la fila del líder). */
  const botonesPlana = (e: EntradaPlana, it: Item | null): ReactNode => {
    if (it) return botonesWorker(it);
    const l = e.rama.lider;
    if (!l) return null;
    const ramas = settleDe(e.rama);
    if (ramas !== null)
      return (
        <Acciones>
          <SettleLider l={l} ramas={ramas} alSettle={settleLiderYa} className="mini" />
        </Acciones>
      );
    return l.origen === "app" ? (
      <Acciones>
        <CerrarLider l={l} alCerrar={cerrarLider} className="mini" />
      </Acciones>
    ) : null;
  };

  const plegados: Pliegues = {
    porProyecto: verVigente ? SIN_APARTAR.porProyecto : apartados.porProyecto,
    porLider: verVigente ? SIN_APARTAR.porLider : apartados.porLider,
    porQuitar: new Set([...porQuitar.values()].flat()),
    errores,
    abierto: activa,
    cursor,
    alAbrir: abrir,
    acciones: botonesWorker,
    alQuitar: quitarTodos,
    alDeshacer: soltarPlazo,
  };

  const controlAcople = useMemo<UseAcople>(
    () => ({
      ...acopleCtrl,
      cerrar: (p) => {
        acopleCtrl.cerrar(p);
        if (p === "chats") setAbierta(false);
        // El botón queda prendido mientras siga abierto el otro de los dos (Misión o Contexto).
        if ((p === "mision" && !zonaDe(acopleCtrl.acople, "contexto")) || (p === "contexto" && !zonaDe(acopleCtrl.acople, "mision"))) {
          setConsumo(false);
          if (esVentana()) fuente.guardarConsumo(false);
        }
      },
      abrir: (p, desplegar) => {
        acopleCtrl.abrir(p, desplegar);
        if (p === "chats") setAbierta(true);
        if (p === "mision" || p === "contexto") {
          setConsumo(true);
          if (esVentana()) fuente.guardarConsumo(true);
        }
      },
      restablecer: () => {
        acopleCtrl.restablecer();
        // De fábrica es la columna única abierta, también si estaba achicada con Ctrl+B.
        if (rielPlegado.current) alternarModoRiel();
        setAbierta(true);
        setConsumo(true);
        if (esVentana()) fuente.guardarConsumo(true);
      },
    }),
    [acopleCtrl],
  );
  const alternarPanel = (cual: CualPanel) => {
    alFrente();
    setPanel((p) => (p === cual ? null : cual));
  };
  // «Ver en el Registro» (el pie del renglón del chat): siempre abre, nunca cierra.
  const traerRegistro = useRef(() => {});
  traerRegistro.current = () => {
    alFrente();
    setPanel("registro");
  };
  useEffect(() => alPedirRegistro(() => traerRegistro.current()), []);
  // «Probarlo» de «Qué cambió» en algo del chat: el abierto, o el primero de la lista.
  const volverAlChat = useRef(() => {});
  volverAlChat.current = () => {
    const lider = lideres.find((l) => !l.caido);
    if (activa?.startsWith(LIDER)) abrir(activa);
    else if (lider) abrir(LIDER + lider.id);
    else abrirLiderNuevo();
  };
  useEffect(() => alPedirChat(() => volverAlChat.current()), []);
  // «Qué cambió» se abre sola al entrar, con todo cargado, salvo que el chat abierto esté esperando a la persona. Los demás no cuentan:
  // quien tiene varios casi siempre tiene uno esperando, y no la vería nunca.
  const hayPedido = useRef(false);
  hayPedido.current = lideres.some((l) => !l.caido && activa === LIDER + l.id && (l.pide || l.espera?.motivo === "pide" || l.espera?.motivo === "pregunta"));
  const cargado = listosLideres && hilos !== null;
  useEffect(() => {
    if (cargado) void entrarQueCambio(() => hayPedido.current);
  }, [cargado]);
  // El Recorrido se abre solo al entrar, sólo en la computadora y con la pantalla libre.
  const librePara = useRef({ lideres: lideresRecorrido, libre: false });
  librePara.current = { lideres: lideresRecorrido, libre: !angosto && !panel && (!activa || activa === LIDER_NUEVO) };
  useEffect(() => {
    if (cargado) entrarRecorrido(() => ({ nuevos: pasosNuevos(librePara.current.lideres, recorrido.vistos).nuevos.map((p) => p.id), libre: librePara.current.libre }));
  }, [cargado]);
  // En el celular quedan el Tablero, «Más» y Ajustes (y Privado cuando tiene algo para decir); lo demás va al menú de «Más».
  const enMas: [CualPanel, string][] = angosto
    ? [
        ...BOTONES_PIE.filter(([cual]) => cual !== "tablero").map(([cual]): [CualPanel, string] => [cual, tr(PANELES[cual])]),
        ...(privadoDisponible && !actividadPrivado ? [["privado", tr(claveBotonPrivado(privadoAbierto))] as [CualPanel, string]] : []),
      ]
    : [];
  const rielCon = (propio: { modo: ModoRiel; alOcultar: () => void; contenido?: ReactNode; controles?: ReactNode; buscar?: ReactNode; historial?: ReactNode }) => (
  <Riel
    fichas={fichas}
    celular={angosto}
    {...propio}
    alModo={angosto ? undefined : alternarModoRiel}
    cuentas={cuentasResumen}
    ver={verVigente}
    alVer={alternarVer}
    alTodos={verTodos}
    filtro={filtroVigente}
    viendo={carpetaActiva ?? null}
    alFiltrar={(p) => {
      abrirChats();
      filtrarProyecto(p);
    }}
    alMenu={menuDeRiel}
    // En la carcasa de Windows el .exe se actualiza con lo suyo (Ajustes > Trama para Windows): acá no.
    avisos={<AvisosRiel trama={!carcasa() && !carcasaActualiza} celular={angosto} />}
    cupos={<CuposRiel contexto={contextoCupos} soloEsta={cuposDeEsta} />}
    pie={
      <footer className="pie" data-guia="pie" style={{ "--n": BOTONES_PIE.length + 1 + (privadoDisponible ? 1 : 0) + (esVentana() ? 1 : 0) } as CSSProperties}>
        {/* Cada botón abre su panel a la derecha; otro clic (o Esc) lo cierra. */}
        {BOTONES_PIE.filter(([cual]) => !angosto || cual === "tablero").map(([cual, icono]) => (
          <BotonPie
            key={cual}
            panel={cual}
            icono={icono}
            etq={tr(PANELES[cual])}
            activo={panel === cual}
            n={cual === "tablero" ? esperan : 0}
            alClic={() => alternarPanel(cual)}
          />
        ))}
        {/* Privado: un botón más del pie, sólo donde la ventana lo tiene. Su ícono y su texto dicen si la bóveda está abierta. */}
        {privadoDisponible && (!angosto || actividadPrivado) ? (
          <BotonPie
            panel="privado"
            icono={privadoAbierto ? LockOpen : Lock}
            etq={tr(claveBotonPrivado(privadoAbierto))}
            palabra={tr("pie.palabra.privado")}
            activo={panel === "privado"}
            actividad={actividadPrivado}
            alClic={() => alternarPanel("privado")}
          />
        ) : null}
        {esVentana() && !angosto ? (
          // Con Privado abierto queda `aria-disabled` (no `disabled`): así el tooltip y el lector de pantalla llegan a la explicación.
          <button type="button" className="pie-b" aria-label={puedeReportar(privadoAbierto) ? tr("reporte.boton") : `${tr("reporte.boton")}: ${tr("reporte.noPrivado")}`}
            data-tip={puedeReportar(privadoAbierto) ? tr("reporte.boton") : tr("reporte.noPrivado")} data-panel="reporte" aria-pressed={reporte !== undefined}
            aria-disabled={!puedeReportar(privadoAbierto) || undefined} onClick={(e) => void abrirReporte(e.currentTarget)}>
            <Bug size={16} strokeWidth={1.8} />
            <span className="pie-etq" aria-hidden="true">{tr("pie.palabra.reporte")}</span>
          </button>
        ) : null}
        {angosto ? (
          <button type="button" className="pie-b" aria-label={tr("pie.mas")} data-tip={tr("pie.mas")} data-panel="mas" aria-haspopup="menu" aria-expanded={menuPie !== null}
            aria-pressed={enMas.some(([cual]) => cual === panel)}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setMenuPie({ x: r.right + 4, y: r.top, origen: e.currentTarget });
            }}>
            <Ellipsis size={16} strokeWidth={1.8} />
          </button>
        ) : null}
        <BotonPie
          panel="ajustes"
          icono={Settings}
          etq={tr(PANELES.ajustes)}
          activo={panel === "ajustes"}
          alClic={() => alternarPanel("ajustes")}
          alAcercarse={precargarAjustes}
        />
      </footer>
    }
  />
  );
  const modoClasico = (justo: boolean) => modoVisto(modoRiel, { angosto, justo, agrandado: rielAgrandado });
  // En el escritorio el riel lo dibuja `Acople`: aparte o, con Chats solo a la izquierda, como marco suyo.
  const rielAcople: RielAcople = {
    plegado: modoRiel === "angosto",
    anchoClasico: ANCHO_RIEL[modoClasico(pocoLugar && chatsAbierto)],
    dibujar: (estado, marco) => {
      // En la columna única manda lo que la persona eligió: «sin lugar» (`useJusto`) no la achica.
      rielJusto.current = estado === "clasico" && pocoLugar && chatsAbierto;
      rielPlegado.current = estado === "plegado";
      return rielCon({
        modo: estado === "marco" ? "ancho" : estado === "plegado" ? "angosto" : modoClasico(rielJusto.current),
        // Plegada la columna, la marca muestra la lista (ocultarla no cambiaría nada a la vista).
        alOcultar: estado === "plegado" ? abrirChats : alternarBarra,
        ...marco,
        // En la columna única el buscador sube a la cabecera del riel: la columna de Chats va sin su fila de arriba.
        ...(marco ? { contenido: barraCol(false), buscar: filaTop(!apretada), historial: apretada ? <span className="res-fin">{controlesLista}{botonHistorial}</span> : botonHistorial } : null),
      });
    },
  };
  // Las carpetas que se dibujan debajo: sólo sin la isla plana.
  const fichasDibujadas = plano ? [] : [...fichaPorProyecto.values()].filter((f) => !filtroVigente || f.proyecto === filtroVigente);
  // Buscando puede coincidir casi todo: van primero los chats que entran a la vista y el resto se suma por tandas, hasta que están todos.
  // Con el cursor en una fila van todos ya: puede estar en cualquiera.
  const ramasFicha = fichasDibujadas.map((f) => {
    const g = grupoPorProyecto.get(f.proyecto);
    return g ? g.ramas.length + g.espera.length + g.dormidos.length : 1;
  });
  const totalRamas = ramasFicha.reduce((n, x) => n + Math.max(1, x), 0);
  const topeRamas = !buscando || cursor !== null || MODO.datosFijos ? Infinity : tanda.q === busqueda ? tanda.n : TANDA;
  const topes = repartirTope(ramasFicha, topeRamas);
  const faltaTanda = topeRamas < totalRamas;
  useEffect(() => {
    if (!faltaTanda) return;
    const id = setTimeout(() => startTransition(() => setTanda({ q: busqueda, n: topeRamas + TANDA })), ESPERA_TANDA_MS);
    return () => clearTimeout(id);
  }, [faltaTanda, topeRamas, busqueda]);
  // El historial de chats (archivados y cerrados), a la vista y no sólo en el menú de orden o con Ctrl+H.
  const botonHistorial = (
    <button
      type="button"
      className="orden historial-abrir"
      aria-haspopup="dialog"
      aria-expanded={historial !== null}
      aria-label={tr("historial.abrirTip")}
      data-tip={tr("historial.abrirTip")}
      onClick={(e) => setHistorial({ origen: e.currentTarget })}
    >
      <History size={16} strokeWidth={2} aria-hidden="true" />
    </button>
  );
  const modoTxt = manual ? tr("orden.manual") : tr(porNombre ? "orden.az" : "orden.recientes");
  // Buscar y chat nuevo: en el celular y en la columna única van arriba de todo, al lado de la marca (los dibuja el riel); con Chats en
  // su propio panel, arriba de ese panel, con el historial.
  // Cómo se acomoda lo que no se movió a mano, y buscar en todo: dentro del buscador, o junto al historial si no entran.
  const controlesLista = (
    <>
      <button
        type="button"
        className="orden orden-top"
        data-guia="limpiar-chats"
        aria-haspopup="menu"
        aria-expanded={menuOrden !== null}
        aria-label={`${tr("orden.aria")}: ${modoTxt}`}
        data-tip={`${tr("orden.aria")}: ${modoTxt}`}
        onClick={(e) => {
          const c = e.currentTarget.getBoundingClientRect();
          setMenuOrden({ x: c.left, y: c.bottom + 4, origen: e.currentTarget });
        }}
      >
        <ListFilter size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      <BotonMemoria abierto={memoria} alClic={() => setMemoria(true)} />
    </>
  );
  const filaTop = (conControles: boolean) => (
    <div className="fila-top">
      {/* En la computadora, el campo, el orden y la memoria son una sola pieza (lista-grupos.css); en el celular la caja no existe. */}
      <div className="buscar-caja">
      <label className="buscar">
        <Search size={14} strokeWidth={2} />
        <CampoBuscar ref={campo} buscador={buscador} />
        <kbd data-atajo={buscando ? undefined : ""}>{buscando ? tr("barra.nDeTotal", { n: hilosArbol(arbolVisto), total: hilosArbol(arbolSinBuscar) }) : "Ctrl F"}</kbd>
      </label>
      {conControles ? controlesLista : null}
      </div>
      <button
        type="button"
        className="nueva"
        data-guia="nueva"
        aria-label={tr("lider.nuevo")}
        data-tip={tr("lider.nuevoTipN")}
        aria-pressed={activa === LIDER_NUEVO}
        onClick={abrirLiderNuevo}
      >
        <Plus size={16} strokeWidth={2.2} />
      </button>
    </div>
  );
  /** `suelta`: el panel de Chats lejos del riel, que dibuja su propia fila de arriba. */
  const barraCol = (suelta: boolean) => (
  <div className="barra-col">
  {suelta ? (
    <div className="top">
      {filaTop(true)}
      {botonHistorial}
    </div>
  ) : null}

  {MODO.captura ? null : <EntradaRecorrido lideres={lideresRecorrido} celular={angosto} />}
  <motion.div
    ref={ponerRefLista}
    layoutScroll
    className="lista"
    // Barra angosta (≤ 340 px de la letra 13): el chip de modelo dice «S high» en vez de «Sonnet high».
    data-estrecha={estrecha ? "" : undefined}
    onScroll={virtual ? avisarVentana : undefined}
    onPointerMove={() => !MODO.datosFijos && ultimo.current.cursor && setCursor(null)}
    onPointerEnter={() => setMirando((m) => (m.mouse ? m : { ...m, mouse: true }))}
    onPointerLeave={() => setMirando((m) => (m.mouse ? { ...m, mouse: false } : m))}
    onFocus={() => setMirando((m) => (m.foco ? m : { ...m, foco: true }))}
    onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setMirando((m) => (m.foco ? { ...m, foco: false } : m))}
    onContextMenu={abrirMenu}
  >
    {filtroVigente !== null ? (
      <div className="gl-solo">
        <span>{tr("grupo.solo", { p: nombreDeTira(filtroVigente) })}</span>
        <button type="button" className="gl-todos" onClick={verTodos}>
          <X size={14} strokeWidth={2} aria-hidden="true" />
          {tr("riel.todoTip")}
        </button>
      </div>
    ) : null}
    <DeslizarChats lista={lista} orden={ordenChats} firma={firmaChats} contexto={corteChats} activo={animarChats}>
    <Fijados
      fijados={fijados}
      enGrupos={plano}
      nombreDe={nombreDeTira}
      liderAbierto={sidActivo}
      resueltos={resueltosLista}
      alAbrir={abrirLider}
      alSoltar={soltarFijado}
    />
    {plano ? null : (
    <Calientes
      items={calientes}
      sueltos={sueltos}
      accionesSuelta={botonesWorker}
      nombreDe={nombreDeTira}
      liderAbierto={sidActivo}
      workerAbierto={activa}
      cursor={cursor}
      plegados={calPlegados}
      alPlegar={plegarCaliente}
      alAbrirLider={abrirLider}
      alAbrirWorker={abrir}
    />
    )}
    {/* El error de `pa` va arriba sin tapar lo último que se leyó bien. */}
    {errorDatos ? (
      <div className="lista-aviso" data-error="" role="alert">
        {errorDatos}
      </div>
    ) : hilos ? null : (
      <div className="lista-aviso">{tr("barra.leyendo")}</div>
    )}
    {hilos ? (
      // Recién con los datos: si no, la primera carga entraría animada.
      <LoBuscado.Provider value={busqueda}>
      {plano ? (
        <ListaGrupos
          vivos={vivos}
          demas={demas}
          nombreDe={nombreDeTira}
          abierto={grupoAbierto}
          demasAbierto={demasAbierto}
          alAlternarDemas={() => fijarApertura(claveGrupo(DEMAS), !demasAbierto)}
          conFijados={fijados.length > 0}
          fijo={!!verVigente}
          alAlternar={(p) => fijarApertura(claveGrupo(p), !grupoAbierto(p))}
          activa={activa}
          cursor={cursor}
          calPlegados={calPlegados}
          alPlegarCaliente={plegarCaliente}
          plegados={workersPlanaPlegados}
          alPlegar={(r) => plegar(claveWorkers(r.lider!.id))}
          alAbrirLider={abrirLider}
          alAbrirWorker={abrir}
          resueltos={resueltosLista}
          integrar={integrar}
          nuevo={(it) => novedad(it.h, it.estado, leidos)}
          acciones={botonesPlana}
          accionesSuelta={botonesWorker}
          arrastra={!verVigente && !MODO.captura}
          alNueva={nuevaAqui}
          otros={(p) => {
            const claude = porCarpetaCC.get(p) ?? SIN_CONVS;
            const guardados = archivadosDe(p);
            return (
              <>
                {claude.length ? <ClaudeCode convs={claude} abierta={desplegada(claveClaude(p))} alPlegar={() => plegar(claveClaude(p))} alAbrir={abrirClaude} conCarpeta={p === OTRAS} personal={p === GENERAL} /> : null}
                {guardados.length ? <Archivados chats={guardados} abierta={desplegada(claveArchivados(p))} alPlegar={() => plegar(claveArchivados(p))} alDesarchivar={desarchivar} buscando={false} /> : null}
              </>
            );
          }}
        />
      ) : null}
      <AnimatePresence mode="popLayout" initial={false}>
        {fijados.length === 0 && (plano ? entradasPlana.length === 0 && calientes.length === 0 && sueltos.length === 0 && extrasCC.length === 0 : grupos.length === 0 && extrasCC.length === 0) ? (
          <motion.div
            key="vacio"
            layout="position"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="lista-aviso"
          >
            {buscando ? (cerrados.length ? tr("barra.soloCerrados") : tr("barra.sinResultados")) : tr("barra.nadaActivo")}
          </motion.div>
        ) : null}
        {/* Con un proyecto elegido se dibuja sólo ése; con «Todos» (sin buscar) lo reemplaza la isla plana de arriba. */}
        {fichasDibujadas.map((ficha, i) => {
          const p = ficha.proyecto;
          const g = grupoPorProyecto.get(p);
          if (topes[i] === 0) return null;
          return (
            <Carpeta
              key={p}
              tope={topes[i]}
              g={g ?? { proyecto: p, ramas: [], espera: [], dormidos: [], cuenta: 0 }}
              ficha={ficha}
              viendo={p === carpetaActiva}
              liderActivo={activa}
              alAbrirLider={abrirLider}
              alCerrarLider={cerrarLider}
              alSettleLider={settleLiderYa}
              desplegada={desplegada}
              alAlternar={alternar}
              alPlegar={plegar}
              fila={fila}
              virtual={virtual}
              conTerminados={buscando}
              filtrando={!!verVigente}
              resueltos={resueltosLista}
              orden={nombres.orden}
              recientes={recientes}
              mueve={!!g && !buscando && !verVigente && !MODO.captura}
              claude={buscando || verVigente || ficha.apagado ? SIN_CONVS : (porCarpetaCC.get(p) ?? SIN_CONVS)}
              archivados={ficha.apagado ? SIN_ARCHIVADOS : archivadosDe(p)}
              alDesarchivar={desarchivar}
              workersPlegados={workersPlegados}
              buscando={buscando}
              alAbrirClaude={abrirClaude}
              alNueva={nuevaAqui}
            />
          );
        })}
        {cerrados.length > 0 ? (
          <motion.div
            key="cerrados"
            layout="position"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={RESORTE}
            className="bloque-cerrados"
          >
            <button
              type="button"
              className="cerrados"
              aria-expanded={verCerrados}
              onClick={() => setCerradosAbiertos((a) => !a)}
            >
              <span>{tr("barra.cerrados", { n: cerrados.length })}</span>
              <ChevronDown className="chevron" size={12} strokeWidth={2} />
            </button>
            <AnimatePresence mode="popLayout" initial={false}>
              {verCerrados ? (
                <motion.ul
                  key="cerradas"
                  className="cerradas"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.12 }}
                >
                  <Filas items={cerrados} virtual={virtual} fila={fila} />
                </motion.ul>
              ) : null}
            </AnimatePresence>
          </motion.div>
        ) : null}
      </AnimatePresence>
      </LoBuscado.Provider>
    ) : null}
    </DeslizarChats>
    {/* Dónde cae lo que se arrastra: la ubica `arrastre.ts`, sin render. */}
    <div ref={linea} className="cae" aria-hidden="true" />
  </motion.div>

  </div>
  );
  const dormias = (
    <Suspense fallback={null}>
      <Dormias lideres={lideresVistos} hilos={todos} listos={listosPa && listosLideres} sidActivo={sidActivo} slugs={slugsReg} compartiendo={!!compartido} alAbrirChat={abrirLider} alAvisar={avisarLider} />
    </Suspense>
  );
  const pantallaRecorrido = (
    <Suspense fallback={<div className="rc rc-espera" />}>
      <PantallaRecorrido lideres={lideresRecorrido} alAbrir={abrirLider} alNuevo={pedirNuevo} alSalir={angosto ? volverDelRecorrido : cerrarRecorrido} />
    </Suspense>
  );
  const centroEl = (
    <Fragment>
        {recorrido.abierto && !angosto ? <main className="hilo rc-centro">{pantallaRecorrido}</main> : null}
        {recorrido.abierto && angosto ? createPortal(<div className="rc-hoja-celular">{pantallaRecorrido}</div>, document.body) : null}
        <Suspense fallback={null}>
          <Vista
            h={hiloActivo}
            estado={hiloActivo ? estadoVisto(hiloActivo, optimista.get(hiloActivo.id)) : null}
            settle={hiloActivo ? salidaWorker(hiloActivo, estadoVisto(hiloActivo, optimista.get(hiloActivo.id)), arbol.aCargo) : null}
            lider={liderActivo}
            corridas={corridasActivo}
            sub={subActivo}
            settleLider={sidActivo ? settleDe(ramaDe(arbol, sidActivo)) : null}
            liderNuevo={activa === LIDER_NUEVO}
            alLiderCreado={liderCreado}
            alLiderNuevo={abrirLiderNuevo}
            alCerrarLider={cerrarLider}
            alSettleLider={settleLiderYa}
            lideres={arbol.lideres}
            alAbrirLider={abrirLider}
            alAbrirHilo={abrir}
            integrar={integrarAviso}
            barraAbierta={abiertaVista}
            alAlternarBarra={angosto ? volverALista : alternarBarra}
            alMision={hayMision ? alternarConsumo : undefined}
            alCerrar={cerrar}
            alPasar={pasar}
            alRetomar={retomarId}
            flujo={{
              disponible: flujoDisponible,
              abierto: flujoVe,
              guardado: flujoGuardado,
              alAlternar: alternarFlujo,
              grafo: grafoLider,
              seleccionado: nodoSeleccionado?.id ?? null,
              alSeleccionar: seleccionarNodoFlujo,
              alCerrarDetalle: () => setNodoFlujoId(null),
              acciones: { alAbrirHilo: abrir, alAbrirSub: abrirSub, alCerrarWorker: cerrar, alRetomarWorker: retomarId },
              maximizado: flujoMaximizado,
              alAlternarMaximizar: alternarMaximizarFlujo,
            }}
          />
        </Suspense>
        {/* El panel va al lado y la vista se esconde por CSS (`data-panel`): no se desmonta. */}
        {panel ? (
          <Panel
            cual={panel}
            puentePrivado={puentePrivado}
            barraAbierta={abiertaVista}
            alAlternarBarra={angosto ? volverALista : alternarBarra}
            alVolver={() => setPanel(null)}
            chats={chatsRegistro}
            ramas={{ hilos: vistos, optimista, errores, enCurso, alActuar: actuar, alAbrir: abrir, alRetomar: retomar, alArreglar: arreglar, alActualizar: actualizarRama, conflictos, analista }}
            tablero={{ carpetas: slugsReg, lideres: lideresTablero, alIniciar: iniciarTarea, alAbrirLider: abrirLider, alRedactar: redactarTablero, avisar: { lideres: lideresAviso, jefeDe, alAvisar: avisarLider } }}
          />
        ) : null}
        {/* El botón del panel de contexto vive arriba a la derecha de la ventana, fijo (CSS `.ctx-boton`): así se ve y cierra el panel
            también cuando el panel tapa la conversación (ancho medio). No va en el pie: lo que abre cae sobre su costado. */}
        <button
          type="button"
          className="ctx-boton"
          aria-label={tr(consumoVista ? "ctxp.ocultar" : "ctxp.mostrar")}
          data-tip={tr(consumoVista ? "ctxp.ocultar" : "ctxp.mostrar")}
          aria-pressed={consumoVista}
          onClick={alternarConsumo}
        >
          <PanelRight size={16} strokeWidth={1.8} />
        </button>
        {/* El panel de contexto, a la derecha de todo: el líder que se mira (o el del worker que se mira) y sus workers. */}
    </Fragment>
  );
  const VIVOS_APP: readonly PanelId[] = ["chats", "mision", "contexto", "cupo", "tablero"];
  const panelesAcople: Partial<Record<PanelId, PanelDef>> = {
    chats: {
      titulo: tr("acople.chats"),
      icono: <MessageSquare size={16} strokeWidth={1.8} aria-hidden></MessageSquare>,
      contenido: barraCol(true),
    },
    mision: {
      titulo: tr("acople.mision"),
      icono: <Target size={16} strokeWidth={1.8} aria-hidden></Target>,
      indicador: (
        <Suspense fallback={null}>
          <IndicadorMision lider={liderContexto} hilos={todos} slugs={slugsReg} />
        </Suspense>
      ),
      contenido: (
        <Suspense fallback={null}>
          {panel === "privado" ? <ContextoPrivado acoplado alCerrar={alternarConsumo} /> : null}
          <PanelMision acoplado lider={liderContexto} workers={workersContexto} hilos={todos} carpeta={carpetaActiva} slugs={slugsReg} alCerrar={alternarConsumo} alAbrirHilo={abrir} />
        </Suspense>
      ),
    },
    contexto: {
      titulo: tr("acople.contexto"),
      icono: <Layers size={16} strokeWidth={1.8} aria-hidden></Layers>,
      contenido: (
        <Suspense fallback={null}>
          {panel === "privado" ? <ContextoPrivado acoplado alCerrar={alternarConsumo} /> : null}
          <PanelContexto acoplado lider={liderContexto} workers={workersContexto} alCerrar={alternarConsumo} alAbrirHilo={abrir} />
        </Suspense>
      ),
    },
    cupo: {
      titulo: tr("acople.cupo"),
      icono: <Gauge size={16} strokeWidth={1.8} aria-hidden></Gauge>,
      contenido: <PanelCupo />,
    },
    tablero: {
      titulo: tr("acople.tablero"),
      icono: <SquareKanban size={16} strokeWidth={1.8} aria-hidden></SquareKanban>,
      contenido: <PanelTablero carpeta={carpetaActiva} slugs={slugsReg} datos={tableroVivo.datos} error={tableroVivo.error} alCambiar={tableroVivo.releer} />,
      contador: esperanEnTablero,
      contadorEtiqueta: tr("acople.tableroCuenta", { n: esperanEnTablero }),
    },
  };

  return (
    <SubAbierto value={subAbierto}>
    <SinTerminarCtx value={plegados}>
    <MotionConfig reducedMotion="user">
      <div
        ref={raiz}
        className={`app ${MODO.captura && !MODO.interactivo ? "pointer-events-none" : ""}`}
        style={{ "--ancho-barra": `${ancho}px`, touchAction: deslizarActivo ? "pan-y pinch-zoom" : undefined } as CSSProperties}
        data-acople={acoplado ? "" : undefined}
        data-oculta={abiertaVista ? undefined : ""}
        data-panel={panel ?? undefined}
        data-recorrido={recorrido.abierto && !angosto ? "" : undefined}
        data-vista={angosto ? activa ?? "" : undefined}
        data-consumo={tapa ? "solo" : undefined}
        data-mision={misionAdelante ? "" : undefined}
        data-sin-consumo={consumoVisible || !consumoVista ? undefined : ""}
        data-reinicio={reinicio.hay ? "" : undefined}
      >
        {acoplado ? (
          <Fragment>
            <Acople paneles={panelesAcople} vivos={VIVOS_APP} centro={centroEl} control={controlAcople} riel={rielAcople}></Acople>
          </Fragment>
        ) : (
          <aside className="barra" aria-label={tr("barra.aria")} inert={!abiertaVista}>
            <div className="barra-cuerpo">
              {rielCon({ modo: "angosto", alOcultar: alternarBarra, contenido: barraCol(false), buscar: filaTop(true), historial: botonHistorial })}
            </div>
          <div
            role="separator"
            tabIndex={0}
            className="tirador"
            aria-orientation="vertical"
            aria-label={tr("barra.tirador")}
            aria-valuemin={ANCHO_MIN}
            aria-valuemax={ANCHO_MAX}
            aria-valuenow={ancho}
            onPointerDown={arrastrar}
            onDoubleClick={() => {
              setAncho(ANCHO);
              setAbierta(true);
            }}
            onKeyDown={teclaTirador}
          />
          </aside>
        )}
        {seguirDe ? (
          <SeguirCon
            de={seguirDe.de}
            opciones={seguirDe.de === "worker" ? MODELOS_WORKER : MODELOS}
            actual={modeloDe(seguirDe.modelo)}
            cuenta={seguirDe.de === "lider" ? seguirDe.cuenta : undefined}
            alElegir={seguirElegido}
            alCerrar={() => setSeguirDe(null)}
          />
        ) : null}
        {menuPie && angosto ? (
          <Menu
            x={menuPie.x}
            y={menuPie.y}
            nivel="pie"
            ariaLabel={tr("pie.mas")}
            alCerrar={() => {
              menuPie.origen.focus();
              setMenuPie(null);
            }}
            items={[
              ...enMas.map(([cual, texto]) => ({ clave: cual, texto, marcado: panel === cual ? true : undefined, alElegir: () => { setMenuPie(null); alternarPanel(cual); } })),
              // La foto del reporte se saca con el menú ya cerrado.
              ...(esVentana() ? [{ clave: "reporte", texto: tr("reporte.boton"), ...(puedeReportar(privadoAbierto) ? null : { deshabilitado: true, nota: tr("reporte.noPrivado") }), alElegir: () => { setMenuPie(null); requestAnimationFrame(() => requestAnimationFrame(() => void abrirReporte(menuPie.origen))); } }] : []),
            ]}
          />
        ) : null}
        {menuOrden ? (
          <Menu
            x={menuOrden.x}
            y={menuOrden.y}
            nivel="orden"
            ancla={menuOrden.origen}
            alCerrar={() => {
              menuOrden.origen.focus();
              setMenuOrden(null);
            }}
            items={[
              ...MODOS.map(([m, etq]) => ({ clave: m, fijo: true, texto: tr(etq), marcado: !manual && (m === "az") === porNombre, alElegir: () => { ponerModo(m); setMenuOrden(null); } })),
              { clave: "limpiar", fijo: true, texto: tr("limpiar.menu"), alElegir: () => { setLimpiando({ origen: menuOrden.origen }); setMenuOrden(null); } },
              { clave: "historial", fijo: true, texto: tr("historial.menu"), alElegir: () => { setHistorial({ origen: menuOrden.origen }); setMenuOrden(null); } },
            ]}
          />
        ) : null}
        {limpiando ? (
          <Limpiar
            entradas={entradasLimpiar(arbolSinBuscar)}
            anclados={nombres.anclados}
            {...(limpiando.proyecto !== undefined ? { proyecto: limpiando.proyecto } : {})}
            nombreCarpeta={(p) => nombreCarpeta(p, MODO.usuario, tr("barra.home"), titulosReg[p])}
            alArchivar={(sids) => sids.forEach(settleLiderYa)}
            alCerrar={() => {
              limpiando.origen?.focus();
              setLimpiando(null);
            }}
          />
        ) : null}
        {historial ? (
          <Historial
            nombreCarpeta={(p) => nombreCarpeta(p, MODO.usuario, tr("barra.home"), titulosReg[p])}
            tituloDe={(c) => nombres.titulos[c.sid] ?? ""}
            alAbrir={abrirClaude}
            {...(MODO.captura === "historial" && MODO.variante === "borrar" ? { confirmarInicial: "00000000-0000-4000-8000-0000000000h1" } : {})}
            alCerrar={() => {
              historial.origen?.focus();
              setHistorial(null);
            }}
          />
        ) : null}
        <MemoriaDeLaBarra
          abierto={memoria}
          alCerrar={() => setMemoria(false)}
          hayHilo={(id) => todos.some((h) => h.id === id)}
          alAbrirHilo={abrir}
          alAjustes={() => {
            alFrente();
            setPanel("ajustes");
          }}
        />
        <ColaSudoHost />
        {reporte ? (
          <Reporte
            captura={reporte.captura}
            alCerrar={() => {
              reporte.origen?.focus();
              setReporte(undefined);
            }}
          />
        ) : null}
        {borrando ? (
          <BorrarProyecto
            slug={borrando.slug}
            nombre={nombreCarpeta(borrando.slug, MODO.usuario, tr("barra.home"), titulosReg[borrando.slug])}
            alCerrar={() => {
              borrando.origen?.focus();
              setBorrando(null);
            }}
          />
        ) : null}
        {menu ? (
          <Menu
            x={menu.x}
            y={menu.y}
            nivel={menu.mover ? "mover" : "fila"}
            buscable={menu.mover}
            pie={menu.mover ? tr("menu.moverPie") : undefined}
            items={itemsMenu(menu)}
            {...datosMenu(menu)}
            alCerrar={cerrarMenu}
            ancla={menu.origen}
            alVolver={menu.mover ? () => setMenu({ ...menu, mover: false }) : undefined}
          />
        ) : null}
        {renombrando ? (
          <Renombre
            key={renombrando.id}
            caja={renombrando.caja}
            letra={renombrando.letra}
            valor={renombrando.valor}
            ancla={renombrando.origen}
            alGuardar={(t) => guardarTitulo(renombrando, t)}
            alCancelar={() => {
              setRenombrando(null);
              renombrando.origen?.focus();
            }}
          />
        ) : null}
        {acoplado ? null : (
          <Fragment>
            {centroEl}
        {consumoVista || (hayMision && misionCerca.montada) ? (
          <Suspense fallback={<aside className="cs" aria-hidden="true" />}>
            {panel === "privado" ? <ContextoPrivado alCerrar={alternarConsumo} /> : null}
            <PanelMision dormida={!consumoVista && !misionCerca.despierta} lider={liderContexto} workers={workersContexto} hilos={todos} carpeta={carpetaActiva} slugs={slugsReg} alCerrar={alternarMision} alAbrirHilo={abrir} />
          </Suspense>
        ) : null}
          </Fragment>
        )}
      </div>
      {dormias}
      {compartido ? (
        <Suspense fallback={null}>
          <CompartirHoja compartido={compartido.c} antes={compartido.antes} lideres={lideresVistos} listos={listosLideres} alAbrirChat={abrirLider} alAbrirNuevo={abrirLiderNuevo} alTerminar={soltarCompartido} />
        </Suspense>
      ) : null}
    </MotionConfig>
    </SinTerminarCtx>
    </SubAbierto>
  );
}

type PropsCarpeta = {
  /** Buscando: cuántos de sus chats se dibujan por ahora (`repartirTope`). */
  tope?: number;
  /** Lo pone AnimatePresence (popLayout). */
  ref?: Ref<HTMLElement>;
  g: DatosCarpeta;
  ficha: FichaProyecto;
  /** Lo que está abierto a la derecha vive en esta carpeta. */
  viendo: boolean;
  /** Lo que está abierto a la derecha (`lider:<id>` si es un líder). */
  liderActivo: string | null;
  alAbrirLider: (id: string) => void;
  alCerrarLider: (id: string, motivo?: string) => void;
  alSettleLider: (id: string) => void;
  desplegada: (clave: string) => boolean;
  alAlternar: (proyecto: string) => void;
  alPlegar: (clave: string) => void;
  fila: (item: Item, quieta?: boolean) => ReactNode;
  virtual: boolean;
  /** Sólo buscando se listan los terminados. */
  conTerminados: boolean;
  /** Los workers que pidieron atención y ya no (`atencion-vigente.ts`): ni el ícono del líder ni su fila los cuentan. */
  resueltos: ReadonlySet<string>;
  /** El orden elegido y la foto de actividad: en "Recientes" las filas del proyecto van por fecha (`filasCarpeta`). */
  orden?: Orden;
  recientes?: Recientes;
  /** Se puede reordenar arrastrando (buscando, no): la carpeta y sus líderes llevan `data-mueve`. */
  mueve: boolean;
  /** Sus conversaciones de Claude Code (las que no son de Trama), de la más reciente a la más vieja. */
  claude: ConvClaudeCode[];
  alAbrirClaude: (c: ConvClaudeCode) => Promise<string | null>;
  /** El + del encabezado: un chat nuevo en esta carpeta. Sin él (Otras carpetas), no hay botón. */
  alNueva?: (proyecto: string) => void;
  /** Sus chats archivados a mano (filtrados si se busca): la fila «Archivados (N)». */
  archivados: readonly Archivado[];
  alDesarchivar: (a: Archivado) => Promise<string | null>;
  /** ¿Los workers de este chat van en su línea resumen? */
  workersPlegados: (r: Rama) => boolean;
  buscando: boolean;
  /** El resumen muestra todos los líderes que coinciden, sin «Ver más». */
  filtrando?: boolean;
};

const SIN_CONVS: ConvClaudeCode[] = [];
const SIN_ARCHIVADOS: readonly Archivado[] = [];

/**
 * Un proyecto: el encabezado (fijo al scrollear, con el color de su monograma), sus líderes y workers. Lo quieto (en espera o dormido) se ve de a
 * dos y el resto va detrás de "Ver N más", a la derecha del encabezado. Plegado, dice cuántos hilos tiene y cuándo pasó lo último.
 */
export function Carpeta({
  ref,
  g,
  ficha,
  viendo,
  liderActivo,
  alAbrirLider,
  alCerrarLider,
  alSettleLider,
  desplegada,
  alAlternar,
  alPlegar,
  fila,
  virtual,
  conTerminados,
  resueltos,
  orden,
  recientes,
  mueve,
  claude,
  alAbrirClaude,
  alNueva,
  archivados,
  alDesarchivar,
  workersPlegados,
  buscando,
  filtrando,
  tope = Infinity,
}: PropsCarpeta) {
  const abierto = desplegada(g.proyecto);
  const titulo = useTitulos()[g.proyecto];
  const otras = g.proyecto === OTRAS;
  const nombre = otras ? tr("barra.otrasCarpetas") : nombreCarpeta(g.proyecto, MODO.usuario, tr("barra.home"), titulo);
  const claveE = claveEspera(g.proyecto);
  const claveD = claveDormidos(g.proyecto);
  const verQuietos = desplegada(claveE) || desplegada(claveD);
  const { filas, resto } = filasCarpeta(g, verQuietos, orden, recientes);
  const visibles = filas.filter(({ r }) => r.tipo === "sinjefe"
    ? muestraSinLider(g, { abierto, conTerminados })
    : r.lider || r.vivas.length || terminadosVisibles(r, conTerminados).length);
  const hayMas = g.espera.length + g.dormidos.length > QUIETOS_VISTA;
  const { estado, corriendo, detalle, desde } = ficha;
  const tiempo = useMemo(() => desde > 0 && estado !== "pide" ? (estado === "corre" ? pintorDura(desde) : pintorEdad(desde)) : null, [desde, estado]);
  const noTerminados = useContext(SinTerminarCtx).porProyecto.get(g.proyecto)?.length ?? 0;
  const hilos = hilosCarpeta(g) + claude.length + archivados.length + noTerminados;
  if (!hilos && !ficha.apagado) return null;
  const cuenta = ficha.apagado ? tr("barra.sinResultados") : tr(hilos === 1 ? "barra.nHilos1" : "barra.nHilosN", { n: cuentaCorta(hilos) });
  // En táctil, sin data-tip sobre el nombre, mantener apretado abre el menú de la carpeta (tooltip.ts).
  const tactil = esTactil();
  const palabra = estado === "quieto" ? tr("limpiar.estadoQuieto") : tr(`riel.estado.${estado}`);
  const marcha = corriendo ? tr("barra.enMarcha", { n: corriendo }) : "";
  const etiqueta = [
    ariaProyecto(`${nombre} · ${palabra}`, ficha, marcha),
    estado !== "corre" || corriendo === 1 ? marcha : "",
    abierto ? "" : cuenta,
  ].filter(Boolean).join(" · ");
  const alternarQuietos = () => {
    if (!verQuietos) return alPlegar(claveE);
    if (desplegada(claveE)) alPlegar(claveE);
    if (desplegada(claveD)) alPlegar(claveD);
  };
  return (
    <motion.section
      ref={ref}
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={RESORTE}
      className="proy"
      style={estiloProyecto(g.proyecto)}
      data-apagado={ficha.apagado ? "" : undefined}
      data-viendo={viendo ? "" : undefined}
      data-mueve={mueve && g.proyecto !== GENERAL ? g.proyecto : undefined}
      data-grupo={mueve && g.proyecto !== GENERAL ? CARPETAS : undefined}
      aria-label={nombre}
    >
      <div className="proy-cab">
        <button
          type="button"
          className={ficha.apagado ? "proy-nom opacity-50" : "proy-nom"}
          data-carpeta={g.proyecto}
          aria-expanded={abierto}
          aria-disabled={ficha.apagado || undefined}
          aria-label={etiqueta}
          data-tip={tactil ? undefined : etiqueta}
          onClick={() => !ficha.apagado && alAlternar(g.proyecto)}
        >
          <ChevronDown className="chevron" size={12} strokeWidth={2} aria-hidden="true" />
          <LogoCab proyecto={g.proyecto} titulo={titulo} otras={otras} />
          <span className="n" data-aqui={tr("barra.moverAqui")}>
            <Resalte texto={nombre} />
          </span>
          <span className="proy-estado" data-estado={estado} data-tip={!tactil && estado === "corre" && marcha ? marcha : undefined}>
            {estado === "corre" ? <LoaderCircle size={13} aria-hidden="true" /> :
              estado === "quieto" ? <Moon size={12} aria-hidden="true" /> : <Glifo g={estado === "fallo" ? "falla" : "pide"} />}
            {estado === "corre" && corriendo ? tr("riel.estado.corriendoN", { n: corriendo }) : palabra}
          </span>
          {detalle ? <span className="proy-detalle">{detalle}</span> : null}
          {!abierto && !corriendo ? <span className="cuenta">{cuenta}</span> : null}
          {estado !== "corre" && corriendo > 0 ? <EnMarcha n={corriendo} /> : null}
          {tiempo ? <Reloj className="proy-tiempo" pintor={tiempo} /> : null}
        </button>
        {abierto && !filtrando && (resto > 0 || (verQuietos && hayMas)) ? (
          <button type="button" className="proy-mas" aria-expanded={verQuietos} data-tip={tipQuietos(g)} onClick={alternarQuietos}>
            {verQuietos ? tr("barra.verMenos") : tr("barra.verMas", { n: resto })}
          </button>
        ) : null}
        {alNueva && !otras ? (
          <button
            type="button"
            className="proy-nueva"
            aria-label={tr("barra.nuevaEn", { p: nombre })}
            data-tip={tr("barra.nuevaEn", { p: nombre })}
            onClick={() => alNueva(g.proyecto)}
          >
            <Plus size={13} strokeWidth={2.2} />
          </button>
        ) : null}
      </div>
      <AnimatePresence mode="popLayout" initial={false}>
        {abierto ? (
          <motion.div
            key="cuerpo"
            className="proy-cuerpo mov-lista"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {!visibles.length && !claude.length && !archivados.length && !noTerminados ? (
                <div key="vacio" className="lista-aviso">{tr("barra.nadaActivo")}</div>
              ) : null}
              {(visibles.length > tope ? visibles.slice(0, tope) : visibles).map(({ r, tipo }) => (
                <Arbol
                  key={r.clave}
                  r={r}
                  grupo={mueve && r.lider ? `${tipo}:${g.proyecto}` : null}
                  activo={liderActivo === r.clave}
                  alAbrirLider={alAbrirLider}
                  alCerrarLider={alCerrarLider}
                  alSettleLider={alSettleLider}
                  plegada={!conTerminados && !desplegada(r.clave)}
                  alPlegar={alPlegar}
                  fila={fila}
                  virtual={virtual}
                  conTerminados={conTerminados}
                  workersPlegados={workersPlegados}
                  resueltos={resueltos}
                />
              ))}
              {noTerminados && !filtrando ? <SinTerminar key="sin-terminar" proyecto={g.proyecto} /> : null}
              {claude.length ? (
                <ClaudeCode
                  key="claude-code"
                  convs={claude}
                  abierta={desplegada(claveClaude(g.proyecto))}
                  alPlegar={() => alPlegar(claveClaude(g.proyecto))}
                  alAbrir={alAbrirClaude}
                  conCarpeta={otras}
                  personal={g.proyecto === GENERAL}
                />
              ) : null}
              {archivados.length ? (
                <Archivados
                  key="archivados"
                  chats={archivados}
                  abierta={desplegada(claveArchivados(g.proyecto))}
                  alPlegar={() => alPlegar(claveArchivados(g.proyecto))}
                  alDesarchivar={alDesarchivar}
                  buscando={buscando}
                />
              ) : null}
            </AnimatePresence>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.section>
  );
}

/** El color de la fila de un chat según su estado: amarillo si necesita una respuesta, coral si se cortó. */
const ATENCION_LIDER: Partial<Record<EstadoLider, Atencion>> = { espera: "decision", corto: "fallo" };

/** Cuántos trabajan en el proyecto: el ícono de «Corriendo» y el número, en su color. La frase entera, al pasar y para el lector. */
function EnMarcha({ n }: { n: number }) {
  const frase = tr("barra.enMarcha", { n });
  return (
    <span className="en-marcha" role="img" aria-label={frase} data-tip={esTactil() ? undefined : frase}>
      <LoaderCircle size={13} strokeWidth={2.4} aria-hidden="true" />
      {cuentaCorta(n)}
    </span>
  );
}

/** Lo que hay detrás de "Ver N más": cuántos en espera y cuántos dormidos, y por qué un dormido no se borra. */
const tipQuietos = (g: DatosCarpeta) => {
  const e = g.espera.length;
  const d = g.dormidos.length;
  return [
    e ? tr(e === 1 ? "barra.espera1" : "barra.esperaN", { n: e }) : null,
    d ? tr(d === 1 ? "barra.dormidos1" : "barra.dormidosN", { n: d }) : null,
    d ? tr("barra.dormidosTip") : null,
  ]
    .filter(Boolean)
    .join("\n");
};

type PropsArbol = {
  ref?: Ref<HTMLDivElement>;
  r: Rama;
  /** Entre quiénes se mueve al arrastrarlo (`arrastre.ts`); `null`, no se arrastra. */
  grupo: string | null;
  activo: boolean;
  alAbrirLider: (id: string) => void;
  alCerrarLider: (id: string, motivo?: string) => void;
  alSettleLider: (id: string) => void;
  plegada: boolean;
  alPlegar: (clave: string) => void;
  fila: PropsCarpeta["fila"];
  virtual: boolean;
  conTerminados: boolean;
  workersPlegados: (r: Rama) => boolean;
  resueltos: ReadonlySet<string>;
  /** En la isla plana «Anteriores»: la línea con el logo y el nombre del proyecto, bajo el título del chat. */
  proyecto?: ReactNode;
};

/** El campo de buscar: lo escrito se pinta acá, sin volver a dibujar la barra. */
function CampoBuscar({ ref, buscador }: { ref: Ref<HTMLInputElement>; buscador: Buscador }) {
  const texto = useSyncExternalStore(buscador.suscribir, buscador.leer, buscador.leer);
  return (
    <input
      ref={ref}
      value={texto}
      onChange={(e) => buscador.escribir(e.target.value)}
      placeholder={tr("barra.buscarHilos")}
      aria-label={tr("barra.buscarAria")}
      spellCheck={false}
    />
  );
}

/**
 * Una rama de la carpeta: el líder con su corona (o "sin líder") y sus workers colgando del hilo del proyecto. Lo que
 * terminó se esconde solo (`r.viejas`, `plegarTerminados`) en "N terminados"; a la vista, lo que trabaja o pide algo.
 * Lo que lanzó el usuario sin líder cuelga directo de la carpeta.
 */
function Arbol({ ref, r, grupo, activo, alAbrirLider, alCerrarLider, alSettleLider, plegada, alPlegar, fila, virtual, conTerminados, workersPlegados, resueltos, proyecto }: PropsArbol) {
  // Carpeta sólo trae la rama «sin jefe» cuando tiene filas a la vista. Los huérfanos cuelgan sin cabecera.
  const viejas = terminadosVisibles(r, conTerminados);
  const n = viejas.length;
  const vivos = useMemo(() => r.vivas.filter((it) => workerVivo({ estado: it.estado, en_cola: it.h.en_cola, espera_cupo: it.h.espera_cupo })).length, [r.vivas]);
  const pliegue = n > 0;
  const lider = r.tipo === "lider";
  return (
    <motion.div
      ref={ref}
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={RESORTE}
      className="arbol"
      data-tipo={r.tipo}
      data-mueve={grupo && r.lider ? r.lider.id : undefined}
      data-grupo={grupo ?? undefined}
    >
      {r.lider ? (
        <FilaLider
          l={r.lider}
          activa={activo}
          settle={settleDe(r)}
          // Sus workers a la vista dicen lo suyo: el líder sólo resalta si te necesita él.
          atencion={ATENCION_LIDER[estadoLider(r.lider) ?? "corre"] ?? null}
          vivos={vivos}
          alAbrir={alAbrirLider}
          alCerrar={alCerrarLider}
          alSettle={alSettleLider}
        />
      ) : null}
      {proyecto}
      {r.lider ? <Fallidos sid={r.lider.id} /> : null}
      {r.lider ? <Subagentes sid={r.lider.id} conTerminados={conTerminados} /> : null}
      {r.tipo === "sinjefe" ? <p className="sin-lider">{tr("barra.sinJefe")}</p> : null}
      <ul className="ramas">
        {sePliegan(r) ? (
          <li className="w">
            <ResumenWorkers r={resumenWorkers(r.vivas, Math.floor(Date.now() / 1000), resueltos)} hilos={r.vivas.map((it) => it.h)} abierto={!workersPlegados(r)} alPlegar={() => alPlegar(claveWorkers(r.lider!.id))} />
          </li>
        ) : null}
        {workersPlegados(r) && virtual ? null : <Filas items={workersPlegados(r) ? SIN_FILAS : r.vivas} virtual={virtual} fila={fila} />}
        {/* El "N terminados" va antes de lo terminado, no al final: es el mismo botón que lo despliega y el que lo
            oculta, y con una lista larga no hay que bajar hasta el fondo. Abierto se queda pegado arriba al scrollear. */}
        {pliegue ? <PliegueTerminados key="pliegue" n={n} lider={lider} plegada={plegada} alPlegar={() => alPlegar(r.clave)} /> : null}
        {/* Siempre montada (salvo virtualizada): las filas entran y salen animadas al plegar. */}
        {plegada && virtual ? null : <Filas items={plegada ? SIN_FILAS : viejas} virtual={virtual} fila={fila} />}
      </ul>
    </motion.div>
  );
}

/**
 * Las filas de una lista. Virtualizada, sólo las que caen cerca de lo visible,
 * entre dos rellenos, y sin animación de entrada ni de salida: entran y salen
 * por el scroll, no porque cambiaron.
 */
function Filas({ items, virtual, fila }: { items: Item[]; virtual: boolean; fila: PropsCarpeta["fila"] }) {
  const tope = useRef<HTMLLIElement>(null);
  const ids = useMemo(() => items.map((f) => f.h.id), [items]);
  const r = useVentana(tope, ids, virtual);
  if (!virtual)
    return (
      <AnimatePresence mode="popLayout" initial={false}>
        {items.map((f) => fila(f))}
      </AnimatePresence>
    );
  return (
    <>
      <li ref={tope} className="relleno" aria-hidden="true" style={{ height: r.antes }} />
      {items.slice(r.desde, r.hasta).map((f) => fila(f, true))}
      <li className="relleno" aria-hidden="true" style={{ height: r.despues }} />
    </>
  );
}

/**
 * Arriba de la lista: "N falló" (coral) y "N esperan" (ámbar), sólo si hay alguno. Cada uno filtra la lista y abre el primero; otro clic quita el
 * filtro. Con ícono y palabra: el color no es lo único que lo dice.
 */
type PropsBotonPie = { panel: string; icono: LucideIcon; etq: string; /** La palabra de abajo del ícono (columna ancha), si la etiqueta entera es larga. */ palabra?: string; activo: boolean; alClic: () => void; /** El mouse o el foco llegó al botón: para adelantar lo que haga falta. */ alAcercarse?: () => void; n?: number; actividad?: EstadoActividad | null };

function BotonPie({ panel, icono: I, etq, palabra, activo, alClic, alAcercarse, n = 0, actividad = null }: PropsBotonPie) {
  const nombre = actividad ? `${etq} · ${tr(CLAVE_ACTIVIDAD[actividad])}` : etq;
  useEffect(() => (actividad === "trabajando" ? latir() : undefined), [actividad]);
  return (
    <button type="button" className="pie-b" aria-label={n > 0 ? `${nombre}: ${tr("pd.pieEsperan", { n })}` : nombre} data-tip={nombre} data-panel={panel}
      data-actividad={actividad ?? undefined} aria-pressed={activo} onClick={alClic} onPointerEnter={alAcercarse} onFocus={alAcercarse}>
      <I size={16} strokeWidth={1.8} />
      {/* La palabra sólo se ve con la columna ancha (consulta de contenedor en riel-lista.css); el nombre accesible es el de arriba. */}
      <span className="pie-etq" aria-hidden="true">{palabra ?? etq}</span>
      {n > 0 ? (
        <span className="pie-n" aria-hidden="true">
          {cuentaCorta(n)}
        </span>
      ) : null}
      {actividad ? (
        <span className="pie-act" aria-hidden="true">
          <IconoActividadChat estado={actividad} size={11} className={actividad === "trabajando" ? "gira-arco" : undefined} />
          <span className="pie-act-palabra">{tr(CLAVE_ACTIVIDAD[actividad])}</span>
        </span>
      ) : null}
    </button>
  );
}
