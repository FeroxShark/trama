// Los líderes de la app: sesiones de Claude Code en `~` con las que el usuario habla
// desde trama. Cada uno es un `claude -p` persistente que lee y escribe
// stream-json (argv y entorno en lider-arma.ts); se lanza con el primer mensaje
// y, si el proceso no está (trama se reinició), el siguiente lo relanza con
// `--resume`. Se recuerdan en `~/.local/state/hilos/lideres.json`. Node puro
// (sin `electron`): el claude falso de `scripts/claude-falso.mjs` lo prueba.
//
// Regla: nunca se le escribe a una sesión que tiene un proceso vivo que no es
// de la app (abierta en una terminal, u otra trama). A uno abierto en una terminal
// se lo trae (`traer`): se cierra ese `claude`, por su pid exacto, y sigue acá.
import { ausenciaSana, diasEnteros, type Ausencia } from "./ausencia.ts";
import { quitarAusentes, sumarAusentes } from "./plan-dia.ts";
import { marcarCompactando } from "./compactando.ts";
import { lineaModoLider, olvidarModoLider } from "./modo-lider.ts";
import { crearDichoDesde, limpiarNombre, sistemaDe, type Aparato, type Casa } from "./desde-donde.ts";
import { carpetaBoveda, enBoveda } from "./lideres-mcp.ts";
import { rutaPlan } from "./cli/reparto.ts";
import { claudeActual } from "./claude-actual.ts";
import { leerUsoClaude, llenoSinConfirmar, USO_FRESCO_S } from "./cupo-volvio.ts";
import { imagenesDe, type Imagen } from "./imagenes.ts";
import { inputRespondido, respuestasValidas, type Pregunta } from "./preguntas.ts";
import { crearPreguntasChat, SUELTA, textoDeEstado, type EstadoPregunta, type PedidoPregunta } from "./preguntas-chat.ts";
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { marcasDeChat, type MarcasChat } from "./marcas-chat.ts";
import { conRemitente, crearRegistroRemitentes, cuerpoDe, dePersona, paraRelevo, sobre, type Remitente } from "./mensaje-lider.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { access, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { type Crudo,
  argvLider,
  argvUso,
  conteoDe,
  imagenesDePagina,
  paginaDe,
  visibles,
  cortar,
  cwdDeTranscript,
  dirProyecto,
  opcionesLider,
  entornoLider,
  type Ollama,
  escribirGuardados,
  esModo,
  hastaUuid,
  leerGuardados,
  VERSION_LIDERES,
  lineaInicio,
  lineaEffort,
  lineaAjustes,
  lineaAjustesVigentes,
  lineaEstilo,
  estilosDe,
  lineaModelo,
  lineaModo,
  lineaParar,
  lineaFrenarTarea,
  lineaPermiso,
  aplicarModo,
  manejaModos,
  autoaprueba,
  lineaUsuario,
  lineaUso,
  lineaContexto,
  MODO_DEFAULT,
  nombreNuevo,
  nombreRetomado,
  avisoTraido,
  sinAviso,
  murioProceso,
  parsearLinea,
  SID,
  type Comando,
  type EstadoConv,
  type Evento,
  type Guardado,
  type Local,
  type Modo,
  type Rama,
} from "./lider-arma.js";
import type { Zona } from "./zona-remota.ts";
import * as puntos from "./puntos.ts";
import { archivosDelPlan, codexListo, correrRevisor, effortApagado, revisoresPermitidos, type OpcionesCorrida, type RevisionEstado } from "./revision-plan.ts";
import { cuposActuales } from "./cupos.js";
import { cupoLibreDeModelo } from "./debate-cupo.ts";
import { armarInforme, elegirLector } from "./debate-informe.ts";
import { crearModificador, crearTrabajos, type Pendiente } from "./revision-trabajo.ts";
import { type EventoDebate, type Participante } from "./debate.ts";
import { crearDebates } from "./debate-trabajo.ts";
import { aplicarCortes, armarRelevo, hastaMensaje, MODELO_DE_FAMILIA, msDe, resumenDelModelo, sumarAlRelevo, unirConvs, type Familia } from "./relevo-motor.ts";
import { asegurarLocal, destinoLocal, localDe } from "./locales.js";
import { barrerEtiqueta, nuevaEtiqueta, VARIABLE } from "./huerfanos.js";
import { arranqueDe } from "./local.js";
import { Trabajo } from "./trabajo-stream.js";
import { crearFotos, QUIETA, type FotoTurno } from "./foto-turno.js";
import type { EventoTrabajo } from "./trabajo-tipos.js";
import { armarContexto, prefacioDsh, prefacioGemini } from "./contexto-local.ts";
import { settingsLider } from "./apagados.ts";
import { ajustesDeClaude, skillsDeLider } from "./skills-lider.ts";
import { carpetaHooksCierre, carpetaHooksNota, carpetaHooksSalida, cierreRegistradoEn, settingsCierreCupo } from "./cierre-cupo-texto.ts";
import { conClaves } from "./claves.ts";
import { anotarTramaEnAgy, anotarTramaEnClaude, anotarTramaEnCodex, archivoMcpClaudeSync, servidorTramaApp, tramaParaAcp } from "./mcp.ts";
import { paraAcp, resueltos } from "./mcp-config.ts";
import { paraLanzar, resolverClaude, resolverPa } from "./binario.ts";
import { partirCodex } from "./codex-stream.ts";
import { parsearGrok } from "./grok-lider.ts";
import { ventanaCodex } from "./cli/codex-modelos.ts";
import { hijoEnGrupo, interrumpir, matarArbol, plazoParar } from "./procesos.ts";
import { bloqueadoPorEntrenar, avancesVivoGuardado, claseDeModelo, effortsPermitidosGuardado, excluirGuardado, familiaDeModelo, idAgy, localDeModelo, localOllama, memoriaCompartidaGuardada, notaCompactarGuardado, notaCompactarPctGuardado, notaCompactarTareaPctGuardado, orquestacionGuardada, partirGemini, topeDeLider, asesorDeLider, type Clase } from "./modelos-config.js";
import { baseNota, umbralesNota } from "./modelos-tipos.ts";
import { VENTANA_GEMINI } from "./agy-stream.ts";
import { cargarTextosNota, debeAutoCompactar, extraerNotaDeTexto, guardarNotaSiCambia, idiomaDeEstado, leerNotaGuardada, mtimeNota, textosNotaCargados, usoDeLineaStream, type UmbralesNota } from "./nota-compactar-main.ts";
import { ventanaDe } from "./contexto-previa.ts";
import { leerUmbralYa } from "./contexto.ts";
import { parsearModelo } from "./dsh.ts";
import { parsearModelo as parsearOpencode } from "./opencode.ts";
import { pedidoDe } from "./cache.ts";
import { conteoListo, convCola, convConteo, convDe, olvidarConv, type Conteo } from "./conv-cache.ts";
import { guardada, igual, juntar, lecturaDe, oficialDe, type Lectura } from "./uso.ts";
import { errorT, textoT } from "./errores.ts";
import { textoSinArranque } from "./falta-programa.ts";
import { enScope, murioPorMemoria, SLICE_CHATS, unidadNueva, unidadPropia } from "./scope.ts";
import { ESTADO, escribirAtomico, esperarEscrituras, PA_STATE } from "./pa.js";
import { asegurarCuenta } from "./cli/cuentas.ts";
import { argvFast, esClaudeOficial, fastDesfasado, soportaFastCodex } from "./esfuerzo-extras.ts";
import { archivoUsoCuenta, cuentaConConversacion, cuentaQueToca, cuentasClaude, entornoCuenta, preferidaClaude, usoParaReparto, type CuentaTrabada } from "./uso-cuentas.ts";
import { esElProceso, sesionesVivas, type Sesion } from "./sesiones.js";
import { leerMedidaImagen } from "./imagen-local.ts";
import { rutaImagen } from "./imagen-ruta.ts";
import { claveRutaMostrable } from "./medio-ruta.ts";
import { crearImagenesPuestas, imagenEnVivo, imagenesDe as imagenesEnTexto, marcarDeAgente, type MensajeDeChat } from "./imagenes-nombradas.ts";
import { log, silencio } from "./log.js";
import { comprimidoDe, restaurarPorSid, restaurarTranscript } from "./transcript-zst.js";
import { anotar as anotarSalud } from "./salud-eventos.js";
import { temaDe, tituloDeRama, tituloLider } from "./tema.js";
import { nombresLimpio } from "./chat-limpio.ts";
import { nombresChats, titulosFijos } from "./titulo-fijo.js";
import { extraerDatosDeMensajes, resumenDeMensajes, resumenDeTranscript, type Datos } from "./resumen-traspaso.ts";
import type { Quieto } from "./compacta-quieto.ts";
import type { Origen } from "./lider-arma.ts";
import { idiomaGuardado, terminalAgentesGuardada } from "./preferencias.js";
import { envTerminalAgentes, lineaChat, lineaSistemaLider } from "./terminal-agentes.ts";
import { skillsFueraPorModo } from "./presets-tipos.js";
import { reglasParaLinea } from "./reglas-lider.js";
import { anotarCarpeta, anotarCarpetas } from "./proyectos-auto.ts";
import { carpetaAuto } from "./carpeta-auto.ts";
import { plataformaActual } from "./rutas.ts";
import { debeLevantarse } from "./actividad-lider.ts";
import { crearFiel, discoFiel, fusionarClaves } from "./archivo-fiel.ts";
import { guardadoSeguro, textoConReintento } from "./reintento.ts";

const HOME = os.homedir();
const ARCHIVO = path.join(ESTADO, "lideres.json");
/** Donde mira compactando.ts (nucleo.ts). */
const DIR_COMPACTANDO = path.join(ESTADO, "compactando");
/** `claude` real, o el falso para las pruebas. */
const CLAUDE = resolverClaude(process.env, HOME);
/** El puente de un líder de Gemini (electron/agy-puente.ts): habla como `claude -p` y por dentro corre `agy`. Mismo tipo de archivo que éste (`.js` compilado, `.ts` en las pruebas). */
const PUENTE_AGY = path.join(import.meta.dirname, `agy-puente${path.extname(import.meta.filename)}`);
/** El puente de un líder de DeepSeek Harness (electron/dsh-puente.ts): habla como `claude -p` y por dentro corre `dsh --profile acp`. */
const PUENTE_DSH = path.join(import.meta.dirname, `dsh-puente${path.extname(import.meta.filename)}`);
/** El puente de un líder de ChatGPT (electron/codex-puente.ts): habla como `claude -p` y por dentro corre `codex exec --json`, un proceso por turno. */
const PUENTE_CODEX = path.join(import.meta.dirname, `codex-puente${path.extname(import.meta.filename)}`);
const spawnTal = (file: string, args: string[], op: SpawnOptions): ChildProcess => spawn(file, args, { ...op, windowsHide: true });
/** `claude` por `resolverClaude` + `paraLanzar` (en Windows un `.cmd` de npm no se lanza directo). */
const spawnClaude = (args: string[], op: SpawnOptions, nacer: typeof spawnTal = spawnTal): ChildProcess => {
  const l = paraLanzar(CLAUDE, args);
  return nacer(l.file, l.args, { ...op, windowsHide: true, ...(l.verbatim ? { windowsVerbatimArguments: true } : {}) });
};
const PROYECTOS = path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(HOME, ".claude"), "projects");
/** Si el interrupt no contesta en esto, SIGINT (en Windows, matar el árbol: más margen, `plazoParar`). */
const PARAR_MS = plazoParar();
/** Si `set_model` o el esfuerzo no contestan en esto, se relanza con `--resume` como antes. */
const CONTROL_MS = 5000;

/** A mitad de un turno la barra se entera de que el caché se renovó a lo sumo cada esto (s): el numerito va en minutos. */
const AVISO_CACHE_S = 60;

/**
 * El uso del plan que dijo el stream del último líder que contestó (`uso.json`: sobrevive a un
 * relanzo). Es de la cuenta, no del líder: uno solo para todos. `undefined`: todavía no se leyó.
 */
const ARCHIVO_USO = path.join(ESTADO, "uso.json");
/** Sin cambios en las barras, `uso.json` se reescribe a lo sumo cada esto (s). */
const GUARDAR_USO_S = 60;
let usoStream: Lectura | null | undefined;
let usoGuardado = 0;
/** Cuántas respuestas de `get_usage` con datos llegaron (un contador y no la hora: dos pedidos seguidos caen en el mismo ms). */
let oficiales = 0;
/** Si `get_usage` no contesta en esto (ms), queda lo que había: un líder vivo contesta enseguida. */
const USO_VIVO_MS = 8000;
/** Lo mismo para el `claude` de un rato, que antes tiene que arrancar. */
const USO_RATO_MS = 20_000;
/** Lo que se le da a ese `claude` para salir solo tras cerrarle el stdin, antes del SIGTERM. */
const USO_SALIR_MS = 2000;
let pidiendoUso: Promise<boolean> | null = null;

/** Lo que el stream de los líderes de la app dijo del uso del plan; `null`, nada todavía. */
export async function usoVisto(): Promise<Lectura | null> {
  if (usoStream === undefined) {
    const g = guardada(await readFile(ARCHIVO_USO, "utf8").then((t) => JSON.parse(t), () => null));
    // Mientras se leía pudo haber llegado uno por el stream: ése es más nuevo.
    if (usoStream === undefined) usoStream = g;
  }
  return usoStream ?? null;
}

/** Una línea del stream que trae el uso: queda anotada y, si movió las barras, se avisa. */
function anotarUso(l: Lectura) {
  const antes = usoStream ?? null;
  usoStream = juntar(antes, l);
  const cambio = !igual(antes, usoStream);
  const ahora = Math.floor(Date.now() / 1000);
  // La oficial se guarda siempre: aunque diga lo mismo, desde ahora vale más que un statusline.
  const oficial = !!(l.five_hour?.oficial || l.seven_day?.oficial || l.por_modelo?.some((v) => v.oficial));
  if (oficial) oficiales++;
  if (cambio || oficial || ahora - usoGuardado >= GUARDAR_USO_S) {
    usoGuardado = ahora;
    void escribirAtomico(ARCHIVO_USO, JSON.stringify({ version: 1, ...usoStream })).catch(silencio("lider"));
  }
  if (cambio) alCambio();
}

/** Un pedido de permiso como lo ve la vista: sin el input crudo (queda acá). */
type EventoPedido = Omit<Extract<Evento, { tipo: "permiso" }>, "input"> & Pick<PedidoPregunta, "suelta" | "contestadas">;

/** Lo que la vista recibe por cada líder de la app. */
export type EventoLider =
  | Exclude<Evento, { tipo: "permiso" }>
  | EventoPedido
  /** Lo que el modelo escribe y la salida de sus comandos, para la escena de trabajo (electron/trabajo-stream.ts). */
  | EventoTrabajo
  | { tipo: "estado"; ocupado: boolean; vivo: boolean }
  /** El `claude` entregó al modelo un mensaje de "Mandar ya" (el eco de `--replay-user-messages` que coincide con uno mandado a mitad de turno). */
  | { tipo: "entregado"; texto: string }
  /** Quedó lista la foto de «después» de un turno (puntos de control, electron/puntos.ts): la vista los relee. */
  | { tipo: "puntos" }
  /** La revisión de un plan hecha por otro modelo cambió de estado («Revisar con otro modelo», electron/revision-trabajo.ts). */
  | { tipo: "revision"; estado: RevisionEstado }
  /**
   * El proceso terminó. `error` si salió mal (código ≠ 0, o a mitad de un turno) y no porque se lo
   * cerró: las últimas líneas del stderr, o "" si no dijo nada. `null`: salió bien.
   */
  | { tipo: "salio"; codigo: number | null; error: string | null };

type Proc = {
  p: ChildProcess;
  /** La de su entorno (huerfanos.ts): nueva en cada lanzamiento. */
  etiqueta: string;
  modelo: string;
  effort: string;
  /** Qué proceso es: el `claude` de siempre (también el de Ollama, que es el mismo contra otro endpoint), el puente de agy o el de dsh. */
  clase: Clase;
  /** Un líder local: adónde le habla y con qué contexto arrancó (va en su entorno: cambiarlo es relanzarlo). */
  local?: Local;
  /** El `--autocompact` con que arrancó (`null`: nativo). Otro modelo con otro tope es relanzar (`cambiarEnVivo`). */
  tope?: number | null;
  /** Sobre qué tope se pide la nota antes de compactar: `tope` o, sin él, el `autoCompactWindow` del settings de Claude Code. */
  topeNota?: number | null;
  /** El `--advisor` con que arrancó (`null`: sin asesor). Otro modelo con otro asesor es relanzar (`cambiarEnVivo`). */
  asesor?: string | null;
  /** El id de la cuenta agregada de Claude con que corre; sin él, la de siempre (su uso es el de `anotarUso`). */
  cuenta?: string;
  /** Un `claude` de Anthropic (ni local ni de Ollama): el que corre con una cuenta. */
  conCuentas?: true;
  /** Ultracode prendido en esta sesión (se vuelve a mandar tras cada cambio de esfuerzo en vivo, que lo apaga) y Fast (con que arrancó o lo último que se le dijo). */
  ultracode?: boolean;
  fast?: boolean;
  /** Arrancó con `--fast-mode on`: apagar Fast después pide relanzar (`fastDesfasado`). */
  fastArgv?: boolean;
  ocupado: boolean;
  /** Los textos de "Mandar ya" que el CLI todavía no entregó (el eco con `isReplay` los saca de acá). */
  directos: { uuid: string; texto: string; dicho: string }[];
  /** Lo que se le mandó y entró en el turno en curso: si el límite lo rechaza, es lo que quedó sin contestar (cierre-chats.ts). */
  turno: string[];
  /** Cuándo contestó su último pedido (epoch s; 0, ninguno todavía): cada uno renueva el caché, también a mitad de un turno. */
  pedido: number;
  /** El `pedido` con el que se avisó por última vez a la barra (`AVISO_CACHE_S`). */
  avisado: number;
  resto: string;
  stderr: string;
  /** Lee del stream lo que el modelo escribe, para la escena de trabajo (no se guarda). */
  trabajo: Trabajo;
  /** Lo cerró la app (Cerrar, Settle, salir): que termine no es un error. */
  adrede: boolean;
  /** Se está reemplazando un proceso ocioso por otro (cambio de modelo o motor): no emite un `salio` que limpie la tarjeta del turno nuevo. */
  reemplazo?: boolean;
  /** Quien espera a que termine el turno (salir de trama sin cortarlo). */
  libre: (() => void)[];
  /**
   * Los `can_use_tool` sin contestar: request_id → input y tool_use_id (la respuesta los devuelve)
   * y lo que vio la vista (`pendientes`: una vista recargada los vuelve a pedir).
   */
  pedidos: Map<string, { input: unknown; tool_use_id: string | null; herramienta: string; preguntas: Pregunta[] | null; ev: EventoPedido }>;
  /** Los `control_request` de la app que esperan respuesta: request_id → quien la espera. */
  controles: Map<string, (r: { ok: boolean; error?: string; contexto?: unknown; ultracode?: boolean | null }) => void>;
  /** El `/output-style` pendiente que se le mandó al arrancar: la respuesta al initialize (anterior) no lo pisa. */
  estilo: string | null;
  /** El SIGINT de `parar` si el interrupt no contesta: se cancela al terminar el turno (si no, mata al siguiente). */
  parando?: ReturnType<typeof setTimeout>;
  /**
   * Lo levantó Trama sola al arrancar (`reanudarDormidos`) y todavía no contestó nada: si se cae así, no es un líder que murió
   * (nadie le pidió nada): queda dormido, y su próximo mensaje lo relanza y muestra el error si sigue fallando.
   */
  arranque?: boolean;
  /** Último peso del contexto reportado por el stream (input + cache), para auto-compactar al terminar el turno. */
  usoContexto?: number | null;
  /** Timestamp (ms) de la última compactación vista en el stream (`0` si nunca compactó en este proceso). */
  compactadoMs?: number;
  /** Compactó y todavía no contestó nada: el próximo pedido dice cuánto dejó (`Guardado.dejo`). */
  recienCompactado?: boolean;
  /** Si ya se encoló `/compact` automático en este ciclo. */
  autoCompactEncolado?: boolean;
  /** En Gemini (sin hooks de Claude): si ya se mandó el pedido de nota en este ciclo. */
  geminiNotaPedidaCiclo?: boolean;
};

const procs = new Map<string, Proc>();

/** La herramienta con que un líder da por contestada una pregunta suya (cli/mcp-trama.ts). */
const CONTESTAR_PREGUNTA = "mcp__trama__contestar_pregunta";
const ARCHIVO_PREGUNTAS = path.join(ESTADO, "preguntas-chat.json");
/** Las preguntas abiertas de cada chat (preguntas-chat.ts). */
const guardarPreguntas = textoConReintento((json) => escribirAtomico(ARCHIVO_PREGUNTAS, json), { fallo: silencio("preguntas-chat") });
export const preguntasChat = crearPreguntasChat({ guardar: (json) => guardarPreguntas(json).catch(() => {}), ahora: Date.now });
try {
  preguntasChat.cargar(readFileSync(ARCHIVO_PREGUNTAS, "utf8"));
} catch {
  // Todavía no hay archivo.
}

/** Desde qué aparato escribe la persona en cada chat (desde-donde.ts): lo último que se le dijo a cada uno. */
const ARCHIVO_DESDE = path.join(ESTADO, "desde-donde.json");
const guardarDesde = textoConReintento((json) => escribirAtomico(ARCHIVO_DESDE, json), { fallo: silencio("desde-donde") });
const dichoDesde = crearDichoDesde((json) => guardarDesde(json).catch(() => {}));
try {
  dichoDesde.cargar(readFileSync(ARCHIVO_DESDE, "utf8"));
} catch {
  // Todavía no hay archivo.
}
/** La máquina donde corren los chats. */
export const casa = (): Casa => ({ sistema: sistemaDe(process.platform), nombre: limpiarNombre(os.hostname()) });
/** La nota que sale delante de un mensaje: la de las preguntas abiertas y, si hay que decirlo, desde dónde escribe la persona. */
const notaDelante = (g: { sid: string; cwd?: string }, texto: string, x: { nota?: string; desde?: Aparato }): string =>
  dichoDesde.nota({ sid: g.sid, texto, nota: x.nota, desde: x.desde, casa: casa(), privado: enBoveda(g.cwd, carpetaBoveda(process.env, HOME)) }) ?? "";

/** Lo que acompaña a un mensaje que escribió la persona: la nota de las preguntas abiertas (no se ve en el chat), que es suyo (suelta la que frena al líder) y desde qué aparato. */
type ConNota = { nota?: string; persona?: boolean; remitente?: Remitente; desde?: Aparato };
/** Quién mandó cada mensaje de otro agente (mensaje-lider.ts): sobrevive a un reinicio. */
const ARCHIVO_REMITENTES = path.join(ESTADO, "mensajes-lider.json");
const remitentes = crearRegistroRemitentes({ guardar: (json) => escribirAtomico(ARCHIVO_REMITENTES, json).catch(silencio("mensajes-lider")) });
try {
  remitentes.cargar(readFileSync(ARCHIVO_REMITENTES, "utf8"));
} catch {
  // Todavía no hay archivo.
}
/** Lo que va al modelo: lo de la persona, como suyo; si lo manda otro agente, en su sobre y anotado. */
async function paraModelo(texto: string, remitente: Remitente | undefined): Promise<string> {
  remitentes.desde();
  if (!remitente) return dePersona(texto);
  const id = randomBytes(8).toString("hex");
  await remitentes.anotar(id, remitente);
  return sobre(remitente, texto, id);
}
/** La línea del modo de gasto que va delante de este mensaje en un líder que no corre hooks (modo-lider.ts); "" casi siempre. */
const modoDelante = (sid: string, clase: string, texto: string) => lineaModoLider({ sid, clase, texto, paState: PA_STATE, plan: rutaPlan(), idioma: idiomaDeEstado(ESTADO) });
let guardados: Guardado[] | null = null;
let oyente: (sid: string, e: EventoLider) => void = () => {};
let alCambio: () => void = () => {};

/** Recibe lo que pasa en cada líder (el texto que va llegando, mensajes, fin, estado). */
export function alEvento(fn: typeof oyente) {
  oyente = fn;
}

const fotos = crearFotos();

/**
 * Cada cuánto sale el texto que va llegando (`parcial`): el primer delta sale ya y los que caen
 * antes de esto se juntan en un solo evento. Uno por token es mucho para el IPC y, por la
 * tailnet, una línea de SSE cada uno; así son a lo sumo 20 por segundo por líder.
 */
export const PARCIAL_MS = 50;
/** El texto que espera para salir, por líder; `ultimo`: cuándo salió el anterior. */
const juntas = new Map<string, { texto: string; pensado: string; t: ReturnType<typeof setTimeout> | null; ultimo: number }>();

function soltar(sid: string) {
  const j = juntas.get(sid);
  if (!j) return;
  if (j.t) clearTimeout(j.t);
  j.t = null;
  if (!j.texto && !j.pensado) return;
  const { texto, pensado } = j;
  j.texto = j.pensado = "";
  j.ultimo = Date.now();
  // El razonamiento termina antes de que empiece el texto: si caen juntos, va primero.
  if (pensado) oyente(sid, { tipo: "pensamiento", texto: pensado });
  if (texto) oyente(sid, { tipo: "parcial", texto });
}

/** Lo que pasa en un líder, a quien escucha: los `parcial` y `pensamiento` juntados, lo demás tal cual y en orden. */
function alEv(sid: string, e: EventoLider) {
  fotos.anotar(sid, e);
  if (e.tipo !== "parcial" && e.tipo !== "pensamiento") {
    // Lo que se venía juntando sale antes: el mensaje entero nunca llega antes que su texto.
    soltar(sid);
    if (e.tipo === "salio") juntas.delete(sid);
    return oyente(sid, e);
  }
  let j = juntas.get(sid);
  if (!j) juntas.set(sid, (j = { texto: "", pensado: "", t: null, ultimo: 0 }));
  if (e.tipo === "parcial") j.texto += e.texto;
  else j.pensado += e.texto;
  if (j.t) return;
  const falta = j.ultimo + PARCIAL_MS - Date.now();
  if (falta <= 0) return soltar(sid);
  j.t = setTimeout(() => soltar(sid), falta);
  j.t.unref?.();
}
/** Un evento que no sale del `claude` sino de Trama (el aviso del cierre por cupo): llega a la vista como cualquier otro. */
export function emitir(sid: string, e: EventoLider) {
  alEv(sid, e);
}
/** Cambió la lista o el estado de un líder: hay que releer el statusline. */
export function alCambiar(fn: () => void) {
  alCambio = fn;
}

/**
 * `lideres.json` sin perder la lista por una mala lectura (archivo-fiel.ts). Al juntar lo leído tarde con lo de memoria, la lista y cada
 * líder siguen siendo los mismos objetos: hay quien los tiene en la mano.
 */
const lista = crearFiel<Guardado[]>({
  disco: discoFiel(ARCHIVO, (f, t) => escribirAtomico(f, t, { firme: true }), escribirAtomico),
  version: VERSION_LIDERES,
  deJson: (j) => (Array.isArray(j.lideres) ? leerGuardados(JSON.stringify(j)) : null),
  aTexto: escribirGuardados,
  vacio: () => [],
  fusionar: (base, mio, disco) => {
    const porSid = (l: Guardado[]) => Object.fromEntries(l.map((g) => [g.sid, g]));
    const mios = porSid(mio);
    const junto = Object.values(fusionarClaves(porSid(base), mios, porSid(disco), true)).map((g) => {
      const m = mios[g.sid];
      if (!m || m === g) return g;
      for (const k of Object.keys(m)) if (!(k in g)) delete (m as Record<string, unknown>)[k];
      return Object.assign(m, g);
    });
    mio.splice(0, mio.length, ...junto);
    return mio;
  },
  ver: () => guardados,
  poner: (l) => (guardados = l),
  fallo: silencio("lider"),
});

export async function lideresApp(): Promise<Guardado[]> {
  return lista.datos();
}

/** La lista de líderes, con lo que la persona eligió en cada uno: si no se puede escribir, se reintenta. */
const guardar = guardadoSeguro(() => lista.guardar(), { fallo: silencio("lider") });

/** Al abrir Trama: las carpetas de los líderes que ya existen quedan en el registry de proyectos (los del home y los sin carpeta, no). */
export async function anotarProyectosDeLideres(): Promise<string[]> {
  return anotarCarpetas((await lideresApp()).map((g) => g.cwd), silencio("proyectos"));
}

// Los slash commands de la última sesión que los dijo (todos los líderes corren en `~` con la
// misma config): el menú de "/" de un líder nuevo, que todavía no tiene proceso, los ofrece igual.
const ARCHIVO_COMANDOS = path.join(ESTADO, "comandos.json");
let comandos: Comando[] | null = null;
let comandosAgy: Comando[] = [];

export async function comandosConocidos(): Promise<Comando[]> {
  if (!comandos) {
    try {
      const j = JSON.parse(await readFile(ARCHIVO_COMANDOS, "utf8"));
      comandos = j?.version === 1 && Array.isArray(j.comandos) ? j.comandos : [];
      if (j?.version === 1 && Array.isArray(j.comandosAgy))
        comandosAgy = j.comandosAgy.map((c: Comando) => ({ ...c, agy: true }));
    } catch {
      comandos = [];
    }
  }
  return comandosAgy.length ? [...comandos!, ...comandosAgy] : comandos!;
}

function recordarComandos(lista: Comando[]) {
  // El init trae sólo nombres: si ya se sabe la descripción (del initialize), se queda.
  const antes = new Map((comandos ?? []).map((c) => [c.nombre, c]));
  comandos = lista.map((c) => (c.descripcion || !antes.get(c.nombre) ? c : antes.get(c.nombre)!));
  guardarComandos();
}

function recordarComandosAgy(lista: Comando[]): Comando[] {
  comandosAgy = lista.map((c) => ({ ...c, agy: true }));
  guardarComandos();
  return comandosAgy;
}

const guardarComandos = () =>
  void escribirAtomico(
    ARCHIVO_COMANDOS,
    JSON.stringify({ version: 1, comandos: comandos ?? [], ...(comandosAgy.length ? { comandosAgy } : {}), estilos }) + "\n",
  ).catch(silencio("lider"));

// Los output styles (`/output-style`): los que lista el CLI y el que está en uso. Son de la config
// de `~` (la misma para todos los líderes): se recuerdan en comandos.json, como los comandos.
export type Estilos = { actual: string | null; lista: string[] };
let estilos: Estilos = { actual: null, lista: [] };

export async function estilosConocidos(): Promise<Estilos> {
  if (!comandos) {
    await comandosConocidos();
    try {
      const j = JSON.parse(await readFile(ARCHIVO_COMANDOS, "utf8"));
      const e = j?.version === 1 ? j.estilos : null;
      if (e) estilos = { actual: typeof e.actual === "string" ? e.actual : null, lista: estilosDe(e.lista) };
    } catch {}
  }
  return estilos;
}

function recordarEstilos(actual: string | null, lista: string[] | null) {
  const sigue = { actual: actual ?? estilos.actual, lista: lista?.length ? lista : estilos.lista };
  if (sigue.actual === estilos.actual && sigue.lista.join("\0") === estilos.lista.join("\0")) return;
  estilos = sigue;
  guardarComandos();
}

/** Un `/output-style` sin ningún líder vivo: lo aplica el próximo que arranque. */
let estiloPendiente: string | null = null;

/**
 * `/output-style <nombre>`: por el proceso de este líder o, si no tiene, el de cualquier
 * otro de la app (es la config de `~`, compartida). Sin ninguno vivo queda pendiente para
 * el próximo que arranque. "vivo": ya se aplicó; "pendiente": al próximo arranque.
 */
export async function ponerEstilo(sid: string, nombre: unknown): Promise<"vivo" | "pendiente"> {
  const lista = estilosDe([nombre]);
  if (!lista.length) throw errorT("main.estiloRaro", { v: String(nombre) });
  const estilo = lista[0];
  const p = procs.get(sid);
  const x = (p?.clase === "claude" ? p : undefined) ?? [...procs.values()].find((y) => y.clase === "claude");
  if (!x) {
    estiloPendiente = estilo;
    return "pendiente";
  }
  const r = await control(x, (id) => lineaEstilo(id, estilo));
  if (!r) throw errorT("main.estiloSinRespuesta");
  if (!r.ok) throw errorT("main.estiloFallo", { error: r.error ?? "" });
  estiloPendiente = null;
  recordarEstilos(estilo, null);
  alEv(sid, { tipo: "estilos", actual: estilo, lista: null });
  return "vivo";
}

/** Lo que la app sabe de su proceso: vivo, ocupado y pid. */
export function procDe(sid: string): { pid: number | null; ocupado: boolean; pedido: number; pide: boolean; directos: number } | null {
  const p = procs.get(sid);
  return p ? { pid: p.p.pid ?? null, ocupado: p.ocupado, pedido: p.pedido, pide: p.pedidos.size > 0 || preguntasChat.haySueltas(sid), directos: p.directos.length } : null;
}

/** Los mensajes que entraron en el turno en curso (en el evento `fin`, los del que termina). */
export const turnoDe = (sid: string): readonly string[] => procs.get(sid)?.turno ?? [];
export const ocupados = () => [...procs.values()].filter((p) => p.ocupado).length;
export const vivos = () => procs.size;
/** Los líderes con proceso de la app y qué son (modelo, clase, si responden): el aviso de cierre por cupo elige a quiénes mandarlo. */
export const vivosParaCierre = () => [...procs].map(([sid, p]) => ({ sid, modelo: p.modelo, effort: p.effort, clase: p.clase as string, ocupado: p.ocupado }));
/** Los líderes con proceso de la app (lanzados o traídos por trama), respondan o no. */
/** La cuenta agregada de Claude con que corre el chat (`undefined`: la de siempre, o sin proceso). */
export const cuentaDeProceso = (sid: string) => procs.get(sid)?.cuenta;
export const conProceso = () => [...procs.keys()];
/** Los que un relanzo de trama cortaría: los que responden y los que están a mitad de un `mandar`. */
export const respondiendo = () => respondiendoSids().length;
/** Quiénes son: el cartel de la actualización dice a quién espera. */
export const respondiendoSids = () => [...new Set([...mandando, ...[...procs].filter(([, p]) => p.ocupado).map(([sid]) => sid)])];
/** El nombre con que se recuerda a un líder de la app (`null`: no se sabe). */
/** El líder que está corriendo con esa etiqueta en el entorno, o `null`: no la tiene quien sólo sabe un sid. */
export function liderDeEtiqueta(etiqueta: string): string | null {
  if (!etiqueta) return null;
  for (const [sid, x] of procs) if (x.etiqueta === etiqueta) return sid;
  return null;
}
export const nombreDe = (sid: string) => guardados?.find((g) => g.sid === sid)?.nombre ?? null;
/** ¿El líder sigue existiendo (tiene proceso, está en `lideres.json`, o no se pudo leer entero `lideres.json`)? */
export const existeLider = (sid: string): boolean => guardados === null || lista.estado() !== "fiel" || procs.has(sid) || guardados.some((g) => g.sid === sid);

/**
 * Tras actualizar Claude Code: cierra los procesos de la app que no están respondiendo
 * (ni a mitad de un `mandar`); el próximo mensaje de cada uno lo relanza con `--resume` y
 * la versión nueva. Los que responden siguen con la vieja. Devuelve cuántos de cada uno.
 */
export async function reiniciarOciosos(): Promise<{ reiniciados: number; ocupados: number }> {
  const quedan = [...procs.entries()].filter(([sid, x]) => !x.ocupado && !mandando.has(sid));
  for (const [sid, x] of quedan) {
    x.adrede = true;
    rastro(sid, "reinicio", "se cierra su proceso por la actualización de Claude Code; el próximo mensaje lo relanza");
  }
  await Promise.all(quedan.map(([, x]) => terminar(x)));
  return { reiniciados: quedan.length, ocupados: procs.size };
}

/**
 * El apagado global de Trama cambió: cada líder de Claude tiene que relanzarse para tomarlo (va en su `--settings`). El que está ocioso
 * se cierra ya y el próximo mensaje lo relanza con `--resume` (la conversación sigue entera); el que está respondiendo, al terminar el
 * turno. Por eso la vista avisa "se aplica al próximo mensaje". Los de Gemini, dsh, OpenCode, Ollama y los locales no cambian.
 */
export async function aplicarApagadosLideres(): Promise<{ reiniciados: number; pendientes: number }> {
  const deClaude = [...procs.entries()].filter(([, x]) => x.clase === "claude" && !x.local);
  const cerrarlo = (sid: string, x: Proc) => {
    if (procs.get(sid) !== x || x.ocupado || mandando.has(sid)) return null;
    x.adrede = true;
    rastro(sid, "sin-motivo", "se cierra su proceso para aplicar el apagado global de Trama; el próximo mensaje lo relanza");
    return terminar(x);
  };
  const ya: Promise<void>[] = [];
  let pendientes = 0;
  for (const [sid, x] of deClaude) {
    const t = cerrarlo(sid, x);
    if (t) ya.push(t);
    else {
      pendientes++;
      x.libre.push(() => void cerrarlo(sid, x));
    }
  }
  await Promise.all(ya);
  return { reiniciados: ya.length, pendientes };
}

/** Cuánto se espera el desglose del contexto de un líder vivo (con `summary` no hace llamadas: contesta enseguida, también a mitad de un turno). */
const CONTEXTO_MS = 8000;

/**
 * El `/context` de un líder de Claude vivo (`get_context_usage`), sin turno ni interrupción. `null`: no hay proceso de Claude vivo
 * para ese líder, o no contestó (uno lanzado con un `claude` viejo no lo conoce).
 */
export async function contextoVivo(sid: string): Promise<unknown | null> {
  const x = procs.get(sid);
  if (!x || x.clase !== "claude" || x.local || x.p.exitCode !== null || x.p.signalCode !== null) return null;
  const r = await control(x, lineaContexto, CONTEXTO_MS);
  return r?.ok ? (r.contexto ?? null) : null;
}

/** Con qué motor corre (o corrió) un líder: la clase de su proceso vivo o la de su modelo guardado; `null` si no es de la app. */
export async function claseDeLider(sid: string): Promise<{ clase: Clase; modelo: string; cwd: string | undefined; local: boolean } | null> {
  const x = procs.get(sid);
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (!x && !g) return null;
  const modelo = x?.modelo ?? g!.modelo;
  return { clase: x?.clase ?? claseDeModelo(modelo), modelo, cwd: g?.cwd, local: Boolean(x?.local ?? localDe(modelo)) };
}

let pedidosN = 0;
const idPedido = () => `trama-${++pedidosN}`;

/**
 * Lo de un líder local antes de escribirle: que llama-server sirva a su modelo (si no, lo carga: `asegurarLocal`) y con
 * qué contexto. `undefined`: no es local.
 */
const locales = { asegurar: (id: string) => asegurarLocal(id), destino: (id: string) => destinoLocal(id) };
/**
 * El local con el contexto del usuario (sus CLAUDE.md sin lo del jefe, la memoria y los hooks de arranque) para el proceso que se
 * va a lanzar. Un archivo ilegible no tira el arranque: el líder sale igual, sin contexto. Lo lee una vez por proceso.
 */
async function conContexto(local: Local, cwd: string | undefined): Promise<Local> {
  try {
    const c = await armarContexto({ home: HOME, cwd, ctx: local.ctx, compartir: memoriaCompartidaGuardada("local"), env: process.env });
    log.escribir("info", "lider", `contexto de un líder local: ~${c.tokens} tokens (${c.partes.map((p) => `${p.titulo.split(" (")[0]} ${p.tokens}${p.recortado ? "↓" : ""}`).join(", ")})`);
    return { ...local, contexto: c.texto };
  } catch (e) {
    silencio("contexto-local")(e);
    return local;
  }
}
const servirLocal = (modelo: string) => (localDe(modelo) ? locales.asegurar(modelo) : Promise.resolve(undefined));

/**
 * Al salir un líder, TERM (y KILL 3 s después) a todo su grupo de procesos: con `KillMode=process` lo que
 * lanzó desde sus herramientas sin `setsid` (un `qs`, un `watch.sh` con su `pactl subscribe`) quedaba huérfano
 * en el cgroup del motor para siempre (2026-10-22: 41 watchers llenaron el cupo de pipewire-pulse). Los workers
 * de `pa` salen con `setsid`: no están en este grupo. El grupo es del líder (`detached`), nunca el del motor.
 */
export function barrerGrupo(pid: number | undefined, kill: (pid: number, senal: NodeJS.Signals) => void = process.kill, esperaMs = 3000) {
  if (!pid || pid <= 1) return;
  matarArbol(pid, "SIGTERM", { kill });
  setTimeout(() => matarArbol(pid, "SIGKILL", { kill }), esperaMs).unref();
}

/** Con «No usar modelos que entrenan» prendido no sale nada a uno que entrena: ni chat nuevo ni mensaje de uno ya abierto (con proceso vivo). */
function exigirSinEntrenar(modelo: string): void {
  if (bloqueadoPorEntrenar(modelo)) throw errorT("main.opencodeEntrena", { v: modelo.slice(0, 80) });
}

/** Lo que un líder de otra clase necesita para arrancar: adónde habla uno de Ollama, o el prefacio de uno de Gemini o de dsh (con su URL propia si es de Ollama). */
type Extra = { ollama?: Ollama; prefacio?: string; desde?: string; dshUrl?: string };

/** Dónde queda lo hablado con otro motor cuando la conversación cambió de motor (`relevo-motor.ts`): el motor de ahora lo lee al abrir una sesión suya. */
export const archivoRelevo = (sid: string) => path.join(ESTADO, "relevos", `${sid}.md`);

/**
 * Lo de otra clase para el proceso que se va a lanzar. Un `ollama:*` que ya no figura en `modelos.json` no se lanza: el error
 * lo dice. El prefacio de Gemini (sus CLAUDE.md, sin memoria ni hooks) se lee una vez por proceso y un archivo ilegible no lo tira.
 */
async function extraDe(modelo: string, cwd: string | undefined): Promise<Extra> {
  exigirSinEntrenar(modelo);
  const clase = claseDeModelo(modelo);
  if (clase === "ollama") {
    const o = localOllama(modelo);
    if (!o) throw errorT("main.ollamaNoEsta", { v: modelo });
    return { ollama: { url: o.url, modelo: o.modelo } };
  }
  const avances = avancesVivoGuardado();
  const orquestacion = orquestacionGuardada();
  const orquestador = orquestacion.activo;
  const plat = plataformaActual();
  const reglas = reglasParaLinea();
  if (clase === "gemini") return { prefacio: await prefacioGemini({ home: HOME, cwd, compartir: memoriaCompartidaGuardada("gemini"), pa: resolverPa(process.env, HOME), env: process.env, avances, orquestador, orquestacion, reglas, plat }).catch((e) => (silencio("contexto-gemini")(e), "")) };
  if (clase === "dsh") {
    // Un `dsh:` mal armado no se lanza (dsh-puente lo rechazaría igual, pero acá el error llega a la UI). dsh tampoco lee CLAUDE.md: mismo prefacio que Gemini.
    const d = parsearModelo(modelo);
    if (!d) throw errorT("main.dshModelo", { v: modelo.slice(0, 80) });
    const prefacio = await prefacioDsh({ home: HOME, cwd, compartir: memoriaCompartidaGuardada("dsh"), pa: resolverPa(process.env, HOME), env: process.env, motor: "dsh", modelo: `${d.proveedor}/${d.modelo}`, avances, orquestador, orquestacion, reglas, plat }).catch((e) => (silencio("contexto-dsh")(e), ""));
    // Un Ollama en otra máquina: la URL del local de `modelos.json` que sirve ese modelo (sin él, dsh usa el de siempre, 127.0.0.1).
    const url = d.proveedor === "ollama" ? localDeModelo(d.modelo)?.url : undefined;
    return { prefacio, ...(url ? { dshUrl: `${url.replace(/\/+$/, "")}/v1` } : {}) };
  }
  if (clase === "opencode") {
    // Mismo puente que dsh (dsh-puente.ts, con `opencode acp` por detrás); opencode tampoco lee CLAUDE.md de Trama: el prefacio va por el entorno.
    if (!parsearOpencode(modelo)) throw errorT("main.opencodeModelo", { v: modelo.slice(0, 80) });
    return { prefacio: await prefacioDsh({ home: HOME, cwd, compartir: memoriaCompartidaGuardada("opencode"), pa: resolverPa(process.env, HOME), env: process.env, motor: "opencode", modelo: modelo.replace(/^opencode:/, ""), avances, orquestador, orquestacion, reglas, plat }).catch((e) => (silencio("contexto-opencode")(e), "")) };
  }
  // Grok (el puente ACP de dsh-puente.ts, con `grok agent stdio`): sólo los modelos propios; los de otras compañías se cobran aparte.
  if (clase === "grok") {
    if (!parsearGrok(modelo)) throw errorT("main.grokModelo", { v: modelo.slice(0, 80) });
    return { prefacio: await prefacioDsh({ home: HOME, cwd, compartir: memoriaCompartidaGuardada("grok"), pa: resolverPa(process.env, HOME), env: process.env, motor: "grok", modelo: modelo.replace(/^grok:/, ""), avances, orquestador, orquestacion, reglas, plat }).catch((e) => (silencio("contexto-grok")(e), "")) };
  }
  // ChatGPT (codex-puente.ts): codex lee AGENTS.md pero no los CLAUDE.md de la persona: el mismo prefacio que dsh, con lo de codex.
  if (clase === "codex") return { prefacio: await prefacioDsh({ home: HOME, cwd, compartir: memoriaCompartidaGuardada("codex"), pa: resolverPa(process.env, HOME), env: process.env, motor: "codex", modelo: modelo.replace(/^codex:/, ""), avances, orquestador, orquestacion, reglas, plat }).catch((e) => (silencio("contexto-codex")(e), "")) };
  return {};
}

/** Un modelo de Gemini viene como `gemini-4-argon` + `low|medium|high` o todo junto (`gemini-4-argon-high`, el contrato de modelos.json): siempre queda partido. Uno de ChatGPT, igual (`codex:gpt-6.1-sol-high`, el id de `pa`). */
function normalizar(modelo: string, effort: string): { modelo: string; effort: string } {
  const c = claseDeModelo(modelo);
  if (c === "codex") {
    const x = partirCodex(modelo, effort);
    return { modelo: `codex:${x.modelo}`, effort: x.effort };
  }
  if (c === "grok") {
    const x = /^(grok:.+)-(low|medium|high|xhigh)$/.exec(modelo);
    return x ? { modelo: x[1]!, effort: x[2]! } : { modelo, effort };
  }
  return c === "gemini" ? partirGemini(modelo, effort) : { modelo, effort };
}

/** El entorno de los puentes sobre los cortes del líder (`electron/cortes.ts`). */
function cortesParaPuente(g: Guardado, clase: Clase, relevo: string | undefined): NodeJS.ProcessEnv {
  const cortes = g.cortes?.length ? { TRAMA_CORTES: JSON.stringify(g.cortes.slice(-50)) } : {};
  // Dsh y OpenCode necesitan el aviso explícito de que el relevo ya trae todo lo hablado.
  if (!relevo || (clase !== "dsh" && clase !== "opencode" && clase !== "grok") || existsSync(lado(g.sid, clase))) return cortes;
  let completo = false;
  try {
    completo = /^# Historial de esta conversación \((?:se volvió atrás|rama|cambio de motor)\)/.test(readFileSync(relevo, "utf8").slice(0, 200));
  } catch {
    /* sin relevo legible */
  }
  return completo ? { ...cortes, TRAMA_SIN_REPETIR: "1" } : cortes;
}

/** La cuenta agregada de Claude con que corre ese líder (`g.cuenta`), si sigue existiendo; `undefined`: la de siempre. */
function cuentaDeLider(g: Guardado): { id: string; dir: string } | undefined {
  return g.cuenta ? cuentasClaude(process.env, HOME).find((c) => c.id === g.cuenta) : undefined;
}

/** ¿La persona le eligió la cuenta a mano? (`cuentaFija`; en uno guardado de antes, haberla cambiado desde el chat). */
const cuentaAMano = (g: Guardado): boolean => g.cuentaFija ?? g.cuentaAnterior !== undefined;

/**
 * Pasa el chat a la cuenta principal de ahora, salvo que la persona le haya elegido la suya (`cuentaQueToca`). Sólo anota: su proceso se
 * relanza con el próximo mensaje. `cambio`: hay que guardar; `trabada`: no puede pasar y sigue con la que tenía.
 */
function seguirPrincipal(g: Guardado): { cambio: boolean; trabada?: CuentaTrabada } {
  // Antes de mirar si ve la conversación, su carpeta tiene que compartir lo de siempre (una recién agregada puede no tener el enlace).
  const principal = preferidaClaude(process.env, HOME);
  if (principal && principal !== g.cuenta && !cuentaAMano(g)) for (const a of asegurarCuenta(principal)) rastro(g.sid, "sin-motivo", a);
  const r = cuentaQueToca({ cuenta: g.cuenta, aMano: cuentaAMano(g), sids: [g.sid, ...(g.rama ? [g.rama.de] : [])] }, process.env, HOME);
  if (r.cuenta === g.cuenta) return { cambio: false, ...(r.trabada ? { trabada: r.trabada } : {}) };
  // Se anota que no fue a mano: `cuentaAnterior` es para el aviso de razonamiento de otra cuenta («Volver a …»).
  g.cuentaFija = false;
  g.cuentaAnterior = g.cuenta ?? "claude";
  if (r.cuenta) g.cuenta = r.cuenta;
  else delete g.cuenta;
  delete g.otraCuenta;
  return { cambio: true };
}

/** La persona cambió la cuenta principal: los chats quietos que la siguen lo muestran ya (vale desde su próximo mensaje). */
export async function seguirCuentaPrincipal(): Promise<void> {
  let cambio = false;
  for (const g of await lideresApp()) {
    if (procs.get(g.sid)?.ocupado || mandando.has(g.sid)) continue;
    if (seguirPrincipal(g).cambio) cambio = true;
  }
  if (!cambio) return;
  await guardar();
  alCambio();
}

/** Lo que ya se avisó de un chat que no puede pasar a la principal: una vez por chat y motivo, no en cada mensaje. */
const cuentaTrabadaAvisada = new Set<string>();

/** Una cuenta de Claude que se pide a mano: la de siempre (vacío o `claude`) es `undefined`; una que no existe falla. */
function cuentaPedida(v: unknown): string | undefined {
  if (v === undefined || v === null || v === "" || v === "claude") return undefined;
  if (typeof v !== "string" || !cuentasClaude(process.env, HOME).some((c) => c.id === v)) throw errorT("main.cuentasDato");
  return v;
}

/** Estado y planificación de «nota-compactar» para un líder vivo (sin tocar procesos locales ni motores sin compactación). */
export function planAutoNotaCompactar(sid: string): { texto: string; modelo: string; effort: string } | null {
  if (!notaCompactarGuardado()) return null;
  const x = procs.get(sid);
  if (!x || x.local) return null;
  if (x.clase !== "claude" && x.clase !== "gemini" && x.clase !== "codex") return null;
  const ventana = x.clase === "gemini" ? VENTANA_GEMINI : x.clase === "codex" ? ventanaCodex(x.modelo) : ventanaDe(x.modelo);
  const topeActual = x.clase === "gemini" || x.clase === "codex" ? (topeDeLider(x.modelo) ?? x.topeNota ?? x.tope ?? null) : (x.topeNota ?? x.tope ?? null);
  const umbrales: UmbralesNota = umbralesNota({
    tope: topeActual,
    ventana,
    pct: notaCompactarPctGuardado(),
    tareaPct: notaCompactarTareaPctGuardado(),
  });
  const uso = x.usoContexto ?? null;
  const compactadoMs = x.compactadoMs ?? 0;
  const notaMs = mtimeNota(ESTADO, sid);
  const yaEncolado = Boolean(x.autoCompactEncolado);
  const dejo = guardados?.find((g) => g.sid === sid)?.dejo ?? null;
  if (debeAutoCompactar({ uso, umbrales, notaMs, compactadoMs, yaEncolado, dejo, compactaSolo: x.clase === "claude" })) {
    x.autoCompactEncolado = true;
    return { texto: "/compact", modelo: x.modelo, effort: x.effort };
  }
  if (
    (x.clase === "gemini" || x.clase === "codex") &&
    !x.geminiNotaPedidaCiclo &&
    !yaEncolado &&
    uso !== null &&
    uso >= umbrales.fuerte &&
    (notaMs === null || notaMs <= compactadoMs)
  ) {
    const pedido = textosNotaCargados()?.textoPedidoNota({ idioma: idiomaDeEstado(ESTADO) });
    if (!pedido) return null;
    x.geminiNotaPedidaCiclo = true;
    return { texto: pedido, modelo: x.modelo, effort: x.effort };
  }
  return null;
}

function lanzar(g: Guardado, resume: boolean, local?: Local, extra: Extra = {}): Proc {
  // Vuelve a tener proceso: ya no está muerto. Y queda `corriendo` hasta que `fin` vea que terminó (`marcarCortados`).
  if (g.murio) {
    delete g.murio;
    delete g.motivo;
    delete g.otraCuenta;
  }
  if (!g.corriendo) g.corriendo = Math.floor(Date.now() / 1000);
  void guardar();
  const clase = claseDeModelo(g.modelo);
  // Ultracode y Fast son de Claude Code con un modelo de Anthropic (no de uno local, de Ollama ni de otro motor).
  const oficial = clase === "claude" && !local && !extra.ollama && esClaudeOficial(g.modelo);
  // «Contexto antes de compactar» de su familia (modelos.json, `PA_AUTOCOMPACT` pisa): en Claude va por argv (`--autocompact`), en Gemini y Codex lo controla Trama al pedir nota y encolar `/compact`.
  const tope = (clase === "claude" || clase === "gemini" || clase === "codex") && !local && !extra.ollama ? topeDeLider(g.modelo) : null;
  // Advisor: el asesor que se eligió en Ajustes para su familia (sólo si anda en esta máquina; ver advisor.ts).
  const asesor = clase === "claude" && !local && !extra.ollama ? asesorDeLider(g.modelo, entornoLider(process.env, HOME), HOME) : null;
  // La terminal de los agentes (Windows): PowerShell por defecto; en Linux no cambia nada (terminal-agentes.ts).
  const plat = plataformaActual();
  const terminal = terminalAgentesGuardada();
  const base0 = opcionesLider(process.env, HOME, g.cwd, local && { modelo: g.modelo, effort: g.effort, local }, extra.ollama) as { cwd: string; env: NodeJS.ProcessEnv };
  // Etiqueta del árbol de este líder (electron/huerfanos.ts): la heredan sus herramientas aunque hagan setsid; al salir se barre por ella.
  const etiqueta = nuevaEtiqueta(process.pid, arranqueDe(process.pid));
  const base = { ...base0, env: { ...base0.env, [VARIABLE]: etiqueta } };
  // Su propio grupo (setsid): lo que el líder deja corriendo desde sus herramientas (un `qs`, un watcher) se barre al salir.
  // Un líder de Claude de una cuenta agregada corre con la carpeta de esa cuenta (CLAUDE_CONFIG_DIR); una que ya no existe cae a la de siempre.
  const conCuentas = clase === "claude" && !local && !extra.ollama;
  if (conCuentas && seguirPrincipal(g).cambio) void guardar();
  const cuenta = conCuentas ? cuentaDeLider(g) : undefined;
  // Antes de correrlo, que su carpeta comparta projects/plugins/skills… con ~/.claude (en Windows Claude las crea vacías y propias).
  if (cuenta) for (const a of asegurarCuenta(cuenta.id)) rastro(g.sid, "sin-motivo", a);
  // La nota se pide antes de la compactación que de verdad va a pasar: sin tope de Trama manda el `autoCompactWindow` del settings de
  // Claude Code (si no, el umbral salía de la ventana entera y Claude Code compactaba antes de que se pidiera).
  const topeNota = tope ?? ((clase === "claude" || clase === "gemini" || clase === "codex") && !local && !extra.ollama ? leerUmbralYa(cuenta?.dir ?? process.env.CLAUDE_CONFIG_DIR ?? path.join(HOME, ".claude")) : null);
  const opciones = { ...base, ...(cuenta ? { env: entornoCuenta(base.env, cuenta.dir) } : {}), stdio: ["pipe", "pipe", "pipe"] as ["pipe", "pipe", "pipe"], detached: hijoEnGrupo(), windowsHide: true };
  // Si la conversación venía de otro motor, lo hablado va aparte de los mensajes (prompt de sistema o prefacio): no ensucia el transcript.
  // (También el de una rama hecha con relevo o una vuelta atrás en un motor sin `--resume-session-at`: el archivo sólo existe si hace falta.)
  const relevo = existsSync(archivoRelevo(g.sid)) ? archivoRelevo(g.sid) : undefined;
  // En una sesión nueva los puentes respetan los cortes y no vuelven a agregar lo hablado si el relevo ya lo trae.
  const cortesPuente: NodeJS.ProcessEnv = clase === "gemini" || clase === "dsh" || clase === "opencode" || clase === "codex" || clase === "grok" ? cortesParaPuente(g, clase, relevo) : {};
  // Los servidores MCP propios de Trama (Ajustes > Conectores), sólo a líderes. Un archivo 0600 / el entorno del puente, nunca el argv; un fallo no impide lanzar.
  let mcpClaude: string | undefined;
  let mcpAcp = "";
  // Con el MCP de Trama (cli/mcp-trama.ts): lanzar workers, su estado, el historial de hilos y mensajes a otro líder.
  try {
    const trama = local || extra.ollama ? null : servidorTramaApp();
    if (clase === "dsh" || clase === "opencode" || clase === "grok") {
      const x = [...paraAcp(resueltos()), ...tramaParaAcp(trama)];
      if (x.length) mcpAcp = JSON.stringify(x);
    } else if (clase === "claude" && !local && !extra.ollama) {
      mcpClaude = archivoMcpClaudeSync({ trama }) ?? undefined;
      // Con un `claude` de mentira (HILOS_CLAUDE, las pruebas) no: sería otro proceso más y no hay config de usuario que tocar.
      if (trama && !process.env.HILOS_CLAUDE) void anotarTramaEnClaude(trama, CLAUDE).catch(silencio("mcp-trama-claude"));
    } else if (clase === "gemini" && trama) anotarTramaEnAgy(trama, HOME);
    else if (clase === "codex" && trama) anotarTramaEnCodex(trama, base.env, HOME);
  } catch (e) {
    silencio("mcp-lanzar")(e);
  }
  // Los hooks del motor (cierre por cupo y nota antes de compactar) en UN solo `--settings` para un líder de Claude oficial (ni locales ni Ollama).
  const hooksBase = carpetaHooksNota();
  if (hooksBase) void cargarTextosNota(hooksBase).catch(() => {});
  let cierreCupo: string | undefined;
  // Con la copia de `nota-compactar` en sus settings, la registrada por la persona no corre en este líder (ver el hook).
  let notaPropia: string | undefined;
  try {
    const deVerdad = clase === "claude" && !local && !extra.ollama;
    const hooksCierre = deVerdad ? carpetaHooksCierre() : null;
    const hooksNota = deVerdad && notaCompactarGuardado() ? hooksBase : null;
    const hooksSalida = deVerdad ? carpetaHooksSalida() : null;
    const hooks = hooksCierre ?? hooksNota ?? hooksSalida;
    if (hooks) {
      const u = hooksNota
        ? umbralesNota({
            tope: topeNota,
            ventana: ventanaDe(g.modelo),
            pct: notaCompactarPctGuardado(),
            tareaPct: notaCompactarTareaPctGuardado(),
          })
        : null;
      cierreCupo = settingsCierreCupo(hooks, {
        plataforma: plat,
        umbralNota: u?.fuerte ?? null,
        umbralTareaNota: u?.suave ?? null,
        baseNota: u ? baseNota({ tope: topeNota, ventana: ventanaDe(g.modelo) }) : null,
        conSalida: Boolean(hooksSalida),
        // Si el settings del usuario (el de la cuenta de este líder) ya lo registra, no se repite: correría dos veces por evento.
        conCierre: Boolean(hooksCierre) && !cierreRegistradoEn(cuenta?.dir ?? process.env.CLAUDE_CONFIG_DIR ?? path.join(HOME, ".claude")),
      });
      if (u) notaPropia = g.sid;
    }
  } catch (e) {
    silencio("cierre-cupo-lanzar")(e);
  }
  // El apagado global de Trama (skills, MCP, herramientas y memoria que no se cargan) va adentro del mismo `--settings`: con dos,
  // Claude Code se queda sólo con el último y lo apagado se volvía a cargar en cada líder.
  try {
    if (clase === "claude" && !local && !extra.ollama) {
      // Las skills que casi no se usan, sólo por su nombre. La elección queda en el chat: sus vueltas llevan siempre la misma.
      const config = cuenta?.dir ?? process.env.CLAUDE_CONFIG_DIR ?? path.join(HOME, ".claude");
      const skills = skillsDeLider({ fijadas: g.skillsNombre, estado: ESTADO, ajustes: ajustesDeClaude(config, base.cwd) });
      if (skills.fijar && !g.skillsNombre) {
        g.skillsNombre = skills.fijar;
        void guardar();
      }
      cierreCupo = settingsLider(cierreCupo, undefined, skills.soloNombre, skillsFueraPorModo(orquestacionGuardada().modo));
    }
  } catch (e) {
    silencio("apagados-lanzar")(e);
  }
  const chat = lineaChat(plat);
  const prefacioPuente = extra.prefacio ? (extra.prefacio.includes(chat) ? extra.prefacio : `${chat}\n\n${extra.prefacio}`) : chat;
  let prefacioArchivo: string | undefined;
  if (clase === "gemini" || clase === "codex" || clase === "grok") {
    // En Windows el prefacio puede superar el tope de una variable de entorno.
    prefacioArchivo = path.join(ESTADO, "prefacios", `${g.sid}.md`);
    mkdirSync(path.dirname(prefacioArchivo), { recursive: true, mode: 0o700 });
    writeFileSync(prefacioArchivo, prefacioPuente, { mode: 0o600 });
  }
  const orquestacion = orquestacionGuardada();
  const reglas = reglasParaLinea();
  const lineaSistema =
    !local && !extra.ollama
      ? lineaSistemaLider(plat, terminal, { delegar: true, avances: avancesVivoGuardado(), orquestador: orquestacion.activo, orquestacion }, reglas)
      : lineaSistemaLider(plat, terminal, undefined, reglas);
  const bin = clase === "gemini" ? "agy" : clase === "dsh" ? "dsh" : clase === "opencode" ? "opencode" : clase === "codex" ? "codex" : clase === "grok" ? "grok" : path.basename(CLAUDE).replace(/\.(exe|cmd|bat)$/i, "");
  // En su propio scope de systemd (Linux, scope.ts): si el sistema mata por falta de memoria, cae este chat y no el motor con todos.
  let unidad: string | null = null;
  const nacer = (file: string, args: string[], op: SpawnOptions): ChildProcess => {
    const e = enScope(file, args, { unidad: unidadNueva("chat", g.sid), slice: SLICE_CHATS, antesDe: unidadPropia(".service"), env: op.env ?? process.env, plat });
    unidad = e.unidad;
    return spawnTal(e.cmd, e.args, op);
  };
  const p =
    clase === "codex"
      ? nacer(
          process.execPath,
          [PUENTE_CODEX, "--sid", g.sid, "--nombre", g.nombre, "--modelo", g.modelo, "--effort", g.effort, "--cwd", base.cwd, "--modo", g.modo ?? MODO_DEFAULT, ...(g.fast ? ["--fast", "1"] : [])],
          // Como el de Gemini: el Electron del motor como Node pelado. Codex usa su login de ChatGPT (el puente saca OPENAI_API_KEY).
          { ...opciones, env: { ...base.env, ...cortesPuente, ELECTRON_RUN_AS_NODE: "1", TRAMA_CODEX_PREFACIO: undefined, TRAMA_CODEX_PREFACIO_ARCHIVO: prefacioArchivo, TRAMA_CODEX_RELEVO: relevo } },
        )
      : clase === "grok"
      ? nacer(
          process.execPath,
          [PUENTE_DSH, "--sid", g.sid, "--nombre", g.nombre, "--modelo", g.modelo, "--effort", g.effort, "--cwd", base.cwd, "--modo", g.modo ?? MODO_DEFAULT],
          // El mismo puente ACP, con la sesión de `grok login` de la persona: la clave de API la saca `entornoConsultaGrok`.
          { ...opciones, env: { ...base.env, ...cortesPuente, ELECTRON_RUN_AS_NODE: "1", TRAMA_DSH_PREFACIO: undefined, TRAMA_DSH_PREFACIO_ARCHIVO: prefacioArchivo, ...(mcpAcp ? { TRAMA_MCP_ACP: mcpAcp } : {}), TRAMA_DSH_RELEVO: relevo } },
        )
      : clase === "opencode"
      ? nacer(
          process.execPath,
          [PUENTE_DSH, "--sid", g.sid, "--nombre", g.nombre, "--modelo", g.modelo, "--cwd", base.cwd, ...(g.effort ? ["--effort", g.effort] : [])],
          // Sin las keys de dsh: opencode usa su propio login (el de la persona). El prefacio va por el entorno.
          { ...opciones, env: { ...base.env, ...cortesPuente, ELECTRON_RUN_AS_NODE: "1", TRAMA_DSH_PREFACIO: extra.prefacio ?? "", ...(mcpAcp ? { TRAMA_MCP_ACP: mcpAcp } : {}), ...(relevo ? { TRAMA_DSH_RELEVO: relevo } : {}) } },
        )
      : clase === "dsh"
      ? nacer(
          process.execPath,
          [PUENTE_DSH, "--sid", g.sid, "--nombre", g.nombre, "--modelo", g.modelo, "--cwd", base.cwd],
          // Como el de Gemini: el Electron del motor como Node pelado. dsh no lee CLAUDE.md: el prefacio va por el entorno, y las keys guardadas
          // (claves.env) debajo de las que ya estén en el entorno.
          { ...opciones, env: { ...conClaves(base.env), ...cortesPuente, ELECTRON_RUN_AS_NODE: "1", TRAMA_DSH_PREFACIO: extra.prefacio ?? "", ...(mcpAcp ? { TRAMA_MCP_ACP: mcpAcp } : {}), ...(relevo ? { TRAMA_DSH_RELEVO: relevo } : {}), ...(extra.dshUrl ? { TRAMA_DSH_URL: extra.dshUrl } : {}) } },
        )
      : clase === "gemini"
      ? nacer(
          process.execPath,
          [PUENTE_AGY, "--sid", g.sid, "--nombre", g.nombre, "--modelo", idAgy(g.modelo, g.effort), "--cwd", base.cwd],
          // El mismo Electron/Node que el motor, como Node pelado. Agy no lee CLAUDE.md: lo recibe en el prefacio.
          { ...opciones, env: { ...base.env, ...cortesPuente, ELECTRON_RUN_AS_NODE: "1", TRAMA_AGY_PREFACIO: undefined, TRAMA_AGY_PREFACIO_ARCHIVO: prefacioArchivo, TRAMA_AGY_RELEVO: relevo } },
        )
      : spawnClaude(argvLider({ modelo: g.modelo, effort: g.effort, sid: g.sid, nombre: g.nombre, resume, modo: g.modo, local, ollama: extra.ollama, desde: extra.desde, rama: g.rama, relevo, mcpConfig: mcpClaude, cierreCupo, autocompact: tope, advisor: asesor, fast: g.fast, permisoAuto: g.permisoAuto, lineaSistema }), { ...opciones, env: { ...opciones.env, ...envTerminalAgentes(plat, terminal), TRAMA_NOTA_SESION: notaPropia } }, nacer);
  const x: Proc = { p, etiqueta, modelo: g.modelo, effort: g.effort, clase, local, tope, topeNota, asesor, ...(cuenta ? { cuenta: cuenta.id } : {}), ...(conCuentas ? { conCuentas: true } : {}), ...(g.ultracode && oficial ? { ultracode: true } : {}), ...(g.fast && (oficial || clase === "codex") ? { fast: true } : {}), ...(clase === "claude" && !local && !extra.ollama && argvFast(g.modelo, g.fast).length ? { fastArgv: true } : {}), ocupado: false, directos: [], turno: [], pedido: 0, avisado: 0, resto: "", stderr: "", trabajo: new Trabajo({ cwd: base.cwd }), adrede: false, libre: [], pedidos: new Map(), controles: new Map(), estilo: null, usoContexto: null, compactadoMs: 0, autoCompactEncolado: false, geminiNotaPedidaCiclo: false };
  procs.set(g.sid, x);
  // Ultracode va tras el arranque, por el mismo canal que el cambio en vivo (el argv no lo lleva): si Claude Code no lo acepta, queda apagado.
  if (x.ultracode)
    void ajustarUltracode(x, true).then((r) => {
      if (r.ok || r.sinRespuesta || procs.get(g.sid) !== x) return;
      delete g.ultracode;
      delete x.ultracode;
      void guardar();
      alCambio();
    });
  p.stdout!.setEncoding("utf8");
  p.stdout!.on("data", (trozo: string) => {
    x.arranque = false;
    const c = cortar(x.resto, trozo);
    x.resto = c.resto;
    for (const l of c.lineas) {
      const usoLinea = usoDeLineaStream(l, clase !== "claude");
      if (usoLinea !== null) {
        x.usoContexto = usoLinea;
        if (x.recienCompactado) {
          x.recienCompactado = false;
          g.dejo = usoLinea;
          void guardar();
        }
      }
      // Cada pedido contestado renueva el caché: a mitad de un turno la barra no espera al `fin`.
      const pd = pedidoDe(l);
      if (pd) {
        x.pedido = Math.floor(Date.now() / 1000);
        if (pd.ttl) g.cache_ttl_s = pd.ttl;
        if (x.pedido - x.avisado >= AVISO_CACHE_S) {
          x.avisado = x.pedido;
          alCambio();
        }
      }
      // El uso del plan: cada turno lo dice, y un líder de la app no tiene statusline que lo escriba.
      // (el de una cuenta agregada no es el de la de siempre: de ésas lo pide `pedirUsoCuentas`.)
      const lu = lecturaDe(l, Math.floor(Date.now() / 1000)) ?? oficialDe(l, Math.floor(Date.now() / 1000));
      if (lu && !x.cuenta) anotarUso(lu);
      // Lo que sale de esta línea para la escena de trabajo va después de sus eventos: el mensaje llega antes que su archivo entero.
      const escena = x.trabajo.linea(l);
      for (const e of parsearLinea(l)) {
        if (e.tipo === "aviso" && e.aviso.clase === "compacto") {
          x.compactadoMs = Date.now();
          g.compactado = Math.floor(x.compactadoMs / 1000);
          x.recienCompactado = true;
          void guardar();
          x.usoContexto = null;
          x.autoCompactEncolado = false;
          x.geminiNotaPedidaCiclo = false;
          // Los de Claude lo hacen con su hook (hook-compactando.mjs).
          if (clase !== "claude") void olvidarModoLider(g.sid, PA_STATE);
          dichoDesde.olvidar(g.sid);
        }
        // La marca de la lista (compactando.ts): en Claude la pone y la saca su hook. Se saca también al cerrar el turno, por si no llegó a compactar
        // (si falla, Claude no corre su PostCompact y la fila seguiría compactando hasta vencer).
        if (clase !== "claude" && e.tipo === "hace" && e.hace.que === "compactando") marcarCompactando(DIR_COMPACTANDO, g.sid, true);
        else if (e.tipo === "fin" || (clase !== "claude" && e.tipo === "aviso" && e.aviso.clase === "compacto")) marcarCompactando(DIR_COMPACTANDO, g.sid, false);
        if (e.tipo === "mensaje" && e.texto && (clase === "claude" || clase === "gemini" || clase === "codex") && !local && !extra.ollama && notaCompactarGuardado()) {
          const nota = extraerNotaDeTexto(e.texto);
          if (nota) {
            try {
              guardarNotaSiCambia(ESTADO, g.sid, nota);
            } catch (err) {
              silencio("nota-compactar-guardar")(err);
            }
          }
        }
        if (e.tipo === "replay") {
          // El eco de todo mensaje del usuario: sólo importa el de un "Mandar ya" (el resto no es noticia).
          const limpio = sinAviso(e.texto);
          const dicho = cuerpoDe(limpio);
          // Primero por `uuid`: lo que llegó mientras compactaba `claude` lo junta en un solo mensaje, y el eco del último trae todos
          // los textos pegados. Por texto, los puentes, que no lo devuelven.
          let k = e.uuid ? x.directos.findIndex((d) => d.uuid === e.uuid) : -1;
          if (k < 0) k = x.directos.findIndex((d) => d.texto === dicho.trim());
          if (k >= 0) {
            const [d] = x.directos.splice(k, 1);
            // Con la marca de quién lo mandó: si el límite rechaza el turno, se reenvía tal cual (cierre-chats.ts).
            x.turno.push(paraRelevo(d.dicho));
            alEv(g.sid, { tipo: "entregado", texto: d.texto });
          }
        } else if (e.tipo === "fin") {
          x.ocupado = false;
          clearTimeout(x.parando);
          x.pedidos.clear();
          preguntasChat.finTurno(g.sid);
          g.ultimo = Math.floor(Date.now() / 1000);
          // El TTL queda en el último pedido principal: el resultado acumula escrituras de todo el turno.
          // Una rama ya tiene su transcript: de acá en más se retoma como cualquier otro.
          delete g.rama;
          void guardar();
          // Punto de control: lo que tocó el turno. Los eventos del fin salen cuando está lista la foto, para que la vista ya lo encuentre.
          void puntos.despues(ESTADO, g.sid).finally(() => alEv(g.sid, { tipo: "puntos" }));
          alEv(g.sid, e);
          x.turno = [];
          alEv(g.sid, { tipo: "estado", ocupado: false, vivo: true });
          alCambio();
          for (const f of x.libre.splice(0)) f();
        } else if (e.tipo === "permiso" && e.herramienta === CONTESTAR_PREGUNTA) {
          // Anotar lo que la persona acaba de escribir no necesita su permiso: la cita la valida `preguntas-chat.ts`.
          p.stdin!.write(lineaPermiso(e.id, { behavior: "allow", updatedInput: e.input }, e.tool_use_id));
        } else if (e.tipo === "permiso" && autoaprueba(g.modo, e.herramienta, parsearGrok(g.modelo) ? null : g.modoPrevio, e.motivo ?? e.razon)) {
          console.warn(`trama: ${e.herramienta} autoaprobado en ${g.modo === "plan" ? "plan (venía de bypass)" : "bypass"} (decision_reason: ${e.razon ?? "-"}, blocked_path: ${e.ruta ?? "-"})`);
          p.stdin!.write(lineaPermiso(e.id, { behavior: "allow", updatedInput: e.input }, e.tool_use_id));
        } else if (e.tipo === "permiso") {
          const { input, ...resto } = e;
          x.pedidos.set(e.id, { input, tool_use_id: e.tool_use_id, herramienta: e.herramienta, preguntas: e.preguntas, ev: resto });
          preguntasChat.pregunto(g.sid, resto);
          alEv(g.sid, resto);
          // Un permiso o una pregunta sin contestar: el líder espera al usuario (electron/espera.ts).
          alCambio();
        } else {
          if (e.tipo === "control") {
            const f = x.controles.get(e.id);
            x.controles.delete(e.id);
            f?.(e);
          }
          if (e.tipo === "permisoFuera") {
            preguntasChat.retirar(g.sid, e.id);
            if (x.pedidos.delete(e.id)) alCambio();
          }
          // El resultado de una pregunta suelta es el aviso al modelo, no una respuesta: la vista recibe cómo va de verdad.
          if (e.tipo === "resultado") {
            const chat = preguntasChat.estadoDe(g.sid, e.id);
            if (chat) {
              alEv(g.sid, resultadoDePregunta(e.id, chat));
              continue;
            }
          }
          // Un turno que arranca solo (un mensaje directo que no pudo entrar a mitad del anterior, una `task_notification`) no
          // pasa por `mandar`: sin esto la app lo creería en reposo hasta su `result`.
          if (e.tipo === "hace" && e.hace.que === "pidiendo" && !x.ocupado) {
            x.ocupado = true;
            alEv(g.sid, { tipo: "estado", ocupado: true, vivo: true });
            alCambio();
          }
          if (e.tipo === "comandos" && e.lista.length) {
            if (clase === "gemini") {
              const lista = recordarComandosAgy(e.lista);
              alEv(g.sid, { tipo: "comandos", lista, agy: true });
              continue;
            }
            recordarComandos(e.lista);
          }
          if (e.tipo === "estilos") {
            // La respuesta al initialize sale antes de aplicar el estilo pendiente: manda el pendiente.
            if (e.lista && x.estilo) e.actual = x.estilo;
            else if (!e.lista) x.estilo = null;
            recordarEstilos(e.actual, e.lista);
          }
          if (e.tipo === "modo") {
            if (!manejaModos(clase)) continue;
            if (aplicarModo(g, e.modo)) void guardar();
          }
          // El parser no conoce al líder: la cuenta de antes (si Trama la cambió) la pone acá.
          if (e.tipo === "aviso" && e.aviso.clase === "cuenta") e.aviso.anterior = g.cuentaAnterior ?? null;
          alEv(g.sid, e);
        }
      }
      for (const e of escena) alEv(g.sid, e);
    }
  });
  p.stderr!.setEncoding("utf8");
  p.stderr!.on("data", (t: string) => {
    x.stderr = (x.stderr + t).slice(-2000);
  });
  // Se ignora: un EPIPE al escribir cuando ya salió lo cuenta el "exit".
  p.stdin!.on("error", () => {});
  // Como el Agent SDK: la respuesta trae los slash commands con descripción (el menú de "/").
  p.stdin!.write(lineaInicio(idPedido()));
  // Un `/output-style` que se pidió sin ningún líder vivo: antes del primer mensaje.
  if (estiloPendiente && clase === "claude") {
    p.stdin!.write(lineaEstilo(idPedido(), estiloPendiente));
    x.estilo = estiloPendiente;
    recordarEstilos(estiloPendiente, null);
    estiloPendiente = null;
  }
  const fin = (codigo: number | null, error: string | null, seMurio = false) => {
    barrerGrupo(p.pid);
    // Lo que hizo setsid (el Bash tool de Claude) sale del grupo: se barre por la etiqueta que heredó (electron/huerfanos.ts).
    barrerEtiqueta(etiqueta);
    if (procs.get(g.sid) !== x) return;
    procs.delete(g.sid);
    if (clase !== "claude") marcarCompactando(DIR_COMPACTANDO, g.sid, false);
    // Ya no tiene proceso: no es uno que trama se haya cortado con él vivo (`marcarCortados`).
    delete g.corriendo;
    const dijo = error === textoT("main.chatSinMemoria") ? "" : x.stderr.trim().split("\n").filter(Boolean).slice(-2).join(" · ");
    // Lo levantó Trama sola al arrancar y se cayó sin contestar: no es un fallo del líder, queda sin proceso pero retomable (escribirle lo relanza).
    if (seMurio && x.arranque) {
      seMurio = false;
      rastro(g.sid, "sin-motivo", `no pudo levantarse al arrancar Trama; sigue retomable (${(dijo || error || `código ${codigo}`).slice(0, 200)})`);
    }
    // Lo mataron o se cayó (no lo cerró la app): la barra lo marca Murió hasta que el usuario lo retome.
    if (seMurio) {
      g.murio = Math.floor(Date.now() / 1000);
      // `--resume` no encuentra la conversación: si está en la carpeta de otra cuenta, la vista ofrece retomarla con esa.
      if (/No conversation found with session ID/.test(dijo)) {
        const otra = cuentaConConversacion(g.sid, cuentasClaude(process.env, HOME), HOME, g.cuenta ?? "claude");
        if (otra) g.otraCuenta = otra;
        else delete g.otraCuenta;
      }
      const motivo = (dijo || error || (codigo === null ? "lo mataron (sin código de salida)" : `salió con el código ${codigo}`)).slice(0, 300);
      g.motivo = motivo;
    }
    void guardar();
    for (const f of x.libre.splice(0)) f();
    for (const f of x.controles.values()) f({ ok: false });
    x.controles.clear();
    const mal = !x.adrede && (x.ocupado || error !== null);
    if (x.reemplazo && !x.ocupado && !mal) {
      alCambio();
      return;
    }
    // "" = salió mal sin decir nada (la vista lo cuenta igual, con el código si hay).
    alEv(g.sid, { tipo: "salio", codigo, error: mal ? error || dijo : null });
    alEv(g.sid, { tipo: "estado", ocupado: false, vivo: false });
    // Lo que preguntaba al irse sigue abierto: ya no hay quien espere el resultado, la respuesta le va como mensaje.
    for (const ev of preguntasChat.soltar(g.sid)) alEv(g.sid, ev);
    alCambio();
  };
  // No se pudo ni lanzar (la carpeta ya no está, `claude` no existe): Murió con el motivo, no un líder callado.
  p.on("error", (e) => fin(null, textoSinArranque(e, clase === "claude" ? "Claude Code" : bin, base.cwd) ?? `${bin}: ${e.message}`, !x.adrede));
  p.on("exit", (code, senal) => {
    const cerrar = (dicho: string | null) => fin(code, code ? "" : dicho, murioProceso(x.adrede, code, code ? "" : null));
    if (senal !== "SIGKILL" || !unidad || x.adrede) return cerrar(null);
    // Un SIGKILL que no mandó Trama: si fue el sistema por falta de memoria (systemd lo anota en el scope), el chat lo dice y se puede retomar.
    void murioPorMemoria(unidad).then((si) => {
      if (si) log.escribir("aviso", "lider", `${g.sid}: el sistema lo cerró por falta de memoria (${unidad})`);
      cerrar(si ? textoT("main.chatSinMemoria") : null);
    });
  });
  return x;
}

/** Cuánto se espera a que un proceso salga solo al cerrarle el stdin, antes de SIGTERM. */
export const GRACIA_EOF_MS = 8_000;
/** Lo mismo al cerrar trama con un líder ocioso (sin turno en curso): no tiene nada que terminar, no hace falta esperar tanto. */
export const GRACIA_EOF_OCIOSO_MS = 2_000;
/** Cuánto se espera, como mucho, a las escrituras pendientes al cerrar trama; si siguen, se sigue y queda en el log. */
export const TOPE_ESCRITURAS_MS = 3_000;
/** Y cuánto después de SIGTERM, antes de SIGKILL (y de darlo por perdido). */
const GRACIA_TERM_MS = 5_000;

/**
 * Espera que un proceso ocioso salga (stdin cerrado). Con tope: si no sale en `graciaEofMs` (`GRACIA_EOF_MS`) va SIGTERM, y si tampoco
 * en `GRACIA_TERM_MS` más, SIGKILL; nunca queda colgado quien espera (cerrar, cambio de modelo, rebobinar, reiniciar ociosos).
 */
export function terminar(x: Pick<Proc, "p">, graciaEofMs = GRACIA_EOF_MS): Promise<void> {
  return new Promise((ok) => {
    const salio = () => x.p.exitCode !== null || x.p.signalCode !== null;
    if (salio()) return ok();
    const relojes: NodeJS.Timeout[] = [];
    const listo = () => {
      for (const r of relojes) clearTimeout(r);
      ok();
    };
    x.p.once("exit", listo);
    relojes.push(
      setTimeout(() => {
        if (salio()) return listo();
        try { x.p.kill("SIGTERM"); } catch { /* ya se fue */ }
        relojes.push(
          setTimeout(() => {
            try { x.p.kill("SIGKILL"); } catch { /* ya se fue */ }
            // Si ni SIGKILL lo saca (zombi en D), se lo da por perdido un momento después para no colgar a nadie.
            relojes.push(setTimeout(listo, 2_000));
          }, GRACIA_TERM_MS),
        );
      }, graciaEofMs),
    );
    try { x.p.stdin!.end(); } catch { /* stdin ya cerrado */ }
  });
}

/** Manda un `control_request` y espera su respuesta; `null` si no contesta a tiempo. */
function control(x: Proc, linea: (id: string) => string, ms = CONTROL_MS): Promise<{ ok: boolean; error?: string; contexto?: unknown; ultracode?: boolean | null } | null> {
  const id = idPedido();
  return new Promise((ok) => {
    const t = setTimeout(() => {
      x.controles.delete(id);
      ok(null);
    }, ms);
    x.controles.set(id, (r) => {
      clearTimeout(t);
      ok(r);
    });
    x.p.stdin!.write(linea(id));
  });
}

/**
 * "Actualizar límites": le pide a `claude` el uso del plan como lo dice claude.ai (`get_usage`, con
 * el login de la suscripción de `claude` mismo: nada de claves ni de llamar a la API desde acá). Por
 * el primer líder de la app vivo (el uso es de la cuenta: cualquiera sirve; a mitad de un turno
 * también contesta); si no hay, o no contesta (uno lanzado antes de actualizar `claude` puede no
 * conocerlo), por un `claude` de un rato. La respuesta la anota quien lee el stdout (`oficialDe`).
 * `true`: llegó el dato. Uno a la vez: el que pide mientras otro espera, espera ése.
 */
export function pedirUsoOficial(): Promise<boolean> {
  pidiendoUso ??= (async () => {
    const antes = oficiales;
    const x = [...procs.values()].find((y) => y.clase === "claude" && !y.cuenta && y.p.exitCode === null && y.p.signalCode === null);
    if (x && (await control(x, lineaUso, USO_VIVO_MS))?.ok && oficiales > antes) return true;
    await usoDeUnRato();
    return oficiales > antes;
  })().finally(() => {
    pidiendoUso = null;
  });
  return pidiendoUso;
}

/**
 * «Usar un reset de límite»: los resets que regala claude.ai (Full, Fable…) se gastan con `/limit-reset` de Claude Code, que
 * muestra los que hay, pregunta cuál y lo confirma en su propia pantalla. Trama no los lee ni los gasta (no llama a la API
 * con el login de nadie): abre `claude /limit-reset` en una terminal, en el home y con el entorno de un líder (sin
 * `ANTHROPIC_*`), y al cerrarla vuelve a pedir el uso, así el cupo se ve como quedó.
 */
export async function abrirLimiteReset(terminal: (argv: string[], env: NodeJS.ProcessEnv, cwd?: string) => Promise<{ err: string | null }>): Promise<{ err: string | null }> {
  const op = opcionesLider(process.env, HOME) as { cwd: string; env: NodeJS.ProcessEnv };
  const r = await terminal([CLAUDE, "/limit-reset"], op.env, op.cwd);
  await pedirUsoOficial();
  return { err: r.err };
}

/** El `get_usage` por un `claude` que arranca, contesta y sale (`argvUso`): sin turno, no gasta nada del plan. */
function usoDeUnRato(dir?: string, alLeer: (l: Lectura) => void = anotarUso): Promise<void> {
  const ID = "trama-uso";
  return new Promise((listo) => {
    let p: ChildProcess;
    try {
      const op = opcionesLider(process.env, HOME) as { cwd: string; env: NodeJS.ProcessEnv };
      p = spawnClaude(argvUso(), { ...op, ...(dir ? { env: entornoCuenta(op.env, dir) } : {}), stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    } catch (e) {
      log.escribir("aviso", "lider", `get_usage: ${(e as Error).message}`);
      return listo();
    }
    let resto = "";
    let hecho = false;
    const fin = () => {
      if (hecho) return;
      hecho = true;
      clearTimeout(t);
      p.stdin!.end();
      setTimeout(() => {
        if (p.exitCode === null && p.signalCode === null) p.kill("SIGTERM");
      }, USO_SALIR_MS).unref();
      listo();
    };
    const t = setTimeout(() => {
      log.escribir("aviso", "lider", `get_usage: sin respuesta en ${USO_RATO_MS / 1000} s`);
      fin();
    }, USO_RATO_MS);
    p.stdout!.setEncoding("utf8");
    p.stdout!.on("data", (trozo: string) => {
      const c = cortar(resto, trozo);
      resto = c.resto;
      for (const l of c.lineas) {
        const lu = oficialDe(l, Math.floor(Date.now() / 1000));
        if (lu) alLeer(lu);
        for (const e of parsearLinea(l))
          if (e.tipo === "control" && e.id === ID) {
            if (!e.ok) log.escribir("aviso", "lider", `get_usage: ${e.error || "error"}`);
            fin();
          }
      }
    });
    p.stdin!.on("error", () => {});
    p.on("error", (e) => {
      log.escribir("aviso", "lider", `get_usage: ${e.message}`);
      fin();
    });
    p.on("exit", fin);
    // Como el Agent SDK: primero el initialize.
    p.stdin!.write(lineaInicio(`${ID}-inicio`));
    p.stdin!.write(lineaUso(ID));
  });
}

let usoLlenoTs = 0;

/**
 * Con la cuenta de siempre guardada al 100 % y sin confirmar hace rato, pide el uso oficial: si el cupo volvió antes de la hora, `pa` vuelve a
 * lanzar sin esperar al reinicio. A lo sumo un pedido cada `USO_FRESCO_S`, conteste o no. `true`: llegó un dato nuevo.
 */
export function confirmarUsoLleno(ahora = Math.floor(Date.now() / 1000)): Promise<boolean> {
  if (ahora - usoLlenoTs < USO_FRESCO_S || !llenoSinConfirmar(leerUsoClaude(PA_STATE, null), ahora)) return Promise.resolve(false);
  usoLlenoTs = ahora;
  return pedirUsoOficial();
}

/** Cada cuántos s se vuelve a pedir el uso de las cuentas agregadas (salvo `forzar`): cada pedido arranca un `claude`. */
const USO_CUENTAS_S = 300;
let usoCuentasTs = 0;
let pidiendoCuentas: Promise<boolean> | null = null;

/**
 * El uso de cada cuenta agregada de Claude, por un `claude` de un rato con su `CLAUDE_CONFIG_DIR`, a
 * `<PA_STATE>/cuentas/<id>/uso.json` (lo que lee `reparto --cupos`). Sin statusline de esa cuenta es la única fuente.
 * `true`: se guardó alguno nuevo.
 */
export function pedirUsoCuentas(forzar = false): Promise<boolean> {
  const ahora = Math.floor(Date.now() / 1000);
  if (!forzar && ahora - usoCuentasTs < USO_CUENTAS_S) return Promise.resolve(false);
  pidiendoCuentas ??= (async () => {
    usoCuentasTs = ahora;
    let nuevo = false;
    for (const c of cuentasClaude(process.env, HOME)) {
      let lectura: Lectura | null = null;
      await usoDeUnRato(c.dir, (l) => {
        lectura = juntar(lectura, l);
      });
      const l = lectura as Lectura | null;
      if (!l || (!l.five_hour && !l.seven_day && !l.por_modelo?.length)) continue;
      const f = archivoUsoCuenta(PA_STATE, c.id);
      await mkdir(path.dirname(f), { recursive: true });
      await escribirAtomico(f, JSON.stringify(usoParaReparto(l))).then(() => (nuevo = true), silencio("lider"));
    }
    return nuevo;
  })().finally(() => {
    pidiendoCuentas = null;
  });
  return pidiendoCuentas;
}

/**
 * Otro modelo o esfuerzo con el proceso vivo y ocioso: `set_model` y
 * `apply_flag_settings` (sin relanzar). `false`: no contestó (o salió); hay que
 * relanzar. Si `claude` rechaza el modelo, el error sube tal cual.
 */
async function cambiarEnVivo(x: Proc, modelo: string, effort: string, enTurno = false): Promise<boolean> {
  // Lo de un local va en el entorno (adónde habla, su esfuerzo): de o hacia un local, se relanza.
  if (x.local || localDe(modelo)) return false;
  // Gemini y Ollama también van en el proceso (el puente, o el endpoint en el entorno): otro modelo de esas clases es relanzar.
  if (x.clase !== "claude" || claseDeModelo(modelo) !== "claude") return false;
  // El tope de «Contexto antes de compactar» y el asesor (`--advisor`) van en el argv: otra familia con otro tope u otro asesor se relanza
  // (`--resume`). A mitad de un turno no se puede relanzar: el modelo cambia ya, el turno termina con el tope y el asesor de antes y el
  // próximo mensaje relanza (`desfasado`).
  if (!enTurno && x.modelo !== modelo && desfasado({ ...x, modelo })) return false;
  // El asesor que queda puede no ser más fuerte que el modelo nuevo (Opus → Fable con Fable de asesor): `claude` lo acepta igual
  // (probado con un `claude` real, 2026-11-21) y el turno sigue con el modelo nuevo; el próximo mensaje relanza con el asesor que corresponde.
  if (x.modelo !== modelo) {
    const r = await control(x, (id) => lineaModelo(id, modelo));
    if (!r || (!r.ok && !r.error)) return false;
    if (!r.ok) throw errorT("main.modeloRechazado", { v: modelo, error: r.error! });
    x.modelo = modelo;
  }
  if (x.effort !== effort) {
    const r = await control(x, (id) => lineaEffort(id, effort));
    if (!r?.ok) return false;
    x.effort = effort;
    // Un `effortLevel` apaga Ultracode (como `/effort <nivel>` en Claude Code): si estaba prendido, se vuelve a pedir.
    if (x.ultracode) void ajustarUltracode(x, true);
  }
  return true;
}

/** Cómo salió pedirle a `claude` que prenda o apague Ultracode: `sinRespuesta` si no contestó a tiempo (no se sabe); `motivo` es lo que dijo `claude` (puede venir vacío). */
type ResultadoAjuste = { ok: boolean; motivo?: string; sinRespuesta?: boolean };

/**
 * Prende o apaga Ultracode en la sesión viva y comprueba que quedó en vigor: `apply_flag_settings` contesta `success` también con un modelo que no lo
 * soporta o con los flujos apagados, así que después se mira `get_settings` (`applied.ultracode`). Si no quedó, lo deja apagado también del lado de `claude`.
 */
async function ajustarUltracode(x: Proc, valor: boolean): Promise<ResultadoAjuste> {
  const r = await control(x, (id) => lineaAjustes(id, { ultracode: valor }));
  if (!r) return { ok: false, sinRespuesta: true };
  if (!r.ok) return { ok: false, motivo: r.error ?? "" };
  if (!valor) return { ok: true };
  const v = await control(x, lineaAjustesVigentes);
  // Una versión que no dice `applied` (`ultracode` ausente): se cree el `success`.
  if (v?.ok && v.ultracode === false) {
    await control(x, (id) => lineaAjustes(id, { ultracode: false }));
    return { ok: false, motivo: "" };
  }
  return { ok: true };
}

/**
 * Ultracode y Fast de un líder de la app (modelos oficiales de Anthropic; Fast también en uno de ChatGPT, desde su próximo turno). Con proceso, se aplican en vivo (`apply_flag_settings`) y, si `claude` no los
 * acepta, no se guarda nada y se devuelve el motivo; sin proceso (dormido), sólo se guardan y valen desde el próximo arranque. Se pueden cambiar a mitad
 * de un turno: valen desde su próximo pedido a la API.
 */
export async function cambiarExtras(sid: string, x: unknown): Promise<{ ok: boolean; motivo?: string }> {
  const d = x as { ultracode?: unknown; fast?: unknown } | null;
  const ultracode = typeof d?.ultracode === "boolean" ? d.ultracode : undefined;
  const fast = typeof d?.fast === "boolean" ? d.fast : undefined;
  if (ultracode === undefined && fast === undefined) throw errorT("main.extrasDato");
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (!g) throw errorT("main.noEsDeLaApp");
  const codex = soportaFastCodex(g.modelo) && ultracode === undefined;
  if (!codex && (!esClaudeOficial(g.modelo) || claseDeModelo(g.modelo) !== "claude")) throw errorT("main.extrasNoClaude");
  const p = procs.get(sid);
  const vivo = !!p && (p.clase === "codex" || (p.clase === "claude" && !p.local)) && p.p.exitCode === null && p.p.signalCode === null;
  if (ultracode !== undefined && vivo) {
    const r = await ajustarUltracode(p!, ultracode);
    if (!r.ok) return { ok: false, motivo: r.sinRespuesta ? "" : (r.motivo ?? "") };
  }
  if (fast !== undefined && vivo) {
    const r = await control(p!, (id) => lineaAjustes(id, { fast }));
    if (!r?.ok) return { ok: false, motivo: r?.error ?? "" };
  }
  for (const [k, v] of [["ultracode", ultracode], ["fast", fast]] as const) {
    if (v === undefined) continue;
    if (v) g[k] = true;
    else delete g[k];
    if (p) {
      if (v) p[k] = true;
      else delete p[k];
    }
  }
  await guardar();
  alCambio();
  return { ok: true };
}

/** «Me voy a dormir» (`x`: hasta cuándo y qué puede decidir solo) o «ya volví» (`null`). Los días enteros van al plan de ausencia de `pa`. */
export async function cambiarAusencia(sid: string, x: unknown): Promise<{ ausencia: Ausencia | null }> {
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (!g) throw errorT("main.noEsDeLaApp");
  const desde = Math.floor(Date.now() / 1000);
  const nueva = x == null ? null : ausenciaSana({ ...(x as object), desde, dias: undefined });
  if (x != null && !nueva) throw errorT("main.ausenciaDato");
  if (g.ausencia?.dias) quitarAusentes(g.ausencia.dias);
  if (nueva) {
    const dias = sumarAusentes(diasEnteros(nueva.desde, nueva.hasta));
    g.ausencia = { ...nueva, ...(dias.length ? { dias } : {}) };
  } else delete g.ausencia;
  await guardar();
  alCambio();
  return { ausencia: g.ausencia ?? null };
}

/** ¿El tope, el asesor o el Fast del proceso (van en su argv) no son los que corresponden? Pasa tras cambiar de familia a mitad de un turno, o al apagar Fast. */
function desfasado(x: Pick<Proc, "modelo" | "tope" | "asesor" | "fast" | "fastArgv"> & { clase?: Clase }): boolean {
  const topeCambia = x.clase === "gemini" || x.clase === "codex" ? false : (x.tope ?? null) !== topeDeLider(x.modelo);
  return topeCambia || (x.asesor ?? null) !== asesorDeLider(x.modelo, entornoLider(process.env, HOME), HOME) || fastDesfasado(x);
}

/** ¿Hay un proceso vivo con esta sesión que no es de la app? (terminal, otra trama). */
async function ajeno(sid: string): Promise<boolean> {
  const mio = procs.get(sid)?.p.pid;
  return (await sesionesVivas()).some((s) => s.id === sid && s.pid !== mio);
}

/**
 * Qué se puede hacer con un líder ahora (para la cola, electron/cola.ts): escribirle, esperar
 * a que termine el turno (el de la app o el de la terminal), traerlo de la terminal o retomarlo.
 */
export async function disponible(sid: string): Promise<"app" | "ocupado" | "terminal" | "terminalOcupada" | "nadie" | "celular"> {
  const p = procs.get(sid);
  if (mandando.has(sid) || p?.ocupado) return "ocupado";
  const otras = (await sesionesVivas()).filter((s) => s.id === sid && s.pid !== p?.p.pid);
  // Desde el celular (Remote Control): no se le escribe desde Trama, ni se trae ni se espera.
  if (otras.length && otras.every((s) => s.remota)) return "celular";
  if (otras.length) return otras.some((s) => s.status !== "idle") ? "terminalOcupada" : "terminal";
  return (await lideresApp()).some((l) => l.sid === sid) ? "app" : "nadie";
}

/** ¿Lo tiene abierto el celular (Remote Control) y no un proceso de la app? Sólo se lee. */
export async function seguidoDesdeCelular(sid: string): Promise<boolean> {
  const mio = procs.get(sid)?.p.pid;
  return (await sesionesVivas()).some((s) => s.id === sid && s.remota && s.pid !== mio);
}

/** El texto de un envío; puede ir vacío si lleva imágenes (B26). */
const textoDe = (t: unknown, imagenes: readonly Imagen[] = []) => {
  const s = String(t ?? "");
  if (!s.trim() && !imagenes.length) throw errorT("main.mensajeVacio");
  return s;
};

const sueltoDe = (que: "modelo" | "effort", v: unknown) => {
  const s = String(v ?? "");
  if (!s || s.startsWith("-") || /[\s\0]/.test(s)) throw errorT(que === "modelo" ? "main.modeloRaro" : "main.effortRaro", { v: String(v) });
  return s;
};

const modoDe = (m: unknown): Modo => {
  if (m == null) return MODO_DEFAULT;
  if (!esModo(m)) throw errorT("main.modoRaro", { v: String(m) });
  return m;
};

/** Un envío para la cola, validado como lo valida `mandar`: lo que no sirve se rechaza al encolar, no al salir. */
export function paraCola(x: { sid?: unknown; texto?: unknown; imagenes?: unknown; modelo?: unknown; effort?: unknown; modo?: unknown; nombre?: unknown }) {
  const sid = String(x?.sid);
  if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid });
  const imagenes = imagenesDe(x.imagenes);
  return {
    sid,
    item: {
      texto: textoDe(x.texto, imagenes),
      modelo: sueltoDe("modelo", x.modelo),
      effort: sueltoDe("effort", x.effort),
      ...(imagenes.length ? { imagenes: [...imagenes] } : {}),
      ...(x.modo == null ? {} : { modo: modoDe(x.modo) as string }),
      ...(typeof x.nombre === "string" && x.nombre ? { nombre: x.nombre } : {}),
    },
  };
}

/** Lo elegido en la caja de un líder (modelo y esfuerzo), validado como lo valida `mandar`, para la cola. */
export function paraSeleccion(x: { sid?: unknown; modelo?: unknown; effort?: unknown }) {
  const sid = String(x?.sid);
  if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid });
  return { sid, seleccion: { modelo: sueltoDe("modelo", x.modelo), effort: sueltoDe("effort", x.effort) } };
}

/**
 * Otro modelo o esfuerzo elegido en la caja de un líder de la app: se aplica ya, sin esperar al próximo mensaje (`set_model` y
 * `apply_flag_settings` valen desde el próximo pedido a la API, también a mitad de un turno o con una tarea de fondo que lo retome).
 * Sólo si se puede en vivo (`cambiarEnVivo`: mismo motor; a mitad de un turno, un asesor que siga siendo más fuerte); si no, queda para el
 * próximo mensaje como antes. `true`: se aplicó.
 */
export function cambiarEnTurno(sid: string, s: { modelo: string; effort: string }): Promise<boolean> {
  // De a uno por líder: A → B → A seguidos tienen que terminar en A (el segundo no ve el primero hasta que `claude` contesta).
  const antes = cambiosEnTurno.get(sid) ?? Promise.resolve(false);
  const este = antes.catch(() => false).then(() => cambiarYa(sid, s));
  cambiosEnTurno.set(sid, este);
  void este.finally(() => {
    if (cambiosEnTurno.get(sid) === este) cambiosEnTurno.delete(sid);
  });
  return este;
}
const cambiosEnTurno = new Map<string, Promise<boolean>>();

async function cambiarYa(sid: string, s: { modelo: string; effort: string }): Promise<boolean> {
  const p = procs.get(sid);
  // Ocioso también (esperando una tarea de fondo, que puede retomar sola): con las reglas de siempre, sin relanzar; lo que no se pueda en
  // vivo va con el próximo mensaje.
  if (!p || (p.modelo === s.modelo && p.effort === s.effort) || bloqueadoPorEntrenar(s.modelo)) return false;
  // Siempre como «en turno»: ocioso puede estar esperando una tarea de fondo que lo retoma sin mensaje nuevo (y relanzar la perdería).
  const ok = await cambiarEnVivo(p, s.modelo, s.effort, true).catch(() => false);
  // Aunque sólo haya entrado una parte (el modelo sí, el esfuerzo no), lo guardado sigue al proceso: la vista deja de marcarlo pendiente.
  const g = guardados?.find((l) => l.sid === sid);
  if (g && procs.get(sid) === p && (g.modelo !== p.modelo || g.effort !== p.effort)) {
    g.modelo = p.modelo;
    g.effort = p.effort;
    await guardar();
    alCambio();
  }
  return ok;
}

/**
 * La carpeta donde arranca un líder nuevo (el campo "Carpeta" de la caja): absoluta (o `~`, `~/x`), que exista y sea un
 * directorio. Vacía o el home: `undefined` (el líder de siempre, en `~`). Tira con el motivo; nada se crea.
 */
export async function carpetaDe(v: unknown, home = HOME): Promise<string | undefined> {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string" || v.includes("\0")) throw errorT("main.carpetaRara");
  let c = v.trim();
  if (!c) return undefined;
  if (c === "~" || c.startsWith("~/")) c = path.join(home, c.slice(1));
  if (!path.isAbsolute(c)) throw errorT("main.carpetaRelativa", { v: c.slice(0, 120) });
  c = path.resolve(c);
  const st = await stat(c).catch(() => null);
  if (!st) throw errorT("main.carpetaNoExiste", { v: c.slice(0, 120) });
  if (!st.isDirectory()) throw errorT("main.carpetaNoEsCarpeta", { v: c.slice(0, 120) });
  return c === path.resolve(home) ? undefined : c;
}

/**
 * Un líder nuevo con su primer mensaje. Carpeta: la que viene en `carpeta` (elegida a mano, manda siempre); si no viene y `auto` es
 * `true`, el proyecto que nombra el mensaje (`carpeta-auto.ts`, con el registry de esta máquina); si tampoco, `~`. Devuelve su session_id.
 */
export async function nuevo(x: { modelo: string; effort: string; texto: string; imagenes?: unknown; modo?: string; rol?: string; carpeta?: unknown; auto?: unknown; cuenta?: unknown; ultracode?: unknown; fast?: unknown; permisoAuto?: boolean; remitente?: Remitente; desde?: Aparato }, de?: { sid: string; origen: Origen; ausencia?: Ausencia }): Promise<string> {
  const imagenes = imagenesDe(x.imagenes);
  const texto = textoDe(x.texto, imagenes);
  const modo = modoDe(x.modo);
  const aMano = await carpetaDe(x.carpeta);
  const cwd = aMano ?? (x.auto === true && !(typeof x.carpeta === "string" && x.carpeta.trim()) ? await carpetaAuto(texto, HOME).catch(() => undefined) : undefined);
  const { modelo, effort } = normalizar(sueltoDe("modelo", x.modelo), sueltoDe("effort", x.effort));
  // La cuenta: la que se eligió en la caja o, sin elegir, la principal de ahora (`cuentas preferir`). Elegir otra la deja fija.
  const principal = preferidaClaude(process.env, HOME);
  const cuenta = x.cuenta === undefined ? principal : cuentaPedida(x.cuenta);
  const cuentaFija = cuenta !== principal;
  const extra = await extraDe(modelo, cwd);
  // Uno local, con su modelo ya servido antes de anotarlo: si no entra en la GPU, no queda un líder sin conversación.
  let local = await servirLocal(modelo);
  if (local) local = await conContexto(local, cwd);
  const ls = await lideresApp();
  const g: Guardado = {
    sid: de?.sid ?? randomUUID(),
    nombre: nombreNuevo(),
    modelo,
    effort,
    creado: Math.floor(Date.now() / 1000),
    ultimo: 0,
    cache_ttl_s: null,
    modo,
    ...(de ? { origen: de.origen, ...(de.ausencia ? { ausencia: de.ausencia } : {}) } : {}),
    ...(cwd ? { cwd } : {}),
    ...(cuenta ? { cuenta } : {}),
    cuentaFija,
    // Lo que se dejó prendido en la caja antes del primer mensaje (sólo con un modelo oficial de Anthropic).
    ...(x.ultracode === true && esClaudeOficial(modelo) ? { ultracode: true } : {}),
    ...(x.fast === true && (esClaudeOficial(modelo) || soportaFastCodex(modelo)) ? { fast: true } : {}),
    ...(x.permisoAuto === true ? { permisoAuto: true as const } : {}),
    ...(x.rol === "analista" ? { rol: "analista" as const } : {}),
  };
  ls.push(g);
  await guardar();
  anotarCarpeta(cwd, silencio("proyectos"));
  const modo1 = await modoDelante(g.sid, claseDeModelo(modelo), texto);
  const dicho = await paraModelo(texto, x.remitente);
  const p = lanzar(g, false, local, extra);
  p.ocupado = true;
  p.turno = [paraRelevo(dicho)];
  p.p.stdin!.write(lineaUsuario(modo1 + notaDelante(g, texto, x) + dicho, imagenes));
  alEv(g.sid, { tipo: "estado", ocupado: true, vivo: true });
  alCambio();
  return g.sid;
}

/**
 * Escribirle a un líder de la app. Si su proceso no está, se relanza con
 * `--resume`; si cambió modelo o esfuerzo, se cambian en vivo (`set_model`,
 * `apply_flag_settings`) y, si no contesta, se relanza con los nuevos.
 * Ocupado: rechaza (lo que el usuario manda mientras tanto va a la cola, electron/cola.ts).
 */
export async function mandar(x: { sid: string; texto: string; imagenes?: unknown; modelo: string; effort: string; empezar?: unknown } & ConNota): Promise<string | null> {
  // Dos a la vez (doble Enter con el proceso muerto) relanzaban dos `claude --resume`
  // con la misma sesión: el segundo pisaba al primero en `procs` y el otro quedaba huérfano.
  const sid = String(x.sid);
  if (mandando.has(sid)) throw errorT("main.respondiendo");
  mandando.add(sid);
  try {
    // La caché venció y la persona eligió empezar con resumen (cache-pregunta.ts): devuelve el sid del líder nuevo si lo hubo.
    if (x.empezar === "resumen") return await mandarConResumen(x);
    await mandarYa(x);
    return null;
  } finally {
    mandando.delete(sid);
  }
}

/**
 * «Empezar con resumen»: en vez de releer toda la sesión con la caché vencida, el mensaje abre una sesión fresca que recibe el relevo
 * compacto (relevo-motor.ts) de lo hablado hasta ahora. Gemini, dsh y opencode siguen en el mismo líder (como Volver acá en el último
 * mensaje: se aparta su sesión y se anota un corte vacío). Claude no puede reabrir un `--session-id` ya usado: sigue en un líder nuevo
 * (como una rama con relevo) y devuelve su sid. Sin nada hablado, con un cambio de motor de por medio o en un local, es un mandar normal.
 */
async function mandarConResumen(x: { sid: string; texto: string; imagenes?: unknown; modelo: string; effort: string } & ConNota): Promise<string | null> {
  const sid = String(x.sid);
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (!g) throw errorT("main.noEsDeLaApp");
  const { modelo, effort } = normalizar(sueltoDe("modelo", x.modelo), sueltoDe("effort", x.effort));
  const fam = familiaDeModelo(g.modelo);
  const normal = async () => (await mandarYa(x), null);
  if (!rebobinable(g.modelo) || !rebobinable(modelo) || familiaDeModelo(modelo) !== fam) return normal();
  const p = procs.get(sid);
  if (p?.ocupado) throw errorT("main.respondiendo");
  if (await ajeno(sid)) throw errorT("main.otroProceso");
  const conv = conVista(g) ? await convUnida(g) : await convDe(`${sid}#${fam}`, await transcriptFamilia(sid, fam, g.cwd));
  const k = conv.todos.findLastIndex((m) => !!m.uuid);
  if (k < 0) return normal();
  const uuid = conv.todos[k].uuid!;
  if (fam !== "claude") {
    await rebobinarRelevo({ g, fam, conv, k }, { ...x, uuid, modelo, effort });
    return null;
  }
  const nuevo = await ramificarRelevo(sid, uuid, modelo, effort, g, fam);
  await seguirNombre(sid, nuevo);
  await mandar({ sid: nuevo, texto: x.texto, imagenes: x.imagenes, modelo, effort, ...(x.nota ? { nota: x.nota.replaceAll(sid, nuevo) } : {}), ...(x.remitente ? { remitente: x.remitente } : {}), ...(x.desde ? { desde: x.desde } : {}) });
  return nuevo;
}

/**
 * El chat sigue en un líder nuevo (no es una rama que se pidió: «Empezar con resumen», o editar antes de una compactación): se
 * lleva el nombre, a mano o automático, y el fijado arriba. `origen` se queda: con el automático, el «↳ » lo distingue del chat que quedó atrás.
 */
async function seguirNombre(de: string, a: string): Promise<void> {
  // En el chat de antes ya no se contesta: la tarjeta se va de todas las vistas y sigue en el nuevo.
  for (const x of preguntasChat.mover(de, a)) avisarPregunta(de, x);
  await titulosFijos.heredar(de, a);
  const aMano = (await nombresChats.leer()).titulos[de];
  if (aMano) await nombresChats.titulo(a, aMano);
  await nombresChats.relevarAnclado(de, a);
  alCambio();
}

/**
 * Cambia la cuenta de Claude de un líder de la app (la elige la persona en el selector junto al modelo; una distinta de la principal queda fija). Con el turno
 * en curso no se puede; si tiene proceso se lo cierra y el próximo mensaje lo relanza con `--resume` y la carpeta de la nueva cuenta
 * (las sesiones son las mismas: `projects` es un enlace a `~/.claude`). `""` o `claude`: la de siempre.
 */
export async function cambiarCuenta(sid: string, cuenta: unknown): Promise<void> {
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (!g) throw errorT("main.noEsDeLaApp");
  const nueva = cuentaPedida(cuenta);
  const p = procs.get(sid);
  if (p?.ocupado || mandando.has(sid)) throw errorT("main.respondiendo");
  // Elegir la principal es volver a seguirla; cualquier otra queda fija en este chat.
  const fija = nueva !== preferidaClaude(process.env, HOME);
  if (nueva === g.cuenta) {
    if (cuentaAMano(g) === fija) return;
    g.cuentaFija = fija;
    await guardar();
    return;
  }
  g.cuentaFija = fija;
  // La de antes: el aviso de razonamiento de otra cuenta (el próximo mensaje) ofrece volver a ella.
  g.cuentaAnterior = g.cuenta ?? "claude";
  if (nueva) g.cuenta = nueva;
  else delete g.cuenta;
  delete g.otraCuenta;
  await guardar();
  if (p) {
    p.adrede = true;
    rastro(sid, "sin-motivo", "se cierra su proceso por el cambio de cuenta; el próximo mensaje lo relanza");
    await terminar(p);
  }
  alCambio();
}

/** El modelo y el esfuerzo con los que corre el líder de la app (para un mensaje automático que no los cambia); `null`: no tiene proceso nuestro. */
export function seleccionDe(sid: string): { modelo: string; effort: string } | null {
  const p = procs.get(sid);
  return p ? { modelo: p.modelo, effort: p.effort } : null;
}

/** Con qué modelo y esfuerzo le sale a un líder un mensaje que no escribió el usuario (el MCP de Trama): los de su proceso, o los guardados. */
export async function seleccionGuardadaDe(sid: string): Promise<{ modelo: string; effort: string } | null> {
  const g = (await lideresApp()).find((l) => l.sid === sid);
  return seleccionDe(sid) ?? (g ? { modelo: g.modelo, effort: g.effort } : null);
}

/** ¿Se le puede mandar algo a mitad de su turno? Un proceso de la app ocupado y con canal (los modelos locales no lo tienen). Lo usa la cola (electron/cola.ts). */
export function puedeEnTurno(sid: string): boolean {
  const p = procs.get(sid);
  return !!p?.ocupado && !p.local && !mandando.has(sid);
}

/**
 * Entrega a mitad de turno: es lo que hace la cola por defecto con lo que el usuario escribe mientras el líder trabaja (todo junto, en un solo
 * mensaje; ya no hace falta un "Mandar ya" aparte). El mensaje sale al stdin del `claude` aunque esté a mitad de un turno. El CLI lo guarda y lo entrega en el próximo límite de
 * `tool_result`, sin cortar la herramienta en curso (puede tardar lo que ella); si no hay herramienta, corre como turno propio al terminar el actual.
 * Sólo con un proceso de `claude` ocupado de la app; el modelo y el esfuerzo del turno no cambian (lo que el usuario eligió de otro se aplica en el próximo turno); sin turno en curso es un
 * `mandar` normal (ahí sí se cambian). Gemini y dsh: el puente (agy-puente.ts, dsh-puente.ts) corta a agy / dsh en el próximo límite de paso y retoma su conversación con el mensaje; los modelos locales no tienen canal: error claro.
 */
export async function mandarDirecto(x: { sid: string; texto: string; imagenes?: unknown; modelo: string; effort: string } & ConNota): Promise<void | "normal"> {
  const sid = String(x.sid);
  const p = procs.get(sid);
  const suelta = x.persona === true && frenadoPorPregunta(sid);
  if (p?.local && !suelta) throw errorT("main.sinDirecto");
  // Ya no hay turno: salió como uno propio (`"normal"`, la cola no espera su eco a mitad de turno).
  if (!p?.ocupado || mandando.has(sid)) {
    await mandar(x);
    return "normal";
  }
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (!g) throw errorT("main.noEsDeLaApp");
  // Un modelo o esfuerzo distinto del que corre el turno no se cambia a mitad de turno: el mensaje entra con el del turno y lo elegido
  // queda para el próximo (la caja lo conserva, y la cola lo toma al desencolar). Sólo se valida que sea un valor sano.
  normalizar(sueltoDe("modelo", x.modelo), sueltoDe("effort", x.effort));
  // Pudo terminar el turno o salir el proceso mientras se leía la lista: entonces sí es un mensaje normal.
  if (procs.get(sid) !== p || !p.ocupado) {
    await mandar(x);
    return "normal";
  }
  // A mitad de un turno el mensaje lo recibe el modelo que está corriendo, no el elegido en la caja.
  exigirSinEntrenar(p.modelo);
  const imagenes = imagenesDe(x.imagenes);
  const texto = textoDe(x.texto, imagenes);
  const dicho = await paraModelo(texto, x.remitente);
  const uuid = randomUUID();
  p.directos.push({ uuid, texto: texto.trim(), dicho });
  // El puente de Gemini lo entrega en el próximo límite de paso de agy (corta a agy y sigue en la misma conversación) y devuelve el eco.
  // El de Codex no corta el turno: lo pone primero en el que sigue y ahí devuelve el eco.
  p.p.stdin!.write(lineaUsuario(notaDelante(g, texto, x) + dicho, imagenes, p.clase === "gemini" || p.clase === "dsh" || p.clase === "opencode" || p.clase === "codex" || p.clase === "grok", uuid));
  // Primero el mensaje y después soltar la pregunta: `claude` lo entrega junto con el resultado de la herramienta que esperaba.
  if (x.persona) soltarPreguntas(sid, p);
}

/** ¿El turno está parado en una AskUserQuestion? Un mensaje de la persona no espera detrás de ella. */
export const frenadoPorPregunta = (sid: string): boolean => [...(procs.get(sid)?.pedidos.values() ?? [])].some((q) => q.preguntas);

/** Saca al líder de la espera sin darle una respuesta: la pregunta sigue abierta en el chat (preguntas-chat.ts). */
function soltarPreguntas(sid: string, p: Proc) {
  for (const [id, q] of [...p.pedidos]) {
    if (!q.preguntas) continue;
    p.pedidos.delete(id);
    const evs = preguntasChat.soltar(sid, id);
    p.p.stdin!.write(lineaPermiso(id, { behavior: "deny", message: SUELTA }, q.tool_use_id));
    for (const ev of evs) alEv(sid, ev);
  }
  alCambio();
}

/**
 * Los que acaban de traerse de una terminal, o de retomarse tras morir sin cerrar: su próximo mensaje lleva el
 * aviso de recoger a sus workers (`avisoTraido`, con el motivo que lo trajo).
 */
const recienTraidos = new Map<string, "terminal" | "murio">();
let workersVivos: (sid: string) => number = () => 0;
/** Cuántos workers de `pa` vivos tiene un líder (lo sabe nucleo.ts, que lee `pa --hilos`). */
export const ponerWorkersVivos = (fn: typeof workersVivos) => void (workersVivos = fn);

/** Los sids con un `mandar` a mitad de camino (esperando `ajeno`, el cambio en vivo o el relanzar). */
const mandando = new Set<string>();

async function mandarYa(x: { sid: string; texto: string; imagenes?: unknown; modelo: string; effort: string } & ConNota): Promise<void> {
  const imagenes = imagenesDe(x.imagenes);
  const texto = textoDe(x.texto, imagenes);
  const g = (await lideresApp()).find((l) => l.sid === x.sid);
  if (!g) throw errorT("main.noEsDeLaApp");
  const { modelo, effort } = normalizar(sueltoDe("modelo", x.modelo), sueltoDe("effort", x.effort));
  exigirSinEntrenar(modelo);
  // Un modelo de otro motor: la conversación sigue acá mismo (mismo líder), con una sesión nueva del motor que toca y lo hablado como relevo.
  const cruza = familiaDeModelo(g.modelo) !== familiaDeModelo(modelo);
  let p = procs.get(g.sid);
  if (p?.ocupado) throw errorT("main.respondiendo");
  if (await ajeno(g.sid)) throw errorT("main.otroProceso");
  // Antes de tocar nada: un modelo que no se puede lanzar (un `dsh:` mal armado, un Ollama que ya no está) falla acá y deja todo como estaba.
  let extraCruce = cruza ? await extraDe(modelo, g.cwd) : undefined;
  let local: Local | undefined;
  if (localDe(modelo)) {
    // Cargar el modelo puede tardar un minuto: mientras, el líder se ve trabajando.
    alEv(g.sid, { tipo: "estado", ocupado: true, vivo: !!p });
    try {
      local = await servirLocal(modelo);
    } catch (e) {
      alEv(g.sid, { tipo: "estado", ocupado: false, vivo: !!procs.get(g.sid) });
      throw e;
    }
    p = procs.get(g.sid);
    if (p?.ocupado) throw errorT("main.respondiendo");
    const mismosNiveles = (a?: readonly string[], b?: readonly string[]) =>
      (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((v, i) => v === b?.[i]);
    const cambiaLocal = p?.local?.url !== local!.url || p?.local?.ctx !== local!.ctx || !mismosNiveles(p?.local?.niveles, local!.niveles);
    // Lo del usuario va en el prompt de un proceso nuevo: se lee sólo si éste se va a (re)lanzar.
    if (!p || p.modelo !== modelo || p.effort !== effort || cambiaLocal) {
      local = await conContexto(local!, g.cwd);
      p = procs.get(g.sid);
      if (p?.ocupado) throw errorT("main.respondiendo");
    }
    // Con otro contexto o niveles cargados (se guardó otro `-c` o se levantó ocioso sin `/props`), su `claude` tiene el entorno viejo: se relanza.
    if (p && cambiaLocal) {
      p.adrede = true;
      p.reemplazo = true;
      await terminar(p);
      p = undefined;
    }
  }
  // Cambió la cuenta principal (y este chat la sigue): este mensaje ya sale con ella, con la misma conversación.
  const conCuentas = claseDeModelo(modelo) === "claude" && !local && !extraCruce?.ollama;
  const { cambio, trabada } = conCuentas ? seguirPrincipal(g) : { cambio: false, trabada: undefined };
  if (cambio) await guardar();
  const otraCuenta = !!p?.conCuentas && p.cuenta !== cuentaDeLider(g)?.id;
  if (p && (otraCuenta || (p.modelo !== modelo || p.effort !== effort) && !(await cambiarEnVivo(p, modelo, effort)) || (p.clase === "claude" && !p.local && desfasado(p)))) {
    // Pudo haber salido mientras esperaba: si sigue, se cierra y se relanza con los nuevos.
    if (procs.get(g.sid) === p) {
      p.adrede = true;
      p.reemplazo = true;
      await terminar(p);
    }
    p = undefined;
  }
  if (p && procs.get(g.sid) !== p) p = undefined;
  if (p?.ocupado) throw errorT("main.respondiendo");
  if (cruza && p) {
    p.adrede = true;
    p.reemplazo = true;
    await terminar(p);
  }
  if (cruza) {
    p = undefined;
    await olvidarModoLider(g.sid, PA_STATE);
    dichoDesde.olvidar(g.sid);
    // Volviendo a Claude tras un corte: retoma su archivo en el último mensaje que la vista conserva (`--resume-session-at`).
    const desde = await cambiarDeMotor(g, modelo);
    if (desde) extraCruce = { ...extraCruce, desde };
  }
  if (g.modelo !== modelo || g.effort !== effort) {
    g.modelo = modelo;
    g.effort = effort;
    await guardar();
  }
  // Punto de control (#1787): cómo está la carpeta antes de que el turno la toque. Nunca frena el mensaje (sin git, `null`).
  await puntos.antes(ESTADO, g.sid, g.cwd);
  const lineaDelModo = await modoDelante(g.sid, claseDeModelo(modelo), texto);
  if (!p) {
    const claseDestino = claseDeModelo(modelo);
    let extraLanzar = extraCruce;
    if (!extraLanzar || (claseDestino !== "claude" && claseDestino !== "ollama" && !extraLanzar.prefacio)) {
      const baseExtra = await extraDe(modelo, g.cwd);
      extraLanzar = extraLanzar
        ? { ...baseExtra, ...extraLanzar, ...(extraLanzar.prefacio || baseExtra.prefacio ? { prefacio: extraLanzar.prefacio || baseExtra.prefacio } : {}) }
        : baseExtra;
    }
    p = lanzar(g, await haySesionClaude(g), local, extraLanzar);
  }
  const dicho = await paraModelo(texto, x.remitente);
  p.ocupado = true;
  p.directos.length = 0;
  p.turno = [paraRelevo(dicho)];
  // Recién traído de una terminal: se cortaron sus esperas, y sus workers siguen sin quien los recoja.
  const origen = recienTraidos.get(g.sid);
  recienTraidos.delete(g.sid);
  const aviso = origen ? avisoTraido(workersVivos(g.sid), origen) : "";
  p.p.stdin!.write(lineaUsuario(aviso + lineaDelModo + notaDelante(g, texto, x) + dicho, imagenes));
  alEv(g.sid, { tipo: "estado", ocupado: true, vivo: true });
  if (trabada && !cuentaTrabadaAvisada.has(`${g.sid}:${trabada}`)) {
    cuentaTrabadaAvisada.add(`${g.sid}:${trabada}`);
    alEv(g.sid, { tipo: "aviso", aviso: { clase: "cuentaSigue", motivo: trabada } });
  }
  alCambio();
}

/** Los puntos de control de una conversación (uno por turno: qué archivos tocó; electron/puntos.ts). */
export async function puntosDe(sid: string, zona?: Zona): Promise<puntos.Punto[]> {
  return zona ? puntos.listaVisible(ESTADO, sid, zona) : puntos.lista(ESTADO, sid);
}

/** El diff de un turno (de un archivo, o de todos). */
export async function puntoDif(x: { sid: string; id: string; ruta?: string }, zona?: Zona): Promise<{ texto: string; cortado: boolean; enPc?: true }> {
  const r = await puntos.dif(ESTADO, x.sid, x.id, x.ruta, zona);
  if (!r.ok && r.motivo === "secreto") throw errorT("main.puntoSecreto");
  if (!r.ok && r.motivo === "ajeno") throw errorT("main.puntoAjeno");
  if (!r.ok) throw errorT(r.motivo === "ocupado" ? "main.puntoOcupado" : r.motivo === "sinPunto" ? "main.puntoSinPunto" : "main.puntoFallo", { v: r.detalle ?? "" });
  return r.valor;
}

/** «Volver a antes de este turno»: deja la carpeta como estaba. Nunca con el líder trabajando (el turno la está tocando). */
export async function puntoVolver(x: { sid: string; id: string }): Promise<{ restaurados: number; borrados: number }> {
  if (mandando.has(x.sid) || procs.get(x.sid)?.ocupado) throw errorT("main.puntoOcupado");
  const r = await puntos.volver(ESTADO, x.sid, x.id);
  if (!r.ok) throw errorT(r.motivo === "sinPunto" ? "main.puntoSinPunto" : "main.puntoFallo", { v: r.detalle ?? "" });
  return r.valor;
}

/** ¿Hay una sesión de Claude que retomar con `--resume`? Siempre, salvo que la conversación venga de otro motor y Claude todavía no haya hablado en ella. */
async function haySesionClaude(g: Guardado): Promise<boolean> {
  if (!g.cambios?.length && !g.heredado) return true;
  return (await transcriptFamilia(g.sid, "claude", g.cwd)) !== null;
}

/**
 * La conversación sigue con un modelo de otro motor (`modelo`): se anota el cambio (la vista pone una raya, y statusline / la barra
 * saben qué transcript leer) y se arma el relevo, que el motor nuevo lee al abrir su sesión. Sin nada hablado todavía no hay qué
 * relevar ni qué marcar. Claude puede retomar su sesión y recibir sólo lo que pasó después. Los puentes abren una sesión nueva
 * con el historial unificado, en orden y con los cortes aplicados.
 */
async function cambiarDeMotor(g: Guardado, modelo: string): Promise<string | undefined> {
  const antes = familiaDeModelo(g.modelo);
  const ahora = familiaDeModelo(modelo);
  const hubo = await transcriptFamilia(g.sid, antes, g.cwd);
  const archivo = archivoRelevo(g.sid);
  // Antes de borrar el relevo viejo: si lo dejó el modelo (el resumen del cierre por cupo) y no Trama, viaja al relevo nuevo.
  const resumen = resumenDelModelo(await readFile(archivo, "utf8").catch(() => null));
  const nota = leerNotaGuardada(ESTADO, g.sid);
  await rm(archivo, { force: true });
  const tope = localDe(modelo) || claseDeModelo(modelo) === "ollama" || modelo.startsWith("dsh:ollama/") ? 12_000 : undefined;
  // Un líder sin transcript del motor actual puede tener historial de otros motores o de una rama.
  if (!hubo && !conVista(g)) {
    const solo = sumarAlRelevo("", { resumen, nota, tope });
    if (solo) {
      await mkdir(path.dirname(archivo), { recursive: true });
      await writeFile(archivo, solo + "\n", { mode: 0o600 });
    }
    return;
  }
  const todo = conVista(g) ? await convUnida(g) : await convDe(`${g.sid}#${antes}`, hubo);
  const propio = ahora === "claude" ? await transcriptFamilia(g.sid, ahora, g.cwd) : null;
  let claudeCortado: string | undefined;
  let desde: number | undefined;
  let retomaEn: string | undefined;
  if (propio) {
    const visible = g.cortes?.length ? todo.todos.findLast((m) => m.motor === "claude" && m.uuid) : undefined;
    if (g.cortes?.length && !visible) {
      claudeCortado = propio;
    } else {
      const suya = await convDe(`${g.sid}#claude`, propio);
      const horas = suya.todos.map(msDe).filter((h): h is number => h !== null);
      if (horas.length) desde = Math.max(...horas);
      // Lo descartado sigue en el archivo de Claude. Retomá en el último mensaje visible si todavía lo puede cargar.
      if (visible?.uuid && suya.todos.findLast((m) => m.uuid)?.uuid !== visible.uuid) {
        const cad = await cadenaHasta(propio, visible.uuid);
        if (cad && !cad.previa) {
          retomaEn = visible.uuid;
          desde = msDe(visible) ?? desde;
        }
      }
    }
  }
  const relevo = armarRelevo(todo.todos, { de: g.modelo, a: modelo, desde, tope });
  const texto = sumarAlRelevo(relevo.texto, { resumen, nota, tope });
  if (texto) {
    await mkdir(path.dirname(archivo), { recursive: true });
    await writeFile(archivo, texto + "\n", { mode: 0o600 });
  }
  if (claudeCortado) {
    // Se cortaron todos sus mensajes. Apartá el archivo para abrir con --session-id y conservar una copia de la sesión anterior.
    await rename(claudeCortado, `${claudeCortado}.previa-${randomUUID()}`);
  } else if (ahora !== "claude") {
    const sesion = lado(g.sid, ahora);
    await rename(sesion, `${sesion}.previa`).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
    });
  }
  (g.cambios ??= []).push({ ts: Date.now(), de: g.modelo, a: modelo });
  log.escribir("info", "lider", `cambio de motor: "${g.nombre}" (${g.sid}) ${g.modelo} → ${modelo}; relevo de ${relevo.incluidos} mensajes${relevo.omitidos ? ` (${relevo.omitidos} omitidos)` : ""}`);
  return retomaEn;
}

/** El archivo con la sesión de agy / dsh / opencode de un líder (`<sid>.json` junto a su transcript). */
const lado = (sid: string, fam: Familia) => path.join(ESTADO, fam === "gemini" ? "gemini" : fam, `${sid}.json`);

/**
 * Volver atrás y seguir desde ahí con un mensaje (Editar y Volver acá): el `claude` se relanza con
 * `--resume <sid> --resume-session-at <uuid>` y recibe el mensaje; para el modelo la conversación es la cadena hasta
 * ese mensaje, sin compactar ni resumir nada. Lo posterior queda en el transcript (no se borra ni se reescribe), fuera
 * de la rama que sigue. Sirve igual para un líder sin proceso (Murió, Cerrado, o abierto antes en una terminal y ya
 * cerrado). Sólo `claude` (no Gemini ni Ollama ni locales) y nunca a mitad de un turno ni con otro proceso en la sesión.
 */
export async function rebobinar(x: { sid: string; uuid: string; texto: string; imagenes?: unknown; modelo: string; effort: string; previa?: boolean; desde?: Aparato }): Promise<string | null> {
  const sid = String(x?.sid);
  if (mandando.has(sid)) throw errorT("main.respondiendo");
  mandando.add(sid);
  try {
    // Gemini, dsh y opencode (y un mensaje de otro motor en una conversación mixta) no retroceden su sesión: se sigue con un relevo.
    const plan = await planRelevo(sid, String(x?.uuid));
    if (plan) {
      await rebobinarRelevo(plan, x);
      return null;
    }
    // Antes de la última compactación el `claude` no alcanza ese mensaje en su archivo: se sigue en un líder nuevo, con una copia de la cadena.
    if (x?.previa === true && SID.test(sid) && SID.test(String(x.uuid))) {
      const origen = (await lideresApp()).find((l) => l.sid === sid);
      const t = await transcriptDe(sid, origen?.cwd);
      if (t && (await cadenaHasta(t, String(x.uuid)))?.previa) {
        const nuevo = await ramificar({ sid, uuid: x.uuid, modelo: x.modelo, effort: x.effort });
        await seguirNombre(sid, nuevo);
        await mandar({ sid: nuevo, texto: x.texto, imagenes: x.imagenes, modelo: x.modelo, effort: x.effort, ...(x.desde ? { desde: x.desde } : {}) });
        return nuevo;
      }
    }
    await rebobinarYa(x);
    return null;
  } finally {
    mandando.delete(sid);
  }
}

/**
 * La cadena de líneas del transcript `t` desde la raíz hasta la línea `uuid` (siguiendo `parentUuid`), y si ese punto es
 * anterior a la última compactación (`previa`: el `claude` sólo carga lo que viene después del último `compact_boundary`
 * y rechaza esos `uuid`). `null` si el `uuid` no está en el archivo.
 */
export async function cadenaHasta(t: string, uuid: string): Promise<{ previa: boolean; lineas: Record<string, unknown>[] } | null> {
  const todas: Record<string, unknown>[] = [];
  for (const l of (await readFile(t, "utf8")).split("\n")) {
    if (!l.trim()) continue;
    try {
      const o = JSON.parse(l);
      if (o && typeof o === "object") todas.push(o);
    } catch {
      /* una línea a medio escribir */
    }
  }
  const porId = new Map<string, number>();
  let marca = -1;
  todas.forEach((o, k) => {
    if (typeof o.uuid === "string") porId.set(o.uuid, k);
    if (o.type === "system" && o.subtype === "compact_boundary") marca = k;
  });
  const fin = porId.get(uuid);
  if (fin === undefined) return null;
  const cadena: Record<string, unknown>[] = [];
  for (let k: number | undefined = fin, vistas = 0; k !== undefined && vistas <= todas.length; vistas++) {
    cadena.push(todas[k]);
    const padre: unknown = todas[k].parentUuid;
    k = typeof padre === "string" ? porId.get(padre) : undefined;
  }
  return { previa: fin < marca, lineas: cadena.reverse() };
}

/**
 * Una copia del transcript `t` hasta `uuid` bajo un sid nuevo, al lado del original (que no se toca): es lo que deja
 * volver o ramificar en un punto anterior a una compactación, que el `claude` no carga en su propio archivo. Devuelve el
 * sid de la copia, o `null` si el punto se alcanza directo (no hace falta copiar).
 */
async function copiarHasta(t: string, uuid: string): Promise<string | null> {
  const c = await cadenaHasta(t, uuid);
  if (!c) throw errorT("main.rebobinarSinSesion");
  if (!c.previa) return null;
  const nuevo = randomUUID();
  const texto = c.lineas.map((o) => JSON.stringify("sessionId" in o ? { ...o, sessionId: nuevo } : o)).join("\n") + "\n";
  await writeFile(path.join(path.dirname(t), `${nuevo}.jsonl`), texto, { flag: "wx", mode: 0o600 });
  log.escribir("info", "lider", `copia de ${path.basename(t, ".jsonl")} hasta un punto anterior a una compactación → ${nuevo}`);
  return nuevo;
}

/**
 * Un líder al que se puede volver atrás, editar o ramificar: cualquiera con sesión propia (Claude, Gemini, dsh, opencode). Los
 * locales (llama-server, `localDe`) y Ollama no: sus contextos son chicos y no tienen una sesión que retomar con un relevo grande.
 */
const rebobinable = (modelo: string) => claseDeModelo(modelo) !== "ollama" && !localDe(modelo);

/** La conversación de un líder tal como se ve: los transcripts de todos sus motores, lo heredado de otro líder y sin lo cortado. */
const conVista = (g: Guardado) => !!(g.cambios?.length || g.cortes?.length || g.heredado);

/** De qué motor es el transcript de un sid que no está en `lideres.json` (Claude si no hay de ninguno de los otros). */
async function familiaDeTranscript(sid: string): Promise<Familia> {
  for (const f of ["gemini", "dsh", "opencode", "codex", "grok"] as const) if (await transcriptFamilia(sid, f)) return f;
  return "claude";
}

type PlanRelevo = { g: Guardado | undefined; fam: Familia; conv: EstadoConv; k: number };

/**
 * ¿Hay que volver atrás con un relevo? Sí si el líder no es de Claude, o si es de Claude pero el mensaje no está en el transcript
 * de su último tramo (es de otro motor, de antes de un cambio de motor o heredado de otra conversación). Un líder de Claude sin
 * cambios de motor, y un mensaje de su tramo de ahora, siguen por `--resume-session-at`. Devuelve la conversación y dónde está el mensaje.
 */
async function planRelevo(sid: string, uuid: string): Promise<PlanRelevo | null> {
  if (!SID.test(sid) || !SID.test(uuid)) return null;
  const g = (await lideresApp()).find((l) => l.sid === sid);
  const fam = g ? familiaDeModelo(g.modelo) : await familiaDeTranscript(sid);
  if (fam === "claude" && !g?.cambios?.length && !g?.heredado) return null;
  const conv = g ? await convUnida(g) : await convDe(`${sid}#${fam}`, await transcriptFamilia(sid, fam));
  const k = conv.todos.findIndex((m) => m.uuid === uuid);
  if (fam === "claude") {
    if (k < 0) return null;
    // En el tramo de ahora de Claude (ninguna raya de cambio después): el `claude` lo alcanza en su propio archivo.
    if (conv.todos[k].motor === "claude" && !conv.todos.slice(k + 1).some((m) => m.marcas.cambio)) return null;
  } else if (k < 0) {
    throw errorT("main.rebobinarSinSesion");
  }
  return { g, fam, conv, k };
}

/**
 * Volver atrás / Editar con un relevo, para lo que no retrocede su propia sesión: se corta el proceso, se aparta la sesión de agy / dsh /
 * opencode (`<sid>.json` → `.previa`, como al cambiar de motor; su transcript queda como estaba), se arma el relevo con la conversación hasta el
 * mensaje (todos los motores) y se anota un corte: la vista esconde lo que había después. El mensaje nuevo abre la sesión fresca con ese relevo.
 * Claude (mensaje de otro tramo) retoma su archivo en su último mensaje anterior (`--resume-session-at`) y el relevo trae sólo lo que falta hasta ahí.
 */
async function rebobinarRelevo(plan: PlanRelevo, x: { sid: string; uuid: string; texto: string; imagenes?: unknown; modelo: string; effort: string } & ConNota): Promise<void> {
  const sid = String(x.sid);
  const uuid = String(x.uuid);
  const imagenes = imagenesDe(x.imagenes);
  const texto = textoDe(x.texto, imagenes);
  const { modelo, effort } = normalizar(sueltoDe("modelo", x.modelo), sueltoDe("effort", x.effort));
  if (!rebobinable(modelo)) throw errorT("main.rebobinarClase");
  if (await ajeno(sid)) throw errorT("main.otroProceso");
  let g = plan.g;
  if (g && !rebobinable(g.modelo)) throw errorT("main.rebobinarClase");
  if (!g) {
    // Sin proceso y sin anotar (cerrado, o nació en una terminal): se lo anota como en Retomar.
    const r = await anotar(sid, { modelo, effort, modo: MODO_DEFAULT });
    if (!r.ok) throw errorT("main.rebobinarSinSesion");
    g = (await lideresApp()).find((l) => l.sid === sid)!;
  }
  // Volver atrás no cambia de motor (para eso está elegir otro modelo y escribir).
  if (familiaDeModelo(modelo) !== plan.fam || familiaDeModelo(g.modelo) !== plan.fam) throw errorT("main.rebobinarMotor");
  const p = procs.get(sid);
  if (p?.ocupado) throw errorT("main.respondiendo");
  const { conv, k } = plan;
  // Antes de tocar nada: un modelo que no se puede lanzar falla acá y deja todo como estaba.
  if (plan.fam !== "claude") await extraDe(modelo, g.cwd);
  // Claude: el último mensaje suyo hasta el punto, y que su archivo lo alcance (no anterior a una compactación).
  let propio: { uuid: string; ts: number | null } | null = null;
  if (plan.fam === "claude") {
    const i = conv.todos.slice(0, k + 1).findLastIndex((m) => m.motor === "claude" && !!m.uuid);
    if (i < 0) throw errorT("main.rebobinarSinTramo");
    const tc = await transcriptFamilia(sid, "claude", g.cwd);
    const cad = tc ? await cadenaHasta(tc, conv.todos[i].uuid!) : null;
    if (!cad || cad.previa) throw errorT("main.rebobinarSinSesion");
    propio = { uuid: conv.todos[i].uuid!, ts: msDe(conv.todos[i]) };
  }
  if (p) await terminar(p);
  if (procs.get(sid)?.ocupado) throw errorT("main.respondiendo");
  const relevo = armarRelevo(conv.todos.slice(0, k + 1), { de: g.modelo, a: modelo, motivo: "volver", ...(propio?.ts != null ? { desde: propio.ts } : {}) });
  const archivo = archivoRelevo(sid);
  await rm(archivo, { force: true });
  if (relevo.texto) {
    await mkdir(path.dirname(archivo), { recursive: true });
    await writeFile(archivo, relevo.texto + "\n", { mode: 0o600 });
  }
  if (plan.fam !== "claude") await rename(lado(sid, plan.fam), `${lado(sid, plan.fam)}.previa`).catch(() => {});
  (g.cortes ??= []).push({ ts: Date.now(), uuid });
  g.modelo = modelo;
  g.effort = effort;
  await guardar();
  log.escribir("info", "lider", `volver atrás con relevo: "${g.nombre}" (${sid}) en ${uuid}; relevo de ${relevo.incluidos} mensajes${relevo.omitidos ? ` (${relevo.omitidos} omitidos)` : ""}`);
  if (plan.fam === "claude") {
    const q = lanzar(g, true, undefined, { desde: propio!.uuid });
    q.ocupado = true;
    q.turno = [texto];
    // Volvió a antes de cuando se le dijo desde dónde escribe.
    dichoDesde.olvidar(g.sid);
    q.p.stdin!.write(lineaUsuario(notaDelante(g, texto, x) + dePersona(texto), imagenes));
    alEv(g.sid, { tipo: "estado", ocupado: true, vivo: true });
    alCambio();
    return;
  }
  dichoDesde.olvidar(g.sid);
  await mandarYa({ sid, texto: x.texto, imagenes: x.imagenes, modelo, effort, ...(x.desde ? { desde: x.desde } : {}) });
}

async function rebobinarYa(x: { sid: string; uuid: string; texto: string; imagenes?: unknown; modelo: string; effort: string; desde?: Aparato }): Promise<void> {
  const sid = String(x?.sid);
  const uuid = String(x?.uuid);
  if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid });
  if (!SID.test(uuid)) throw errorT("main.sesionRara", { v: uuid });
  const imagenes = imagenesDe(x.imagenes);
  const texto = textoDe(x.texto, imagenes);
  const { modelo, effort } = normalizar(sueltoDe("modelo", x.modelo), sueltoDe("effort", x.effort));
  if (!rebobinable(modelo)) throw errorT("main.rebobinarClase");
  if (await ajeno(sid)) throw errorT("main.otroProceso");
  let g = (await lideresApp()).find((l) => l.sid === sid);
  if (g && !rebobinable(g.modelo)) throw errorT("main.rebobinarClase");
  if (!g) {
    // Sin proceso y sin anotar (nació en una terminal): se lo anota como en Retomar.
    const r = await anotar(sid, { modelo, effort, modo: MODO_DEFAULT });
    if (!r.ok) throw errorT("main.rebobinarSinSesion");
    g = (await lideresApp()).find((l) => l.sid === sid)!;
  }
  const p = procs.get(sid);
  if (p?.ocupado) throw errorT("main.respondiendo");
  // Un proceso ocioso sigue con toda la conversación en memoria: se cierra y vuelve con la cadena recortada.
  if (p) await terminar(p);
  if (procs.get(sid)?.ocupado) throw errorT("main.respondiendo");
  if (g.modelo !== modelo || g.effort !== effort) {
    g.modelo = modelo;
    g.effort = effort;
  }
  // Una rama que todavía no tuvo turno no tiene transcript propio: se vuelve a bifurcar, más atrás.
  if (g.rama) g.rama = { de: g.rama.de, hasta: uuid };
  await guardar();
  const q = lanzar(g, true, undefined, { desde: uuid });
  q.ocupado = true;
  q.turno = [texto];
  dichoDesde.olvidar(g.sid);
  q.p.stdin!.write(lineaUsuario(notaDelante(g, texto, x) + dePersona(texto), imagenes));
  alEv(g.sid, { tipo: "estado", ocupado: true, vivo: true });
  alCambio();
}

/**
 * Ramificar: un líder nuevo que arranca con la conversación de otro hasta un mensaje (`uuid`); el de origen no se toca.
 * Es el `--fork-session` de `claude` (con `--resume-session-at`): el transcript propio se escribe con el primer mensaje,
 * así que mientras tanto el líder lleva `rama` y se lo muestra con lo que tiene el de origen hasta ahí. Devuelve su sid.
 * Anda también con un origen sin proceso: sólo lee su transcript.
 */
export async function ramificar(x: { sid: string; uuid: string; modelo: string; effort: string }): Promise<string> {
  const sid = String(x?.sid);
  const uuid = String(x?.uuid);
  if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid });
  if (!SID.test(uuid)) throw errorT("main.sesionRara", { v: uuid });
  const { modelo, effort } = normalizar(sueltoDe("modelo", x.modelo), sueltoDe("effort", x.effort));
  if (!rebobinable(modelo)) throw errorT("main.rebobinarClase");
  const origen = (await lideresApp()).find((l) => l.sid === sid);
  if (origen && !rebobinable(origen.modelo)) throw errorT("main.rebobinarClase");
  // `--fork-session` sólo entre líderes de Claude de una sola pieza: con otro motor de por medio (o de origen, o elegido) la rama lleva un relevo.
  const fam = origen ? familiaDeModelo(origen.modelo) : await familiaDeTranscript(sid);
  if (fam !== "claude" || familiaDeModelo(modelo) !== "claude" || origen?.cambios?.length || origen?.heredado) return ramificarRelevo(sid, uuid, modelo, effort, origen, fam);
  const t = await transcriptDe(sid, origen?.cwd);
  if (!t) throw errorT("main.rebobinarSinSesion");
  let cwd = origen?.cwd;
  if (!origen) {
    const f = await open(t, "r").catch(() => null);
    if (!f) throw errorT("main.rebobinarSinSesion");
    try {
      const b = Buffer.alloc(CABEZA);
      const { bytesRead } = await f.read(b, 0, CABEZA, 0);
      cwd = cwdDeTranscript(b.subarray(0, bytesRead).toString("utf8")) ?? undefined;
    } finally {
      await f.close();
    }
  }
  if (cwd && !(await stat(cwd).then((s) => s.isDirectory(), () => false))) throw errorT("main.rebobinarSinSesion");
  // Un punto anterior a la última compactación se bifurca de una copia de la cadena, no del archivo de origen.
  const de = (await copiarHasta(t, uuid)) ?? sid;
  await titulosFijos.cargar();
  const tituloOrigen = titulosFijos.visto(sid) ?? tituloLider(await temaDe(sid, t), origen?.nombre ?? "");
  const ls = await lideresApp();
  const g: Guardado = {
    sid: randomUUID(),
    nombre: nombreNuevo(),
    modelo,
    effort,
    creado: Math.floor(Date.now() / 1000),
    ultimo: 0,
    cache_ttl_s: null,
    modo: origen?.modo ?? MODO_DEFAULT,
    ...(cwd && cwd !== HOME ? { cwd } : {}),
    ...(origen?.cuenta ? { cuenta: origen.cuenta } : {}),
    ...(origen ? { cuentaFija: cuentaAMano(origen) } : {}),
    rama: { de, hasta: uuid },
    origen: { sid, titulo: tituloOrigen },
  };
  ls.push(g);
  await guardar();
  await titulosFijos.heredar(sid, g.sid);
  const extra = await extraDe(modelo, cwd);
  lanzar(g, false, undefined, extra);
  alEv(g.sid, { tipo: "estado", ocupado: false, vivo: true });
  alCambio();
  return g.sid;
}

/**
 * «Seguir con otro modelo» (#1791, parte 3): un líder nuevo en la misma carpeta y modo (misma cuenta si es de su familia)
 * cuyo primer mensaje es el resumen de traspaso de la conversación de `sid` (electron/resumen-traspaso.ts). Sin nada hablado que resumir
 * (sin transcript, o vacío) tira `main.traspasoVacio`. Devuelve el sid del nuevo.
 */
export async function seguirCon(x: { sid: string; modelo: string; effort: string; pedido?: string }): Promise<string> {
  const sid = String(x?.sid);
  if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid });
  const origen = (await lideresApp()).find((l) => l.sid === sid);
  const t = await transcriptDe(sid, origen?.cwd);
  const cwd = origen?.cwd ?? (t ? await cwdDe(t) : undefined);
  // Uno de la app de Claude (Remote Control) no se deja: sigue vivo allá, así que sólo se lo lee.
  const sigueAbierto = await seguidoDesdeCelular(sid);
  const opciones = { modeloAnterior: origen?.modelo, motivo: "seguís con otro modelo", pedido: x.pedido, enGit: await carpetaEnGit(cwd ?? HOME), sigueAbierto };
  let resumen: string | null = null;
  if (origen) {
    const todo = conVista(origen) ? await convUnida(origen) : await convDe(`${sid}#${familiaDeModelo(origen.modelo)}`, t);
    if (todo.todos.some((m) => !m.marcas.meta && (m.texto || m.det.length || m.imagenes?.length))) {
      resumen = resumenDeMensajes(todo.todos, opciones);
    }
  } else if (t) resumen = await resumenDeTranscript(t, opciones);
  if (!resumen) throw errorT("main.traspasoVacio");
  // Sólo se hereda una cuenta elegida a mano: sin eso el nuevo sale con la principal.
  const cuenta = origen && cuentaAMano(origen) && familiaDeModelo(origen.modelo) === familiaDeModelo(x.modelo) ? (origen.cuenta ?? "claude") : undefined;
  const sigue = await nuevo({ modelo: x.modelo, effort: x.effort, texto: resumen, modo: origen?.modo, carpeta: cwd, cuenta });
  if (sigueAbierto) await nombrarDesde(sid, sigue, t);
  else await seguirNombre(sid, sigue);
  return sigue;
}

/** El de antes sigue en uso: se queda con su nombre, su lugar en Fijados y sus preguntas. El nuevo se llama igual con «↳ », para no confundirlos. */
async function nombrarDesde(de: string, a: string, transcript: string | null): Promise<void> {
  await titulosFijos.cargar();
  const visto = (await nombresChats.leer()).titulos[de] || titulosFijos.visto(de) || tituloLider(await temaDe(de, transcript), "");
  if (visto) await nombresChats.titulo(a, visto.startsWith("↳ ") ? visto : `↳ ${visto}`);
  alCambio();
}

/** Lo que hay que saber de un chat para armar el mensaje del limpio (chat-limpio.ts). `nuevo`: la sesión que va a tener; `titulo`: cómo queda el de antes. */
export type ParaLimpio = { nuevo: string; titulo: string; datos: Datos; nota: string | null; preguntas: string[] };

/**
 * «Seguir en un chat limpio»: un líder nuevo con el mismo modelo, esfuerzo, modo, carpeta y cuenta, que arranca con lo que arma `preparar` (y deja
 * listo lo suyo antes de que exista: a quién van los avisos, la bitácora). El de antes queda como está (si tenía proceso, lo conserva) y enlazado (`sigueEn`). Si el
 * nuevo no se puede abrir, `deshacer`.
 */
export async function seguirLimpio(sid: string, x: { preparar: (d: ParaLimpio) => Promise<string>; deshacer: (nuevo: string) => void }): Promise<string> {
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (!g) throw errorT("main.noEsDeLaApp");
  if (mandando.has(sid) || procs.get(sid)?.ocupado) throw errorT("main.respondiendo");
  if (await ajeno(sid)) throw errorT("main.otroProceso");
  // Mientras se arma no le entra ningún mensaje: quedaría en el chat que se deja.
  mandando.add(sid);
  try {
    const t = await transcriptDe(sid, g.cwd);
    const todo = conVista(g) ? await convUnida(g) : await convDe(`${sid}#${familiaDeModelo(g.modelo)}`, t);
    if (!todo.todos.some((m) => !m.marcas.meta && (m.texto || m.det.length))) throw errorT("main.traspasoVacio");
    await titulosFijos.cargar();
    // El que se ve en la barra, sin lo que lo distingue de otro: lo lleva el nuevo, y el de antes pasa a «… (anterior)».
    const puestos = (await nombresChats.leer()).titulos;
    const visto = puestos[sid] || tituloDeRama(titulosFijos.visto(sid) ?? tituloLider(await temaDe(sid, t), g.nombre), g.origen?.limpio ? undefined : g.origen);
    const nombres = nombresLimpio(visto, Object.entries(puestos).flatMap(([id, n]) => (id === sid ? [] : [n])), idiomaGuardado() ?? "es");
    const nuevoSid = randomUUID();
    const preguntas = preguntasChat.sueltas(sid).flatMap((p) => (p.preguntas ?? []).filter((q) => !p.contestadas?.[q.question]).map((q) => q.question));
    const texto = await x.preparar({ nuevo: nuevoSid, titulo: nombres.viejo, datos: extraerDatosDeMensajes(todo.todos), nota: leerNotaGuardada(ESTADO, sid), preguntas });
    try {
      await nuevo(
        { modelo: g.modelo, effort: g.effort, texto, modo: g.modo, carpeta: g.cwd, cuenta: cuentaAMano(g) ? (g.cuenta ?? "claude") : undefined, ultracode: g.ultracode, fast: g.fast, permisoAuto: g.permisoAuto === true },
        { sid: nuevoSid, origen: { sid, titulo: nombres.viejo, limpio: true }, ausencia: g.ausencia },
      );
    } catch (e) {
      x.deshacer(nuevoSid);
      throw e;
    }
    g.sigueEn = { sid: nuevoSid, ts: Math.floor(Date.now() / 1000) };
    delete g.ausencia;
    await guardar();
    // A mano los dos: el nombre lleva siempre al nuevo (`mandar_mensaje`, la barra) y ningún título automático los vuelve a juntar.
    for (const x of preguntasChat.mover(sid, nuevoSid)) avisarPregunta(sid, x);
    await nombresChats.titulo(sid, nombres.viejo);
    await nombresChats.titulo(nuevoSid, nombres.nuevo);
    await nombresChats.relevarAnclado(sid, nuevoSid);
    alCambio();
    log.escribir("info", "lider", `chat limpio: ${sid} → ${nuevoSid}`);
    return nuevoSid;
  } finally {
    mandando.delete(sid);
  }
}

/** La persona descartó la oferta de seguir en un chat limpio: no vuelve hasta que compacte otra vez (`n`: cuántas llevaba). */
export async function descartarLimpio(sid: string, n: number): Promise<void> {
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (!g) throw errorT("main.noEsDeLaApp");
  if (!Number.isInteger(n) || n < 0 || g.limpioNo === n) return;
  g.limpioNo = n;
  await guardar();
  alCambio();
}

/** La persona escribió: se puede volver a compactar quieto (compacta-quieto.ts). */
export function personaEscribio(sid: string): void {
  const g = guardados?.find((l) => l.sid === sid);
  if (!g?.compactado) return;
  delete g.compactado;
  void guardar();
}

/** Lo que sabe el líder para compactar quieto (compacta-quieto.ts); `null`: no es de la app. */
export async function quietoDe(sid: string): Promise<Pick<Quieto, "sirve" | "ocupado" | "ttl" | "visto" | "yaCompacto" | "ausenteHasta"> | null> {
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (!g) return null;
  const p = procs.get(sid);
  return {
    // Uno que ya sigue en un chat limpio no se compacta: nadie lo espera.
    sirve: !!p && p.clase === "claude" && !p.local && esClaudeOficial(g.modelo) && g.rol !== "analista" && !g.sigueEn,
    ocupado: !!p?.ocupado || mandando.has(sid),
    ttl: g.cache_ttl_s,
    visto: Math.max(p?.pedido ?? 0, g.ultimo),
    yaCompacto: !!g.compactado,
    ausenteHasta: g.ausencia?.hasta ?? null,
  };
}

/** En qué chat siguió éste, si después nadie lo volvió a usar: lo que otro le manda va para allá. */
export function sigueEnDe(sid: string): string | null {
  const g = guardados?.find((l) => l.sid === sid);
  return g?.sigueEn && g.ultimo <= g.sigueEn.ts && guardados!.some((l) => l.sid === g.sigueEn!.sid) ? g.sigueEn.sid : null;
}

/** El último de la cadena de chats limpios que siguieron a `sid`, o él mismo. */
export function ultimoDe(sid: string): string {
  let quien = sid;
  for (const visto = new Set<string>(); !visto.has(quien); ) {
    visto.add(quien);
    quien = sigueEnDe(quien) ?? quien;
  }
  return quien;
}

/** Busca también un `.git` de worktree (archivo) en las carpetas padre, hasta home o la raíz. */
async function carpetaEnGit(cwd: string): Promise<boolean> {
  if (!(await stat(cwd).catch(() => null))?.isDirectory()) return false;
  const home = path.resolve(HOME);
  let dir = path.resolve(cwd);
  for (;;) {
    const git = path.join(dir, ".git");
    const st = await stat(git).catch(() => null);
    if (st?.isFile()) return true;
    if (st?.isDirectory() && await access(path.join(git, "HEAD")).then(() => true, () => false)) return true;
    const padre = path.dirname(dir);
    if (padre === dir || path.relative(home, dir) === "") return false;
    dir = padre;
  }
}

/** El `cwd` de un transcript, de su principio. */
async function cwdDe(t: string): Promise<string | undefined> {
  const f = await open(t, "r").catch(() => null);
  if (!f) return undefined;
  try {
    const b = Buffer.alloc(CABEZA);
    const { bytesRead } = await f.read(b, 0, CABEZA, 0);
    return cwdDeTranscript(b.subarray(0, bytesRead).toString("utf8")) ?? undefined;
  } finally {
    await f.close();
  }
}

/**
 * Ramificar con un relevo (el origen es de Gemini, dsh u opencode, tiene cambios de motor, o se eligió otro motor): un líder nuevo
 * (sid nuevo, el modelo elegido) con una sesión fresca que recibe, como relevo, la conversación del origen hasta el mensaje; el origen no se
 * toca. Hasta que tenga transcript propio —y siempre, delante de lo suyo— la vista muestra esa conversación (`heredado`).
 */
async function ramificarRelevo(sid: string, uuid: string, modelo: string, effort: string, origen: Guardado | undefined, fam: Familia): Promise<string> {
  let conv: EstadoConv;
  let cwd = origen?.cwd;
  if (origen) {
    conv = await convUnida(origen);
  } else {
    const t = await transcriptFamilia(sid, fam);
    if (!t) throw errorT("main.rebobinarSinSesion");
    conv = await convDe(`${sid}#${fam}`, t);
    cwd = await cwdDe(t);
  }
  const hasta = hastaMensaje(conv, uuid);
  if (!hasta) throw errorT("main.rebobinarSinSesion");
  if (cwd && !(await stat(cwd).then((s) => s.isDirectory(), () => false))) throw errorT("main.rebobinarSinSesion");
  // Antes de anotar nada: un modelo que no se puede lanzar falla acá.
  const extra = await extraDe(modelo, cwd);
  const nuevo = randomUUID();
  const relevo = armarRelevo(hasta.todos, { de: origen?.modelo ?? MODELO_DE_FAMILIA[fam], a: modelo, motivo: "ramificar" });
  const archivo = archivoRelevo(nuevo);
  if (relevo.texto) {
    await mkdir(path.dirname(archivo), { recursive: true });
    await writeFile(archivo, relevo.texto + "\n", { mode: 0o600 });
  }
  await titulosFijos.cargar();
  const tituloOrigen = titulosFijos.visto(sid) ?? tituloLider(await temaDe(sid, await transcriptDe(sid, origen?.cwd)), origen?.nombre ?? "");
  const ls = await lideresApp();
  const g: Guardado = {
    sid: nuevo,
    nombre: nombreNuevo(),
    modelo,
    effort,
    creado: Math.floor(Date.now() / 1000),
    ultimo: 0,
    cache_ttl_s: null,
    modo: origen?.modo ?? MODO_DEFAULT,
    ...(cwd && cwd !== HOME ? { cwd } : {}),
    // La rama sigue como su origen: con su cuenta si la persona se la eligió; si no, con la principal.
    ...(origen?.cuenta && familiaDeModelo(modelo) === "claude" ? { cuenta: origen.cuenta } : {}),
    ...(origen ? { cuentaFija: cuentaAMano(origen) } : {}),
    heredado: { de: sid, hasta: uuid },
    origen: { sid, titulo: tituloOrigen },
  };
  ls.push(g);
  await guardar();
  await titulosFijos.heredar(sid, g.sid);
  lanzar(g, false, undefined, extra);
  alEv(g.sid, { tipo: "estado", ocupado: false, vivo: true });
  alCambio();
  log.escribir("info", "lider", `rama con relevo: ${sid} → ${nuevo} hasta ${uuid}; relevo de ${relevo.incluidos} mensajes`);
  return g.sid;
}

/** Por qué no se pudo retomar: abierto en otro proceso, sin transcript, o su carpeta ya no existe. */
export type Retomado = { ok: true } | { ok: false; motivo: "abierto" | "sinSesion" | "sinCarpeta" };

/** Cuánto del principio del transcript se lee para saber su `cwd`. */
const CABEZA = 256 * 1024;

/**
 * Retomar un líder sin proceso (lo mataron, cerró, o nació en una terminal): pasa a ser
 * de la app (`lideres.json`) y queda listo para escribirle. No lanza nada ni le manda
 * nada: el `claude -p --resume` sale con el primer mensaje del usuario (`mandar`), en la
 * carpeta donde vivía la sesión. Si no se puede, dice por qué.
 */
export async function retomar(x: { sid: string; modelo: string; effort: string; nombre?: unknown }): Promise<Retomado> {
  const sid = String(x?.sid);
  if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid });
  const modelo = sueltoDe("modelo", x.modelo);
  const effort = sueltoDe("effort", x.effort);
  if (await ajeno(sid)) return { ok: false, motivo: "abierto" };
  // Antes de anotarlo (`anotar` le borra la marca): si murió sin cerrar, sus workers siguen sin quien los recoja.
  const murio = await murioSinCerrar(sid);
  const r = await anotar(sid, { modelo, effort, nombre: x.nombre, modo: MODO_DEFAULT });
  if (!r.ok) return r;
  if (murio) recienTraidos.set(sid, "murio");
  await guardar();
  // Lo relanza ya con su sesión (`--resume`, ocioso, sin mandarle nada): sigue donde estaba.
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (g) await levantar(g);
  alCambio();
  return { ok: true };
}

/**
 * ¿Murió sin cerrar? Uno de la app (`murio`, de `lideres.json`) o uno de terminal que el vigía anotó en
 * `caidos.json` (`statusline.ts` lo lee desde ahí; no se importa para no hacer un ciclo con este módulo).
 */
async function murioSinCerrar(sid: string): Promise<boolean> {
  if ((await lideresApp()).find((l) => l.sid === sid)?.murio) return true;
  const g = await readFile(path.join(ESTADO, "caidos.json"), "utf8").then((t) => JSON.parse(t)).catch(() => null);
  return Array.isArray(g?.caidos) && g.caidos.some((c: { id?: unknown }) => c?.id === sid);
}

/**
 * Anota (en memoria; falta `guardar`) a una sesión como líder de la app, con la carpeta
 * donde nació. `nuevo`: no estaba en `lideres.json` (para deshacerlo si lo demás falla).
 */
async function anotar(
  sid: string,
  x: { modelo: string; effort: string; nombre?: unknown; modo: Modo },
): Promise<{ ok: true; nuevo: boolean } | { ok: false; motivo: "sinSesion" | "sinCarpeta" }> {
  const ahora = Math.floor(Date.now() / 1000);
  // Vuelve de una terminal o de un proceso que murió: pudo compactar sin que Trama lo viera.
  dichoDesde.olvidar(sid);
  const ls = await lideresApp();
  const ya = ls.find((l) => l.sid === sid);
  if (ya) {
    // Ya era de la app y se había ido de la barra (un día sin turnos) o lo mataron: vuelve, ya no es Murió.
    if (!procs.has(sid)) ya.retomado = ahora;
    delete ya.murio;
    delete ya.motivo;
    anotarCarpeta(ya.cwd, silencio("proyectos"));
    return { ok: true, nuevo: false };
  }
  const t = await transcriptDe(sid);
  if (!t) return { ok: false, motivo: "sinSesion" };
  const deLaFamilia = t === transcriptGemini(sid) ? "gemini" : t === transcriptDsh(sid) ? "dsh" : t === transcriptOpencode(sid) ? "opencode" : t === transcriptCodex(sid) ? "codex" : t === transcriptGrok(sid) ? "grok" : "claude";
  const f = await open(t, "r").catch(() => null);
  if (!f) return { ok: false, motivo: "sinSesion" };
  let cwd: string | null;
  try {
    const b = Buffer.alloc(CABEZA);
    const { bytesRead } = await f.read(b, 0, CABEZA, 0);
    cwd = cwdDeTranscript(b.subarray(0, bytesRead).toString("utf8"));
  } finally {
    await f.close();
  }
  cwd ??= HOME;
  if (!(await stat(cwd).then((s) => s.isDirectory(), () => false))) return { ok: false, motivo: "sinCarpeta" };
  // Uno de Claude que entra a la app (retomado o traído de una terminal) sale con la cuenta que la persona dejó como principal (`cuentas preferir`),
  // igual que un líder nuevo; sin elegir, con la de siempre. Los que ya eran de la app conservan la suya (nada la cambia sola).
  const cuentaPreferida = deLaFamilia === "claude" ? preferidaClaude(process.env, HOME) : undefined;
  // El transcript es de otro motor que el modelo que se eligió: se anota con el modelo de ese motor y el primer mensaje sigue con el elegido
  // (`mandar` → relevo), así la conversación no se pierde ni se pisa el transcript de uno con el otro.
  const modeloAnotado = deLaFamilia === familiaDeModelo(x.modelo) ? x.modelo : await modeloDeTranscript(sid, t, deLaFamilia);
  ls.push({
    sid,
    nombre: nombreRetomado(x.nombre),
    modelo: modeloAnotado,
    effort: x.effort,
    creado: ahora,
    ultimo: 0,
    cache_ttl_s: null,
    modo: x.modo,
    ...(cwd !== HOME ? { cwd } : {}),
    ...(cuentaPreferida ? { cuenta: cuentaPreferida } : {}),
    retomado: ahora,
  });
  anotarCarpeta(cwd, silencio("proyectos"));
  return { ok: true, nuevo: true };
}

/** El modelo con que hablaba una sesión de `familia`, del último mensaje del modelo en su transcript; si no se sabe, uno genérico de esa familia. */
async function modeloDeTranscript(sid: string, t: string, familia: Familia): Promise<string> {
  const est = await convDe(`${sid}#${familia}`, t);
  const m = est.todos.findLast((x) => x.rol === "assistant" && x.modelo && x.modelo !== "<synthetic>" && familiaDeModelo(x.modelo) === familia)?.modelo;
  return m ?? MODELO_DE_FAMILIA[familia];
}

/**
 * Por qué no se pudo traer: está haciendo algo y falta el permiso de cortarlo
 * (`trabajando`), no se lo pudo cerrar allá (`abierto`), o lo de `retomar`.
 */
export type Traido = { ok: true } | { ok: false; motivo: "trabajando" | "abierto" | "sinSesion" | "sinCarpeta" };

/** Cuánto se espera a que el `claude` de la terminal salga con SIGTERM antes del SIGKILL, y después. */
const TERM_MS = Number(process.env.HILOS_TERM_MS) || 6000;
const KILL_MS = 2000;

/** Espera a que el proceso de una sesión deje de existir. `false`: sigue ahí. */
async function hastaMorir(s: Sesion, ms: number): Promise<boolean> {
  for (const t0 = Date.now(); ; ) {
    if (!(await esElProceso(s.pid, s.procStart))) return true;
    if (Date.now() - t0 >= ms) return false;
    await new Promise((r) => setTimeout(r, 50));
  }
}

/**
 * Traer a la app un líder abierto en una terminal: cierra ese `claude` y lo anota como
 * líder de la app (lo de `retomar`), para escribirle desde acá. Como `retomar`, no lanza
 * nada: el `--resume` sale con el mensaje que sigue. Nunca quedan dos procesos con la
 * misma sesión: recién contesta `ok` cuando el de la terminal ya no existe.
 *
 * Sólo se le manda la señal al pid exacto de la sesión (`sessions/<pid>.json`), y sólo si
 * su `procStart` es el del proceso de ahora: nunca por nombre, nunca a un padre (kitty es
 * un solo proceso para todas las ventanas). Si la sesión no es de una terminal (un `-p`:
 * otra trama, un worker) o no se puede confirmar el proceso, no se toca: `abierto`.
 * Si está haciendo algo (cualquier estado que no sea `idle`), sin `cortar` no se hace nada
 * y contesta `trabajando`: la vista avisa que se corta lo que está en vuelo y vuelve a pedir.
 */
export async function traer(x: { sid: string; modelo: string; effort: string; nombre?: unknown; modo?: unknown; cortar?: unknown }): Promise<Traido> {
  const sid = String(x?.sid);
  if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid });
  const modelo = sueltoDe("modelo", x.modelo);
  const effort = sueltoDe("effort", x.effort);
  const modo = modoDe(x.modo);
  // Como un `mandar` a medias: mientras tanto no sale ningún `--resume` de esta sesión.
  if (mandando.has(sid)) throw errorT("main.respondiendo");
  mandando.add(sid);
  try {
    const mio = procs.get(sid)?.p.pid;
    const otras = (await sesionesVivas()).filter((s) => s.id === sid && s.pid !== mio);
    for (const s of otras) {
      const terminal = s.kind === "interactive" && s.entrypoint !== "sdk-cli" && s.pid !== process.pid;
      if (!terminal || !(await esElProceso(s.pid, s.procStart))) return { ok: false, motivo: "abierto" };
    }
    if (x.cortar !== true && otras.some((s) => s.status !== "idle")) return { ok: false, motivo: "trabajando" };
    const r = await anotar(sid, { modelo, effort, nombre: x.nombre ?? otras[0]?.nombre, modo });
    if (!r.ok) return r;
    for (const s of otras) {
      for (const [senal, ms] of [["SIGTERM", TERM_MS], ["SIGKILL", KILL_MS]] as const) {
        // Otra vez, justo antes de la señal: el pid pudo haber cambiado de dueño.
        if (!(await esElProceso(s.pid, s.procStart))) break;
        try {
          process.kill(s.pid, senal);
        } catch {}
        if (await hastaMorir(s, ms)) break;
      }
      if (await esElProceso(s.pid, s.procStart)) {
        // No se dejó cerrar: queda como estaba, abierto allá.
        if (r.nuevo) {
          rastro(sid, "traer-fallido", "no se pudo cerrar su terminal: se borra el líder recién anotado");
          guardados = (await lideresApp()).filter((g) => g.sid !== sid);
        }
        return { ok: false, motivo: "abierto" };
      }
    }
    recienTraidos.set(sid, "terminal");
    await guardar();
    alCambio();
    return { ok: true };
  } finally {
    mandando.delete(sid);
  }
}

/**
 * Cambiar el modo de permisos (Shift+Tab, /plan…). Con proceso, por stdin
 * (`set_permission_mode`, también a mitad de un turno): el modo nuevo vuelve
 * por el stream. Sin proceso, queda guardado y se retoma con `--permission-mode`.
 */
export async function cambiarModo(sid: string, m: unknown): Promise<void> {
  const modo = modoDe(m);
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (!g) throw errorT("main.noEsDeLaApp");
  // Elegido a mano: deja de nacer en `auto`.
  if (g.permisoAuto) {
    delete g.permisoAuto;
    await guardar();
  }
  const p = procs.get(sid);
  // Con un motor sin modos el puente contestaría el suyo y se perdería lo elegido: se anota acá.
  if (p && manejaModos(claseDeModelo(g.modelo))) {
    p.p.stdin!.write(lineaModo(idPedido(), modo));
    return;
  }
  aplicarModo(g, modo);
  await guardar();
  alEv(sid, { tipo: "modo", modo });
}

/** Los pedidos sin contestar de un líder (una vista recargada no los vio llegar). */
export const pendientes = (sid: string): EventoPedido[] => [...preguntasChat.sueltas(sid), ...[...(procs.get(sid)?.pedidos.values() ?? [])].map((q) => q.ev)];

/**
 * Por dónde va el turno de `sid`, para quien llega tarde (electron/foto-turno.ts). `null`: no se sabe todavía (se está mandando
 * un mensaje y el turno no arrancó), así la vista no da por quieto lo que está por trabajar.
 */
export function foto(sid: string): FotoTurno | null {
  if (procs.get(sid)?.ocupado) return fotos.foto(sid);
  return mandando.has(sid) ? null : QUIETA;
}

const resultadoDePregunta = (id: string, chat: EstadoPregunta): EventoLider => ({ tipo: "resultado", id, texto: textoDeEstado(chat), error: false, ...(chat.ts ? { ts: chat.ts } : {}), chat });

/** Una pregunta suelta cambió: la vista recibe lo contestado y, si ya no falta nada, la tarjeta se va. */
function avisarPregunta(sid: string, x: { pedido: string; tool_use_id: string | null; estado: EstadoPregunta; evento?: EventoPedido }) {
  if (x.tool_use_id) alEv(sid, resultadoDePregunta(x.tool_use_id, x.estado));
  alEv(sid, x.evento && x.estado.abiertas.length ? x.evento : { tipo: "permisoFuera", id: x.pedido });
  alCambio();
}

/** El líder da por contestada una pregunta suya con lo que la persona escribió (`contestar_pregunta`). Tira con el motivo si no corresponde. */
export function contestarPorChat(sid: string, clave: string, x: { texto: string; opciones: readonly string[] }): void {
  avisarPregunta(sid, preguntasChat.contestar(sid, clave, x));
}

/** El líder retira una pregunta suya que ya no hace falta (`contestar_pregunta` con `retirar`). */
export function retirarPorChat(sid: string, clave: string): void {
  avisarPregunta(sid, preguntasChat.retirarSuelta(sid, clave));
}

/** ¿Ese pedido es de una pregunta suelta? Contestarla manda un mensaje: hace falta que el chat siga siendo de la app. */
export const esPreguntaSuelta = (sid: string, id: string): boolean => !procs.get(sid)?.pedidos.has(id) && !!preguntasChat.pedido(sid, id);

/**
 * Tocar (o descartar) la tarjeta de una pregunta suelta: devuelve lo que hay que mandarle al líder, si hay algo. Tira si ese pedido ya no
 * está abierto (se contestó desde otro aparato, el líder lo retiró): la vista no puede decir «contestaste» de algo que no llegó.
 */
function responderSuelta(sid: string, id: string, r: { ok: boolean; respuestas?: unknown }): Record<string, string> | null {
  const preguntas = preguntasChat.pedido(sid, id);
  if (!preguntas) throw errorT("main.pedidoYaCerrado");
  if (!r.ok) {
    const x = preguntasChat.descartar(sid, id);
    if (x) avisarPregunta(sid, { pedido: id, ...x });
    return null;
  }
  const answers = respuestasValidas(preguntas, r.respuestas);
  if (!answers) throw errorT("main.respuestasRaras");
  const x = preguntasChat.tocar(sid, id, answers);
  if (!x) return null;
  avisarPregunta(sid, { pedido: id, ...x });
  return x.nuevas;
}

/**
 * Contestar un pedido de permiso. `ok`: se permite con el input tal cual; si
 * no, se niega con `mensaje` (lo lee el modelo: "seguí planeando…"). Aprobar un
 * plan (ExitPlanMode) vuelve a bypass: `claude` volvería al modo de antes del plan.
 * AskUserQuestion: `ok` con `respuestas` (pregunta → lo elegido) va como `answers`
 * en el input; sin todas las respuestas no se contesta (error). Si la pregunta ya estaba suelta, devuelve lo que hay que mandarle.
 */
export function responderPermiso(sid: string, id: string, r: { ok: boolean; mensaje?: string; respuestas?: unknown }): Record<string, string> | null {
  const p = procs.get(sid);
  const q = p?.pedidos.get(id);
  if (!p || !q) return responderSuelta(sid, id, r);
  let input = q.input;
  if (r.ok && q.preguntas) {
    const answers = respuestasValidas(q.preguntas, r.respuestas);
    if (!answers) throw errorT("main.respuestasRaras");
    input = inputRespondido(q.input, answers);
  }
  p.pedidos.delete(id);
  preguntasChat.retirar(sid, id);
  const resp = r.ok
    ? ({ behavior: "allow", updatedInput: input } as const)
    : ({ behavior: "deny", message: String(r.mensaje ?? "").trim() || "The user denied this." } as const);
  p.p.stdin!.write(lineaPermiso(id, resp, q.tool_use_id));
  if (r.ok && q.herramienta === "ExitPlanMode") p.p.stdin!.write(lineaModo(idPedido(), MODO_DEFAULT));
  alEv(sid, { tipo: "permisoFuera", id });
  alCambio();
  return null;
}

const ARCHIVO_REVISIONES = path.join(ESTADO, "revisiones-pendientes.json");
/** Las revisiones que salieron y todavía no entraron en la cola del líder (en disco: un fallo de entrega no las pierde). */
const leerRevisiones = async (): Promise<Pendiente[]> => {
  const j = await readFile(ARCHIVO_REVISIONES, "utf8").then((t) => JSON.parse(t) as { pendientes?: unknown }, () => null);
  return Array.isArray(j?.pendientes) ? (j.pendientes as Pendiente[]).filter((p) => p && typeof p.sid === "string" && typeof p.mensaje === "string") : [];
};
const escribirRevisiones = (lista: Pendiente[]) => escribirAtomico(ARCHIVO_REVISIONES, JSON.stringify({ version: 1, pendientes: lista }));
/** Toda modificación de ese archivo pasa por acá (la revisión y el debate lo comparten): de a una, sin pisarse. */
const modificarRevisiones = crearModificador(leerRevisiones, escribirRevisiones);
const revisiones = crearTrabajos({
  ahora: Date.now,
  emitir: (e) => alEv(e.sid, { tipo: "revision", estado: e }),
  leer: leerRevisiones,
  escribir: escribirRevisiones,
  modificar: modificarRevisiones,
  // La guarda inversa de la del debate (`preparar`): con un debate vivo en ese líder no corre una revisión simple.
  ocupado: (sid) => debates.viva(sid),
});
/** Cómo entra la revisión en la conversación del líder: por su cola (la pone nucleo.ts, que es quien la tiene). */
let entregaRevision: (sid: string, texto: string) => Promise<unknown> = async () => {
  throw new Error("sin cola");
};
export const ponerEntregaRevision = (fn: typeof entregaRevision) => void (entregaRevision = fn);

/**
 * «Revisar con otro modelo»: el plan pendiente (ExitPlanMode `id`) lo lee otro modelo, que devuelve qué está bien, riesgos,
 * mejoras y un plan mejorado. Devuelve enseguida con el estado de la revisión (el trabajo sigue solo y avisa por el evento
 * `revision`). Al terminar, el líder recibe el plan negado y la revisión por su cola (la ventana la dibuja como tarjeta del
 * revisor): la integra y presenta el plan remasterizado. El plan sale de lo que dijo el líder, no de lo que mande la ventana.
 */
export async function revisarPlanLider(x: { sid: string; id: string; modelo: string; effort: string; nombre?: string }, correr: typeof correrRevisor = correrRevisor): Promise<RevisionEstado> {
  const sid = String(x?.sid);
  const q = procs.get(sid)?.pedidos.get(String(x?.id));
  if (!q || q.herramienta !== "ExitPlanMode") throw errorT("main.revisionSinPlan");
  const modelo = String(x.modelo ?? "");
  if (!revisoresPermitidos([modelo], excluirGuardado(), claseDeModelo(modelo) === "codex" && (await codexListo())).length) throw errorT("main.revisorNoSirve", { v: modelo });
  const effort = String(x.effort ?? "");
  // Un esfuerzo que el dueño apagó en Ajustes > Modelos no se corre (la ventana tampoco lo ofrece).
  if (effortApagado(modelo, effort, effortsPermitidosGuardado())) throw errorT("main.revisorEffortApagado", { v: modelo, e: effort });
  const g = (await lideresApp()).find((l) => l.sid === sid);
  if (!g) throw errorT("main.noEsDeLaApp");
  const nombre = String(x.nombre ?? "").slice(0, 60) || modelo;
  const plan = String((q.ev as { plan?: string | null }).plan ?? "");
  return revisiones.iniciar({ sid, planId: String(x.id), modelo, effort, plan, nombre }, () => ({
    correr: (m, e, p, o: OpcionesCorrida) => correr(m, e, p, g.cwd, o),
    pedidoOriginal: async () => (await temaDe(sid, await transcriptDe(sid, g.cwd))).primero ?? null,
    cwd: () => g.cwd,
    // Gemini corre en una carpeta vacía (agy no tiene modo sólo lectura): se le pega lo que el plan nombra. Claude lee solo.
    ...(claseDeModelo(modelo) === "gemini" ? { archivos: (p: string) => archivosDelPlan(p, g.cwd) } : {}),
    nombre: () => nombre,
    // El plan se niega sólo si sigue pendiente (la persona pudo contestarlo mientras el revisor leía).
    negar: (mensaje) => {
      if (procs.get(sid)?.pedidos.has(String(x.id))) responderPermiso(sid, String(x.id), { ok: false, mensaje });
    },
    entregar: (texto) => entregaRevision(sid, texto),
  }));
}

/** Cómo se avisa a la ventana de cada turno del debate (el evento `debate:turno`; lo pone nucleo.ts, que es quien difunde). */
let avisoDebate: (e: EventoDebate) => void = () => {};
export const ponerAvisoDebate = (fn: typeof avisoDebate) => void (avisoDebate = fn);

// Modelos chicos que pueden leer el proyecto con correrRevisor, en orden de desempate.
const modelosLectores = () => [
  { modelo: claudeActual("sonnet"), efforts: ["medium", "high"] },
  { modelo: "codex:gpt-6.2-sol", efforts: ["medium", "high"] },
  { modelo: claudeActual("haiku"), efforts: ["high", "medium"] },
];

/**
 * Modo debate de «Revisar con otro modelo» (docs/modo-debate-diseno.md): 2 o 3 modelos debaten el plan pendiente (ExitPlanMode `id`)
 * en rondas, de a un turno; el estado vive en debate-trabajo.ts. Al terminar, el líder recibe el plan negado y la conclusión por su
 * cola (marca `[[debate-de-plan …]]`); cancelar no manda nada y deja el plan pendiente. Los modelos y sus esfuerzos se validan igual
 * que en la revisión simple y el plan sale de lo que dijo el líder, no de lo que mande la ventana.
 */
export function debatesDe(correr: typeof correrRevisor = correrRevisor) {
  return crearDebates({
    avisar: (e) => avisoDebate(e),
    preparar: async (x) => {
      const q = procs.get(x.sid)?.pedidos.get(x.id);
      if (!q || q.herramienta !== "ExitPlanMode") throw errorT("main.revisionSinPlan");
      if (["corriendo", "entregando"].includes((await revisiones.estado(x.sid))?.fase ?? "")) throw errorT("main.revisionYaCorre");
      const participantes = x.participantes as readonly (Participante & { nombre?: string })[];
      const excluidos = excluirGuardado();
      const codexParticipa = participantes.some((p) => claseDeModelo(String(p.modelo)) === "codex") && (await codexListo());
      const permitidos = new Set(revisoresPermitidos(participantes.map((p) => String(p.modelo)), excluidos, codexParticipa));
      const efforts = effortsPermitidosGuardado();
      for (const p of participantes) {
        if (!permitidos.has(p.modelo)) throw errorT("main.revisorNoSirve", { v: p.modelo });
        // Un esfuerzo que el dueño apagó en Ajustes > Modelos no se corre (la ventana tampoco lo ofrece).
        if (effortApagado(p.modelo, p.effort, efforts)) throw errorT("main.revisorEffortApagado", { v: p.modelo, e: p.effort });
      }
      const g = (await lideresApp()).find((l) => l.sid === x.sid);
      if (!g) throw errorT("main.noEsDeLaApp");
      const nombres = new Map(participantes.map((p) => [p.modelo, String(p.nombre ?? "").slice(0, 60) || p.modelo]));
      const idPendiente = randomUUID();
      const inicio = Date.now();
      return {
        plan: String((q.ev as { plan?: string | null }).plan ?? ""),
        deps: {
          correr: (m, e, p, o: OpcionesCorrida) => correr(m, e, p, g.cwd, o),
          // Habla primero y concluye el de más cupo libre (sin dato, al final; a igualdad, el orden en que se eligieron).
          cupo: (m) => cupoLibreDeModelo(m, cuposActuales()),
          informe: async (entrada) => {
            if (!entrada.cwd || entrada.señal.aborted) return null;
            const candidatos = modelosLectores();
            const ids = candidatos.map((c) => c.modelo);
            const lectoresPermitidos = new Set(revisoresPermitidos(ids, excluidos, codexParticipa || (await codexListo())));
            const cupos = cuposActuales();
            const lector = elegirLector({
              candidatos,
              permitido: (m) => lectoresPermitidos.has(m),
              effortApagado: (m, e) => effortApagado(m, e, efforts),
              cupo: (m) => cupoLibreDeModelo(m, cupos),
            });
            if (!lector) return null;
            return armarInforme({
              ...entrada,
              correr: ({ prompt, cwd, señal }) => correr(lector.modelo, lector.effort, prompt, cwd, { avance: () => {}, señal }),
            });
          },
          pedidoOriginal: async () => (await temaDe(x.sid, await transcriptDe(x.sid, g.cwd))).primero ?? null,
          cwd: () => g.cwd,
          // Gemini corre en una carpeta vacía (agy no tiene modo sólo lectura): se le pega lo que el plan nombra. Claude lee solo.
          ...(participantes.some((p) => claseDeModelo(p.modelo) === "gemini") ? { archivos: (p: string) => archivosDelPlan(p, g.cwd) } : {}),
          nombre: (m) => nombres.get(m) ?? m,
          // El plan se niega sólo si sigue pendiente (la persona pudo contestarlo mientras debatían).
          negar: (mensaje) => {
            if (procs.get(x.sid)?.pedidos.has(x.id)) responderPermiso(x.sid, x.id, { ok: false, mensaje });
          },
          // La conclusión se guarda en disco hasta que entra por la cola del líder (como la revisión simple: un fallo de entrega no la pierde).
          guardar: (mensaje) =>
            modificarRevisiones((l) => [...l.filter((p) => p.id !== idPendiente), { id: idPendiente, sid: x.sid, planId: x.id, modelo: participantes[0]!.modelo, nombre: [...nombres.values()].join(", "), mensaje, inicio }]),
          entregar: async (texto) => {
            await entregaRevision(x.sid, texto);
            await modificarRevisiones((l) => l.filter((p) => p.id !== idPendiente)).catch(() => {});
          },
        },
      };
    },
  });
}
const debates = debatesDe();
export const iniciarDebatePlan = debates.iniciar;
export const debateDe = debates.estado;
export const responderDebate = debates.responder;
export const cortarDebate = debates.cortar;
export const cancelarDebate = debates.cancelar;
export const descartarDebate = debates.descartar;

/** El estado de la revisión de un líder (la que corre, o cómo terminó la última), o `null`. */
export const revisionDe = (sid: string) => revisiones.estado(String(sid));
/** Corta al revisor de ese líder. */
export const cancelarRevision = (sid: string) => revisiones.cancelar(String(sid));
/** Reintenta entregar la revisión guardada de ese líder. */
export const reintentarRevision = (sid: string) => revisiones.reintentar(String(sid), (t) => entregaRevision(String(sid), t));
/** Saca de la vista la última revisión terminada. */
export const descartarRevision = (sid: string) => revisiones.descartar(String(sid));

/** Frena una tarea de fondo de ese líder (un Bash o un Agent), sin tocar el turno. Sólo `claude` con el proceso vivo: los demás no tienen tareas con id. */
export async function frenarTarea(sid: string, tarea: string): Promise<void> {
  const p = procs.get(sid);
  if (!p || p.clase !== "claude" || !/^[\w-]{1,64}$/.test(tarea)) throw errorT("main.tareaNoFreno");
  const r = await control(p, (id) => lineaFrenarTarea(id, tarea));
  if (!r?.ok) throw errorT("main.tareaNoFreno");
}

/** Parar la respuesta: interrupt por stdin; si no contesta, SIGINT. */
export function parar(sid: string) {
  const p = procs.get(sid);
  if (!p || !p.ocupado) return;
  p.p.stdin!.write(lineaParar(idPedido()));
  const pid = p.p;
  clearTimeout(p.parando);
  p.parando = setTimeout(() => {
    if (procs.get(sid) === p && p.ocupado) {
      // Lo corta el usuario con Parar: que salga por la señal no es que haya muerto.
      p.adrede = true;
      interrumpir(pid);
    }
  }, PARAR_MS);
  p.parando.unref();
}

/**
 * Por qué se cerró o se borró un líder (queda en el log): a mano con "Cerrar líder", Archivar, Borrar, Quitar
 * (uno sin proceso), el analista de Ramas, un traer que falló, el reinicio por Claude Code y la salida de trama.
 */
export const MOTIVOS = ["cerrar", "archivar", "borrar", "quitar", "analista", "traer-fallido", "reinicio", "salida"] as const;
export type Motivo = (typeof MOTIVOS)[number];

/** Una línea en el log por cada cierre o borrado de un líder: cuál (nombre e id) y por qué. La hora la pone el log. */
function rastro(sid: string, motivo: Motivo | "sin-motivo", detalle: string) {
  log.escribir("info", "lider", `${motivo}: "${nombreDe(sid) ?? "?"}" (${sid}) · ${detalle}`);
}

/**
 * Cerrar un líder de la app: corta la respuesta si la hay (SIGTERM), cierra
 * su proceso y lo saca de lideres.json. La sesión de Claude queda en disco.
 * `motivo` (de `MOTIVOS`; otra cosa cuenta como "sin-motivo") sólo va al log.
 */
export async function cerrar(sid: string, motivo?: unknown): Promise<void> {
  const p = procs.get(sid);
  const m = MOTIVOS.find((x) => x === motivo) ?? "sin-motivo";
  rastro(sid, m, `${p ? (p.ocupado ? "respondiendo, se corta" : "con proceso") : "sin proceso"}; sale de lideres.json`);
  if (p) {
    p.adrede = true;
    if (p.ocupado) p.p.kill("SIGTERM");
    await terminar(p);
  }
  guardados = (await lideresApp()).filter((g) => g.sid !== sid);
  await guardar();
  olvidarConv(sid);
  for (const x of preguntasChat.cerrarChat(sid)) avisarPregunta(sid, x);
  alCambio();
}

/** Cuánto se espera, como mucho, a que los líderes cierren al salir de trama: la sesión que se cierra no espera más (systemd mata a los 90 s). */
export const TOPE_SALIDA_MS = 10_000;

/**
 * Al salir de trama: los ociosos se cierran (stdin), y con `forzar` también
 * los ocupados (SIGTERM). Sin `forzar`, espera a que los ocupados terminen, pero
 * nunca más de `topeMs`: lo que siga vivo entonces se corta (SIGTERM; su
 * conversación queda en disco y se retoma con `--resume`) y queda en el log.
 * Devuelve los nombres de los que no cerraron a tiempo. Con `dormir: false` ("Cerrar y parar todo": el usuario pidió que
 * no quede nada corriendo) no se los marca `dormido`: al arrancar no vuelven solos.
 */
export async function cerrarTodos(forzar: boolean, topeMs: number = TOPE_SALIDA_MS, dormir = true): Promise<string[]> {
  const vivos = [...procs.entries()];
  // Antes de cerrar nada: quién tenía proceso, para levantarlo al arrancar (`reanudarDormidos`). Si algo corta la salida a
  // medias (SIGKILL de systemd), la marca ya está en disco.
  const ls = await lideresApp();
  const ahora = Math.floor(Date.now() / 1000);
  let marcados = 0;
  for (const [sid, p] of vivos) {
    const g = ls.find((l) => l.sid === sid);
    const duerme = dormir && !!g && g.rol !== "analista";
    if (g && duerme) {
      g.dormido = ahora;
      marcados++;
    }
    rastro(sid, "salida", `trama sale (cerrar, reiniciar o apagar): ${forzar && p.ocupado ? "respondiendo, se corta" : "se cierra"}${duerme ? "; queda dormido y vuelve al arrancar" : ""}`);
  }
  if (marcados) await guardar();
  const hechos = new Set<string>();
  /** Los que recibieron SIGTERM en esta salida (cortados a propósito o por no cerrar a tiempo): va a la salud (salud-eventos.ts). */
  const cortados = new Set<string>();
  const todos = Promise.all(
    vivos.map(async ([sid, p]) => {
      p.adrede = true;
      if (forzar && p.ocupado) {
        p.p.kill("SIGTERM");
        cortados.add(sid);
      }
      if (!p.ocupado || forzar) await terminar(p, p.ocupado ? GRACIA_EOF_MS : GRACIA_EOF_OCIOSO_MS);
      else await new Promise<void>((ok) => p.libre.push(() => void terminar(p).then(ok)));
      hechos.add(sid);
    }),
  );
  let reloj: NodeJS.Timeout | undefined;
  const tarde = new Promise<boolean>((ok) => (reloj = setTimeout(() => ok(true), topeMs)));
  const pasoElTope = await Promise.race([todos.then(() => false), tarde]);
  clearTimeout(reloj);
  // Lo que los líderes que salieron dejaron escribiéndose (guardar, uso, relevos): antes de devolver, para que nada caiga después.
  if (!(await esperarEscrituras(TOPE_ESCRITURAS_MS))) log.escribir("aviso", "salida", `las escrituras pendientes no terminaron en ${TOPE_ESCRITURAS_MS / 1000} s; se sigue sin esperarlas`);
  if (!pasoElTope) {
    if (cortados.size) anotarSalud({ tipo: "lideres-cortados", n: cortados.size });
    return [];
  }
  const sin = vivos.filter(([sid]) => !hechos.has(sid));
  for (const [sid, p] of sin)
    if (p.p.exitCode === null && p.p.signalCode === null) {
      p.p.kill("SIGTERM");
      cortados.add(sid);
    }
  if (cortados.size) anotarSalud({ tipo: "lideres-cortados", n: cortados.size });
  const nombres = sin.map(([sid]) => nombreDe(sid) ?? sid.slice(0, 8));
  log.escribir("aviso", "salida", `${nombres.length} líder(es) no cerraron en ${topeMs / 1000} s y se cortaron: ${nombres.join(", ")}`);
  return nombres;
}

/**
 * Levanta a un líder de la app con su sesión (`--resume`, o `--session-id` si nunca tuvo turno) sin mandarle nada: ocioso, no gasta
 * tokens. No lo hace si es el analista, si ya tiene proceso, si está abierto en una terminal o si su modelo local no está listo (lo
 * carga su próximo mensaje). Devuelve si lo lanzó.
 */
async function levantar(g: Guardado): Promise<boolean> {
  if (g.rol === "analista" || procs.has(g.sid) || mandando.has(g.sid) || (await ajeno(g.sid))) return false;
  const hay = (g.cambios?.length || g.heredado ? await transcriptFamilia(g.sid, familiaDeModelo(g.modelo), g.cwd) : await transcriptDe(g.sid, g.cwd)) !== null;
  // Uno local vuelve ocioso sin cargar el modelo (nada de GPU al arrancar trama): lo carga su próximo mensaje.
  const local = localDe(g.modelo) ? await locales.destino(g.modelo).catch(() => undefined) : undefined;
  if (localDe(g.modelo) && !local) return false;
  const extra = await extraDe(g.modelo, g.cwd).catch((e) => (silencio("reanudar-extra")(e), null));
  if (!extra) return false;
  lanzar(g, hay, local && (await conContexto(local, g.cwd)), extra);
  return true;
}

/** Lo que `reanudarDormidos` necesita saber de afuera para decidir a quién levantar. Sin esto (o sin saberlo) se levanta a todos, como antes. */
export type ContextoReanudar = {
  /** Epoch s de "ahora" (para las pruebas). */
  ahora?: number;
  /** Tiene workers de `pa` vivos. `undefined` si no se pudo leer la lista: se lo levanta por las dudas. */
  conWorkers?: (sid: string) => boolean | undefined;
  /** Tiene algo en la cola de mensajes o en camino. */
  enCola?: (sid: string) => boolean;
};

/**
 * Al arrancar: levanta de nuevo (`--resume`) a los líderes de la app que tenían proceso cuando trama se cerró
 * (`dormido`, lo anota `cerrarTodos`), pero sólo a los que lo piden (`debeLevantarse`, actividad-lider.ts): con un turno en las
 * últimas 24 h, con workers vivos o con algo en la cola. Los demás quedan sin proceso, en la barra con su caja, sin Murió ni conversación
 * perdida: su próximo mensaje hace el `--resume`. Así un reinicio no deja decenas de `claude` ociosos (~186 MB cada uno) de chats de hace
 * días. Uno que nunca tuvo un turno no tiene transcript: se lo lanza con `--session-id`, no con `--resume`. Sin mandarles nada (no gasta
 * tokens). Los de una terminal (`ajeno`) no se tocan. El que no se pueda levantar queda sin proceso y retomable (`lanzar`: `fin`).
 * Escalonado: no son N `claude` arrancando juntos. Devuelve los sids que quedaron con proceso.
 */
export async function reanudarDormidos(escalonMs = 150, ctx: ContextoReanudar = {}): Promise<string[]> {
  const ls = (await lideresApp()).filter((g) => g.dormido);
  const ahora = ctx.ahora ?? Math.floor(Date.now() / 1000);
  const hechos: string[] = [];
  for (const g of ls) {
    delete g.dormido;
    const conWorkers = ctx.conWorkers?.(g.sid) ?? true;
    if (!debeLevantarse({ ultimo: g.ultimo, creado: g.creado, conWorkers, enCola: ctx.enCola?.(g.sid) ?? false }, ahora)) continue;
    if (!(await levantar(g))) continue;
    // Hasta que conteste algo, si se cae no es un líder que murió (`Proc.arranque`).
    const x = procs.get(g.sid);
    if (x) x.arranque = true;
    hechos.push(g.sid);
    if (escalonMs > 0) await new Promise((ok) => setTimeout(ok, escalonMs));
  }
  if (ls.length) {
    await guardar();
    alCambio();
  }
  return hechos;
}

/**
 * Al arrancar: los líderes que tenían proceso (`corriendo`) cuando trama se cortó sin cerrarlos (la PC se reinició, se cayó la app,
 * Windows mató el árbol de procesos) quedan `dormido`, igual que si Trama los hubiera cerrado bien: cerrar o reiniciar la app nunca
 * vuelve muerto a un líder. `reanudarDormidos` los levanta (`--resume`) y, si no, escribirles los retoma. Murió queda sólo para
 * el que se cae con Trama andando (`lanzar`: `fin`). Devuelve los sids que se cortaron.
 */
export async function marcarCortados(): Promise<string[]> {
  const ahora = Math.floor(Date.now() / 1000);
  const cortados: string[] = [];
  let cambio = false;
  for (const g of await lideresApp()) {
    if (!g.corriendo) continue;
    cambio = true;
    const cortado = !g.dormido && g.rol !== "analista" && !procs.has(g.sid);
    delete g.corriendo;
    if (!cortado) continue;
    g.dormido = ahora;
    cortados.push(g.sid);
    rastro(g.sid, "sin-motivo", "Trama se cortó con el líder en marcha (se cortó la PC o la app): queda dormido y vuelve al arrancar");
  }
  if (cambio) {
    await guardar();
    alCambio();
  }
  return cortados;
}

// --- Leer (también los de la terminal) -------------------------------------------

/** Dónde está el transcript de una sesión: el de su cwd o, si no, el que aparezca en `projects/`. */
export async function transcriptDe(sid: string, cwd?: string): Promise<string | null> {
  if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid });
  const directa = path.join(PROYECTOS, dirProyecto(cwd ?? HOME), `${sid}.jsonl`);
  const hay = (f: string) => access(f).then(() => true, () => false);
  // Una conversación que cambió de motor tiene un transcript por motor: el de ahora primero.
  const g = guardados?.find((l) => l.sid === sid);
  if (g?.cambios?.length) {
    const actual = await transcriptFamilia(sid, familiaDeModelo(g.modelo), cwd ?? g.cwd);
    if (actual) return actual;
  }
  if (await hay(directa)) return enteroDe(directa);
  // Un líder de Gemini guarda el suyo aparte (agy-puente.ts): no entra al consumo ni al historial de Claude.
  const gemini = transcriptGemini(sid);
  if (await hay(gemini)) return gemini;
  // Y uno de dsh, el suyo (dsh-puente.ts), igual de aparte.
  const dsh = transcriptDsh(sid);
  if (await hay(dsh)) return dsh;
  const opencode = transcriptOpencode(sid);
  if (await hay(opencode)) return opencode;
  const codex = transcriptCodex(sid);
  if (await hay(codex)) return codex;
  const grok = transcriptGrok(sid);
  if (await hay(grok)) return grok;
  for (const d of await readdir(PROYECTOS).catch(() => [] as string[])) {
    const f = path.join(PROYECTOS, d, `${sid}.jsonl`);
    if (await hay(f)) return enteroDe(f);
  }
  return deWorkerComprimido(sid);
}

const sinDescomprimir = (sid: string) => (e: unknown) => (log.escribir("error", "lider", `no pude descomprimir ${sid}: ${e instanceof Error ? e.message : e}`), null);
/** Con un comprimido al lado, el `.jsonl` es sólo lo último (Claude lo volvió a crear al escribir): `claude --resume` los necesita juntos. */
const enteroDe = async (f: string): Promise<string> => {
  if (await access(comprimidoDe(f)).then(() => true, () => false)) await restaurarTranscript(f).catch(sinDescomprimir(path.basename(f, ".jsonl")));
  return f;
};
/** Un worker viejo que se abre como líder: su transcript puede estar sólo comprimido, y `claude --resume` necesita el de verdad (transcript-zst.ts). */
const deWorkerComprimido = (sid: string) => restaurarPorSid(PROYECTOS, sid).catch(sinDescomprimir(sid));

/** El transcript de un motor en un líder (`null`: ese motor todavía no habló en él). El de Claude vive en `projects/` de su carpeta, o en la que aparezca. */
export async function transcriptFamilia(sid: string, familia: Familia, cwd?: string): Promise<string | null> {
  if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid });
  const hay = (f: string) => access(f).then(() => true, () => false);
  const propio = familia === "gemini" ? transcriptGemini(sid) : familia === "dsh" ? transcriptDsh(sid) : familia === "opencode" ? transcriptOpencode(sid) : familia === "codex" ? transcriptCodex(sid) : familia === "grok" ? transcriptGrok(sid) : null;
  if (propio) return (await hay(propio)) ? propio : null;
  const directa = path.join(PROYECTOS, dirProyecto(cwd ?? HOME), `${sid}.jsonl`);
  if (await hay(directa)) return enteroDe(directa);
  for (const d of await readdir(PROYECTOS).catch(() => [] as string[])) {
    const f = path.join(PROYECTOS, d, `${sid}.jsonl`);
    if (await hay(f)) return enteroDe(f);
  }
  return deWorkerComprimido(sid);
}

/** La conversación de un líder que cambió de motor: los transcripts de todos los motores por los que pasó, juntos y con una raya en cada cambio. */
async function convUnida(g: Guardado): Promise<EstadoConv> {
  const cambios = g.cambios ?? [];
  const inicial = cambios.length ? familiaDeModelo(cambios[0].de) : familiaDeModelo(g.modelo);
  const pasos = cambios.map((cambio) => ({ cambio, a: familiaDeModelo(cambio.a) }));
  const porFamilia = new Map<Familia, EstadoConv>();
  for (const f of new Set<Familia>([inicial, ...pasos.map((x) => x.a)])) porFamilia.set(f, await convDe(`${g.sid}#${f}`, await transcriptFamilia(g.sid, f, g.cwd)));
  const propia = unirConvs(porFamilia, inicial, pasos);
  let { todos, compactaciones } = propia;
  // Una rama con relevo: delante de lo propio, la conversación de donde salió (en ningún transcript de este líder).
  const base = g.heredado ? await convHeredada(g.heredado) : null;
  if (base) {
    todos = [...base.todos.map(({ motor: _m, previa: _p, ...resto }) => resto), ...todos];
    compactaciones += base.compactaciones;
  }
  return { ...propia, todos: aplicarCortes(todos, g.cortes ?? []), compactaciones };
}

/** La conversación del líder de donde sale una rama con relevo, hasta el mensaje de la rama; `null` si ya no se encuentra. */
async function convHeredada(h: Rama): Promise<EstadoConv | null> {
  const o = (await lideresApp()).find((l) => l.sid === h.de);
  if (o) return hastaMensaje(await convUnida(o), h.hasta);
  const fam = await familiaDeTranscript(h.de);
  return hastaMensaje(await convDe(`${h.de}#${fam}`, await transcriptFamilia(h.de, fam)), h.hasta);
}

/** El transcript de un líder de Gemini (lo escribe su puente): `$HILOS_STATE/gemini/<sid>.jsonl`. */
export const transcriptGemini = (sid: string) => path.join(ESTADO, "gemini", `${sid}.jsonl`);

/** El transcript de un líder de DeepSeek Harness (lo escribe su puente): `$HILOS_STATE/dsh/<sid>.jsonl`. */
export const transcriptDsh = (sid: string) => path.join(ESTADO, "dsh", `${sid}.jsonl`);

/** El transcript de un líder de opencode (lo escribe el mismo puente que el de dsh): `$HILOS_STATE/opencode/<sid>.jsonl`. */
export const transcriptOpencode = (sid: string) => path.join(ESTADO, "opencode", `${sid}.jsonl`);

/** El transcript de un líder de Grok (lo escribe el puente ACP, dsh-puente.ts): `$HILOS_STATE/grok/<sid>.jsonl`. */
export const transcriptGrok = (sid: string) => path.join(ESTADO, "grok", `${sid}.jsonl`);
/** El transcript de un líder de ChatGPT (lo escribe su puente, codex-puente.ts): `$HILOS_STATE/codex/<sid>.jsonl`. */
export const transcriptCodex = (sid: string) => path.join(ESTADO, "codex", `${sid}.jsonl`);

/** Dónde va a estar el transcript de un líder de la app (antes de su primer turno no existe). */
export const transcriptPorDefecto = (sid: string) => path.join(PROYECTOS, dirProyecto(HOME), `${sid}.jsonl`);

export type PedidoConversacion = {
  sid: string;
  n?: number;
  antes?: number | null;
  sinImagenes?: boolean;
  soloImagenes?: boolean;
  completa?: boolean;
  parcial?: boolean;
  antesUuid?: string | null;
  antesOffset?: number;
  parcialTotal?: number | null;
};

export type PedidoMarcas = Pick<PedidoConversacion, "sid" | "antes" | "parcial" | "antesUuid" | "antesOffset" | "parcialTotal">;

const MAX_MEDIDAS_PAGINA = 24;
/** Cuánto espera la página las medidas: son para que el texto no salte, nunca para frenarlo. */
const ESPERA_MEDIDAS_MS = 150;

/** ¿`sid` pertenece a un líder conocido (app, terminal viva o historial)? */
export function esChatDeLider(sid: string, delHistorial?: (sid: string) => Promise<boolean>): () => Promise<boolean> {
  let memo: Promise<boolean> | null = null;
  return () =>
    (memo ??= (async () =>
      (await lideresApp()).some((g) => g.sid === sid) ||
      (await sesionesVivas()).some((s) => s.id === sid && s.entrypoint === "cli") ||
      (delHistorial ? await delHistorial(sid) : false))());
}

/** Una página de la conversación de un líder, con la forma de `pa --hilo --json`. Las preguntas que pasaron por el chat, como están de verdad. */
export async function conversacionLider(x: PedidoConversacion, extra?: { zona?: Zona; delHistorial?: (sid: string) => Promise<boolean> }) {
  const pag = await paginaLider(x);
  const mensajes = pag.mensajes.map((crudo) => {
    const m = conRemitente(crudo, remitentes.de, remitentes.desde());
    if (!m.det?.some((d) => preguntasChat.estadoDe(x.sid, d.id))) return m;
    const det = m.det.map((d) => {
      const chat = preguntasChat.estadoDe(x.sid, d.id);
      return chat ? { ...d, resultado: { texto: textoDeEstado(chat), error: false, ts: chat.ts, chat } } : d;
    });
    return { ...m, det };
  });
  // Medidas `[ancho, alto]` de las imágenes locales nombradas por el líder en esta página (sólo lectura del encabezado),
  // para reservar el hueco con su proporción exacta antes de bajar los bytes.
  const rutas = new Set<string>();
  for (const m of mensajes) {
    if (m.rol !== "assistant" || !m.texto?.includes("![")) continue;
    if (m.modelo === "<synthetic>" || m.error !== undefined || m.meta || m.resumen || m.compacto || m.destrabo || m.cambio) continue;
    for (const u of imagenesEnTexto(m.texto)) {
      const r = rutaImagen(u)?.ruta;
      if (r) rutas.add(r);
      if (rutas.size >= MAX_MEDIDAS_PAGINA) break;
    }
    if (rutas.size >= MAX_MEDIDAS_PAGINA) break;
  }
  if (!rutas.size) return { ...pag, mensajes };
  const puesta = extra?.zona ? esChatDeLider(x.sid, extra.delHistorial) : undefined;
  const medidas: Record<string, [number, number]> = {};
  const todas = Promise.all(
    [...rutas].map(async (r) => {
      const med = await leerMedidaImagen(r, { zona: extra?.zona, puesta });
      if (med) medidas[r] = med;
    }),
  );
  let reloj: NodeJS.Timeout | undefined;
  await Promise.race([todas, new Promise<void>((ok) => (reloj = setTimeout(ok, ESPERA_MEDIDAS_MS)))]);
  clearTimeout(reloj);
  // Copia: lo que llegue después ya no es de esta página.
  return Object.keys(medidas).length ? { ...pag, mensajes, medidas: { ...medidas } } : { ...pag, mensajes };
}

/** Sólo las imágenes en base64 de una página del líder, para entregarlas después de pintar el texto. */
export async function imagenesLider(x: PedidoConversacion) {
  const pag = await paginaLider({ ...x, sinImagenes: false, soloImagenes: true });
  return imagenesDePagina(pag);
}

/** Cuántas veces compactó el chat entero y lo que quedó después de la última, para completar una página con `conteoPendiente`. */
export async function conteoLider(sid: string): Promise<{ version: 1; id: string } & Partial<Conteo>> {
  const { conv, transcript, parcial } = await convLiderCola(sid, 54);
  return { version: 1, id: sid, ...(parcial && transcript ? await convConteo(sid, transcript) : conteoDe(conv)) };
}

/** Los mensajes como los miran las imágenes: con lo que mandó otro agente marcado. */
const paraImagenes = (lista: readonly Crudo[]): MensajeDeChat[] => marcarDeAgente(lista, (id) => !!remitentes.de(id), sinAviso);

const platLocal = plataformaActual();
const imagenesPuestasCola = crearImagenesPuestas(async (sid) => paraImagenes(visibles((await convLiderCola(sid, 54)).conv.todos)), undefined, platLocal);
const imagenesPuestas = crearImagenesPuestas(async (sid) => paraImagenes(visibles((await convLider(sid)).conv.todos)), undefined, platLocal);

/**
 * ¿Puso o abrió el líder de `sid` la imagen `ruta` en su conversación, su turno en vivo o una pregunta abierta?
 * (zona remota: imagen-local.ts). El `sid` tiene que ser de un líder: uno de la app, una terminal viva o un chat del
 * historial (`delHistorial`). Un worker de `pa` entra por su propio camino en `imagen-autorizada.ts`.
 */
export async function imagenDelLider(sid: string, ruta: unknown, delHistorial: (sid: string) => Promise<boolean>): Promise<boolean> {
  const pedida = claveRutaMostrable(ruta, platLocal);
  if (!pedida) return false;
  const esDeLider = esChatDeLider(sid, delHistorial);
  if (imagenEnVivo(foto(sid)?.hace, pendientes(sid), pedida, platLocal) && (await esDeLider())) return true;
  if (await imagenesPuestasCola(sid, ruta, esDeLider)) return true;
  if (!(await convLiderCola(sid, 54)).parcial) return false;
  return imagenesPuestas(sid, ruta, esDeLider);
}

/** Sin proceso y quieto más que esto, la barra lo pliega en «Dormidos» (`MUERTO_S` de barra/arbol.ts): ya no cuenta como abierto. */
const DORMIDO_S = 7 * 24 * 3600;

/** Las carpetas de trabajo de los chats abiertos (los de la app que no duermen y las terminales vivas), para la zona remota. */
export async function carpetasDeChats(): Promise<string[]> {
  const [app, vivas] = await Promise.all([lideresApp(), sesionesVivas()]);
  const desde = Date.now() / 1000 - DORMIDO_S;
  const abiertos = app.filter((g) => g.rol !== "analista" && (procDe(g.sid) || Math.max(g.ultimo, g.creado, g.retomado ?? 0) >= desde));
  const cwds = [...abiertos.map((g) => g.cwd), ...vivas.filter((s) => s.entrypoint === "cli").map((s) => s.cwd)];
  return [...new Set(cwds.filter((c): c is string => !!c))];
}

/** Dónde está cada mensaje de la persona y cada decisión en todo el chat, también en lo que la vista no cargó (`lider:marcas`, marcas-chat.ts). */
export async function marcasLider(x: PedidoMarcas): Promise<MarcasChat> {
  const { conv } = await convLider(String(x.sid));
  const lista = visibles(conv.todos);
  // La vista cuenta desde la cola que leyó: se le dice cuánto se corre para llegar a los números del chat entero.
  const corte = x.parcial && x.antes != null ? corteReal(lista, { ...x, antes: x.antes }) : (x.antes ?? null);
  const abiertas = new Set(pendientes(x.sid).map((p) => p.tool_use_id).filter((id): id is string => !!id));
  const marcas = marcasDeChat(lista, {
    antes: corte,
    limpiar: (m) => conRemitente(m, remitentes.de, remitentes.desde()),
    abierta: (id) => abiertas.has(id) || !!preguntasChat.estadoDe(x.sid, id)?.abiertas.length,
    estadoDe: (id) => preguntasChat.estadoDe(x.sid, id),
  });
  return x.parcial && x.antes != null && corte !== null ? { ...marcas, desplazamiento: corte - x.antes } : marcas;
}

/** Dónde cae en el chat entero el `antes` de una vista que sólo leyó la cola: por el `uuid` de su primer mensaje o, sin él, contando desde el final. */
function corteReal(lista: readonly { uuid?: string | null }[], x: Pick<PedidoConversacion, "antesUuid" | "antesOffset" | "parcialTotal"> & { antes: number }): number {
  let corte = x.antesUuid ? lista.findLastIndex((m) => m.uuid === x.antesUuid) : -1;
  if (corte >= 0 && typeof x.antesOffset === "number" && x.antesOffset > 0) corte = Math.max(0, corte - Math.floor(x.antesOffset));
  if (corte < 0) corte = typeof x.parcialTotal === "number" ? Math.max(0, lista.length - (x.parcialTotal - x.antes)) : x.antes;
  return corte;
}

async function paginaLider(x: PedidoConversacion) {
  const n = Number(x.n) > 0 ? Number(x.n) : 50;
  const sinImagenes = x.sinImagenes === true;
  // Un cliente viejo no manda `parcial`, `sinImagenes` ni `soloImagenes` ni sabe traducir `desplazamiento` al subir:
  // para él se devuelven índices reales y fotos completas, así puede recorrer todo el chat sin saltear nada.
  const admiteParcial = x.parcial === true || sinImagenes || x.soloImagenes === true;
  if (x.antes == null && !x.completa && admiteParcial) {
    const { conv, transcript, parcial, inicio } = await convLiderCola(x.sid, n + 4);
    const pag = paginaDe(conv, x.sid, transcript, { n, antes: null, parcial, colaInicio: inicio, sinImagenes });
    if (!parcial || !transcript) return pag;
    // En la cola se ven sólo las últimas compactaciones: la cuenta entera va si ya se hizo; si no, se pide aparte (`conteoLider`).
    const conteo = await conteoListo(x.sid, transcript);
    return conteo ? { ...pag, ...conteo } : { ...pag, conteoPendiente: true as const };
  }
  const { conv, transcript } = await convLider(x.sid);
  if (x.antes != null && x.parcial) {
    const lista = visibles(conv.todos);
    const corte = corteReal(lista, { ...x, antes: x.antes });
    const desplazamiento = corte - x.antes;
    return { ...paginaDe(conv, x.sid, transcript, { n, antes: corte, sinImagenes }), ...(desplazamiento !== 0 ? { desplazamiento } : {}) };
  }
  return paginaDe(conv, x.sid, transcript, { n, antes: x.antes ?? null, sinImagenes });
}

/** Sólo la cola del transcript de un líder (primera pantalla sin leer un archivo enorme entero). */
async function convLiderCola(sid: string, minMensajes: number): Promise<{ conv: EstadoConv; transcript: string | null; parcial: boolean; inicio: number }> {
  const g = (await lideresApp()).find((l) => l.sid === sid);
  const cwd = g?.cwd ?? ((await sesionesVivas()).find((s) => s.id === sid)?.cwd || undefined);
  const t = await transcriptDe(String(sid), cwd);
  if (g && conVista(g)) return { conv: await convUnida(g), transcript: t, parcial: false, inicio: 0 };
  const rama = t ? undefined : (await lideresApp()).find((l) => l.sid === sid)?.rama;
  if (rama) return { conv: hastaUuid(await convDe(rama.de, await transcriptDe(rama.de)), rama.hasta), transcript: null, parcial: false, inicio: 0 };
  const { est, parcial, inicio } = await convCola(sid, t, minMensajes);
  return { conv: est, transcript: t, parcial, inicio };
}

/** La conversación entera de un líder, armada (conv-cache.ts la recuerda), y su transcript. */
async function convLider(sid: string): Promise<{ conv: EstadoConv; transcript: string | null }> {
  const g = (await lideresApp()).find((l) => l.sid === sid);
  // Un chat que no es de la app (una terminal, el celular) sólo se conoce por su sesión viva: de ahí sale su carpeta.
  const cwd = g?.cwd ?? ((await sesionesVivas()).find((s) => s.id === sid)?.cwd || undefined);
  const t = await transcriptDe(String(sid), cwd);
  if (g && conVista(g)) return { conv: await convUnida(g), transcript: t };
  // Una rama sin su primer turno no tiene transcript: se ve lo que tiene el líder de origen hasta el mensaje de donde sale.
  const rama = t ? undefined : (await lideresApp()).find((l) => l.sid === sid)?.rama;
  if (rama) return { conv: hastaUuid(await convDe(rama.de, await transcriptDe(rama.de)), rama.hasta), transcript: null };
  return { conv: await convDe(sid, t), transcript: t };
}

