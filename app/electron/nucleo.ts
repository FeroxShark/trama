// El núcleo de trama, sin Electron: lo que el frontend le puede pedir (por el preload,
// `window.hilos`, o por red): hilos, conversaciones, statusline (uso y líderes), leídos y las
// acciones (Cerrar, Parar, Escribirle, Nueva tarea). Lo que cambia se avisa mirando archivos con
// inotify (nada de polling) y sale a quienes escuchan (`escuchar`): la ventana, el celular.
// La ventana lo usa por ipc.ts, que le suma lo que es sólo de la pantalla de la PC.
import { guardarArchivo, limpiarAdjuntos } from "./archivos.js";
import { leerArchivoVisto } from "./archivo-ver.js";
import { tiposDeRutas } from "./archivo-existe.js";
import { leerSalidaTarea } from "./tarea-salida.js";
import { crearDiscoImagenes } from "./imagen-disco.ts";
import { leerImagenConMtime } from "./imagen-local.js";
import { DISCO_MINIATURAS_MAX, ponerDiscoMiniaturas } from "./imagen-miniatura.ts";
import { crearAutorizadorImagenes } from "./imagen-autorizada.ts";
import { abrirMedio, type Apertura as AperturaMedio } from "./medio-servir.ts";
import { modelosDictado, transcribir } from "./dictado.ts";
import { MODELO_TURBO } from "./dictado-modelos.ts";
import { guardarLocal, leerLocales, probarLocal } from "./locales.ts";
import { desdeMision, preguntasDelDueno } from "./espera-dueno.js";
import { leerSesionLider } from "./sesion-lider.ts";
import { vistaLocales } from "./locales-config.ts";
import { controlarServidorLocal, detectarLocales } from "./locales-deteccion.ts";
import { leerVram, liberarVram } from "./vram.ts";
import { leerEntornoOllama } from "./ollama-entorno.ts";
import { carpetaLocal } from "./local.ts";
import { execFile } from "node:child_process";
import { AlmacenMemoria, type FuenteMemoria } from "./memoria-almacen.ts";
import { leerConfigMemoria, MODELOS_MEMORIA, rutaConfigMemoria, type ConfigMemoria, type ModeloMemoria } from "./memoria-config.ts";
import { crearClienteEmbed, depsEmbedDeVerdad } from "./memoria-embed.ts";
import { admitir, redactar } from "./memoria-filtro.ts";
import { fsReal } from "./memoria-fuentes.ts";
import { comandosGpu, estadoJuego, evaluarGuardiaGpu } from "./memoria-gpu.ts";
import { buscarHibrido } from "./memoria-hibrida.ts";
import { crearServicioMemoria, type ServicioMemoria } from "./memoria-servicio.ts";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, unwatchFile, watchFile } from "node:fs";
import { mkdir, readdir, readFile, rm, stat as statArchivo } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { almacenBorradores, discoImagenesFs } from "./borradores.js";
import { crearProgramados } from "./programados.js";
import { apartar, discoFiel, leerSiEsta } from "./archivo-fiel.ts";
import { alCambiarAuto, barrer, cambioPrendido, estadoAuto, integracionDe } from "./autointegrar.js";
import { alCambiarSalud, barrerSalud, cortarChequeos, estadoSalud, integrando, integrandoDesde, mientrasIntegra } from "./salud.js";
import { actualizar, alCambiarAviso, descartar, leerAviso } from "./actualizacion.js";
import { actualizarAgy, alCambiarAvisoAgy, descartarAgy, leerAvisoAgy } from "./actualizacion-agy.js";
import { actualizarCodex, alCambiarAvisoCodex, descartarCodex, leerAvisoCodex } from "./actualizacion-codex.js";
import { alCambiarActualizacionTrama, alCambiarAvisoTrama, armarActualizacionTrama, detalleDe, buscarTrama, cancelarEsperaTrama, descartarTrama, estadoActualizacionTrama, leerAvisoTrama, limpiarTrama, ocupacionTrama, pedirTrama, retomarTrama, type Ocupacion } from "./actualizacion-trama.js";
import { equipoDeAqui } from "./equipo.ts";
import { crearCompactando } from "./compactando.js";
import { olvidarConv } from "./conv-cache.ts";
import { crearCompactaQuieto, crearEscribiendo } from "./compacta-quieto.ts";
import { anotarSigue, jefeVigente, leerSigue, quitarSigue } from "./jefe-vigente.ts";
import { textoLimpio, type WorkerLimpio } from "./chat-limpio.ts";
import { tokensDeUso } from "./uso-contexto.ts";
import { crearSubagentes } from "./subagentes.js";
import { crearConsumo, TRANSCRIPTS } from "./consumo.ts";
import { crearPasos } from "./pasos-worker.ts";
import { crearWorkerVivo } from "./worker-vivo.ts";
import { crearArranque } from "./arranque.ts";
import { fijarAlmacenAgy, resolverBinario, resolverClaude } from "./binario.ts";
import { crearHistorial } from "./historial.ts";
import { crearRegistro, opcionesRegistro } from "./registro-cambios.ts";
import { refrescarUsoSkills } from "./skills-lider.ts";
import { crearIndiceClaudeCode, sidsDePa, vistaConvs } from "./claude-code.ts";
import { armarHistorial, borrarDelHistorial, crearRegistroCierres, papeleraArchivoReal, rutaDeHistorial } from "./historial-chats.ts";
import { cuentasClaude } from "./uso-cuentas.ts";
import { leerUmbrales } from "./contexto.js";
import { iconosDe } from "./iconos.js";
import { guardarYa, leerLeidos, marcarLeido } from "./leidos.js";
import { tocarPresencia } from "./presencia.js";
import { MARGEN_HORA } from "./nombres.js";
import { nombresChats, titulosFijos } from "./titulo-fijo.js";
import { tituloDeHistorial } from "./titulo-estable.ts";
import { almacenPendientes } from "./pendientes.js";
import { guardarApariencia, guardarAutoIntegrar, guardarAvisarEspera, guardarAvisarWorkers, guardarAvisoLider, avisoLiderGuardado, guardarCacheVencida, bienvenidaPendiente, guardarBienvenida, guardarConsumo, guardarDictadoModelo, guardarEffort, guardarGuias, guardarIdioma, idiomaGuardado, guardarTerminalAgentes, guardarTiernos, guardarVidrio, guiasEstado, guardarLimpieza, leerLimpieza, leerPreferencias, guardarSinContestar, guardarDatosApagado, sinContestarGuardado, terminalAgentesGuardada } from "./preferencias.js";
import { medirCompacta, pedidosCompacta } from "./compacta-real.ts";
import { envTerminalAgentes } from "./terminal-agentes.ts";
import { cerrarNovedades, leerNovedades } from "./novedades.js";
import { aplicarLimpieza, pasadaSemanal, programarPasadas, TOPE_FONDO_MS, ultimaDe, verLimpieza } from "./limpieza-pa.js";
import { accionRama, arreglarDatos, briefRamas, enCola, ejecutar, lanzarRama, lanzarTareaMd, leerAjustes, leerMedicion, pasarALider, relanzarWorker, retomarDatos, seguirConWorker, seguirTrasCupo, type SeguibleTrasCupo, tareaMdEnCurso, type AccionRama, type TipoTareaMd } from "./paneles.js";
import { guardarRouting, type Cambio } from "./routing.js";
import { detectarOrquestacion } from "./orquestacion-detectar.js";
import { guardarReglas, marcarReglas, reglasActuales, type EstadoOrquestacion } from "./reglas-lider.js";
import { argvAuditar, datosAgentsMd, guardarLecciones, leccionesPendientes, leerLecciones, textoPoda } from "./orquestacion.ts";
import { aplicarUnificar, estadoMd, guardarAgents, leerAgents, planUnificar } from "./unificar-md.ts";
import { listarProyectos, logoProyecto, renombrarProyecto } from "./proyectos-alias.ts";
import { contarVivos, papeleraProyecto, quitarProyecto, reactivarProyecto, vistaBorrar, type Deps as DepsBorrar } from "./proyectos-borrar.ts";
import { guardarAjustes } from "./ajustes-editar.js";
import { crearBajadas } from "./ollama-bajar.ts";
import { agyOfrecidos } from "./agy-ofrecidos.ts";
import { codexListo, revisoresPermitidos } from "./revision-plan.ts";
import { crearRetomarWorkers, type FilaEspera } from "./retomar-workers.ts";
import { leerEspera, posponerEspera, tomarEspera, volvioEspera } from "./cli/pa/espera-cupo.ts";
import { archivoLimite, leerUsoClaude, volvioAntes } from "./cupo-volvio.ts";
import { confirmarToma, estadoToma, limpiarTomas, tomarConPlazo } from "./toma-unica.ts";
import { cierreDeModelo, cierresVigentes } from "./cli/cierre-cupo-lectura.ts";
import { crearCierreCupo } from "./cierre-cupo-disco.ts";
import { CONFIRMAR_VOLVIO_S } from "./cierre-cupo.ts";
import { crearCierreChats, MAX_RETOMAS, rechazoDeTurno, rechazoVisto, type Deps as DepsCierreChats, type RechazoVisto } from "./cierre-chats.ts";
import { epochReset } from "./cli/pa/resultado-lanzar.ts";
import { avisarLideres, carpetaHooksCierre } from "./cierre-cupo-texto.ts";
import { asesorDeOrquestador, autocompactLiderGuardado, chatLimpioGuardado, compactarQuietoGuardado, cierreGuardado, claseDeModelo, efectivoDePa, excluirGuardado, cambiarModelos, asegurarEvitarEntrenan, avancesVivoGuardado, guardarModelos, leerModelos, modelosConfig, orquestacionGuardada, sondearOllama, topeDeOrquestador, topeEntorno, vistaModelos } from "./modelos-config.ts";
import { CANALES_CON_MODELO, CLAVE_PAGO, conModelosLimpios, modeloNoTexto, pagoSinConfirmar, pagosDelPedido, sinMarcaDePago } from "./pago-celular.ts";
import { estadoPresets, guardarPresets } from "./presets.ts";
import { correrModeloOrquestador, crearOrquestador, MODELO_ORQ_DEFECTO, type PedidoOrquestador } from "./orquestador.ts";
import { accesos } from "./celular-accesos.js";
import { nodosCelular } from "./celular-nodos.js";
import { guardarConfig, leerEditable } from "./remoto-config.js";
import { sesionesVistas, vive } from "./sesiones.js";
import { crearVigia, vivoEnPa } from "./vigia.js";
import { crearEmisor } from "./hilos-dif.js";
import { conLider } from "./cola-pa.js";
import { alLeerHilos, anotarFrenados, nombrePa, cerrar, conversacion, ESTADO, ENV, escribirAtomico, hilosGuardados, leerHilos, leyendoHilos, mirarEventos, PA_STATE, parar, releerHilos, type Cerrable } from "./pa.js";
import { esperandoWorkers, frenaReinicio, lideresConWorkers, workersEsperados, workersVivosDe } from "./relanzar.js";
import * as lider from "./lider.js";
import type { PedidoMarcas } from "./lider.js";
import { dueno, nombreDueno } from "./dueno.ts";
import { entornoLider } from "./lider-arma.js";
import { crearCola, dichosDe, entroDesde } from "./cola.js";
import { limpiarRemitente, sacarRotulo } from "./mensaje-lider.ts";
import { aparatoDe, porRed, relevado, type Aparato, type QuienEs } from "./desde-donde.ts";
import { loEscribio, mensajeDeRespuesta, notaDePreguntas, opcionesDe, Rechazo, type Dicho } from "./preguntas-chat.js";
import { crearLecturaCola } from "./cola-lectura.ts";
import { respaldarCola } from "./cola-respaldo.ts";
import { clasificarFin, crearEspera, type Clasificacion } from "./espera.js";
import { crearSinContestar, enviarAlPanel, fondoAbierto, mirarLider, pideRespuesta, origenDe, type Fuentes } from "./sin-contestar.ts";
import { crearAvisosWorker, REVISAR_MS, tareaCorta, vivo } from "./avisos-worker.js";
import { crearAvisosPendientes, type FilaHilo } from "./avisos-pendientes.js";
import { esTareaDeRevision } from "./revision-dicha.js";
import { guardarResultadoRemoto, procesoVivoDe, rastroDeWorker, resultadoDeWorker } from "./avisos-worker-disco.js";
import { errorT, textoT } from "./errores.ts";
import { destinos, real, registro, rutasDeBarra, slugsPorNombre, vivosDe as proyectosVivos } from "./registro.js";
import { estadoHilos, esWindows, homeDe, indiceMemoria, plataformaActual, registroProyectos, type Plataforma } from "./rutas.ts";
import { capacidades, hayAgy, hayDsh } from "./capacidades.js";
import { estadoDsh, instalarDsh, probarProveedor } from "./dsh-ajustes.ts";
import { estadoMcp } from "./mcp.ts";
import { configActiva, fijarApagado, leerApagados } from "./mcp-apagados.ts";
import { alternar as alternarConector, inventario as inventarioConectores } from "./conectores-claude.ts";
import { aplicarHallazgoContexto, auditarContexto, auditoriaContexto } from "./auditoria-contexto.ts";
import { capturarBaseContexto, catalogoContexto, desgloseContexto, previaContexto, fijarApagadoPanel, gastoSubagentes, leerApagadosPanel } from "./contexto-panel.ts";
import { catalogo as catalogoDescubrir, instalar as instalarDescubrir, previa as previaDescubrir, type DepsDescubrir } from "./descubrir.ts";
import { agregarCatalogo, estadoCatalogos, instalarPlugin, quitarPlugin, type DepsPlugins } from "./plugins-claude.ts";
import { guardarServidor, quitarServidor, vistaMcp } from "./mcp-config.ts";
import { crearLectorTabla, leerTabla } from "./reparto-tabla.ts";
import { modelosClaudeCuenta } from "./claude-catalogo.ts";
import { sudoHabilitado } from "./sudo-habilitado.ts";
import { crearSudoEspera } from "./sudo-espera.ts";
import { crearMirador, type VistaArchivos } from "./sudo-archivos.ts";
import { cerrarAuditoria, COMANDO_CELULAR, leerHistorialSudo } from "./sudo-historial.ts";
import { auditorEnDisco, binariosPorDefecto, correrSudo, crearSudoPedidos, guardiaDestructiva, leerMaquinas as leerMaquinasSudo, type OrigenSudo, type PedidoSudoVista, type ResultadoAprobar } from "./sudo-pedidos.ts";
import { actualizarOpencode, effortsOpencode, modelosOpencode, vistaOpencode } from "./opencode-ajustes.ts";
import { estadoNim, guardarModelosNim, probarNim } from "./nvidia-nim.ts";
import { guardarPlanOpencode, mantenerTopesGo, planOpencode, vistaPlanGo } from "./opencode-go.ts";
import { vistaCurva } from "./curva-datos.ts";
import { refrescarPlanes, vistaPlanes } from "./costo-planes.ts";
import { fijarPlanDia, leerPlanDia } from "./plan-dia.ts";
import { guardarClave, leerClaves } from "./claves.ts";
import { conectarCreditos, empezarCuentaCreditos, estadoCreditos, ponerDiaCreditos, ponerModoCreditos } from "./creditos-claude-ajustes.ts";
import { estadoAA, refrescarAA } from "./artificial-analysis.ts";
import { descartarSetup, setupDeEstaMaquina } from "./setup.ts";
import { cuentasDeEstaMaquina, programarSondeoAgy } from "./cuentas.ts";
import { crearLoginGrok } from "./grok-login.ts";
import { grokListo, grokSinLanzar, modelosGrok } from "./grok.ts";
import { conexionDe, cuentasConCache, olvidarConexion } from "./conexion-modelos.ts";
import { enTerminal } from "./actualizador.ts";
import { armarReporte } from "./reporte.ts";
import { bajarReportes, claveLectura, enviarReporte, urlReportes } from "./reporte-anonimo.ts";
import { cuentasVarias } from "./cuentas-varias-canales.ts";
import { cuentasDeEstaMaquinaVarias } from "./cuentas-varias.ts";
import { alCambiarCupos, cuposActuales, refrescarCupos, sondeoDeFondo } from "./cupos.js";
import { esLoopback, modoLocal } from "./modo-local.js";
import { DIR, leerStatusline, SESIONES, type Statusline } from "./statusline.js";
import * as tablero from "./tablero.js";
import * as lideresMcp from "./lideres-mcp.ts";
import { familiaClaude } from "./reparto-claude.ts";
import { leerCodexModelos } from "./cli/codex-modelos.ts";
import { proximoReinicio } from "./uso.ts";
import { log, silencio } from "./log.js";
import { privadoAbierta } from "./privado/estado.ts";
import { mirarCarpeta, type Mirada } from "./mirar.ts";
import { identidadDe } from "./identidad.ts";
import { leerMaquinas, SOLA, type Maquina } from "./maquinas-config.ts";
import { escribirMaquinas, vistaMaquinas } from "./maquinas-escribir.ts";
import { listarEquipos } from "./maquinas-equipos.ts";
import { clavesEnDisco, porClaveDeLider, porClaveUnica } from "./cli/llamada-unica.ts";
import { CANAL_WORKERS, compatible, HUELLA, PROTOCOLO, RUTAS, type Encargo, type MotivoWorkers, type Saludo } from "./maquinas-contrato.ts";
import { armarClienteMaquina, type ClienteMaquina, type EstadoMaquina, type OpcionesMaquina } from "./maquina-cliente.ts";
import { pedidosRemotos, type AvisoRemoto, type OpcionesPedidos, type PedidoRemoto, type Recibo, type Respuesta } from "./workers-remotos.ts";
import { esParAutorizado, tailnet as redTailscale, type Nodo, type Yo } from "./tailnet.ts";
import { REVOCADOS_ARCHIVO } from "./remoto.ts";
import { workersRemotosActivos } from "./cli/pa/async.ts";
import type { Env } from "./cli/pa/entorno.ts";
import { ENV_PROTEGER_JUEGO } from "./cli/pa/juego-worker.ts";
import { SOLO_VENTANA as SOLO_VENTANA_CONTRATO, SOLO_VENTANA_LOCAL as SOLO_VENTANA_LOCAL_CONTRATO } from "./canales/contrato.ts";
import { CANALES_PA, type RolLocal } from "./llave.ts";
import { clavePcReal, type ClavePc, type ResultadoClave } from "./clave-pc.ts";
import { crearMaquinas, type Maquinas, type RespuestaBusqueda } from "./maquinas.ts";
import { crearPc, type Pc } from "./pc-estado.ts";
import { leer as leerEventosSalud } from "./salud-eventos.ts";
import { crearCacheZona, enZona, seLeeDeLejos, seVeDeLejos } from "./zona-remota.js";
import { textoConReintento } from "./reintento.ts";
export { CANAL_WORKERS, compatible, EVENTOS, PROTOCOLO, RUTAS, type Ruta, type Saludo } from "./maquinas-contrato.ts";

const DEBOUNCE_MS = 150;
/** Un cambio que sólo mueve los `ts` se reenvía como mucho cada tanto (alcanza para "hace X"). */
const REFRESCO_TS_S = 60;
/** Con algo vivo en la lista, `pa --hilos` se repite a lo sumo cada esto aunque nadie avise. */
const RESPALDO_MS = 5 * 60_000;

/** Quién pide: la ventana (el evento del IPC, un objeto cualquiera), un cliente por red (remoto.ts) o uno por el socket local (local.ts). */
export type Origen = object;
export type Manejador = (e: Origen, ...args: any[]) => unknown;
export const quien = (e: Origen) => ("remoto" in e ? String(e.remoto) : "local" in e ? `local:${String(e.local)}` : "ventana");
/**
 * ¿Llegó por la tailnet? En modo local (TRAMA_LOCAL=1) o por loopback (127.0.0.0/8, ::1) el `/rpc` también viene como `remoto`, pero es esta
 * misma máquina. El servidor de la tailnet (aun en modo local, donde también hay uno) se marca con `tailnet`; y en modo local una IP que no
 * es loopback tampoco es de acá.
 */
const tailnet = (e: Origen) => {
  if (!("remoto" in e)) return false;
  if ("tailnet" in e) return true;
  const ip = "ip" in e && typeof e.ip === "string" ? e.ip : null;
  return ip !== null ? !esLoopback(ip) : !modoLocal();
};
/** ¿Es la PC la que pide (la ventana, o el navegador del modo local con su token)? Sólo así se lee y se guarda el acceso desde el celular. */
const esPc = (e: Origen) => !("remoto" in e) || ("navegador" in e && modoLocal() && !tailnet(e));
/**
 * Desde qué aparato manda la persona este mensaje (desde-donde.ts), para contárselo al agente. `dicho`: el que manda junto la Trama de
 * otra máquina. `undefined`: no es una persona. Informa: no decide ningún permiso.
 */
async function aparatoDelPedido(e: Origen, dicho?: unknown): Promise<Aparato | undefined> {
  const quienEs = porRed(e) && "quienEs" in e ? await (e.quienEs as () => Promise<QuienEs | null>)().catch(() => null) : null;
  return relevado(aparatoDe(e, quienEs, lider.casa()), dicho) ?? undefined;
}
/** Los canales que llevan un mensaje de la persona: a un chat de otra máquina van con el aparato desde el que se escribió. */
const CON_DESDE: ReadonlySet<string> = new Set(["lider:nuevo", "lider:mandar", "lider:mandarYa", "lider:encolar", "lider:rebobinar", "lider:permiso"]);

/** Qué archivos puede ver quien pide (zona-remota.ts): la PC, todo lo de siempre (`undefined`); desde lejos, sólo lo permitido (con caché por firma de archivos). */
const cacheZona = crearCacheZona({
  chats: () => lider.carpetasDeChats().catch(() => []),
  vigilar: () => [path.join(ESTADO, "lideres.json"), SESIONES],
});
const zonaDe = async (e: Origen) => (esPc(e) ? undefined : cacheZona.obtener());

/** Con qué se achican los logos: lo pone quien tiene Electron (ipc.ts). Nunca se pisa el manejador, que es el que mira la zona. */
let achicador: Parameters<typeof iconosDe>[1] = null;
export const ponerAchicador = (f: typeof achicador) => void (achicador = f);

/** Los manejadores, por canal: los mismos para la ventana y para quien entra por red. */
const manejadores = new Map<string, Manejador>();
/**
 * Lo que cambia la máquina (reescribe `~/CLAUDE.md`, los ajustes, borra una cuenta, libera la GPU, actualiza `claude`): desde la
 * tailnet (el celular) no. Los `modelos:*` y `remoto:guardar` tienen su propio chequeo, con su mensaje, en el manejador.
 * Actualizar Trama (`trama:*`) sí se puede por la tailnet: baja el release del tag de GitHub y corre el instalador del checkout,
 * igual que desde la PC (el dueño lo pidió para actualizar la máquina de otro sin estar sentado ahí), pero con la contraseña del usuario
 * de la PC, que se comprueba en ese mismo pedido (`actualizarDesdeCelular`, clave-pc.ts).
 * `sudo:pedir` va acá (nunca puede entrar desde la tailnet); en cambio `sudo:pendientes`, `sudo:aprobar` y `sudo:rechazar` NO van
 * en `SOLO_PC_TAILNET` porque el dueño tiene que poder aprobar o rechazar desde el celular en la tailnet (su chequeo propio exige
 * ventana o cliente tailnet identificado y rechaza navegador sin identidad y motor/MCP).
 */
export const SOLO_PC_TAILNET: ReadonlySet<string> = new Set(["routing:guardar", "ajustes:guardar", "orq:leccionesGuardar", "limpieza:guardar", "limpieza:aplicar", "orq:mdAplicar", "orq:agentsGuardar", "orq:mdFusionar", "proyectos:renombrar", "proyectos:logo", "proyectos:papelera", "historialChats:borrar", "cuentas:quitar", "vram:liberar", "locales:prender", "locales:apagar", "claude:actualizar", "agy:actualizar", "codex:actualizar", "opencode:actualizar", "dsh:clave", "dsh:instalar", "dsh:probar", "aa:refrescar", "mcp:guardar", "mcp:quitar", "mcp:fijarApagado", "conectores:alternar", "apagados:fijar", "presets:guardar", "orquestador:encargar", "sudo:pedir", "contexto:capturarBase", "contexto:auditar", "contexto:aplicarHallazgo", "plugins:agregarCatalogo", "plugins:instalar", "plugins:quitar", "descubrir:instalar", "opencode:planGuardar", "nvidia:modelos", "nvidia:probar", "memoria:reindexar", "memoria:configGuardar", "creditos:clave", "creditos:dia", "creditos:reiniciar"]);

/** Canales cuyos argumentos nunca pueden aparecer en logs o diagnósticos de RPC/IPC. */
export const CANALES_SENSIBLES: ReadonlySet<string> = new Set(["sudo:aprobar", "sudo:aprobarTablero", "trama:actualizar", "creditos:clave"]);

/** Redacta argumentos de canales sensibles (`sudo:aprobar`, `sudo:aprobarTablero`, `trama:actualizar`: llevan una contraseña; `creditos:clave`: una clave) antes de cualquier registro. */
export const redactarArgsRpc = (canal: string, args: unknown[]): unknown[] => (CANALES_SENSIBLES.has(canal) ? ["[redactado]"] : args);

/** Anota (o reemplaza) el manejador de un canal. */
export function manejar(canal: string, fn: Manejador) {
  manejadores.set(
    canal,
    SOLO_PC_TAILNET.has(canal)
      ? (e, ...args) => {
          if (tailnet(e)) throw errorT("main.soloPc");
          return fn(e, ...args);
        }
      : canal in CANALES_CON_MODELO
        ? conPagoConfirmado(canal, fn)
        : fn,
  );
}
/**
 * Desde el celular, un modelo que se paga aparte sólo entra confirmado (pago-celular.ts), y uno que no es texto no entra. Sin modelo de pago
 * no cambia nada más, ni los tiempos.
 */
function conPagoConfirmado(canal: string, fn: Manejador): Manejador {
  return (e, ...args) => {
    if (!tailnet(e)) return fn(e, ...args);
    const raro = modeloNoTexto(args[0]);
    if (raro) throw errorT("main.modeloRaro", { v: (JSON.stringify(raro.v) ?? "").slice(0, 80) });
    const [x, ...resto] = [conModelosLimpios(args[0]), ...args.slice(1)];
    if (!pagosDelPedido(x).length) return fn(e, x, ...resto);
    const sid = (x as { sid?: unknown }).sid;
    // El de este mismo chat, aunque haya seguido en uno limpio: estos canales le mandan al `sid` pedido, no al que siguió.
    const actual = CANALES_CON_MODELO[canal] === "chat" && typeof sid === "string" && sid ? lider.seleccionGuardadaDe(sid) : Promise.resolve(null);
    return actual.then((s) => {
      const falta = pagoSinConfirmar(canal, x, s?.modelo ?? null);
      if (falta) throw errorT(CLAVE_PAGO, { v: falta.slice(falta.lastIndexOf("/") + 1), id: falta });
      return fn(e, sinMarcaDePago(x), ...resto);
    });
  };
}
/** Los canales anotados con su manejador, en el orden en que se anotaron (ipc.ts registra cada uno). */
export const manejadoresAnotados = (): [string, Manejador][] => [...manejadores];

/** Lo que por red no se puede: salir de trama, y lo que abre o enfoca cosas en la pantalla de la PC (la lista está en canales/contrato.ts). */
export const SOLO_VENTANA: ReadonlySet<string> = new Set(SOLO_VENTANA_CONTRATO);

/**
 * Lo que sigue vedado al navegador del modo local (`TRAMA_LOCAL=1`, ya con su token): ahí el navegador es la interfaz
 * principal de esta misma máquina, así que consumo y borradores (que son suyos) sí; salir, elegir carpeta y demás no.
 */
export const SOLO_VENTANA_LOCAL: ReadonlySet<string> = new Set(SOLO_VENTANA_LOCAL_CONTRATO);

/**
 * Un pedido que llegó por red (ya con la identidad comprobada): el mismo manejador que usa la ventana. `ip` es la dirección real del socket.
 * `local` = el servidor del modo local (modo-local.ts), no la tailnet: usa `SOLO_VENTANA_LOCAL`. `tailnet` = el servidor de la tailnet (el celular),
 * también cuando el motor está en modo local.
 */
export async function llamarRemoto(canal: string, args: unknown[], cliente: string, ip?: string, opts?: { local?: boolean; tailnet?: boolean; quienEs?: () => Promise<QuienEs | null> }): Promise<unknown> {
  // El canal entre máquinas no es un manejador: sólo entra por el servidor de la tailnet, y quién es lo dice Tailscale por la IP.
  if (canal === CANAL_WORKERS && cableadoWorkers && opts?.tailnet) return cableadoWorkers.deOtraMaquina(ip, args[0]);
  const fn = (opts?.local ? SOLO_VENTANA_LOCAL : SOLO_VENTANA).has(canal) ? undefined : manejadores.get(canal);
  if (!fn) throw new Error(`canal desconocido: ${canal}`);
  return fn({ remoto: cliente, ...(ip !== undefined ? { ip } : {}), ...(opts?.local ? { navegador: true } : {}), ...(opts?.tailnet ? { tailnet: true } : {}), ...(opts?.quienEs ? { quienEs: opts.quienEs } : {}) }, ...args);
}

/** Lo arma `armarNucleo` (necesita los permisos de las imágenes): abrir un audio o video según quién pide. */
let medioDe: ((e: Origen, ruta: unknown, sid: unknown) => Promise<AperturaMedio>) | null = null;

/** El audio o video que pide `/medio` (remoto.ts), con los mismos permisos que un pedido de esa conexión. */
export async function medioRemoto(ruta: string, sid: string | null, ip: string, opts: { local?: boolean; tailnet?: boolean }): Promise<AperturaMedio> {
  return medioDe ? medioDe({ remoto: "medio", ip, ...(opts.local ? { navegador: true } : {}), ...(opts.tailnet ? { tailnet: true } : {}) }, ruta, sid) : { motivo: "falta" };
}

/**
 * El servidor de la tailnet (remoto-armar.ts) se anota acá para que Ajustes pueda decirle "releé remoto.json" y preguntarle
 * dónde escucha, sin que el núcleo lo importe. Sin servidor (bench, captura, motor sin armar) no hay enlace: no escucha nada.
 */
export type EnlaceRemoto = {
  recargar(): Promise<void>;
  estado(): { escuchando: string[]; avisoHttps?: import("./remoto-https.ts").AvisoHttpsRemoto };
};
let enlaceRemoto: EnlaceRemoto | null = null;
export const ponerEnlaceRemoto = (e: EnlaceRemoto | null) => void (enlaceRemoto = e);

/** Un cliente por red se fue: se deja de mirar el transcript que tenía abierto. */
export const soltarRemoto = (cliente: string) => {
  void mirarTranscript(cliente, null);
  pasos.soltar(cliente);
  maquinas?.soltar(cliente);
};

/** El pedido por el socket local que devuelve los canales del núcleo (no es un canal: por red no existe). */
export const CANALES = "local:canales";

/**
 * Quién puede listar, aprobar o rechazar pedidos de sudo:
 * - la ventana todo-en-uno (`ipc.ts`: sin `remoto` ni `local`),
 * - la ventana conectada al motor (`ventana-cliente.ts`: `local` con `ventana: true`, que sale de su llave en cada pedido, llave.ts),
 * - un cliente tailnet identificado (el celular vía `remoto-armar.ts`: `remoto` sin `navegador`, con `tailnet: true` o IP no-loopback).
 * Nunca el navegador sin identidad (`navegador: true` o loopback sin `tailnet`) ni `pa` o el MCP (`local` sin ser ventana).
 */
function esOrigenSudoHumano(e: Origen): boolean {
  if ("remoto" in e) {
    if ("navegador" in e) return false;
    if ("tailnet" in e) return true;
    const ip = "ip" in e && typeof e.ip === "string" ? e.ip : null;
    return ip !== null && !esLoopback(ip);
  }
  if ("local" in e) return "ventana" in e && e.ventana === true;
  return true;
}

/** Quién puede abrir un pedido de sudo (`sudo:pedir`): sólo `pa` o el MCP por el socket local (`local.ts`), nunca una ventana. */
const esOrigenSudoMotor = (e: Origen): boolean => "local" in e && !("remoto" in e) && !("ventana" in e);

/**
 * Un pedido por el socket local (local.ts: sólo esta máquina y este usuario, con una llave buena). `rol` es el de la llave: `pa` y el
 * MCP sólo llegan a `CANALES_PA` (sin rol, lo mismo: falla cerrado). La ventana en modo cliente, a todo canal del núcleo, también los de `SOLO_VENTANA` que viven acá (borradores, consumo). Los que son
 * de la pantalla de la PC (`app:salir`, `volver:*`, `lider:ir`…) no están en el núcleo: "canal desconocido".
 */
export async function llamarLocal(canal: string, args: unknown[], cliente: string, rol?: RolLocal): Promise<unknown> {
  if (rol !== "ventana" && !CANALES_PA.has(canal)) throw new Error(`este canal es sólo de la ventana de Trama: ${canal}`);
  // La ventana cliente (ventana-cliente.ts) pregunta qué canales anotar en su IPC.
  if (canal === CANALES) return [...manejadores.keys()];
  // Tampoco está en la lista de arriba: la ventana cliente no lo anota en su IPC.
  if (canal === CANAL_WORKERS && cableadoWorkers) return cableadoWorkers.local(args[0]);
  const fn = manejadores.get(canal);
  if (!fn) throw new Error(`canal desconocido: ${canal}`);
  return fn({ local: cliente, ...(rol === "ventana" ? { ventana: true } : {}) }, ...args);
}
export const soltarLocal = (cliente: string) => {
  void mirarTranscript(quien({ local: cliente }), null);
  pasos.soltar(quien({ local: cliente }));
  maquinas?.soltar(quien({ local: cliente }));
};

/** Lo que contesta `maquina:saludo`: la primera pregunta de quien junta a otra máquina. */
export function saludo(): Saludo {
  const c = leerMaquinas(ARCHIVO_MAQUINAS);
  return { version: 1, protocolo: PROTOCOLO, huella: HUELLA, maquina: "error" in c ? SOLA.esta : c.esta, ...("error" in c || !c.color ? {} : { color: c.color }) };
}
/** `$HILOS_STATE/maquinas.json`: las otras máquinas (maquinas-config.ts). */
export const ARCHIVO_MAQUINAS = path.join(ESTADO, "maquinas.json");
/**
 * Lo que la barra sabe de las máquinas (`maquinas:leer`, `maquinas:cambio`): esta y las otras con cómo están.
 * Sin otra máquina configurada `otras` viene vacía y la barra no muestra nada de esto.
 */
export type EstadoMaquinas = {
  /** `color`: el elegido en su `maquinas.json` (`#rrggbb`); el de otra llega en su saludo. */
  esta: { id: string; nombre: string; color?: string };
  otras: { id: string; nombre: string; color?: string; fase: "conectando" | "conectada" | "caida"; acceso: "si" | "leer" | "no" }[];
};
let esta: EstadoMaquinas["esta"] = { id: SOLA.esta, nombre: "PC" };
export const estadoMaquinas = (): EstadoMaquinas => ({ esta, otras: maquinas?.estados() ?? [] });
let maquinasDicho = "";
function avisarMaquinas() {
  const e = estadoMaquinas();
  const dicho = JSON.stringify(e);
  if (dicho === maquinasDicho) return;
  maquinasDicho = dicho;
  enviar("maquinas:cambio", e);
}
/** Las otras máquinas cuyas filas se juntan a las de acá (maquinas.ts); sin `maquinas.json` (lo de siempre), null. */
let maquinas: Maquinas | null = null;
/** La PC que se prende desde acá (sólo en la otra máquina: `prender` en su entrada de `maquinas.json`; pc-estado.ts); en la PC, null. */
let pc: Pc | null = null;

/**
 * Cómo se difunde algo. `junto`: nació de lo de otra máquina (un evento suyo que se reenvía, o lo junto que cambió porque
 * cambió allá). Eso no vuelve a las otras máquinas (remoto.ts no se lo manda a un motor par): con dos máquinas que se
 * apuntan, cada una se lo devolvía a la otra con un prefijo más y no paraba nunca (v0.3.39: `laptop:pc:laptop:…`, cientos
 * de `tablero:cambio` por minuto y tres `tablero` por cada uno).
 */
export type ComoDifundir = { junto?: boolean };
/** Quien recibe lo que cambia (canal y dato): la ventana, los clientes por red. */
export type Oyente = (canal: string, dato: unknown, como?: ComoDifundir) => void;
const oyentes = new Set<Oyente>();
/** Suma un oyente; devuelve con qué quitarlo. */
export function escuchar(fn: Oyente): () => void {
  oyentes.add(fn);
  return () => void oyentes.delete(fn);
}
/** Le avisa a cada oyente, en el orden en que llegaron; uno que falla no les saca el aviso a los demás. */
export function difundir(canal: string, dato: unknown, como?: ComoDifundir) {
  for (const o of [...oyentes]) {
    try {
      o(canal, dato, como);
    } catch (e) {
      silencio("nucleo")(e);
    }
  }
}
const enviar = difundir;
/** Lo que sale de lo de otra máquina: a la ventana y al celular sí, a otro motor no (ver `ComoDifundir`). */
const enviarJunto = (canal: string, dato: unknown) => difundir(canal, dato, { junto: true });

/**
 * Quién cuenta cuántos clientes están mirando (la ventana, el socket local, la tailnet): los trabajos de fondo que sólo sirven
 * para mostrar algo (los cupos, cada minuto) se saltean si no hay nadie. Sin ninguna fuente anotada (bench, tests) se asume que sí.
 */
const fuentesClientes = new Set<() => number>();
export function contarClientes(fn: () => number): () => void {
  fuentesClientes.add(fn);
  return () => void fuentesClientes.delete(fn);
}
const hayClientes = () => fuentesClientes.size === 0 || [...fuentesClientes].some((f) => f() > 0);

/** Lo que se hace al salir de trama (guardar, cortar), en el orden en que se anotó: lo corre quien sale (ipc.ts, en `before-quit`). */
const ganchosSalida: (() => void)[] = [];
export function alSalir(fn: () => void) {
  ganchosSalida.push(fn);
}
export function correrSalida() {
  for (const g of ganchosSalida) {
    try {
      g();
    } catch (e) {
      silencio("salida")(e);
    }
  }
}

let cambioLider: () => void = () => {};
/** Un líder de la app cambió de estado (terminó su turno, salió) o llegó otra lista de workers: main.ts mira si ya puede relanzarse. */
export function alCambiarLider(fn: () => void) {
  cambioLider = fn;
}

/** El panel de consumo: sólo trabaja mientras está a la vista (consumo.ts). */
const consumo = crearConsumo({ proyectos: TRANSCRIPTS, paState: PA_STATE, alCambiar: (c) => enviar("consumo:cambio", c) });
/** Los pasos del worker abierto (ventana y celular): sólo trabaja mientras alguien lo mira (pasos-worker.ts). */
// Las bajadas de modelos de Ollama (Ajustes > Modelos): el progreso va a la ventana como `modelos:bajando`.
const bajadas = crearBajadas((b) => enviar("modelos:bajando", b));
const pasos = crearPasos({
  proyectos: TRANSCRIPTS,
  paState: PA_STATE,
  alCambiar: (c) => enviar("pasos:cambio", c),
  // Un worker de otro motor (sin transcript) escribió líneas en su stream: la vista relee su hilo, como con un evento de `pa`.
  alStream: (id) => enviar("eventos:ids", [id]),
});
/** Lo que hace ahora un worker, para la escena del chat: sólo lee cuando se lo piden (worker-vivo.ts). */
const workerVivo = crearWorkerVivo({ proyectos: TRANSCRIPTS, paState: PA_STATE });
/**
 * El registro histórico de en qué se van los tokens (historial.ts): se indexa solo, de fondo,
 * como mucho una vez por hora. Con fixtures, bench o captura no corre (`HILOS_HISTORIAL=0` lo apaga).
 */
const historial = crearHistorial({ proyectos: TRANSCRIPTS, paState: PA_STATE, carpeta: path.join(ESTADO, "historial") });
/** Qué se fue cambiando en cada proyecto (registro-cambios.ts): sin reloj propio, se lee cuando la pantalla lo pide. */
const registroCambios = crearRegistro({ ...opcionesRegistro(), paState: PA_STATE, hilosState: ESTADO, alCambiar: () => enviar("registro:cambio", null) });
/** Qué skills usan los líderes (skills-lider.ts): se rehace una vez por día, un rato después de que hubo movimiento (que la app termine de arrancar). */
let relojUsoSkills: NodeJS.Timeout | null = null;
const pedirUsoSkills = () => {
  if (relojUsoSkills) return;
  relojUsoSkills = setTimeout(() => {
    relojUsoSkills = null;
    void refrescarUsoSkills(historial, ESTADO).catch(silencio("skills-uso"));
  }, 60_000);
  relojUsoSkills.unref();
};
/** Las carpetas `projects` de Claude (la de Trama, la de siempre y las de otras cuentas): donde viven los transcripts. */
const raicesTranscripts = () => [TRANSCRIPTS, path.join(os.homedir(), ".claude", "projects"), ...cuentasClaude().map((c) => path.join(c.dir, "projects"))];
/** Las conversaciones de Claude Code que no son de Trama (claude-code.ts): índice cacheado por mtime en `$HILOS_STATE/claude-code.json`. */
const claudeCode = crearIndiceClaudeCode({
  raices: raicesTranscripts,
  propia: () => TRANSCRIPTS,
  cache: path.join(ESTADO, "claude-code.json"),
});
/** Cómo y cuándo salió de la barra cada chat archivado o cerrado (historial-chats.ts): `historial-chats.json`. */
const ARCHIVO_CIERRES = path.join(ESTADO, "historial-chats.json");
const cierres = crearRegistroCierres({
  leer: () => readFile(ARCHIVO_CIERRES, "utf8").catch(() => null),
  guardar: textoConReintento((json) => escribirAtomico(ARCHIVO_CIERRES, json)),
  ahora: () => Date.now(),
});
/** "Medir exacto" el peso de arrancar (arranque.ts): a pedido, con el mismo `claude` y entorno que los líderes. */
const arranque = crearArranque({ claude: resolverClaude(process.env, os.homedir()), cwd: os.homedir(), env: entornoLider(process.env, os.homedir()), estado: ESTADO });
const sinHistorial =
  process.env.HILOS_HISTORIAL === "0" ||
  !!(process.env.HILOS_BENCH || process.env.HILOS_CAPTURA || process.env.HILOS_CAPTURA_PNG || (process.env.HILOS_FIXTURES && process.env.HILOS_FIXTURES !== "0"));

// --- La cola de los líderes --------------------------------------------------------

/**
 * Lo que el usuario le manda a un líder a mitad de un turno (cola.ts): espera acá, en el
 * main y en disco, y sale cuando el líder queda libre. Saliendo de trama no sale nada: queda
 * guardado para la próxima.
 */
const ARCHIVO_COLA = path.join(ESTADO, "cola.json");
const NO_TRAE: Record<string, string> = {
  abierto: textoT("lider.noTraer"),
  celular: textoT("lider.noCelular"),
  sinSesion: textoT("lider.noSesion"),
  sinCarpeta: textoT("lider.noCarpeta"),
  noEntro: textoT("lider.colaNoEntro"),
  cortado: textoT("lider.colaCortado"),
  noSeSabe: textoT("lider.colaNoSeSabe"),
  sinImagen: textoT("lider.colaSinImagen"),
};
/** Cada imagen de la cola, en su archivo (cola.ts): `cola.json` queda chico. El nombre lo arma la cola; uno raro (un archivo tocado a mano) no se lee ni se borra. */
const DIR_COLA_IMAGENES = path.join(ESTADO, "cola-imagenes");
const ARCHIVO_COLA_IMAGEN = /^\d+-\d+$/;
const rutaColaImagen = (a: string) => {
  if (!ARCHIVO_COLA_IMAGEN.test(a)) throw new Error("archivo raro");
  return path.join(DIR_COLA_IMAGENES, a);
};
/**
 * El archivo de la cola no se pudo leer (o es de otra versión): se copia a `cola.json.bak-<fecha>` antes de seguir con la cola vacía, para que
 * lo que había no se pierda (la cola nunca se pierde).
 */
const respaldoDeCola = async (motivo: "ilegible" | "version") => {
  const r = await respaldarCola(ARCHIVO_COLA, motivo);
  if (r.ok) log.escribir("info", "cola", `respaldo de la cola (${r.motivo}): ${r.archivo}`);
  else if (r.porque === "noSePudo") log.escribir("aviso", "cola", `no pude respaldar la cola (${r.motivo})`);
};
// El aviso de «sin contestar» (sin-contestar.ts): al panel del celular, sin ningún modelo. Lo guardado sobrevive a un reinicio.
const ARCHIVO_SIN_CONTESTAR = path.join(ESTADO, "sin-contestar.json");
const FUENTES_SIN_CONTESTAR: Fuentes = {
  lideres: () => lider.lideresApp(),
  barra: async (sid) => {
    const l = (await leerStatusline()).lideres.lideres.find((x) => x.id === sid);
    if (!l) return null;
    // La carpeta como en la barra: lo movido a mano, la de sus workers, la de su primer mensaje y recién la de donde corre.
    const aMano = (await nombresChats.leer()).proyectos[sid];
    const deWorkers = (ultimosHilos as readonly { jefe_id?: unknown; proyecto?: unknown }[]).findLast((h) => h.jefe_id === sid)?.proyecto;
    return { lider: l.nombre || lider.nombreDe(sid) || sid.slice(0, 8), proyecto: aMano || (typeof deWorkers === "string" && deWorkers) || l.inferido || l.proyecto, cacheVence: l.cache_vence ?? null };
  },
  ocupado: async (sid) => ["ocupado", "terminalOcupada"].includes(await lider.disponible(sid)),
  workers: async (sid) => {
    const l = await leerHilos().catch(() => null);
    const datos = l && "datos" in l ? (l.datos as { version?: unknown; hilos?: unknown }) : null;
    if (datos?.version !== 1 || !Array.isArray(datos.hilos)) return null;
    // Más los encargados a otra máquina que no terminaron.
    const r = (await cableadoWorkers?.local({ op: "encargos", jefe: sid })) as { valor?: { estado?: string }[] } | undefined;
    const remotos = (r?.valor ?? []).filter((e) => !["terminado", "rechazado", "cancelado", "cortado"].includes(String(e.estado))).length;
    return workersEsperados(datos.hilos as readonly { estado?: unknown; en_cola?: unknown; jefe_id?: unknown }[], [sid]) + remotos;
  },
  subagentes: async (sid) => subagentes.corriendo(sid),
  cola: (sid) => cola.lista(sid).length > 0 || cola.camino(sid).length > 0,
  mensajes: async (sid) => (await lider.conversacionLider({ sid, n: 200 })).mensajes as Awaited<ReturnType<Fuentes["mensajes"]>>,
  conProceso: (sid) => lider.seleccionDe(sid) !== null,
};
/** Una batería propia (Linux): para decir si el aviso sale de la laptop. En Windows lo dice el nombre de la máquina. */
const conBateria = () => {
  try {
    return readdirSync("/sys/class/power_supply").some((n) => n.startsWith("BAT"));
  } catch {
    return false;
  }
};
const sinContestar = crearSinContestar({
  ahora: () => Date.now(),
  poner: (ms, fn) => setTimeout(fn, ms).unref(),
  soltar: (h) => clearTimeout(h as NodeJS.Timeout),
  config: () => sinContestarGuardado(),
  mirar: async (sid) => {
    await leerCola();
    return mirarLider(FUENTES_SIN_CONTESTAR, sid);
  },
  enviar: (panel, aviso) => enviarAlPanel(panel, aviso),
  origen: () => {
    const c = leerMaquinas(ARCHIVO_MAQUINAS);
    return origenDe(["error" in c ? "" : `${c.esta} ${c.nombre ?? ""}`, os.hostname()], conBateria());
  },
  guardar: (json) => void escribirAtomico(ARCHIVO_SIN_CONTESTAR, json).catch(silencio("sin-contestar")),
  log: (linea) => log.escribir("aviso", "sin-contestar", linea),
});
/** Los que se están compactando quietos: su turno no los pone en «te espera». `hecho`: ya terminó; el próximo turno es otra cosa. */
const compactandoQuieto = new Map<string, "corre" | "hecho">();
/** Lo que se está escribiendo en el celular o en la ventana de otra máquina. */
const escribiendo = crearEscribiendo(() => Date.now());
/** Compactar un chat quieto antes de que venza su caché (compacta-quieto.ts): una vez, y sólo si se espera ahorrar más de lo que cuesta. */
const quieto = crearCompactaQuieto({
  ahora: () => Date.now(),
  poner: (ms, fn) => setTimeout(fn, ms).unref(),
  soltar: (h) => clearTimeout(h as NodeJS.Timeout),
  activo: () => compactarQuietoGuardado(),
  mirar: async (sid) => {
    await leerCola();
    const [base, m, hay] = [await lider.quietoDe(sid), await mirarLider(FUENTES_SIN_CONTESTAR, sid), await borradores.hay(`lider:${sid}`)];
    if (!base || !m) return null;
    const c = await lider.conversacionLider({ sid, n: 1 });
    return {
      ...base,
      ocupado: base.ocupado || m.ocupado,
      tokens: c.compactada ? null : tokensDeUso(c.usage),
      dejo: c.dejo ?? null,
      borrador: hay || escribiendo.hay(sid),
      pregunta: lider.preguntasChat.haySueltas(sid) || (await preguntasQueEsperan(sid)).length > 0 || (m.ultimo?.rol === "assistant" && pideRespuesta(m.ultimo.texto)),
      workers: m.workers,
      fondo: m.fondo,
      cola: m.cola,
    };
  },
  compactar: async (sid) => {
    const sel = lider.seleccionDe(sid);
    if (!sel) return;
    const { item } = lider.paraCola({ sid, texto: "/compact", modelo: sel.modelo, effort: sel.effort });
    compactandoQuieto.set(sid, "corre");
    cola.encolarPrimero(sid, { ...item, aviso: true, solo: true });
  },
  log: (linea) => log.escribir("info", "compacta-quieto", linea),
});
/** Pone (o corre) el reloj de un chat: al terminar un turno, al irse a dormir y al arrancar. */
const mirarQuieto = (sid: string) => void lider.quietoDe(sid).then((q) => (q && !q.ocupado ? quieto.programar(sid, q) : quieto.soltar(sid)), silencio("compacta-quieto"));
/** La persona escribió en ese chat. */
function escribioPersona(sid: string) {
  cierreChats.duenoEscribio(sid);
  lider.personaEscribio(sid);
  quieto.soltar(sid);
}
/** «Seguir en un chat limpio» (chat-limpio.ts): todo lo que esperaba al chat viejo pasa al nuevo antes de contestar. */
async function seguirLimpio(sid: string): Promise<string> {
  // La lista al día: un worker recién lanzado también se nombra en el primer mensaje.
  await Promise.all([leerAvisos(), leerHilos()]);
  const mensajes = await FUENTES_SIN_CONTESTAR.mensajes(sid);
  if (lider.seleccionDe(sid) && (fondoAbierto(mensajes) || (await subagentes.corriendo(sid)))) throw errorT("main.limpioFondo");
  const ruta = (id: string) => path.join(ESTADO, "sesiones", `${id}.md`);
  const nuevo = await lider.seguirLimpio(sid, {
    preparar: async (d) => {
      const bitacora = await readFile(ruta(sid), "utf8").catch(() => null);
      if (bitacora) await escribirAtomico(ruta(d.nuevo), bitacora.replace(/^(# .*· )\S+$/m, `$1${d.nuevo}`));
      anotarSigue(ESTADO, { de: sid, a: d.nuevo, ts: Math.floor(Date.now() / 1000) });
      const suyos = (ultimosHilos as readonly FilaHilo[]).filter((h) => h.jefe_id === sid && !h.archivado && (vivo(h) || ["listo", "decision", "falta-info", "entregado"].includes(h.estado)));
      const workers: WorkerLimpio[] = suyos.map((h) => ({ id: h.id, proyecto: h.proyecto, titulo: h.titulo || tareaCorta(h.tarea), estado: h.en_cola ? "en cola" : h.estado }));
      workers.push(...(cableadoWorkers?.abiertosDe(sid) ?? []));
      await cableadoWorkers?.mover(sid, d.nuevo);
      return textoLimpio({ sid, titulo: d.titulo, dueno: dueno(), datos: d.datos, bitacora, nota: d.nota, workers, preguntas: d.preguntas });
    },
    deshacer: (n) => {
      quitarSigue(ESTADO, n);
      void cableadoWorkers?.mover(n, sid).catch(silencio("chat-limpio"));
    },
  });
  // El trabajo sigue en el nuevo: el de antes no se retoma al volver el cupo.
  cierreChats.olvidar(sid);
  avisosL.mover(sid, nuevo);
  cola.mover(sid, nuevo);
  await Promise.all([programados.mover(sid, nuevo), orquestador.mover(sid, nuevo)]).catch(silencio("chat-limpio"));
  ultimosHilos = ultimosHilos.map((h) => (h.jefe_id === sid ? { ...h, jefe_id: nuevo } : h));
  sinContestar.cancelar(sid);
  quieto.soltar(sid);
  releerHilos();
  return nuevo;
}
/** Las preguntas del tablero que esperan a la persona en este chat: la misma cuenta que ve la ventana (espera-dueno.ts). */
async function preguntasQueEsperan(sid: string): Promise<number[]> {
  const [abiertas, bitacora, slugs] = await Promise.all([tablero.sinContestar(), leerSesionLider(sid), slugsPorNombre()]);
  if (!abiertas) return [];
  const corridas = (ultimosHilos as readonly FilaHilo[]).filter((h) => h.jefe_id === sid);
  const desde = desdeMision(bitacora.objetivoEn, Math.floor(Date.now() / 1000));
  return preguntasDelDueno(abiertas, { corridas, pendientes: bitacora.pendientes, ids: lider.preguntasChat.delTablero(sid), slugs, desde }).suyas.map((i) => i.id);
}
/** Las suma a las del chat: así van en la nota, se pueden contestar por su número y se guarda lo que la persona escribe. */
const anotarPreguntasDelChat = async (sid: string) => lider.preguntasChat.muestra(sid, await preguntasQueEsperan(sid));
/**
 * La persona escribió en un chat con preguntas abiertas: el mensaje sale con una nota para el líder (preguntas-chat.ts), que es quien
 * decide si contesta alguna. Acá no se contesta nada. `dichos`: lo que escribió ella (vacío si el mensaje lo mandó otro).
 */
async function notaDeChat(sid: string, texto: string, dichos: readonly Dicho[]): Promise<{ nota?: string; persona?: boolean }> {
  if (!dichos.length) return {};
  await anotarPreguntasDelChat(sid);
  const ids = lider.preguntasChat.delTablero(sid);
  const items = await tablero.preguntasAbiertas(ids);
  // Las que se contestaron o cerraron por otro lado dejan de ser de este chat (si la vista no se pudo leer, no se sabe: quedan).
  if (items) for (const id of ids) if (!items.some((i) => i.id === id)) lider.preguntasChat.cerroTablero(sid, id);
  lider.preguntasChat.dijo(sid, dichos);
  // Un comando (`/compact`) tiene que llegar tal cual.
  if (texto.startsWith("/")) return { persona: true };
  const hasta = Math.max(...dichos.map((x) => x.ts));
  const nota = notaDePreguntas(sid, [
    ...lider.preguntasChat.paraNota(sid, hasta),
    ...(items ?? []).filter((i) => i.creada <= hasta).map((i) => ({ id: `#${i.id}`, pregunta: i.pregunta, opciones: i.opciones.map((o) => o.texto), varias: false })),
  ]);
  return { persona: true, ...(nota ? { nota } : {}) };
}
/** Lo que manda la caja de un chat: si lo escribió la persona, cuándo; y los pedidos del tablero que tenía a la vista. */
function escribioEnChat(x: { sid?: unknown; texto?: unknown; preguntas?: unknown } | undefined): Dicho[] {
  const texto = String(x?.texto ?? "");
  lider.preguntasChat.muestra(String(x?.sid), x?.preguntas);
  return loEscribio(texto) ? [{ texto, ts: Date.now() }] : [];
}
const cola = crearCola({
  disponible: async (sid) => (saliendo ? "ocupado" : lider.disponible(sid)),
  traer: (sid, x, cortar) => lider.traer({ sid, modelo: x.modelo, effort: x.effort, nombre: x.nombre, modo: x.modo, cortar }),
  mandar: async (sid, x) => void (await lider.mandar({ sid, texto: x.texto, imagenes: x.imagenes, modelo: x.modelo, effort: x.effort, remitente: x.remitente, desde: x.desde, ...(await notaDeChat(sid, x.texto, dichosDe(x))) })),
  total: async (sid) => (await lider.conversacionLider({ sid, n: 1, completa: true })).total,
  // A mitad de un turno todo lo encolado entra junto en el próximo límite de herramienta (sin interrumpir); sin canal, al terminar el turno.
  puedeEnTurno: (sid) => !saliendo && lider.puedeEnTurno(sid),
  enTurno: async (sid, x) => lider.mandarDirecto({ sid, texto: x.texto, imagenes: x.imagenes, modelo: x.modelo, effort: x.effort, remitente: x.remitente, desde: x.desde, ...(await notaDeChat(sid, x.texto, dichosDe(x))) }),
  frenado: (sid) => !saliendo && lider.frenadoPorPregunta(sid),
  // El «Volvió el cupo» se vuelve a mirar al salir: mientras esperaba, la persona pudo escribir, apagar «Seguir solo» o cerrar el chat.
  vale: (sid, x) => !x.cupo || cierreChats.vale(sid),
  textoError: (x) => ("motivo" in x ? (NO_TRAE[x.motivo] ?? NO_TRAE.abierto) : String((x.error as Error)?.message ?? x.error)),
  // La falla se anota y sigue para arriba: cola.ts no borra imágenes sin el JSON escrito y reintenta.
  guardar: (json) => escribirAtomico(ARCHIVO_COLA, json).catch((e) => {
    silencio("cola")(e);
    throw e;
  }),
  // El archivo no se pudo leer (o es de otra versión): se copia a un respaldo antes de seguir con la cola vacía.
  respaldo: (motivo) => respaldoDeCola(motivo),
  adjuntos: {
    guardar: async (a, datos) => {
      await mkdir(DIR_COLA_IMAGENES, { recursive: true });
      await escribirAtomico(rutaColaImagen(a), datos);
    },
    leer: (a) => readFile(rutaColaImagen(a), "utf8").catch(() => null),
    borrar: (a) => rm(rutaColaImagen(a), { force: true }),
    listar: async () => (await readdir(DIR_COLA_IMAGENES).catch(() => [] as string[])).filter((a) => ARCHIVO_COLA_IMAGEN.test(a)),
  },
  // ¿Entró lo que el motor tomó? Lo dice el transcript (cola.ts: nunca se pierde ni se manda dos veces).
  verificar: (sid, texto, desde) => entroDesde((antes) => lider.conversacionLider({ sid, n: 500, antes, completa: true }), texto, desde),
  // «Cortar y enviar ahora» con un líder de la app: se para el turno; al terminar (el evento `estado`) la cola sigue sola.
  cortar: (sid) => lider.parar(sid),
  avisar: (a) => {
    movio(a.sid);
    // Entró un mensaje para ese líder: ya no hay nada sin contestar.
    if (a.lista.length) sinContestar.cancelar(a.sid);
    enviar("lider:cola", a);
  },
  // Los avisos de workers que llevaba un mensaje: entregados sólo cuando de verdad salió (avisos-pendientes.ts).
  salida: (sid, claves, que) => avisosL.salida(sid, claves, que),
});
/** La última lista buena de `pa --hilos` que pasó por acá. */
let ultimosHilos: readonly { id?: unknown; estado?: unknown; en_cola?: unknown; jefe_id?: unknown }[] = [];

// Los avisos de los workers (avisos-worker.ts): terminó, falló por cupo o por lo que sea, o se colgó. Cada uno se anota en disco al
// detectarlo (avisos-pendientes.ts: cola persistente por líder, `avisos-lider.json`) y se le entrega al líder que lo lanzó cuando
// tiene proceso: a mitad de un turno, todo junto en un mensaje; ocioso, una falla ya, y un simple "terminó" a los ~20 s (agrupando los que terminen en ese rato) con un turno nuevo.
// Sin proceso (el líder o Trama se reiniciaron) espera, y al volver el líder recibe un resumen de lo que terminó mientras no estaba.
// Entregado = la cola de mensajes confirmó que se mandó. La ventana y el celular reciben cada aviso para la notificación.
const ARCHIVO_AVISOS = path.join(ESTADO, "avisos-lider.json");
const escribirAvisos = textoConReintento((json) => escribirAtomico(ARCHIVO_AVISOS, json), { fallo: silencio("avisos") });
const avisosL = crearAvisosPendientes({
  guardar: (json) => escribirAvisos(json).catch(() => {}),
  // Los de otra máquina: recién con el disco confirmado se acusan, y la ventana se entera. Va por el mismo camino: un reintento viejo no pisa esto.
  confirmar: escribirAvisos,
  emitir: (a) => enviar("workers:aviso", a),
  guardarResultado: (maquina, corrida, texto) => guardarResultadoRemoto(path.join(ESTADO, "workers-resultados"), maquina, corrida, texto),
  proceso: (sid) => lider.seleccionDe(sid),
  vigente: (jefe, worker) => cableadoWorkers?.jefeDeCorrida(worker) ?? jefeVigente(leerSigue(ESTADO), jefe, worker),
  existeLider: (sid) => lider.existeLider(sid),
  alTablero: (a) => tablero.agregarDecisionPa(a).catch(silencio("tablero-fallback")),
  puedeEnTurno: (sid) => lider.puedeEnTurno(sid),
  encolar: (sid, x) => void leerCola().then(() => cola.encolar(sid, x), silencio("cola")),
  filas: () => (ultimosHilos as readonly FilaHilo[]).filter((h) => !esTareaDeRevision(h.tarea)),
  procesoVivo: (h) => procesoVivoDe(PA_STATE, h),
  leerResultado: (h) => resultadoDeWorker(PA_STATE, h),
  leerRastro: (h) => rastroDeWorker(PA_STATE, h),
  integracion: (id) => integracionDe(id),
});
/**
 * A quién levanta `reanudarDormidos` al arrancar: lo que tiene workers vivos (`pa --hilos`) o algo en la cola. Si la lista de `pa` no
 * llega en 15 s (o falla), de los workers no se sabe nada y se levanta por las dudas (`conWorkers` undefined).
 */
async function contextoReanudar(): Promise<import("./lider.js").ContextoReanudar> {
  await leerCola();
  const tope = new Promise<null>((ok) => setTimeout(() => ok(null), 15_000).unref());
  const l = await Promise.race([leerHilos().catch(() => null), tope]);
  const datos = l && "datos" in l ? (l.datos as { version?: unknown; hilos?: unknown }) : null;
  const hilos = datos?.version === 1 && Array.isArray(datos.hilos) ? (datos.hilos as readonly { estado?: unknown; en_cola?: unknown; jefe_id?: unknown }[]) : null;
  // También el que sólo tiene workers que esperan cupo: cuando sigan y terminen, le toca a él.
  const con = hilos ? new Set(hilos.filter((h) => h.estado === "trabajando" || h.estado === "colgado" || h.en_cola === true).map((h) => h.jefe_id)) : null;
  return { conWorkers: (sid) => (con ? con.has(sid) : undefined), enCola: (sid) => cola.lista(sid).length > 0 || cola.camino(sid).length > 0 };
}
/** Lo guardado de la vez anterior (avisos y cola de mensajes), leído una sola vez; lo encolado que ya no está en la cola vuelve a pendiente. */
let avisosLeidos: Promise<void> | null = null;
const leerAvisos = () =>
  (avisosLeidos ??= Promise.all([leerCola(), readFile(ARCHIVO_AVISOS, "utf8").then(avisosL.cargar, () => {})]).then(() =>
    avisosL.reconciliar(avisosL.clavesDe(cola.todas())),
  ));
/** Corre `f` sobre los avisos ya cargados, en el orden en que se pidió. */
const conAvisos = (f: () => void) => void leerAvisos().then(f).catch(silencio("avisos"));
/** Lo que pasó con los avisos: se anotan, se liberan y se mira a quién se le puede entregar (con proceso del líder). */
const avisosW = crearAvisosWorker({
  leerRastro: async (h) => {
    // Un corte por cupo dice cuándo vuelve en los cupos de `reparto`: se los pone al día antes de armar el aviso.
    await refrescarCupos(false).catch(() => null);
    return rastroDeWorker(PA_STATE, h);
  },
  procesoVivo: (h) => procesoVivoDe(PA_STATE, h),
  leerResultado: (h) => resultadoDeWorker(PA_STATE, h),
  cupos: () => cuposActuales(),
  emitir: (a) => enviar("workers:aviso", a),
  registrar: (a) => conAvisos(() => avisosL.registrar(a)),
  alLider: (a) =>
    conAvisos(() => {
      avisosL.liberar(a);
      // Con Trama reiniciada a mitad de una tanda, lo que quedó retenido de ella sale junto con esto.
      avisosL.soltarHuerfanos();
      avisosL.entregar();
    }),
  avisoLider: () => avisoLiderGuardado(),
});
/** Los workers que cortó el límite de Claude y quedaron sin proceso: siguen solos cuando se renueva el cupo (retomar-workers.ts). */
const retomarW = crearRetomarWorkers<FilaEspera & SeguibleTrasCupo>({
  ahora: () => Math.floor(Date.now() / 1000),
  retomarSolo: () => cierreGuardado().retomar_solo,
  cerradoHasta: (h) => cierreDeModelo(cierresVigentes(PA_STATE), h.modelo ?? "", h.cuenta || null)?.vuelve ?? null,
  volvio: (h) => volvioEspera(leerEspera(path.join(PA_STATE, h.proyecto), h.id), PA_STATE, h.cuenta ?? "", process.env),
  tomar: (h) => tomarEspera(path.join(PA_STATE, h.proyecto), h.id, h.espera_vez ?? 1),
  relanzar: async (h) => {
    // Volvió antes de la hora: `pa` no lanza mientras siga anotado el límite viejo de esa cuenta.
    if (volvioEspera(leerEspera(path.join(PA_STATE, h.proyecto), h.id), PA_STATE, h.cuenta ?? "", process.env)) rmSync(archivoLimite(PA_STATE, h.cuenta ?? ""), { force: true });
    const jefe = h.jefe_id ? (cableadoWorkers?.jefeDeCorrida(h.id) ?? jefeVigente(leerSigue(ESTADO), h.jefe_id, h.id)) : null;
    const { rc, dijo } = await seguirTrasCupo({ ...h, jefe_id: jefe });
    log.escribir(rc === 0 ? "info" : "aviso", "retomar-workers", rc === 0 ? `${h.id}: sigue solo, volvió el cupo` : `${h.id}: pa salió ${rc}: ${String(dijo).slice(-300)}`);
    return rc ?? 1;
  },
  posponer: (h, vuelve) => void posponerEspera(path.join(PA_STATE, h.proyecto), h.id, h.espera_vez ?? 1, vuelve, h.espera_cayo === true),
  releer: () => releerHilos(),
  poner: (ms, fn) => setTimeout(fn, ms).unref(),
  cancelar: (r) => clearTimeout(r as NodeJS.Timeout),
});
/** Después de cada lista de `pa`: se rescata lo que terminó sin que nadie lo viera, se suelta lo retenido sin tanda y se entrega lo que se pueda. */
async function revisarAvisosLideres(lista: readonly FilaHilo[]) {
  await leerAvisos();
  await avisosL.descubrir(lista);
  await avisosL.mirarRevisiones(lista);
  avisosL.recordar(lista);
  avisosL.soltarHuerfanos();
  avisosL.entregar();
}
let relojAvisosW: NodeJS.Timeout | null = null;
/** Mientras haya un worker colgado a la vista, cada tanto se mira si ya cruzó el umbral. */
function vigilarAvisosW() {
  if (relojAvisosW || !avisosW.vigilando()) return;
  relojAvisosW = setTimeout(() => {
    relojAvisosW = null;
    avisosW.revisar();
    vigilarAvisosW();
  }, REVISAR_MS);
  relojAvisosW.unref();
}
/**
 * Los líderes de la app con workers vivos (su `pa --esperar` moriría con ellos): main.ts no relanza
 * trama mientras tanto. Con la lista releyéndose no se sabe (un worker recién lanzado todavía no
 * está): cuenta cualquier líder con proceso, hasta que la lectura termine.
 */
export const lideresEsperando = () => {
  const sids = lider.conProceso();
  return leyendoHilos() ? sids.length : esperandoWorkers(ultimosHilos, sids);
};
// Al traer un líder de una terminal, su primer mensaje avisa cuántos workers vivos le quedan por recoger.
lider.ponerWorkersVivos((sid) => workersEsperados(ultimosHilos, [sid]));
/** Los líderes con un mensaje de la cola saliendo ahora: main.ts no relanza trama en el medio. */
export const colaEnCamino = () => cola.enCamino();
/**
 * Las "tareas corriendo" que dice el cartel de la actualización mientras espera para reiniciar: líderes
 * respondiendo, integraciones y workers vivos de los líderes de la app. Con la lista releyéndose, los
 * workers no se saben: cuentan los líderes con proceso (lo mismo que frena el reinicio).
 */
export const tareasCorriendo = () => {
  const sids = lider.conProceso();
  return lider.respondiendo() + integrando() + (leyendoHilos() ? sids.length : workersEsperados(ultimosHilos, sids));
};

/**
 * Lo que reiniciar el motor (Actualizar de Trama) cortaría ahora: líderes con un turno o un mensaje saliendo, TODOS los
 * workers de `pa` vivos (cuelguen de quien cuelguen: ninguno tiene que quedarse sin quien cobre su resultado) y una integración
 * corriendo. Con la lista de workers releyéndose no se sabe: `leyendo` cuenta como ocupado.
 */
export const ocupacionDeTrama = (): Ocupacion => ({
  lideres: new Set([...lider.respondiendoSids(), ...cola.enCaminoSids()]).size,
  workers: ultimosHilos.filter(frenaReinicio).length,
  otras: integrando(),
  leyendo: leyendoHilos(),
  nombres: queEspera().nombres,
  detalle: detalleDe(new Set([...lider.respondiendoSids(), ...cola.enCaminoSids()]), ultimosHilos.filter(frenaReinicio), integrando(), lider.nombreDe, tareaCorta),
});

/** Cuándo arrancó este proceso (ms): lo que nadie movió desde entonces cuenta desde acá. */
const ARRANQUE = Date.now();
/** líder (sid) → cuándo (ms) pasó algo suyo o de sus workers: eventos del stream, de la cola, de `pa`. Lo lee `queEspera`. */
const actividad = new Map<string, number>();
const movio = (sid: string | null | undefined) => void (sid && actividad.set(sid, Date.now()));

/**
 * Quién frena un reinicio de trama, para decirlo en el cartel: los nombres de los líderes de la app que
 * responden, que tienen un mensaje de la cola saliendo o que esperan a workers vivos, si hay una
 * integración corriendo, y `ultima`: cuándo (ms) fue el último evento de cualquiera de ellos. Lo que no
 * tuvo ninguno en 20 min (`COLGADO_MS`) se da por colgado y el cartel ofrece "Reiniciar igual".
 */
export function queEspera(): { nombres: string[]; integrando: boolean; ultima: number } {
  const procesos = lider.conProceso();
  const sids = new Set<string>([...lider.respondiendoSids(), ...cola.enCaminoSids(), ...(leyendoHilos() ? procesos : lideresConWorkers(ultimosHilos, procesos))]);
  let ultima = integrandoDesde();
  for (const sid of sids) {
    let u = Math.max(actividad.get(sid) ?? 0, ARRANQUE);
    for (const h of ultimosHilos) {
      const w = h as { jefe_id?: unknown; inicio?: unknown; estado?: unknown };
      if (w.jefe_id === sid && (w.estado === "trabajando" || w.estado === "colgado") && typeof w.inicio === "number") u = Math.max(u, w.inicio * 1000);
    }
    ultima = Math.max(ultima, u);
  }
  return { nombres: [...sids].map((sid) => lider.nombreDe(sid) ?? sid.slice(0, 8)), integrando: integrandoDesde() > 0, ultima };
}

// --- La actualización de trama (relanzar.ts, lo arma main.ts) ----------------

/**
 * Lo que muestra el cartel: hay un build nuevo, el usuario ya pidió reiniciar (espera a `tareas`, que son los
 * líderes de `espera`: sus nombres, o una integración), o ya se está yendo. `colgado`: lo que espera lleva
 * 20 min sin un evento y se puede "Reiniciar igual".
 */
export type Reinicio = { hay: boolean; pedido: boolean; tareas: number; saliendo: boolean; espera: string[]; integrando: boolean; colgado: boolean };
const SIN_REINICIO: Reinicio = { hay: false, pedido: false, tareas: 0, saliendo: false, espera: [], integrando: false, colgado: false };
let reinicio: { estado(): Reinicio; pedir(igual: boolean): void; cancelar(): void } | null = null;
let reinicioDicho = JSON.stringify(SIN_REINICIO);
/** main.ts trae el relanzador: de acá salen los canales del cartel. */
export function ponerReinicio(r: NonNullable<typeof reinicio>) {
  reinicio = r;
}
/** Le dice a las vistas cómo está el cartel, si cambió. */
export function avisarReinicio() {
  const e = reinicio?.estado() ?? SIN_REINICIO;
  const dicho = JSON.stringify(e);
  if (dicho === reinicioDicho) return;
  reinicioDicho = dicho;
  enviar("reinicio:cambio", e);
}

const borradores = almacenBorradores(
  // Si falla se reintenta; hasta que esté escrito no se borra ninguna imagen (borradores.ts).
  discoFiel(path.join(ESTADO, "borradores.json"), escribirAtomico),
  { imagenes: discoImagenesFs(path.join(ESTADO, "borradores-img")), fallo: silencio("borradores") },
);
// Mensajes programados y conversaciones pospuestas (programados.ts): un timer en este proceso, guardado en `programados.json`.
// Al llegar la hora el mensaje entra por la cola del líder (sale cuando el líder pueda recibirlo, o lo retoma si no tiene proceso).
const ARCHIVO_PROGRAMADOS = path.join(ESTADO, "programados.json");
const programados = crearProgramados({
  leer: () => leerSiEsta(ARCHIVO_PROGRAMADOS),
  respaldar: () => apartar(ARCHIVO_PROGRAMADOS),
  escribir: (json) => escribirAtomico(ARCHIVO_PROGRAMADOS, json, { firme: true }),
  ahora: Date.now,
  poner: (ms, fn) => setTimeout(fn, ms).unref(),
  cancelar: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  encolar: async (m) => {
    const { sid, item } = lider.paraCola(m);
    await leerCola();
    cola.encolar(sid, item);
  },
  avisar: (a) => enviar("programados:cambio", a),
});
let enviarEventos: Promise<unknown> = Promise.resolve();
/**
 * Lo que quedó de la vez anterior, leído una sola vez por proceso. Si la carga falla, la promesa no puede quedar rechazada para siempre (el
 * que llame después recibiría siempre el mismo error): se suelta (vuelve a intentarlo) y se anota en el log.
 */
const leerCola = crearLecturaCola({
  leer: () => readFile(ARCHIVO_COLA, "utf8"),
  cargar: async (json) => {
    await cola.cargar(json);
    // Antes de que salga nada: un «Volvió el cupo» que ya está en la cola no se vuelve a mandar.
    for (const c of cola.todas()) if (c.lista.some((x) => x.cupo)) cierreChats.yaEnCola(c.sid);
  },
  alFallar: silencio("cola"),
});

// --- Statusline -----------------------------------------------------------------

let mirandoSl = false;
let ultimoSl = "";
let ultimoTs = 0;

/** El mismo statusline sin lo que se mueve en cada turno de un jefe. */
function sinTs(s: Statusline) {
  return JSON.stringify({
    ...s,
    uso: s.uso && "ts" in s.uso ? { ...s.uso, ts: 0, suscripciones: s.uso.suscripciones?.map((x) => ({ ...x, ts: 0 })) } : s.uso,
    lideres: { ...s.lideres, lideres: s.lideres.lideres.map((l) => ({ ...l, actividad: 0 })) },
  });
}

/** Lo más nuevo que se vio del uso (Claude o cualquier suscripción): un dato releído sin cambios igual se avisa cada tanto. */
function tsDelUso(s: Statusline): number {
  const u = s.uso;
  return u && "ts" in u ? Math.max(u.ts, ...(u.suscripciones ?? []).map((x) => x.ts)) : 0;
}

/** El error con que terminó el último turno de cada líder; lo que paró el dueño no cuenta. */
const errorDeFin = new Map<string, string>();
const paradosPorElDueno = new Set<string>();
/** Por qué quedó quieto un líder: se lee una vez por turno terminado (espera.ts), nunca en cada sondeo. */
async function clasificarQuieto(sid: string): Promise<Clasificacion> {
  const mensajes = await FUENTES_SIN_CONTESTAR.mensajes(sid);
  const cierre = cierreChats.de(sid);
  return clasificarFin({
    mensajes,
    errorFin: errorDeFin.get(sid) ?? null,
    preguntaAbierta: lider.preguntasChat.haySueltas(sid) || (await preguntasQueEsperan(sid)).length > 0,
    conProceso: lider.seleccionDe(sid) !== null,
    subagentes: await subagentes.corriendo(sid),
    retomaCupo: cierre?.retomar && cierre.vuelve && (cierre.fase === "cerrando" || cierre.fase === "cerrado") ? cierre.vuelve * 1000 : null,
    ahora: Date.now(),
  });
}
/** Qué líderes esperan al usuario (espera.ts): se deriva de cada lectura, sin reloj propio. */
const espera = crearEspera(Date.now, { clasificar: clasificarQuieto, alCambiar: () => void avisarSl() });
const revisarEspera = () => espera.revisar();
/** Anota `espera` y `sigueSolo` en cada líder de la lectura; lo que tiene algo en cola no espera (sale solo al terminar). */
function marcarEspera(s: Statusline) {
  espera.aplicar(s.lideres.lideres, new Set(cola.todas().filter((a) => a.lista.length > 0).map((a) => a.sid)), new Set(compactandoQuieto.keys()));
}
/** El usuario abrió esa conversación: se apaga `listo` (y las vistas se enteran). */
function verEspera(sid: string) {
  if (espera.visto(sid)) void avisarSl();
}
/** El usuario escribió o contestó: ya no espera nada. */
function contestarEspera(sid: string) {
  if (espera.contestado(sid)) void avisarSl();
}
/** Cuánto para atrás se recupera al arrancar, y cuánto se deja entre chat y chat. */
const RECUPERAR_S = 48 * 3600;
const RECUPERAR_CADA_MS = 250;
/** Tras reiniciar: `pide`, `pregunta` y `corto` de los chats vivos y usados hace poco, de a uno y sin frenar el arranque. */
async function recuperarEsperas() {
  const desde = Date.now() / 1000 - RECUPERAR_S;
  for (const g of await lider.lideresApp()) {
    if (g.rol === "analista" || g.ultimo < desde || lider.seleccionDe(g.sid) === null) continue;
    await new Promise((ok) => setTimeout(ok, RECUPERAR_CADA_MS).unref());
    const c = await clasificarQuieto(g.sid).catch(() => null);
    if (c && espera.recuperar(g.sid, c, g.ultimo * 1000)) void avisarSl();
  }
}

/** Los procesos de las sesiones vivas: si a uno lo matan, nadie avisa (vigia.ts). */
const vigia = crearVigia(
  (p) => vive(p.pid, p.procStart),
  () => {
    // Un líder menos (o caído) cambia los líderes; un worker menos, la lista: `pa` dice cuál murió.
    void avisarSl();
    if (mirandoEv) releerHilos();
  },
);
let mirandoEv = false;

/**
 * Una ventana del uso que se reinicia deja de valer sin que nada cambie en disco: a esa hora se
 * relee, una vez (no es un reloj: sin uso a la vista no hay nada armado).
 */
let alReinicio: NodeJS.Timeout | null = null;
function esperarReinicio(s: Statusline) {
  if (alReinicio) clearTimeout(alReinicio);
  alReinicio = null;
  const r = s.uso && "ts" in s.uso ? proximoReinicio(s.uso) : null;
  if (r === null) return;
  alReinicio = setTimeout(() => void avisarSl(), Math.max(1000, r * 1000 - Date.now() + 1000));
  alReinicio.unref();
}

// Los subagentes que lanzan las sesiones con proceso (subagentes.ts): se siguen mientras la sesión viva.
const subagentes = crearSubagentes({
  transcript: (sid) => lider.transcriptDe(sid),
  alCambiar: (todos) => enviar("subagentes:cambio", todos),
});
// El orquestador de fondo (orquestador.ts): revisión previa y delegación de workers en segundo plano.
const orquestador = crearOrquestador({
  correrModelo: (p) => correrModeloOrquestador({ ...p, autocompact: p.autocompact ?? topeDeOrquestador(p.modelo) }),
});
let soltarOrquestador: (() => void) | null = null;

// --- Pedidos de sudo (sudo-pedidos.ts) ------------------------------------------
// El núcleo arma la instancia real con las piezas de `sudo-pedidos.ts`; las dependencias son las suyas (`DepSudo`, sin opcionales): si
// falta una, no compila. Nunca se loguean los argumentos de `sudo:aprobar` ni se manda la clave en `sudo:cambio`.
export type { PedidoSudoVista };

export type EntradaSudoPedir = {
  lider?: string;
  maquina?: string;
  comando: string;
  motivo?: string;
  [k: string]: unknown;
};

/** Lo que los canales usan de `crearSudoPedidos` (las pruebas ponen un doble con esta forma). */
export type SudoPedidos = {
  pedir(x: { lider: string; comando: string; motivo: string; maquina: string; origen?: OrigenSudo }): Promise<unknown>;
  pendientes(): PedidoSudoVista[];
  aprobar(id: string, comandoFinal: string, clave: string, leido?: unknown, deLejos?: (ruta: string) => Promise<boolean>): Promise<unknown>;
  rechazar(id: string): unknown;
  /** Los guiones que corre un pedido (sudo-archivos.ts); un doble de las pruebas puede no traerlo. */
  archivos?(id: string, comando: string, deLejos?: (ruta: string) => Promise<boolean>): Promise<VistaArchivos | null>;
  /** Un comando del tablero (sudo-espera.ts); un doble de las pruebas puede no traerlo. */
  correrSuelto?(x: { id: string; origen: OrigenSudo; maquina: string; comando: string; clave: string; leido?: unknown }): Promise<ResultadoAprobar>;
  alCambiar(cb: () => void): (() => void) | void;
};

/** Sólo los campos de vista pública: jamás copia `clave` ni campos extra a los eventos ni al IPC. */
function vistaSudo(p: PedidoSudoVista): PedidoSudoVista {
  return {
    id: String(p.id),
    lider: String(p.lider),
    maquina: String(p.maquina),
    ...(typeof p.host === "string" && p.host ? { host: p.host } : {}),
    comando: String(p.comando),
    motivo: String(p.motivo),
    creado: Number(p.creado),
    vence: Number(p.vence),
    // Sin dato (un doble de las pruebas) no está comprobado.
    origen: { comprobado: p.origen?.comprobado === true, nombre: String(p.origen?.nombre ?? ""), proyecto: String(p.origen?.proyecto ?? "") },
    ...(typeof p.error === "string" && p.error ? { error: p.error } : {}),
  };
}

/** Quita la clave de cualquier error propagado por `sudo:aprobar` antes de devolverlo por IPC/RPC. */
function errorSinClave(err: unknown, clave: string): Error {
  const msg = err instanceof Error ? err.message : String(err);
  const limpio = clave ? msg.split(clave).join("[redactado]") : msg;
  return new Error(limpio);
}

/** El sid del líder que corre con esa etiqueta en el entorno (las pruebas ponen otro). */
let liderDeEtiqueta: (etiqueta: string) => string | null = lider.liderDeEtiqueta;
export const ponerLiderDeEtiqueta = (f: ((etiqueta: string) => string | null) | null) => void (liderDeEtiqueta = f ?? lider.liderDeEtiqueta);

let sudoInstancia: SudoPedidos | null = null;
let soltarSudo: (() => void) | null = null;
let plataformaSudo: () => Plataforma = plataformaActual;
/** Los programas de sudo; las pruebas ponen los suyos, de mentira. */
let binsSudo: { sudo?: string; ssh?: string } = {};
const maquinasSudo = () => (sudoHabilitado() ? leerMaquinasSudo() : {});
/** Los guiones que corre un comando con sudo, mirados sin sudo en la máquina donde va a correr. */
const mirarArchivosSudo = (maquina: string, comando: string): Promise<VistaArchivos> => crearMirador(maquinasSudo, { ssh: binsSudo.ssh ?? binariosPorDefecto().ssh, plataforma: esWindows(plataformaSudo()) ? "win32" : undefined })(maquina, comando);

function vincularSudo(s: SudoPedidos) {
  soltarSudo?.();
  soltarSudo = null;
  sudoInstancia = s;
  const quitar = s.alCambiar(() => {
    enviar("sudo:cambio", s.pendientes().map(vistaSudo));
  });
  if (typeof quitar === "function") soltarSudo = quitar;
}

/**
 * La instancia real, armada una sola vez (`null` si el panel está apagado, ver sudo-habilitado.ts). Las máquinas se releen en cada uso:
 * un cambio en `maquinas-sudo.json` vale sin reiniciar, y si el archivo se borra no queda ninguna.
 */
function obtenerSudoPedidos(): SudoPedidos | null {
  if (sudoInstancia) return sudoInstancia;
  if (!sudoHabilitado()) return null;
  const maquinas = maquinasSudo;
  vincularSudo(crearSudoPedidos({ ahora: () => Date.now(), guardia: guardiaDestructiva(), archivos: mirarArchivosSudo, comprobar: comprobarClaveSudo, trabar: () => laClavePc().trabar(), correr: correrSudo(maquinas, binsSudo), auditar: auditorEnDisco(), maquinas }));
  return sudoInstancia;
}

// --- La contraseña de la PC (clave-pc.ts): actualizar Trama desde el celular y aprobar sudo ---
let clavePc: ClavePc | null = null;
/** Una sola para las dos puertas: comparten el tope de fallos y nunca se comprueban dos a la vez. */
const laClavePc = (): ClavePc => (clavePc ??= clavePcReal(ESTADO));
/** Antes de cada sudo del panel: la contraseña se comprueba en la máquina donde va a correr. */
function comprobarClaveSudo(maquina: string, clave: string): Promise<ResultadoClave> {
  const m = maquinasSudo();
  const host = Object.hasOwn(m, maquina) ? m[maquina]!.host : undefined;
  return laClavePc().comprobar(clave, host ? { ssh: binsSudo.ssh ?? binariosPorDefecto().ssh, host } : undefined);
}
/** Otra comprobación de la contraseña, para las pruebas (`null`: la de verdad). */
export const ponerClavePc = (c: ClavePc | null) => void (clavePc = c);
/** Lo que contesta `trama:actualizar` por la tailnet. `falta: "clave"`: el celular tiene que pedirla y volver a llamar con ella. */
export type ActualizadoCelular = Awaited<ReturnType<typeof pedirTrama>> | { ok: false; error: string; falta?: "clave" };

function motivoClave(r: Exclude<ResultadoClave, { ok: true }>): string {
  if (r.motivo === "mal") return r.quedan > 0 ? textoT("main.claveMal") : textoT("main.claveMalTope", { min: r.minutos });
  if (r.motivo === "tope") return textoT("main.claveTope", { min: r.minutos });
  return textoT(r.motivo === "en-curso" ? "main.claveEnCurso" : r.motivo === "sin-clave" ? "main.claveNoPide" : r.motivo === "sin-sudo" ? "main.claveSinSudo" : r.motivo === "trabado" ? "main.claveTrabada" : "main.claveFallo");
}

/**
 * Actualizar desde el celular: la contraseña llega en el mismo pedido que arranca la instalación y se comprueba acá. Con cualquier otra
 * cosa (mal, tope, no se puede) no se instala nada. `""` es «todavía no la pedí»: se contesta si se puede y que falta.
 */
async function actualizarDesdeCelular(modo: unknown, clave: unknown): Promise<ActualizadoCelular> {
  // La página de antes no manda el segundo dato y no sabe pedirla: en palabras, que no tiene la traducción.
  if (typeof clave !== "string") return { ok: false, error: "Esta página es de una versión anterior de Trama: recargala. Para actualizar desde el celular ahora se pide la contraseña de la PC." };
  const c = laClavePc();
  if (!clave) {
    const no = await c.impedimento();
    return no ? { ok: false, error: motivoClave(no) } : { ok: false, error: textoT("main.claveFalta"), falta: "clave" };
  }
  const r = await c.comprobar(clave);
  if (!r.ok) {
    log.escribir("aviso", "actualizacion-trama", `actualizar desde el celular: no se instaló nada (${r.motivo})`);
    // Queda en el historial que avisa de las contraseñas que fallaron. Sin la contraseña, nunca.
    if (r.motivo === "mal" || (r.motivo === "trabado" && r.recien)) auditorEnDisco()({ id: randomUUID(), lider: "", maquina: "local", comandoPedido: COMANDO_CELULAR, comandoFinal: COMANDO_CELULAR, editado: false, estado: r.motivo === "mal" ? "clave_incorrecta" : "clave_rechazada", codigo: null, ts: Date.now() });
    return { ok: false, error: motivoClave(r), ...(r.motivo === "mal" && r.quedan > 0 ? { falta: "clave" as const } : {}) };
  }
  log.escribir("info", "actualizacion-trama", "actualizar desde el celular: contraseña comprobada");
  return pedirTrama(modo);
}

/** Inyecta una instancia de `SudoPedidos` (y opcionalmente la plataforma) para pruebas de canales. Con `null` y `bins`, la del núcleo con esos programas. */
export function ponerSudoPedidos(s: SudoPedidos | null, opts?: { plataforma?: () => Plataforma; bins?: { sudo?: string; ssh?: string } }) {
  soltarSudo?.();
  soltarSudo = null;
  sudoInstancia = null;
  plataformaSudo = opts?.plataforma ?? plataformaActual;
  binsSudo = opts?.bins ?? {};
  if (s) vincularSudo(s);
}
const vivosDe = (s: { lideres: { lideres: { id: string; vivo: boolean }[] } }) => s.lideres.lideres.filter((l) => l.vivo).map((l) => l.id);

/**
 * Cierre ordenado cuando se acaba el cupo: con cada uso nuevo (el minuto, un cambio de cupos, un `rate_limit_event` de un líder) el
 * vigilante mira cada suscripción y escribe `$PA_STATE/cierre-cupo.json`. `cierreCupo.alCierreCupo(fn)`: cada entrada que se dispara.
 */
export const cierreCupo = crearCierreCupo(PA_STATE, cierreGuardado);
// Los líderes de otro motor (Gemini, dsh, opencode) no corren hooks: el aviso de cierre les llega por la cola, y sólo si están respondiendo
// y son de la suscripción que se acaba (un líder ocioso no se despierta; los del `claude` oficial lo reciben por el hook). cierre-cupo-texto.ts.
cierreCupo.alCierreCupo((entrada) => {
  const hooks = carpetaHooksCierre();
  if (!hooks) return;
  void (async () => {
    await leerCola();
    await avisarLideres({
      entrada,
      vivos: lider.vivosParaCierre(),
      idioma: idiomaGuardado() ?? "es",
      hooks,
      archivoRelevo: lider.archivoRelevo,
      encolar: (sid, texto, modelo, effort) => {
        const { item } = lider.paraCola({ sid, texto, modelo, effort });
        cola.encolar(sid, { ...item, aviso: true });
      },
    });
  })().catch(silencio("cierre-cupo-avisar"));
});
let confirmarVuelta: NodeJS.Timeout | null = null;
function revisarCierre(s: Statusline) {
  try {
    cierreCupo.revisar(s.uso && "ts" in s.uso ? s.uso : null);
    cierreChats.mirarVuelta();
    // El cupo parece haber vuelto: se relee enseguida para confirmarlo, sin esperar la vuelta del minuto.
    if (cierreCupo.confirmando() && !confirmarVuelta) {
      confirmarVuelta = setTimeout(() => {
        confirmarVuelta = null;
        void refrescarCupos(true, true).then(() => leerStatusline()).then(revisarCierre, silencio("cierre-cupo"));
      }, CONFIRMAR_VOLVIO_S * 1000);
      confirmarVuelta.unref();
    }
  } catch (e) {
    silencio("cierre-cupo")(e);
  }
}
/**
 * El cierre en cada chat (cierre-chats.ts): la tarjeta «Cupo bajo: cerré en este punto» y «Retomar solo cuando vuelva el cupo». Vive en
 * `cierre-chats.json`; al pasar la hora de vuelta (o al abrir Trama si ya pasó) el mensaje de retomar entra por la cola del chat.
 */
const ARCHIVO_CIERRE_CHATS = path.join(ESTADO, "cierre-chats.json");
/** Una marca por corte ya retomado: dos Trama con este mismo estado no mandan las dos. */
const TOMAS_CIERRE = path.join(ESTADO, "cierre-tomas");
/** Lleva el interruptor «Retomar solo» de cada chat, que lo elige la persona. */
const guardarCierreChats = textoConReintento((json) => escribirAtomico(ARCHIVO_CIERRE_CHATS, json), { fallo: silencio("cierre-chats") });
const ventanaDeCierre = (v: string) => (v === "5h" ? "five_hour" : v === "7d" ? "seven_day" : v);
function identidadParaCierre(sid: string, guardados: Awaited<ReturnType<typeof lider.lideresApp>>) {
  const g = guardados.find((l) => l.sid === sid);
  const seleccion = lider.seleccionDe(sid) ?? g;
  return {
    modelo: seleccion?.modelo ?? null,
    effort: seleccion?.effort || "medium",
    cuenta: (g ? g.cuenta : lider.cuentaDeProceso(sid)) ?? "claude",
  };
}
async function retomarPorCupo(sid: string, texto: string, sigueVigente: Parameters<DepsCierreChats["encolar"]>[2], enDisco: () => void) {
  await leerCola();
  const sel = identidadParaCierre(sid, await lider.lideresApp());
  if (saliendo || !sel.modelo || !sigueVigente(sel)) return;
  const { item } = lider.paraCola({ sid, texto, modelo: sel.modelo, effort: sel.effort });
  // Lo manda Trama, no la persona: va al chat como fila de sistema.
  cola.encolar(sid, { ...item, aviso: true, cupo: true, avisos: [] }, enDisco);
}
export const cierreChats = crearCierreChats({
  leer: () => {
    try {
      return readFileSync(ARCHIVO_CIERRE_CHATS, "utf8");
    } catch {
      return null;
    }
  },
  guardar: (json) => void guardarCierreChats(json).catch(() => {}),
  ahora: () => Math.floor(Date.now() / 1000),
  trabajando: () => lider.respondiendoSids(),
  modeloDe: (sid) => lider.seleccionDe(sid)?.modelo ?? null,
  cuentaDe: (sid) => lider.cuentaDeProceso(sid),
  identidadAlRetomar: async (sid) => identidadParaCierre(sid, await lider.lideresApp()),
  relevo: lider.archivoRelevo,
  retomarSolo: () => cierreGuardado().retomar_solo,
  volvio: (r, modelo, ventanas) => {
    const ahora = Math.floor(Date.now() / 1000);
    const uso = leerUsoClaude(PA_STATE, r.cuenta);
    return ventanas.length > 0 && ventanas.every((v) => volvioAntes(uso, { desde: v.desde, modelo, ventanas: [v] }, ahora));
  },
  toma: {
    tomar: (sid, desde) => tomarConPlazo(TOMAS_CIERRE, `${sid}-${desde}`),
    estado: (sid, desde) => estadoToma(TOMAS_CIERRE, `${sid}-${desde}`),
    confirmar: (sid, desde) => confirmarToma(TOMAS_CIERRE, `${sid}-${desde}`),
  },
  encolar: (sid, texto, sigueVigente, enDisco) => void retomarPorCupo(sid, texto, sigueVigente, enDisco).catch(silencio("cierre-chats")),
  avisar: (l) => enviar("lider:cierre", l),
  avisoChat: (sid, e) =>
    lider.emitir(sid, {
      tipo: "aviso",
      aviso: { clase: "limite", rechazado: false, ventana: ventanaDeCierre(e.ventana), hasta: e.vuelve, uso: (100 - e.restante) / 100, cierre: { suscripcion: e.proveedor, restante: e.restante } },
    }),
  avisoAgotado: (sid) => lider.emitir(sid, { tipo: "aviso", aviso: { clase: "nota", texto: textoT("main.cupoAgotoRetomas", { n: MAX_RETOMAS }), grave: true } }),
  poner: (ms, fn) => setTimeout(fn, ms).unref(),
  cancelar: (h) => clearTimeout(h as NodeJS.Timeout),
});
/** El `rate_limit_event` que rechazó el turno en curso de cada chat: dice la ventana y la hora exacta. */
const rechazos = new Map<string, RechazoVisto>();
/** Lo que un turno deja para el cierre: si el límite de Claude lo cortó, lo que no se contestó vuelve a salir cuando se renueve el cupo. */
function mirarRechazo(sid: string, e: Parameters<Parameters<typeof lider.alEvento>[0]>[1]) {
  const corte = e.tipo === "aviso" ? rechazoVisto(e.aviso) : null;
  if (corte) rechazos.set(sid, corte);
  if (e.tipo === "salio") rechazos.delete(sid);
  if (e.tipo !== "fin") return;
  const visto = rechazos.get(sid) ?? null;
  rechazos.delete(sid);
  if (e.error === null) return cierreChats.turnoBien(sid);
  const turno = lider.turnoDe(sid);
  const r = rechazoDeTurno({ error: e.error, limite: e.limite === true, visto, turno, horaSuelta: epochReset(e.error, process.env), ahoraMs: Date.now() });
  if (r) cierreChats.alRechazo(sid, r);
}
cierreCupo.alCierreCupo((e) => {
  try {
    cierreChats.alCierre(e);
  } catch (err) {
    silencio("cierre-chats")(err);
  }
});
cierreCupo.alVolverCupo((e, vigentes) => {
  try {
    cierreChats.alVolvio(e, vigentes);
  } catch (err) {
    silencio("cierre-chats")(err);
  }
});
let cierrePronto: NodeJS.Timeout | null = null;
/** Un `rate_limit_event`: el uso que trae lo anota el líder en disco; se relee al ratito (uno solo si llegan varios). */
function revisarCierrePronto() {
  if (cierrePronto) return;
  cierrePronto = setTimeout(() => {
    cierrePronto = null;
    void leerStatusline().then(revisarCierre, silencio("cierre-cupo"));
  }, 1000);
  cierrePronto.unref();
}

async function avisarSl() {
  // Un líder de la terminal que terminó su turno, o uno que cambió de manos: lo que esperaba en su cola puede salir.
  void leerCola().then(cola.revisar);
  const s = await leerStatusline();
  revisarCierre(s);
  marcarEspera(s);
  consumo.faltantes();
  pasos.faltantes();
  vigia.mirar(sesionesVistas());
  void subagentes.sincronizar(vivosDe(s)).catch(silencio("subagentes"));
  esperarReinicio(s);
  const ts = tsDelUso(s);
  const clave = sinTs(s);
  if (clave === ultimoSl && ts - ultimoTs < REFRESCO_TS_S) return;
  ultimoSl = clave;
  ultimoTs = ts;
  enviar("statusline:cambio", maquinas ? maquinas.statusline(s) : s);
}

function mirarSl() {
  if (mirandoSl) return;
  mirandoSl = true;
  let timer: NodeJS.Timeout | null = null;
  const avisar = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void avisarSl(), DEBOUNCE_MS);
  };
  // Los statusline (uso y caché) y las sesiones de Claude Code (un líder que abre o cierra).
  // Sin directorio no hay nada que mirar (y no se reintenta: sería polling); si el watcher cae, se rearma.
  for (const dir of [DIR, SESIONES]) mirarCarpeta(dir, avisar, { donde: "statusline", alRearmar: avisar });
  alCambiarCupos(avisar);
  // agy lee la sesión siempre del archivo del token (binario.ts): se mira al arrancar y cada minuto, por si el login es de recién.
  fijarAlmacenAgy();
  alSalir(programarSondeoAgy());
  // Los cupos de las demás suscripciones (reparto): se releen cada minuto desde acá, no desde la vista.
  setInterval(() => {
    fijarAlmacenAgy();
    if (hayClientes()) {
      sondeoDeFondo(async () => {
        const confirmado = await lider.confirmarUsoLleno();
        return (await lider.pedirUsoCuentas()) || confirmado;
      });
      avisar(); // el uso gratis de OpenCode lo anota el puente (otro proceso) en agotado.json: se relee acá
    } else {
      // Sin nadie mirando, el cierre por cupo igual vigila.
      void refrescarCupos(true, true).then(() => leerStatusline()).then(revisarCierre, silencio("cierre-cupo"));
      void lider.confirmarUsoLleno().catch(silencio("uso-lleno"));
    }
  }, 60_000).unref();
}

// Con workers de Claude y ningún chat de Claude hablando (lanzados por ssh, o por un chat de otro motor), nadie traía el cupo y `reparto`
// seguía viendo el de antes. No depende de las vistas.
// Unos segundos más de los 5 minutos: `pedirUsoCuentas` no repite antes de eso y la lectura de `pa` no tarda siempre lo mismo.
const USO_WORKERS_MS = 5 * 60_000 + 10_000;
const USO_RECIENTE_S = 10 * 60;

/** ¿Hay un worker de Claude corriendo, o que terminó hace menos de 10 minutos? El que espera en cola no gasta. */
function gastanClaude(hilos: readonly { modelo?: unknown; estado?: unknown; en_cola?: unknown; fin?: unknown; murio_en?: unknown }[], ahora: number): boolean {
  return hilos.some((h) => {
    if (typeof h.modelo === "string" && claseDeModelo(h.modelo) !== "claude") return false;
    if (h.en_cola === true) return false;
    if (h.estado === "trabajando" || h.estado === "colgado") return true;
    const fin = typeof h.fin === "number" ? h.fin : h.murio_en;
    return typeof fin === "number" && ahora - fin < USO_RECIENTE_S;
  });
}

async function usoPorWorkers(): Promise<void> {
  const l = await leerHilos();
  const hilos = "datos" in l ? (l.datos as { hilos?: unknown } | null)?.hilos : null;
  if (!Array.isArray(hilos) || !gastanClaude(hilos, Math.floor(Date.now() / 1000))) return;
  const [oficial, agregadas] = await Promise.all([lider.pedirUsoOficial(), lider.pedirUsoCuentas()]);
  if (oficial || agregadas) await refrescarCupos(true, true);
}

// --- Líderes -------------------------------------------------------------------

/**
 * El transcript del líder abierto: cada vista mira uno solo (el suyo), su directorio. Las vistas
 * son la ventana y cada cliente por red (`quien`): que el celular abra otro líder no le saca el suyo a la PC.
 */
const mirandoT = new Map<string, { sid: string; w: Mirada }>();
/** El último sid que pidió cada vista: si cambió de líder mientras se buscaba el transcript, gana el último. */
const pedidoT = new Map<string, string | null>();
/** El aviso pendiente de cada transcript: dos vistas en el mismo líder reciben uno solo. */
const avisoT = new Map<string, NodeJS.Timeout>();

async function mirarTranscript(vista: string, sid: string | null) {
  // Sin sid, nunca se sale antes de anotar el pedido: si no, uno en vuelo (buscando el transcript) de un cliente que ya se fue armaba el watcher igual.
  if (sid && mirandoT.get(vista)?.sid === sid) return;
  pedidoT.set(vista, sid);
  mirandoT.get(vista)?.w.cerrar();
  mirandoT.delete(vista);
  if (!sid) return void pedidoT.delete(vista);
  const dir = path.dirname((await lider.transcriptDe(sid)) ?? lider.transcriptPorDefecto(sid));
  if (pedidoT.get(vista) !== sid) return;
  // Otra llamada con el mismo sid pudo haber armado el suyo mientras tanto.
  mirandoT.get(vista)?.w.cerrar();
  mirandoT.delete(vista);
  const archivo = `${sid}.jsonl`;
  const avisar = () => {
    clearTimeout(avisoT.get(sid));
    avisoT.set(
      sid,
      setTimeout(() => {
        avisoT.delete(sid);
        enviar("lider:transcript", sid);
      }, DEBOUNCE_MS),
    );
  };
  // Sin directorio todavía (`null`): el primer turno lo crea y el `fin` del stream ya avisa. Si el watcher cae, se rearma.
  const w = mirarCarpeta(
    dir,
    (_t, nombre) => {
      if (!nombre || nombre === archivo) avisar();
    },
    { donde: "transcript", alRearmar: avisar },
  );
  if (w) mirandoT.set(vista, { sid, w });
}

/**
 * Salir de verdad (Ctrl+Q; cerrar la ventana sólo la esconde, ver main.ts).
 * Si hay líderes respondiendo y no es `forzar`, no sale: devuelve cuántos son
 * y la barra pide confirmación en línea (otro Ctrl+Q corta y sale). Los
 * ociosos se cierran solos (stdin cerrado). Con 0, quien llama sale del proceso
 * (ipc.ts: `app.quit`); `alIrse` va antes de cerrar a los líderes (esconder la ventana).
 */
let saliendo = false;
export async function salir(forzar: boolean, alIrse: () => void = () => {}): Promise<number> {
  const n = lider.ocupados();
  if (n > 0 && !forzar) return n;
  saliendo = true;
  alIrse();
  await lider.cerrarTodos(forzar);
  return 0;
}

/**
 * "Cerrar y parar todo": lo de `salir` más parar los workers de `pa` vivos que cuelgan de los líderes de trama (los de ahora y los que
 * lideres.json recuerda), cada uno por su id con `pa --parar`: nunca por patrón ni a un proceso que trama no conozca. Los workers van
 * primero (el `pa --esperar` de un líder moriría con él y nadie cobraría el resultado) y después se cierran los líderes. A diferencia de
 * `salir`, no marca que el proceso se va: en el motor, que sigue vivo, el próximo cierre de verdad tiene que poder esperar a los líderes.
 * Con líderes respondiendo y sin `forzar` no hace nada y devuelve cuántos son.
 */
export async function pararTodo(
  forzar: boolean,
  alIrse: () => void = () => {},
  o: { hilos?: () => ReturnType<typeof hilosAhora>; pararWorker?: (x: { id: string }) => Promise<void> } = {},
): Promise<number> {
  const n = lider.ocupados();
  if (n > 0 && !forzar) return n;
  alIrse();
  const sids = new Set([...lider.conProceso(), ...(await lider.lideresApp()).map((g) => g.sid)]);
  const ids = workersVivosDe((o.hilos ?? hilosAhora)(), sids);
  const frenar = o.pararWorker ?? parar;
  let fallaron = 0;
  await Promise.all(
    ids.map((id) =>
      frenar({ id }).catch((e) => {
        fallaron++;
        log.escribir("aviso", "salida", `no se pudo parar al worker ${id}: ${String((e as Error)?.message ?? e).slice(0, 200)}`);
      }),
    ),
  );
  log.escribir("info", "salida", `parar todo: ${ids.length - fallaron} de ${ids.length} worker(s) parados, ${lider.vivos()} líder(es) a cerrar`);
  // Pidió parar todo: los líderes no quedan `dormido`, así que `reanudarDormidos` no los relanza al próximo arranque.
  await lider.cerrarTodos(forzar, undefined, false);
  return 0;
}
const hilosAhora = () => ultimosHilos;

/**
 * Un quit que no pasó por Ctrl+Q (p. ej. la sesión que se cierra): espera a los que responden, pero
 * nunca más de `TOPE_SALIDA_MS` (10 s): el 13/10 un cierre de sesión esperó a un líder 120 s y systemd
 * mató a trama con SIGKILL. El estado (`volver.json`) ya se guardó en el `before-quit` de main.ts; lo que
 * no cerró a tiempo se corta (su conversación sigue en disco) y queda en el log (`cerrarTodos`).
 * `null`: no hay a quién esperar, se sale ya. Si no, quien sale frena el quit, espera esto y sale.
 */
export function esperarSalida(alIrse: () => void = () => {}): Promise<unknown> | null {
  if (saliendo || lider.vivos() === 0) return null;
  saliendo = true;
  alIrse();
  return lider.cerrarTodos(false);
}
/** El tope de `cerrarTodos` (lider.ts): quien sale agrega su red de última instancia encima. */
export const TOPE_SALIDA_MS = lider.TOPE_SALIDA_MS;

/** Lo encolado se descarta sólo cuando el cierre del líder terminó bien. */
export async function cerrarLiderConCola(sid: string, motivo: unknown, d: { cerrar: typeof lider.cerrar; vaciar: (sid: string) => void }): Promise<void> {
  await d.cerrar(sid, motivo);
  d.vaciar(sid);
}

// --- Workers en otra máquina ----------------------------------------------------
// El cableado entre motores (docs/diseno/workers-en-otra-maquina.md, §1, §2 y §5). Como destino: autentica al par y pasa sus pedidos
// a workers-remotos.ts. Como origen: anota cada encargo antes de mandarlo, lo reintenta, importa la bandeja, acusa y entrega.
// Apagado salvo `TRAMA_WORKERS_REMOTOS=1`: sin la variable no se arma nada (ni canal, ni conexiones, ni relojes).

export type DepsWorkers = {
  env: Env;
  /** Quién es esta máquina y de quién es cada IP (`tailnet()`). */
  red: { yo(): Promise<Yo | null>; quien(ip: string): Promise<Nodo | null> };
  /** ¿Es un líder de este motor? Sólo ellos encargan a otra máquina. */
  esLider(sid: string): Promise<boolean>;
  avisos: { importar(maquina: string, bandeja: readonly AvisoRemoto[]): Promise<string[]>; entregar(): void };
  /** Para probar: el `pa`, el cliente de cada máquina y cuánto se la espera. */
  pa?: OpcionesPedidos["pa"];
  cliente?: (o: OpcionesMaquina) => ClienteMaquina;
  esperaMs?: number;
};

/** Cada cuánto se consulta la otra máquina con algo pendiente, y se revisan los pedidos recibidos. */
const CONSULTAR_MS = 15_000;
const REVISAR_PEDIDOS_MS = 60_000;
/** Lo cerrado se recuerda este tiempo (repetir el pedido no lo manda de nuevo). */
const GUARDAR_ENCARGOS_MS = 14 * 24 * 3600_000;
const ID_ENCARGO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const FINALES: ReadonlySet<string> = new Set(["terminado", "rechazado", "cancelado", "cortado"]);
/** Con esto la otra máquina no lo va a aceptar nunca: no se reintenta. */
const SIN_VUELTA: ReadonlySet<string> = new Set(["invalido", "proyecto-desconocido", "pedido-distinto", "no-es-tuyo", "revocado"]);

/** `jefe_ahora`: el chat limpio en que siguió el que lo encargó (chat-limpio.ts); el pedido no cambia, que es lo que la otra máquina comprueba. */
type Anotado = Omit<Encargo, "pedido" | "proyecto" | "jefe_id"> & { pedido: PedidoRemoto; cerrado: boolean; jefe_ahora?: string };
type RespuestaWorkers<T> = { ok: true; valor: T } | { ok: false; motivo: MotivoWorkers };

/** Una sola corrida de `f` a la vez; lo que se pide mientras tanto hace una más al terminar. */
function deAUna(f: () => Promise<void>): () => Promise<void> {
  let corriendo: Promise<void> | null = null;
  let otra = false;
  return () => {
    if (corriendo) return ((otra = true), corriendo);
    return (corriendo = (async () => {
      try {
        do {
          otra = false;
          await f().catch(silencio("workers"));
        } while (otra);
      } finally {
        corriendo = null;
      }
    })());
  };
}

export function cablearWorkers(d: DepsWorkers) {
  if (!workersRemotosActivos(d.env)) return null;
  const propio = estadoHilos(d.env);
  const config = () => leerMaquinas(path.join(propio, "maquinas.json"));
  const miSaludo = (): Saludo => {
    const c = config();
    return { version: 1, protocolo: PROTOCOLO, huella: HUELLA, maquina: "error" in c ? SOLA.esta : c.esta };
  };
  let cerrado = false;

  // --- Destino: lo que encargan otras máquinas -----------------------------------
  // El destino protege el juego: el `pa` de cada encargo lo hereda.
  const pedidos = pedidosRemotos({ env: { ...d.env, [ENV_PROTEGER_JUEGO]: "1" }, ...(d.pa ? { pa: d.pa } : {}) });

  async function deOtraMaquina(ip: string | undefined, x: unknown): Promise<RespuestaWorkers<unknown>> {
    const c = config();
    const [yo, nodo] = await Promise.all([d.red.yo(), ip ? d.red.quien(ip) : null]);
    const par = "error" in c ? null : esParAutorizado(yo, nodo, c, { capacidadActiva: true });
    if (!par) return { ok: false, motivo: "no-autorizado" };
    const o = (x ?? {}) as { op?: unknown; saludo?: unknown; pedido?: unknown; claves?: unknown };
    if (compatible(o.saludo) !== "si") return { ok: false, motivo: "incompatible" };
    if (o.op === "lanzar") return pedidos.lanzar(par, o.pedido);
    if (o.op === "consultar" && typeof o.pedido === "string") return pedidos.consultar(par, o.pedido);
    if (o.op === "bandeja") return pedidos.bandeja(par);
    if (o.op === "acusar" && Array.isArray(o.claves)) return pedidos.acusar(par, o.claves.filter((k): k is string => typeof k === "string"));
    return { ok: false, motivo: "invalido" };
  }

  const revisar = deAUna(() => pedidos.revisar());
  const revocados = path.join(propio, REVOCADOS_ARCHIVO);
  const alRevocar = () => void revisar();
  watchFile(revocados, { interval: 1000, persistent: false }, alRevocar);
  const relojRevisar = setInterval(alRevocar, REVISAR_PEDIDOS_MS);
  relojRevisar.unref();

  // --- Origen: lo que esta máquina le encarga a otras ----------------------------
  const archivo = path.join(propio, "workers-encargos.json");
  const anotados = new Map<string, Anotado>();
  const claveDe = (maquina: string, pedido: string) => `${maquina}\n${pedido}`;
  try {
    const j = JSON.parse(readFileSync(archivo, "utf8")) as { version?: unknown; encargos?: Anotado[] };
    if (j?.version === 1) for (const e of j.encargos ?? []) anotados.set(claveDe(e.maquina, e.pedido.id), e);
  } catch {
    // Sin archivo, o roto: no hay nada anotado.
  }
  const guardar = () => {
    for (const [k, e] of anotados) if (e.cerrado && Date.now() - e.actualizado > GUARDAR_ENCARGOS_MS) anotados.delete(k);
    return escribirAtomico(archivo, JSON.stringify({ version: 1, encargos: [...anotados.values()] }));
  };
  const pendientes = () => [...anotados.values()].filter((e) => !e.cerrado);
  /** El líder al que hoy le corresponde: el que lo encargó, o el chat limpio en que siguió. A la otra máquina se le dice siempre el primero. */
  const jefeDe = (e: Anotado) => e.jefe_ahora ?? e.pedido.jefe.sid;
  const vista = (e: Anotado): Encargo => ({
    maquina: e.maquina,
    pedido: e.pedido.id,
    proyecto: e.pedido.proyecto,
    jefe_id: jefeDe(e),
    corrida: e.corrida,
    estado: e.estado,
    actualizado: e.actualizado,
  });

  /** Las máquinas a las que se les puede encargar: las de `maquinas.json` que no son sólo para prender. */
  const destino = (id: string): Maquina | undefined => {
    const c = config();
    return "error" in c ? undefined : c.maquinas.find((m) => m.id === id && !m.prender && m.url.startsWith("http:"));
  };
  type Conexion = { url: string; c: ClienteMaquina; esperan: (() => void)[] };
  const conexiones = new Map<string, Conexion>();
  const usable = (e: EstadoMaquina) => e.fase === "conectada" && e.acceso === "si";
  function desconectar(id: string) {
    const x = conexiones.get(id);
    conexiones.delete(id);
    x?.c.cerrar();
  }
  function conectar(m: Maquina): Conexion {
    const previa = conexiones.get(m.id);
    if (previa?.url === m.url) return previa;
    if (previa) desconectar(m.id);
    const u = new URL(m.url);
    const x: Conexion = { url: m.url, c: null as unknown as ClienteMaquina, esperan: [] };
    let antes = false;
    x.c = (d.cliente ?? armarClienteMaquina)({
      ip: u.hostname.replace(/^\[|\]$/g, ""),
      puerto: Number(u.port) || 80,
      host: u.hostname,
      alEvento: () => {},
      alCambiar(e) {
        const ahora = usable(e);
        if (e.fase === "caida" || e.saludo) for (const f of x.esperan.splice(0)) f();
        // Al reconectar se consulta enseguida.
        if (ahora && !antes) void vuelta();
        antes = ahora;
      },
      alResincronizar: () => void vuelta(),
    });
    conexiones.set(m.id, x);
    return x;
  }
  /** Espera (con tope) a saber si la máquina contesta. */
  const saludada = (x: Conexion) =>
    new Promise<void>((ok) => {
      const e = x.c.estado();
      if (e.fase === "caida" || e.saludo) return ok();
      const t = setTimeout(ok, d.esperaMs ?? 8000);
      x.esperan.push(() => (clearTimeout(t), ok()));
    });
  const pedir = <T>(x: Conexion, op: Record<string, unknown>) => x.c.pedir(CANAL_WORKERS, [{ ...op, saludo: miSaludo() }]) as Promise<RespuestaWorkers<T>>;

  function anotar(e: Anotado, r: Recibo) {
    e.corrida = r.corrida;
    e.estado = r.estado;
    e.actualizado = Date.now();
  }
  /** Los que se están mandando: no los toca otra vuelta. */
  const enviando = new Set<Anotado>();
  /** Manda (o reintenta, con la misma clave) un encargo sin recibo. `null`: no se sabe si llegó. */
  async function despachar(x: Conexion, e: Anotado): Promise<Respuesta<Recibo> | RespuestaWorkers<Recibo> | null> {
    if (enviando.has(e) || !usable(x.c.estado())) return null;
    enviando.add(e);
    try {
      const r = await pedir<Recibo>(x, { op: "lanzar", pedido: e.pedido });
      if (r.ok) anotar(e, r.valor);
      return r;
    } catch (err) {
      silencio("workers")(err);
      return null;
    } finally {
      enviando.delete(e);
    }
  }

  /** La otra máquina no lo va a lanzar: se le dice al líder una vez y recién después se cierra. */
  async function rechazado(e: Anotado, motivo: string) {
    const clave = `${e.pedido.id}:rechazado`;
    const claves = await d.avisos.importar(e.maquina, [
      { clave, tipo: "rechazado", corrida: e.pedido.id, pedido: e.pedido.id, proyecto: e.pedido.proyecto, jefe_id: jefeDe(e), rc: null, resultado: "", falta: "", motivo, ts: Date.now() },
    ]);
    if (!claves.length) return;
    Object.assign(e, { estado: "rechazado", cerrado: true, actualizado: Date.now() });
    d.avisos.entregar();
  }

  async function ponerAlDia(maquina: string, x: Conexion) {
    const suyos = () => pendientes().filter((e) => e.maquina === maquina && !enviando.has(e));
    for (const e of suyos()) {
      if (!e.corrida) {
        const r = await despachar(x, e);
        if (r && !r.ok && SIN_VUELTA.has(r.motivo)) await rechazado(e, r.motivo);
      } else {
        const r = await pedir<Recibo>(x, { op: "consultar", pedido: e.pedido.id });
        if (r.ok) anotar(e, r.valor);
        // Otra autorización (se reautorizó el par): la bandeja anterior no se entrega.
        else if (r.motivo === "no-existe") Object.assign(e, { estado: "cancelado", cerrado: true, actualizado: Date.now() });
      }
    }
    // Se mira qué terminó antes de leer la bandeja: así su aviso final ya está en ella.
    const finales = suyos().filter((e) => FINALES.has(e.estado));
    const b = await pedir<AvisoRemoto[]>(x, { op: "bandeja" });
    if (!b.ok) return;
    // Sólo lo de un encargo anotado acá y para el líder que lo encargó: la otra máquina no elige a quién le habla.
    const mios = b.valor.flatMap((a) => {
      const e = anotados.get(claveDe(maquina, a?.pedido));
      return e && e.pedido.jefe.sid === a.jefe_id ? [{ ...a, jefe_id: jefeDe(e) }] : [];
    });
    // En este orden: importar (queda en disco), acusar y recién entonces entregar.
    const claves = mios.length ? await d.avisos.importar(maquina, mios) : [];
    const acusado = !claves.length || (await pedir<number>(x, { op: "acusar", claves })).ok;
    d.avisos.entregar();
    if (!acusado) return;
    const recibidas = new Set(claves);
    for (const e of finales) if (!mios.some((a) => a.pedido === e.pedido.id && !recibidas.has(a.clave))) e.cerrado = true;
  }

  let relojConsultar: NodeJS.Timeout | null = null;
  /** Con algo pendiente hay reloj y conexión; sin nada, ni una cosa ni la otra. */
  function vigilar() {
    const quedan = new Set(pendientes().map((e) => e.maquina));
    for (const id of [...conexiones.keys()]) if (!quedan.has(id)) desconectar(id);
    if (quedan.size && !relojConsultar && !cerrado) {
      relojConsultar = setInterval(() => void vuelta(), CONSULTAR_MS);
      relojConsultar.unref();
    } else if (!quedan.size && relojConsultar) {
      clearInterval(relojConsultar);
      relojConsultar = null;
    }
  }
  const vuelta: () => Promise<void> = deAUna(async () => {
    if (cerrado) return;
    for (const maquina of new Set(pendientes().map((e) => e.maquina))) {
      const m = destino(maquina);
      if (!m) continue;
      const x = conectar(m);
      await saludada(x);
      if (cerrado || !usable(x.c.estado())) continue;
      const antes = JSON.stringify([...anotados.values()]);
      await ponerAlDia(maquina, x).catch(silencio("workers"));
      if (JSON.stringify([...anotados.values()]) !== antes) await guardar();
    }
    vigilar();
  });

  async function enviar(maquina: string, crudo: unknown): Promise<RespuestaWorkers<Encargo>> {
    const m = destino(maquina);
    if (!m) return { ok: false, motivo: "maquina-desconocida" };
    const p = (crudo ?? {}) as Partial<PedidoRemoto>;
    const id = p.id === undefined ? randomUUID() : p.id;
    const sid = p.jefe?.sid;
    if (typeof id !== "string" || !ID_ENCARGO.test(id) || typeof p.proyecto !== "string" || typeof p.tarea !== "string" || typeof sid !== "string")
      return { ok: false, motivo: "invalido" };
    if (!(await d.esLider(sid))) return { ok: false, motivo: "no-es-lider" };
    const seguir = typeof p.seguir === "string" ? p.seguir.replace(`${maquina}:`, "") : undefined;
    // Seguir una corrida heredada de otro chat: la otra máquina sólo se la deja seguir a quien la encargó.
    const original = seguir ? [...anotados.values()].find((e) => e.maquina === maquina && e.corrida === seguir && jefeDe(e) === sid) : undefined;
    const firma = original?.pedido.jefe.sid ?? sid;
    const pedido: PedidoRemoto = {
      id,
      proyecto: p.proyecto,
      tarea: p.tarea,
      jefe: { sid: firma, nombre: typeof p.jefe?.nombre === "string" ? p.jefe.nombre : "" },
      ...(p.modelo ? { modelo: p.modelo } : {}),
      ...(p.effort ? { effort: p.effort } : {}),
      ...(p.leer ? { leer: true } : {}),
      ...(seguir ? { seguir } : {}),
    };
    const igual = (x: PedidoRemoto) => JSON.stringify({ ...x, jefe: x.jefe.sid });
    const clave = claveDe(maquina, id);
    const previo = anotados.get(clave);
    if (previo && igual(previo.pedido) !== igual(pedido)) return { ok: false, motivo: "pedido-distinto" };
    if (previo && (previo.cerrado || previo.corrida)) return { ok: true, valor: vista(previo) };
    const e: Anotado = previo ?? { maquina, pedido, ...(firma === sid ? {} : { jefe_ahora: sid }), corrida: "", estado: "confirmacion-pendiente", actualizado: Date.now(), cerrado: false };
    anotados.set(clave, e);
    enviando.add(e);
    let x: Conexion;
    try {
      // Se anota antes de mandar: si se pierde la respuesta, se reintenta con la misma clave.
      await guardar();
      x = conectar(m);
      await saludada(x);
    } finally {
      enviando.delete(e);
    }
    const s = x.c.estado();
    const r = s.fase === "conectada" && s.saludo && s.acceso !== "si" ? ({ ok: false, motivo: "incompatible" } as const) : await despachar(x, e);
    if (r && !r.ok) {
      // Rechazado al primer intento: la respuesta es para quien lo pidió y no queda nada pendiente.
      if (!previo) anotados.delete(clave);
      await guardar();
      vigilar();
      return { ok: false, motivo: r.motivo };
    }
    await guardar();
    vigilar();
    return { ok: true, valor: vista(e) };
  }

  /** Lo que se le pide a este motor por su socket local (la herramienta MCP y el traspaso). */
  async function local(x: unknown): Promise<RespuestaWorkers<Encargo | Encargo[]>> {
    const o = (x ?? {}) as { op?: unknown; maquina?: unknown; pedido?: unknown; jefe?: unknown };
    if (o.op === "enviar" && typeof o.maquina === "string") return enviar(o.maquina, o.pedido);
    if (o.op === "encargos") return { ok: true, valor: [...anotados.values()].filter((e) => !o.jefe || jefeDe(e) === o.jefe).map(vista) };
    if (o.op === "estado" && typeof o.maquina === "string" && typeof o.pedido === "string") {
      const clave = claveDe(o.maquina, o.pedido);
      if (anotados.get(clave)?.cerrado === false) await vuelta();
      const e = anotados.get(clave);
      return e ? { ok: true, valor: vista(e) } : { ok: false, motivo: "no-existe" };
    }
    return { ok: false, motivo: "invalido" };
  }

  /** De quién es hoy una corrida de otra máquina (`laptop:<id>`); `null`: no se encargó desde acá. */
  function jefeDeCorrida(id: string): string | null {
    const e = [...anotados.values()].find((x) => x.corrida && id === `${x.maquina}:${x.corrida}`);
    return e ? jefeDe(e) : null;
  }

  /** Los que un líder tiene sin terminar en otras máquinas, como los nombra el mensaje del chat limpio. */
  const abiertosDe = (sid: string): WorkerLimpio[] =>
    pendientes()
      .filter((e) => jefeDe(e) === sid && !FINALES.has(e.estado))
      .map((e) => ({ id: e.corrida ? `${e.maquina}:${e.corrida}` : e.pedido.id, proyecto: e.pedido.proyecto, titulo: tareaCorta(e.pedido.tarea), estado: `${e.estado}, en ${e.maquina}` }));

  /** El chat `de` siguió en `a` (chat-limpio.ts): lo que encargó a otras máquinas es de ése. */
  async function mover(de: string, a: string): Promise<void> {
    const suyos = [...anotados.values()].filter((e) => jefeDe(e) === de);
    if (!suyos.length) return;
    for (const e of suyos) {
      if (e.pedido.jefe.sid === a) delete e.jefe_ahora;
      else e.jefe_ahora = a;
    }
    await guardar();
  }

  function cerrar() {
    cerrado = true;
    unwatchFile(revocados, alRevocar);
    clearInterval(relojRevisar);
    if (relojConsultar) clearInterval(relojConsultar);
    relojConsultar = null;
    for (const id of [...conexiones.keys()]) desconectar(id);
  }

  // Al arrancar: lo que quedó de antes, en las dos puntas.
  void revisar();
  void vuelta();

  return { deOtraMaquina, local, vuelta, revisar, mover, jefeDeCorrida, abiertosDe, cerrar };
}

/** El cableado armado de este motor; `null` con la capacidad apagada. Lo usan `llamarRemoto` y `llamarLocal`. */
let cableadoWorkers: ReturnType<typeof cablearWorkers> = null;
export function ponerCableadoWorkers(w: typeof cableadoWorkers) {
  cableadoWorkers = w;
}

// --- Armado ---------------------------------------------------------------------

/** El emisor de la lista de hilos (lo juntado de las otras máquinas y lo propio): lo usan armarMaquinas y armarNucleo. */
const hilosEmisor = crearEmisor();

/** Arma las otras máquinas de `maquinas.json` (y la PC que se prende). Sin el archivo, o sin otras, no arma nada: todo es como siempre. */
function armarMaquinas() {
  const cfg = leerMaquinas(ARCHIVO_MAQUINAS);
  if ("error" in cfg) {
    log.escribir("error", "maquinas", cfg.error);
    return;
  }
  for (const m of cfg.malas) log.escribir("error", "maquinas", m);
  esta = { id: cfg.esta, nombre: identidadDe(cfg).nombre, ...(cfg.color ? { color: cfg.color } : {}) };
  // Una máquina con `prender` es sólo para prenderla: nunca se conecta a su motor (la otra máquina no manda en la PC).
  const prendible = cfg.maquinas.find((m) => m.prender);
  if (prendible) pc = crearPc({ maquina: prendible, alCambio: (e) => enviar("pc:cambio", e) });
  const conMotor = cfg.maquinas.filter((m) => !m.prender);
  nombresChats.conMaquinas(conMotor.length ? { esta: cfg.esta, ids: conMotor.map((m) => m.id), mandar: (m) => maquinas?.mandarFijados(m) } : null);
  maquinas = crearMaquinas({
    config: { ...cfg, maquinas: conMotor },
    fijados: nombresChats,
    // En el estado de Trama, que no está en la zona que ve otra máquina (`~/.cache` sí).
    dirImagenes: path.join(estadoHilos(), "imagenes-remotas"),
    // Todo lo que nace de allá sale `junto`: a otro motor no vuelve (si no, ida y vuelta sin fin entre las dos).
    alEvento: enviarJunto,
    alEstado: avisarMaquinas,
    // Un chat de allá que sigue en otro: allá se releva lo fijado; acá, lo que todavía no se le mandó.
    alSeguir: (de, a) => void nombresChats.relevarAnclado(de, a).catch(silencio("nombres")),
    alCambio(que) {
      const m = maquinas!;
      if (que === "hilos") {
        const l = m.ultimaHilos();
        if (l) enviarJunto("hilos:cambio", hilosEmisor.siguiente(m.hilos(l)));
      } else if (que === "statusline") {
        const s = m.ultimo("sl");
        if (s) enviarJunto("statusline:cambio", m.statusline(s));
      } else if (que === "compactando") {
        const c = m.ultimo("comp");
        if (c) enviarJunto("compactando:cambio", m.compactando(c));
      } else if (que === "tablero") enviarJunto("tablero:cambio", null);
    },
  });
}

/** Lo guardado en `maquinas.json` se aplica ya, sin reiniciar Trama: se cierra lo armado y se arma de nuevo desde el archivo. */
export function recargarMaquinas() {
  maquinas?.cerrar();
  maquinas = null;
  pc?.cerrar();
  pc = null;
  armarMaquinas();
  avisarMaquinas();
}

// --- Memoria buscable (docs/diseno/memoria-buscable.md, pedazo 6) ----------------
// Apagada por defecto: sin `activada: true` en memoria.json no hay indexador, ni base, ni embebedor, ni relojes.

/** Prefijo de consulta que pide cada modelo. */
const MODELOS_EMBED: Record<ModeloMemoria, { nombre: string; dims: number; prefijo: string }> = {
  "embeddinggemma-300m": { nombre: "embeddinggemma", dims: 512, prefijo: "task: search result | query: " },
  "multilingual-e5-small": { nombre: "multilingual-e5-small", dims: 384, prefijo: "query: " },
};

type Memoria = {
  cfg: ConfigMemoria;
  rutaDb: string;
  servicio: ServicioMemoria;
  cliente: ReturnType<typeof crearClienteEmbed>;
};
let memoria: Memoria | null = null;
/** Estado visto de cada worker, para saber cuál acaba de cerrar. */
let workersVistos = new Map<string, { vivo: boolean; estado: unknown }>();

/** El JSON de memoria.json tal cual (lo que no está en `ConfigMemoria`: `url`, `binario`, `archivoModelo`). */
function memoriaCruda(): Record<string, unknown> {
  try {
    const j = JSON.parse(readFileSync(rutaConfigMemoria(), "utf8")) as unknown;
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Los señuelos y rutas que mira el vigía de secretos (`/etc/vigia-secretos/rutas`), como expresiones. Sin archivo: ninguno extra. */
function patronesVigia(home: string): RegExp[] {
  let texto = "";
  try {
    texto = readFileSync("/etc/vigia-secretos/rutas", "utf8");
  } catch {
    return [];
  }
  return texto
    .split("\n")
    .map((l) => l.split("#")[0].trim())
    .filter((l) => l && !l.startsWith("permitir:"))
    .map((l) => l.replace(/^senuelo:\s*/, "").replace(/^~/, home).replace(/\/+$/, ""))
    .map((p) => new RegExp(`^${p.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}(/.*)?$`));
}

/** Saca los secretos de un `.jsonl` campo por campo: un hash en el detalle no se lleva puesto el item entero. */
function redactarJsonl(texto: string): string {
  const limpiar = (v: unknown): unknown =>
    typeof v === "string" ? redactar(v).texto : Array.isArray(v) ? v.map(limpiar) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, limpiar(x)])) : v;
  return texto
    .split("\n")
    .map((l) => {
      try {
        return JSON.stringify(limpiar(JSON.parse(l)));
      } catch {
        return redactar(l).texto;
      }
    })
    .join("\n");
}

/** El disco que ve el indexador: nada vedado se lista ni se abre, y todo lo leído sale sin secretos (pedazo 2). */
function discoMemoria(cfg: ConfigMemoria, home: string) {
  const vedadas = patronesVigia(home);
  const vedada = (r: string) => vedadas.some((p) => p.test(r));
  const raices = [cfg.hilosDir, cfg.memoriaDir, cfg.tableroDir, ...cfg.raices, ...cfg.carpetasExtra];
  return {
    listar: (d: string) => (vedada(d) ? null : fsReal.listar(d)),
    stat: fsReal.stat,
    leer: (r: string) => {
      if (vedada(r)) return null;
      const v = admitir(r, { raices, home });
      const crudo = v.ok ? fsReal.leer(v.ruta) : null;
      return crudo === null ? null : r.endsWith(".jsonl") ? redactarJsonl(crudo) : redactar(crudo).texto;
    },
  };
}

function armarMemoria() {
  const cfg = leerConfigMemoria({});
  if (!cfg.activada) return;
  const home = homeDe(process.env, plataformaActual());
  const modelo = MODELOS_EMBED[cfg.modelo];
  const extra = memoriaCruda();
  const texto = (v: unknown) => (typeof v === "string" ? v : "");
  const cliente = crearClienteEmbed(
    {
      url: texto(extra.url).replace(/\/+$/, ""),
      modelo: modelo.nombre,
      dims: modelo.dims,
      binario: texto(extra.binario) || resolverBinario("llama-server", "TRAMA_LLAMA_SERVER", process.env, home),
      archivoModelo: texto(extra.archivoModelo),
      hilos: os.cpus().length >= 12 ? 4 : 2,
      inactividadMs: cfg.apagarTrasMin * 60_000,
    },
    depsEmbedDeVerdad(),
  );
  const comandos = comandosGpu(process.env, home);
  const ejecutar = (bin: string, args: string[], o: { timeout: number }) =>
    new Promise<string>((ok, mal) => execFile(bin, args, { ...o, windowsHide: true }, (e, salida) => (e ? mal(e) : ok(String(salida)))));
  const rutaDb = indiceMemoria();
  const servicio = crearServicioMemoria({
    cfg,
    rutaDb,
    modeloId: cfg.modelo,
    dims: modelo.dims,
    deps: {
      embeber: (t) => cliente.embeber(t),
      // Windows no tiene política de juego: indexa igual, siempre en CPU (la guardia GPU ni mira).
      juego: async () =>
        process.platform === "win32" ? "no" : ((await ejecutar(comandos.tope, ["--json"], { timeout: 10_000 }).then(estadoJuego, () => null)) ?? "desconocido"),
      gpu: (lote) => evaluarGuardiaGpu({ plataforma: process.platform, lote, comandos, ejecutar }),
      reloj: {
        poner: (ms, fn) => {
          const t = setTimeout(fn, ms);
          t.unref();
          return () => clearTimeout(t);
        },
        ahora: () => Date.now(),
      },
      fs: discoMemoria(cfg, home),
    },
  });
  memoria = { cfg, rutaDb, servicio, cliente };
  servicio.iniciar();
}

function cerrarMemoria(): Promise<void> {
  const m = memoria;
  memoria = null;
  if (!m) return Promise.resolve();
  const detenido = m.servicio.detener();
  void m.cliente.cerrar();
  return detenido;
}

/** Con cada lista de hilos: el worker que cerró (o se integró) hace pasar los `.md` de su proyecto y los `.hilo`. */
export function memoriaAlCerrar(hilos: readonly { id?: unknown; estado?: unknown; en_cola?: unknown; proyecto?: unknown }[]) {
  const antes = workersVistos;
  workersVistos = new Map();
  for (const h of hilos) {
    if (typeof h.id !== "string") continue;
    const ahora = { vivo: vivoEnPa(h), estado: h.estado };
    workersVistos.set(h.id, ahora);
    const previo = antes.get(h.id);
    if (!memoria || !previo || !((previo.vivo && !ahora.vivo) || (previo.estado !== "integrado" && h.estado === "integrado"))) continue;
    memoria.servicio.encolar("hilo");
    if (typeof h.proyecto === "string") memoria.servicio.encolarProyecto(h.proyecto);
  }
}

async function buscarEnMemoria(x: unknown): Promise<RespuestaBusqueda> {
  const q = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const m = memoria;
  const nada = { activa: !!m, modo: "palabras" as const, resultados: [], sin_respuesta: [] };
  const consulta = typeof q.consulta === "string" ? q.consulta.trim().slice(0, 2000) : "";
  if (!m || !consulta || !existsSync(m.rutaDb)) return nada;
  const fuentes = Array.isArray(q.fuentes) ? q.fuentes.filter((f): f is FuenteMemoria => ["hilo", "memoria", "tablero", "doc"].includes(f)) : [];
  const almacen = AlmacenMemoria.abrirLectura(m.rutaDb);
  try {
    // Vectores de otro modelo (recién cambiado, sin re-embeber): sólo palabras.
    const mismo = almacen.meta().modelo_id === m.cfg.modelo;
    const r = await buscarHibrido(almacen, consulta, {
      filtros: {
        ...(fuentes.length ? { fuentes } : {}),
        ...(typeof q.proyecto === "string" && q.proyecto ? { proyecto: q.proyecto } : {}),
        ...(typeof q.desde === "number" ? { desde: q.desde } : {}),
      },
      limite: Math.min(25, Math.max(1, Math.floor(Number(q.limite) || 8))),
      ...(mismo
        ? {
            embedder: async (c: string) => {
              const v = await m.cliente.embeber([c], MODELOS_EMBED[m.cfg.modelo].prefijo);
              return v.ok ? v.vectores[0] : null;
            },
          }
        : {}),
    });
    return { activa: true, modo: r.modo, resultados: r.resultados.map((h) => ({ ...h, maquina: esta.id })), sin_respuesta: [] };
  } finally {
    almacen.cerrar();
  }
}

function manejarMemoria() {
  // Reindexar y guardar la config cierran y rearman el indexador: de a uno.
  let turno: Promise<unknown> = Promise.resolve();
  const enTurno = <T>(f: () => Promise<T>): Promise<T> => {
    const r = turno.then(f);
    turno = r.catch(silencio("memoria"));
    return r;
  };
  const vistaConfig = () => {
    const { activada, modelo, carpetasExtra, raices } = leerConfigMemoria({});
    return { activada, modelo, carpetasExtra, raices };
  };
  manejar("memoria:buscar", (_e, x: unknown) => buscarEnMemoria(x));
  manejar("memoria:estado", () => {
    const m = memoria;
    if (!m) return { activa: false, modelo: leerConfigMemoria({}).modelo, indice: null, ultima_barrida: 0, servicio: null, embebedor: "apagado" };
    let indice = null;
    let ultima = 0;
    if (existsSync(m.rutaDb)) {
      const a = AlmacenMemoria.abrirLectura(m.rutaDb);
      try {
        indice = a.resumen();
        ultima = a.meta().ultima_barrida;
      } finally {
        a.cerrar();
      }
    }
    return { activa: true, modelo: m.cfg.modelo, indice, ultima_barrida: ultima, servicio: m.servicio.estado(), embebedor: m.cliente.estado() };
  });
  manejar("memoria:reindexar", (_e, x: { completo?: unknown } | undefined) =>
    enTurno(async () => {
      if (!memoria) return { ok: false, activa: false };
      if (x?.completo === true) {
        const ruta = memoria.rutaDb;
        await cerrarMemoria();
        // El índice se reconstruye entero desde los archivos.
        for (const f of [ruta, `${ruta}-wal`, `${ruta}-shm`]) await rm(f, { force: true });
        armarMemoria();
      }
      for (const f of ["hilo", "memoria", "tablero", "doc"] as const) memoria?.servicio.encolar(f);
      return { ok: true, activa: true };
    }),
  );
  manejar("memoria:configLeer", () => vistaConfig());
  manejar("memoria:configGuardar", (_e, x: Record<string, unknown> | undefined) =>
    enTurno(async () => {
      const sale = memoriaCruda();
      if (typeof x?.activada === "boolean") sale.activada = x.activada;
      if (MODELOS_MEMORIA.includes(x?.modelo as ModeloMemoria)) sale.modelo = x!.modelo;
      for (const k of ["carpetasExtra", "raices"] as const) {
        const v = x?.[k];
        if (Array.isArray(v) && v.every((s) => typeof s === "string" && s.trim() !== "")) sale[k] = v;
      }
      await escribirAtomico(rutaConfigMemoria(), `${JSON.stringify(sale, null, 2)}\n`);
      await cerrarMemoria();
      armarMemoria();
      return vistaConfig();
    }),
  );
}

/** Anota los manejadores de todos los canales del núcleo y arranca lo que corre solo (la cola). Una vez. */
export function armarNucleo() {
  cerrarAuditoria();
  // En el estado de Trama, fuera de lo que se ve desde lejos.
  ponerDiscoMiniaturas(crearDiscoImagenes(path.join(estadoHilos(), "miniaturas"), { maxBytes: DISCO_MINIATURAS_MAX }));
  armarMaquinas();
  alSalir(() => {
    maquinas?.cerrar();
    pc?.cerrar();
  });
  alSalir(() => subagentes.cerrar());
  void readFile(ARCHIVO_SIN_CONTESTAR, "utf8").then(sinContestar.cargar, () => {});
  alSalir(() => sinContestar.parar());
  manejarMemoria();
  armarMemoria();
  alSalir(() => void cerrarMemoria().catch(silencio("memoria")));
  soltarOrquestador?.();
  soltarOrquestador = orquestador.alCambiar((lista) => enviar("orquestador:cambio", lista));
  alSalir(() => {
    soltarOrquestador?.();
    soltarOrquestador = null;
  });
  obtenerSudoPedidos();
  alSalir(() => {
    soltarSudo?.();
    soltarSudo = null;
  });
  // Los que tenían proceso cuando trama se cortó sin cerrarlos (la PC, la app) quedan dormidos, no muertos; después, los dormidos vuelven a tener
  // proceso (reinicio, salida o corte), sin que nadie escriba. En ese orden: lo cortado también vuelve.
  void lider
    .marcarCortados()
    .catch(silencio("lider"))
    .then(contextoReanudar)
    .then((ctx) => lider.reanudarDormidos(150, ctx))
    .catch(silencio("lider"))
    .then(recuperarEsperas)
    .catch(silencio("espera"));
  // Las carpetas donde ya trabajan líderes (nuevos, retomados, traídos de Claude Code) quedan como proyectos, sin pasos manuales.
  void lider.anotarProyectosDeLideres().catch(silencio("proyectos"));
  // Los reportes anónimos que llegaron: sólo con la clave de lectura del dueño (en cualquier otra Trama no hace nada). Cada 15 min.
  const bajar = async () => {
    const url = urlReportes();
    const clave = url ? await claveLectura() : null;
    if (!url || !clave) return;
    await bajarReportes({
      url,
      clave,
      dir: path.join(ESTADO, "reportes"),
      // Texto fijo y la carpeta (la arma Trama): lo que escribió quien reportó nunca va al tablero.
      avisar: (c) => void tablero.agregar(`Llegó un reporte anónimo de bug: ${c}`, "trama").catch(silencio("reportes")),
    });
  };
  void bajar().catch(silencio("reportes"));
  setInterval(() => void bajar().catch(silencio("reportes")), 15 * 60_000).unref();
  // Los adjuntos de hace más de una semana no sirven más.
  void limpiarAdjuntos(path.join(ESTADO, "adjuntos")).catch(silencio("adjuntos"));
  // Trama que arranca con algo en la cola (aunque nadie abra la ventana): lo que ya puede salir, sale.
  void leerCola().then(cola.revisar);
  // El cierre por cupo de cada chat: los relojes de «Retomar solo» se arman de nuevo y, si la hora ya pasó (la PC estaba apagada), retoma ya.
  alSalir(() => cierreChats.parar());
  alSalir(() => retomarW.parar());
  void Promise.all([lider.lideresApp(), leerCola()]).then(([guardados]) => {
    limpiarTomas(TOMAS_CIERRE, 30 * 86_400_000);
    if (!saliendo) cierreChats.arrancar((sid) => identidadParaCierre(sid, guardados));
  }).catch(silencio("cierre-chats"));
  const relojUsoWorkers = setInterval(() => void usoPorWorkers().catch(silencio("uso-workers")), USO_WORKERS_MS);
  relojUsoWorkers.unref();
  alSalir(() => clearInterval(relojUsoWorkers));
  // Lo programado que venció con trama cerrada sale ya; lo que falta se vuelve a programar.
  alSalir(() => programados.parar());
  void programados.arrancar().catch(silencio("programados"));
  // Los que siguen quietos de antes de reiniciar: cuando ya se los levantó.
  setTimeout(() => void lider.lideresApp().then((ls) => ls.forEach((l) => mirarQuieto(l.sid)), silencio("compacta-quieto")), 60_000).unref();
  alSalir(() => quieto.parar());
  conAvisos(() => avisosL.entregar());
  cableadoWorkers?.cerrar();
  ponerCableadoWorkers(
    cablearWorkers({
      env: process.env,
      red: redTailscale(),
      esLider: async (sid) => !!(await lider.seleccionGuardadaDe(sid)),
      avisos: {
        importar: async (maquina, bandeja) => (await leerAvisos(), avisosL.importarRemotos(maquina, bandeja)),
        entregar: () => conAvisos(() => avisosL.entregar()),
      },
    }),
  );
  alSalir(() => cableadoWorkers?.cerrar());
  const leerSl = async () => {
    mirarSl();
    // Y al abrir una vista: lo que esperaba a un líder de terminal que ya terminó.
    void leerCola().then(cola.revisar);
    const s = await leerStatusline();
    marcarEspera(s);
    vigia.mirar(sesionesVistas());
    void subagentes.sincronizar(vivosDe(s)).catch(silencio("subagentes"));
    esperarReinicio(s);
    ultimoSl = sinTs(s);
    ultimoTs = tsDelUso(s);
    return s;
  };
  manejar("statusline:leer", leerSl);
  // «Reportar un bug»: la carpeta con la captura y el log limpio, y la URL del issue (reporte.ts). Sólo en la PC.
  manejar("reporte:armar", (e, x: unknown) => (tailnet(e) ? { ok: false, error: "main.soloPc" } : armarReporte(x)));
  // «Enviar anónimo»: sólo si esta Trama tiene receptor (reporte-anonimo.ts).
  manejar("reporte:anonimo", (e) => !tailnet(e) && urlReportes() !== null);
  manejar("reporte:enviar", (e, x: unknown) => (tailnet(e) ? { ok: false, error: "main.soloPc" } : enviarReporte(x)));
  manejar("maquina:saludo", () => saludo());
  manejar("maquinas:leer", () => estadoMaquinas());
  // Las otras máquinas (maquinas.json) se editan desde Ajustes y el primer arranque: sólo en la PC (no por la tailnet). El cambio se aplica al reiniciar Trama.
  manejar("maquinas:config", (e) => {
    if (!esPc(e)) throw errorT("main.maquinasSoloPc");
    return vistaMaquinas(ARCHIVO_MAQUINAS, os.hostname());
  });
  manejar("maquinas:guardar", (e, entrada: unknown) => {
    if (!esPc(e)) throw errorT("main.maquinasSoloPc");
    escribirMaquinas(ARCHIVO_MAQUINAS, entrada);
    recargarMaquinas();
    return vistaMaquinas(ARCHIVO_MAQUINAS, os.hostname());
  });
  manejar("maquinas:equipos", (e) => {
    if (!esPc(e)) throw errorT("main.maquinasSoloPc");
    return listarEquipos();
  });
  // "Actualizar límites": antes de releer, el uso como lo dice claude.ai (`get_usage`, por `claude`
  // mismo). Si no contesta queda lo que había, con su "visto hace". Las otras vistas se enteran.
  manejar("statusline:sincronizar", async () => {
    await Promise.all([lider.pedirUsoOficial(), lider.pedirUsoCuentas(true)]);
    await refrescarCupos(true);
    await avisarSl();
    return leerSl();
  });
  // «Usar un reset de límite» (Plan y cupos): `claude /limit-reset` en una terminal, que elige y confirma; al cerrarla, el uso
  // ya se volvió a pedir y las vistas se enteran.
  manejar("cuentas:limiteReset", async () => {
    const r = await lider.abrirLimiteReset(enTerminal);
    await refrescarCupos(true);
    await avisarSl();
    return r.err ? { ok: false, error: r.err } : { ok: true };
  });

  // Por las dudas (algo que murió en cola, sin sesión que mirar): mientras `pa` dé algo por
  // vivo, la lista se relee sola cada tanto. Sin nada vivo no hay reloj.
  let respaldo: NodeJS.Timeout | null = null;
  let hayVivos = false;
  // A la ventana y al celular la lista va por diferencias (hilos-dif.ts); quien pierde el hilo pide la entera.
  /** La lectura de acá con las filas de las otras máquinas (si hay). */
  const juntas = (l: Awaited<ReturnType<typeof leerHilos>>) => (maquinas ? maquinas.hilos(l) : l);
  alLeerHilos((l) => {
    enviar("hilos:cambio", hilosEmisor.siguiente(juntas(l)));
    // "Integrar solo lo seguro" (B22): cada lista buena se barre.
    const d = "datos" in l ? (l.datos as { version?: unknown; hilos?: unknown }) : null;
    if (d?.version === 1 && Array.isArray(d.hilos)) {
      memoriaAlCerrar(d.hilos);
      // Uno que espera que le contesten también se relee: ahí salen su recordatorio y su vencimiento.
      hayVivos = d.hilos.some((h) => vivoEnPa(h) || (h.estado === "falta-info" && !h.falta_vencida));
      ultimosHilos = d.hilos;
      if (!sinHistorial) retomarW.mirar(d.hilos as (FilaEspera & SeguibleTrasCupo)[]);
    }
    if (d?.version === 1 && Array.isArray(d.hilos)) {
      // La que revisa a otro no avisa por su cuenta ni cuenta en la tanda: lo que dio va en el aviso del que revisó.
      const lista = (d.hilos as Parameters<typeof avisosW.hilos>[0] & readonly FilaHilo[]).filter((h) => !esTareaDeRevision(h.tarea));
      void avisosW
        .hilos(lista)
        .then(vigilarAvisosW, silencio("ipc"))
        .then(() => revisarAvisosLideres(lista))
        .catch(silencio("avisos"));
    }
    consumo.repasar();
    if (!sinHistorial) {
      historial.pedir();
      pedirUsoSkills();
    }
    // Terminó un worker (o la lectura): main.ts mira si ya puede relanzarse.
    cambioLider();
    if (respaldo) clearTimeout(respaldo);
    respaldo = hayVivos ? setTimeout(releerHilos, RESPALDO_MS) : null;
    respaldo?.unref();
    if (d?.version === 1 && Array.isArray(d.hilos)) {
      void barrer(d.hilos).catch(silencio("ipc"));
      // B25: lo que pasó a integrado se chequea con los `tests` sobre main.
      void barrerSalud(d.hilos).catch(silencio("ipc"));
    }
  });
  alCambiarSalud((e) => enviar("salud:cambio", e));
  manejar("salud:leer", () => estadoSalud());
  manejar("salud:eventos", (_e, dias: unknown) => leerEventosSalud(typeof dias === "number" && dias >= 1 ? Math.min(dias, 365) : 7));
  manejar("salud:arreglar", (_e, h: Parameters<typeof arreglarDatos>[0]) =>
    arreglarDatos({ id: h?.id, proyecto: h?.proyecto, rama: h?.rama ?? null }),
  );
  alSalir(cortarChequeos);
  alCambiarAuto((e) => enviar("auto:cambio", e));
  manejar("auto:leer", () => estadoAuto());
  manejar("auto:prender", async (_e, si: unknown) => {
    if (await guardarAutoIntegrar(si)) cambioPrendido();
  });
  manejar("hilos:leer", () => {
    if (!mirandoEv) {
      mirandoEv = true;
      // Cada tanda de eventos relee la lista y le avisa al frontend qué hilos nombró
      // (la vista abierta relee su conversación si es uno de esos) y qué dijo cada línea
      // (un worker que arranca o se frena se pinta ya, sin esperar a la lista).
      mirarEventos((ids, eventos) => {
        for (const id of ids) movio((ultimosHilos.find((h) => (h as { id?: unknown }).id === id) as { jefe_id?: string } | undefined)?.jefe_id);
        // Antes de releer: los `parar` tienen que estar anotados para marcar la lista nueva.
        void anotarFrenados(eventos)
          .catch(silencio("ipc"))
          .then(releerHilos);
        avisosW.eventos(eventos);
        enviar("eventos:ids", ids);
        // En cadena: los eventos salen en el orden en que `pa` los escribió aunque uno espere su lectura.
        if (eventos.length) enviarEventos = enviarEventos.then(() => conLider(eventos, PA_STATE)).then((es) => es.map((e) => (e.jefe_id && !e.jefe_maquina ? { ...e, jefe_id: jefeVigente(leerSigue(ESTADO), e.jefe_id, e.id) } : e))).then((es) => enviar("eventos:pa", maquinas ? maquinas.eventos(es) : es), silencio("ipc"));
      });
    }
    return leerHilos().then(juntas);
  });
  manejar("hilos:completa", () => hilosEmisor.completa() ?? leerHilos().then(juntas));
  manejar("hilos:guardados", () => hilosGuardados());

  // Los paneles del pie: Ajustes, Estadísticas y las acciones de Ramas.
  // Con agy, los modelos son los que ofrece SU cuenta (`reparto --agy-modelos`, con caché); se calienta al arrancar para que el primer pedido no espere.
  if (hayAgy()) void agyOfrecidos();
  /** Los modelos de Grok si hay sesión, de lo que ya está en disco: no se lanza nada. */
  const grokDeLaCuenta = () => {
    const g = grokSinLanzar();
    return g?.listo ? g.modelos.map(({ slug, nombre, efforts }) => ({ slug, nombre, efforts })) : [];
  };
  manejar("modelos:config", async () => {
    await asegurarEvitarEntrenan();
    const llama = vistaLocales();
    const cfg = modelosConfig();
    const opencode = modelosOpencode();
    // Qué proveedores están conectados (sesión de claude, agy y codex; programa de opencode, dsh, locales): el selector los muestra todos y marca «Sin conectar» a los que no.
    const conexion = conexionDe(await cuentasConCache(cuentasDeEstaMaquina), { agy: hayAgy(), dsh: hayDsh(), opencode: opencode.length > 0, local: llama.length > 0 || (cfg?.locales.length ?? 0) > 0 });
    const codexEfforts = Object.fromEntries(leerCodexModelos().filter((m) => m.efforts.length).map((m) => [m.slug, m.efforts]));
    return vistaModelos(cfg, hayAgy(), llama, hayDsh(), opencode, effortsOpencode(), planOpencode(), hayAgy() ? ((await agyOfrecidos()) ?? []) : [], modelosClaudeCuenta(), conexion, codexEfforts, grokDeLaCuenta());
  });
  manejar("dueno:nombre", () => nombreDueno());
  manejar("ajustes:leer", () => leerAjustes());
  // Ajustes editable: el plan y la red de seguridad (ajustes-editar.ts) y el acceso desde el celular (remoto-config.ts).
  manejar("ajustes:guardar", async (_e, cambio: unknown) => {
    await guardarAjustes(cambio, ejecutar);
    return leerAjustes();
  });
  manejar("planDia:leer", () => leerPlanDia({ cupos: cuposActuales() }));
  // También desde el celular: es un ajuste sin riesgo, que se deshace con un toque y vence solo.
  manejar("planDia:fijar", (_e, modo: unknown, hasta?: unknown) => fijarPlanDia(modo, hasta, { cupos: cuposActuales() }));
  // Quién entra por la tailnet no lo cambia nadie que haya entrado por ella: por red se contesta que no es editable.
  const accesoCelular = async () => ({ ...(enlaceRemoto?.estado() ?? { escuchando: [] }), accesos: await accesos.leer(), cambiados: nodosCelular.cambiados() });
  manejar("remoto:leer", async (e) => {
    // Por red (el celular, o un navegador sin ser el local) no hay acceso por la tailnet que editar. En la PC sin Tailscale se explica cómo instalarlo.
    if (!esPc(e)) return { version: 1, editable: false };
    if (!capacidades().tailscale) return { version: 1, editable: false, sinTailscale: plataformaActual() };
    // Al volver de habilitar HTTPS en Tailscale se vuelve a intentar en el acto.
    if (enlaceRemoto?.estado().avisoHttps) await enlaceRemoto.recargar();
    return { version: 1, editable: true, ...(await leerEditable()), ...(await accesoCelular()) };
  });
  manejar("remoto:guardar", async (e, config: unknown) => {
    if (!esPc(e)) throw errorT("main.remotoSoloPc");
    const c = await guardarConfig(config);
    await accesos.olvidar(c.dispositivos);
    nodosCelular.olvidar(c.dispositivos);
    await enlaceRemoto?.recargar();
    return { version: 1, editable: true, ...c, ...(await accesoCelular()) };
  });
  // Un equipo permitido volvió con otra identidad (reinstaló Tailscale, o es otro): se permite con un toque, sólo en la PC.
  manejar("remoto:permitir", async (e, nombre: unknown) => {
    if (!esPc(e)) throw errorT("main.remotoSoloPc");
    if (typeof nombre === "string") nodosCelular.permitir(nombre);
    return { version: 1, editable: true, ...(await leerEditable()), ...(await accesoCelular()) };
  });
  // Los umbrales del anillo de contexto (B16): el relevo del líder y el autocompact.
  // `tope`: «Contexto antes de compactar» (modelos.json + PA_AUTOCOMPACT): el anillo de un líder lo resuelve por su modelo (autocompact-tope.ts).
  manejar("contexto:umbral", async () => ({ ...(await leerUmbrales()), tope: { conf: autocompactLiderGuardado(), env: topeEntorno() }, limpio: chatLimpioGuardado() }));
  manejar("medicion:leer", () => leerMedicion());
  manejar("claudeCode:listar", async () => {
    const { convs } = await claudeCode.listar();
    const [apps, pa, reg] = await Promise.all([lider.lideresApp(), sidsDePa(PA_STATE), registro()]);
    return vistaConvs(convs, {
      excluidas: new Set([...apps.map((l) => l.sid), ...pa]),
      rutas: rutasDeBarra(reg),
      casa: await real(os.homedir()),
      real,
      existe: (p) => statArchivo(p).then((s) => s.isDirectory(), () => false),
      worktrees: [path.join(PA_STATE, "worktrees")],
    });
  });
  // El historial de chats (historial-chats.ts): lo que Trama lanzó y ya no está en la barra. Borrar manda a la papelera sólo el transcript de ese chat.
  const vistasHistorial = async () => {
    const { convs } = await claudeCode.listar();
    const [apps, pa, reg, hechos] = await Promise.all([lider.lideresApp(), sidsDePa(PA_STATE), registro(), cierres.leer()]);
    const vistas = await vistaConvs(convs, {
      excluidas: new Set([...apps.map((l) => l.sid), ...pa]),
      rutas: rutasDeBarra(reg),
      casa: await real(os.homedir()),
      real,
      existe: (p) => statArchivo(p).then((s) => s.isDirectory(), () => false),
      worktrees: [path.join(PA_STATE, "worktrees")],
      de: "trama",
      conocidas: new Set(hechos.keys()),
    });
    return { convs, vistas, hechos };
  };
  manejar("historialChats:listar", async () => {
    const { vistas, hechos } = await vistasHistorial();
    // Un chat que sale de la barra se sigue llamando como se llamaba, salvo que después le hayan hecho un `/rename`.
    await titulosFijos.cargar();
    return armarHistorial(vistas.map((v) => ({ ...v, titulo: tituloDeHistorial(v, titulosFijos.visto) })), hechos);
  });
  manejar("historialChats:borrar", async (_e, sid: unknown) => {
    const r = await borrarDelHistorial(sid, {
      rutaDe: async (s) => {
        const { convs, vistas } = await vistasHistorial();
        return rutaDeHistorial(s, vistas, convs);
      },
      raices: raicesTranscripts,
      estado: async (s) => (lider.respondiendoSids().includes(s) ? "enCurso" : (await lider.lideresApp()).some((g) => g.sid === s) ? "abierto" : "libre"),
      papelera: papeleraArchivoReal,
      quitar: (s) => cierres.quitar(s),
    });
    if (r.ok && typeof sid === "string") olvidarConv(sid);
    return r;
  });
  manejar("registro:leer", () => registroCambios.leer());
  manejar("registro:cambios", (_e, proyecto: unknown, cuantos: unknown) => (typeof proyecto === "string" ? registroCambios.cambios(proyecto, Number(cuantos) || undefined) : null));
  manejar("registro:chat", (_e, sid: unknown) => (typeof sid === "string" ? registroCambios.delChat(sid) : []));
  manejar("historial:consultar", (_e, dias: unknown, rol: unknown) => historial.ultimos(dias, rol));
  manejar("historial:arranque", () => arranque.leer());
  manejar("historial:medir", () => arranque.medir());
  manejar("pa:rama", (_e, accion: AccionRama, h: { id: string; proyecto: string }) =>
    accionRama(accion, { id: h?.id, proyecto: h?.proyecto }),
  );
  // Un worker de rama (Actualizar) con el modelo y el effort que eligió el usuario en el paso previo.
  // "Relanzar con otro modelo" de un aviso de cupo: la misma tarea, sin modelo fijo, colgada del mismo líder. La tarea sale de la lista, no del renderer.
  manejar("workers:relanzar", (_e, x: { id?: unknown }) => {
    const h = (ultimosHilos as readonly unknown[]).find((f) => (f as { id?: unknown }).id === x?.id) as Parameters<typeof relanzarWorker>[0] | undefined;
    if (!h) throw errorT("main.idRaro", { v: String(x?.id) });
    return relanzarWorker(h);
  });
  // «Seguir con otro modelo» de un worker (#1791): `pa --seguir-con <modelo> --id <id>`, en su mismo puesto y rama. Tampoco confía en el renderer: el proyecto sale de la lista.
  manejar("workers:seguirCon", (_e, x: { id?: unknown; modelo?: unknown }) => {
    const h = (ultimosHilos as readonly unknown[]).find((f) => (f as { id?: unknown }).id === x?.id) as Parameters<typeof seguirConWorker>[0] | undefined;
    if (!h) throw errorT("main.idRaro", { v: String(x?.id) });
    return seguirConWorker(h, String(x?.modelo ?? ""));
  });
  manejar("pa:lanzar", (_e, x: Parameters<typeof lanzarRama>[0]) =>
    lanzarRama({ accion: x?.accion, id: x?.id, proyecto: x?.proyecto, modelo: x?.modelo, effort: x?.effort, texto: x?.texto, verificar: x?.verificar }),
  );
  // La orquestación de `pa` (orquestacion.ts): lecciones que piden poda, auditar una rama y la plantilla de AGENTS.md.
  // La limpieza de worktrees y ramas viejos de `pa` (limpieza-pa.ts): lo que se quitaría, quitarlo, la config (con el aviso contestado o no) y cómo le fue a la pasada semanal.
  const ULTIMA_LIMPIEZA = path.join(ESTADO, "limpieza.json");
  const leerUltima = () => readFile(ULTIMA_LIMPIEZA, "utf8").catch(() => null);
  manejar("limpieza:leer", async () => ({ ...(await leerLimpieza()), ultima: ultimaDe(await leerUltima()) }));
  manejar("limpieza:guardar", (_e, cambio: unknown) => guardarLimpieza(cambio));
  manejar("limpieza:ver", (_e, dias: unknown) => verLimpieza(ejecutar, dias));
  manejar("limpieza:aplicar", (_e, dias: unknown) => aplicarLimpieza(ejecutar, dias));
  if (!process.env.HILOS_BENCH && !process.env.HILOS_CAPTURA && !process.env.HILOS_CAPTURA_PNG) programarPasadas(() => pasadaSemanal({ config: leerLimpieza, correr: (a) => ejecutar(a, undefined, TOPE_FONDO_MS), leer: leerUltima, guardar: (t) => escribirAtomico(ULTIMA_LIMPIEZA, t) }));
  manejar("orq:lecciones", () => leccionesPendientes(PA_STATE));
  manejar("orq:podaTexto", async (_e, slug: unknown) => textoPoda(await nombrePa(slug), ejecutar));
  manejar("orq:leccionesLeer", (_e, slug: unknown) => leerLecciones(PA_STATE, slug));
  manejar("orq:leccionesGuardar", (_e, slug: unknown, texto: unknown) => guardarLecciones(PA_STATE, slug, texto));
  // Un revisor de sólo lectura sobre la rama de un worker, desacoplado (`pa --auditar … --async`): vuelve en cuanto `pa` lo deja corriendo.
  manejar("orq:auditar", async (_e, x: { id: string; proyecto: string; modelo: string }) => {
    const args = argvAuditar({ id: x?.id, proyecto: x?.proyecto, modelo: x?.modelo }, await nombrePa(x?.proyecto));
    return enCola(String(x.proyecto), () => ejecutar(args)).then(({ rc, dijo }) => ({ rc, dijo }));
  });
  manejar("orq:agentsMd", async (_e, slug: unknown) => {
    const nombre = await nombrePa(slug);
    const p = (await registro()).find((r) => r.nombre === nombre);
    return { ...(await datosAgentsMd(nombre, ejecutar)), proyecto: nombre, ruta: p?.ruta ?? null };
  });
  // Unificar instrucciones (unificar-md.ts): AGENTS.md como fuente única de CLAUDE.md / GEMINI.md. El renderer pasa un slug, nunca una ruta:
  // la carpeta sale del registry (y el nombre de los archivos es fijo), así no hay forma de apuntar a otro lado.
  const carpetaDe = async (slug: unknown) => {
    const s = String(slug ?? "");
    const p = (await registro()).find((r) => r.slug === s);
    if (!p) throw errorT("main.proyectoRaro", { v: s });
    return p;
  };
  // Desde lejos, las instrucciones de un proyecto se leen sólo si sus tres archivos se ven.
  const mdDe = async (e: Origen, slug: unknown) => {
    const p = await carpetaDe(slug);
    const zona = await zonaDe(e);
    if (zona) for (const n of ["AGENTS.md", "CLAUDE.md", "GEMINI.md"]) if (!(await seVeDeLejos(path.join(p.ruta, n), zona))) throw errorT("main.enPc");
    return { ...p, puede: zona && ((real: string) => enZona(real, zona)) };
  };
  manejar("orq:mdEstado", async (e, slug: unknown) => {
    const p = await mdDe(e, slug);
    const st = await estadoMd(p.ruta, process.env, p.puede);
    st.tareaEnCurso = tareaMdEnCurso(p.slug, ultimosHilos);
    return st;
  });
  manejar("orq:mdPlan", async (e, slug: unknown) => planUnificar((await mdDe(e, slug)).ruta));
  manejar("orq:mdAplicar", async (_e, slug: unknown, huella: unknown) => {
    const p = await carpetaDe(slug);
    return aplicarUnificar(p.ruta, path.join(PA_STATE, p.slug), huella);
  });
  manejar("orq:agentsLeer", async (e, slug: unknown) => leerAgents((await mdDe(e, slug)).ruta));
  manejar("orq:agentsGuardar", async (_e, slug: unknown, texto: unknown) => {
    const p = await carpetaDe(slug);
    return guardarAgents(p.ruta, path.join(PA_STATE, p.slug), texto);
  });
  manejar("orq:mdFusionar", async (_e, slug: unknown, tipo: unknown) => {
    const p = await carpetaDe(slug);
    const t: TipoTareaMd = tipo === "acortar" ? "acortar" : "fusionar";
    return lanzarTareaMd(p.slug, t, { hilos: ultimosHilos as any[] });
  });
  // El nombre para mostrar de cada proyecto (proyectos-alias.ts; `pa --renombrar` hace lo mismo): cambia sólo ese texto del registry.
  manejar("proyectos:lista", () => listarProyectos(registroProyectos()));
  manejar("proyectos:renombrar", (_e, slug: unknown, nombre: unknown) => renombrarProyecto(registroProyectos(), slug, nombre));
  // El logo elegido a mano (ya achicado por la ventana; `null`: vuelve al automático): se guarda en el registry, junto al nombre propio.
  manejar("proyectos:logo", (_e, slug: unknown, logo: unknown) => logoProyecto(registroProyectos(), slug, logo));
  // «Borrar proyecto…» (proyectos-borrar.ts): quitar de Trama (`retirado`) y reactivar valen también desde el celular; mandar la carpeta a la papelera,
  // sólo desde la PC (SOLO_PC_TAILNET). Se niega con líderes de proceso vivo o workers de `pa` vivos del proyecto.
  const depsBorrar: DepsBorrar = {
    vivos: async (p) =>
      contarVivos(
        p,
        (await lider.lideresApp()).filter((g) => lider.conProceso().includes(g.sid)),
        ultimosHilos as readonly { proyecto?: unknown; estado?: unknown; en_cola?: unknown }[],
      ),
  };
  manejar("proyectos:borrarVista", (_e, slug: unknown) => vistaBorrar(registroProyectos(), slug, depsBorrar));
  manejar("proyectos:quitar", (_e, slug: unknown) => quitarProyecto(registroProyectos(), slug, depsBorrar));
  manejar("proyectos:reactivar", (_e, slug: unknown) => reactivarProyecto(registroProyectos(), slug));
  manejar("proyectos:papelera", (_e, slug: unknown, nombre: unknown) => papeleraProyecto(registroProyectos(), slug, nombre, depsBorrar));
  manejar("routing:guardar", (_e, cambios: Cambio[]) =>
    guardarRouting((Array.isArray(cambios) ? cambios : []).map((c) => ({ rol: c?.rol, modelo: c?.modelo ?? null, effort: c?.effort ?? null }))),
  );
  // La config de modelos que comparten pa y trama (`~/.config/trama/modelos.json`, modelos-config.ts): leerla, guardarla y preguntarle a un Ollama qué modelos tiene.
  // `leer` y `guardar` devuelven enseguida (sin `efectivo`): lo que elegiría `reparto` hoy sale de `pa --modelos --json`, que corre `reparto`
  // por cada tipo y tarda; el panel lo pide aparte (`modelos:efectivo`) para no hacer esperar a todo lo demás.
  // Grok sólo se ofrece con sesión; instalado y sin ella, la pantalla dice por qué no está. Sale de lo que ya está en disco: acá no se lanza nada.
  const grokParaWorkers = () => {
    const g = grokSinLanzar();
    return g ? { grok: { listo: g.listo, modelos: g.modelos.map(({ slug, nombre, efforts }) => ({ slug, nombre, efforts })) } } : {};
  };
  manejar("modelos:leer", async (e) => ({ ...(await leerModelos()), ...grokParaWorkers(), soloPc: tailnet(e) }));
  manejar("modelos:efectivo", () => efectivoDePa(ejecutar, (args, extra) => ejecutar(args, { ...ENV, ...extra })));
  // La orquestación de la pantalla «Modelos»: lo que la persona ya tiene en Claude Code (sólo nombres) y las reglas de sus líderes.
  const estadoOrquestacion = async (): Promise<EstadoOrquestacion> => {
    const plat = plataformaActual();
    return { detectada: await detectarOrquestacion({ home: os.homedir(), plat }), reglas: reglasActuales(plat) };
  };
  manejar("orquestacion:estado", estadoOrquestacion);
  // Las reglas se cambian desde la PC y también desde el celular (esquema cerrado validado en reglas-lider.ts, y mezcla con `base`).
  manejar("orquestacion:reglas", async (e, cambio: unknown, base: unknown) => {
    await guardarReglas(cambio, undefined, undefined, undefined, base, tailnet(e));
    enviar("orquestacion:cambio", null);
    if (cambio && typeof cambio === "object" && (cambio as { fabrica?: { avances?: { activa?: unknown } } }).fabrica?.avances?.activa !== undefined) {
      enviar("modelos:cambio", null);
    }
    return estadoOrquestacion();
  });
  // Cuándo compacta de verdad un líder con ese modelo y tope: se lo pregunta a Claude Code, sin mandarle nada al modelo, y queda guardado (compacta-real.ts).
  manejar("modelos:compacta", (_e, pedidos: unknown) =>
    medirCompacta(pedidosCompacta(pedidos), {
      estado: ESTADO,
      env: process.env,
      home: os.homedir(),
      topeEnv: topeEntorno(),
      envExtra: envTerminalAgentes(plataformaActual(), terminalAgentesGuardada()),
    }),
  );
  // Quién entra por la tailnet no cambia a dónde mandan los prompts ni sondea direcciones desde la PC: guardar todo y sondear, sólo en la PC.
  // `base`: lo que la pantalla tenía al abrirse, para no pisar lo que se haya cambiado después desde el celular u otra ventana.
  // La regla de los avances también se cambia por acá (`avances_vivo`): si cambió, su marca «desde el celular» se pone (celular) o se saca (PC).
  const marcarAvances = async (antes: boolean, desdeCelular: boolean) => {
    if (antes === avancesVivoGuardado()) return;
    await marcarReglas(["avances"], desdeCelular);
    enviar("orquestacion:cambio", null);
  };
  manejar("modelos:guardar", async (e, config: unknown, base: unknown) => {
    if (tailnet(e)) throw errorT("main.modelosSoloPc");
    const avances = avancesVivoGuardado();
    const r = await guardarModelos(config, undefined, undefined, base);
    await marcarAvances(avances, false);
    cierreChats.ajustesCambiaron();
    enviar("modelos:cambio", null);
    return { ...r, ...grokParaWorkers() };
  });
  // Del mismo archivo, el dibujo del equipo, modelos permitidos, consejero y contexto se cambian también desde el celular (lista cerrada, modelos-celular.ts).
  manejar("modelos:cambiar", async (e, cambios: unknown) => {
    const avances = avancesVivoGuardado();
    const r = await cambiarModelos(cambios, undefined, undefined, tailnet(e));
    await marcarAvances(avances, tailnet(e));
    enviar("modelos:cambio", null);
    return { ...r, ...grokParaWorkers(), soloPc: tailnet(e) };
  });
  manejar("modelos:sondear", (e, url: unknown) => {
    if (tailnet(e)) throw errorT("main.modelosSoloPc");
    return sondearOllama(url);
  });
  // Bajar un modelo de Ollama por su nombre (`/api/pull`): sólo desde la PC, con progreso por `modelos:bajando`.
  manejar("modelos:bajar", (e, url: unknown, modelo: unknown) => {
    if (tailnet(e)) throw errorT("main.modelosSoloPc");
    return bajadas.bajar(url, modelo);
  });
  manejar("modelos:cancelarBajada", (e, url: unknown, modelo: unknown) => {
    if (tailnet(e)) throw errorT("main.modelosSoloPc");
    bajadas.cancelar(url, modelo);
  });
  manejar("modelos:bajadas", () => bajadas.lista());
  // Qué hay en esta máquina para Ollama (instalado, distro, GPU y VRAM, y los comandos de instalar y arrancar): sólo lee, no instala ni arranca nada.
  manejar("modelos:entorno", () => leerEntornoOllama());
  // DeepSeek Harness (Ajustes > Modelos): si está instalado, instalarlo, qué keys hay (nunca su valor), guardar o borrar una key y probar un proveedor.
  // Instalar, guardar una key y probar (que usa la key guardada) son sólo de la PC: `SOLO_PC_TAILNET`.
  manejar("dsh:estado", () => estadoDsh());
  manejar("dsh:instalar", () => instalarDsh());
  manejar("dsh:clave", async (_e, nombre: unknown, valor: unknown) => {
    await guardarClave(nombre, valor === null || valor === undefined ? null : String(valor));
    return estadoDsh();
  });
  manejar("dsh:probar", (_e, proveedor: unknown, url: unknown) => probarProveedor(proveedor, url));
  // Créditos de API de Claude (Ajustes > Plan y cupos). La clave entra por `creditos:clave` y no sale por ningún canal. Pegarla y elegir
  // el día son sólo de la PC (`SOLO_PC_TAILNET`); el interruptor gasta plata: por la tailnet sólo se puede bajar a «nunca».
  const ctxCreditos = () => ({ env: process.env, home: homeDe(process.env, plataformaActual()), plat: plataformaActual(), state: PA_STATE, io: { out: () => {}, err: () => {} } });
  manejar("creditos:leer", (e) => estadoCreditos(ctxCreditos(), tailnet(e)));
  manejar("creditos:clave", async (_e, clave: unknown) => {
    await conectarCreditos(ctxCreditos(), clave);
    return estadoCreditos(ctxCreditos(), false);
  });
  manejar("creditos:reiniciar", async (e) => {
    if (tailnet(e)) throw errorT("main.soloPc");
    await empezarCuentaCreditos(ctxCreditos());
    return estadoCreditos(ctxCreditos(), false);
  });
  manejar("creditos:dia", async (_e, dia: unknown) => {
    await ponerDiaCreditos(dia);
    return estadoCreditos(ctxCreditos(), false);
  });
  manejar("creditos:modo", async (e, modo: unknown) => {
    if (tailnet(e) && modo !== "nunca") throw errorT("main.soloPc");
    await ponerModoCreditos(ctxCreditos(), modo);
    return estadoCreditos(ctxCreditos(), tailnet(e));
  });
  // Conectores (Ajustes > Conectores y el `/mcp` de un líder): los servidores MCP propios de Trama (`mcp.json`; los valores secretos van a `claves.env` y no vuelven)
  // y lo que ve un líder de cada motor. Guardar y quitar son sólo de la PC: `SOLO_PC_TAILNET`.
  manejar("mcp:estado", (_e, x: { motor?: unknown; local?: unknown; fresco?: unknown } | undefined) => estadoMcp(x?.motor, x?.local === true, x?.fresco === true));
  manejar("mcp:lista", () => vistaMcp());
  // Los conectores que Claude Code apagó para el proyecto del líder (`disabledMcpServers` de `.claude.json` de la cuenta activa): sólo nombres; prenderlos o apagarlos toca sólo esa clave.
  manejar("mcp:apagados", () => leerApagados(configActiva()));
  manejar("mcp:fijarApagado", (_e, nombre: unknown, apagado: unknown) => fijarApagado(configActiva(), nombre, apagado));
  manejar("mcp:guardar", (_e, entrada: unknown) => guardarServidor(entrada));
  manejar("mcp:quitar", (_e, nombre: unknown) => quitarServidor(nombre));
  // Lo que tiene conectado Claude Code (skills, plugins, MCP, hooks) y prender o apagar lo que deja: de esta máquina, nunca los secretos.
  manejar("conectores:inventario", () => inventarioConectores());
  manejar("conectores:alternar", (_e, id: unknown, activo: unknown) => alternarConector(id, activo));
  // El panel de contexto (motor/docs/traspaso.md): en qué se va el contexto de un líder o un worker, el catálogo de skills y el apagado
  // global de Trama (skills, MCP, herramientas y memoria). Leer anda también por la red (el celular); apagar es sólo de la PC (SOLO_PC_TAILNET).
  manejar("contexto:desglose", async (e, x: unknown) => desgloseContexto(x, await zonaDe(e)));
  // La vista previa (qué cargaría un líder o worker nuevo) se lee desde cualquier lado; capturar el prompt base corre `claude -p ok` una vez por versión: sólo la PC.
  manejar("contexto:previa", async (e, x: unknown) => previaContexto(x, await zonaDe(e)));
  manejar("contexto:capturarBase", (_e, x: unknown) => capturarBaseContexto(x));
  // «Revisar con IA» (auditoria-contexto.ts): un revisor por suscripción lee lo que se carga en cada mensaje y propone recortes exactos; aplicarlos
  // reescribe archivos de la persona (con respaldo) y auditar gasta cupo y manda texto a un servicio: los dos, sólo desde la PC. Leer la última auditoría no.
  manejar("contexto:auditar", (_e, x: unknown) => auditarContexto(x));
  manejar("contexto:auditoria", (_e, x: unknown) => auditoriaContexto(x));
  manejar("contexto:aplicarHallazgo", (_e, x: unknown) => aplicarHallazgoContexto(x));
  // Los subagentes que un líder lanzó con la herramienta Agent y lo que gastó cada uno (su desglose es `contexto:desglose` con `{ subagente }`).
  manejar("contexto:subagentes", (_e, x: unknown) => gastoSubagentes(x, subagentes));
  // La bitácora de la sesión de un líder (`pa --sesion`), para el panel «Misión»: sólo lectura.
  manejar("sesion:leer", (_e, id: unknown) => leerSesionLider(id));
  manejar("skills:catalogo", (_e, x: unknown) => catalogoContexto(x, historial));
  manejar("apagados:leer", () => leerApagadosPanel());
  manejar("apagados:fijar", (_e, tipo: unknown, nombre: unknown, apagado: unknown) => fijarApagadoPanel(tipo, nombre, apagado));
  manejar("presets:leer", () => estadoPresets());
  manejar("presets:guardar", (_e, x: unknown) => guardarPresets(x));
  // Catálogos de plugins (Ajustes > Conectores): leer los catálogos y agregar, instalar o quitar con el `claude plugin …` de la cuenta elegida.
  const depsPlugins = (): DepsPlugins => ({ env: process.env, home: os.homedir() });
  manejar("plugins:catalogos", () => estadoCatalogos(depsPlugins()));
  manejar("plugins:agregarCatalogo", (_e, repo: unknown, cuenta: unknown) => agregarCatalogo(repo, cuenta, depsPlugins()));
  manejar("plugins:instalar", (_e, plugin: unknown, catalogo: unknown, cuenta: unknown) => instalarPlugin(plugin, catalogo, cuenta, depsPlugins()));
  manejar("plugins:quitar", (_e, plugin: unknown, catalogo: unknown, cuenta: unknown) => quitarPlugin(plugin, catalogo, cuenta, depsPlugins()));
  // Descubrir skills y conectores MCP (Ajustes > Conectores, descubrir.ts): bajar el catálogo (sólo al abrir sin caché de hoy o con «Actualizar»), ver qué pasaría
  // al instalar y, tras la confirmación, instalar. Sólo viaja un id: lo que se instala sale de lo que el main guardó. Instalar es sólo de la PC.
  const depsDescubrir = (): DepsDescubrir => ({ env: process.env, home: os.homedir(), estado: ESTADO });
  manejar("descubrir:catalogo", (_e, actualizar: unknown) => catalogoDescubrir(actualizar, depsDescubrir()));
  manejar("descubrir:previa", (_e, id: unknown) => previaDescubrir(id, depsDescubrir()));
  manejar("descubrir:instalar", (_e, id: unknown, huella: unknown) => instalarDescubrir(id, huella, depsDescubrir()));
  // OpenCode (el programa `opencode`: los modelos gratis sólo andan por él): instalado, versión, login y modelos; «Actualizar modelos» vuelve a listarlos.
  // La tabla de `reparto --tabla --json` (Ajustes > Modelos > Modelos para workers): sólo lee. Guardar el permitido y la inteligencia
  // va por `modelos:guardar` (excluir / calidad de modelos.json), que ya rechaza a quien entra por la tailnet.
  // Inteligencia de Artificial Analysis (la key se guarda por `dsh:clave`): el estado de la caché, y bajar la lista a pedido. Al leer la
  // tabla se refresca sola (de fondo) si la caché tiene más de un día (sin key, en pruebas y capturas no se llama a nadie salvo con AA_URL).
  const claveAA = async () => process.env.ARTIFICIAL_ANALYSIS_API_KEY || (await leerClaves().catch(() => undefined))?.ARTIFICIAL_ANALYSIS_API_KEY;
  const aislado = () => (process.env.HILOS_PRUEBA === "1" || process.env.HILOS_CAPTURA === "1" || process.env.HILOS_BENCH === "1") && !process.env.AA_URL;
  // `soloPc`: el refresco es sólo de la PC (`SOLO_PC_TAILNET`): por la tailnet Ajustes lo dice en el botón, no falla con un error de red.
  manejar("aa:estado", async (e) => ({ ...(await estadoAA(!!(await claveAA()))), soloPc: tailnet(e) }));
  manejar("aa:refrescar", async () => {
    const clave = await claveAA();
    const resultado = await refrescarAA(clave, { forzar: true, baseUrl: process.env.AA_URL });
    return { resultado, estado: await estadoAA(!!clave) };
  });
  // La tabla sale de la caché que ya hay; si hace falta bajar Artificial Analysis se hace de fondo y, cuando termina, avisa (`reparto:tablaNueva`).
  const tablaReparto = crearLectorTabla({
    leer: leerTabla,
    refrescar: async () => (aislado() ? null : refrescarAA(await claveAA(), { baseUrl: process.env.AA_URL })),
    alRefrescar: () => enviar("reparto:tablaNueva", null),
  });
  manejar("reparto:tabla", () => tablaReparto());
  // Siempre al día sin abrir Ajustes: al arrancar y cada hora, si la caché de Artificial Analysis venció (VIGENCIA_AA_MS) se baja de fondo
  // y Ajustes, si está abierto, se repinta. Sin key no se llama a nadie.
  const alDiaAA = async () => {
    if (aislado()) return;
    const r = await refrescarAA(await claveAA(), { baseUrl: process.env.AA_URL });
    if (r.ok && !r.vigente) enviar("reparto:tablaNueva", null);
  };
  void alDiaAA().catch(silencio("aa"));
  setInterval(() => void alDiaAA().catch(silencio("aa")), 3_600_000).unref();
  // Costo por suscripción (Ajustes > Modelos): datos públicos de Priors con caché de 6 h y el plan de Claude del credentials (sólo
  // `subscriptionType` y `rateLimitTier`). Aislado (pruebas, capturas) no sale a la red salvo con PRIORS_URL; si falla, caché o nada.
  const sinRedPlanes = () => (process.env.HILOS_PRUEBA === "1" || process.env.HILOS_CAPTURA === "1" || process.env.HILOS_BENCH === "1") && !process.env.PRIORS_URL;
  manejar("planes:leer", () => vistaPlanes({ sinRed: sinRedPlanes() }));
  // «Qué modelo conviene»: sólo lee cachés (o la foto de AA); se repinta con el mismo `reparto:tablaNueva`.
  manejar("curva:leer", () => vistaCurva());
  // Igual que AA: al arrancar y cada hora se refresca de fondo (la caché vale 6 h); si se bajó algo nuevo, Ajustes abierto se repinta.
  const alDiaPlanes = async () => {
    if (sinRedPlanes()) return;
    if ((await refrescarPlanes()).nuevo) enviar("reparto:tablaNueva", null);
  };
  void alDiaPlanes().catch(silencio("planes"));
  setInterval(() => void alDiaPlanes().catch(silencio("planes")), 3_600_000).unref();
  manejar("opencode:estado", () => asegurarEvitarEntrenan().then(() => vistaOpencode()));
  manejar("opencode:actualizar", () => actualizarOpencode());
  // OpenCode Go (plan pago, apagado por defecto): el plan y los topes por modelo; elegir el plan es sólo de la PC (`SOLO_PC_TAILNET`).
  // Los topes se leen de opencode.ai/go al arrancar y cada día (caché en el estado de trama; sin red queda el respaldo go-topes.json).
  if (!aislado()) {
    mantenerTopesGo();
    alSalir(tablero.programarRespuestasDelPanel({ alFallo: silencio("tablero-panel") }));
    alSalir(tablero.programarVencerDiario({ marca: path.join(ESTADO, "tablero-vencer-ultimo"), alFallo: silencio("tablero-vencer") }));
  }
  manejar("opencode:plan", () => vistaPlanGo());
  manejar("opencode:planGuardar", async (_e, plan: unknown) => {
    await guardarPlanOpencode(plan);
    return vistaPlanGo();
  });
  // NVIDIA NIM (gratis, con clave propia; la clave se guarda por `dsh:clave`): el estado, qué modelos ofrece reparto y la prueba mínima.
  manejar("nvidia:estado", () => estadoNim());
  manejar("nvidia:modelos", async (_e, lista: unknown) => {
    await guardarModelosNim(lista);
    return estadoNim();
  });
  manejar("nvidia:probar", () => probarNim());
  manejar("ramas:brief", (_e, hs: Parameters<typeof briefRamas>[0]) => briefRamas(hs));
  manejar("hilo:retomar", (_e, h: Parameters<typeof retomarDatos>[0]) =>
    retomarDatos({
      id: h?.id,
      proyecto: h?.proyecto,
      rama: h?.rama ?? null,
      commits: h?.commits,
      tarea: h?.tarea,
      resultado: h?.resultado ?? null,
      decision: h?.decision ?? null,
      estado: h?.estado,
    }),
  );
  manejar("hilo:pasar", (_e, h: Parameters<typeof pasarALider>[0]) =>
    pasarALider({
      id: h?.id,
      proyecto: h?.proyecto,
      rama: h?.rama ?? null,
      commits: h?.commits,
      tarea: h?.tarea,
      resultado: h?.resultado ?? null,
      decision: h?.decision ?? null,
    }),
  );

  manejar("leidos:leer", () => leerLeidos());
  manejar("leidos:marcar", (_e, id: string, ts: number) => {
    // Archivar o cerrar un chat lo anota como `settle:<sid>` (`SETTLE`, src/barra/arbol.ts), también el de terminal o el de otra máquina:
    // ahí se suelta si estaba fijado arriba. Con 0 es desarchivar y no lo vuelve a fijar.
    if (typeof id === "string" && id.startsWith("settle:") && ts > 0) void nombresChats.anclar(id.slice("settle:".length), false).catch(silencio("nombres"));
    return marcarLeido(id, ts);
  });
  alSalir(guardarYa);
  // «Mientras dormías»: la ventana y el celular avisan cuándo la persona usa Trama.
  manejar("presencia:tocar", () => tocarPresencia());
  // B20: títulos, carpetas de líderes y carpetas con los terminados ocultos (nombres.json).
  const nombres = nombresChats;
  // Mover, renombrar u ocultar en una ventana se ve en las demás y en el celular sin recargar.
  nombres.alCambiar((c, junto) => (junto ? enviarJunto("nombres:cambio", c) : enviar("nombres:cambio", c)));
  manejar("nombres:leer", () => nombres.leer());
  // El título sale del motor ya puesto en el líder (statusline.ts): se vuelve a mandar para que también lo vea quien mira desde otra máquina.
  manejar("nombres:titulo", (_e, id: unknown, titulo: unknown) => nombres.titulo(id, titulo).then(() => void avisarSl().catch(silencio("nombres"))));
  manejar("nombres:proyecto", (_e, sid: unknown, slug: unknown, fijada?: unknown) => nombres.proyecto(sid, slug, fijada));
  manejar("nombres:oculto", (_e, slug: unknown, si: unknown) => nombres.oculto(slug, si));
  manejar("nombres:anclar", async (_e, sid: unknown, si: unknown, ts?: unknown) => {
    let chat = sid;
    // Con hora viene de otra máquina, que pudo no enterarse de que ese chat siguió en uno limpio: va al que sigue.
    // Un «soltar» repetido no: el de antes ya se soltó y el que sigue puede estar fijado por su cuenta.
    if (typeof ts === "number" && (si || (!(await nombres.leer()).anclados.includes(String(sid)) && !(await nombres.yaSoltado(String(sid), ts))))) {
      // Una hora adelantada no dice nada de cuándo fue: va al chat vigente.
      const cuando = ts > Date.now() + MARGEN_HORA ? 0 : ts;
      for (const s of leerSigue(ESTADO)) {
        if (s.de !== chat || (si && cuando > s.ts * 1000)) continue;
        // Ya se hizo, o se soltó después: no toca al que sigue.
        if (await nombres.yaSoltado(s.de, ts)) return;
        chat = s.a;
      }
    }
    return nombres.anclar(chat, si, ts);
  });
  // El orden que se puso arrastrando: se le avisa a la ventana y al celular, así ninguno pisa al otro con uno viejo.
  manejar("nombres:orden", async (_e, orden: unknown) => enviar("nombres:orden", (await nombres.orden(orden)).orden));
  // Las carpetas a las que se puede mover un líder: los proyectos del registry.
  manejar("proyectos:carpetas", destinos);
  // Cómo se ve cada carpeta que trae `titulo` en el registry (slug → título); a `pa` va el nombre.
  // Con qué nombre anota el tablero cada carpeta (nombre del registry, alias incluidos → slug): para Iniciar una tarea.
  manejar("proyectos:nombres", () => slugsPorNombre());
  manejar("proyectos:titulos", async () => Object.fromEntries((await registro()).flatMap((p) => (p.titulo ? [[p.slug, p.titulo]] : []))));
  manejar("preferencias:leer", () => leerPreferencias());
  manejar("preferencias:effort", (_e, modelo: string, effort: string) => guardarEffort(modelo, effort));
  manejar("preferencias:idioma", (_e, idioma: unknown) => guardarIdioma(idioma));
  manejar("preferencias:apariencia", (_e, a: unknown) => guardarApariencia(a));
  manejar("preferencias:tiernos", (_e, si: unknown) => guardarTiernos(si));
  manejar("preferencias:avisarEspera", (_e, si: unknown) => guardarAvisarEspera(si));
  manejar("preferencias:sinContestar", async (_e, x: unknown) => {
    const c = await guardarSinContestar(x);
    await sinContestar.reprogramar();
    return c;
  });
  manejar("preferencias:datosApagado", (_e, proveedor: unknown, si: unknown) => guardarDatosApagado(proveedor, si));
  manejar("preferencias:vidrio", (_e, si: unknown) => guardarVidrio(si));
  manejar("preferencias:avisarWorkers", (_e, si: unknown) => guardarAvisarWorkers(si));
  manejar("preferencias:terminalAgentes", (_e, t: unknown) => guardarTerminalAgentes(t));
  manejar("preferencias:avisoLider", (_e, v: unknown) => guardarAvisoLider(v));
  manejar("preferencias:cacheVencida", (_e, v: unknown) => guardarCacheVencida(v));
  manejar("preferencias:consumo", (_e, si: unknown) => guardarConsumo(si));
  manejar("preferencias:bienvenidaPendiente", () => bienvenidaPendiente());
  manejar("preferencias:bienvenida", (_e, si: unknown) => guardarBienvenida(si));
  manejar("preferencias:guias", () => guiasEstado());
  manejar("preferencias:guiasOp", (_e, op: unknown) => guardarGuias(op));
  // Las novedades de cada versión (CHANGELOG.md del build + la última que se cerró con «Listo»): ventana y celular.
  manejar("novedades:leer", (_e, idioma: unknown) => leerNovedades(typeof idioma === "string" ? idioma : undefined));
  manejar("novedades:cerrar", (_e, version: unknown, cual: unknown) => cerrarNovedades(version, cual));
  // El panel de consumo: qué líderes y workers mira; al ocultarlo se suelta todo.
  manejar("consumo:mirar", (_e, pedido: unknown) => consumo.mirar(pedido));
  manejar("consumo:soltar", () => consumo.soltar());
  // La vista de un worker: sus pasos, del transcript. Cada vista (la ventana, cada celular) mira uno; los cambios llegan por "pasos:cambio".
  // `adelantar`: sólo dejarlo leído (el puntero sobre su fila), sin pasar a mirarlo.
  manejar("pasos:mirar", (e, id: unknown, adelantar?: unknown) => (adelantar === true ? pasos.adelantar(id) : pasos.mirar(quien(e), id)));
  manejar("pasos:soltar", (e) => pasos.soltar(quien(e)));
  manejar("worker:vivo", async (e, id: unknown) => workerVivo.leer(id, await zonaDe(e)));

  // Sólo los campos que hacen falta: el resto del hilo no cruza.
  manejar("pa:cerrar", (_e, h: Cerrable) =>
    mientrasIntegra(String(h?.proyecto), () => cerrar({ id: h?.id, proyecto: h?.proyecto, rama: h?.rama ?? null, origen: h?.origen ?? null })),
  );
  manejar("pa:hilo", (_e, x: { id: string; n?: number; antes?: number | null; sinImagenes?: unknown; soloImagenes?: unknown }) =>
    conversacion({
      id: x?.id,
      n: x?.n,
      antes: x?.antes ?? null,
      ...(x?.sinImagenes === true ? { sinImagenes: true } : {}),
      ...(x?.soloImagenes === true ? { soloImagenes: true } : {}),
    }),
  );
  manejar("pa:parar", (_e, id: string) => parar({ id }));
  // Los logos de las carpetas: sin Electron no se achican (van enteros los chicos); la app todo en uno pone su achicador (`ponerAchicador`).
  manejar("proyectos:iconos", async (e) => {
    const zona = await zonaDe(e);
    return iconosDe(await registro(), achicador, zona && ((archivo: string) => seVeDeLejos(archivo, zona)));
  });

  // Líderes de la app: lo del stream va tal cual; un cambio de estado relee la lista.
  lider.alEvento((sid, e) => {
    movio(sid);
    enviar("lider:evento", { sid, e });
    // El reloj del aviso «sin contestar»: arranca al terminar el turno o al quedar una pregunta, y se corta con otro turno.
    // Un turno que termina con una pregunta todavía abierta es una pregunta sin contestar.
    const abiertas = e.tipo === "fin" ? lider.preguntasChat.sueltas(sid).flatMap((p) => (p.preguntas ?? []).filter((q) => !p.contestadas?.[q.question]).map((q) => q.question)) : [];
    if (e.tipo === "fin") abiertas.length ? sinContestar.pregunto(sid, abiertas.join(" ")) : sinContestar.termino(sid);
    if (e.tipo === "fin") {
      if (paradosPorElDueno.delete(sid) || e.error === null) errorDeFin.delete(sid);
      else errorDeFin.set(sid, e.error);
    }
    if (e.tipo === "permiso" && !e.suelta) sinContestar.pregunto(sid, e.preguntas?.map((q) => q.question).join(" ") ?? null);
    if (e.tipo === "permisoFuera" || (e.tipo === "estado" && e.ocupado)) sinContestar.cancelar(sid);
    if (e.tipo === "fin") {
      if (compactandoQuieto.has(sid)) compactandoQuieto.set(sid, "hecho");
      mirarQuieto(sid);
    }
    if (e.tipo === "estado" && e.ocupado) {
      if (compactandoQuieto.get(sid) === "hecho") compactandoQuieto.delete(sid);
      quieto.soltar(sid);
    }
    if (e.tipo === "aviso" && e.aviso.clase === "limite" && !e.aviso.cierre) revisarCierrePronto();
    try {
      mirarRechazo(sid, e);
    } catch (err) {
      silencio("cierre-chats")(err);
    }
    // Terminó el turno de un chat que cerraba por cupo: la tarjeta pasa de «Cerrando…» a «cerré en este punto».
    if (e.tipo === "estado" || e.tipo === "salio") cierreChats.revisar();
    // Quedó libre (fin del turno, Parar, el proceso salió): sale lo que esperaba en la cola.
    if (e.tipo === "estado" && !e.ocupado) void leerCola().then(() => cola.libre(sid));
    // El eco del CLI: lo que estaba en camino a mitad del turno entró (recién ahora va al chat y deja el disco). El fin del turno, lo que salió como uno propio.
    if (e.tipo === "entregado") void leerCola().then(() => cola.entro(sid, e.texto));
    if (e.tipo === "fin") {
      void leerCola().then(() => {
        cola.finTurno(sid);
        if (!e.error) {
          const auto = lider.planAutoNotaCompactar(sid);
          if (auto) {
            const { item } = lider.paraCola({ sid, texto: auto.texto, modelo: auto.modelo, effort: auto.effort });
            cola.encolarPrimero(sid, { ...item, aviso: true, solo: true });
          }
        }
      });
    }
    // Empezó o terminó un turno: lo que esperaba a su próximo turno (o su vuelta) puede salir.
    if (e.tipo === "estado") conAvisos(() => avisosL.entregar(sid));
  });
  lider.alCambiar(() => {
    cierreChats.revisar();
    conAvisos(() => avisosL.entregar());
    void avisarSl();
    cambioLider();
  });
  // El cierre por cupo en cada chat (la tarjeta del chat): lo que hay, y el interruptor «Retomar solo cuando vuelva el cupo».
  manejar("lider:cierres", () => cierreChats.lista());
  manejar("lider:cierreRetomar", (_e, x: { sid: string; on: boolean }) => cierreChats.ponerRetomar(String(x?.sid), x?.on === true));
  // Lo que manda la persona lleva una `clave` por mensaje (src/datos/envio-unico.ts): si la red se cortó y lo reintenta, por cualquiera de
  // los tres canales, no entra dos veces; con `lider:nuevo` no abre dos chats. Sin clave (una ventana vieja) todo sigue como antes.
  const envios = porClaveDeLider();
  // La ventana ya dibujó el reintento como un turno nuevo: si no hay ninguno corriendo se lo cierra, y relee la conversación.
  const cerrarRepetido = (de: string) => {
    const proc = lider.procDe(de);
    if (proc?.ocupado) return;
    enviar("lider:evento", { sid: de, e: { tipo: "estado", ocupado: false, vivo: !!proc } });
    enviar("lider:evento", { sid: de, e: { tipo: "fin" } });
  };
  const unaVez = <T>(x: { sid?: unknown; clave?: unknown }, hacer: () => Promise<T>): Promise<T> => {
    const sid = String(x?.sid);
    const { p, repetida } = envios(sid, x?.clave, hacer);
    if (!repetida) return p;
    return p.then((r) => {
      cerrarRepetido(typeof r === "string" && r ? r : sid);
      return r;
    });
  };
  // Las claves que abrieron un chat quedan además en disco: la aplicación se puede reiniciar antes de contestar.
  const archivoNuevos = path.join(ESTADO, "envios-nuevos.json");
  const chatsNuevos = clavesEnDisco({
    leer: () => leerSiEsta(archivoNuevos),
    escribir: (json) => escribirAtomico(archivoNuevos, json, { firme: true }),
    fallo: silencio("envios-nuevos"),
  });
  // Todavía no hay líder: la clave de un chat nuevo vale en un casillero propio.
  manejar("lider:nuevo", (e, x: { modelo: string; effort: string; texto: string; imagenes?: unknown; modo?: string; rol?: string; carpeta?: unknown; auto?: unknown; cuenta?: unknown; ultracode?: unknown; fast?: unknown; clave?: unknown; desde?: unknown }) =>
    unaVez({ sid: "nuevo", clave: x?.clave }, async () => {
      const antes = await chatsNuevos.buscar(x?.clave);
      if (antes) {
        cerrarRepetido(antes);
        return antes;
      }
      const sid = await lider.nuevo({ modelo: x?.modelo, effort: x?.effort, texto: x?.texto, imagenes: x?.imagenes, modo: x?.modo, rol: x?.rol, carpeta: x?.carpeta, auto: x?.auto, cuenta: x?.cuenta, ultracode: x?.ultracode, fast: x?.fast, desde: await aparatoDelPedido(e, x?.desde) });
      await chatsNuevos.anotar(x?.clave, sid);
      return sid;
    }),
  );
  manejar("lider:mandar", (e, x: { sid: string; texto: string; imagenes?: unknown; modelo: string; effort: string; empezar?: unknown; preguntas?: unknown; clave?: unknown; desde?: unknown }) => unaVez(x, async () => {
    sinContestar.cancelar(String(x?.sid));
    escribioPersona(String(x?.sid));
    contestarEspera(String(x?.sid));
    const nota = await notaDeChat(String(x?.sid), String(x?.texto ?? ""), escribioEnChat(x));
    return lider.mandar({ sid: x?.sid, texto: x?.texto, imagenes: x?.imagenes, modelo: x?.modelo, effort: x?.effort, empezar: x?.empezar, ...nota, desde: await aparatoDelPedido(e, x?.desde) });
  }));
  // "Mandar ya" (lo que la cola hace por defecto, sin agrupar): a mitad de un turno (`lider.mandarDirecto`); sin turno en curso es un `mandar` normal.
  manejar("lider:mandarYa", (e, x: { sid: string; texto: string; imagenes?: unknown; modelo: string; effort: string; preguntas?: unknown; clave?: unknown; desde?: unknown }) => unaVez(x, async () => {
    escribioPersona(String(x?.sid));
    contestarEspera(String(x?.sid));
    const nota = await notaDeChat(String(x?.sid), String(x?.texto ?? ""), escribioEnChat(x));
    return lider.mandarDirecto({ sid: x?.sid, texto: x?.texto, imagenes: x?.imagenes, modelo: x?.modelo, effort: x?.effort, ...nota, desde: await aparatoDelPedido(e, x?.desde) });
  }));
  // Editar y Volver acá: seguir desde un mensaje anterior de la conversación (`lider.rebobinar`); Ramificar: un líder nuevo hasta ese mensaje.
  manejar("lider:rebobinar", (e, x: { sid: string; uuid: string; texto: string; imagenes?: unknown; modelo: string; effort: string; previa?: boolean; clave?: unknown; desde?: unknown }) => unaVez(x, async () => {
    sinContestar.cancelar(String(x?.sid));
    escribioPersona(String(x?.sid));
    contestarEspera(String(x?.sid));
    // Las preguntas hechas después de ese mensaje dejan de estar en la conversación: no quedan abiertas.
    if (lider.preguntasChat.haySueltas(String(x?.sid))) {
      const ms = (await lider.conversacionLider({ sid: String(x?.sid), n: 500 })).mensajes;
      const k = ms.findIndex((m) => m.uuid === x?.uuid);
      if (k >= 0) lider.preguntasChat.quitar(String(x?.sid), new Set(ms.slice(k + 1).flatMap((m) => (m.det ?? []).flatMap((q) => q.id ?? []))));
    }
    return lider.rebobinar({ sid: x?.sid, uuid: x?.uuid, texto: x?.texto, imagenes: x?.imagenes, modelo: x?.modelo, effort: x?.effort, previa: x?.previa, desde: await aparatoDelPedido(e, x?.desde) });
  }));
  manejar("lider:ramificar", (_e, x: { sid: string; uuid: string; modelo: string; effort: string }) =>
    lider.ramificar({ sid: x?.sid, uuid: x?.uuid, modelo: x?.modelo, effort: x?.effort }),
  );
  // «Seguir con otro modelo» (#1791): un líder nuevo, en la misma carpeta, que arranca con el resumen de traspaso de éste. Devuelve su sid.
  manejar("lider:revisarPlan", (_e, x: { sid: string; id: string; modelo: string; effort: string; nombre?: string }) => lider.revisarPlanLider({ sid: x?.sid, id: x?.id, modelo: x?.modelo, effort: x?.effort, nombre: x?.nombre }));
  manejar("lider:revisionDe", (_e, sid: unknown) => lider.revisionDe(String(sid)));
  manejar("lider:revisionCancelar", (_e, sid: unknown) => lider.cancelarRevision(String(sid)));
  manejar("lider:revisionReintentar", (_e, sid: unknown) => lider.reintentarRevision(String(sid)));
  manejar("lider:revisionDescartar", (_e, sid: unknown) => lider.descartarRevision(String(sid)));
  // Modo debate de la revisión de un plan (debate.ts): 2 o 3 modelos, en rondas; cada turno viaja por el evento `debate:turno`.
  lider.ponerAvisoDebate((e) => enviar("debate:turno", e));
  manejar("debate:iniciar", (_e, x: { sid: string; id: string; participantes: { modelo: string; effort: string; nombre?: string }[]; rondas?: number; informe?: boolean }) =>
    lider.iniciarDebatePlan({
      sid: String(x?.sid),
      id: String(x?.id),
      participantes: Array.isArray(x?.participantes) ? x.participantes.map((p) => ({ modelo: String(p?.modelo ?? ""), effort: String(p?.effort ?? ""), nombre: String(p?.nombre ?? "") })) : [],
      rondas: x?.rondas,
      informe: x?.informe !== false,
    }),
  );
  manejar("debate:estado", (_e, sid: unknown) => lider.debateDe(String(sid)));
  manejar("debate:responder", (_e, x: { sid: string; respuesta: string | null }) => lider.responderDebate(String(x?.sid), x?.respuesta));
  manejar("debate:cortar", (_e, sid: unknown) => lider.cortarDebate(String(sid)));
  manejar("debate:cancelar", (_e, sid: unknown) => lider.cancelarDebate(String(sid)));
  manejar("debate:descartar", (_e, sid: unknown) => lider.descartarDebate(String(sid)));
  // La revisión de un plan entra en la conversación del líder por su cola (como un mensaje de otro agente): nunca se rechaza porque esté respondiendo.
  lider.ponerEntregaRevision(async (sid, texto) => {
    const sel = await lider.seleccionGuardadaDe(sid);
    if (!sel) throw errorT("main.mcpLiderDesconocido", { v: sid.slice(0, 40) });
    const { item } = lider.paraCola({ sid, texto, modelo: sel.modelo, effort: sel.effort || "medium" });
    contestarEspera(sid);
    await leerCola();
    cola.encolar(sid, item);
  });
  manejar("lider:revisores", async (_e, ids: unknown) => {
    const lista = Array.isArray(ids) ? ids.filter((i): i is string => typeof i === "string") : [];
    // ChatGPT sólo si codex está instalado y con sesión (un proceso corto, y sólo si la lista trae un modelo de ChatGPT).
    return revisoresPermitidos(lista, excluirGuardado(), lista.some((i) => claseDeModelo(i) === "codex") && (await codexListo()));
  });
  // Con `no` (cuántas compactaciones lleva) no abre nada: es «Ahora no».
  manejar("lider:limpio", (_e, sid: unknown, no?: unknown) => (typeof no === "number" ? lider.descartarLimpio(String(sid), no) : seguirLimpio(String(sid))));
  manejar("lider:escribiendo", (_e, x: { sid?: unknown; vista?: unknown; hay?: unknown }) => escribiendo.anotar(String(x?.sid), String(x?.vista ?? "").slice(0, 64), x?.hay === true));
  manejar("lider:seguirCon", async (_e, x: { sid: string; modelo: string; effort: string }) => {
    const nuevo = await lider.seguirCon({ sid: x?.sid, modelo: x?.modelo, effort: x?.effort });
    // Recién con el nuevo abierto: el trabajo sigue ahí, y el de antes no se retoma al volver el cupo.
    cierreChats.olvidar(String(x?.sid));
    return nuevo;
  });
  // Puntos de control por turno (#1787): los de una conversación, el diff de uno y volver a antes de él (puntos.ts).
  manejar("lider:puntos", async (e, sid: string) => lider.puntosDe(String(sid), await zonaDe(e)));
  manejar("lider:puntoDif", async (e, x: { sid: string; id: string; ruta?: string }) => lider.puntoDif({ sid: String(x?.sid), id: String(x?.id), ruta: typeof x?.ruta === "string" ? x.ruta : undefined }, await zonaDe(e)));
  manejar("lider:puntoVolver", (_e, x: { sid: string; id: string }) => lider.puntoVolver({ sid: String(x?.sid), id: String(x?.id) }));
  // El usuario abrió la conversación de un líder que lo esperaba (o la tiene a la vista y volvió a la ventana).
  manejar("lider:visto", (_e, sid: string) => verEspera(String(sid)));
  // Un archivo que no es imagen: a `adjuntos/` del estado propio; el mensaje lleva su ruta.
  const delHistorial = async (s: string) => (await vistasHistorial()).vistas.some((v) => v.sid === s);
  const autorizarImagen = crearAutorizadorImagenes({
    proyectos: TRANSCRIPTS,
    paState: PA_STATE,
    leerTablero: () => tablero.leerVista(),
    delLider: (s, r) => lider.imagenDelLider(s, r, delHistorial),
    esLider: (s) => lider.esChatDeLider(s, delHistorial)(),
    workerVivoPaso: async (id) => (await workerVivo.leer(id))?.paso ?? null,
    workersVivosDe: (s) =>
      ultimosHilos
        .filter((h) => h.jefe_id === s && (h.estado === "trabajando" || h.estado === "colgado") && typeof h.id === "string")
        .map((h) => h.id as string),
  });
  // Una imagen que nombra un líder, un worker, un subagente o el tablero (imagen-local.ts): ruta absoluta de una imagen, sólo lectura.
  // Si llega un id de máquina sin enrutar (sin maquinas.json), nunca se lee del disco de acá; si llega `{ siMtime }`, valida sin reenviar bytes.
  // `sid`: el chat, worker o subagente que la muestra. Desde lejos, lo de fuera de la zona se ve sólo si `autorizarImagen` la aprueba.
  manejar("imagen:leer", async (e, ruta: unknown, extra?: unknown, sid?: unknown, opts?: unknown) => {
    if (typeof extra === "string" && extra) return null;
    const objExtra = extra && typeof extra === "object" ? (extra as { siMtime?: unknown; ancho?: unknown; cuadro?: unknown; conMeta?: unknown; conMotivo?: unknown }) : null;
    const objOpts = opts && typeof opts === "object" ? (opts as { siMtime?: unknown; ancho?: unknown; cuadro?: unknown; conMeta?: unknown; conMotivo?: unknown }) : null;
    const siMtime = typeof objExtra?.siMtime === "number" ? objExtra.siMtime : typeof objOpts?.siMtime === "number" ? objOpts.siMtime : undefined;
    const ancho = typeof objExtra?.ancho === "number" ? objExtra.ancho : typeof objOpts?.ancho === "number" ? objOpts.ancho : undefined;
    const cuadro = objExtra?.cuadro === true || objOpts?.cuadro === true;
    const conMeta = objExtra?.conMeta === true || objOpts?.conMeta === true;
    const conMotivo = objExtra?.conMotivo === true || objOpts?.conMotivo === true;
    const id = typeof sid === "string" && sid ? sid : null;
    const puesta = () => autorizarImagen(id, ruta).catch(() => false);
    return leerImagenConMtime(ruta, { siMtime, ancho, cuadro, conMeta, conMotivo, zona: await zonaDe(e), puesta });
  });
  // Un archivo que leyó, escribió o editó un worker, un subagente o un líder, para el visor (archivo-ver.ts): ruta absoluta, sólo lectura; `null` si ya no está.
  manejar("archivo:ver", async (e, ruta: unknown, sid?: unknown) => {
    const id = typeof sid === "string" && sid ? sid : null;
    return leerArchivoVisto(ruta, undefined, undefined, await zonaDe(e), () => autorizarImagen(id, ruta).catch(() => false));
  });
  // Un audio o un video (medio-servir.ts): los bytes van por partes, por `/medio` o por el protocolo de la ventana; los permisos son
  // los de las imágenes. Por el canal sólo se pregunta por qué no se pudo (`null`: se puede leer, así que es el formato).
  medioDe = async (e, ruta, sid) => {
    const id = typeof sid === "string" && sid ? sid : null;
    return abrirMedio(ruta, { zona: await zonaDe(e), puesta: () => autorizarImagen(id, ruta).catch(() => false) });
  };
  manejar("medio:motivo", async (e, ruta: unknown, sid?: unknown) => {
    const m = await medioDe!(e, ruta, sid);
    if ("motivo" in m) return m.motivo;
    await m.f.close().catch(() => {});
    return null;
  });
  // Cuáles de estas rutas existen y si son archivo o carpeta (archivo-existe.ts): para volver tocable un nombre suelto del chat.
  manejar("archivo:existen", async (e, rutas: unknown) => tiposDeRutas(rutas, undefined, undefined, await zonaDe(e)));
  // El final de la salida de una tarea de fondo (tarea-salida.ts): sólo archivos `tasks/*.output` del harness, con tope de bytes; `null` si no hay.
  manejar("tarea:salida", (_e, ruta: unknown) => leerSalidaTarea(ruta));
  manejar("lider:archivo", (_e, x: unknown) => guardarArchivo(path.join(ESTADO, "adjuntos"), x));
  // Dictar: el WAV de la caja (16 kHz mono) → `handy --transcribe-file`; el texto vuelve al borrador, no se manda solo.
  // Con el modelo elegido en Ajustes (`--model`); sin elegir, Turbo si Handy lo tiene bajado (dictado-modelos.ts).
  manejar("dictado:transcribir", async (_e, x: unknown) =>
    transcribir(x, { dir: carpetaLocal(), modelo: (await leerPreferencias()).dictadoModelo, porDefecto: MODELO_TURBO }),
  );
  // Ajustes: qué modelos de Handy hay en esta máquina y cuál rige; elegir uno lo guarda en preferencias.json.
  const modelosDeDictado = async () => modelosDictado({ elegido: (await leerPreferencias()).dictadoModelo ?? MODELO_TURBO });
  manejar("dictado:modelos", () => modelosDeDictado());
  manejar("dictado:elegirModelo", async (_e, id: unknown) => {
    await guardarDictadoModelo(id);
    return modelosDeDictado();
  });
  // Los modelos locales: el contexto (`-c`) de cada uno, la cuenta de la VRAM y Probar (que SÍ usa la GPU: sólo con el clic).
  manejar("locales:leer", () => leerLocales());
  manejar("locales:guardar", (_e, x: unknown) => guardarLocal(x));
  manejar("locales:probar", (_e, x: unknown) => probarLocal(x));
  // Lo que hay instalado o andando en esta máquina (units, puertos, GGUF, arneses): sólo se lee, no arranca nada.
  manejar("locales:detectar", () => detectarLocales());
  // Prender o apagar el servicio (unit de systemd) de un modelo detectado: SÍ toca la GPU, sólo con el clic (la ventana pide confirmar antes).
  manejar("locales:prender", (_e, unit: unknown) => controlarServidorLocal("prender", unit));
  manejar("locales:apagar", (_e, unit: unknown) => controlarServidorLocal("apagar", unit));
  // Quién tiene la GPU y cómo liberarla (CLI `vram` (PATH o HILOS_VRAM)): la lista no toca nada; `vram:liberar` SÍ para un servicio, sólo con el clic.
  manejar("vram:leer", () => leerVram());
  manejar("vram:liberar", (_e, x: unknown) => liberarVram(x));
  manejar("lider:parar", (_e, sid: string) => {
    paradosPorElDueno.add(String(sid));
    cierreChats.paro(String(sid));
    return lider.parar(String(sid));
  });
  manejar("lider:frenarTarea", (_e, sid: unknown, tarea: unknown) => lider.frenarTarea(String(sid), String(tarea)));
  // "Cerrar y parar todo" con la ventana como cliente: la ventana se lo pide al motor (no existe por red: SOLO_VENTANA).
  manejar("app:pararTodo", (_e, forzar: unknown) => pararTodo(forzar === true));
  manejar("lider:modo", (_e, x: { sid: string; modo: string }) => lider.cambiarModo(String(x?.sid), x?.modo));
  // La cuenta de Claude de ese líder (la elige la persona; nunca cambia sola): se aplica en el próximo mensaje (`lider.cambiarCuenta`).
  manejar("lider:cuenta", async (_e, x: { sid: string; cuenta: unknown }) => {
    const sid = String(x?.sid);
    await lider.cambiarCuenta(sid, x?.cuenta);
    cierreChats.revisarIdentidad(sid, identidadParaCierre(sid, await lider.lideresApp()));
  });
  manejar("lider:ausencia", (_e, x: { sid: string; ausencia?: unknown }) => lider.cambiarAusencia(String(x?.sid), x?.ausencia ?? null).then((r) => (mirarQuieto(String(x?.sid)), r)));
  manejar("lider:extras", (_e, x: { sid: string; ultracode?: unknown; fast?: unknown }) => lider.cambiarExtras(String(x?.sid), { ultracode: x?.ultracode, fast: x?.fast }));
  manejar("lider:permiso", async (e, x: { sid: string; id: string; ok: boolean; mensaje?: string; respuestas?: unknown; desde?: unknown }) => {
    const sid = String(x?.sid);
    // La respuesta a una suelta viaja como mensaje: sin a quién mandárselo no se la da por contestada.
    const sel = x?.ok === true && lider.esPreguntaSuelta(sid, String(x?.id)) ? await lider.seleccionGuardadaDe(sid) : null;
    if (!sel && x?.ok === true && lider.esPreguntaSuelta(sid, String(x?.id))) throw errorT("main.noEsDeLaApp");
    // Contestó el pedido: no queda nada sin contestar (el fin del turno vuelve a armar el reloj).
    sinContestar.cancelar(String(x?.sid));
    const nuevas = lider.responderPermiso(String(x?.sid), String(x?.id), {
      ok: x?.ok === true,
      mensaje: typeof x?.mensaje === "string" ? x.mensaje : undefined,
      respuestas: x?.respuestas,
    });
    // Una pregunta suelta (se le había escrito otra cosa en el chat): ya nadie espera el resultado, la respuesta le llega como un mensaje.
    if (!nuevas || !sel) return;
    const { item } = lider.paraCola({ sid, texto: mensajeDeRespuesta(nuevas), modelo: sel.modelo, effort: sel.effort || "medium" });
    const desde = await aparatoDelPedido(e, x?.desde);
    await leerCola();
    cola.encolar(sid, { ...item, ...(desde ? { desde } : {}) });
  });
  manejar("lider:pendientes", (_e, sid: string) => lider.pendientes(String(sid)));
  manejar("lider:foto", (_e, sid: string) => lider.foto(String(sid)));
  manejar("lider:comandos", () => lider.comandosConocidos());
  manejar("lider:estilos", () => lider.estilosConocidos());
  manejar("lider:estilo", (_e, x: { sid: string; estilo: string }) => lider.ponerEstilo(String(x?.sid ?? ""), x?.estilo));
  // Un error del renderer (la ventana o el celular): al log, acotado (quien lo manda no es de fiar en tamaño).
  manejar("bitacora:escribir", (e, x: { donde?: unknown; detalle?: unknown }) => {
    if (privadoAbierta()) return;
    const donde = String(x?.donde ?? "?").slice(0, 60);
    log.escribir("error", `renderer/${quien(e)} ${donde}`, String(x?.detalle ?? "").slice(0, 8192));
  });
  // El cartel "Hay una actualización disponible": también desde el celular (reinicia la trama de la PC, no corta nada).
  // "PC apagada · Prender" (en la otra máquina): sin PC configurada contesta null y la interfaz no muestra nada.
  manejar("pc:leer", () => (pc ? pc.leer() : null));
  manejar("pc:prender", () => (pc ? pc.prender() : null));
  manejar("reinicio:leer", () => reinicio?.estado() ?? SIN_REINICIO);
  manejar("reinicio:pedir", (_e, igual: unknown) => void reinicio?.pedir(igual === true));
  manejar("reinicio:cancelar", () => void reinicio?.cancelar());
  // Lo escrito sin mandar, en disco (borradores.ts): la ventana lo pide al abrir y manda la foto con cada cambio.
  manejar("borradores:leer", () => borradores.leer());
  manejar("borradores:guardar", (_e, foto: unknown) => borradores.guardar(foto).catch(silencio("borradores")));
  // Una imagen pegada, a su archivo por hash (una vez por imagen): devuelve el hash y la foto guarda sólo la referencia.
  manejar("borradores:imagen", (_e, tipo: unknown, datos: unknown) => borradores.guardarImagen(tipo, datos));
  manejar("lider:cerrar", async (_e, sid: string, motivo?: unknown) => {
    sinContestar.cancelar(String(sid));
    await cerrarLiderConCola(String(sid), motivo, { cerrar: lider.cerrar, vaciar: (s) => (cola.vaciar(s), cierreChats.olvidar(s)) });
    conAvisos(() => avisosL.entregar(String(sid)));
    // Queda anotado cómo salió (archivado o cerrado) para el historial de chats; un fallo del registro no frena el cierre.
    await cierres.anotar(String(sid), motivo).catch(silencio("historial-chats"));
  });
  manejar("lider:retomar", (_e, x: { sid: string; modelo: string; effort: string; nombre?: string }) => lider.retomar(x));
  // `n`: saltar a un mensaje lejano trae lo que falta de una (paginaDe lo acota a 500); sin él, la página de siempre.
  manejar("lider:conversacion", async (e, x: { sid: string; antes?: number | null; n?: number; sinImagenes?: unknown; soloImagenes?: unknown; soloConteo?: unknown; parcial?: unknown; antesUuid?: unknown; antesOffset?: unknown; parcialTotal?: unknown }) => {
    if (x?.soloConteo === true) return lider.conteoLider(String(x.sid));
    const p = {
      sid: x?.sid,
      n: Number(x?.n) > 0 ? Number(x.n) : 50,
      antes: x?.antes ?? null,
      ...(x?.sinImagenes === true ? { sinImagenes: true } : {}),
      ...(x?.parcial === true ? { parcial: true } : {}),
      ...(typeof x?.antesUuid === "string" ? { antesUuid: x.antesUuid } : {}),
      ...(typeof x?.antesOffset === "number" ? { antesOffset: x.antesOffset } : {}),
      ...(typeof x?.parcialTotal === "number" ? { parcialTotal: x.parcialTotal } : {}),
    };
    if (x?.soloImagenes === true) return lider.imagenesLider(p);
    const delHistorial = async (s: string) => (await vistasHistorial()).vistas.some((v) => v.sid === s);
    return lider.conversacionLider(p, { zona: await zonaDe(e), delHistorial });
  });
  manejar("lider:marcas", (_e, x: PedidoMarcas) =>
    lider.marcasLider({ sid: x?.sid, antes: x?.antes ?? null, parcial: x?.parcial === true, antesUuid: x?.antesUuid ?? null, antesOffset: x?.antesOffset, parcialTotal: x?.parcialTotal ?? null }));
  manejar("lider:mirar", (e, sid: string | null) => mirarTranscript(quien(e), sid ? String(sid) : null));
  manejar("lider:traer", (_e, x: { sid: string; modelo: string; effort: string; nombre?: string; modo?: string; cortar?: boolean }) => {
    verEspera(String(x?.sid));
    return lider.traer({ sid: x?.sid, modelo: x?.modelo, effort: x?.effort, nombre: x?.nombre, modo: x?.modo, cortar: x?.cortar === true });
  });
  // La cola: encolar, sacar, editar, ordenar, frenar su salida un rato, lo que hay (una vista que recién abre) y "ahora" (reintentar, o cortar el turno y que siga).
  manejar("lider:encolar", (e, x: { sid: string; texto: string; imagenes?: unknown; modelo: string; effort: string; modo?: string; nombre?: string; preguntas?: unknown; clave?: unknown; desde?: unknown }) => unaVez(x, async () => {
    sinContestar.cancelar(String(x?.sid));
    const { sid, item } = lider.paraCola(x ?? {});
    const [dicho] = escribioEnChat(x);
    escribioPersona(sid);
    contestarEspera(sid);
    const desde = dicho ? await aparatoDelPedido(e, x?.desde) : undefined;
    await leerCola();
    cola.encolar(sid, { ...item, ...(dicho ? { persona: dicho.ts } : {}), ...(desde ? { desde } : {}) });
  }));
  // Lo elegido en la caja (modelo y esfuerzo) de un líder de la app: el mensaje de la cola sale con lo vigente al desencolarse (cola.ts), y
  // el proceso vivo lo toma ya si se puede (`cambiarEnTurno`, también a mitad de un turno; si no, va con el próximo mensaje).
  manejar("lider:colaSeleccion", async (_e, x: { sid: string; modelo: string; effort: string }) => {
    const { sid, seleccion } = lider.paraSeleccion(x ?? {});
    cola.elegir(sid, seleccion);
    cierreChats.revisarIdentidad(sid, seleccion);
    await lider.cambiarEnTurno(sid, seleccion);
  });
  // El MCP de Trama (cli/mcp-trama.ts): otro líder o un worker le deja un mensaje a un líder. Entra por la misma cola que lo del usuario,
  // con el modelo y el esfuerzo del líder (los de su proceso, o los guardados si no tiene).
  // `clave` (acá y en `lider:abrirAgente`): única por llamada; repetida (un reintento) devuelve lo de la primera.
  const unaVezAgente = porClaveUnica();
  // `corrida`: lo manda ese worker, y va al líder que hoy lo tiene. Otro líder que sólo sabe el `sid` de un chat que siguió en uno limpio llega al nuevo.
  manejar("lider:encolarAgente", (_e, x: { sid?: unknown; lider?: unknown; corrida?: unknown; texto?: unknown; de?: unknown; clave?: unknown }) => unaVezAgente(x?.clave, async () => {
    // Por nombre (`lider`): si no es uno solo, tira con los candidatos y no sale nada. Por `sid`, lo de la bóveda no existe.
    const pedido = x?.lider === undefined ? String(x?.sid) : (await lideresMcp.resolverLider(depsLideres, x.lider)).sid;
    const sid = typeof x?.corrida === "string" ? jefeVigente(leerSigue(ESTADO), pedido, x.corrida) : x?.lider === undefined ? lider.ultimoDe(pedido) : pedido;
    if (lideresMcp.enBoveda((await lider.lideresApp()).find((l) => l.sid === sid)?.cwd, depsLideres.boveda)) throw errorT("main.mcpLiderDesconocido", { v: sid.slice(0, 40) });
    // Desde el celular (Remote Control): no se le escribe desde Trama. Sin este error la cola lo dejaría esperando para siempre.
    if (await lider.seguidoDesdeCelular(sid)) throw errorT("main.mcpLiderCelular", { v: sid.slice(0, 40) });
    const sel = await lider.seleccionGuardadaDe(sid);
    if (!sel) throw errorT("main.mcpLiderDesconocido", { v: sid.slice(0, 40) });
    // Sin `verEspera`: el aviso de que el chat espera a la persona no se apaga porque le escriba otro agente.
    const { cuerpo, remitente } = await deOtroAgente(x?.texto, x?.de);
    const { item } = lider.paraCola({ sid, texto: cuerpo, modelo: sel.modelo, effort: sel.effort || "medium" });
    await leerCola();
    cola.encolar(sid, { ...item, remitente });
    sinContestar.cancelar(sid);
    return { sid, nombre: lider.nombreDe(sid) };
  }));
  // El cuerpo sin el rótulo del MCP y quién lo manda; el nombre de un líder de la app es el que muestra la barra.
  const deOtroAgente = async (texto: unknown, de: unknown) => {
    const rotulo = sacarRotulo(String(texto ?? ""));
    const dado = limpiarRemitente(de ?? { nombre: rotulo?.nombre });
    const nombre = dado.sid ? (await depsLideres.lideres().catch(() => [])).find((l) => l.sid === dado.sid)?.nombre : undefined;
    return { cuerpo: rotulo ? rotulo.cuerpo : texto, remitente: nombre ? limpiarRemitente({ sid: dado.sid, nombre }) : dado };
  };
  // Lo que el MCP de Trama sabe de los líderes (lideres-mcp.ts): los de la app, con el nombre y la carpeta que muestra la barra.
  const depsLideres: lideresMcp.DepsLideres = {
    lideres: async () => {
      const [sl, propios, n] = await Promise.all([leerStatusline(), lider.lideresApp(), nombresChats.leer()]);
      const guardados = new Map(propios.map((g) => [g.sid, g]));
      return sl.lideres.lideres.flatMap((l) => {
        const g = guardados.get(l.id);
        // Los de la app, y los que se siguen desde el celular (sólo lectura, con su modelo del statusline).
        if (!g && !l.remota) return [];
        return [
          {
            sid: l.id,
            nombre: n.titulos[l.id] || l.nombre || g?.nombre || "",
            ...(g?.sigueEn ? { sigue: g.sigueEn.sid } : {}),
            proyecto: n.proyectos[l.id] || n.fijadas[l.id] || (g?.cwd ? l.proyecto : l.inferido || l.proyecto),
            modelo: g?.modelo ?? l.modelo ?? "",
            cwd: g?.cwd ?? l.cwd,
            remota: l.remota === true,
            ocupado: l.ocupado,
            pide: l.pide === true,
            vivo: l.vivo,
            actividad: l.actividad,
          },
        ];
      });
    },
    mensajes: async (sid) => (await lider.conversacionLider({ sid, n: 500 })).mensajes as lideresMcp.MensajeCrudo[],
    boveda: lideresMcp.carpetaBoveda(process.env, os.homedir()),
    ahora: () => Date.now(),
  };
  manejar("lider:listarAgente", (_e, x: { proyecto?: unknown; todos?: unknown }) => lideresMcp.listarLideres(depsLideres, x ?? {}));
  manejar("lider:leerAgente", (_e, x: { lider?: unknown; n?: unknown }) => lideresMcp.leerLider(depsLideres, x ?? {}));
  // Abrir un líder desde el MCP de Trama: el mismo camino que `lider:nuevo`, con proyecto del registry, modelo prendido y sin bypass.
  const APERTURAS = path.join(ESTADO, "aperturas-mcp.json");
  const abrirAgente = lideresMcp.crearAbridor({
    proyectos: async () => proyectosVivos(await registro()),
    modelos: async () => {
      const esfuerzos = (await leerPreferencias()).effort;
      const de = (id: string, familia: string, modo?: "auto" | "default", effort = "medium") => ({ id, familia, ...(modo ? { modo } : {}), effort: esfuerzos[id] || effort });
      const claude = [...new Set([...(modelosClaudeCuenta() ?? []).map((m) => m.id), "claude-fable-5-2", "claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-5-6", "claude-sonnet-5-5", "claude-haiku-5-5"])];
      const gemini = hayAgy() ? ((await agyOfrecidos()) ?? []) : [];
      const cfg = modelosConfig();
      return [
        ...claude.map((id) => de(id, familiaClaude(id), "auto", "high")),
        ...leerCodexModelos().map((m) => de(`codex:${m.slug}`, "codex", "default")),
        ...grokDeLaCuenta().map((m) => de(`grok:${m.slug}`, "grok", "default")),
        ...gemini.map((m) => de(m.id, /^gemini-[\d.]+-([a-z]+)/.exec(m.id)?.[1] ?? "")),
        ...modelosOpencode().map((m) => de(`opencode:${m}`, "opencode")),
        ...[...vistaLocales(), ...(cfg?.locales ?? [])].map((m) => de(m.id, "local", "default")),
      ];
    },
    excluir: excluirGuardado,
    // `auto` va como `default` más la marca: la ventana no conoce ese modo.
    nuevo: async ({ de, ...x }) => {
      const { cuerpo, remitente } = await deOtroAgente(x.texto, de);
      const y = { ...x, texto: String(cuerpo), remitente };
      return lider.nuevo(x.modo === "auto" ? { ...y, modo: "default", permisoAuto: true } : y);
    },
    titular: async (sid, nombre) => {
      await nombresChats.titulo(sid, nombre);
      void avisarSl().catch(silencio("nombres"));
    },
    aperturas: {
      leer: () => readFile(APERTURAS, "utf8").then((t) => (JSON.parse(t) as number[]).filter(Number.isFinite), () => []),
      guardar: (l) => escribirAtomico(APERTURAS, JSON.stringify(l)),
    },
    boveda: depsLideres.boveda,
    ahora: () => Date.now(),
  });
  manejar("lider:abrirAgente", (_e, x: Parameters<typeof abrirAgente>[0] & { clave?: unknown }) => unaVezAgente(x?.clave, () => abrirAgente(x ?? {})));
  // El líder da por contestadas preguntas suyas con lo que la persona escribió en el chat (`contestar_pregunta`, cli/mcp-trama.ts).
  // De a un pedido por vez: dos juntos no contestan dos veces la misma.
  let contestando: Promise<unknown> = Promise.resolve();
  const contestarUna = async (sid: string, r: { id?: unknown; texto?: unknown; opciones?: unknown; retirar?: unknown }): Promise<string> => {
    const id = String(r?.id ?? "").trim();
    if (r?.retirar === true) {
      if (/^#?\d+$/.test(id)) throw new Rechazo(`una del tablero se retira con \`tablero tirar ${id.replace("#", "")}\``);
      lider.retirarPorChat(sid, id);
      return "retirada, sin respuesta";
    }
    const x = { texto: String(r?.texto ?? ""), opciones: Array.isArray(r?.opciones) ? r.opciones.map(String).filter((o) => o.trim()) : [] };
    const numero = /^#?([1-9]\d{0,8})$/.exec(id);
    if (!numero) {
      lider.contestarPorChat(sid, id, x);
      return "contestada";
    }
    const n = Number(numero[1]);
    await anotarPreguntasDelChat(sid);
    const i = lider.preguntasChat.delTablero(sid).includes(n) ? (await tablero.preguntasAbiertas([n]))?.[0] : undefined;
    if (!i) throw new Rechazo("no hay una pregunta abierta con ese id en este chat");
    const [opcion] = opcionesDe(i.opciones, x.opciones, false);
    const texto = lider.preguntasChat.citar(sid, x.texto, i.creada);
    await tablero.responder(n, { tipo: "pregunta", texto, ...(opcion ? { opcion: opcion.id } : {}) });
    lider.preguntasChat.cerroTablero(sid, n);
    enviar("tablero:cambio", null);
    return `contestada en el tablero; cuando la resuelvas, cerrala con \`tablero cerrar ${n}\``;
  };
  manejar("lider:contestarAgente", (_e, x: { sid?: unknown; respuestas?: unknown }) => {
    const sid = String(x?.sid);
    const hacer = async () => {
      const r: { id: string; ok: boolean; texto: string }[] = [];
      for (const una of Array.isArray(x?.respuestas) ? x.respuestas.slice(0, 40) : []) {
        const id = String(una?.id ?? "");
        try {
          r.push({ id, ok: true, texto: await contestarUna(sid, una) });
        } catch (e) {
          r.push({ id, ok: false, texto: (e as Error).message });
        }
      }
      return r;
    };
    const p = contestando.then(hacer, hacer);
    contestando = p.catch(() => {});
    return p;
  });
  manejar("lider:colaQuitar", (_e, x: { sid: string; id: number }) => cola.quitar(String(x?.sid), Number(x?.id)));
  manejar("lider:colaEditar", (_e, x: { sid: string; id: number; texto: string; sinImagenes?: unknown }) => {
    const sin = Array.isArray(x?.sinImagenes) ? x.sinImagenes.filter((k): k is number => Number.isInteger(k)) : [];
    if (!cola.editar(String(x?.sid), Number(x?.id), String(x?.texto ?? ""), sin)) throw errorT("main.colaYaSalio");
  });
  manejar("lider:colaOrden", (_e, x: { sid: string; ids: unknown }) => cola.ordenar(String(x?.sid), Array.isArray(x?.ids) ? x.ids.map(Number).filter(Number.isInteger) : []));
  manejar("lider:colaRetener", (_e, x: { sid: string; si: unknown }) => cola.retener(String(x?.sid), x?.si === true));
  manejar("lider:colas", async () => {
    await leerCola();
    return cola.todas();
  });
  // Cuántos líderes están respondiendo: lo pregunta la carcasa de Windows (otro proceso) antes de salir (windows/src/ventana.js).
  manejar("lider:ocupados", () => lider.ocupados());
  manejar("lider:colaYa", (_e, x: { sid: string; cortar?: boolean }) => void cola.ya(String(x?.sid), x?.cortar === true));
  // Mensajes programados y conversaciones pospuestas (programados.ts).
  manejar("programados:leer", () => programados.estado());
  // Sin `unaVez`: programar no dibuja ningún turno que haya que cerrar en el reintento.
  manejar("programados:programar", (_e, x: Parameters<typeof programados.programar>[0] & { clave?: unknown }) =>
    envios(`programar:${String(x?.sid)}`, x?.clave, () => programados.programar(x ?? ({} as never)).then(() => undefined)).p,
  );
  manejar("programados:quitar", (_e, id: unknown) => programados.quitar(id));
  manejar("programados:reprogramar", (_e, x: { id: unknown; cuando: unknown }) => programados.reprogramar(x?.id, x?.cuando));
  manejar("programados:posponer", (_e, x: { sid: unknown; hasta: unknown; nombre?: unknown }) => programados.posponer(x?.sid, x?.hasta, x?.nombre));
  manejar("programados:despertar", (_e, sid: unknown) => programados.despertar(sid));

  // El aviso de Claude Code nuevo (pie): se chequea al pedirlo la primera vez y cada 6 h.
  alCambiarAviso((a) => enviar("claude:version", a));
  manejar("claude:version", () => leerAviso());
  manejar("claude:descartar", () => descartar());
  // Actualizar: `claude update`; con cuántos líderes de la app quedaron abiertos con la vieja.
  manejar("claude:actualizar", async () => ({ ...(await actualizar()), abiertos: lider.vivos() }));
  manejar("claude:reiniciar", () => lider.reiniciarOciosos());
  // Lo mismo para Antigravity CLI (Actualizar no pide contraseña ni abre terminal); sin `agy` instalado el aviso es siempre null.
  alCambiarAvisoAgy((a) => enviar("agy:version", a));
  manejar("agy:version", () => leerAvisoAgy());
  manejar("agy:descartar", () => descartarAgy());
  manejar("agy:actualizar", () => actualizarAgy());
  // Codex CLI se actualiza con el prefijo de su propia instalación de npm.
  alCambiarAvisoCodex((a) => enviar("codex:version", a));
  manejar("codex:version", () => leerAvisoCodex());
  manejar("codex:descartar", () => descartarCodex());
  manejar("codex:actualizar", () => actualizarCodex());
  // "Hay una Trama nueva" (release de GitHub): sin checkout anotado por el instalador el aviso es siempre null. Actualizar corre
  // git y el instalador. Desde el celular también, con la contraseña de la PC (`actualizarDesdeCelular`).
  alCambiarAvisoTrama((a) => enviar("trama:version", a));
  manejar("trama:version", () => leerAvisoTrama());
  // "Check for updates" (Ajustes > General): consulta ya; el aviso de la barra llega por `trama:version` como siempre. Desde el celular
  // también: sólo pregunta por la última versión (con un mínimo entre consultas); instalarla es lo que pide la contraseña.
  manejar("trama:buscar", () => buscarTrama());
  manejar("trama:descartar", () => descartarTrama());
  // Actualizar reinicia el motor: "ya" (la UI confirma antes qué se corta) o "esperar" (a que no haya nada ocupado). Contesta al
  // arrancar; el avance es `trama:actualizacion`, que sobrevive al reinicio del motor (actualizacion-trama.ts).
  armarActualizacionTrama(ocupacionDeTrama);
  alCambiarActualizacionTrama((e) => enviar("trama:actualizacion", e));
  void retomarTrama().catch(silencio("actualizacion-trama"));
  manejar("trama:actualizar", (e, modo: unknown, clave: unknown) => (tailnet(e) ? actualizarDesdeCelular(modo, clave) : pedirTrama(modo)));
  manejar("trama:cancelarEspera", () => cancelarEsperaTrama());
  manejar("trama:limpiar", () => limpiarTrama());
  manejar("trama:actualizacion", () => estadoActualizacionTrama());
  manejar("trama:ocupacion", () => ocupacionTrama());
  manejar("trama:equipo", () => equipoDeAqui());
  // "Falta algo del setup" (Handy, agy, Ollama, el login): se mira al pedirlo, no hay reloj. Descartar anota una falta aparte.
  manejar("setup:estado", () => setupDeEstaMaquina());
  manejar("setup:descartar", (_e, id: unknown) => descartarSetup(id));
  // Ajustes > Cuentas: Claude y Codex se preguntan al pedirlo, agy usa el último sondeo.
  manejar("cuentas:estado", () => {
    // Ajustes mira las sesiones al conectar o desconectar: el selector de modelos no se queda con lo de hace unos segundos.
    olvidarConexion();
    return cuentasDeEstaMaquina();
  });
  // Conectar Grok sin terminal (grok-login.ts). El aviso lleva la fase sola: el código sólo se da a quien puede pedir `grok:estado`.
  const grok = crearLoginGrok({
    env: process.env,
    home: os.homedir(),
    verificar: () => grokListo({ forzar: true, timeoutMs: 15_000 }),
    avisar: (fase) => {
      if (fase === "listo") {
        olvidarConexion();
        void modelosGrok().catch(silencio("grok"));
        void refrescarCupos(true);
      }
      enviar("grok:cambio", { fase });
    },
  });
  alSalir(() => grok.cerrar());
  manejar("grok:estado", () => grok.leer());
  manejar("grok:conectar", () => grok.conectar());
  manejar("grok:cancelar", () => grok.cancelar());
  manejar("grok:salir", async () => {
    try {
      await grok.salir();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    } finally {
      olvidarConexion();
      void refrescarCupos(true);
    }
  });
  // Varias cuentas por proveedor (el CLI `cuentas`): lista, alta, renombre, baja y login. Después de un cambio el cupo se vuelve a pedir.
  // Con una cuenta recién conectada o agregada, su uso se pide ya (sin esperar a la vuelta de cada 5 minutos): si no, queda en «sin dato».
  cuentasVarias(manejar, cuentasDeEstaMaquinaVarias(enTerminal), (que) => {
    void refrescarCupos(true);
    if (que === "preferir" || que === "quitar") void lider.seguirCuentaPrincipal().catch(silencio("cuenta-principal"));
    if (que === "login" || que === "agregar") void lider.pedirUsoCuentas(true).then((nuevo) => { if (nuevo) void refrescarCupos(true); });
  });

  // El tablero de pendientes (tablero.ts): se mira su vista desde la primera vez que se pide.
  // Si su carpeta todavía no existe no hay qué mirar: se prueba de nuevo la próxima vez que se pida.
  // Una sola lectura en vuelo para todos los que piden a la vez (la ventana, el celular, la otra máquina) y un rato de
  // memoria: N pedidos no lanzan 3N `tablero`. La vista que cambia (el watcher) y cada escritura de acá la invalidan.
  const lectorTb = tablero.crearLectorTablero(tablero.leerTablero);
  let mirandoTb = false;
  const mirarVista = () => {
    if (!mirandoTb && existsSync(path.dirname(tablero.VISTA))) {
      mirandoTb = true;
      tablero.mirarTablero(() => {
        lectorTb.invalidar();
        // La mano de un chat que ya terminó su turno sigue al tablero: se apaga al contestar y aparece con una pregunta nueva.
        revisarEspera();
        enviar("tablero:cambio", null);
      });
    }
  };
  manejar("tablero:leer", () => {
    mirarVista();
    return lectorTb.leer();
  });
  // El número del botón del pie (cuántos esperan al usuario): sólo lee la vista, sin correr el CLI.
  manejar("tablero:esperan", () => {
    mirarVista();
    return tablero.contarEsperan();
  });
  /** Una escritura del CLI: al terminar (bien o mal), lo leído antes ya no vale. */
  const escribe = <T>(p: Promise<T>): Promise<T> => p.finally(() => lectorTb.invalidar());
  manejar("tablero:responder", async (_e, id: unknown, r: unknown) => {
    // Desde la tarjeta de un chat (`siAbierta`): lo que ya se contestó o cerró desde otro lado no se pisa.
    if ((r as { siAbierta?: unknown } | null)?.siAbierta === true && (await tablero.preguntasAbiertas([Number(id)]))?.length === 0) throw errorT("main.pedidoYaCerrado");
    return escribe(tablero.responder(id, r));
  });
  // Lo que el usuario tocó en el tablero nuevo y no mandó (pendientes.json): sobrevive a un reinicio.
  const escribirPendientes = textoConReintento((json) => escribirAtomico(path.join(ESTADO, "pendientes.json"), json), { fallo: silencio("pendientes") });
  const pendientes = almacenPendientes(path.join(ESTADO, "pendientes.json"), (_a, json) => escribirPendientes(json));
  manejar("pendientes:leer", () => pendientes.leer());
  manejar("pendientes:guardar", async (_e, x: unknown) => {
    // Las otras pantallas (la PC, el celular) lo ven sin recargar.
    if (await pendientes.guardar(x)) enviar("pendientes:cambio", null);
  });
  manejar("tablero:mover", (_e, id: unknown, columna: unknown) => escribe(tablero.mover(id, columna)));
  manejar("tablero:cerrar", (_e, id: unknown) => escribe(tablero.cerrar(id)));
  manejar("tablero:tirar", (_e, id: unknown) => escribe(tablero.tirar(id)));
  manejar("tablero:tildar", (_e, id: unknown, numeros: unknown, hecho: unknown) => escribe(tablero.tildar(id, numeros, hecho)));
  manejar("tablero:posponer", (_e, id: unknown, hasta: unknown) => escribe(tablero.posponer(id, hasta)));
  manejar("tablero:agregar", (_e, texto: unknown, proyecto: unknown) => escribe(tablero.agregar(texto, proyecto)));
  // Quién está compactando (compactando.ts): las marcas que deja el hook, miradas desde que se piden.
  const compactando = crearCompactando(path.join(ESTADO, "compactando"), (c) => enviar("compactando:cambio", maquinas ? maquinas.compactando(c) : c));
  manejar("compactando:leer", () => {
    compactando.mirar();
    return compactando.leer();
  });

  // Los subagentes de cada sesión con proceso y el informe entero de uno terminado: de esta máquina sola.
  manejar("subagentes:leer", () => subagentes.leer());
  manejar("subagentes:informe", (_e, sid: unknown, id: unknown) => subagentes.informe(sid, id));

  // El orquestador de fondo: listar encargos recientes y encargar o retomar uno con los defaults de modelos.json.
  manejar("orquestador:listar", (_e, liderSid?: unknown) =>
    orquestador.listar(typeof liderSid === "string" && liderSid ? liderSid : undefined),
  );
  manejar("orquestador:encargar", async (_e, x: unknown) => {
    if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("Pedido de orquestador inválido");
    const raw = x as Partial<PedidoOrquestador>;
    const cfg = orquestacionGuardada();
    const existente = typeof raw.id === "string" && raw.id.trim() ? orquestador.obtener(raw.id.trim()) : null;
    const modelo = (typeof raw.modelo === "string" && raw.modelo.trim()) || existente?.modelo || cfg.modelo?.modelo || MODELO_ORQ_DEFECTO;
    const effort = (typeof raw.effort === "string" && raw.effort.trim()) || existente?.effort || cfg.modelo?.effort || undefined;
    const revision_previa = typeof raw.revision_previa === "boolean" ? raw.revision_previa : cfg.revision_previa;
    const preset_contexto = raw.preset_contexto !== undefined ? raw.preset_contexto : cfg.preset_contexto;
    const advisor =
      raw.advisor !== undefined
        ? raw.advisor
        : claseDeModelo(modelo) === "claude"
          ? asesorDeOrquestador(modelo, entornoLider(process.env, os.homedir()), os.homedir())
          : null;
    const pedido: PedidoOrquestador = {
      proyecto: typeof raw.proyecto === "string" ? raw.proyecto : "",
      objetivo: typeof raw.objetivo === "string" ? raw.objetivo : "",
      ...(Array.isArray(raw.restricciones) ? { restricciones: raw.restricciones.filter((r): r is string => typeof r === "string") } : {}),
      ...(typeof raw.verificacion === "string" ? { verificacion: raw.verificacion } : {}),
      ...(typeof raw.id === "string" ? { id: raw.id } : {}),
      ...(typeof raw.decision === "string" ? { decision: raw.decision } : {}),
      ...(typeof raw.clave === "string" ? { clave: raw.clave } : {}),
      ...(raw.lider_sid === null || typeof raw.lider_sid === "string" ? { lider_sid: raw.lider_sid } : {}),
      modelo,
      ...(effort ? { effort } : {}),
      revision_previa,
      preset_contexto,
      advisor,
    };
    return orquestador.encargar(pedido);
  });

  // Pedidos de sudo: `sudo:pedir` llega desde el motor/MCP por el socket local (igual que `contestar_pregunta`);
  // `sudo:pendientes`, `sudo:aprobar` y `sudo:rechazar` sólo desde la ventana o un cliente tailnet identificado.
  manejar("sudo:pedir", async (e, x: unknown) => {
    if (!esOrigenSudoMotor(e)) throw new Error("sudo:pedir sólo disponible para el motor/MCP");
    if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("Pedido de sudo inválido");
    const entrada = x as EntradaSudoPedir;
    const maq = typeof entrada.maquina === "string" && entrada.maquina.trim() ? entrada.maquina.trim() : "local";
    if (esWindows(plataformaSudo()) && maq === "local") throw new Error("sudo local no disponible en Windows");
    const s = obtenerSudoPedidos();
    if (!s) throw new Error("el panel de sudo está apagado");
    const comando = typeof entrada.comando === "string" ? entrada.comando.trim() : "";
    if (!comando || comando.length > 4000) throw new Error("Pedido de sudo inválido: comando");
    const dice = typeof entrada.lider === "string" ? entrada.lider.trim() : "";
    if (!dice || dice.length > 200) throw new Error("Pedido de sudo inválido: lider");
    // Quién es de verdad sale de la etiqueta que heredó de su líder, no del sid que dice: el sid lo sabe cualquiera (estado_workers, los
    // archivos). Sin etiqueta, o con una que no es de nadie, el pedido se muestra igual, pero como de origen desconocido.
    const real = liderDeEtiqueta(typeof entrada.etiqueta === "string" ? entrada.etiqueta : "");
    const sid = real ?? dice;
    const visto = (await depsLideres.lideres().catch(() => [])).find((l) => l.sid === sid);
    const origen: OrigenSudo = { comprobado: real !== null, nombre: (visto?.nombre || (lider.nombreDe(sid) ?? "")).slice(0, 80), proyecto: (visto?.proyecto ?? "").slice(0, 80) };
    const motivo = typeof entrada.motivo === "string" ? entrada.motivo.slice(0, 500) : "";
    return s.pedir({ lider: sid, comando, motivo, maquina: maq, origen });
  });
  manejar("sudo:pendientes", async (e) => {
    if (!esOrigenSudoHumano(e)) throw new Error("origen no autorizado para sudo");
    const s = obtenerSudoPedidos();
    return s ? s.pendientes().map(vistaSudo) : [];
  });
  // Lo que ya pasó, también con el panel apagado (y las contraseñas que fallaron al actualizar desde el celular).
  manejar("sudo:historial", async (e) => {
    if (!esOrigenSudoHumano(e)) throw new Error("origen no autorizado para sudo");
    return { ...leerHistorialSudo(sudoHabilitado()), trabado: await laClavePc().trabado().catch(() => false) };
  });
  // También con el panel apagado: se traba igual al actualizar desde el celular.
  manejar("sudo:destrabar", async (e) => {
    if (!esOrigenSudoHumano(e)) throw new Error("origen no autorizado para sudo");
    const r = await laClavePc().destrabar();
    enviar("sudo:cambio", obtenerSudoPedidos()?.pendientes().map(vistaSudo) ?? []);
    return r;
  });
  // Lo que hay en los guiones que corre un pedido o un comando del tablero: sólo de lo que está esperando, nunca de una ruta suelta.
  manejar("sudo:archivos", async (e, id: unknown, comando: unknown, maquina: unknown) => {
    if (!esOrigenSudoHumano(e)) throw new Error("origen no autorizado para sudo");
    const s = obtenerSudoPedidos();
    if (!s || !sudoHabilitado()) throw new Error("el panel de sudo está apagado");
    const [idStr, cmdStr] = [String(id ?? ""), String(comando ?? "").slice(0, 4000)];
    const zona = await zonaDe(e);
    return (await s.archivos?.(idStr, String(comando ?? ""), zona && ((ruta: string) => seLeeDeLejos(ruta, zona)))) ?? (await espera.archivos(idStr, cmdStr, String(maquina ?? ""))) ?? { error: "no pendiente" };
  });
  // `leido`: a qué host iba y la huella de cada guion que la persona tuvo a la vista.
  manejar("sudo:aprobar", async (e, id: unknown, comando: unknown, clave: unknown, leido: unknown) => {
    if (!esOrigenSudoHumano(e)) throw new Error("origen no autorizado para sudo");
    const s = obtenerSudoPedidos();
    if (!s) throw new Error("el panel de sudo está apagado");
    const idStr = String(id ?? "");
    const cmdStr = String(comando ?? "");
    const claveStr = typeof clave === "string" ? clave : "";
    if (esWindows(plataformaSudo())) {
      const pendiente = s.pendientes().find((p) => p.id === idStr);
      if (pendiente?.maquina === "local") throw new Error("sudo local no disponible en Windows");
    }
    try {
      const zona = await zonaDe(e);
      return await s.aprobar(idStr, cmdStr, claveStr, leido, zona && ((ruta: string) => seLeeDeLejos(ruta, zona)));
    } catch (err) {
      throw errorSinClave(err, claveStr);
    }
  });
  // Todo lo que espera sudo, junto: los pedidos de todos los líderes y los comandos del tablero (sudo-espera.ts).
  const espera = crearSudoEspera<PedidoSudoVista>({
    get win() {
      return esWindows(plataformaSudo());
    },
    encendido: () => sudoHabilitado(),
    maquinas: maquinasSudo,
    vista: tablero.leerVista,
    pedidos: () => obtenerSudoPedidos()?.pendientes().map(vistaSudo) ?? [],
    frenado: () => laClavePc().frenado(),
    trabado: () => laClavePc().trabado(),
    correr: async (x) => (await obtenerSudoPedidos()?.correrSuelto?.(x)) ?? { error: "el panel de sudo está apagado" },
    archivos: mirarArchivosSudo,
    // Un item puede ser pregunta aunque traiga qué probar: ahí la respuesta va en palabras.
    contestar: (id, r) => escribe(tablero.responder(id, { tipo: "prueba", ...r }).catch(() => tablero.responder(id, { tipo: "pregunta", texto: r.nota }))),
    avisar: () => enviar("sudo:cambio", obtenerSudoPedidos()?.pendientes().map(vistaSudo) ?? []),
  });
  manejar("sudo:espera", async (e) => {
    if (!esOrigenSudoHumano(e)) throw new Error("origen no autorizado para sudo");
    mirarVista();
    return espera.lista();
  });
  manejar("sudo:aprobarTablero", async (e, id: unknown, leido: unknown, maquina: unknown, clave: unknown, visto: unknown) => {
    if (!esOrigenSudoHumano(e)) throw new Error("origen no autorizado para sudo");
    const claveStr = typeof clave === "string" ? clave : "";
    try {
      return await espera.aprobar(String(id ?? ""), String(leido ?? ""), String(maquina ?? ""), claveStr, visto);
    } catch (err) {
      throw errorSinClave(err, claveStr);
    }
  });
  manejar("sudo:rechazarTablero", async (e, id: unknown, leido: unknown) => {
    if (!esOrigenSudoHumano(e)) throw new Error("origen no autorizado para sudo");
    return espera.rechazar(String(id ?? ""), String(leido ?? ""));
  });
  manejar("sudo:rechazar", async (e, id: unknown) => {
    if (!esOrigenSudoHumano(e)) throw new Error("origen no autorizado para sudo");
    const s = obtenerSudoPedidos();
    if (!s) throw new Error("el panel de sudo está apagado");
    return s.rechazar(String(id ?? ""));
  });

  if (maquinas) juntarMaquinas(maquinas);
}

/**
 * Con otras máquinas: lo que se lee de la barra trae también sus filas, y un pedido sobre una fila de allá (o a la
 * máquina que dijo el selector) va a su motor: lecturas y acciones con el mismo build, sólo lecturas con otro, y
 * con la máquina caída falla (maquinas.ts `enrutar`). Sin otras, no se llama.
 */
function juntarMaquinas(m: Maquinas) {
  const envolver = (canal: string, f: (fn: Manejador) => Manejador) => {
    const fn = manejadores.get(canal);
    if (fn) manejadores.set(canal, f(fn));
  };
  const despues = (unir: (d: unknown) => unknown) => (fn: Manejador) => async (e: Origen, ...a: unknown[]) => unir(await fn(e, ...a));
  envolver("statusline:leer", despues((d) => m.statusline(d)));
  envolver("statusline:sincronizar", despues((d) => m.statusline(d)));
  envolver("compactando:leer", despues((d) => m.compactando(d)));
  envolver("lider:colas", despues((d) => m.colas(d)));
  // El tablero: el de acá con el de cada otra máquina (tablero-junto.ts); sus acciones las enruta `enrutar` por el id del item.
  envolver("tablero:leer", despues((d) => m.tablero(d)));
  envolver("tablero:esperan", despues((d) => m.esperan(typeof d === "number" ? d : null)));
  envolver("memoria:buscar", (fn) => (e, x: unknown) => m.buscarMemoria(x, async (c) => (await fn(e, c)) as RespuestaBusqueda));
  envolver("hilos:guardados", despues((d) => m.guardados(d)));
  for (const [canal, ruta] of Object.entries(RUTAS))
    if (ruta === "maquina")
      envolver(canal, (fn) => (e, ...a) => {
        const seguir = (args: unknown[]) => {
          const remoto = m.enrutar(canal, args, quien(e), async (b) => fn(e, ...b));
          if (!remoto) return fn(e, ...args);
          // Mirar un líder de allá suelta el transcript de acá que miraba esta vista.
          if (canal === "lider:mirar") void mirarTranscript(quien(e), null);
          return remoto;
        };
        // Quien escribe por la red (el celular) a un chat de otra máquina: allá sólo se ve esta computadora, así que se lo decimos.
        const x = a[0];
        if (!CON_DESDE.has(canal) || !porRed(e) || !x || typeof x !== "object") return seguir(a);
        return aparatoDelPedido(e, (x as { desde?: unknown }).desde).then((desde) => seguir([{ ...x, desde }, ...a.slice(1)]));
      });
}

