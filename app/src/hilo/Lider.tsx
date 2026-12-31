// El chat con un líder (B7): la sesión de Claude Code en `~` con la que habla
// El usuario. Los de la app (`claude -p` de trama) se escriben desde acá: la
// respuesta llega por el stream (src/hilo/vivo.ts) y al terminar se relee el
// transcript. Los abiertos en una terminal se leen (el transcript, al cambiar)
// y se les escribe igual: el primer mensaje lo trae a la app (`fuente.liderTraer`
// cierra ese `claude` de la terminal y sigue acá, con `--resume`); si estaba a
// mitad de algo, antes pregunta. Arriba de la caja, ir a su ventana, si se la
// pudo ubicar. `l === null`: un líder nuevo, que nace con el primer mensaje.
// B13: la caja manda con Enter (Shift+Enter, renglón nuevo), muestra el modo de
// permisos (chip; Shift+Tab lo rota), ofrece los comandos con "/" y pinta los
// pedidos de permiso: el plan de ExitPlanMode (Aprobar / Seguir planeando) y
// cualquier herramienta fuera de bypass (Permitir / Negar).
// A mitad de un turno, Enter encola (electron/cola.ts; también al de una terminal): lo pendiente se ve debajo
// de la conversación, se puede sacar y sale solo al terminar el turno.
// B26: un líder nuevo, vacío, tiene la caja al medio de la vista (con "Nuevo
// líder" encima); al mandar el primer mensaje baja a su lugar (Motion `layout`)
// y recién entonces la barra abre el líder creado (que remonta esta vista).
// B26: imágenes como en Claude Code: pegadas, soltadas sobre el chat o con el
// clip; miniaturas con × en la caja (src/hilo/adjuntos.ts) y en el globo.
import { olvidarEnvios } from "../datos/envio-unico";
import { fotosSinGuardar } from "../datos/sin-mandar";
import { editarPedido } from "./edicion";
import { es } from "../atajos";
import { Fragment, memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { RefreshCw, ArrowUp, Check, CircleUserRound, Clock, Cpu, LoaderCircle, Minimize2, ScanSearch, Square, TriangleAlert, Undo2 } from "lucide-react";
import { flushSync } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import { VERSION, type Hilo, type Lider, type Mensaje, type MotivoRetomar, type MotivoTraer, type PuntoControl, type Uso } from "../datos/contrato";
import { fuente, type EnvioLider, type ResultadoExtras } from "../datos/fuente";
import { fuentePaneles } from "../datos/paneles";
import { ChipSubagentes } from "../barra/Fila";
import { CacheSinTtl, Reloj } from "../barra/piezas";
import { LogoCab } from "../barra/Logo";
import { estiloProyecto } from "../barra/Riel";
import { Leyendo } from "./Leyendo";
import { PanelMcp } from "./PanelMcp";
import { Programar } from "./Programar";
import { MODO } from "../modo";
import { LogoTrabaja } from "./LogoTrabaja";
import { useCajaSuave } from "./caja-suave";
import { useSinAlto } from "./sin-alto";
import { anunciarEnvio } from "./manos";
import { BotonRepeticion } from "./Repeticion";
import { escucharFases, faseDe } from "./dictado-chat";
import { canalDe } from "./bandeja-logica";
import type { Senales } from "./reacciones-logica";
import { esTrabajando } from "./logo-trabaja-logica";
import { TrabajaMuestra } from "./logo-trabaja-muestra";
import { soloDelLider } from "./etapas/etapas-logica";
import { armarTrabajando, escenaDeCompactar, ultimoTurnoDe } from "./trabajando";
import { tareasDeFondo } from "./fondo-logica";
import { tandaDeWorkers } from "./estado-chat-logica";
import { armarTecho } from "./techo-logica";
import { esTactil, useAngosto } from "../angosto";
import { pintorCache } from "../tiempo";
import { cacheAplica, cacheSinTtlDe } from "../../electron/cache";
import { revisarEdiciones } from "./cola-edicion";
import { conciliar, desdeCuando, type Dicho, hayFallados, llego, partio as sacarDeLaCaja, volvio } from "./envios-borrador";
import { BORRADOR_LIDER, cursorDe, escucharBorrador, guardarCursor, leerBorrador, ponerBorrador } from "./borradores";
import { effortPara } from "./elegir";
import { IconoModo, MenuModelo } from "./MenuModelo";
import { anotarUso, leerUsos, masUsadas, type Combinacion } from "./combinaciones";
import { abrirProgramar } from "./programar-abierto";
import "./compositor.css";
import { admiteFast, esClaudeOficial } from "../../electron/esfuerzo-extras";
import { esfuerzosDeRevisor, type PermitidosAjustes } from "./esfuerzo-revisor";
import { effortsLeidos, leerEfforts, recordarEffort } from "./efforts";
import { effortDe, effortsOpciones, INICIO_MODELO, MODELO_DEFAULT, MODELOS, modeloDe, conNoDisponible, modeloVigente, nombreModelo, useModelosVivos } from "./opciones";
import { noDisponible, effortsDe, esAgy, esCodex, esDsh, esGrok, esOpencode, esLocal, familiaDe, motorNombre, reajustarEffort, sinWorkers, TABLA } from "./modelos";
import { ContextoLocal } from "./ContextoLocal";
import { idioma, locale, t as tr, textoMain } from "../i18n";
import { useCorrector } from "../paneles/ajustes-corrector";
import { useIdioma } from "../i18n/react";
import { escaparDireccion } from "../../electron/sudo-comando";
import { contextoGasto, GastoSubagentesCtx, useGastoSubagentes } from "./gasto-sub";
import { Selector, type Opcion } from "./Selector";
import { AUTO, carpetaDeEnvio, ofrecidos, OTRA, opcionDe, PERSONAL, proyectosDeLaMaquina, rutaPedida } from "./carpeta-nueva";
import { pedirCarpeta, usePedida } from "./carpeta-nueva-estado";
import { proyectosDe, useProyectos, type ProyectoNombre } from "../datos/proyectos";
import { CuentaLider, cuentasDeClaude, nombreCuentaClaude, useCuentasClaude } from "./CuentaLider";
import { filasDeCupos } from "../datos/cuentas";
import { aceptarCambio, cambioAceptado, queCambia, type CacheDe } from "./aviso-cambio";
import { OfertaCuenta } from "./OfertaCuenta";
import { CupoDelChat } from "./TarjetaCierre";
import { cuentasClaude, ofertaDeCambio } from "../barra/cupos-riel-logica";
import { elegidoAca, estadoInicialCaja, llegaServidor, opcionesEnTurno, pendienteDe, sincronizarCajaGuardada, type Seguimiento, type Seleccion } from "./pendiente";
import { DialogoCambio, type DatosCambio } from "./DialogoCambio";
import { confirmarEnChat, mandandoNuevo, pideAntes, soltarNuevo, soltarPago } from "../datos/pago";
import { DialogoCache } from "./DialogoCache";
import type { PerdidaCache } from "../../electron/cache-perdida";
import { opcionCompactarCache } from "./cache-compactar";
import { alCambiarCacheEleccion, cacheEleccion, cambiarCacheEleccion } from "./cache-eleccion";
import type { EleccionCache, VeredictoCache } from "../../electron/cache-pregunta";
import { hayVarias, useMaquinas } from "../maquinas";
import { opcionesConIcono } from "../barra/Maquina";
import { Contexto, useCuentaContexto } from "./Contexto";
import { decidirCacheConTranscript, tokensParaAviso } from "./contexto-logica";
import { conteoLeido, contextoDe, suscribirContexto, transcriptLeido } from "./contextoVivo";
import { Avisos, HaceChat, textoAviso, useQuietoDesde } from "./Hace";
import { latir } from "../barra/latido";
import {
  debeEsperarInicio,
  ESPERA_COMPACTAR_S,
  evaluarProgreso,
  REPOSO,
  siguienteCambio,
  soportaCompactar,
  type EstadoCambioCompactado,
} from "./cambio-compactado";
import type { AvisoVisto } from "./avisos";
import { SeguirCon } from "./SeguirCon";
import { RevisionVista } from "./RevisionVista";
import { modalRevision, useRevision } from "./revision-vivo";
import { revisionViva } from "./revision-logica";
import { TarjetaRevision } from "./TarjetaRevision";
import { leerLimpio } from "../../electron/chat-limpio";
import { OfertaLimpio, TarjetaLimpio } from "./ChatLimpio";
import { pasarBorrador } from "./pasar-borrador";
import { TarjetaConclusionDebate, TarjetaDebate } from "./TarjetaDebate";
import { TarjetasSudo } from "./TarjetaSudo";
import { debateVivo, resumenDebate } from "./debate-logica";
import { QueSeAcordo } from "./QueSeAcordo";
import { limpiarDebate, ponerDebate, useDebate } from "./debate-vivo";
import { leerMensajeRevision } from "../../electron/revision-plan-texto";
import { leerMensajeDebate } from "../../electron/debate-texto";
import { CarpetaDelChat, Texto } from "./Texto";
import { olvidarLlegada } from "./respuesta-larga";
import { SostenerLectura, type Sostener } from "./VerTodo";
import { MaquinaDelChat, SidDelChat } from "./maquina-chat";
import { Hora, pintorAviso, trabajoEntreSkills, Turno } from "./Turno";
import { sinNotaCompactar } from "./nota-compactar";
import { PuntoTurno } from "./Punto";
import { puntoDeTurno } from "./punto-logica";
import { Marca } from "./Marca";
import { Sistema, type IntegrarAviso } from "./Sistema";
import { EVENTO_CAMBIAR_MODELO, proveedorLibre } from "./agotados";
import { estadosCupoModelos, estadosCupoProveedores } from "./cupo-modelos.ts";
import { relevoEn, Sigue } from "./Posta";
import { conservar, turnos, type Item, type Punto } from "./turnos";
import { RegistroRenglon, useRegistroChat } from "./RegistroRenglon";
import { AL_PRINCIPIO, lugaresDe, ubicar } from "./registro-renglon-logica";
import type { RenglonChat } from "../../electron/registro-contrato.ts";
import { AccionesMensaje, cerrarSobreFuera, EditorMensaje, sobreMensaje, tocarMensaje, type Acciones } from "./AccionesMensaje";
import { DejadoTablero } from "./DejadoTablero";
import { cartas, dejadosDeAviso, preguntasDelChat, refsDelChat } from "./tablero-dejado.ts";
import { publicarRefs } from "../datos/chat-abierto";
import { useTableroDejado } from "./tablero-dejado-fuente";
import { aLaVista, anclarFondo, anotar, bajar, noLlena, seguir } from "./seguir";
import { anotarScroll, faltaLlegar, guardarAncla, restaurarScroll, retomarScroll, saltarA, soltarScroll, medirArriba, volverAlAncla, anclaCorrida, anclaDe, type Ancla } from "./scrollGuardado";
import { useCompactando } from "./compactando";
import { usePrensa } from "./cerebro/LogoPrensa";
import { useSeguir } from "./useSeguir";
import { useLlegadas, type DatosLlegada } from "./avisos-llegada";
import { useChatEscritorio } from "./rueda-chat";
import { cola, comandoCrudo, comandosAgy, comandosClaude, confirmar, contestado, correrBase, enCurso, enviado, escuchar, estilosClaude, fallo, mensajesVistos, paralelasDelTurno, parando, ponerEstilos, ponerFoto, ponerPedidosAlDia, ponerModo, suscribir, suscribirComandos, suscribirEstilos, type FinTurno, type Pedido } from "./vivo";
import { ASPECTO, esModo, MODO_DEFAULT, siguienteModo, type Modo } from "./modos";
import { directo, ESTILOS_FABRICA, menuEn, moverSel, parsearComando, reemplazar, type Sugerencia, type Valores } from "./comandos";
import { esVentana, main, mensaje } from "../puente";
import { agregarAdjuntos, archivosDe, archivosDeDatos, type Adjunto, escucharAdjuntos, esArchivo, urlDe, imagenesDe, imagenesSinGuardar, leerAdjuntos, pegadoSinTexto, quitarAdjunto, textoConArchivos, vaciarAdjuntos } from "./adjuntos";
import { Bandeja } from "./Bandeja";
import { Techo } from "./Techo";
import { EstadoChat } from "./EstadoChat";
import { PedidosCelular, type PedidoHoja } from "./HojaCelular";
import { enPlano, llamadaDe, permisoClaro } from "./hoja-celular-logica";
import { cerrarEstado } from "./estado-chat-abierto";
import { imagenFija } from "../datos/fixtures";
import { Adjuntos, Miniaturas, type ImagenMostrable } from "./Imagenes";
import { anclaAnterior, anteponerPagina, aplicarImagenes, combinarPagina, cubrirCopia, mismoEspacio, paginasLider, pedidorDeFotos, sigueSirviendo, tieneImagenesPendientes, type PaginaLider } from "./paginas-lider";
import { atender, mandarPorSalida, salida, useSalida, type Datos, type VistaDeChat } from "./salida-app";
import { EnSalida } from "./SalidaGlobos";
import { FichasSubida, subidas, TiraAdjuntos, useAdjuntar, useSubidas } from "./Adjuntar";
import { tareaDeCaja } from "./subidas";
import type { Control } from "../datos/subir-por-partes";
import { preparando } from "./adjuntar-logica";
import { Dictar } from "./Dictar";
import { DictadoEnCaja } from "./DictadoEnCaja";
import { Logo } from "./Logos";
import { PreguntasDelChat, PreguntasEnLugar, type PreguntaEscena } from "./Preguntas";
import { usePlegarAlContestar } from "./plegar-al-contestar";
import { abiertasDelChat, esPreguntaDeHilo, sigueAbierta, tandasPendientes } from "./preguntas-logica";
import { BORRADOR_IMAGENES_BASE64, BORRADOR_IMAGENES_MAX, IMAGENES_MAX, type Imagen } from "../../electron/imagenes";
import { separarAdjuntos } from "../../electron/adjunto";
import { useAsentado, useEntradas } from "../movimiento";
import { Tooltip } from "../ui/apoyo.tsx";
import { fotosDeTramo, traerTramo } from "../datos/marcas-chat";
import { Rayitas } from "./Rayitas";
import { correrRayita, type Rayita } from "./rayitas-logica";

/** Lo que tarda (como mucho) la caja de un líder nuevo en bajar antes de abrirlo. */
const BAJAR_MS = 260;
const BAJAR = { type: "spring", stiffness: 520, damping: 44, mass: 0.8 } as const;

/** Si el transcript no alcanza a la tanda del stream, a los tantos ms se suelta igual. */
const SOLTAR_MS = 2000;
const MARGEN_PAGINA = 400;

// Los eventos de un líder nuevo llegan antes que su sid: se escucha desde el arranque.
escuchar();

type Pagina = PaginaLider;


/** Los mensajes de la conversación cambian de número en este cuadro: se vuelven a armar sin la animación de los que llegan (movimiento.ts). */
function renumerado(conv: HTMLElement | null) {
  if (!conv) return;
  conv.dataset.renumera = "";
  requestAnimationFrame(() => requestAnimationFrame(() => delete conv.dataset.renumera));
}

const SIN_CORRIDAS: readonly Hilo[] = [];
/** Ninguna compactación terminada todavía en este chat. */
const SIN_COMPACTAR = { n: 0, ok: true, antes: null, despues: null };

type Props = {
  l: Lider | null;
  /** Las corridas de este líder, también las terminadas: la tira de lo que espera y la tarjeta «Cómo va» (EstadoChat.tsx). */
  corridas?: readonly Hilo[];
  /** La franja de etapas de arriba está mostrando a los ayudantes (etapas/useFranja.ts): junto a la caja no se repiten. */
  conFranja?: boolean;
  /** Nació un líder nuevo (la barra lo abre). */
  alCreado: (sid: string, e: EnvioLider) => void;
  /** /clear: abrir un líder nuevo, limpio. */
  alNuevo: () => void;
  /** Los líderes, para ir al que siguió después de un relevo (B19). */
  lideres?: ReadonlyMap<string, Lider>;
  alAbrirLider?: (id: string) => void;
  /** Abre el hilo de un worker: los ids de un aviso de Trama en la conversación. */
  alAbrirHilo?: (id: string) => void;
  integrar?: IntegrarAviso;
  /** Mirar su transcript (`fuente.liderMirar`): el analista de Ramas no, para no soltar el de la vista. */
  mirar?: boolean;
  /** El texto de su última respuesta entera, cada vez que cambia (el analista: sus veredictos). */
  alRespuesta?: (texto: string) => void;
  /** Qué se ve de cada mensaje (`null`: nada); estable, fuera del render. */
  mostrar?: (m: Mensaje) => Mensaje | null;
  /** Lo que se ofrece cuando uno sin proceso no se puede retomar: el botón de archivarlo (o de quitarlo). */
  archivar?: ReactNode;
  /** La vista pone arriba la cabecera del líder, con el anillo de contexto y el «⚡». */
  conCabecera?: boolean;
};

/** Por qué no se pudo retomar, en criollo. */
const NO_RETOMA = { abierto: "lider.noAbierto", sinSesion: "lider.noSesion", sinCarpeta: "lider.noCarpeta" } as const;
/** Por qué no se lo pudo traer de la terminal (si está trabajando no es un error: se pregunta). */
const NO_TRAE: Record<Exclude<MotivoTraer, "trabajando">, "lider.noTraer" | "lider.noSesion" | "lider.noCarpeta"> = {
  abierto: "lider.noTraer",
  sinSesion: "lider.noSesion",
  sinCarpeta: "lider.noCarpeta",
};

/** Captura `lider-trabaja`: usa los datos inventados de `TrabajaMuestra`; el resto de los chats conecta la escena real. */
const CAPTURA_ESCENA = MODO.captura === "lider-trabaja" || (MODO.captura === "lider-pasos" && !/terminado|abierto/.test(MODO.variante ?? ""));
/** Capturas que prueban el techo solo (`lider-techo`) o el razonamiento en el techo (`lider-gemini`): sin la escena encima. */
const SIN_ESCENA = MODO.captura === "lider-techo" || MODO.captura === "lider-gemini";
const borradorLargo = MODO.captura === "lider-trabajando" && MODO.variante === "borrador-largo";
const lineasBorrador = [
  "Revisá el flujo de inicio a fin.",
  "Compará lo que se ve con las capturas adjuntas.",
  "Probá con una sesión nueva y con una abierta.",
  "Anotá los pasos que necesitan un ajuste.",
];

/** El texto de la caja con que arranca una captura (`lider-comandos`: el menú de "/" abierto; `lider-valores`, el de /output-style). */
const textoCaptura = () =>
  borradorLargo ? Array.from({ length: 20 }, (_, i) => `${i + 1}. ${lineasBorrador[i % lineasBorrador.length]}`).join("\n")
  : MODO.captura === "lider-preguntas" && MODO.real ? [
    "For the next pass, keep the existing navigation.",
    "Use the current spacing and type scale.",
    "Leave room for a second panel on desktop.",
    "Check the narrow layout with the sidebar closed.",
    "Keep the primary actions easy to reach.",
    "Compare the three drafts side by side.",
    "Keep the copy short and specific.",
    "Use the same examples on desktop and mobile.",
    "Try a question with three short choices.",
    "Try a question with a written answer.",
    "Make sure the draft stays in the composer.",
    "Keep the conversation visible while I type.",
    "Check how a long answer wraps.",
    "Show where the pending questions live.",
    "Keep the controls reachable by keyboard.",
    "Preserve the existing chat history.",
    "Include both desktop and phone views.",
    "Use the existing dark theme.",
    "Check the layout with the longest labels.",
    "I'll review the options together.",
  ].join("\n") :
  MODO.captura === "lider-comandos" ? "/" : MODO.captura === "programar" ? "Seguí con el paso 2 y avisame cuando termine" : MODO.captura === "lider-valores" ? "/output-style " : MODO.captura === "lider-nuevo-proyecto" ? "Revisá el build de atlas" : null;

const nombreCorto = (id: string) => nombreModelo(id).split(" · ")[0]!;

function estadoInicialCambio(): EstadoCambioCompactado {
  if (MODO.captura !== "lider-aviso-cambio") return REPOSO;
  const destino = { modelo: "claude-sonnet-5-5", effort: "high" };
  if (MODO.variante === "compactando") return { fase: "compactando", destino, enviando: false, vioInicio: true };
  if (MODO.variante === "error") return { fase: "error", destino, motivo: "claude: could not resume the session" };
  if (MODO.variante === "vencido") return { fase: "vencido", destino };
  if (MODO.variante === "hecho") return { fase: "hecho", destino };
  return REPOSO;
}

/** Lo mínimo que se le deja al texto en el renglón (px) antes de que ceda el botón del modelo. */
const RENGLON_MIN = 104;
/** Dictando, en el renglón sólo va el logo del modelo: el nombre no cede por tan poco. */
const RENGLON_DICTANDO = 32;
/** El texto de ejemplo de la caja y el corto, para cuando el entero no entra (el celular, la letra grande). */
const GUIA_CORTA = {
  "lider.ph": "lider.phCorto",
  "lider.phDormido": "lider.phDormidoCorto",
  "lider.phSeguimiento": "lider.phSeguimientoCorto",
  "lider.phFin": "lider.phFinCorto",
  "lider.phOcupado": "lider.phOcupadoCorto",
  "vista.ph": "vista.ph",
} as const;
let lienzo: CanvasRenderingContext2D | null = null;
/** La fuente para el lienzo, armada con las propiedades sueltas: Chromium devuelve `font` vacío acá, y el lienzo medía a 10 px. */
function fuenteDe(el: Element): string {
  const s = getComputedStyle(el);
  return `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
}

function anchoTexto(texto: string, fuenteCss: string): number {
  lienzo ??= document.createElement("canvas").getContext("2d");
  if (!lienzo) return 0;
  lienzo.font = fuenteCss;
  return lienzo.measureText(texto).width;
}

export function ChatLider({ l, corridas = SIN_CORRIDAS, alCreado, alNuevo, lideres, alAbrirLider, alAbrirHilo, integrar, mirar = true, alRespuesta, mostrar, archivar, conCabecera = false, conFranja = false }: Props) {
  const corrige = useCorrector();
  const sid = l?.id ?? "";
  const clave = l ? `lider:${l.id}` : BORRADOR_LIDER;
  const vivo = useSyncExternalStore(
    useCallback((fn: () => void) => suscribir(sid, fn), [sid]),
    () => enCurso(sid),
  );
  // Hace 2 min que no llega nada: el Parar de la caja lo marca, como la tarjeta.
  const sinNovedad = useQuietoDesde(sid);
  const tandas = useMemo(() => tandasPendientes(vivo.pide), [vivo.pide]);
  // Recién traído de la terminal: es de la app aunque la lista todavía no lo diga.
  const [traido, setTraido] = useState(false);
  const deApp = !l || l.origen === "app";
  useEffect(() => {
    // La lista ya lo dice: si lo vuelven a abrir en una terminal, vuelve a ser ajeno.
    if (deApp) setTraido(false);
    // Un turno en curso desde acá (lo trajo la cola al terminar su turno allá): ya es de la app.
    else if (vivo.ocupado) setTraido(true);
  }, [deApp, vivo.ocupado]);
  const app = deApp || traido;
  // Se maneja desde la app de Claude (Remote Control): sólo se lee; no se le escribe, ni se trae ni se para desde acá.
  const remota = !!l && !app && !!l.remota;
  // Abierto en una terminal: se le escribe igual (el primer mensaje lo trae a la app).
  const ajeno = !!l && !app && l.vivo && !l.caido && !remota;
  // Murió o cerró (también uno de la app al que mataron): no hay caja hasta retomarlo.
  // Volver acá en uno sin proceso (Murió, Cerrado): la caja aparece, y su primer mensaje lo retoma desde ese punto.
  const [volver, setVolver] = useState<Punto | null>(null);
  const puede = ((app || ajeno) && !l?.caido) || (!!l && !!volver);
  const ocupado = app ? (vivo.ocupado ?? l?.ocupado ?? false) : !!l?.ocupado;
  // La lista dice otra cosa que el stream (un aviso de turno que no llegó): se le pregunta al motor cómo va.
  useEffect(() => {
    const visto = enCurso(sid).ocupado;
    if (app && l && visto !== null && visto !== l.ocupado) void ponerFoto(sid);
  }, [sid, app, l?.ocupado]);
  // Lo que gastó cada subagente que lanzó con la herramienta Agent: las burbujas de esas llamadas lo muestran. Se relee al terminar el turno.
  const gastoSub = useGastoSubagentes(sid || null, ocupado);
  const ctxGasto = useMemo(() => contextoGasto(sid || null, gastoSub), [sid, gastoSub]);
  const { lista: encolados, camino, error: errorCola } = useSyncExternalStore(
    useCallback((fn: () => void) => cola.suscribir(sid, fn), [sid]),
    () => cola.estado(sid),
  );

  // El de la terminal con algo en la cola: sale cuando termine su turno.
  const enEspera = ajeno && encolados.length > 0 && !errorCola;

  // Lo último que se vio de este chat sale en el primer cuadro; la lectura de abajo lo pone al día.
  const conDisco = !MODO.captura && !MODO.fixtures;
  const [pag, setPag] = useState<Pagina | null>(() => (sid ? (paginasLider.ver(sid, conDisco) ?? null) : null));
  const [actualizando, setActualizando] = useState<boolean>(() => Boolean(sid && paginasLider.ver(sid, conDisco)));
  const vivoCtx = useSyncExternalStore(
    useCallback((fn: () => void) => suscribirContexto(sid, fn), [sid]),
    () => contextoDe(sid),
  );
  const [error, setError] = useState<string | null>(null);
  const borrador = leerBorrador(clave);
  const [texto, setTexto] = useState(() => (MODO.captura && MODO.captura !== "lider-trabaja" && MODO.variante === "escribiendo" ? "Mostralo siempre, con el logo" : (textoCaptura() ?? borrador.texto)));
  // Dónde está el cursor en la caja: el menú de "/" mira el token que tiene al lado.
  const [caret, setCaret] = useState(() => texto.length);
  const [errorCaja, setErrorCaja] = useState<string | null>(borrador.error);
  // El dictado: el error flota sobre el chat; el estado en curso vive adentro del campo (`DictadoEnCaja`).
  const [errorDictado, setErrorDictado] = useState<string | null>(null);
  // «Muy corta: no se grabó nada»: flota como el error, sin empujar la caja, y se va sola.
  const [avisoDictado, setAvisoDictado] = useState<string | null>(null);
  useEffect(() => {
    if (!avisoDictado) return;
    const t = setTimeout(() => setAvisoDictado(null), 4000);
    return () => clearTimeout(t);
  }, [avisoDictado]);
  const [enviando, setEnviando] = useState(false);
  // Su ventana: el botón de ir sólo si se la pudo ubicar.
  const [ventana, setVentana] = useState(false);
  const pidAjeno = ajeno ? l.pid : null;
  useEffect(() => {
    setVentana(false);
    if (!pidAjeno) return;
    let sigue = true;
    void fuente.liderUbicable(pidAjeno).then((v) => sigue && setVentana(v));
    return () => {
      sigue = false;
    };
  }, [pidAjeno]);
  // Sin proceso y de nadie (`caido`): Retomar lo pasa a la app; al llegar la lista nueva, esto es la caja de siempre.
  const [retomando, setRetomando] = useState(false);
  // Si vuelve a morir, el botón no queda trabado del retomar anterior.
  const murioDe = !!l?.caido;
  useEffect(() => {
    if (!murioDe) setRetomando(false);
  }, [murioDe]);
  const [noRetoma, setNoRetoma] = useState<MotivoRetomar | null>(MODO.captura === "lider-muerto" && MODO.variante === "no" ? "sinSesion" : null);
  // Un líder nuevo, vacío: la caja al medio hasta que sale el primer mensaje (B26).
  const [partio, setPartio] = useState(false);
  // A qué máquina va un líder nuevo (el selector de la caja): siempre esta al empezar, y no se recuerda.
  const maquinas = useMaquinas();
  const [maquinaNueva, setMaquinaNueva] = useState<string | null>(null);
  // La cuenta de Claude de un líder nuevo, si la persona eligió una (sin elegir, el main usa la que se usa primero).
  const [cuentaNueva, setCuentaNueva] = useState<string | null>(null);
  // La carpeta donde arranca un líder nuevo: siempre visible en la caja (el selector de proyecto). Arranca en "Auto" (`carpeta-nueva.ts`): al mandar
  // el primer mensaje el main elige el proyecto que nombra, o la carpeta personal si no nombra ninguno. Lo que se elige a mano (un proyecto, la
  // personal, otra ruta) manda y nada lo pisa. Se puede escribir otra ruta; en la ventana de la PC también se elige con el selector nativo.
  const proyectos = useProyectos();
  // Las cuentas de Claude (la liviana): el nombre de la cuenta de antes, si sigue conectada (aviso de otra cuenta).
  const listaCuentas = useCuentasClaude();
  const [carpeta, setCarpeta] = useState(MODO.captura === "lider-nuevo-carpeta" ? "/srv/proyectos/mi-app" : "");
  const [carpetaAMano, setCarpetaAMano] = useState(MODO.captura === "lider-nuevo-carpeta");
  const idCarpeta = useId();
  const elegirCarpeta = () => {
    void main?.carpeta?.elegir().then(
      (c) => {
        if (!c) return;
        setCarpeta(c);
        setCarpetaAMano(true);
      },
      (err) => setErrorCaja(mensaje(err)),
    );
  };
  const maquinaDe = l ? l.maquina : maquinaNueva && maquinaNueva !== maquinas.esta.id ? maquinaNueva : undefined;
  // Con el chat nuevo lanzándose en otra máquina, el selector de carpeta ofrece los proyectos de ESA máquina (los pide a su motor).
  // Si no contesta, queda sin lista: la carpeta se escribe a mano, como siempre.
  const [deOtra, setDeOtra] = useState<{ maquina: string; lista: ProyectoNombre[] } | null>(null);
  useEffect(() => {
    if (l || !maquinaDe) return setDeOtra(null);
    let vivo = true;
    void proyectosDe(maquinaDe).then((lista) => vivo && setDeOtra(lista ? { maquina: maquinaDe, lista } : null));
    return () => {
      vivo = false;
    };
  }, [l, maquinaDe]);
  const proyectosDeAhi = proyectosDeLaMaquina(maquinaDe, proyectos, deOtra);
  // "Nueva tarea aquí" en un proyecto de la barra (o una tarea del tablero) pide su carpeta una vez: es lo mismo que elegirla a mano.
  const pedida = usePedida();
  useEffect(() => {
    if (l || !pedida || !proyectos.length) return;
    const ruta = rutaPedida(pedida, proyectos);
    if (ruta) {
      setCarpeta(ruta);
      setCarpetaAMano(true);
      setOtraAbierta(false);
    }
    pedirCarpeta(null);
  }, [l, pedida, proyectos]);
  // Captura `lider-nuevo-carpeta` con `HILOS_VARIANTE=buscar` (filtrado con "trama") o `buscar-nada` (sin coincidencias): el selector abierto con la búsqueda.
  const capturaBuscar = MODO.captura === "lider-nuevo-carpeta" && (MODO.variante === "buscar" || MODO.variante === "buscar-nada");
  const opcionesCarpeta = useMemo<Opcion[]>(
    () => [
      { id: AUTO, nombre: tr("lider.carpetaAutoNombre"), desc: tr("lider.carpetaAutoDesc"), logo: <LogoCab generico icono={16} /> },
      ...ofrecidos(proyectosDeAhi).map((p) => ({
        id: p.ruta,
        nombre: p.titulo ?? p.nombre,
        desc: p.ruta,
        // El logo del proyecto, el mismo de la cabecera de su carpeta en la barra (ícono o iniciales sobre su tono). Los de otra
        // máquina no tienen logo acá (el ícono es de un archivo de allá): el genérico.
        logo: maquinaDe ? (
          <LogoCab generico icono={16} />
        ) : (
          <span style={estiloProyecto(p.slug)}>
            <LogoCab proyecto={p.slug} titulo={p.titulo ?? p.nombre} icono={16} />
          </span>
        ),
      })),
      { id: PERSONAL, nombre: tr("lider.carpetaPersonal"), desc: tr("lider.carpetaPersonalDesc"), logo: <LogoCab personal icono={16} /> },
      // Fija: la búsqueda del selector no la esconde (ver `Selector`, `buscar`).
      { id: OTRA, nombre: tr("lider.carpetaOtra"), desc: tr("lider.carpetaOtraDesc"), fija: true, logo: <LogoCab generico icono={16} /> },
    ],
    [proyectosDeAhi, maquinaDe],
  );
  const opcionCarpeta = opcionDe(carpeta, carpetaAMano, proyectosDeAhi);
  const [otraAbierta, setOtraAbierta] = useState(MODO.captura === "lider-nuevo-carpeta");
  const eligioCarpeta = (id: string) => {
    if (id === AUTO) {
      setCarpetaAMano(false);
      setOtraAbierta(false);
      setCarpeta("");
      return;
    }
    setCarpetaAMano(true);
    if (id === OTRA) {
      setOtraAbierta(true);
      if (opcionCarpeta !== OTRA) setCarpeta("");
    } else {
      setOtraAbierta(false);
      setCarpeta(id === PERSONAL ? "" : id);
    }
  };
  const quieto = useReducedMotion();
  const bajo = useRef<(() => void) | null>(null);
  const adjuntos = useSyncExternalStore(
    useCallback((fn: () => void) => escucharAdjuntos(clave, fn), [clave]),
    () => leerAdjuntos(clave),
  );
  const pendientes = useSubidas(clave);
  // Con algo en camino se manda igual: el mensaje pasa a la salida y sale solo cuando termina (salida.ts).
  const enCamino = preparando(pendientes);
  const enSalida = useSalida(clave);
  // Lo adjunto que no se pudo guardar en el navegador (no entra, o no hay IndexedDB): se dice.
  const fotosSueltas = useSyncExternalStore(fotosSinGuardar.escuchar, () => fotosSinGuardar.cuantas(clave));
  const sinCopia = fotosSueltas > 0 || pendientes.some((x) => x.sinCopia);
  // Si lo único sin copia son videos grandes, se dice qué hay que hacer.
  const soloVideos = !fotosSueltas && pendientes.every((x) => !x.sinCopia || x.grande);
  useEffect(() => {
    if (!borradorLargo || leerAdjuntos(clave).length) return;
    agregarAdjuntos(clave, [265, 193, 331, 45, 140].map((tono) => imagenFija(320, 200, tono)));
  }, [clave]);
  const [arrastra, setArrastra] = useState(false);
  // El uso gratis de OpenCode es uno solo: acabado, todos sus modelos gratis llevan «sin cupo hasta…» en el selector, y el aviso de error
  // trae «Cambiar de modelo», que abre el selector en un proveedor que no sea OpenCode.
  const [uso, setUso] = useState<Uso | null>(null);
  useEffect(() => {
    let vivo = true;
    void fuente.uso().then((u) => vivo && setUso(u), () => {});
    const soltar = fuente.alCambiarUso((u) => vivo && setUso(u));
    return () => {
      vivo = false;
      soltar();
    };
  }, []);
  // El cupo de cada modelo y de cada proveedor: el mismo dato que la tarjeta de cupos (sin cupo, con su hora; poco cupo, el punto ámbar).
  // La tabla de modelos cambia sin reiniciar (catálogo nuevo, Ajustes): lo armado con ella se rehace.
  const tablaModelos = useModelosVivos();
  const [configModelos, setConfigModelos] = useState<{ excluir: string[]; permitidos: PermitidosAjustes }>({
    excluir: [],
    permitidos: null,
  });
  useEffect(() => {
    let sigue = true;
    void fuentePaneles.modelos().then(
      (r) => sigue && setConfigModelos({ excluir: r.config.excluir ?? [], permitidos: r.config.efforts_permitidos ?? null }),
      () => {},
    );
    return () => {
      sigue = false;
    };
  }, [tablaModelos]);
  const cupos = useMemo(() => estadosCupoModelos(MODELOS.map((m) => m.id), uso, Date.now() / 1000), [uso, tablaModelos]);
  const cuposColumnas = useMemo(() => estadosCupoProveedores(uso, Date.now() / 1000), [uso]);
  const [senalModelo, setSenalModelo] = useState(0);
  // «Seguir con otro modelo» (#1791): el selector que abren los avisos y la tarjeta de cierre. Captura `lider-avisos` con `HILOS_VARIANTE=seguir-con`: ya abierto.
  const [seguirCon, setSeguirCon] = useState(MODO.captura === "lider-avisos" && !!MODO.variante?.startsWith("seguir-con"));
  const abrirSeguir = useCallback(() => setSeguirCon(true), []);
  useEffect(() => {
    const abrir = () => setSenalModelo((n) => n + 1);
    window.addEventListener(EVENTO_CAMBIAR_MODELO, abrir);
    return () => window.removeEventListener(EVENTO_CAMBIAR_MODELO, abrir);
  }, []);
  const modeloIniBase = modeloDe(l?.modelo);
  const servidorIni: Seleccion | null = modeloIniBase
    ? { modelo: modeloIniBase, effort: effortDe(l?.effort, modeloIniBase) ?? effortPara(modeloIniBase, effortsLeidos() ?? {}) }
    : null;
  const iniCaja = useRef<ReturnType<typeof estadoInicialCaja> | null>(null);
  if (iniCaja.current === null) iniCaja.current = estadoInicialCaja(l?.id ?? null, servidorIni);
  // Captura `aviso`: otro modelo elegido con el caché vivo.
  const [modelo, setModelo] = useState(() =>
    // Captura `modelo` con `HILOS_VARIANTE=sin-cupo`: Argon elegido, sin cupo, para ver la marca del chip.
    MODO.captura === "modelo" && (MODO.variante === "grok" || MODO.variante === "grok-sin")
      ? (MODELOS.find((m) => m.id.startsWith("grok:"))?.id ?? MODELO_DEFAULT)
      : MODO.captura === "modelo" && MODO.variante === "sin-cupo"
      ? (MODELOS.find((m) => m.id === "gemini-4-argon")?.id ?? MODELO_DEFAULT)
      : // Captura `lider-trabajando` con `HILOS_VARIANTE=pendiente-modelo`: otro modelo del mismo motor elegido con el turno en curso.
    MODO.captura === "lider-trabajando" && MODO.variante === "pendiente-modelo" && l
      ? (MODELOS.find((m) => m.id !== modeloDe(l.modelo) && familiaDe(m.id) === familiaDe(l.modelo))?.id ?? MODELO_DEFAULT)
      : MODO.captura === "lider-aviso-cambio" && (!MODO.variante || MODO.variante === "sin-compactar") && l
      ? (MODELOS.find((m) => m.id !== modeloDe(l.modelo) && m.id === "claude-sonnet-5-5")?.id ?? MODELOS.find((m) => m.id !== modeloDe(l.modelo))?.id ?? MODELO_DEFAULT)
      : MODO.captura === "aviso" && l
      ? (MODELOS.find((m) => m.id !== modeloDe(l.modelo))?.id ?? MODELO_DEFAULT)
      : MODO.captura === "lider-comandos" && MODO.variante === "agy"
        ? (MODELOS.find((m) => esAgy(m.id))?.id ?? MODELO_DEFAULT)
        : MODO.captura === "local-esfuerzo" || MODO.captura === "local-ctx"
          ? (MODELOS.find((m) => esLocal(m.id))?.id ?? MODELO_DEFAULT)
          : (iniCaja.current?.caja?.modelo ?? MODELO_DEFAULT),
  );
  const [effort, setEffort] = useState(() =>
    // Captura `lider-trabajando` con `HILOS_VARIANTE=pendiente`: otro esfuerzo elegido con el turno en curso.
    MODO.captura === "lider-trabajando" && MODO.variante === "pendiente" && l
      ? (effortsDe(modelo).find((e) => e !== effortDe(l.effort, modelo)) ?? "low")
      : MODO.captura
        ? (effortDe(l?.effort, modelo) ?? effortPara(modelo, effortsLeidos() ?? {}))
        : (iniCaja.current?.caja?.effort ?? effortPara(modelo, effortsLeidos() ?? {})),
  );
  const modelos = useMemo(() => conNoDisponible([...MODELOS], modelo), [tablaModelos, modelo]);
  // Ultracode y Fast (sólo modelos oficiales de Anthropic): los que dice el líder y, en uno nuevo, los que se dejan prendidos antes del primer mensaje.
  const [ultracode, setUltracode] = useState(!!l?.ultracode || (MODO.captura === "esfuerzo" && MODO.variante !== undefined));
  const [fast, setFast] = useState(!!l?.fast || (MODO.captura === "esfuerzo" && MODO.variante !== undefined));
  const ultracodeServidor = !!l?.ultracode;
  const fastServidor = !!l?.fast;
  // (La captura `esfuerzo` con variante los deja prendidos para mostrarlos: no se pisan con lo del líder de muestra.)
  useEffect(() => void (!(MODO.captura === "esfuerzo" && MODO.variante) && setUltracode(ultracodeServidor)), [ultracodeServidor, l?.id]);
  useEffect(() => void (!(MODO.captura === "esfuerzo" && MODO.variante) && setFast(fastServidor)), [fastServidor, l?.id]);
  const tocado = useRef(!!l);
  // Un líder nuevo sigue a la tabla viva: sin tocar el modelo, pasa al default vigente (Fable 5.2 cuando la cuenta lo trae y la caja tenía el 5.1);
  // y si lo elegido ya no existe en la tabla, al vigente de su familia. Uno ya creado conserva el modelo que tiene.
  useEffect(() => {
    if (l || tablaModelos === 0) return;
    const hay = (id: string) => MODELOS.some((m) => m.id === id);
    const nuevo = !tocado.current ? (hay(MODELO_DEFAULT) ? MODELO_DEFAULT : modeloVigente(MODELO_DEFAULT)) : hay(modelo) ? modelo : modeloVigente(modelo);
    if (nuevo === modelo) return;
    setModelo(nuevo);
    setEffort((antes) => reajustarEffort(nuevo, antes, effortsLeidos() ?? {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tablaModelos]);
  // (Con otra máquina elegida, lo conectado es lo de ella: acá no se sabe.)
  const inicioModelo = !l && !maquinaDe && !tocado.current && INICIO_MODELO !== "listo" ? INICIO_MODELO : undefined;
  const [cambioCompacto, dispatchCambio] = useReducer(siguienteCambio, undefined, estadoInicialCambio);
  const [compactoCache, setCompactoCache] = useState<{
    crudo: string;
    modoNuevoYa?: Modo;
    compactarCon: string;
    destino: { modelo: string; effort: string };
    restaurado?: boolean;
  } | null>(null);
  const compactoCacheActivo = !!compactoCache && !compactoCache.restaurado;
  const cajaSoloLectura = enviando || compactoCacheActivo;
  // Lo aceptado de pago vale mientras siga puesto en la caja, la cambie quien la cambie. Compactar pone otro un rato y vuelve al elegido.
  const modeloPrestado = cambioCompacto.fase === "compactando" || compactoCacheActivo;
  useEffect(() => {
    if (!modeloPrestado) soltarPago(l?.id ?? null, modelo);
  }, [l?.id, modelo, modeloPrestado]);
  // Irse de un chat nuevo sin mandarlo olvida lo que se aceptó en él.
  const esNuevo = !l;
  useEffect(() => (esNuevo ? soltarNuevo : undefined), [esNuevo]);
  const compactoBase = useRef<{ fines: number; compactos: number }>({ fines: 0, compactos: 0 });
  const sidActual = useRef(sid);
  sidActual.current = sid;
  // La caja sigue el cambio de modelo del líder en otra ventana si la persona todavía no eligió otra cosa acá.
  const modeloServidor = l ? modeloDe(l.modelo) : undefined;
  const effortServidor = useMemo(
    () => modeloServidor ? (effortDe(l?.effort, modeloServidor) ?? effortPara(modeloServidor, effortsLeidos() ?? {})) : undefined,
    [modeloServidor, l?.effort],
  );
  // Lo elegido acá que el servidor todavía no confirmó no lo mueve un eco tardío (pendiente.ts, `llegaServidor`); y lo que la caja tomó del
  // servidor no se le devuelve (`elegidaAca`): las dos cosas juntas hacían ir y volver el selector sin fin.
  const seguimiento = useRef<Seguimiento>(iniCaja.current.s);
  const elegidaAca = useRef(false);
  const marcarElegida = (sel: Seleccion) => {
    seguimiento.current = elegidoAca(seguimiento.current, sel);
    sincronizarCajaGuardada(l?.id ?? null, sel, seguimiento.current);
    // Lo mismo que ya muestra no cambia la caja: no queda nada por mandar.
    if (sel.modelo !== modelo || sel.effort !== effort) elegidaAca.current = true;
  };
  useEffect(() => {
    if (!modeloServidor || effortServidor === undefined) return;
    const anterior = seguimiento.current.visto;
    const r = llegaServidor({ modelo, effort }, seguimiento.current, { modelo: modeloServidor, effort: effortServidor });
    seguimiento.current = r.s;
    sincronizarCajaGuardada(l?.id ?? null, r.caja, r.s);
    if (anterior?.modelo === modeloServidor && anterior.effort === effortServidor) return;
    // Mientras compacta desde caché, esa operación restaura el modelo elegido aunque llegue tarde el eco del modelo que compactó.
    if (!compactoCacheActivo) {
      if (r.caja.modelo !== modelo) setModelo(r.caja.modelo);
      if (r.caja.effort !== effort) setEffort(r.caja.effort);
    }
    if (!compactoCache && cambioCompacto.fase === "hecho" && modeloServidor === cambioCompacto.destino.modelo) {
      dispatchCambio({ tipo: "reiniciar" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeloServidor, effortServidor, cambioCompacto, compactoCache, compactoCacheActivo]);
  // Con un turno en curso los selectores siguen abiertos: lo elegido del mismo motor lo toma el turno ya (desde su próximo pedido a la
  // API, `cambiarEnTurno`); lo que no se puede en vivo va con el próximo mensaje. Mientras difiere de lo que usa el turno, se marca en el selector.
  const turnoModelo = modeloDe(l?.modelo);
  const enTurno = app && ocupado;
  const pend = pendienteDe({ ocupado: enTurno, modelo, effort, turno: l ? { modelo: turnoModelo ?? undefined, effort: effortDe(l.effort, turnoModelo) } : null });
  const modelosEnTurno = useMemo(() => opcionesEnTurno(modelos, enTurno, l?.modelo, tr("lider.cruceEnTurno")), [enTurno, l?.modelo, modelos]);
  // Con mensajes en la cola o un líder de la app, cada cambio de la caja se avisa al main: el que sale de la cola lleva lo vigente al
  // desencolarse, y el proceso vivo lo toma ya si se puede, también a mitad de un turno (si no, queda marcado «próx.» hasta el próximo mensaje).
  const selVista = useRef<string | null>(null);
  useEffect(() => {
    const k = `${sid}|${modelo}|${effort}`;
    const antes = selVista.current;
    selVista.current = k;
    // Sólo lo elegido acá: lo que la caja tomó del servidor no se le devuelve (un eco tardío la haría ir y volver sin fin).
    const aca = elegidaAca.current;
    elegidaAca.current = false;
    if (antes === null || antes === k || !aca || !l || (!encolados.length && !app)) return;
    cola.elegir(l.id, modelo, effort);
  }, [sid, modelo, effort, encolados.length, app]);
  // El modo de un líder nuevo se elige antes de que exista (y el de uno de la terminal, antes de
  // traerlo); el de uno de la app, lo dice el stream (o la lista).
  const [modoNuevo, setModoNuevo] = useState<Modo>(MODO_DEFAULT);
  const modoVisto = MODO.captura && MODO.variante === "plan" && l ? "plan" : l && app ? (vivo.modo ?? l.modo ?? MODO_DEFAULT) : modoNuevo;
  const modo: Modo = esModo(modoVisto) ? modoVisto : MODO_DEFAULT;
  const agy = esAgy(modelo);
  // El motor del líder deja ver su razonamiento y sus comandos (Gemini; o cualquiera que ya mandó razonamiento): la tarjeta y el turno
  // los muestran en vez de la frase tierna. Claude y los que no lo traen siguen como siempre.
  const piensa = esAgy(modeloDe(l?.modelo) ?? modelo) || esDsh(modeloDe(l?.modelo) ?? modelo) || esOpencode(modeloDe(l?.modelo) ?? modelo) || esCodex(modeloDe(l?.modelo) ?? modelo) || esGrok(modeloDe(l?.modelo) ?? modelo) || vivo.razona;
  const comandos = useSyncExternalStore(suscribirComandos, agy ? comandosAgy : comandosClaude);
  // Los del otro proveedor: la búsqueda del menú también los muestra (marcados, sin poder usarse con este modelo).
  const deOtro = useSyncExternalStore(suscribirComandos, agy ? comandosClaude : comandosAgy);
  // El menú de "/": la fila elegida y si el usuario lo cerró con Esc (vuelve al cambiar el texto).
  // `null`: nadie la movió todavía.
  const [elegida, setSel] = useState<number | null>(null);
  const [sinMenu, setSinMenu] = useState(false);
  const estilos = useSyncExternalStore(suscribirEstilos, estilosClaude);
  const listaEstilos = estilos.lista.length ? estilos.lista : ESTILOS_FABRICA;
  // El segundo nivel del menú: los valores de /model, /effort y (en Claude) /output-style, con el puesto marcado.
  const valores = useMemo<Valores>(
    () => ({
      model: {
        lista: modelos.map((m) => ({ valor: m.clave, desc: m.nombre })),
        actual: modelos.find((m) => m.id === modelo)?.clave ?? null,
      },
      effort: { lista: effortsOpciones(modelo).map((e) => ({ valor: e.id, desc: e.desc })), actual: effort },
      ...(agy || esDsh(modelo) || esOpencode(modelo) || esCodex(modelo) || esGrok(modelo) ? {} : { "output-style": { lista: listaEstilos.map((x) => ({ valor: x, desc: null })), actual: estilos.actual } }),
    }),
    [agy, modelo, effort, listaEstilos, estilos.actual, modelos],
  );
  const mn = useMemo(
    () => (puede && !sinMenu && !compactoCacheActivo ? menuEn(texto, caret, comandos, valores, modelo, deOtro) : null),
    [puede, sinMenu, compactoCacheActivo, texto, caret, comandos, valores, modelo, deOtro],
  );
  const menu = mn?.filas ?? [];
  // Sin moverla es la primera; en los valores de /effort, el nivel puesto (la primera es la más alta: Enter no la elige sola).
  const sel = elegida ?? (menu[0]?.nombre === "effort" && menu[0].valor !== undefined ? Math.max(0, menu.findIndex((s) => s.actual)) : 0);
  const [nota, setNota] = useState<string | null>(null);
  /** El panel de `/mcp` (PanelMcp.tsx). */
  const [mcpAbierto, setMcpAbierto] = useState(MODO.captura === "lider-mcp");
  // Un modelo de otro motor para una conversación que ya empezó: el diálogo de confirmación (el chip no cambia hasta confirmar).
  /** Los datos del diálogo si elegir `m` sigue la conversación en otro motor; si no, `null`. */
  const datosCambio = (m: string): DatosCambio | null =>
    l && familiaDe(m) !== familiaDe(l.modelo) && familiaDe(m) !== familiaDe(modelo)
      ? { modelo: nombreModelo(m).split(" · ")[0]!, motor: motorNombre(m), actual: nombreModelo(modelo).split(" · ")[0]!, motorActual: motorNombre(modelo) }
      : null;
  const [cruce, setCruce] = useState<string | null>(null);
  const cruceDatos = cruce ? datosCambio(cruce) : null;
  const caja = useRef<HTMLTextAreaElement>(null);
  // Un renglón mientras el texto entra; si no, el texto pasa arriba (`data-alta`). Si falta ancho, primero ceden el esfuerzo y el número del contexto, y después el
  // nombre del modelo (`data-nivel`): el nombre accesible los dice siempre. Va por atributo, sin volver a dibujar.
  const barra = useRef<HTMLDivElement>(null);
  const angosto = useAngosto();
  // El texto de ejemplo, según lo que entra: el entero, uno corto, el entero arriba (`data-alta`) o, dictando sin lugar, ninguno.
  const [guia, setGuia] = useState<"entera" | "corta" | "nada">("entera");
  const guias = useRef({ entera: "", corta: "" });
  const ajustarBarra = useCallback(() => {
    const b = barra.current;
    const c = caja.current;
    const der = b?.querySelector<HTMLElement>(":scope > .barra-der");
    if (!b || !c || !der) return;
    const libre = () => b.clientWidth - (b.firstElementChild as HTMLElement).offsetWidth - der.offsetWidth - 12;
    const ceder = (minimo: number) => {
      let n = 0;
      for (; n < 2; n++) {
        b.dataset.nivel = String(n);
        if (libre() >= minimo) return;
      }
      b.dataset.nivel = "2";
    };
    const dictando = !!der.querySelector('[data-fase="grabando"]');
    ceder(dictando && c.value === "" ? RENGLON_DICTANDO : RENGLON_MIN);
    const v = c.value;
    const { entera, corta } = guias.current;
    const entra = (t: string, ancho: number) => anchoTexto(t, fuenteDe(c)) <= ancho - 10;
    const sinLugar = v === "" && !entra(entera, libre()) && !entra(corta, libre());
    // Dictando (Programar se va en angosto) la caja no vuelve a un renglón: no cambia de alto a mitad del dictado.
    const siguePorDictado = b.hasAttribute("data-alta") && !!der.querySelector('.dic:is([data-fase="grabando"], [data-fase="transcribiendo"])');
    const alta = siguePorDictado || v.includes("\n") || v.length > 400 || (v !== "" && !entra(v, libre())) || (sinLugar && !dictando);
    if (v === "") setGuia(sinLugar && dictando ? "nada" : entra(entera, alta ? b.clientWidth : libre()) ? "entera" : "corta");
    b.toggleAttribute("data-alta", alta);
    if (alta) ceder(0);
  }, []);
  // Se mide de nuevo cuando cambia algo de lo que la barra muestra, no en cada render: con un turno llegando el chat se dibuja ~24
  // veces por segundo y medir fuerza un layout de toda la ventana cada vez (scripts/prueba-chat-activo.mjs: ~23 ms por segundo).
  // `barraLlena` cambia de tamaño (lo de adentro) y el ResizeObserver de abajo cubre lo demás: el ancho de la fila y los chips que
  // cambian solos (un componente hijo que se dibuja sin que se dibuje éste).
  const barraLlena = [texto, adjuntos.length > 0, puede, l?.id, app, ocupado, vivo.parando, enviando, modo, l?.modelo, modelo, effort, ultracode, fast, pend.modelo, pend.effort, turnoModelo, l?.effort, l?.cuenta, cuentaNueva, maquinas, maquinaNueva, maquinaDe, idioma()];
  useLayoutEffect(ajustarBarra, barraLlena);
  useEffect(() => {
    const b = barra.current;
    if (!b || typeof ResizeObserver === "undefined") return;
    // La fila entera: otro ancho de ventana o de panel. Se mide ya (antes de pintar), como siempre.
    const ro = new ResizeObserver(ajustarBarra);
    ro.observe(b);
    // Lo de la derecha cambia de ancho solo (Dictar, Programar). Va al cuadro siguiente: medir acá cambia lo observado y sería un bucle.
    let cuadro = 0;
    const der = b.querySelector(":scope > .barra-der");
    const roEsp = new ResizeObserver(() => {
      cancelAnimationFrame(cuadro);
      cuadro = requestAnimationFrame(ajustarBarra);
    });
    if (der) roEsp.observe(der);
    return () => {
      ro.disconnect();
      roEsp.disconnect();
      cancelAnimationFrame(cuadro);
    };
  }, [ajustarBarra, puede]);
  const menuCmd = useRef<HTMLDivElement>(null);
  // Tras elegir una fila, el cursor va al final de lo puesto: se aplica al pintar la caja con el texto nuevo.
  const pendiente = useRef<number | null>(null);
  useLayoutEffect(() => {
    const p = pendiente.current;
    if (p === null || !caja.current) return;
    pendiente.current = null;
    caja.current.setSelectionRange(p, p);
  });

  // El asistente de Ramas llena la caja de un líder nuevo que ya puede estar montado.
  useEffect(
    () =>
      escucharBorrador(clave, () => {
        const b = leerBorrador(clave);
        setTexto(b.texto);
        setCaret(b.texto.length);
        setErrorCaja(b.error);
        // Llenada desde afuera (Ramas, o el borrador que vuelve tras un reinicio): el cursor, al final.
        guardarCursor(clave, b.texto.length);
        requestAnimationFrame(() => caja.current?.setSelectionRange(b.texto.length, b.texto.length));
      }),
    [clave],
  );
  // La caja se arma de nuevo en cada cambio de conversación: el navegador deja el cursor al inicio del texto.
  // Vuelve a donde estaba (o al final); al irse se anota.
  useLayoutEffect(() => {
    const c = caja.current;
    if (!c) return;
    const p = cursorDe(clave, c.value.length);
    c.setSelectionRange(p, p);
    setCaret(p);
    return () => guardarCursor(clave, c.selectionEnd);
  }, [clave, puede]);
  const zona = useRef<HTMLDivElement>(null);
  const scroll = useRef<{ tipo: "fondo" } | { tipo: "mantener"; alFondo: number; ancla: Ancla | null } | { tipo: "ancla"; ancla: Ancla } | { tipo: "ir"; k: string; respaldo?: string } | null>({ tipo: "fondo" });
  const pidiendo = useRef(false);
  /** Pide la página anterior si lo cargado no llena la zona (lo rearma cada página). */
  const rellenar = useRef<() => void>(() => {});
  // Pegado al fondo mientras llega contenido; si el usuario sube, se suelta (src/hilo/seguir.ts).
  const seg = useSeguir(zona);
  useChatEscritorio(zona, seg, clave);
  // Uno de terminal: que compacta lo dice la marca del hook (uno de la app lo dice en su stream, HaceChat); la caja mira el hook también para «Compactar y cambiar».
  const compactaHook = useCompactando(l && !l.caido ? l.id : null);
  const compacta = !app ? compactaHook : null;
  const compactandoAhora = compactaHook !== null || vivo.ind.hace?.que === "compactando";
  const id = useId();

  useEffect(() => {
    if (l) return;
    let sigue = true;
    void leerEfforts().then((e) => sigue && !tocado.current && setEffort(effortPara(modelo, e)));
    return () => {
      sigue = false;
    };
  }, []);

  // --- La conversación (transcript) ---

  // Cuál fue la última lectura pedida: si dos se pisan, la vieja que llega tarde no pisa a la nueva (ni baja `total`).
  const lectura = useRef(0);
  const lecturaActual = useRef<{ sid: string; promesa: ReturnType<typeof fuente.liderConversacion> } | null>(null);
  const leerTranscript = useCallback(async () => {
    const r = await fuente.liderConversacion(sid, null, { sinImagenes: true, parcial: true });
    if (r.version !== VERSION) throw new Error(tr("error.version", { que: "transcript", v: r.version, conozco: VERSION }));
    return r;
  }, [sid]);
  const pedirFotos = useMemo(
    () =>
      pedidorDeFotos({
        pedir: (n) => fuente.liderImagenes(sid, null, { n }),
        sirve: () => sidActual.current === sid,
        llegaron: (lista) => {
          setPag((p) => (p ? { ...p, mensajes: aplicarImagenes(p.mensajes, lista) } : p));
          return tieneImagenesPendientes(aplicarImagenes(pagVista.current?.mensajes ?? [], lista));
        },
      }),
    [sid],
  );
  const recargar = useCallback(
    (forzar = false) => {
      if (!sid) return;
      const mia = ++lectura.current;
      const promesa = leerTranscript();
      lecturaActual.current = { sid, promesa };
      // Con la copia del disco pintada y la persona leyendo más arriba, lo nuevo tiene que llegar hasta ahí antes de reemplazarla.
      const lista = promesa.then((r) => {
        const v = pagVista.current;
        if (mia !== lectura.current || !v?.deDisco || seg.pegado) return r;
        return cubrirCopia(v, r, (antes, ancla) => fuente.liderConversacion(sid, antes, { sinImagenes: true, ...ancla })).catch(() => r);
      });
      lista.then(
        (r) => {
          if (mia !== lectura.current) return;
          setError(null);
          setActualizando(false);
          scroll.current = seg.pegado ? { tipo: "fondo" } : null;
          const antes = pagVista.current;
          const { pagina, faltanImagenes, desplazamiento } = combinarPagina(antes, r);
          if (antes && desplazamiento !== 0) {
            // Los mensajes cambiaron de número (y de `key`): el que se está leyendo queda donde estaba.
            correrBase(sid, desplazamiento, antes.total);
            renumerado(conv.current);
          }
          if (antes && !seg.pegado && zona.current && (desplazamiento !== 0 || antes.deDisco)) {
            const ancla = anclaCorrida(anclaDe(zona.current), desplazamiento);
            if (ancla) scroll.current = { tipo: "ancla", ancla };
          }
          setPag((p) => combinarPagina(p, r).pagina);
          confirmar(sid, pagina.total, forzar, pagina.mensajes);
          transcriptLeido(sid, r);
          if (faltanImagenes) void pedirFotos(Math.max(50, r.mensajes.length));
          if (r.conteoPendiente)
            void fuente.liderConteo(sid).then((c) => {
              if (!c || sidActual.current !== sid) return;
              conteoLeido(sid, c.compactaciones);
              setPag((p) => (p && c.dejo !== undefined && p.dejo !== c.dejo ? { ...p, dejo: c.dejo } : p));
            });
        },
        (e) => {
          if (mia !== lectura.current) return;
          lecturaActual.current = null;
          setActualizando(false);
          setError(mensaje(e));
        },
      );
    },
    [sid, seg, leerTranscript, pedirFotos],
  );

  // Guarda lo último visto (en memoria y, fuera de capturas/fixtures, liviano en disco) para pintar al instante al volver.
  useEffect(() => {
    if (!sid || !pag || actualizando) return;
    paginasLider.poner(sid, pag, conDisco);
  }, [sid, pag, actualizando, conDisco]);

  // Marca antes de los `useEffect` (p. ej. PanelMision) que este chat está abierto y carga su conversación.
  useLayoutEffect(() => (sid ? paginasLider.abrir(sid) : undefined), [sid]);

  useEffect(() => {
    if (!sid) return;
    recargar();
    if (!mirar) return;
    fuente.liderMirar(sid);
    return () => fuente.liderMirar(null);
  }, [sid, recargar, mirar]);

  // Mientras un líder de la app responde, lo nuevo viene por el stream; el transcript, al terminar.
  const ocupadoApp = useRef(false);
  ocupadoApp.current = app && ocupado;
  useEffect(() => fuente.alTranscript((s) => s === sid && !ocupadoApp.current && recargar()), [sid, recargar]);
  // Puntos de control por turno (electron/puntos.ts): se piden al abrir la conversación, al quedar lista la foto de «después» de un
  // turno y tras volver atrás. Sin git en la carpeta del líder, vienen vacíos y no se ve nada.
  const [puntos, setPuntos] = useState<PuntoControl[]>([]);
  const [recargaPuntos, setRecargaPuntos] = useState(0);
  useEffect(() => {
    setPuntos([]);
    if (!sid || !deApp) return;
    let vigente = true;
    void fuente.liderPuntos(sid).then((p) => vigente && setPuntos(p));
    return () => {
      vigente = false;
    };
  }, [sid, deApp, vivo.puntos, recargaPuntos]);
  const alVolverPunto = useCallback(() => setRecargaPuntos((n) => n + 1), []);
  useEffect(() => {
    if (!vivo.fines) return;
    recargar();
    const t = setTimeout(() => recargar(true), SOLTAR_MS);
    return () => clearTimeout(t);
  }, [vivo.fines, recargar]);
  useEffect(() => {
    if (!vivo.releer) return;
    recargar();
    // El motor avisa al mandar: el transcript puede tardar un instante en tener el pedido.
    const t = setTimeout(() => recargar(), SOLTAR_MS);
    return () => clearTimeout(t);
  }, [vivo.releer, recargar]);

  const anterior = useCallback(() => {
    const z = zona.current;
    if (!pag || pag.desde <= 0 || pidiendo.current || !z || seg.agarrado) return;
    pidiendo.current = true;
    const opts = { sinImagenes: true, ...(pag.parcial ? anclaAnterior(pag) : {}) };
    return fuente.liderConversacion(sid, pag.desde, opts).then(
      (r) => {
        pidiendo.current = false;
        if (!sigueSirviendo(pag, pagVista.current)) return false;
        const z = zona.current;
        const { desplazamiento, faltanImagenes } = anteponerPagina(pag, r);
        scroll.current = z ? { tipo: "mantener", alFondo: z.scrollHeight - z.scrollTop, ancla: anclaCorrida(anclaDe(z), desplazamiento) } : null;
        setPag((p) => (p && sigueSirviendo(pag, p) ? anteponerPagina(p, r).pagina : p));
        if (desplazamiento !== 0) {
          correrBase(sid, desplazamiento, pag.total);
          renumerado(conv.current);
        }
        if (faltanImagenes) {
          void fuente.liderImagenes(sid, r.hasta, { n: Math.max(1, r.mensajes.length) }).then(
            (imgs) => {
              if (sidActual.current !== sid || !imgs?.imagenes?.length) return;
              setPag((p) => (p ? { ...p, mensajes: aplicarImagenes(p.mensajes, imgs.imagenes) } : p));
            },
            () => {},
          );
        }
        return true;
      },
      (e) => {
        pidiendo.current = false;
        setError(mensaje(e));
        return false;
      },
    );
  }, [pag, sid]);
  // El visor de fotos, al llegar a la primera cargada, pide las de más arriba (VerArchivo.tsx). En el mismo pintado: el pedido siguiente ya ve la página nueva.
  useLayoutEffect(() => {
    const c = conv.current;
    if (!c) return;
    const oir = (e: Event) => void ((e as CustomEvent<{ promesa?: Promise<boolean> }>).detail.promesa = anterior());
    c.addEventListener("trama:anteriores", oir);
    return () => c.removeEventListener("trama:anteriores", oir);
  }, [anterior]);

  // Lo del transcript y, detrás, lo que llegó por el stream y todavía no está en él.
  const mensajes = useMemo(() => mensajesVistos(pag, vivo), [pag, vivo.ocupado, vivo.base, vivo.baseSabida, vivo.tanda, vivo.parcial, vivo.pensando, vivo.resultados]);
  // ¿El último pedido del chat es la revisión de un plan? Entonces el plan que llega es el corregido: «Plan revisado listo».
  const trasRevision = useMemo(() => {
    for (let i = mensajes.length - 1; i >= 0; i--) {
      const m = mensajes[i]!;
      if (m.rol === "user" && m.texto.trim()) return !!leerMensajeRevision(m.texto);
    }
    return false;
  }, [mensajes]);
  const transcript = pag?.transcript ?? null;
  const itemsDeAntes = useRef<Item[]>([]);
  const todos = useMemo(
    () => (itemsDeAntes.current = conservar(itemsDeAntes.current, turnos(mostrar ? mensajes.flatMap((m) => mostrar(m) ?? []) : mensajes, transcript))),
    [mensajes, mostrar, transcript],
  );
  // Volver acá: lo de después de ese mensaje sale de la vista hasta que se escriba (o se deshaga).
  // Un mensaje editado que todavía no salió: lo que iba a reemplazar ya no se ve (vuelve si se cancela).
  const corte = enSalida.find((m) => m.datos.volver)?.datos.volver?.hasta ?? null;
  const items = useMemo(() => {
    if (corte) {
      const k = todos.findIndex((x) => x.key === corte);
      if (k >= 0) return todos.slice(0, k + 1);
    }
    if (!volver) return todos;
    const k = todos.findIndex((x) => (x.tipo === "yo" || x.tipo === "turno") && x.punto?.uuid === volver.uuid);
    return k < 0 ? todos : todos.slice(0, k + 1);
  }, [todos, volver, corte]);
  const llegan = useLlegadas(sid, items, mensajes, zona);
  // Lo que el chat dejó en el tablero para la persona: sus preguntas se contestan en la tarjeta sobre la caja (sin nada dejado no se lee el tablero).
  const refsChat = useMemo(() => refsDelChat(items), [items]);
  const tableroChat = useTableroDejado(app && !!sid && refsChat.length > 0);
  useEffect(() => void (sid && publicarRefs(sid, refsChat)), [sid, refsChat]);
  const preguntasTablero = useMemo(() => preguntasDelChat(refsChat, tableroChat), [refsChat, tableroChat]);
  const preguntas = useMemo(() => app && sid ? abiertasDelChat(tandas, preguntasTablero) : [], [app, sid, tandas, preguntasTablero]);
  const posicionesPreguntas = useMemo(() => {
    const posiciones = new Map<string, string>();
    const llamadas = new Set<string>();
    for (const item of items) {
      for (const carta of cartas(refsDelChat([item]), tableroChat)) {
        if (!posiciones.has(`i${carta.id}`)) posiciones.set(`i${carta.id}`, item.key);
      }
      if (item.tipo === "turno") {
        for (const paso of item.orden ?? item.pasos) {
          for (const uso of paso.usos) {
            if (uso.det?.id && sigueAbierta(uso.det) && esPreguntaDeHilo(uso.det)) llamadas.add(uso.det.id);
          }
        }
      }
    }
    for (const t of preguntas) {
      const id = tandas.find((x) => x.id === t.pedido)?.tool_use_id;
      if (id && llamadas.has(id)) posiciones.set(t.clave, `llamada:${id}`);
    }
    return posiciones;
  }, [items, tableroChat, preguntas, tandas]);
  // Las rayitas para saltar entre mensajes y decisiones (Rayitas.tsx). El texto que va llegando (`vivo.parcial`) no las rearma.
  const datosRayitas = useMemo(
    () => ({ items, lugares: preguntas.flatMap((p) => posicionesPreguntas.get(p.clave) ?? []), ocupado, preguntas, tandas, tablero: tableroChat }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pag, vivo.tanda, vivo.base, volver, items.length, ocupado, preguntas, tandas, tableroChat],
  );
  const pagVista = useRef(pag);
  pagVista.current = pag;
  const saltoPedido = useRef(0);
  const irAMensaje = useCallback(
    async (r: Rayita): Promise<Rayita | null | "otra"> => {
      const mio = ++saltoPedido.current;
      const desde = pagVista.current?.desde ?? 0;
      const irA = (z: HTMLDivElement) => saltarA(z, seg, clave, r.key) || (!!r.irA && saltarA(z, seg, clave, r.irA)) || saltarA(z, seg, clave, `m${r.i}`);
      if (r.i >= desde) return zona.current && irA(zona.current) ? r : null;
      const vigente = () => mio === saltoPedido.current && sidActual.current === sid && !!zona.current;
      const pedida = pagVista.current;
      const x = await traerTramo(sid, desde, r.i, pedida?.parcial ? anclaAnterior(pedida) : null, vigente).catch((e) => (vigente() && setError(mensaje(e)), null));
      if (!x || !vigente()) return null;
      const actual = pagVista.current;
      // Mientras viajaba pudo cambiar desde dónde se cuenta (se leyó el archivo entero): se pide de nuevo con los números de ahora.
      if (!pedida || !actual) return null;
      if (!mismoEspacio(pedida, actual) || actual.desde < x.hasta - x.desplazamiento) return "otra";
      const d = x.desplazamiento;
      const alla = correrRayita(r, d);
      const llego: Parameters<typeof anteponerPagina>[1] = { version: VERSION, id: sid, proyecto: "", transcript: actual.transcript, usage: null, modelo: null, ...x };
      soltarScroll(clave);
      scroll.current = { tipo: "ir", k: alla.key, respaldo: alla.irA ?? `m${alla.i}` };
      if (d !== 0) {
        correrBase(sid, d, actual.total);
        renumerado(conv.current);
      }
      flushSync(() => setPag((p) => p && anteponerPagina(p, llego).pagina));
      if (x.imagenesPendientes)
        void fotosDeTramo(sid, x.desde, x.hasta, alla.i, () => sidActual.current === sid, (f) => setPag((p) => (p ? { ...p, mensajes: aplicarImagenes(p.mensajes, f.imagenes) } : p)));
      return alla;
    },
    [sid, clave, seg],
  );
  /** Desde dónde cuenta lo que se ve, si sólo se leyó la cola: con eso el main ubica las rayitas del chat entero. */
  const colaVista = useCallback(() => (pagVista.current?.parcial ? anclaAnterior(pagVista.current) : null), []);
  const preguntaEnActividad = vivo.pide[0];
  const preguntaVisible = preguntaEnActividad?.preguntas?.length && preguntas.some((p) => p.pedido === preguntaEnActividad.id);
  // Los mensajes que llegan con la conversación ya abierta entran con un deslizamiento (movimiento-estilos.css); el historial al abrir, no.
  const asentado = useAsentado(clave, items.length > 0 || !sid || pag?.total === 0);
  const conv = useRef<HTMLDivElement>(null);
  useEntradas(conv, asentado);
  const respuesta = useMemo(() => {
    for (let i = mensajes.length - 1; i >= 0; i--) if (mensajes[i].rol === "assistant" && mensajes[i].texto) return mensajes[i].texto;
    return "";
  }, [mensajes]);
  useEffect(() => {
    if (respuesta && !vivo.parcial) alRespuesta?.(respuesta);
  }, [respuesta, vivo.parcial, alRespuesta]);
  // Con el turno ya en el transcript, el límite, el error y la compactación se ven ahí como
  // líneas de sistema (B18): el aviso del stream no se repite abajo.
  const enTranscript = !vivo.ocupado && (pag?.total ?? 0) >= vivo.base + vivo.tanda.length;
  // El error del `result` (sin código) se repite sólo si es el texto de un sintético del transcript.
  const avisos = useMemo(() => {
    if (!enTranscript) return vivo.avisos;
    const dichos = new Set(mensajes.filter((m) => m.modelo === "<synthetic>").map((m) => m.texto.trim()));
    return vivo.avisos.filter(
      (a) =>
        !(
          a.clase === "compacto" ||
          (a.clase === "limite" && a.rechazado) ||
          (a.clase === "error" && (a.codigo !== null || dichos.has(a.texto.trim())))
        ),
    );
  }, [enTranscript, vivo.avisos, mensajes]);
  let ultimoTurno = items.length - 1;
  while (ultimoTurno >= 0 && items[ultimoTurno].tipo !== "turno") ultimoTurno--;
  // Lo que se integró de los workers de este chat: va entre los mensajes por su hora y no es parte de la conversación.
  const renglones = useRegistroChat(sid, `${mensajes.length}|${ocupado}`, zona, seg);
  const hayAnteriores = !pag || pag.desde > 0;
  const registro = useMemo(() => ubicar(lugaresDe(items, mensajes), renglones, hayAnteriores), [items, renglones, hayAnteriores]);
  // «Seguir con otro modelo» (#1791) en la línea del último límite de uso que ya quedó en la conversación (con el líder quieto).
  let ultimoLimite = items.length - 1;
  const esLimite = (x: Item) => x.tipo === "sistema" && x.s.tipo === "linea" && x.s.clase === "limite";
  while (ultimoLimite >= 0 && !esLimite(items[ultimoLimite])) ultimoLimite--;
  // El relevo (B19): mientras corre, el testimonio; al salir, "Sigue en …" con el líder nuevo
  // (hereda el nombre de la sesión: el más nuevo con el mismo nombre y otro id).
  const relevo = useMemo(() => relevoEn(items), [items]);
  const pasando = !!relevo && !relevo.hecho && ocupado && relevo.k === ultimoTurno;
  // Un turno que terminó mal: la tarjeta queda abierta y su error va adentro, con las mismas acciones que tenía el aviso (Seguir con otro modelo…).
  const errorEnTarjeta = app && !!sid && !pasando && !vivo.ind.hace && vivo.fin?.estado === "error";
  const sigue = useMemo(() => {
    if (!relevo?.hecho || !l || !lideres) return null;
    let n: Lider | null = null;
    for (const x of lideres.values()) if (x.id !== l.id && x.nombre === l.nombre && (!n || x.actividad > n.actividad)) n = x;
    return n;
  }, [relevo?.hecho, l, lideres]);

  // Volver a una conversación que ya estuvo abierta en esta sesión: donde el usuario la dejó (abajo del todo, si estaba abajo).
  useLayoutEffect(() => {
    const z = zona.current;
    if (!sid || !z) return;
    retomarScroll(clave);
    return () => {
      guardarAncla(clave, z, seg.pegado);
      olvidarLlegada();
    };
  }, [clave, sid]);

  // «Ver todo» y «Ver menos» de una respuesta larga: lo que se estaba leyendo no se corre, y pegado al fondo deja de seguirlo.
  const sostener = useCallback<Sostener>(
    (cambio, ancla) => {
      const z = zona.current;
      if (!z) return flushSync(cambio);
      soltarScroll(clave);
      const antes = ancla.getBoundingClientRect().top;
      seg.pegado = false;
      flushSync(cambio);
      z.scrollTop += ancla.getBoundingClientRect().top - antes;
      anotar(z, seg);
      if (sid) anotarScroll(clave, z);
    },
    [clave, sid, seg],
  );

  // Al fondo cuando llega algo, también cada pedazo del texto que va llegando; si el usuario scrolleó
  // para arriba se suelta y no se lo arrastra hasta que vuelva al fondo (`seg`: src/hilo/seguir.ts,
  // que además mira el scroll y lo que crece fuera de un render).
  useLayoutEffect(() => {
    const z = zona.current;
    if (!z) return;
    const s = scroll.current;
    scroll.current = null;
    // Al abrir tras un reinicio, la conversación vuelve a donde el usuario la dejó (src/hilo/scrollGuardado.ts).
    if (pag && sid && restaurarScroll(z, seg, clave, pag.desde > 0)) {
      // ya está
    } else if (s?.tipo === "ir") {
      if (!saltarA(z, seg, clave, s.k) && s.respaldo) saltarA(z, seg, clave, s.respaldo);
    } else if (s?.tipo === "mantener") {
      medirArriba(z, s.ancla);
      z.scrollTop = z.scrollHeight - s.alFondo;
      anotar(z, seg);
    } else if (s?.tipo === "ancla") volverAlAncla(z, seg, s.ancla);
    else if (s?.tipo === "fondo") bajar(z, seg);
    else seguir(z, seg);
    // Si el usuario había subido y lo de abajo creció, la distancia al final cambió sin que él scrollee.
    if (pag && sid && !seg.pegado) anotarScroll(clave, z);
    rellenar.current = () => {
      if (pag && pag.desde > 0 && (noLlena(z, MARGEN_PAGINA) || (aLaVista(z) && faltaLlegar(clave)))) anterior();
    };
    rellenar.current();
  }, [pag, mensajes.length, vivo.parcial, vivo.pensando, anterior, seg, enSalida.length]);

  // La solapa de la cola (o la caja) crece, se pliega o se va: la zona cambia de alto. Pegado al fondo, sigue pegado;
  // si el lector subió a leer arriba, la llegada de una pregunta tampoco le corre lo que está leyendo (`anclarFondo`).
  useEffect(() => {
    const z = zona.current;
    if (!z || typeof ResizeObserver === "undefined") return;
    let alto = z.clientHeight;
    const ro = new ResizeObserver(() => {
      const antes = alto;
      alto = z.clientHeight;
      anclarFondo(z, seg, antes);
      // Volvió a la vista: lo que no se pidió tapado se pide ahora.
      if (!antes && alto) rellenar.current();
    });
    ro.observe(z);
    return () => ro.disconnect();
  }, [seg]);

  // Sólo capturas (`lider-gemini` con `HILOS_VARIANTE=abierta-arriba`): el chat desplazado un poco hacia arriba, con la tarjeta abierta.
  useEffect(() => {
    if (MODO.captura !== "lider-gemini" || MODO.variante !== "abierta-arriba") return;
    const id = setTimeout(() => {
      if (zona.current) zona.current.scrollTop -= 160;
    }, 700);
    return () => clearTimeout(id);
  }, []);

  // --- La caja ---

  const escribir = (v: string, c = v.length) => {
    setTexto(v);
    setCaret(c);
    setSinMenu(false);
    setSel(null);
    setNota(null);
    ponerBorrador(clave, { texto: v });
    if (!v && sid) olvidarEnvios(sid);
  };

  // Gemini, OpenCode y DeepSeek Harness no tienen modos de permisos: su puente contesta siempre el mismo (bypass o accept edits).
  const motorLider = l?.modelo ?? modelo;
  const modoFijo = esAgy(motorLider) ? "modo.fijoAgy" : esDsh(motorLider) || esOpencode(motorLider) ? "modo.fijoDsh" : null;
  const cambiarModo = (m: Modo) => {
    if (!puede) return;
    if (modoFijo) return setNota(tr(modoFijo));
    // El cambio se dice con palabras: el menú puede estar cerrado.
    setNota(tr("modo.cambio", { modo: tr(ASPECTO[m].clave) }));
    if (!l || !app) return setModoNuevo(m);
    const antes = modo;
    ponerModo(l.id, m);
    fuente.liderModo(l.id, m).catch((err) => {
      ponerModo(l.id, antes);
      setErrorCaja(mensaje(err));
    });
  };

  /** Lo que se escribió: un comando de la app se resuelve acá; lo demás va al líder. */
  const ejecutar = (crudo: string) => {
    if (compactoCacheActivo) return;
    if (!crudo.trim()) return enviar(crudo);
    const a = parsearComando(crudo, MODELOS, effortsDe(modelo), listaEstilos, modelo);
    if (a.tipo === "texto") return enviar(crudo);
    setErrorCaja(null);
    if (a.tipo === "error") return setErrorCaja(tr(a.clave, { v: a.v, niveles: effortsDe(modelo).join(", ") }));
    if (a.tipo === "modo") {
      cambiarModo(a.modo);
      // "/plan armá X": el modo primero, después el pedido (o a la cola, si está respondiendo).
      if (a.resto) return enviar(a.resto, a.modo);
      return escribir("");
    }
    escribir("");
    if (a.tipo === "limpiar") return l ? alNuevo() : undefined;
    if (a.tipo === "modelo") return pedirModelo(a.modelo);
    if (a.tipo === "estilo") return elegirEstilo(a.estilo);
    if (a.tipo === "mcp") return setMcpAbierto(true);
    if (a.tipo === "terminal") return setErrorCaja(tr("comando.soloTerminal", { v: a.nombre }));
    elegirEffort(a.effort);
  };

  /** /output-style: por el proceso vivo (al toque) o, si no hay ninguno, al próximo que arranque. */
  const elegirEstilo = (x: string) => {
    const antes = estilos.actual;
    ponerEstilos(x, null);
    fuente.liderEstilo(sid, x).then(
      (r) => setNota(tr(r === "vivo" ? "comando.estiloYa" : "comando.estiloDespues", { v: x })),
      (err) => {
        ponerEstilos(antes, null);
        setErrorCaja(mensaje(err));
      },
    );
  };

  // La fila de acciones abierta con el dedo se cierra al tocar fuera de la conversación.
  useEffect(() => cerrarSobreFuera(), []);
  // Volver acá no sobrevive a otro líder ni a un turno en curso.
  useEffect(() => setVolver(null), [sid]);
  useEffect(() => {
    if (ocupado) setVolver(null);
  }, [ocupado]);

  /**
   * Seguir la conversación desde el mensaje `uuid` (que deja `n` mensajes atrás) con `t`: lo de después queda fuera de esa línea.
   * `previa`: el mensaje es anterior a la última compactación; ahí el main sigue en un líder nuevo (una copia de la cadena),
   * así que este queda como estaba y se abre el nuevo.
   */
  const rebobinarA = (uuid: string, n: number, t: string, imagenes: Imagen[] | undefined, alFallar?: (msg: string) => void, previa = false, alLlegar?: () => void, propia?: string) => {
    if (!l) return;
    if (enviando) return void alFallar?.(tr("acciones.ocupado"));
    // Volver/Editar no cambia de motor: con otro motor elegido en la caja sigue con el modelo del líder.
    const mismoMotor = !l || familiaDe(modelo) === familiaDe(l.modelo);
    const mod = mismoMotor ? modelo : (modeloDe(l.modelo) ?? modelo);
    const ef = mismoMotor ? effort : (effortDe(l.effort, mod) ?? effort);
    const e: EnvioLider = { texto: t, modelo: mod, effort: ef, ...(imagenes ? { imagenes } : {}), ...(propia ? { clave: propia } : {}) };
    const antesPag = pag;
    const antesVolver = volver;
    setEnviando(true);
    setErrorCaja(null);
    setError(null);
    if (!previa) {
      enviado(l.id, t, n, imagenes);
      scroll.current = { tipo: "fondo" };
      setPag((p) => p && { ...p, mensajes: p.mensajes.filter((m) => m.i < n), total: n });
    }
    setVolver(null);
    fuente.liderRebobinar(l.id, uuid, e, previa).then(
      (nuevo) => {
        alLlegar?.();
        setEnviando(false);
        if (nuevo) {
          enviado(nuevo, t, n, imagenes);
          alCreado(nuevo, e);
          alAbrirLider?.(nuevo);
        }
      },
      (err) => {
        const msg = mensaje(err);
        if (!previa) {
          fallo(l.id);
          setPag(antesPag);
        }
        setVolver(antesVolver);
        setEnviando(false);
        setError(msg);
        alFallar?.(msg);
      },
    );
  };

  // Volver acá, Editar y Ramificar: Claude, Gemini, OpenCode y DeepSeek Harness (los tres últimos con un relevo, electron/lider.ts); no los locales.
  const rebobinable = !!l && !sinWorkers(l.modelo);
  // "Mandar ya": Claude lo recibe en su stdin y el puente de agy o el de dsh corta en la próxima pausa y retoma; los locales no tienen canal.
  const puedeDirecto = !!l && !sinWorkers(l.modelo);
  const claveGuia = ocupado
    ? camino.length || encolados.length ? "lider.phSeguimiento" : ajeno || !puedeDirecto ? "lider.phFin" : "lider.phOcupado"
    : l ? (app && !l.vivo && !l.caido ? "lider.phDormido" : "vista.ph") : "lider.ph";
  guias.current = { entera: tr(claveGuia), corta: tr(GUIA_CORTA[claveGuia]) };
  useLayoutEffect(ajustarBarra, [ajustarBarra, claveGuia, idioma()]);
  const sinRebobinar = ocupado || enviando ? tr("acciones.ocupado") : ajeno ? tr("acciones.abierto") : null;
  const acciones = useMemo<Acciones | null>(
    () =>
      l && rebobinable
        ? {
            rebobina: sinRebobinar === null,
            ramifica: true,
            motivo: sinRebobinar,
            volver: (p) => setVolver(p),
            ramificar: (p) => {
              setError(null);
              fuente.liderRamificar(l.id, p.uuid, { modelo, effort }).then(
                (nuevo) => {
                  alCreado(nuevo, { texto: "", modelo, effort, de: l.id });
                  alAbrirLider?.(nuevo);
                },
                (err) => setError(mensaje(err)),
              );
            },
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [l?.id, rebobinable, sinRebobinar, modelo, effort, alCreado, alAbrirLider],
  );
  /** Editar un pedido: sigue desde el mensaje de antes con el texto nuevo (las rutas de archivos que traía se conservan). */
  const rebobinarUlt = useRef(rebobinarA);
  rebobinarUlt.current = rebobinarA;
  const editarPorSalida = useRef<(x: Extract<Item, { tipo: "yo" }>, nuevo: string, adjuntos: readonly Adjunto[], desde: string) => void>(() => {});
  editarPorSalida.current = (x, nuevo, adjuntos, desde) => {
    const previo = x.punto?.previo;
    if (!l || !previo) return;
    const k = items.findIndex((y) => y.key === x.key);
    const volverA = { uuid: previo, n: x.punto!.antes, ...(x.punto!.previa ? { previa: true } : {}), hasta: items[k - 1]?.key ?? null };
    mandarPorSalida({ clave, desde, texto: nuevo.trim(), listos: adjuntos, datos: { sid: l.id, modelo, effort, app, extra: {}, maquina: maquinaDe, volver: volverA } });
    scroll.current = { tipo: "fondo" };
  };
  const editar = useCallback((x: Extract<Item, { tipo: "yo" }>, nuevo: string, adjuntos: readonly Adjunto[], desde: string) => {
    // Con algo a medio preparar, el mensaje nuevo espera en la salida.
    if (preparando(subidas.leer(desde))) return editarPorSalida.current(x, nuevo, adjuntos, desde);
    editarPedido(x, nuevo, adjuntos, { clave, linea: (ruta) => tr("adjunto.linea", { ruta }), rebobinar: (...a) => rebobinarUlt.current(...a) });
  }, [clave]);
  // Un archivo nuevo de un mensaje que se edita sale por la misma máquina que el líder (como los de la caja).
  const guardarArchivo = useCallback((nombre: string, datos: Uint8Array, control?: Control) => fuente.liderArchivo(nombre, datos, maquinaDe, control), [maquinaDe]);

  // La cuenta de Claude la elige la persona: en un líder nuevo queda para su primer mensaje; en uno que existe se la manda al main (vale desde el próximo mensaje).
  const elegirCuenta = (id: string) => {
    // Elegir la principal es no elegir: el chat nuevo la sigue.
    if (!l) return setCuentaNueva(cuentasDeClaude(listaCuentas).some((c) => c.id === id && c.preferida) ? null : id);
    if (id === (l.cuenta ?? "claude")) return;
    setErrorCaja(null);
    // Con mensajes, el aviso de razonamiento de otra cuenta sale ya (una línea, sin frenar el cambio): el próximo mensaje lo usa.
    const conMensajes = items.length > 0;
    if (conMensajes) setNota(tr("aviso.cuenta"));
    fuente.liderCuenta(l.id, id === "claude" ? "" : id).then(
      () => {
        if (!conMensajes) setNota(tr("cuenta.lider.nota"));
      },
      (err) => setErrorCaja(mensaje(err)),
    );
  };
  // Con la cuenta de este chat en el tope y otra con lugar, se ofrece pasar (sólo ofrece: el chat no cambia solo).
  const cuentaDelChat = l ? (l.cuenta ?? "claude") : null;
  const ofertaCuenta = useMemo(() => {
    if (!l || cuentaDelChat === null || !app || maquinaDe || familiaDe(modelo) !== "claude" || esLocal(modelo)) return null;
    if (!cuentasDeClaude(listaCuentas).length) return null;
    const datos = uso && !("error" in uso) ? uso : null;
    const cupos = filasDeCupos(datos?.suscripciones, datos?.claudeNombre, tr("cuentas.principal"));
    return ofertaDeCambio(cuentasClaude(datos, cupos.filas, cupos.claudeCorto ?? datos?.claudeNombre ?? tr("uso.claude"), listaCuentas), cuentaDelChat);
  }, [l, cuentaDelChat, app, maquinaDe, modelo, listaCuentas, uso]);
  const propsAvisos = { volverA: (id: string) => nombreCuentaClaude(listaCuentas, id), alVolver: elegirCuenta, alSeguir: l && !ocupado ? () => setSeguirCon(true) : undefined, deshabilitado: ocupado || !app };

  // Con la caché vencida y un contexto grande, el primer mensaje espera a que la persona elija (cache-pregunta.ts, DialogoCache.tsx).
  const eleccionCache = useSyncExternalStore(alCambiarCacheEleccion, cacheEleccion);
  const [preguntaCache, setPreguntaCache] = useState<{ veredicto: VeredictoCache; crudo: string; modoNuevoYa?: Modo } | null>(() =>
    MODO.captura === "lider-cache" || MODO.captura === "lider-cache-compactar"
      ? { veredicto: { accion: "preguntar", tokensSeguir: 128000, tokensResumen: 26000 }, crudo: "" }
      : null,
  );
  const veredictoCache = () =>
    decidirCacheConTranscript(
      {
        modelo: l?.modelo ?? modelo,
        local: esLocal(l?.modelo ?? modelo),
        cruza: !!(l && familiaDe(modelo) !== familiaDe(l.modelo)),
        vence: l?.cache_vence ?? null,
        ttl: l?.cache_ttl_s ?? null,
        actividad: l?.actividad ?? 0,
        pref: eleccionCache,
        ahoraMs: Date.now(),
      },
      pag,
      vivoCtx.usage,
      vivo.avisos.some((a) => a.clase === "compacto"),
      () => lecturaActual.current?.sid === sid ? lecturaActual.current.promesa : leerTranscript(),
    );
  /** La persona eligió: se manda el mensaje que esperaba; «recordar» lo deja guardado para la próxima. */
  const elegirCache = (e: EleccionCache, recordar: boolean) => {
    const q = preguntaCache;
    setPreguntaCache(null);
    if (!q) return;
    if (recordar) cambiarCacheEleccion(e);
    enviar(q.crudo, q.modoNuevoYa, e);
  };
  /** 3ª opción de caché vencida: compacta con un modelo barato (o mismo Gemini), restaura el elegido y recién ahí manda el mensaje. */
  const compactarDesdeCache = (compactarCon: string) => {
    const q = preguntaCache;
    setPreguntaCache(null);
    if (!q || !l || !app || !soportaCompactar(compactarCon) || cambioCompacto.fase === "compactando") return;
    const destino = { modelo, effort };
    const effortCompactar = effortPara(compactarCon, effortsLeidos() ?? {});
    compactoBase.current = {
      fines: vivo.fines,
      compactos: vivo.avisos.filter((a) => a.clase === "compacto").length,
    };
    setCompactoCache({ crudo: q.crudo, modoNuevoYa: q.modoNuevoYa, compactarCon, destino, restaurado: false });
    dispatchCambio({ tipo: "iniciar", destino });
    aplicarModelo(compactarCon, effortCompactar || undefined, false);
    const idDestino = l.id;
    fuente.liderMandar(idDestino, { texto: "/compact", modelo: compactarCon, effort: effortCompactar }).then(
      () => sidActual.current === idDestino && enviadoCompactar(idDestino),
      (e) => sidActual.current === idDestino && dispatchCambio({ tipo: "fallo", motivo: mensaje(e) }),
    );
  };

  // Un mensaje de la cola salió mientras se lo editaba: lo editado pasa a la caja.
  useEffect(() => {
    if (!sid) return;
    const ver = () => {
      if (cola.cargada() && revisarEdiciones(sid, cola.lista(sid))) setNota(tr("cola.editadoTarde"));
    };
    ver();
    return cola.suscribir(sid, ver);
  }, [sid]);
  // Lo que falló y volvió a la caja pudo haber llegado igual: si se lo ve en el chat o en la cola, sale de la caja (no se manda dos veces).
  const conversados = (): Dicho[] => items.flatMap((x) => (x.tipo === "yo" ? [{ texto: x.texto, ts: (x.ts ?? 0) * 1000 }] : []));
  const dichos = (): Dicho[] => [...conversados(), ...[...encolados, ...camino].map((x) => ({ texto: x.texto, ts: x.persona ?? 0 }))];
  useEffect(() => {
    if (!hayFallados(clave)) return;
    conciliar(clave, dichos());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, items, encolados, camino, texto]);

  /** `respuesta`: contesta una pregunta; con lo de la caja ya listo va por el camino de siempre. */
  const enviar = (crudo = texto, modoNuevoYa?: Modo, eleccion?: EleccionCache, respuesta = false) => {
    const archivos = archivosDe(adjuntos);
    // Los archivos que no son imágenes van como rutas al final del texto: Claude los lee con Read.
    const t = textoConArchivos(crudo.trim(), archivos, (ruta) => tr("adjunto.linea", { ruta }));
    const imgs = imagenesDe(adjuntos);
    const imagenes = imgs.length ? imgs : undefined;
    if (enviando || !puede) return;
    const algoEnCamino = preparando(subidas.leer(clave));
    if (!t && !imagenes && !algoEnCamino) return;
    // Con adjuntos, o detrás de un mensaje que todavía no salió, va por la salida. Un comando (`/compact`) no espera a nadie.
    const comando = t.startsWith("/") && !adjuntos.length && !algoEnCamino;
    const porSalida = !comando && (algoEnCamino || (!respuesta && (adjuntos.length > 0 || salida.hay(clave))));
    /**
     * Vacía la caja; hasta que se confirme, lo mandado queda guardado (envios-borrador.ts). `tarde`: hubo una espera desde el Enter (la
     * caché, traerlo de la terminal), y lo que se haya cambiado mientras tanto se queda en la caja.
     */
    const soltarCaja = (tarde = false) => {
      const ahora = leerBorrador(clave).texto;
      const e = sacarDeLaCaja(clave, { crudo, t, desde: pag ? desdeCuando(t, dichos()) : null, archivos, imagenes: imgs });
      const antes = adjuntos;
      for (const a of antes) quitarAdjunto(clave, a.id);
      // Un comando (`/compact`) no contesta nada.
      if (!t.startsWith("/")) plegarBandeja();
      if (tarde && ahora !== crudo) escribir(ahora);
      else {
        setTexto(""); setCaret(0);
      }
      return {
        llego: () => llego(clave, e),
        // No entró (el main lo rechazó, o el celular sin red): vuelve a la caja, con lo que se haya escrito mientras tanto.
        volvio: (msg: string) => {
          agregarAdjuntos(clave, antes);
          volvio(clave, e, msg);
        },
      };
    };
    // Sin ningún proveedor conectado no hay con qué mandar: el texto queda en la caja.
    if (inicioModelo === "conectar") return setErrorCaja(tr("lider.sinConectar"));
    // El resumen de la vuelta de «Me voy a dormir»: ya cumplió.
    if (sid) cerrarEstado(sid, true);
    // Escribir es haber vuelto de «Me voy a dormir» (el aviso mismo no pasa por acá: va por la cola).
    if (l?.ausencia) void fuente.liderAusencia(l.id, null).catch(() => {});
    // Mandar con el aviso a la vista es seguir igual: en este chat no vuelve a salir.
    if (l && cambioQue) aceptarCambio(l.id);
    if (cambioCompacto.fase !== "compactando" && cambioCompacto.fase !== "reposo") dispatchCambio({ tipo: "reiniciar" });
    // Volver acá: lo que se escribe sigue desde ese mensaje.
    if (l && volver && !porSalida) {
      const viaje = soltarCaja();
      anunciarEnvio(l.id, t, caja.current);
      return rebobinarA(volver.uuid, volver.n, t, imagenes, viaje.volvio, volver.previa, viaje.llego);
    }
    // Los pedidos del tablero que siguen abiertos en este chat: el líder recibe cuáles son y decide si el mensaje contesta alguno.
    const abiertasTablero = preguntas.flatMap((p) => (typeof p.item?.id === "number" ? [p.item.id] : []));
    const conPreguntas = abiertasTablero.length ? { preguntas: abiertasTablero } : {};
    /** Lo de un chat nuevo: dónde y con qué nace. */
    const delNuevo = l ? {} : { modo: modoNuevoYa ?? modoNuevo, ...(maquinaDe ? { maquina: maquinaDe } : {}), ...(cuentaNueva && familiaDe(modelo) === "claude" && !esLocal(modelo) ? { cuenta: cuentaNueva } : {}), ...(ultracode && esClaudeOficial(modelo) ? { ultracode: true } : {}), ...(fast && admiteFast(modelo) ? { fast: true } : {}), ...carpetaDeEnvio(carpeta, carpetaAMano) };
    /**
     * A mitad de un turno: a la cola. Todo lo encolado sale junto, en un solo mensaje, en la próxima pausa (el próximo límite de
     * herramienta, sin interrumpir; sin ese canal, al terminar el turno). Al de la terminal, con lo que hace falta para traerlo.
     */
    const aLaCola = (id: string, nombre: string, tarde = false) => {
      const viaje = soltarCaja(tarde);
      // Lo elegido de otro modelo o esfuerzo no cambia el turno en curso: queda para el próximo, y se dice.
      if (app && ocupado && puedeDirecto && (pend.modelo || pend.effort)) setNota(tr("directo.pendiente"));
      cola.encolar(id, { texto: t, modelo, effort, ...conPreguntas, ...(imagenes ? { imagenes } : {}), ...(app ? {} : { modo: modoNuevoYa ?? modo, nombre }) }).then(viaje.llego, (err) => viaje.volvio(mensaje(err)));
      scroll.current = { tipo: "fondo" };
      setErrorCaja(null);
      setEnviando(false);
    };
    if (porSalida) {
      /** El texto y lo adjunto pasan de la caja a la salida; la caja queda lista para escribir. */
      const aLaSalida = (empezar?: "resumen") => {
        const ahora = leerBorrador(clave).texto;
        const listos = leerAdjuntos(clave);
        const volverA = l && volver ? { uuid: volver.uuid, n: volver.n, ...(volver.previa ? { previa: true } : {}), hasta: items.at(-1)?.key ?? null } : undefined;
        const datos: Datos = {
          sid: l?.id ?? null, modelo, effort, app, extra: { ...conPreguntas, ...delNuevo }, maquina: maquinaDe,
          ...(l ? { nombre: l.nombre, modo: modoNuevoYa ?? modo } : {}), ...(empezar ? { empezar } : {}), ...(volverA ? { volver: volverA } : {}),
        };
        anotarUso({ modelo, effort });
        if (!mandarPorSalida({ clave, desde: clave, texto: crudo.trim(), listos, datos })) return;
        for (const a of listos) quitarAdjunto(clave, a.id);
        // Lo que se haya cambiado mientras se decidía qué hacer con la caché se queda en la caja.
        if (eleccion && ahora !== crudo) escribir(ahora);
        else {
          ponerBorrador(clave, { texto: "", error: null });
          setTexto("");
          setCaret(0);
          if (sid) olvidarEnvios(sid);
        }
        plegarBandeja();
        scroll.current = { tipo: "fondo" };
        if (volverA) setVolver(null);
        if (!l) {
          // La caja baja ya; el líder creado se abre cuando terminó de bajar.
          setPartio(true);
          bajada.current = new Promise<void>((ok) => {
            bajo.current = ok;
            setTimeout(ok, quieto ? 0 : BAJAR_MS);
          });
        }
        setErrorCaja(null);
        setNota(null);
        setEnviando(false);
      };
      // La caché venció: se pregunta ahora, al tocar Enviar, no cuando terminen de subir.
      if (l && app && !ocupado && !volver && !salida.hay(clave)) {
        if (eleccion) return aLaSalida(eleccion === "resumen" ? "resumen" : undefined);
        const aplicar = ({ veredicto }: { veredicto: VeredictoCache }) => {
          if (veredicto.accion !== "preguntar") return aLaSalida(veredicto.accion === "resumen" ? "resumen" : undefined);
          setEnviando(false);
          setPreguntaCache({ veredicto, crudo, modoNuevoYa });
        };
        const decision = veredictoCache();
        if (!(decision instanceof Promise)) return aplicar(decision);
        setEnviando(true);
        return void decision.then(aplicar, (e) => {
          setEnviando(false);
          setErrorCaja(mensaje(e));
        });
      }
      return aLaSalida();
    }
    // El de la terminal: también si ya hay algo esperando (no se le adelanta a lo que está en la cola).
    if (l && (ocupado || (!app && encolados.length > 0))) return aLaCola(l.id, l.nombre, !!eleccion);
    anotarUso({ modelo, effort });
    const e: EnvioLider = { texto: t, modelo, effort, ...conPreguntas, ...(imagenes ? { imagenes } : {}), ...delNuevo };
    setEnviando(true);
    setErrorCaja(null);
    // Al elegir qué hacer con la caché, la caja pudo haber cambiado desde el Enter: eso se queda.
    ponerBorrador(clave, eleccion ? { error: null } : { texto: crudo, error: null });
    // El mensaje sale de la caja recién en `salir`; si falla antes, la caja sigue como estaba.
    let viaje: ReturnType<typeof soltarCaja> | null = null;
    const mal = (err: unknown) => {
      const msg = mensaje(err);
      setEnviando(false);
      if (viaje) return viaje.volvio(msg);
      ponerBorrador(clave, { error: msg });
      setErrorCaja(msg);
    };
    if (!l) {
      // La caja baja ya; el líder creado se abre (remonta la vista) cuando terminó de bajar.
      setPartio(true);
      const bajada = new Promise<void>((ok) => {
        bajo.current = ok;
        setTimeout(ok, quieto ? 0 : BAJAR_MS);
      });
      mandandoNuevo(() => fuente.liderNuevo(e)).then(
        (nuevo) => {
          // El turno se anota ya (el stream puede terminar antes de que la caja baje); sólo la vista espera.
          enviado(nuevo, t, 0, imagenes);
          void bajada.then(() => {
            setMaquinaNueva(null);
            setCuentaNueva(null);
            setCarpetaAMano(false);
            setOtraAbierta(false);
            ponerBorrador(clave, { texto: "", error: null });
            vaciarAdjuntos(clave);
            alCreado(nuevo, e);
          });
        },
        (err) => {
          setPartio(false);
          mal(err);
        },
      );
      return;
    }
    // `empezar: "resumen"` (caché vencida, ver `veredictoCache`): Claude abre otra conversación, así que en ésta no se anota el mensaje.
    const salir = (total: number, empezar?: "resumen") => {
      viaje = soltarCaja(true);
      const enOtra = empezar === "resumen" && familiaDe(l.modelo) === "claude";
      if (!enOtra) {
        anunciarEnvio(l.id, t, caja.current);
        enviado(l.id, t, total, imagenes);
        scroll.current = { tipo: "fondo" };
      }
      fuente.liderMandar(l.id, empezar ? { ...e, empezar } : e).then(
        (nuevo) => {
          viaje?.llego();
          setEnviando(false);
          if (nuevo) {
            enviado(nuevo, t, 0, imagenes);
            // La conversación sigue en otro líder: queda en la misma carpeta de la barra que ésta.
            alCreado(nuevo, { ...e, de: l.id });
            alAbrirLider?.(nuevo);
          } else if (empezar) setNota(tr("cache.notaResumen"));
        },
        (err) => {
          if (!enOtra) fallo(l.id);
          mal(err);
        },
      );
    };
    if (app) {
      // La caché venció y el contexto es grande: lo recordado manda; si no, el mensaje espera en la caja hasta que se elija (DialogoCache).
      if (eleccion) return salir(pag?.total ?? 0, eleccion === "resumen" ? "resumen" : undefined);
      const aplicar = ({ veredicto, total }: { veredicto: VeredictoCache; total: number }) => {
        if (veredicto.accion === "preguntar") {
          setEnviando(false);
          return setPreguntaCache({ veredicto, crudo, modoNuevoYa });
        }
        return salir(total, veredicto.accion === "resumen" ? "resumen" : undefined);
      };
      const decision = veredictoCache();
      return decision instanceof Promise ? void decision.then(aplicar, mal) : aplicar(decision);
    }
    // Abierto en una terminal: primero se lo trae (cierra ese `claude`, por su pid) y recién
    // entonces sale el mensaje, con el `--resume` de siempre. Nunca dos procesos en el transcript.
    const modoAl = modoNuevoYa ?? modo;
    fuente.liderTraer(l.id, { modelo, effort, nombre: l.nombre, modo: modoAl }).then((r) => {
      if (!r.ok) {
        // A mitad de algo (la lista todavía no lo decía): no se tocó nada, y el mensaje espera en la cola.
        if (r.motivo === "trabajando") return aLaCola(l.id, l.nombre, true);
        setEnviando(false);
        setErrorCaja(tr(NO_TRAE[r.motivo]));
        return;
      }
      setTraido(true);
      ponerModo(l.id, modoAl);
      // Lo que alcanzó a escribir la terminal antes de cerrarse ya está en el transcript.
      return fuente.liderConversacion(l.id, null, { sinImagenes: true, parcial: true }).then(
        (c) => {
          // La base se cuenta igual que lo pintado: `c` puede traer sólo la cola, con otros números.
          const { pagina } = combinarPagina(pagVista.current, c);
          if (sidActual.current === l.id) {
            lectura.current++;
            setActualizando(false);
            setPag(pagina);
          }
          salir(pagina.total);
        },
        () => salir(pag?.total ?? 0),
      );
    }, mal);
  };

  // Lo que la salida necesita del chat a la vista para mandar como manda él.
  const bajada = useRef<Promise<void> | null>(null);
  const vistaSalida = useRef<VistaDeChat | null>(null);
  vistaSalida.current = {
    ocupado,
    total: pag?.total ?? null,
    enCola: encolados.length,
    dichos,
    alCreado: (nuevo, e) => {
      if (l) return alCreado(nuevo, e);
      void (bajada.current ?? Promise.resolve()).then(() => {
        setMaquinaNueva(null);
        setCuentaNueva(null);
        setCarpetaAMano(false);
        setOtraAbierta(false);
        alCreado(nuevo, e);
      });
    },
    alAbrirLider,
    alSalir: (id, t) => {
      anunciarEnvio(id, t, caja.current);
      scroll.current = { tipo: "fondo" };
    },
    rebobinar: (v, e) => new Promise<void>((ok, mal) => rebobinarUlt.current(v.uuid, v.n, e.texto, e.imagenes, (msg) => mal(new Error(msg)), v.previa, ok, e.clave)),
  };
  useLayoutEffect(() => atender(clave, () => vistaSalida.current!), [clave]);

  /** Archivos pegados, soltados o elegidos: las imágenes se achican si hace falta; el resto lo guarda el main. Quedan en la caja. */
  const adjuntar = (fs: readonly File[]) => {
    if (!puede || !fs.length) return;
    setErrorCaja(null);
    const sumar = (ok: Parameters<typeof agregarAdjuntos>[1]) => {
      const sobran = agregarAdjuntos(clave, ok);
      if (sobran) setErrorCaja(tr("adjunto.muchas", { n: IMAGENES_MAX }));
    };
    // Cada uno se ve al instante, con su avance; el que falla queda con su Reintentar.
    const tarea = { ...tareaDeCaja(clave, maquinaDe), entregar: sumar, repetido: (nombre: string) => setNota(tr("adjunto.repetido", { nombre })) };
    void subidas.subir(clave, fs, tarea, esVentana() ? {} : { copia: { maquina: maquinaDe } });
    // En el celular no se enfoca la caja: abriría el teclado.
    if (!clip.celular) caja.current?.focus();
  };
  const clip = useAdjuntar({ alElegir: adjuntar, alAbrir: () => l && cerrarEstado(l.id) });
  // El texto pegado sigue su camino; los archivos del portapapeles, a la caja.
  const pegar = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (compactoCacheActivo) return;
    const fs = archivosDeDatos(e.clipboardData);
    if (!fs.length) {
      // Sin nada que el navegador sepa pegar (otro tipo de texto, un offer viejo): el main lee el portapapeles.
      const leer = esVentana() ? main?.portapapeles : undefined;
      if (!puede || !leer || !pegadoSinTexto(e.clipboardData)) return;
      e.preventDefault();
      const c = e.currentTarget;
      const [ini, fin] = [c.selectionStart, c.selectionEnd];
      void leer.texto().then((t) => {
        if (!t || c.readOnly) return;
        const base = c.value;
        const p = ini + t.length;
        pendiente.current = p;
        escribir(base.slice(0, ini) + t + base.slice(fin), p);
      }, (err) => setErrorCaja(mensaje(err)));
      return;
    }
    if (!e.clipboardData.types.includes("text/plain")) e.preventDefault();
    adjuntar(fs);
  };
  const conArchivos = (e: DragEvent) => puede && e.dataTransfer.types.includes("Files");
  const soltable = {
    onDragOver: (e: DragEvent) => {
      if (!conArchivos(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      if (!arrastra) setArrastra(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastra(false);
    },
    onDrop: (e: DragEvent) => {
      if (!conArchivos(e)) return;
      e.preventDefault();
      setArrastra(false);
      adjuntar(Array.from(e.dataTransfer.files));
    },
  };

  // Parar ocupa el lugar de Enviar: el segundo clic de un doble clic al mandar no puede cortar el turno recién empezado.
  const mandoConClic = useRef(-Infinity);
  const parar = () => {
    if (!l || vivo.parando || performance.now() - mandoConClic.current < 600) return;
    parando(l.id);
    void fuente.liderParar(l.id);
  };

  const elegirComando = (s: Sugerencia, ya: boolean) => {
    if (!mn || s.ajeno) return; // de otra empresa: no corre con este modelo (la fila ya dice qué hacer)
    const { texto: nuevo, caret: p } = reemplazar(texto, mn, s);
    // Enter o clic sobre un comando de la app al inicio de la caja lo ejecuta, con lo que sigue ("/plan armá X").
    if (ya && directo(s) && mn.ini === 0) return ejecutar(nuevo);
    // El foco primero: enfocar dispara onFocus, que abre el menú.
    caja.current?.focus();
    pendiente.current = p;
    escribir(nuevo, p);
    if (directo(s)) setSinMenu(true);
  };

  const tecla = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Shift+Tab rota el modo, como en Claude Code (también mientras responde).
    if (es("modo", e)) {
      e.preventDefault();
      cambiarModo(siguienteModo(modo));
      return;
    }
    if (e.nativeEvent.isComposing) return;
    if (menu.length) {
      const n = moverSel(Math.min(sel, menu.length - 1), menu.length, e.key);
      if (n !== null) {
        e.preventDefault();
        setSel(n);
        // Sólo con el teclado (el mouse ya la tiene a la vista): que no quede fuera del scroll.
        menuCmd.current?.children[n]?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        elegirComando(menu[Math.min(sel, menu.length - 1)], e.key === "Enter");
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSinMenu(true);
        return;
      }
    }
    // Con el dedo no hay Shift+Enter: Enter es un renglón más y se manda con el botón.
    if (es("enviar", e) && !esTactil()) {
      e.preventDefault();
      ejecutar(texto);
    } else if (es("salirCaja", e)) e.currentTarget.blur();
  };

  /** Desde el celular, uno que se paga aparte se pregunta antes de ponerlo: sin aceptar no cambia nada (datos/pago.ts). */
  const trasPago = (m: string, poner: () => void) => {
    const de = l?.id ?? null;
    if (!pideAntes(m, modelo)) return poner();
    void confirmarEnChat(de, m).then((si) => si && (sidActual.current ?? null) === (sid ?? null) && poner());
  };
  /** Del selector (que ya confirmó lo que había que confirmar) o de un cambio dentro del mismo motor. */
  const elegirModelo = (m: string) => trasPago(m, () => ponerElegido(m));
  const ponerElegido = (m: string) => {
    dispatchCambio({ tipo: "reiniciar" });
    const d = datosCambio(m);
    aplicarModelo(m);
    // Un salto de motor ya confirmado: un aviso chico de que ya pasó.
    if (d) setNota(tr("lider.cruceHecho", { modelo: d.modelo, motor: d.motor }));
  };
  /** Una de «Los que más usás»: modelo y esfuerzo juntos (el menú ya confirmó si cambia de motor). */
  const elegirCombinacion = (c: Combinacion) => trasPago(c.modelo, () => ponerCombinacion(c));
  const ponerCombinacion = (c: Combinacion) => {
    dispatchCambio({ tipo: "reiniciar" });
    const d = datosCambio(c.modelo);
    aplicarModelo(c.modelo, c.effort);
    if (d) setNota(tr("lider.cruceHecho", { modelo: d.modelo, motor: d.motor }));
  };
  const combinaciones = () => {
    const hay = (id: string) => MODELOS.some((m) => m.id === id && !m.sinConectar);
    const chats = [...(lideres?.values() ?? [])].flatMap((x) => {
      const m = modeloDe(x.modelo);
      return m ? [{ modelo: m, effort: effortDe(x.effort, m) ?? effortPara(m, effortsLeidos() ?? {}) }] : [];
    });
    const relleno = [MODELO_DEFAULT, ...TABLA.filter((m) => !m.anterior && !m.relleno).map((m) => m.id)].map((m) => ({ modelo: m, effort: effortPara(m, effortsLeidos() ?? {}) }));
    return masUsadas(leerUsos(), chats, relleno, (c) => hay(c.modelo) && (effortsDe(c.modelo).includes(c.effort) || !effortsDe(c.modelo).length));
  };
  /** «Compactar» del menú y del aviso. Con otro modelo elegido, compacta con el que tiene la caché y después cambia. */
  const compactarAhora = () => {
    if (!l || !app || ocupado || enviando) return;
    if (familiaDe(modelo) === familiaDe(l.modelo) && modelo !== (cacheEscrita?.modelo ?? modeloDe(l.modelo))) return compactarYCambiar();
    setErrorCaja(null);
    setNota(tr("cm.compactando"));
    fuente.liderMandar(l.id, { texto: "/compact", modelo: modeloDe(l.modelo) ?? modelo, effort }).catch((err) => {
      setNota(null);
      setErrorCaja(mensaje(err));
    });
  };
  /** De /model: si cruza de motor, pide confirmar antes de aplicar. */
  const pedirModelo = (m: string) => {
    // Otro motor con un turno en curso: sigue como siempre (se confirma con el líder en reposo).
    if (enTurno && datosCambio(m)) return setErrorCaja(tr("lider.cruceEnTurno"));
    if (datosCambio(m)) {
      setErrorCaja(null);
      setCruce(m);
      return;
    }
    trasPago(m, () => {
      dispatchCambio({ tipo: "reiniciar" });
      aplicarModelo(m);
    });
  };
  /** `mandar: false`: la selección va en el mismo mensaje (el `/compact` de compactar), no aparte por la cola. */
  const aplicarModelo = (m: string, ef?: string, mandar = true) => {
    tocado.current = true;
    // Cada modelo tiene sus niveles: si el esfuerzo de ahora no existe en el nuevo, pasa al que le toca a ese modelo.
    const e = ef && effortsDe(m).includes(ef) ? ef : reajustarEffort(m, effort, effortsLeidos() ?? {});
    marcarElegida({ modelo: m, effort: e });
    if (!mandar) elegidaAca.current = false;
    setModelo(m);
    setEffort(e);
  };
  const compactarYCambiar = () => {
    if (!l || !app || !soportaCompactar(l.modelo) || cambioCompacto.fase === "compactando") return;
    // El que tiene la caché: compactar con el nuevo sería releer todo dos veces.
    const vigente = cacheEscrita?.modelo ?? modeloDe(l.modelo) ?? l.modelo ?? MODELO_DEFAULT;
    const effortVigente = effortDe(cacheEscrita?.effort ?? l.effort, vigente) ?? l.effort ?? "";
    const destino = { modelo, effort };
    compactoBase.current = {
      fines: vivo.fines,
      compactos: vivo.avisos.filter((a) => a.clase === "compacto").length,
    };
    dispatchCambio({ tipo: "iniciar", destino });
    // Vuelve la selección al modelo vigente para mandar `/compact` con lo que corre ahora.
    aplicarModelo(vigente, effortVigente || undefined, false);
    const idDestino = l.id;
    fuente.liderMandar(idDestino, { texto: "/compact", modelo: vigente, effort: effortVigente }).then(
      () => sidActual.current === idDestino && enviadoCompactar(idDestino),
      (e) => sidActual.current === idDestino && dispatchCambio({ tipo: "fallo", motivo: mensaje(e) }),
    );
  };
  /**
   * El `/compact` ya entró. Lo que cerró mientras se mandaba no es la compactación: con otro modelo, el main relanza el proceso
   * (`desfasado`) y la salida del viejo suma un cierre (`salio`). La base pasa a contar desde acá (`enCurso` ya lo tiene: el evento
   * llega antes que la respuesta de `liderMandar`).
   */
  const enviadoCompactar = (id: string) => {
    compactoBase.current = { ...compactoBase.current, fines: enCurso(id).fines };
    dispatchCambio({ tipo: "enviado" });
  };
  useEffect(() => {
    if (!debeEsperarInicio(cambioCompacto)) return;
    const t = setTimeout(() => dispatchCambio({ tipo: "vencio" }), ESPERA_COMPACTAR_S * 1000);
    return () => clearTimeout(t);
  }, [cambioCompacto]);
  useEffect(() => {
    if (cambioCompacto.fase === "compactando") latir();
  }, [cambioCompacto.fase]);
  const compactosVivos = vivo.avisos.filter((a) => a.clase === "compacto").length;
  useEffect(() => {
    if (cambioCompacto.fase !== "compactando") return;
    const ultimoError = [...vivo.avisos].reverse().find((a) => a.clase === "error" || a.clase === "salio");
    const errorTexto = ultimoError ? textoAviso(ultimoError).texto : null;
    const ev = evaluarProgreso(cambioCompacto, {
      compactandoAhora,
      fines: vivo.fines,
      finesBase: compactoBase.current.fines,
      compactos: compactosVivos,
      compactosBase: compactoBase.current.compactos,
      finEstado: vivo.fin?.estado ?? null,
      errorTexto,
    });
    if (!ev) return;
    if (ev.tipo === "compacto") {
      aplicarModelo(cambioCompacto.destino.modelo, cambioCompacto.destino.effort);
      dispatchCambio(ev);
      return;
    }
    if (ev.tipo === "fallo" && !ev.motivo) {
      dispatchCambio({
        tipo: "fallo",
        motivo: tr(vivo.fin?.estado === "parado" ? "aviso.compactarDetenido" : "aviso.compactarVencido"),
      });
      return;
    }
    dispatchCambio(ev);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cambioCompacto, compactandoAhora, vivo.fines, compactosVivos, vivo.fin?.estado, vivo.avisos]);
  // Si compactó desde caché vencida: apenas vuelve el modelo destino y el líder queda libre, sale el mensaje esperando;
  // si falló o venció, restaura el modelo elegido y deja el mensaje en la caja sin perder nada.
  useEffect(() => {
    if (!compactoCache) return;
    if (cambioCompacto.fase === "reposo") {
      setCompactoCache(null);
      return;
    }
    if ((cambioCompacto.fase === "error" || cambioCompacto.fase === "vencido") && !compactoCache.restaurado) {
      aplicarModelo(compactoCache.destino.modelo, compactoCache.destino.effort);
      setCompactoCache((prev) => (prev ? { ...prev, restaurado: true } : null));
      return;
    }
    if (cambioCompacto.fase === "hecho" && !ocupado && modelo === compactoCache.destino.modelo) {
      const pend = compactoCache;
      setCompactoCache(null);
      dispatchCambio({ tipo: "reiniciar" });
      if (leerBorrador(clave).texto === pend.crudo) enviar(pend.crudo, pend.modoNuevoYa, "seguir");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compactoCache, cambioCompacto, ocupado, modelo]);
  /** Ultracode o Fast: en un líder de la app se aplican ya (el main lo comprueba con Claude Code y, si lo rechaza, devuelve el motivo); en uno nuevo quedan para su arranque. */
  const elegirExtra = async (cual: "ultracode" | "fast", v: boolean): Promise<ResultadoExtras> => {
    if (l && app) {
      const r = await fuente.liderExtras(l.id, { [cual]: v });
      if (!r.ok) return r;
    }
    (cual === "ultracode" ? setUltracode : setFast)(v);
    return { ok: true };
  };
  const elegirEffort = (x: string) => {
    tocado.current = true;
    marcarElegida({ modelo, effort: x });
    setEffort(x);
    recordarEffort(modelo, x);
  };

  const cache = useMemo(
    () => (l && l.cache_vence !== null && !l.subagentes && cacheAplica(l.modelo) ? pintorCache(`lider:${l.id}:${l.cache_vence}`, l.cache_vence, l.cache_ttl_s, false) : null),
    [l],
  );
  const cacheSinTtl = !cache && Boolean(l && !l.caido && !l.subagentes && l.actividad > 0 && cacheSinTtlDe(l.modelo));

  // «No conversation found»: la conversación está con otra cuenta de Claude. Se cambia la cuenta de este líder (no la preferida) y se retoma.
  const retomar = (conCuenta?: string) => {
    if (!l || retomando) return;
    setRetomando(true);
    setErrorCaja(null);
    const cambio = conCuenta ? fuente.liderCuenta(l.id, conCuenta === "claude" ? "" : conCuenta) : Promise.resolve();
    cambio.then(() => fuente.liderRetomar(l.id, { modelo, effort, nombre: l.nombre })).then(
      (r) => {
        setNoRetoma(r.ok ? null : r.motivo);
        // Si salió bien queda "retomando" hasta que la lista lo traiga como líder de la app.
        if (!r.ok) setRetomando(false);
      },
      (e) => {
        setRetomando(false);
        setErrorCaja(mensaje(e));
      },
    );
  };
  // Abierto en otro lado se puede reintentar (cerrándolo allá); sin conversación o sin carpeta, no.
  const sinVuelta = noRetoma !== null && noRetoma !== "abierto";
  const tokensAviso = useMemo(
    () =>
      tokensParaAviso({
        pagUsage: pag?.usage,
        vivoUsage: vivoCtx.usage,
        compactada: Boolean(pag?.compactada || compactosVivos > 0),
        mensajes: pag?.mensajes,
      }),
    [pag?.usage, pag?.compactada, pag?.mensajes, vivoCtx.usage, compactosVivos],
  );
  // Con qué quedó escrita la caché: el último pedido contestado, no `l.modelo` (con el proceso vivo, elegir otro modelo ya lo cambia ahí).
  const cacheEscrita = useMemo<CacheDe | null>(() => {
    if (!l) return null;
    const ult = mensajes.findLast((m) => m.rol === "assistant" && m.modelo && m.modelo !== "<synthetic>" && !m.error)?.modelo ?? pag?.cacheDe?.modelo ?? l.modelo;
    const id = modeloDe(ult);
    return id ? { modelo: id, effort: pag?.cacheDe?.effort ?? null } : null;
  }, [l, mensajes, pag?.cacheDe]);
  const [, repintarCambio] = useReducer((n: number) => n + 1, 0);
  const cambioQue =
    l && puede && cambioCompacto.fase === "reposo" && familiaDe(modelo) === familiaDe(cacheEscrita?.modelo) && !cambioAceptado(l.id)
      ? queCambia({ antes: cacheEscrita, modelo, effort, tokens: tokensAviso, vence: l.cache_vence, ahora: Date.now() / 1000 })
      : null;
  const aviso = useMemo(
    () => (cambioQue && l ? pintorAviso(l.cache_vence ?? 0, modelo, tokensAviso, cambioQue === "esfuerzo" ? "esfuerzo" : ocupado ? "ya" : "modelo") : null),
    [cambioQue, l, modelo, tokensAviso, ocupado],
  );
  const opcionCache = useMemo(
    () =>
      preguntaCache
        ? opcionCompactarCache({
            modeloLider: l?.modelo ?? modelo,
            modeloDestino: modelo,
            modelos: TABLA,
            excluir: configModelos.excluir,
            effortsPermitidos: configModelos.permitidos,
            tokens: preguntaCache.veredicto.tokensSeguir,
            claudeConectado: TABLA.some((m) => m.empresa === "anthropic" && !m.sinConectar),
            agyConectado: TABLA.some((m) => m.empresa === "google" && !m.sinConectar),
            ventanas: vivoCtx.ventanas,
          })
        : null,
    [preguntaCache, l?.modelo, modelo, tablaModelos, configModelos, vivoCtx.ventanas],
  );

  // El turno que falló queda en la conversación, con su error; lo que hace ahora, en la escena y el techo de la caja.
  const actividad = errorEnTarjeta ? <HaceChat sid={sid} piensa={piensa} modelo={modeloDe(l?.modelo) ?? modelo} effort={effortsDe(l?.modelo ?? modelo).length ? (l?.effort ?? effort) : null} error={<Avisos avisos={avisos.filter(cuentaFallo)} {...propsAvisos} />} /> : null;
  const sinDetalle = ocupado && !pasando && !errorEnTarjeta && !l?.caido && (app ? !vivo.ind.hace : compacta === null);
  const desdePedido = useMemo(() => sinDetalle ? items.findLast((x) => x.tipo === "yo")?.ts : null, [sinDetalle, items]);
  const compoRef = useRef<HTMLDivElement>(null);
  useCajaSuave(compoRef, `${sid}:${puede}`);
  const sinAlto = useSinAlto(compoRef, `${sid}:${puede}`);
  const plegarBandeja = usePlegarAlContestar(compoRef, preguntas.map((p) => p.clave));
  const casaLogo = useMemo(
    () => ({
      get current() {
        return compoRef.current?.querySelector<HTMLElement>(".caja .marca-modelo .mm-logo") ?? null;
      },
    }),
    [],
  );
  const corridasTecho = conCabecera ? corridas : SIN_CORRIDAS;
  const fondoEscena = useMemo(() => (l && !l.caido ? tareasDeFondo(mensajes) : []), [l, mensajes]);
  const tandaEscena = useMemo(() => tandaDeWorkers(corridasTecho, Math.floor(Date.now() / 1000)), [corridasTecho]);
  const turnoUltimo = useMemo(() => ultimoTurnoDe(mensajes), [mensajes]);
  // La prensa de la compactación: un líder de la app dice en su stream cómo terminó; uno de terminal, con su conteo, sólo que terminó.
  const compactaciones = !app && pag ? vivoCtx.compactaciones : null;
  const resultadoCompacta = useMemo(() => (app ? (vivo.compactado ?? null) : compactaciones === null ? null : { n: compactaciones, ok: true, antes: null, despues: null }), [app, vivo.compactado, compactaciones]);
  const prensa = usePrensa(!!l && !l.caido && compactandoAhora, app ? (resultadoCompacta ?? SIN_COMPACTAR) : resultadoCompacta, sid);
  const prensando = prensa.fase !== "logo";
  const trabajaVivo = app && ocupado && !pasando && !compactandoAhora && !errorEnTarjeta && !l?.caido;
  const esperaPaso = trabajaVivo && vivo.ind.hace?.que === "herramienta" ? vivo.ind.hace : null;
  const comandoPaso = esperaPaso?.nombre === "Bash" ? (comandoCrudo(sid) ?? esperaPaso.detalle ?? null) : null;
  const techoEscena = useMemo(
    () =>
      armarTecho({
        paso: trabajaVivo ? { herramienta: esperaPaso?.nombre ?? null, comando: comandoPaso } : null,
        paralelas: trabajaVivo ? paralelasDelTurno(sid) : undefined,
        corridas: corridasTecho,
        tanda: tandaEscena,
        fondo: fondoEscena,
      }),
    [trabajaVivo, esperaPaso?.nombre, comandoPaso, sid, vivo.tanda, vivo.turno, corridasTecho, tandaEscena, fondoEscena],
  );
  const conTarjetaPermiso = vivo.pide.some((p) => !p.preguntas?.length);
  const mostrarEscenaPregunta = Boolean(!CAPTURA_ESCENA && !SIN_ESCENA && app && l && !l.caido && !remota && !pasando && !compactandoAhora && !errorEnTarjeta && !conTarjetaPermiso);
  const finTurnoMs = vivo.finMs ?? (turnoUltimo.huboRespuesta ? (turnoUltimo.ultimoTs ?? l?.espera?.desde ?? null) : null);
  const datosTrabajando = useMemo(() => {
    if (CAPTURA_ESCENA || SIN_ESCENA || !app || !l || l.caido || remota || pasando || (errorEnTarjeta && !prensando)) return null;
    // Compactando, la escena es la prensa: su título cuenta en qué está y, al terminar, cómo le fue.
    if (prensando) return escenaDeCompactar(prensa, (vivo.desde ?? desdePedido ?? Math.floor(Date.now() / 1000)) * 1000);
    if (compactandoAhora) return null;
    const enMarcha = ocupado;
    const desdeMs = enMarcha ? ((vivo.desde ?? desdePedido ?? Math.floor(Date.now() / 1000)) * 1000) : null;
    return armarTrabajando({
      ahora: Date.now(),
      desde: desdeMs,
      fin: enMarcha ? null : finTurnoMs,
      hace: enMarcha ? vivo.ind.hace : null,
      memoria: vivo.trabajo,
      pasos: turnoUltimo.pasos,
      pedido: vivo.pide[0] ?? null,
      techo: techoEscena,
      corridas: corridasTecho,
      pensando: piensa ? vivo.pensando : null,
      espera: l.espera ?? null,
      sigueSolo: l.sigueSolo ?? null,
      fondo: fondoEscena,
      cola: encolados.length + camino.length,
      ultimoTexto: turnoUltimo.ultimoTexto || null,
      tuvoError: vivo.fin?.estado === "error" || turnoUltimo.tuvoError,
      tuvoParado: vivo.fin?.estado === "parado",
      conTarjetaPregunta: conTarjetaPermiso,
      hayPreguntas: mostrarEscenaPregunta && preguntas.length > 0,
      preguntaClave: preguntas[0]?.clave ?? null,
      preguntaTexto: preguntas[0]?.pregunta ?? null,
    });
  }, [
    app,
    l,
    remota,
    pasando,
    compactandoAhora,
    prensando,
    prensa.fase,
    prensa.cierre,
    errorEnTarjeta,
    ocupado,
    vivo.desde,
    desdePedido,
    finTurnoMs,
    vivo.ind.hace,
    vivo.trabajo,
    vivo.pide,
    vivo.pensando,
    vivo.fin?.estado,
    turnoUltimo,
    techoEscena,
    corridasTecho,
    piensa,
    fondoEscena,
    encolados.length,
    camino.length,
    conTarjetaPermiso,
    mostrarEscenaPregunta,
    preguntas,
  ]);
  // Con la franja arriba, los ayudantes no se repiten junto a la caja.
  const datosAbajo = useMemo(() => (conFranja && datosTrabajando ? soloDelLider(datosTrabajando) : datosTrabajando), [conFranja, datosTrabajando]);
  // Lo que la escena escucha además del turno: si llega algo, a qué ritmo y si la persona está escribiendo o hablando.
  const faseDictado = useSyncExternalStore(escucharFases, () => faseDe(clave));
  const hablando = faseDictado === "grabando";
  const dictando = faseDictado === "pidiendo" || faseDictado === "grabando" || faseDictado === "transcribiendo";
  const escribiendoYo = (texto.trim() !== "" && !texto.trimStart().startsWith("/")) || adjuntos.length > 0;
  const cajaOcupadaCelular = angosto && (escribiendoYo || dictando);
  const comoHabla = !puede ? null : hablando ? "habla" : faseDictado === "transcribiendo" ? "pasa" : escribiendoYo ? "escribe" : null;
  const canalMio = canalDe({ ocupado, ajeno, directo: puedeDirecto });
  const senales = useMemo(
    (): Senales => ({ novedad: vivo.ind.hace?.que === "compactando" ? 0 : vivo.novedad, ritmo: vivo.ritmo, escucha: comoHabla ? { como: comoHabla, canal: canalMio, trabada: !!errorCola } : null }),
    [vivo.ind.hace?.que, vivo.novedad, vivo.ritmo, comoHabla, canalMio, errorCola],
  );
  // Si el chat se vio quieto antes de que apareciera la escena, el logo vuela desde la caja; si ya estaba trabajando o terminado al entrar, aparece de una.
  const vioQuieto = useRef<string | null>(null);
  if (sid && pag !== null && !ocupado && !datosTrabajando) vioQuieto.current = sid;
  const deEntrada = vioQuieto.current !== sid;
  const [detalleEscena, setDetalleEscena] = useState(false);
  useEffect(() => {
    setDetalleEscena(false);
  }, [sid, ocupado]);
  const escenaTrabajando = Boolean(datosTrabajando && esTrabajando(datosTrabajando.estado));
  const escenaSigue = Boolean(datosTrabajando && datosTrabajando.estado === "sigue");
  const puedeDetalleEscena = escenaTrabajando && techoEscena.workers.length === 0 && techoEscena.fondo.length === 0;

  const alMedio = !l && !items.length && !partio && !enSalida.length;
  // La cabecera de la vista ya lleva el anillo de contexto y el «⚡» de este líder (flujo/ResumenLiderCab): acá no se repiten.
  // Sin cabecera (un líder nuevo, el analista de Ramas) siguen en la caja y en la línea.
  const enCabecera = conCabecera && !!l;

  const ctx = useCuentaContexto(sid, modelo);
  const conAlgo = !!texto.trim() || adjuntos.length > 0 || enCamino;
  // Una cuenta de Claude que no es la que usan los chats nuevos se lee escrita arriba del texto.
  const otraCuenta = (() => {
    const cs = cuentasDeClaude(listaCuentas);
    const id = l ? (l.cuenta ?? "claude") : cuentaNueva;
    if (!cs.length || !id || maquinaDe || familiaDe(modelo) !== "claude" || esLocal(modelo) || id === (cs.find((c) => c.preferida) ?? cs[0]).id) return null;
    return nombreCuentaClaude(listaCuentas, id);
  })();

  /** «Seguir en un chat limpio»: lo escrito sin mandar pasa solo a la caja del nuevo. */
  const seguirLimpio = async () => {
    if (!l) return;
    const nuevo = await fuente.liderLimpio(l.id);
    pasarBorrador(clave, `lider:${nuevo}`);
    escribir("");
    alCreado(nuevo, { texto: "", modelo, effort, de: l.id });
    alAbrirLider?.(nuevo);
  };

  /** Lo que espera a la persona, para la hoja del celular: permisos y planes (las preguntas viven en «Te necesita» salvo sin escena). */
  const pedidosHoja = (enHoja: (clave: string) => ReactNode): PedidoHoja[] => [
    ...vivo.pide
      .filter((p) => !p.preguntas?.length)
      .map((p) => {
        const llamada = llamadaDe(p.tool_use_id, mensajes);
        const c = permisoClaro(p, llamada);
        // Sin descripción, el primer renglón de lo que corre: la píldora tiene que alcanzar para saber qué se pide.
        const que = tr(c.titulo, { herramienta: p.herramienta });
        const titulo = p.herramienta === "ExitPlanMode" ? tr(trasRevision ? "plan.tituloRevisado" : "plan.titulo") : c.para || (c.corre ? `${que}: ${c.corre.split("\n")[0]}` : que);
        return { clave: p.id, titulo, nodo: <PedidoPermiso sid={sid} p={p} revisado={trasRevision} llamada={llamada} /> };
      }),
    ...(mostrarEscenaPregunta ? [] : preguntas.map((q) => ({ clave: q.clave, titulo: enPlano(q.pregunta), nodo: enHoja(q.clave) }))),
  ];
  const vista = (piePreguntas: ReactNode, enHoja: (clave: string) => ReactNode, salto = false, preguntaPanel: PreguntaEscena | null = null) => (
    <>
      {/* El nombre, el modelo y el esfuerzo ya van en la cabecera; acá sólo lo que cambia (caché, subagentes o si cayó). Un líder nuevo no tiene nada. */}
      {l ? (
        <div className="lider-linea" data-desliza>
          {enCabecera ? null : !ocupado && cache ? (
            <Reloj pintor={cache} className="cache" />
          ) : !ocupado && cacheSinTtl ? (
            <CacheSinTtl modelo={l.modelo} />
          ) : null}
          {l.subagentes ? <ChipSubagentes n={l.subagentes} clave={l.id} /> : null}
          {l.caido ? <Tooltip texto={l.motivo && textoMain(l.motivo)}><span tabIndex={l.motivo ? 0 : undefined} className={l.caido === "murio" ? "c-fallo" : "tenue"}>{tr(l.caido === "murio" ? "estado.fallo" : "lider.cerrado")}</span></Tooltip> : null}
        </div>
      ) : null}
      <div
        className="conv-zona"
        ref={zona}
        data-vacia={!l && !items.length && !enSalida.length ? "" : undefined}
        onWheel={() => soltarScroll(clave)}
        onPointerDown={() => soltarScroll(clave)}
        onKeyDown={() => soltarScroll(clave)}
        onScroll={(e) => {
          if (sid && pag) anotarScroll(clave, e.currentTarget);
          if (e.currentTarget.scrollTop < MARGEN_PAGINA) anterior();
        }}
        {...soltable}
      >
        <div className="conv" ref={conv} data-desliza onPointerOver={sobreMensaje} onPointerLeave={sobreMensaje} onClick={tocarMensaje}>
          {pag && pag.desde > 0 ? <div className="conv-mas">{tr("vista.anteriores")}</div> : null}
          {sid && !pag && !error && !items.length ? <Leyendo /> : null}
          <GastoSubagentesCtx.Provider value={ctxGasto}>
            <SostenerLectura.Provider value={sostener}>
            <MaquinaDelChat.Provider value={l?.maquina ?? (sid && sid.includes(":") ? sid.slice(0, sid.indexOf(":")) : null)}>
              <CarpetaDelChat.Provider value={l?.cwd ?? null}>
              <SidDelChat.Provider value={sid ?? null}>
                <Mensajes
                  items={items}
                  llegan={llegan}
                  registro={registro}
                  ultimoTurno={ultimoTurno}
                  ultimoLimite={ultimoLimite}
                  alSeguir={l && !ocupado ? abrirSeguir : undefined}
                  app={app}
                  ocupado={ocupado}
                  pasando={pasando}
                  fin={app && !ocupado ? vivo.fin : null}
                  razon={app && piensa}
                  relevo={relevo}
                  sigue={sigue}
                  nombre={l?.nombre}
                  alAbrirLider={alAbrirLider}
                  alAbrirHilo={alAbrirHilo}
                  integrar={integrar}
                  acciones={acciones}
                  editar={editar}
                  guardar={guardarArchivo}
                  sid={sid}
                  puntos={puntos}
                  alVolverPunto={alVolverPunto}
                />
              </SidDelChat.Provider>
              </CarpetaDelChat.Provider>
            </MaquinaDelChat.Provider>
            </SostenerLectura.Provider>
          </GastoSubagentesCtx.Provider>
          {volver ? (
            <div className="am-volvio">
              <span>{tr("acciones.volvio")}</span>
              <button type="button" onClick={() => setVolver(null)}>
                {tr("acciones.deshacer")}
              </button>
            </div>
          ) : null}
          <EnSalida clave={clave} lista={enSalida} dichos={dichos} conversacion={conversados} ocupado={ocupado} />
          {!l && !items.length && !enSalida.length ? (
            <div className="conv-vacia" data-ido={partio ? "" : undefined}>
              {tr("lider.vacio")}
            </div>
          ) : null}
          {l?.sigueEn ? <Sigue nombre={lideres?.get(l.sigueEn.sid)?.nombre ?? null} alAbrir={alAbrirLider && lideres?.has(l.sigueEn.sid) ? () => alAbrirLider(l.sigueEn!.sid) : null} /> : null}
          <PreguntasEnLugar lugar="final" />
          <Avisos avisos={errorEnTarjeta ? avisos.filter((a) => !cuentaFallo(a)) : avisos} {...propsAvisos} />
          {errorEnTarjeta ? actividad : null}
          {actualizando && pag ? (
            <div className="conv-actualizando" role="status">
              {tr("vista.actualizando")}
            </div>
          ) : null}
          {error ? (
            <div className="lista-aviso" data-error="" role="alert">
              {error}
            </div>
          ) : null}
        </div>
      </div>

      {conCabecera && sid ? <Rayitas key={sid} sid={sid} clave={clave} zona={zona} datos={datosRayitas} desde={pag ? pag.desde : null} cola={pag?.parcial ? (pag.colaInicio ?? 0) : null} alPedirCola={colaVista} alIr={irAMensaje} enHoja={enHoja} /> : null}
      <motion.div
        className="caja-zona"
        data-preguntas={preguntas.length > 0 || undefined}
        data-salto={salto || undefined}
        data-desliza
        layout={l ? false : "position"}
        // Sólo el viaje del medio al pie: lo que crece al escribir lo desliza `useCajaSuave`, y los dos juntos la hacían saltar.
        layoutDependency={alMedio}
        transition={quieto ? { duration: 0 } : BAJAR}
        onLayoutAnimationComplete={() => bajo.current?.()}
        {...soltable}
      >
        {app && sid ? <RevisionVista sid={sid} zona={zona} pides={vivo.pide.map((p) => p.id)} /> : null}
        {app && sid ? <TarjetaDebate sid={sid} zona={zona} /> : null}
        {app && sid && angosto ? <PedidosCelular key={sid} sid={sid} maquina={l?.maquina} pedidos={pedidosHoja(enHoja)} /> : app && sid ? vivo.pide.filter((p) => !p.preguntas?.length).map((p) => <PedidoPermiso key={p.id} sid={sid} p={p} revisado={trasRevision} />) : null}
        {sid ? <TarjetasSudo sid={sid} /> : null}
        {piePreguntas}
        {remota ? (
          <div className="caja-ajeno" data-celular="">
            <span>{tr("lider.celularSolo")}</span>
            {/* Abre el selector de modelo: mientras abre el chat nuevo no se puede tocar dos veces, y si falla lo dice ahí. */}
            <button type="button" className="btn2" data-seguir-aca aria-haspopup="dialog" onClick={abrirSeguir}>
              {tr("lider.seguirAca")}
            </button>
          </div>
        ) : null}
        {ajeno ? (
          <div className="caja-ajeno" data-espera={enEspera ? "" : undefined}>
            <span>{tr(enEspera ? "lider.ajenoEspera" : ocupado ? "lider.ajenoOcupado" : "lider.ajenoNota")}</span>
            {enEspera && ocupado ? (
              // Lo de siempre es esperar; cortarlo es la salida de emergencia.
              <button type="button" className="btn2" data-cortar-lider onClick={() => cola.ya(l.id, true)}>
                {tr("lider.ajenoCortarYa")}
              </button>
            ) : ventana && l.pid ? (
              <button type="button" className="btn2" data-ir-lider onClick={() => void fuente.liderIr(l.pid!).then((ok) => ok || setVentana(false))}>
                {tr("lider.ir")}
              </button>
            ) : null}
          </div>
        ) : null}
        {l && conCabecera ? <EstadoChat key={l.id} l={l} corridas={corridas} refs={refsChat} pide={vivo.pide} alAbrirHilo={alAbrirHilo} alAvisar={(x) => cola.encolar(l.id, { texto: x, modelo, effort })} /> : null}
        {puede && !l ? (
          <div className="caja-carpeta" data-carpeta data-guia="carpeta-auto">
            <span>{tr("cm.empezarEn")}</span>
            <Selector
              etiqueta={tr("lider.carpeta")}
              opciones={opcionesCarpeta}
              valor={otraAbierta ? OTRA : opcionCarpeta}
              textoBoton={!otraAbierta && opcionCarpeta === AUTO ? tr("cm.carpetaAuto") : undefined}
              alElegir={eligioCarpeta}
              disabled={enviando}
              enteras
              buscar={tr("lider.carpetaBuscar")}
              abierto={capturaBuscar}
              busquedaInicial={capturaBuscar ? (MODO.variante === "buscar-nada" ? "zzz" : "trama") : undefined}
            />
            {hayVarias(maquinas) ? (
              <>
                <span>{tr("cm.desde")}</span>
                <Selector
                  data-guia="maquina"
                  etiqueta={tr("maquina.elegir")}
                  opciones={opcionesConIcono(maquinas)}
                  valor={maquinaNueva ?? maquinas.esta.id}
                  alElegir={setMaquinaNueva}
                  disabled={enviando}
                  abierto={MODO.captura?.startsWith("maquinas-selector")}
                />
              </>
            ) : null}
            {otraAbierta ? (
              <div className="caja-ruta">
                <label className="oculto" htmlFor={idCarpeta}>
                  {tr("lider.carpetaRuta")}
                </label>
                <input
                  id={idCarpeta}
                  type="text"
                  value={carpeta}
                  readOnly={enviando}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder={tr("lider.carpetaPh")}
                  onChange={(e) => setCarpeta(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      caja.current?.focus();
                    }
                  }}
                />
                {main?.carpeta && esVentana() ? (
                  <button type="button" className="btn2" disabled={enviando} onClick={elegirCarpeta}>
                    {tr("lider.carpetaElegir")}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        <CupoDelChat
          key={clave}
          lider={l}
          modelo={modelo}
          uso={uso}
          cupos={cupos}
          opciones={modelos}
          ocupado={ocupado}
          hayBorrador={!!texto.trim() || adjuntos.length > 0}
          seguirAbierto={seguirCon}
          abrirSeguir={abrirSeguir}
          cerrarSeguir={() => {
            setSeguirCon(false);
            caja.current?.focus();
          }}
          alElegirModelo={() => setSenalModelo((n) => n + 1)}
          alSeguir={async (elegido, conBorrador) => {
            if (!l) return;
            const e = { texto: "", modelo: elegido, effort: effortPara(elegido, effortsLeidos() ?? {}), de: l.id };
            const nuevo = await fuente.liderSeguirCon(l.id, { modelo: e.modelo, effort: e.effort });
            if (conBorrador) {
              const destino = `lider:${nuevo}`;
              ponerBorrador(destino, { texto: leerBorrador(clave).texto });
              agregarAdjuntos(destino, leerAdjuntos(clave));
            }
            setSeguirCon(false);
            alCreado(nuevo, e);
            alAbrirLider?.(nuevo);
          }}
          esEnvio={(crudo) => {
            if (cajaSoloLectura || (!crudo.trim() && !adjuntos.length && !enCamino)) return false;
            const a = parsearComando(crudo, MODELOS, effortsDe(modelo), listaEstilos, modelo);
            return a.tipo === "texto" || (a.tipo === "modo" && !!a.resto);
          }}
        >
        {(cuposCaja, frenarEnvio) => <div className="compo" ref={compoRef}>
        {/* Un solo bloque: lo que hace, lo que corre, lo que espera para salir y la caja. Sin nada de lo primero queda la caja sola. */}
        {CAPTURA_ESCENA && sid ? (
          <TrabajaMuestra sid={sid} escucha={senales.escucha} />
        ) : datosTrabajando ? (
          /* La escena está fuera de la conversación: sin esto, la imagen de un chat de otra máquina se buscaba en ésta. */
          <MaquinaDelChat.Provider value={l?.maquina ?? (sid && sid.includes(":") ? sid.slice(0, sid.indexOf(":")) : null)}>
          <CarpetaDelChat.Provider value={l?.cwd ?? null}>
          <SidDelChat.Provider value={sid || null}>
          <LogoTrabaja
            key={sid}
            datos={datosAbajo}
            prensa={prensando ? prensa : null}
            senales={senales}
            modelo={modeloDe(l?.modelo) ?? modelo}
            casa={casaLogo}
            deEntrada={deEntrada}
            preguntaPanel={preguntaPanel}
            cajaOcupada={cajaOcupadaCelular}
            alDetalle={puedeDetalleEscena ? () => setDetalleEscena((v) => !v) : undefined}
            detalleAbierto={detalleEscena}
            recogida={mcpAbierto}
            sinAlto={sinAlto && !angosto}
            alAbrirWorker={alAbrirHilo}
            repetir={<BotonRepeticion pasos={turnoUltimo.pasos} respuesta={turnoUltimo.ultimoTexto} modelo={mensajes.findLast((m) => m.rol === "assistant" && m.modelo)?.modelo ?? modeloDe(l?.modelo) ?? modelo} />}
          />
          </SidDelChat.Provider>
          </CarpetaDelChat.Provider>
          </MaquinaDelChat.Provider>
        ) : null}
        <Techo
          key={l?.id ?? "nuevo"}
          sid={sid}
          app={app}
          l={l}
          corridas={corridasTecho}
          sinWorkers={conFranja}
          mensajes={mensajes}
          prensa={prensando && !datosTrabajando ? prensa : null}
          paso={errorEnTarjeta || (preguntaVisible && !pasando && vivo.ind.hace?.que !== "compactando") ? null : pasando ? "pasando" : sinDetalle ? { desde: vivo.desde ?? desdePedido ?? null } : app && sid ? "vivo" : compacta !== null ? { compacta } : null}
          modelo={modeloDe(l?.modelo) ?? modelo}
          effort={effortsDe(l?.modelo ?? modelo).length ? (l?.effort ?? effort) : null}
          piensa={piensa}
          alParar={app && ocupado ? parar : null}
          alAbrirHilo={alAbrirHilo}
          escena={CAPTURA_ESCENA || escenaTrabajando}
          escenaSigue={escenaSigue}
          detalleAbierto={detalleEscena && puedeDetalleEscena}
        />
        {l && (puede || !remota) ? <Bandeja key={`cola-${l.id}`} sid={l.id} dentro ajeno={ajeno} directo={puedeDirecto} ocupado={ocupado} ind={vivo.ind} parando={vivo.parando} alParar={app ? parar : null} alAbrirHilo={alAbrirHilo} integrar={integrar} alError={setError} /> : null}
        {puede ? (
          <div className="caja pozo" data-arrastra={arrastra ? "" : undefined}>
            {clip.menu}
            {(modo !== MODO_DEFAULT && !modoFijo) || otraCuenta ? (
              <div className="caja-avisos" role="group" aria-label={tr("cm.avisos")}>
                {modo !== MODO_DEFAULT && !modoFijo ? (
                  <span data-aviso="permiso" data-modo={modo}>
                    <IconoModo modo={modo} />
                    <b>{tr(ASPECTO[modo].clave)}</b>
                    {modo === "plan" && !angosto ? tr("cm.planQue") : null}
                    <button type="button" className="cm-vinc" onMouseDown={(e) => e.preventDefault()} onClick={() => cambiarModo(MODO_DEFAULT)}>
                      {angosto ? tr("cm.volver") : tr("cm.volverA", { modo: tr(ASPECTO[MODO_DEFAULT].clave) })}
                    </button>
                  </span>
                ) : null}
                {otraCuenta ? (
                  <span data-aviso="cuenta">
                    <CircleUserRound size={15} strokeWidth={2} aria-hidden="true" />
                    {tr("cm.otraCuenta", { cuenta: otraCuenta })}
                  </span>
                ) : null}
              </div>
            ) : null}
            {menu.length ? (
              <div className="menu-cmd" ref={menuCmd} role="listbox" aria-label={tr("comando.menu")}>
                {menu.map((s, k) => (
                  <button
                    key={s.valor ?? s.nombre}
                    type="button"
                    role="option"
                    aria-selected={k === sel}
                    aria-disabled={s.ajeno ? true : undefined}
                    aria-current={s.actual || undefined}
                    className="cmd"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setSel(k)}
                    onClick={() => {
                      if (mn?.ini === 0 && !s.ajeno && directo(s) && frenarEnvio(reemplazar(texto, mn, s).texto)) return;
                      elegirComando(s, true);
                    }}
                  >
                    <span className="cmd-m" aria-hidden="true">
                      {s.ajeno ? <Logo empresa={s.ajeno} modelo={s.valor} /> : null}
                    </span>
                    {s.valor !== undefined ? (
                      <span className="cmd-n">
                        <i>/{s.nombre} </i>
                        {s.valor}
                        {s.actual ? <Check className="cmd-ya" size={12} strokeWidth={2.4} aria-label={tr("comando.actual")} /> : null}
                      </span>
                    ) : (
                      <span className="cmd-n">
                        /{s.nombre}
                        {s.args ? <i> {s.args}</i> : null}
                      </span>
                    )}
                    <span className="cmd-d">
                      {s.ajeno ? tr("comando.cambiaModelo", { empresa: s.ajeno === "google" ? "Google" : "Anthropic" }) : s.clave ? tr(s.clave) : (s.descripcion ?? "")}
                    </span>
                    {s.ajeno ? <span className="cmd-s">{tr(s.ajeno === "google" ? "comando.soloGoogle" : "comando.soloAnthropic")}</span> : null}
                  </button>
                ))}
              </div>
            ) : null}
            {clip.celular ? (
              <TiraAdjuntos
                clave={clave}
                fichas={adjuntos.map((a) => (esArchivo(a) ? { id: a.id, nombre: a.nombre, vista: null } : { id: a.id, nombre: tr("adjunto.imagen"), vista: urlDe(a) }))}
                alQuitar={(k) => quitarAdjunto(clave, k)}
              />
            ) : (
              <>
                {adjuntos.length ? <Adjuntos lista={adjuntos} alQuitar={(k) => quitarAdjunto(clave, k)} /> : null}
                <FichasSubida clave={clave} />
              </>
            )}
            <label className="oculto" htmlFor={id}>
              {tr("lider.label")}
            </label>
            {clip.piezas}
            {errorDictado ? <div className="dic-flota" role="alert">{errorDictado}</div> : avisoDictado ? <div className="dic-flota" data-nota="" role="status">{avisoDictado}</div> : null}
            <div ref={barra} className="barra-c">
              {clip.boton(18, 1.75)}
            <textarea
              id={id}
              ref={caja}
              rows={1}
              spellCheck={corrige}
              value={texto}
              readOnly={cajaSoloLectura}
              // Con el dedo, enfocar abre el teclado y tapa lo que se vino a leer: se toca la caja.
              autoFocus={!MODO.captura && !esTactil()}
              // Que esté dormido se dice acá, donde se le escribe: un cartel arriba de la conversación tapaba los mensajes.
              placeholder={guia === "nada" ? "" : guias.current[guia]}
              onChange={(e) => escribir(e.target.value, e.target.selectionStart)}
              // El cursor se mueve con las flechas o el mouse, sin tecla que cambie el texto: el menú sigue al token.
              onSelect={(e) => {
                const c = e.currentTarget.selectionStart;
                if (c !== caret) {
                  setCaret(c);
                  setSel(null);
                }
              }}
              // Esc (o salir de la caja) cierra el menú; volver a la caja lo abre de nuevo.
              onFocus={() => {
                setSinMenu(false);
                if (angosto && l) cerrarEstado(l.id);
              }}
              onBlur={() => setSinMenu(true)}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === "Enter") {
                  const s = menu[Math.min(sel, menu.length - 1)];
                  const intento = s
                    ? mn?.ini === 0 && !s.ajeno && directo(s) ? reemplazar(texto, mn, s).texto : null
                    : !esTactil() && es("enviar", e) ? texto : null;
                  if (intento !== null && frenarEnvio(intento)) return e.preventDefault();
                }
                tecla(e);
              }}
              onPaste={pegar}
            />
              <div className="barra-der">
                {l && ctx.pct >= 85 ? <MarcaContexto pct={ctx.pct} compactar={app && soportaCompactar(l.modelo) ? compactarAhora : null} ocupado={ocupado} /> : null}
                {esLocal(modelo) ? <ContextoLocal modelo={modelo} abierto={MODO.captura === "local-ctx"} /> : null}
                {l && !enCabecera ? <Contexto sid={sid} modelo={modelo} vence={l.cache_vence ?? null} abierto={MODO.captura === "contexto-abierto"} /> : null}
                <MenuModelo
                  chat={sid}
                  inicio={inicioModelo}
                  modelo={modelo}
                  effort={effort}
                  niveles={effortsOpciones(modelo)}
                  alEffort={elegirEffort}
                  opciones={modelosEnTurno}
                  alModelo={elegirModelo}
                  alCombinacion={elegirCombinacion}
                  combinaciones={combinaciones}
                  confirmar={datosCambio}
                  confirmando={MODO.captura === "lider-cambio-motor" && MODO.variante === "confirmar" && l ? MODELOS.find((m) => familiaDe(m.id) !== familiaDe(l.modelo))?.id : undefined}
                  cupos={cuposCaja}
                  cuposColumnas={cuposColumnas}
                  senal={senalModelo}
                  pestana={proveedorLibre(MODELOS, cupos)}
                  pendiente={
                    pend.modelo
                      ? tr("selector.pendienteTip", { actual: nombreModelo(turnoModelo ?? modelo) })
                      : pend.effort
                        ? tr("selector.pendienteTip", { actual: effortDe(l?.effort, turnoModelo) ?? "" })
                        : undefined
                  }
                  ultracode={ultracode && esClaudeOficial(modelo)}
                  alUltracode={esClaudeOficial(modelo) && !esLocal(modelo) ? (v) => elegirExtra("ultracode", v) : undefined}
                  fast={fast && admiteFast(modelo)}
                  alFast={admiteFast(modelo) ? (v) => elegirExtra("fast", v) : undefined}
                  avisoInicial={MODO.captura === "esfuerzo" && MODO.variante === "rechazo" ? tr("esfuerzo.ultracodeNo") : undefined}
                  modo={modo}
                  modoFijo={modoFijo ? tr(modoFijo) : null}
                  alModo={cambiarModo}
                  cuenta={
                    // Sólo Claude de esta máquina y con más de una cuenta; con un turno en curso no se cambia (vale desde el próximo mensaje).
                    !maquinaDe && familiaDe(modelo) === "claude" && !esLocal(modelo) ? (
                      <CuentaLider valor={l ? (l.cuenta ?? "claude") : cuentaNueva} alElegir={elegirCuenta} disabled={enviando || (!!l && (ocupado || !app))} abierto={MODO.captura === "cuenta-lider"} />
                    ) : null
                  }
                  contexto={l ? { pct: ctx.pct, detalle: tr("cm.contextoDe", { n: ctx.usados.toLocaleString(locale()), total: ctx.umbral.toLocaleString(locale()) }) } : null}
                  compactar={l && app && soportaCompactar(l.modelo) ? { hacer: compactarAhora, espera: ocupado ? tr("cm.compactarEspera") : null } : undefined}
                  programar={l && !maquinaDe ? () => abrirProgramar(l.id) : undefined}
                  abierto={
                    MODO.captura === "modelo" || MODO.captura === "lider-cambio-motor" && (MODO.variante === "menu" || MODO.variante === "confirmar")
                      ? "todos"
                      : MODO.captura === "esfuerzo" || MODO.captura === "local-esfuerzo" || MODO.captura === "cuenta-lider"
                        ? "principal"
                        : false
                  }
                />
                {/* Programar un mensaje o posponer la conversación (electron/programados.ts): sólo con un líder de esta máquina. */}
                {l && !maquinaDe ? (
                  <Programar
                    sid={l.id}
                    nombre={l.nombre}
                    texto={texto}
                    conAdjuntos={adjuntos.length > 0 || enCamino}
                    modelo={modelo}
                    effort={effort}
                    modo={modo}
                    alProgramado={() => escribir("")}
                    visible={!!texto.trim()}
                    ancla={barra}
                    abierto={MODO.captura === "programar"}
                  />
                ) : null}
                <Dictar clave={clave} enCaja alError={setErrorDictado} alNota={setNota} alAviso={setAvisoDictado} alListo={(c) => c === clave && !esTactil() && caja.current?.focus()} />
                {/* Respondiendo y sin nada escrito, Parar ocupa el lugar de Enviar; con texto queda al lado. */}
                {app && ocupado ? (
                  <button
                    type="button"
                    className="caja-parar"
                    data-solo={conAlgo ? undefined : ""}
                    data-quieto={sinNovedad !== null ? "" : undefined}
                    aria-label={tr(vivo.parando ? "accion.parando" : "accion.parar")}
                    data-tip={sinNovedad !== null ? tr("cm.pararQuieto") : tr("accion.parar")}
                    disabled={vivo.parando}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={parar}
                  >
                    <Square size={14} strokeWidth={2.5} aria-hidden="true" />
                  </button>
                ) : null}
                {app && ocupado && !conAlgo ? null : (
                  <button
                    type="button"
                    className="prim"
                    aria-label={tr("lider.mandar")}
                    data-tip="Enter"
                    disabled={!conAlgo || cajaSoloLectura}
                    onClick={() => {
                      if (frenarEnvio(texto)) return;
                      mandoConClic.current = performance.now();
                      ejecutar(texto);
                    }}
                  >
                    <ArrowUp size={18} strokeWidth={2.3} aria-hidden="true" />
                  </button>
                )}
              </div>
              <DictadoEnCaja clave={clave} modelo={modelo} texto={texto} cajaRef={caja} casaLogo={casaLogo} />
            </div>
          </div>
        ) : l?.caido ? (
          <div className="caja lider-ajeno" data-caido={l.caido}>
            <Tooltip texto={l.motivo && textoMain(l.motivo)}>
              <span tabIndex={l.motivo ? 0 : undefined}>{tr(noRetoma ? NO_RETOMA[noRetoma] : l.caido === "murio" ? (l.otraCuenta ? "lider.otraCuenta" : l.motivo?.includes("main.chatSinMemoria") ? "lider.caidoMemoria" : "lider.caidoMurio") : "lider.caidoCerro")}</span>
            </Tooltip>
            <span className="esp" />
            {/* Sólo se retoma lo que murió: lo que cerró normalmente no se ofrece. */}
            {l.caido === "murio" &&
              (sinVuelta ? (
                archivar
              ) : (
                <button type="button" className="prim" data-texto data-retomar-lider disabled={retomando} onClick={() => retomar(l.otraCuenta)}>
                  {tr(l.otraCuenta ? "lider.retomarOtraCuenta" : "lider.retomar")}
                </button>
              ))}
          </div>
        ) : remota ? null : (
          <div className="caja lider-ajeno">
            <span>{tr("lider.ajeno")}</span>
            <span className="esp" />
            {enCabecera ? null : <Contexto sid={sid} modelo={l?.modelo ?? null} vence={l?.cache_vence ?? null} />}
          </div>
        )}
        </div>}
        </CupoDelChat>
        {errorCaja ? <div className="caja-error" role="alert">{errorCaja}</div> : noDisponible(modelo) ? <div className="caja-error" role="alert">{tr("lider.modeloEntrena", { v: nombreModelo(modelo) })}</div> : null}
        {ofertaCuenta ? <OfertaCuenta oferta={ofertaCuenta} alPasar={() => elegirCuenta(ofertaCuenta.otra.id)} deshabilitado={ocupado} /> : null}
        {cruceDatos ? (
          <DialogoCambio
            datos={cruceDatos}
            alSi={() => {
              elegirModelo(cruce!);
              setCruce(null);
            }}
            alNo={() => {
              setCruce(null);
              caja.current?.focus();
            }}
          />
        ) : null}
        {preguntaCache ? (
          <DialogoCache
            datos={{
              veredicto: preguntaCache.veredicto,
              nueva: !!l && familiaDe(l.modelo) === "claude",
              modeloNombre: nombreModelo(modelo),
              compactar: opcionCache,
            }}
            alElegir={elegirCache}
            alCompactar={compactarDesdeCache}
            alCancelar={() => {
              setPreguntaCache(null);
              caja.current?.focus();
            }}
          />
        ) : null}
        {mcpAbierto ? <PanelMcp modelo={modelo} alCerrar={() => setMcpAbierto(false)} /> : null}
        {nota && !errorCaja ? <div className="caja-nota" role="status">{nota}</div> : null}
        {sinCopia ? <div className="caja-nota" role="status">{tr(soloVideos ? "adjunto.sinCopiaVideo" : "adjunto.sinCopia")}</div> : null}
        {/* Las imágenes pegadas vuelven tras un reinicio sólo hasta el tope del guardado: se avisa de las que no. */}
        {esVentana() && imagenesSinGuardar(adjuntos) > 0 && !errorCaja ? (
          <div className="caja-nota" role="status">
            {tr(imagenesSinGuardar(adjuntos) === 1 ? "adjunto.sinGuardar" : "adjunto.sinGuardarVarias", { n: imagenesSinGuardar(adjuntos), max: BORRADOR_IMAGENES_MAX, mb: BORRADOR_IMAGENES_BASE64 / 1024 / 1024 })}
          </div>
        ) : null}
        {cambioCompacto.fase === "compactando" ? (
          <div className="caja-aviso" data-estado="compactando" role="status">
            <LoaderCircle className="gira" size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>
              {compactoCache
                ? tr(compactoCache.compactarCon !== cambioCompacto.destino.modelo ? "aviso.compactandoSeguir" : "aviso.compactandoSeguirMismo", {
                    compactar: nombreCorto(compactoCache.compactarCon),
                    modelo: nombreCorto(cambioCompacto.destino.modelo),
                  })
                : tr("aviso.compactandoCambio", { modelo: nombreCorto(cambioCompacto.destino.modelo) })}
            </span>
          </div>
        ) : cambioCompacto.fase === "hecho" ? (
          <div className="caja-aviso" data-estado="hecho" role="status">
            <Check size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>{tr("aviso.compactadoCambio", { modelo: nombreCorto(cambioCompacto.destino.modelo) })}</span>
          </div>
        ) : cambioCompacto.fase === "error" ? (
          <div className="caja-aviso" data-estado="error" role="alert">
            <TriangleAlert size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>
              {compactoCache
                ? tr("aviso.compactarSeguirFallo", { motivo: cambioCompacto.motivo, modelo: nombreCorto(cambioCompacto.destino.modelo) })
                : tr("ctxp.compactarError", { motivo: cambioCompacto.motivo })}
            </span>
          </div>
        ) : cambioCompacto.fase === "vencido" ? (
          <div className="caja-aviso" data-estado="vencido" role="alert">
            <Clock size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>
              {compactoCache
                ? tr("aviso.compactarSeguirVencido", { modelo: nombreCorto(cambioCompacto.destino.modelo) })
                : tr("aviso.compactarVencido")}
            </span>
          </div>
        ) : aviso && cacheEscrita && l ? (
          <div className="caja-aviso" data-estado="cambio" role="status">
            <Reloj pintor={aviso} className="caja-aviso-t" />
            <span className="caja-aviso-acc">
              <button
                type="button"
                className="btn2 caja-aviso-b"
                data-cambio-seguir
                onClick={() => {
                  aceptarCambio(l.id);
                  repintarCambio();
                  caja.current?.focus();
                }}
              >
                <Check size={12} strokeWidth={2.2} aria-hidden="true" />
                {tr("aviso.seguirIgual")}
              </button>
              <button
                type="button"
                className="btn2 caja-aviso-b"
                data-cambio-volver
                onClick={() => {
                  aplicarModelo(cacheEscrita.modelo, cacheEscrita.effort ?? undefined);
                  caja.current?.focus();
                }}
              >
                <Undo2 size={12} strokeWidth={2} aria-hidden="true" />
                {cambioQue === "esfuerzo" ? tr("aviso.volverEsfuerzo", { nivel: cacheEscrita.effort ?? "" }) : tr("aviso.volver", { modelo: nombreCorto(cacheEscrita.modelo) })}
              </button>
              {app && !ocupado && cambioQue === "modelo" && soportaCompactar(cacheEscrita.modelo) ? (
                <button type="button" className="btn2 caja-aviso-b" onClick={compactarYCambiar}>
                  <Minimize2 size={12} strokeWidth={2} aria-hidden="true" />
                  {tr("aviso.compactarYCambiar")}
                </button>
              ) : null}
            </span>
          </div>
        ) : l && app && puede && conCabecera && !vivo.pide.length ? (
          <OfertaLimpio l={l} compactaciones={vivoCtx.compactaciones} dejo={pag?.dejo ?? null} ocupado={ocupado} alAceptar={seguirLimpio} />
        ) : null}
        {/* Un líder local corre en la GPU de esta máquina, sin pa ni subagentes: que se sepa antes de pedirle una tarea grande. */}
        {puede && sinWorkers(modelo) ? (
          <div className="caja-local" role="status">
            <Cpu size={12} strokeWidth={2} aria-hidden="true" />
            {tr(esLocal(modelo) ? "lider.localSinWorkers" : "lider.ollamaSinWorkers")}
          </div>
        ) : null}
      </motion.div>
      {/* Debajo de la caja al medio, lo mismo que la conversación arriba: queda centrada. */}
      {alMedio ? <div className="caja-bajo" /> : null}
    </>
  );
  return app && sid ? (
    <PreguntasDelChat sid={sid} tandas={tandas} abiertas={preguntas} posiciones={posicionesPreguntas} enEscena={mostrarEscenaPregunta}
      alMandar={(x) => enviar(x, undefined, undefined, true)}>
      {vista}
    </PreguntasDelChat>
  ) : vista(null, () => null);
}

/**
 * Un pedido de permiso del líder: el plan de ExitPlanMode (Aprobar vuelve a
 * bypass y sigue; Seguir planeando le dice qué cambiar) o una herramienta que
 * el modo no deja sola (Permitir / Negar).
 */
/**
 * Lo de un mensaje del usuario: imágenes y archivos arriba, después el texto. Las
 * líneas con la ruta de cada archivo (lo que recibe Claude) se ven como chips.
 */
type PropsMensajes = {
  items: Item[];
  /** Los avisos que llegaron con el chat abierto, por `key` (avisos-llegada.ts). */
  llegan: ReadonlyMap<string, DatosLlegada>;
  /** Lo que se integró de los workers de este chat, por el item al que sigue (RegistroRenglon.tsx). */
  registro: ReadonlyMap<string, RenglonChat[]>;
  ultimoTurno: number;
  /** El índice de la línea del último límite de uso (-1: ninguna), y qué hace «Seguir con otro modelo» ahí (`undefined`: no se ofrece). */
  ultimoLimite: number;
  alSeguir: (() => void) | undefined;
  app: boolean;
  ocupado: boolean;
  pasando: boolean;
  /** Un motor que deja ver su razonamiento y sus comandos (Gemini). */
  razon: boolean;
  /** Cómo cerró el último turno: si terminó bien, su línea de trabajo es la tarjeta plegada. */
  fin: FinTurno | null;
  relevo: ReturnType<typeof relevoEn>;
  sigue: Lider | null;
  nombre: string | undefined;
  alAbrirLider: ((id: string) => void) | undefined;
  alAbrirHilo: ((id: string) => void) | undefined;
  integrar: IntegrarAviso | undefined;
  /** Las acciones por mensaje (Copiar, Editar, Volver acá, Ramificar); `null`: sólo Copiar. */
  acciones: Acciones | null;
  editar: (x: Extract<Item, { tipo: "yo" }>, texto: string, adjuntos: readonly Adjunto[], desde: string) => void;
  /** Guarda un archivo nuevo de un mensaje que se edita (el de la caja, con la máquina del líder). */
  guardar: (nombre: string, datos: Uint8Array) => Promise<string>;
  /** Puntos de control por turno (src/hilo/Punto.tsx): los de la conversación `sid`, y qué hacer tras volver atrás. */
  sid: string;
  puntos: PuntoControl[];
  alVolverPunto: () => void;
};

/** El contexto casi lleno, en el renglón de la caja. Se compacta en dos toques, porque está pegado al modelo: el primero dice «Compactar»; el segundo compacta. */
function MarcaContexto({ pct, compactar, ocupado }: { pct: number; compactar: (() => void) | null; ocupado: boolean }) {
  const [lista, setLista] = useState(false);
  // Sin el segundo toque se olvida sola: en el celular un botón tocado no siempre pierde el foco.
  useEffect(() => {
    if (!lista) return;
    const id = setTimeout(() => setLista(false), 4000);
    return () => clearTimeout(id);
  }, [lista]);
  const dice = [tr("cm.contextoLleno", { pct }), compactar ? (ocupado ? tr("cm.compactarEspera") : tr("cm.compactar")) : null].filter(Boolean).join(" · ");
  const puede = !!compactar && !ocupado;
  const abierta = lista && puede;
  const tocar = () => {
    if (abierta) compactar();
    setLista(!abierta);
  };
  return (
    <button type="button" className="cm-ctx" data-aviso="contexto" data-lista={abierta ? "" : undefined} aria-label={dice} data-tip={dice} aria-disabled={puede ? undefined : true} onClick={puede ? tocar : undefined} onBlur={() => setLista(false)} onPointerLeave={(e) => e.pointerType === "mouse" && setLista(false)}>
      <TriangleAlert size={15} strokeWidth={2} aria-hidden="true" />
      <b>{abierta ? tr("cm.compactar") : `${pct} %`}</b>
    </button>
  );
}

/** Los avisos que cuentan por qué falló el turno: van adentro de la tarjeta, no sueltos arriba. */
const cuentaFallo = (a: AvisoVisto) => a.clase === "error" || a.clase === "salio";

/**
 * La conversación. Aparte de la caja para que cada tecla no la recorra entera: lo que se escribe es estado de `ChatLider`, y con
 * 3000 mensajes volver a armarlos en cada letra tardaba más de 50 ms. Sólo se repinta cuando cambian los mensajes o el turno.
 */
const Mensajes = memo(function Mensajes({ items, llegan, registro, ultimoTurno, ultimoLimite, alSeguir, app, ocupado, pasando, razon, fin, relevo, sigue, nombre, alAbrirLider, alAbrirHilo, integrar, acciones, editar, guardar, sid, puntos, alVolverPunto }: PropsMensajes) {
  // Entre el pedido y la primera respuesta, el último turno del historial ya terminó.
  const ultimoPedido = items.findLastIndex((x) => x.tipo === "yo");
  const enCurso = ocupado && ultimoTurno > ultimoPedido ? ultimoTurno : -1;
  const trabajoPrevio = useMemo(() => trabajoEntreSkills(items), [items]);
  const renglon = (key: string) => {
    const grupo = registro.get(key);
    return grupo ? <RegistroRenglon grupo={grupo} abiertoDeEntrada={MODO.captura === "lider-registro" && MODO.variante === "abierto" && grupo.length > 1} /> : null;
  };
  return (
    <>
      {renglon(AL_PRINCIPIO)}
      {items.map((x, i) =>
        x.tipo === "yo" ? (
          <Fragment key={x.key}>
            <YoEditable x={x} acciones={acciones} editar={editar} guardar={guardar} alAbrirLider={alAbrirLider} />
            {renglon(x.key)}
          </Fragment>
        ) : x.tipo === "sistema" ? (
          <Fragment key={x.key}>
            <Marca k={x.key} />
            <Sistema s={x.s} nombre={nombre} alAbrirHilo={alAbrirHilo} alSeguir={i === ultimoLimite ? alSeguir : undefined} integrar={integrar} alAbrirLider={alAbrirLider} llega={llegan.get(x.key)} />
            {/* Un worker suyo que terminó puede haber dejado una DECISION o un PROBAR en el tablero. */}
            {x.s.tipo === "linea" && x.s.clase === "aviso" ? <DejadoTablero refs={dejadosDeAviso(x.s.aviso)} conTarjeta={app && !!sid} /> : null}
            <PreguntasEnLugar lugar={x.key} />
            {renglon(x.key)}
          </Fragment>
        ) : (
          <Fragment key={x.key}>
            <Marca k={x.key} />
            {x.perdida ? <CachePerdida p={x.perdida} /> : null}
            {/* El líder de la app tiene su línea en HaceChat. El de terminal usa la del turno. */}
            <Turno t={x} vivo={!app && i === enCurso && !pasando} enCurso={i === enCurso} razon={razon} trabajoPrevio={trabajoPrevio.get(x.key)} ultimo={i === ultimoTurno} fin={i === ultimoTurno && i > ultimoPedido && fin && fin.estado !== "error" ? { estado: fin.estado, dura: fin.dura } : undefined} />
            {app && i !== enCurso ? <PuntoDelTurno sid={sid} puntos={puntos} desde={x.desde} ocupado={ocupado} alVolver={alVolverPunto} /> : null}
            {x.texto && i !== enCurso ? <AccionesMensaje texto={sinNotaCompactar(x.texto)} punto={x.punto} propio={false} acciones={acciones} /> : null}
            {/* Lo que este turno dejó en el tablero para la persona (`tablero agregar` que devolvió su id). */}
            {x.dejados ? <DejadoTablero refs={x.dejados} conTarjeta={app && !!sid} /> : null}
            <PreguntasEnLugar lugar={x.key} />
            {renglon(x.key)}
            {relevo?.hecho && relevo.k === i ? (
              <Sigue nombre={sigue?.nombre ?? nombre ?? null} alAbrir={sigue && alAbrirLider ? () => alAbrirLider(sigue.id) : null} />
            ) : null}
          </Fragment>
        ),
      )}
    </>
  );
});

/** «Releyó el chat, unos 128 mil tokens: pasó más de una hora»: por qué ese turno no encontró la caché. */
function CachePerdida({ p }: { p: PerdidaCache }) {
  return (
    <div className="cache-perdida" data-motivo={p.motivo}>
      <RefreshCw size={12} strokeWidth={2} aria-hidden="true" />
      <span>{tr("cache.releyo", { k: Math.max(1, Math.round(p.tokens / 1000)), porque: tr(`cache.porque.${p.motivo}`, { modelo: p.modelo ? nombreCorto(p.modelo) : "" }) })}</span>
    </div>
  );
}

/** El punto de control del turno que empezó en `desde`, si lo hay y tocó algo (si no, no se ve nada). */
function PuntoDelTurno({ sid, puntos, desde, ocupado, alVolver }: { sid: string; puntos: PuntoControl[]; desde: number | null; ocupado: boolean; alVolver: () => void }) {
  const p = puntoDeTurno(puntos, desde);
  return p && p.terminado && (p.archivos.length || p.ocultos) ? <PuntoTurno sid={sid} punto={p} puntos={puntos} ocupado={ocupado} alVolver={alVolver} /> : null;
}

/** La captura `lider-editar`: el pedido ya abierto para editar (ver `charlaEditar` en datos/fuente.ts). */
const EDITANDO_CAPTURA = MODO.captura === "lider-editar";
/** Un pedido del usuario; Editar lo cambia por un campo en su mismo lugar. */
const YoEditable = memo(function YoEditable({ x, acciones, editar, guardar, alAbrirLider }: { x: Extract<Item, { tipo: "yo" }>; acciones: Acciones | null; editar: PropsMensajes["editar"]; guardar: PropsMensajes["guardar"]; alAbrirLider: PropsMensajes["alAbrirLider"] }) {
  useIdioma();
  const [editando, setEditando] = useState(EDITANDO_CAPTURA);
  const { texto: sinArchivos, archivos } = separarAdjuntos(x.texto);
  // El mensaje con la revisión de un plan (lo mandó la app, no la persona): tarjeta del revisor, no globo propio.
  const revision = leerMensajeRevision(x.texto);
  if (revision)
    return (
      <Fragment>
        <Marca k={x.key} />
        <TarjetaRevision r={revision} />
      </Fragment>
    );
  // Con lo que arranca un chat limpio: de dónde sigue y qué trajo.
  const limpio = leerLimpio(x.texto);
  if (limpio)
    return (
      <Fragment>
        <Marca k={x.key} />
        <TarjetaLimpio r={limpio} alAbrir={alAbrirLider} />
      </Fragment>
    );
  // La conclusión de un debate entre modelos: también tarjeta, no globo de la persona.
  const debate = leerMensajeDebate(x.texto);
  if (debate)
    return (
      <Fragment>
        <Marca k={x.key} />
        <TarjetaConclusionDebate d={debate} />
      </Fragment>
    );
  return (
    <Fragment>
      <Marca k={x.key} />
      {/* En cola: mandado a mitad de un turno, el modelo todavía no lo recibió. Se ve apagado y dice "en cola" (no sólo el color). */}
      <div className={x.enCola ? "yo encolado" : "yo"} data-editando={editando ? "" : undefined} data-en-cola={x.enCola ? "" : undefined}>
        {editando ? (
          <EditorMensaje
            inicial={sinArchivos}
            previos={[...(x.imagenes ?? []).filter((im) => !im.pendiente && !!im.datos), ...archivos]}
            guardar={guardar}
            alCancelar={() => setEditando(false)}
            alEnviar={(v, adjuntos, desde) => {
              setEditando(false);
              editar(x, v, adjuntos, desde);
            }}
          />
        ) : (
          <>
            {x.enCola ? (
              <div className="encolado-t" role="status">
                <Clock size={12} strokeWidth={2} aria-hidden="true" />
                <span>{tr("lider.enCola")}</span>
              </div>
            ) : null}
            <Yo texto={x.texto} imagenes={x.imagenes} />
          </>
        )}
      </div>
      {x.ts !== null && !editando ? <Hora ts={x.ts} der /> : null}
      {!editando ? <AccionesMensaje texto={sinArchivos} punto={x.punto} propio acciones={acciones} alEditar={() => setEditando(true)} /> : null}
    </Fragment>
  );
});

const Yo = memo(function Yo({ texto, imagenes }: { texto: string; imagenes?: readonly ImagenMostrable[] }) {
  const { texto: t, archivos } = separarAdjuntos(texto);
  return (
    <>
      {imagenes?.length || archivos.length ? <Miniaturas imagenes={imagenes ?? []} archivos={archivos} /> : null}
      {t.trim() ? <Texto texto={t} propio /> : null}
    </>
  );
});

export function PedidoPermiso({ sid, p, revisado = false, llamada }: { sid: string; p: Pedido; revisado?: boolean; /** Sólo en la hoja del celular: la llamada que pide permiso (`null`: no se la encontró). */ llamada?: ReturnType<typeof llamadaDe> }) {
  const corrige = useCorrector();
  const [planear, setPlanear] = useState(false);
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string | null>(null);
  const plan = p.herramienta === "ExitPlanMode";
  const idMotivo = useId();
  const claro = !plan && llamada !== undefined ? permisoClaro(p, llamada) : null;
  const [verCorre, setVerCorre] = useState(false);
  const [mandando, setMandando] = useState(false);
  // «Revisar con otro modelo»: el selector de revisor (sólo Claude o Gemini no desactivados en Ajustes).
  const [revisando, setRevisando] = useState(plan && ((MODO.captura === "lider-plan" && MODO.variante === "revisar") || MODO.captura === "lider-revision-sin-sesion"));
  const [revisores, setRevisores] = useState<string[] | "fallo" | null>(null);
  const tablaModelos = useModelosVivos();
  const opciones = useMemo(() => Array.isArray(revisores) ? MODELOS.filter((m) => revisores.includes(m.id)) : [], [revisores, tablaModelos]);
  // Lo que Ajustes > Modelos dejó prendido por modelo: de ahí salen los esfuerzos que se ofrecen (los apagados no).
  const [permitidos, setPermitidos] = useState<PermitidosAjustes>(null);
  const esfuerzos = useCallback((m: string) => esfuerzosDeRevisor(m, permitidos), [permitidos, tablaModelos]);
  // Los dos hooks siempre, en el mismo orden: con `||` el segundo se salteaba al arrancar la revisión y React se rompía.
  const revision = useRevision(sid);
  const debate = useDebate(sid);
  const enRevision = revisionViva(revision.estado) || debateVivo(debate);
  // Si un debate acaba de terminar con conclusión, el plan nuevo llega con «Qué se acordó» y sus dos salidas (frena la aprobación hasta que se lea).
  const acuerdo = plan && debate ? resumenDebate(debate) : null;
  useEffect(() => {
    if (!revisando) return;
    let vivo = true;
    void fuente.liderRevisores(MODELOS.map((m) => m.id)).then(
      (ids) => vivo && setRevisores(ids),
      () => {
        if (!vivo) return;
        setRevisores("fallo");
        setRevisando(false);
      },
    );
    void fuentePaneles.modelos().then((r) => vivo && setPermitidos(r.config.efforts_permitidos ?? null), () => {});
    return () => {
      vivo = false;
    };
  }, [revisando]);
  // La tarjeta se va recién cuando el main contesta; si falla, se queda y dice por qué.
  const contestar = (ok: boolean, msj?: string) => {
    if (mandando) return;
    setMandando(true);
    fuente
      .liderPermiso(sid, p.id, ok, msj)
      .then(() => {
        if (ok && plan) ponerModo(sid, MODO_DEFAULT);
        if (acuerdo) limpiarDebate(sid);
        contestado(sid, p.id);
      })
      .catch((e) => {
        setMandando(false);
        setError(mensaje(e));
        // Lo pudo haber contestado otro aparato: la tarjeta se va si ya no está abierto.
        void ponerPedidosAlDia(sid).catch(() => {});
      });
  };
  const seguir = () => contestar(false, nota.trim() || undefined);
  const tecla = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      seguir();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setPlanear(false);
    }
  };
  return (
    <div className="pide" data-plan={plan ? "" : undefined} data-hoja={llamada !== undefined || undefined} data-revisado={plan && revisado ? "" : undefined}>
      <div className="pide-t">
        {plan && revisado ? <ScanSearch size={14} strokeWidth={2.2} aria-hidden="true" /> : null}
        {plan ? tr(revisado ? "plan.tituloRevisado" : "plan.titulo") : tr(claro?.titulo ?? "permiso.titulo", { herramienta: p.herramienta })}
      </div>
      {plan ? (
        <div className="pide-plan el">
          <Texto texto={p.plan ?? ""} />
        </div>
      ) : claro ? (
        <>
          {claro.para ? <p className="pide-para">{claro.para}</p> : null}
          {claro.aLaVista || verCorre ? (
            <div className="pide-corre" id={`${idMotivo}-corre`}>
              {claro.corre === null ? <p>{tr("permiso.sinCorre")}</p> : <pre className="pide-detalle" tabIndex={0}>{claro.corre}</pre>}
              {claro.cortado ? <p>{tr("permiso.cortado")}</p> : null}
            </div>
          ) : null}
        </>
      ) : p.detalle ? (
        <pre className="pide-detalle">{p.detalle}</pre>
      ) : null}
      {p.motivo ? (
        <p id={idMotivo} className="pide-motivo">
          <TriangleAlert size={14} strokeWidth={2.2} aria-hidden="true" />
          <span>{escaparDireccion(p.motivo)}</span>
        </p>
      ) : null}
      {acuerdo ? <QueSeAcordo r={acuerdo} ocupado={mandando || planear} alSeguir={() => setPlanear(true)} alAprobar={() => contestar(true)} /> : null}
      {planear ? (
        <div className="pide-nota">
          <textarea
            rows={1}
            autoFocus
            spellCheck={corrige}
            value={nota}
            placeholder={tr("plan.notaPh")}
            aria-label={tr("plan.seguir")}
            onChange={(e) => setNota(e.target.value)}
            onKeyDown={tecla}
          />
          <button type="button" className="prim" aria-label={tr("plan.mandarNota")} data-tip="Enter" disabled={mandando} onClick={seguir}>
            <ArrowUp size={14} strokeWidth={2.4} />
          </button>
        </div>
      ) : null}
      {planear ? (
        <div className="pide-b">
          <button type="button" className="btn2" disabled={mandando} onClick={() => setPlanear(false)}>
            {tr("plan.volver")}
          </button>
          <button type="button" className="prim" data-texto="" disabled={mandando} onClick={() => contestar(true)}>
            {tr("plan.aprobar")}
          </button>
        </div>
      ) : acuerdo ? null : (
        <div className="pide-b">
          <button type="button" className="prim" data-texto="" aria-describedby={p.motivo ? idMotivo : undefined} disabled={mandando} onClick={() => contestar(true)}>
            {plan ? tr("plan.aprobar") : tr("permiso.permitir")}
          </button>
          <button type="button" className="btn2" disabled={mandando} onClick={() => (plan ? setPlanear(true) : contestar(false))}>
            {plan ? tr("plan.seguir") : tr("permiso.negar")}
          </button>
          {plan ? (
            <button type="button" className="btn2" disabled={mandando || enRevision} data-tip={tr("plan.revisarTip")} onClick={() => {
              setRevisores(null);
              setRevisando(true);
            }}>
              <ScanSearch size={14} strokeWidth={2} aria-hidden="true" />
              {tr("plan.revisar")}
            </button>
          ) : null}
          {claro && !claro.aLaVista ? (
            <button type="button" className="hoja-lnk pide-ver" aria-expanded={verCorre} aria-controls={`${idMotivo}-corre`} onClick={() => setVerCorre((v) => !v)}>
              {tr(verCorre ? "permiso.esconder" : p.herramienta === "Bash" ? "permiso.verCorre" : "permiso.verDetalle")}
            </button>
          ) : null}
        </div>
      )}
      {error ? <div className="caja-error" role="alert">{error}</div> : null}
      {revisores === "fallo" ? <div className="caja-error" role="alert">{tr("plan.revisoresFallo")}</div> : null}
      {revisando && Array.isArray(revisores) ? (
        <SeguirCon
          de="revisar"
          opciones={opciones}
          actual={null}
          busquedaInicial={MODO.captura === "lider-revision-sin-sesion" ? "ge" : undefined}
          esfuerzos={esfuerzos}
          alElegir={async (elegido, effort) => {
            // El main arranca al revisor y vuelve enseguida: el progreso se ve en el modal y, si se cierra, en el chat (RevisionVista).
            // Al terminar, el main le niega el plan al líder y le entrega la revisión por su cola; la tarjeta llega por el transcript.
            await fuente.liderRevisarPlan(sid, p.id, { modelo: elegido, effort: effort ?? esfuerzos(elegido).defecto, nombre: nombreModelo(elegido) });
            setRevisando(false);
            modalRevision(sid, true);
          }}
          alDebatir={async ({ participantes, rondas, informe }) => {
            // Igual que la revisión simple: el main arranca el debate y vuelve enseguida; se sigue en la tarjeta del chat (TarjetaDebate).
            // Al terminar, el líder recibe el plan negado y la conclusión por su cola.
            const estado = await fuente.liderDebatirPlan(sid, p.id, { participantes: participantes.map((x) => ({ ...x, nombre: nombreModelo(x.modelo) })), rondas, informe });
            ponerDebate(estado);
            setRevisando(false);
          }}
          alCerrar={() => setRevisando(false)}
        />
      ) : null}
    </div>
  );
}
