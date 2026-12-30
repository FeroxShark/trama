// De dónde saca los datos la app: de `pa` por el main (`window.hilos`) o, en
// bench y capturas (o con HILOS_FIXTURES=1), de los fixtures. La UI no se entera.
import { marcasLentas, paginaLenta } from "./fixtures-rayitas";
import type { FotoTurno } from "../../electron/foto-turno";
import { subirPorPartes, type Control } from "./subir-por-partes";
import { conEstado } from "./fixtures-estado";
import type { CierreVisto } from "../../electron/cierre-chats";
import { CONFIG_SIN_CONTESTAR, configSinContestar, type ConfigSinContestar } from "../../electron/sin-contestar";
import type { Compactando } from "../../electron/compactando";
import type { Subagente, Subagentes } from "../../electron/subagentes";
import type { EncargoOrquestador } from "../../electron/orquestador-texto";
import { archivoVistoDe, tipoDeArchivo, type ArchivoVisto } from "../../electron/archivo-ruta";
import { salidaDe, type SalidaTarea } from "../hilo/fondo-logica";
import { imagenesDeRespuesta, paginasLider } from "../hilo/paginas-lider";
import { esEnPc, esFalloImagen, imagenDe, type EnPc, type FalloImagen, type Imagen } from "../../electron/imagenes";
import { estimar, type Opciones } from "../../electron/locales-calc";
import type { EstadoLocales, ResultadoProbar } from "../../electron/locales";
import type { ModeloDetectado, ResultadoDeteccion, ServidorLocal } from "../../electron/locales-deteccion";
import type { EstadoVram, ResultadoLiberar } from "../../electron/vram";
import type { Ausencia } from "../../electron/ausencia";
import { charlaLimpio, conLimpio } from "./fixtures-limpio";
import type { EstadoPlanDia, ModoPlanDia, VencePlanDia } from "../../electron/plan-dia";
import { MODELO_LARGE_V3, MODELO_TURBO, type ModelosDictado } from "../../electron/dictado-modelos";
import type { PrefCache } from "../../electron/cache-pregunta";
import { aplicarOpGuias, GUIAS_VACIO, normalizarGuias, type EstadoGuias, type OpGuias } from "../../electron/guias-estado";
import type { RevisionEstado } from "../../electron/revision-plan-texto";
import type { EstadoDebate, EventoDebate, LineaDebate } from "../../electron/debate-texto";
import { versionNormal } from "../../electron/novedades-cambios";
import { topeSano, type TopeConf, type TopeEntorno } from "../../electron/autocompact-tope.ts";
import type { HistorialSudo } from "../../electron/sudo-historial";
import { historialSudoDeMuestra } from "../hilo/sudo-logica";
import { main, mensaje, type Lectura, esVentana } from "../puente";
import type { AciertoMemoria, RespuestaBusqueda, ConfigVistaMemoria, ConsultaMemoria, EstadoMemoria, Main } from "../puente";
import type { FuenteMemoria } from "../../electron/memoria-almacen";
import type { ModeloMemoria } from "../../electron/memoria-config";
import type { EstadoServicio } from "../../electron/memoria-servicio";
import { aplicarDif, esDif } from "./hilos-dif";
import { MODO } from "../modo";
import { idioma, t, textoMain } from "../i18n";
import { borradoChatDe, chatsHistorialDe, comoSettle, convsClaudeCodeDe, GENERAL, type AvisoWorker, type ChatHistorial, type ConvClaudeCode, type ResultadoBorrarChat, type ComandoClaude, type Estilos, type EventoLider, type EventoPa, type Hilo, type Leidos, type Mensaje, type Nombres, type Orden, type PuntoControl, type Pregunta, puntosValidos, type RespuestaHilo, type RespuestaHilos, type RespuestaImagenes, type RespuestaLideres, type Retomado, retomadoDe, type Statusline, type Traido, traidoDe, type Tokens, type Uso } from "./contrato";
import { hiloDePa } from "./paHilo";
import { EVENTO_CUENTAS, listaValida, resultadoValido, type ListaCuentas, type PerfilCuenta, type PlanCuentaClaude, type PlanCuentaOc, type ProveedorCuenta, type ResultadoCuenta } from "./cuentas";
import { ordenDe } from "../barra/orden";
import { consumoDe, consumoFijo, type Consumo, type Pedido } from "./consumo";
import type { PedidoFondo } from "../../electron/worker-vivo-tipos";
import { cambioDe, vistaDe, type CambioPasos, type VistaPasos } from "./pasos";
import { pasosFijos, pasosRutasFijos, pasosSubFijos, pasosHiloFijos, type VarianteHilo } from "./pasos-fixture";
import { envioUnico } from "./envio-unico";
import { crearCola, type AvisoCola, type Encolado } from "../../electron/cola";
import type { Aviso as AvisoProgramados, Estado as EstadoProgramados } from "../../electron/programados";
import { charlaReal, HILOS_REAL, HILOS_REAL_ACTIVOS, HILOS_REAL_CALIENTES, ICONOS_REAL, LIDERES_REAL, LIDERES_REAL_CALIENTES, PROYECTOS_REAL, USO_REAL } from "./fixtures-real";
import { charlaBoceto, HILOS_BOCETO, ICONOS_BOCETO, LIDERES_BOCETO, PREGUNTA_BOCETO, PROYECTOS_BOCETO, CHAT_BOCETO } from "./fixtures-boceto";
import { DOS_MAQUINAS, hilosEnDos, lideresEnDos, maquinasDos } from "./fixtures-maquinas";
import { loginGrokValido, type LoginGrok } from "./grok";
import { charlaDeLaLista, FRIA, HILOS_CELULAR, historialFrio, historialListaA, LIDERES_CELULAR, LISTA_A, pendientesCelular } from "./fixtures-celular";
import { lideresDormias, pendientesDormias } from "./fixtures-dormias";
import { ARRANCANDO, EN_COLA, HILOS_DELL, LIDER_CELULAR, LIDER_DELL, PENSANDO_FIJO, charlaCelular, charlaFormato, charlaLarga, charlaRayitasDecisiones, charlaRespuestaLarga, RESPUESTA_LARGA, charlaLimite, charlaCambio, charlaListas, charlaIntermedios, charlaPasos, charlaRegistro, renglonesDeCaptura, charlaLider, charlaNotaCompactar, charlaPensando, charlaDejado, charlaSistema, charlaTabla, conversacion, conversacionSistema, HILOS, HILOS_ACTIVAS, LIDERES_CALIENTES, HILOS_CALIENTES, ESTADOS, FIJADOS_MUESTRA, LIDERES_ESTADOS, HILOS_ESTADOS, GESTOS, LIDERES_GESTOS, HACE_GESTOS, LIDERES_RENGLONES, HILOS_RENGLONES, HILOS_ATENCION, HILOS_ATENCION_RESUELTO, HILOS_EN_COLA, HILOS_RIEL, HILOS_MEDIAS, HILOS_TERMINADOS, ICONOS, LIDERES, LIDERES_ACTIVAS, LIDERES_ATENCION, LIDERES_ATENCION_RESUELTO, LIDERES_RIEL, LIDER_MUERTO, LIDER_TERMINADOS, FRENADO, TITULOS, USO, USO_CUENTAS, USO_TRES, USO_NIM, USO_FABLE, USO_TODO, USO_TODO_DOS, USO_GOOGLE, USO_REGALO, USO_LISTA, USO_LISTA_JUSTA, usoSeguir, USO_GOOGLE_MARCADO, USO_SIN_CUPO, USO_SIN_HORA, fotoFija, imagenFija, paisajeFijo, localesFalsos, vramFalsa, vramLiberarFalso } from "./fixtures";
import { anotarMedidas } from "./medidas-imagen";
import { almacenDelNavegador, crearImagenesDelTelefono } from "./imagenes-telefono";
import type { ImagenVista } from "../hilo/imagenes-pedir";

/** Lo que vuelve de «Reportar un bug»: la carpeta escrita y la URL del issue, o el error. */
export type ReporteArmado = { ok: true; carpeta: string; url: string } | { ok: false; error: string };
export const reporteValido = (x: unknown): ReporteArmado => {
  const o = x as { ok?: unknown; carpeta?: unknown; url?: unknown; error?: unknown } | null;
  if (o?.ok === true && typeof o.carpeta === "string" && typeof o.url === "string" && o.url.startsWith("https://github.com/")) return { ok: true, carpeta: o.carpeta, url: o.url };
  return { ok: false, error: typeof o?.error === "string" && o.error ? o.error : "main.reporteFallo" };
};

export type { EncargoOrquestador, EstadoPlanDia, ModoPlanDia, VencePlanDia };

export interface Fuente {
  /** La última lista buena de una corrida anterior, para pintar algo mientras `pa` contesta. */
  hilosGuardados(): Promise<RespuestaHilos | null>;
  /** `pa --hilos --json`. */
  hilos(): Promise<RespuestaHilos>;
  /** Avisa cuándo releer (`eventos.jsonl`). Devuelve cómo desuscribirse. */
  alCambiarHilos(fn: () => void): () => void;
  /** La sesión jefe de cada proyecto (statusline). */
  lideres(): Promise<RespuestaLideres>;
  alCambiarLideres(fn: (r: RespuestaLideres) => void): () => void;
  /** Avisa los ids que nombró cada tanda nueva de `eventos.jsonl` (la vista abierta relee si es la suya). */
  alEvento(fn: (ids: string[]) => void): () => void;
  /** Avisa cada línea nueva de `eventos.jsonl`: un worker que arranca o se frena se pinta ya, sin esperar a la lista. */
  alEventoPa(fn: (eventos: EventoPa[]) => void): () => void;
  /** `pa --hilo <id> --json`: los últimos mensajes, o los anteriores a `antes`. */
  conversacion(h: Hilo, antes: number | null): Promise<RespuestaHilo>;
  /** `pa --parar <id>`. */
  parar(h: Hilo): Promise<void>;
  /** slug → data URL del logo de cada proyecto que tiene uno (los demás llevan monograma). */
  iconos(): Promise<Record<string, string>>;
  /** slug → `titulo` del registry (cómo se ve la carpeta) de cada proyecto que tiene uno. */
  titulos(): Promise<Record<string, string>>;
  /** Settle (`comoSettle`): de la app y con rama, `pa <proy> --integrar <id> --tests`; si no, `pa --archivar <id>`. Rechaza con el error de `pa`. */
  cerrar(h: Hilo): Promise<void>;
  /** Barras de uso del plan (statusline). `null`: no hay statusline. */
  uso(): Promise<Uso | null>;
  alCambiarUso(fn: (u: Uso | null) => void): () => void;
  /** El botón de las barras: le pide a `claude` el uso como lo dice claude.ai y vuelve a leer todo. */
  releerUso(): Promise<Uso | null>;
  /** El modo de gasto de `pa` (`plan.json`): ahorrar / normal / gastar y hasta cuándo, más los días ausentes vigentes. */
  planDia(): Promise<EstadoPlanDia>;
  /** Fija el modo y hasta cuándo (sin decirlo, sólo hoy; `normal` lo saca sin tocar los días ausentes). Rechaza con el motivo si falla. */
  fijarPlanDia(modo: ModoPlanDia, hasta?: VencePlanDia): Promise<EstadoPlanDia>;
  /** Qué abrió el usuario y cuándo (`~/.local/state/hilos/leidos.json`). */
  leidos(): Promise<Leidos>;
  /** La persona está usando Trama. `desde` (epoch s): no la usaba en ningún aparato desde entonces (una vez por ausencia; electron/presencia.ts). */
  presenciaTocar(): Promise<{ desde: number | null }>;
  marcarLeido(id: string, ts: number): void;
  /** Títulos, carpetas de líderes y carpetas con los terminados ocultos (B20, `nombres.json`). */
  nombres(): Promise<Nombres>;
  /** Renombrar un run o un líder; vacío vuelve al de siempre. */
  guardarTitulo(id: string, titulo: string): void;
  /** Mover un líder a otra carpeta; `null` lo deja donde caiga. */
  guardarProyecto(sid: string, slug: string | null): void;
  /** Fijar la carpeta que decidió la barra para un líder (por sus workers o su primer mensaje): ya no se recalcula. No pisa una elegida a mano. */
  guardarFijada(sid: string, slug: string): void;
  guardarOculto(slug: string, si: boolean): void;
  /** Fijar un chat arriba de la barra, o soltarlo. */
  guardarAnclado(sid: string, si: boolean): void;
  /** El orden de la barra tras arrastrar (carpetas, y líderes por carpeta): se guarda entero. */
  guardarOrden(orden: Orden): void;
  /** El orden que se guardó desde el otro lado (la ventana o el celular). */
  alCambiarOrden(fn: (orden: Orden) => void): () => void;
  /** Títulos, carpetas u ocultos que cambió otra ventana (o el main): sin el orden. */
  alCambiarNombres(fn: (n: Omit<Nombres, "orden">) => void): () => void;
  /** Las carpetas a las que se puede mover un líder (los slugs del registry). */
  carpetas(): Promise<string[]>;
  /** Con qué nombre anota el tablero cada carpeta: nombre del registry (alias incluidos) → slug. */
  slugsPorNombre(): Promise<Record<string, string>>;
  /** El último esfuerzo elegido para cada modelo en Nueva tarea (`~/.local/state/hilos/preferencias.json`). */
  effortsPorModelo(): Promise<Record<string, string>>;
  guardarEffort(modelo: string, effort: string): void;
  /** Qué se recordó para el primer mensaje con la caché vencida (`preguntar` si nada); se guarda en el mismo archivo. */
  cacheVencida(): Promise<PrefCache>;
  guardarCacheVencida(v: PrefCache): void;
  /** El idioma de la interfaz (Ajustes), en el mismo archivo. */
  guardarIdioma(idioma: string): void;
  /** Tamaño de letra y fuentes (src/tipografia.ts): sólo lo que cambió. */
  guardarApariencia(a: {
    letra?: number;
    fuente?: string;
    mono?: string;
    tema?: string;
    acento?: string | null;
    mio?: { fondo: string; superficie: string; texto: string; acento: string } | null;
    estilo?: string;
  }): void;
  /** Los mensajes tiernos (Ajustes), en el mismo archivo. */
  guardarTiernos(si: boolean): void;
  /** La notificación de "te espera" (Ajustes), en el mismo archivo. */
  guardarAvisarEspera(si: boolean): void;
  /** El aviso al celular de un líder sin contestar (Ajustes), en el mismo archivo: lo guardado y el guardado, que devuelve lo que quedó. */
  /** En qué proveedores la persona dijo que apagó el uso de sus chats para entrenar: proveedor → día (AAAA-MM-DD). */
  datosApagado(): Promise<Record<string, string>>;
  marcarDatosApagado(proveedor: string, si: boolean): Promise<Record<string, string>>;
  sinContestar(): Promise<ConfigSinContestar>;
  guardarSinContestar(c: ConfigSinContestar): Promise<ConfigSinContestar>;
  guardarVidrio(si: boolean): void;
  guardarAvisarWorkers(si: boolean): void;
  /** La terminal de los agentes en Windows (Ajustes > General): PowerShell o Git Bash. */
  guardarTerminalAgentes(t: "powershell" | "gitbash"): void;
  /** Cómo se avisa al líder de un worker (Ajustes): al terminar la tanda o por cada worker. */
  guardarAvisoLider(v: "tanda" | "worker"): void;
  /** Un worker terminó, falló o se colgó (el main lo detecta: electron/avisos-worker.ts). Sin motor (navegador sin PC, fixtures) no llega nada. */
  alAvisoWorker(fn: (a: AvisoWorker) => void): () => void;
  /** Relanza la tarea de un worker caído por cupo, sin modelo fijo; tira el error del main si no se pudo. */
  relanzarWorker(id: string): Promise<void>;
  /** «Seguir con otro modelo» (#1791): lanza `pa --seguir-con <modelo> --id <id>`, que sigue la conversación del worker en su mismo puesto y rama con un resumen de traspaso; tira el error del main si no se pudo. */
  seguirConWorker(id: string, modelo: string): Promise<void>;
  /** El panel de consumo (a la derecha), a la vista u oculto: se recuerda en el mismo archivo. */
  guardarConsumo(si: boolean): void;
  /** ¿Hay que abrir la bienvenida sola? (nunca se vio; una prueba dice que no). */
  bienvenidaPendiente(): Promise<boolean>;
  /** Marca la bienvenida como vista. */
  guardarBienvenida(si: boolean): void;
  /** Las guías de pantalla (src/guia): el estado guardado en preferencias.json; sin motor (navegador), el del almacenamiento local. */
  guias(): Promise<EstadoGuias>;
  /** Las novedades de cada versión: el CHANGELOG del build, la versión que corre y la última cerrada con «Listo». */
  novedades(id?: string): Promise<EstadoNovedades>;
  /** «Listo»: las novedades hasta esa versión ya se vieron (no vuelven a avisar). */
  /** `cual` "queCambio": la marca de la pantalla «Qué cambió». */
  cerrarNovedades(version: string, cual?: "queCambio"): void;
  /** Un cambio de las guías (vista, apagar/prender, reiniciar); devuelve el estado que quedó. */
  guardarGuias(op: OpGuias): Promise<EstadoGuias>;
  /** Empieza a mirar el consumo de esos líderes y workers (o cambia cuáles) y contesta cómo está. */
  consumoMirar(pedido: Pedido): Promise<Consumo>;
  /** El panel se ocultó: el main deja de mirar los transcripts. */
  consumoSoltar(): void;
  /** ¿Este cliente puede usar el panel de consumo? Por la tailnet el main rechaza `consumo:*` ("canal desconocido"); en la ventana y en el modo local, no. */
  consumoDisponible(): Promise<boolean>;
  /** Un transcript creció: el consumo de nuevo, entero. */
  alCambiarConsumo(fn: (c: Consumo) => void): () => void;
  /** La vista de un worker: empieza a mirar sus pasos (suelta el que miraba) y contesta la vista entera. `null`: el main no la entendió. */
  pasosMirar(id: string): Promise<VistaPasos | null>;
  /** Deja leído un worker sin abrirlo (el puntero sobre su fila). */
  pasosAdelantar(id: string): Promise<VistaPasos | null>;
  /** Se cerró la vista de worker: el main deja de mirar su transcript. */
  pasosSoltar(): void;
  /** Pasos nuevos o tocados del worker mirado, por lotes; se ponen al día con `aplicar` (src/datos/pasos.ts). */
  alCambiarPasos(fn: (c: CambioPasos) => void): () => void;
  /** Un líder nuevo de la app con su primer mensaje; devuelve su session_id. */
  liderNuevo(x: EnvioLider): Promise<string>;
  /** Escribirle a un líder de la app (lo relanza con `--resume` si no corre). */
  /** Devuelve el sid del líder nuevo cuando `empezar: "resumen"` tuvo que abrir uno (Claude); si no, `null`. */
  liderMandar(sid: string, x: EnvioLider): Promise<string | null>;
  /** "Mandar ya": a mitad de un turno de un líder de Claude, sin pasar por la cola. Entra cuando termina el paso en curso. */
  liderMandarYa(sid: string, x: EnvioLider): Promise<void>;
  /** Guarda un archivo adjunto que no es imagen; devuelve la ruta absoluta que va en el mensaje. */
  /** `maquina`: la del líder al que va (o la elegida para uno nuevo): la ruta que vuelve es de esa máquina. */
  liderArchivo(nombre: string, datos: Uint8Array, maquina?: string, control?: Control): Promise<string>;
  liderParar(sid: string): Promise<void>;
  /** Frena una tarea de fondo de ese líder; falla con el motivo si no se pudo. */
  liderFrenarTarea(sid: string, tarea: string): Promise<void>;
  /** Dictar: el WAV 16 kHz mono de lo grabado (src/hilo/dictado.ts) → el texto que dijo; no se manda solo. */
  dictar(datos: Uint8Array): Promise<string>;
  /** Con qué modelo de Handy se dicta (Ajustes): los que hay en la máquina del motor y el que rige. */
  dictadoModelos(): Promise<ModelosDictado>;
  /** Elige el modelo del dictado (preferencias.json); devuelve cómo quedó. */
  elegirDictadoModelo(id: string): Promise<ModelosDictado>;
  /** Los modelos locales: el contexto de cada uno y cuánto entra en la VRAM (estimado). */
  locales(): Promise<EstadoLocales>;
  /** Qué modelos locales hay (instalados, apagados o andando) y qué arneses; sólo se lee, no arranca nada. */
  detectarLocales(): Promise<ResultadoDeteccion>;
  /** Prende (ocupa la GPU) o apaga el servicio de un modelo detectado: sólo con el clic y la confirmación del usuario. */
  prenderLocal(unit: string): Promise<{ ok: boolean; error?: string }>;
  apagarLocal(unit: string): Promise<{ ok: boolean; error?: string }>;
  /** Guarda el `-c` de un modelo local (rige en su próxima carga; no carga nada). */
  guardarLocal(id: string, ctx: number, opciones?: Opciones): Promise<EstadoLocales>;
  /** Carga el modelo con ese `-c` para confirmar que entra (usa la GPU: sólo con el clic del usuario). */
  probarLocal(id: string, ctx: number, opciones?: Opciones): Promise<ResultadoProbar>;
  /** Lo que se puede liberar de la GPU (la CLI `vram`): no toca nada. */
  vram(): Promise<EstadoVram>;
  /** Para o reinicia UN servicio de los que lista `vram()` (sólo con el clic y su confirmación del usuario). */
  liberarVram(id: string): Promise<ResultadoLiberar>;
  /** Cambiar el modo de permisos (B13): vivo, al toque; dormido, para cuando se retome. */
  liderModo(sid: string, modo: string): Promise<void>;
  /** La cuenta de Claude de un líder de la app (`""`: la de siempre). La elige la persona; se aplica en el próximo mensaje y nada la cambia sola. */
  liderCuenta(sid: string, cuenta: string): Promise<void>;
  /** «Me voy a dormir» (hasta cuándo, epoch s, y qué puede decidir solo) o, con `null`, «ya volví». */
  /** «Seguir en un chat limpio» (electron/chat-limpio.ts): abre el nuevo con lo pendiente y devuelve su id. El de antes queda enlazado. */
  liderLimpio(sid: string): Promise<string>;
  /** «Ahora no»: la oferta no vuelve hasta que el chat compacte otra vez (`n`: cuántas lleva). */
  liderLimpioNo(sid: string, n: number): Promise<void>;
  liderAusencia(sid: string, x: Pick<Ausencia, "hasta" | "puede"> | null): Promise<void>;
  /**
   * Prender o apagar Ultracode (flujos de varios agentes de Claude Code) y Fast (modo rápido) de un líder de la app con un modelo oficial de Anthropic.
   * Con proceso vivo se aplican ya; si Claude Code no los acepta, `ok: false` con su motivo (puede venir vacío) y no cambia nada; dormido, valen desde el próximo arranque.
   */
  liderExtras(sid: string, x: { ultracode?: boolean; fast?: boolean }): Promise<ResultadoExtras>;
  /** Contestar un pedido de permiso (el plan de ExitPlanMode, o una herramienta fuera de bypass). */
  liderPermiso(sid: string, id: string, ok: boolean, mensaje?: string, respuestas?: Record<string, string>): Promise<void>;
  /** Los pedidos sin contestar de un líder de la app (para una vista recargada). */
  /** Por dónde va el turno en curso, para quien llega tarde; `null`: no se sabe. */
  liderFoto(sid: string): Promise<FotoTurno | null>;
  liderPendientes(sid: string): Promise<Extract<EventoLider, { tipo: "permiso" }>[]>;
  /** Los slash commands que dijo la última sesión (el menú de "/"). */
  liderComandos(): Promise<ComandoClaude[]>;
  /** Los output styles que dijo la última sesión (el submenú de /output-style). */
  liderEstilos(): Promise<Estilos>;
  /** `/output-style`: "vivo" si ya se aplicó, "pendiente" si va al próximo líder que arranque. */
  liderEstilo(sid: string, estilo: string): Promise<"vivo" | "pendiente">;
  /** Los umbrales del anillo de contexto (B16): `autoCompactWindow` (`null` si no está). */
  umbralContexto(): Promise<Umbrales>;
  /** Cerrar un líder de la app (termina su proceso, sale de lideres.json). `motivo`: por qué, para el log (`MOTIVOS`, electron/lider.ts). */
  liderCerrar(sid: string, motivo?: string): Promise<void>;
  /** Las conversaciones de Claude Code que no son de Trama (de solo lectura), de la más reciente a la más vieja. */
  claudeCodeListar(): Promise<ConvClaudeCode[]>;
  /** El historial: los chats que Trama lanzó y ya no están en la barra (archivados o cerrados), lo más reciente primero. */
  historialChats(): Promise<ChatHistorial[]>;
  /** Borrar del todo un chat del historial: su transcript va a la papelera del sistema (sólo ése). Nunca rechaza: dice por qué no. */
  historialBorrar(sid: string): Promise<ResultadoBorrarChat>;
  /** Una imagen local que nombra un líder, worker, subagente o el tablero (ruta absoluta); `null` si no está o no es una imagen. */
  /** `ancho`: la miniatura para el hilo (la achica el motor); sin él, la original. */
  imagenLocal(ruta: string, maquina?: string, sid?: string, ancho?: number, cuadro?: boolean): Promise<ImagenVista | EnPc | FalloImagen | null>;
  /** Un archivo que leyó, escribió o editó un worker, un subagente o un líder (ruta absoluta), para el visor; `null` si ya no está o no se puede mostrar. */
  archivoVisto(ruta: string, sid?: string): Promise<ArchivoVisto | null>;
  /** Por qué no se pudo reproducir un audio o video: `null` si el archivo se puede leer (es el formato), `"red"` si no se pudo preguntar. */
  medioMotivo(ruta: string, sid?: string): Promise<"falta" | "protegida" | "red" | null>;
  /** De cada ruta absoluta, si existe en esta máquina y es archivo o carpeta (`null` si no está): confirma un nombre suelto del chat (`hilo/nombres-sueltos.ts`). */
  archivoExisten(rutas: string[]): Promise<Array<"archivo" | "carpeta" | null>>;
  /** Las últimas líneas de la salida de una tarea de fondo del líder (`Fondo.tsx`); `null` si todavía no hay (o la ruta no es de una tarea). */
  tareaSalida(ruta: string): Promise<SalidaTarea | null>;
  /** Lo que hace ahora un worker o lo que escribe una tarea de fondo, para la escena del chat (`useWorkerVivo`); sin validar. */
  workerVivo(x: string | PedidoFondo): Promise<unknown>;
  /** Lo abre con la app del sistema (sólo la ventana de la PC); `false` si no se pudo. */
  archivoAbrir(ruta: string): Promise<boolean>;
  /** «Guardar como…» una imagen: el diálogo del sistema y una copia del original (sólo la ventana de la PC). `cancelado` si cerró el diálogo. */
  archivoGuardarComo(ruta: string): Promise<"guardado" | "cancelado" | "fallo">;
  /** Abre una carpeta en el explorador de archivos (sólo la ventana de la PC); `false` si no es una carpeta. Rechaza si el pedido no llegó (datos/carpeta-abrir.ts). */
  carpetaAbrir(ruta: string): Promise<boolean>;
  /** La captura de la ventana como se ve ahora (PNG en base64), o `null` (fuera de la ventana de la PC, o si falló). */
  capturaVentana(): Promise<string | null>;
  /** «Reportar un bug»: la carpeta en Descargas con la captura y el log limpio, y la URL del issue prellenado (electron/reporte.ts). */
  armarReporte(x: { descripcion: string; captura: string | null; log: boolean }): Promise<ReporteArmado>;
  /** Si esta Trama puede mandar el reporte anónimo (tiene receptor). */
  reporteAnonimo(): Promise<boolean>;
  /** «Enviar anónimo»: la captura va en JPEG (base64); `ok` sólo si el receptor lo guardó (electron/reporte-anonimo.ts). */
  enviarReporte(x: { descripcion: string; captura: string | null; log: boolean }): Promise<{ ok: true } | { ok: false; error: string }>;
  /**
   * Retomar un líder sin proceso (`Lider.caido`): pasa a ser de la app y queda listo para
   * escribirle. No lanza nada ni le manda nada: sale con el primer mensaje del usuario.
   */
  liderRetomar(sid: string, x: { modelo: string; effort: string; nombre?: string }): Promise<Retomado>;
  /**
   * Seguir la conversación desde el mensaje `uuid` (Editar: el anterior al editado; Volver acá: el mismo) con `texto`.
   * Lo posterior queda en el transcript pero ya no cuenta; no compacta. Anda también con un líder sin proceso.
   */
  /** `previa`: el punto es anterior a una compactación; devuelve el sid del líder nuevo en que sigue, o `null` si siguió en el mismo. */
  liderRebobinar(sid: string, uuid: string, x: EnvioLider, previa?: boolean): Promise<string | null>;
  /** Un líder nuevo con la conversación de `sid` hasta el mensaje `uuid`; el original no se toca. Devuelve el sid del nuevo. */
  liderRamificar(sid: string, uuid: string, x: { modelo: string; effort: string }): Promise<string>;
  /** «Seguir con otro modelo» (#1791): un líder nuevo, en la misma carpeta, con el resumen de traspaso de `sid` como primer mensaje; el original no se toca. Devuelve el sid del nuevo. */
  liderSeguirCon(sid: string, x: { modelo: string; effort: string }): Promise<string>;
  /** «Revisar con otro modelo»: de esos `ids`, los que sirven de revisor (Claude o Gemini, no desactivados en Ajustes). */
  liderRevisores(ids: string[]): Promise<string[]>;
  /** «Revisar con otro modelo»: `modelo` lee el plan pendiente `id` del líder `sid`. Vuelve enseguida con el estado; el progreso llega por el evento `revision` del líder. */
  liderRevisarPlan(sid: string, id: string, x: { modelo: string; effort: string; nombre: string }): Promise<RevisionEstado>;
  /** El estado de la revisión de ese líder (la que corre, o cómo terminó la última); `null`: ninguna. */
  liderRevisionDe(sid: string): Promise<RevisionEstado | null>;
  /** Corta al revisor (lo mata). */
  liderRevisionCancelar(sid: string): Promise<boolean>;
  /** Reintenta entregar la revisión guardada que no entró en la cola del líder. */
  liderRevisionReintentar(sid: string): Promise<RevisionEstado | null>;
  /** Saca de la vista la última revisión terminada. */
  liderRevisionDescartar(sid: string): Promise<void>;
  /** Modo debate de «Revisar con otro modelo»: 2 o 3 modelos debaten el plan pendiente `id`. Vuelve enseguida con el estado; cada turno llega por `alDebate`. */
  liderDebatirPlan(sid: string, id: string, x: { participantes: { modelo: string; effort: string; nombre: string }[]; rondas: number; informe: boolean }): Promise<EstadoDebate>;
  /** El estado del debate de ese líder (el que corre, o cómo terminó el último); `null`: ninguno. */
  debateDe(sid: string): Promise<EstadoDebate | null>;
  /** Contesta la pregunta pendiente del debate: una de sus opciones, o `null` para «Seguir sin responder». */
  debateResponder(sid: string, respuesta: string | null): Promise<boolean>;
  /** «Cortar y concluir». */
  debateCortar(sid: string): Promise<void>;
  /** «Cancelar»: no se manda nada al líder. */
  debateCancelar(sid: string): Promise<void>;
  /** Saca de la vista el último debate terminado. */
  debateDescartar(sid: string): Promise<void>;
  /** Cada turno y cada cambio de estado de un debate (de cualquier líder: el evento trae su `sid`). */
  alDebate(fn: (e: EventoDebate) => void): () => void;
  /** El cierre por cupo de cada chat (tarjeta «Cupo bajo»): los que cerraron, con su hora de vuelta y el interruptor de retomar solo. */
  liderCierres(): Promise<CierreVisto[]>;
  /** «Retomar solo cuando vuelva el cupo» de un chat. */
  ponerRetomarCierre(sid: string, on: boolean): Promise<void>;
  /** Cambió el cierre de algún chat: llega la lista entera. */
  alCierreLider(fn: (l: CierreVisto[]) => void): () => void;
  /** Los puntos de control de la conversación (uno por turno: qué archivos tocó). Sin git en su carpeta, vacío. */
  liderPuntos(sid: string): Promise<PuntoControl[]>;
  /** El diff (unificado) de un turno, de uno de sus archivos o de todos. */
  liderPuntoDif(sid: string, id: string, ruta?: string): Promise<{ texto: string; cortado: boolean; enPc?: boolean }>;
  /** «Volver a antes de este turno»: deja los archivos como estaban. Falla si el líder está trabajando. */
  liderPuntoVolver(sid: string, id: string): Promise<{ restaurados: number; borrados: number }>;
  /** Su transcript, con la forma de `pa --hilo --json`. */
  liderConversacion(
    sid: string,
    antes: number | null,
    opts?: { n?: number; sinImagenes?: boolean; parcial?: boolean; antesUuid?: string | null; antesOffset?: number; parcialTotal?: number | null },
  ): Promise<RespuestaHilo>;
  /** Los mensajes de la persona y las decisiones de antes de `antes` (`lider:marcas`), sin validar. `null`: no hay índice (fixtures): se sacan de las páginas. */
  liderMarcas(sid: string, antes: number, cola?: { parcial: true; antesUuid?: string; antesOffset?: number; parcialTotal: number }): Promise<unknown>;
  /** Sólo las imágenes en base64 de una página del líder, pedidas después de pintar el texto. */
  liderImagenes(sid: string, antes: number | null, opts?: { n?: number }): Promise<RespuestaImagenes>;
  /** Las compactaciones del chat entero, si la página las trajo sólo de la cola (`conteoPendiente`). `null`: no se supo. */
  liderConteo(sid: string): Promise<{ compactaciones: number; dejo?: number } | null>;
  /** Mirar el transcript del líder abierto (`null`: ninguno). */
  liderMirar(sid: string | null): void;
  /** Lo que integraron los workers del chat `sid` (`registro:chat`), sin validar. */
  registroDelChat(sid: string): Promise<unknown>;
  /** El Registro terminó de releer git: hay que volver a pedir. */
  alRegistro(fn: () => void): () => void;
  /** El usuario abrió esa conversación (o volvió a la ventana con ella a la vista): el líder deja de esperarlo (electron/espera.ts). */
  liderVisto(sid: string): void;
  /** "Te espera" en la pantalla de la PC: cuántos esperan (tooltip y punto de la bandeja) y la notificación de escritorio. Sin ventana (navegador, fixtures) no hacen nada. */
  esperaEstado(x: { n: number; texto: string }): void;
  esperaNotificar(x: { sid: string; titulo: string; cuerpo: string }): void;
  /** El usuario tocó una notificación: abrir esa conversación. */
  alAbrirEspera(fn: (sid: string) => void): () => void;
  /**
   * Traer a la app un líder abierto en una terminal: cierra ese `claude` (por su pid) y queda
   * como líder de la app, listo para escribirle. Si está haciendo algo contesta `trabajando`
   * y no toca nada: se vuelve a pedir con `cortar` cuando el usuario dijo que sí.
   */
  liderTraer(sid: string, x: { modelo: string; effort: string; nombre?: string; modo?: string; cortar?: boolean }): Promise<Traido>;
  /** "Ir a la ventana" de un líder de la terminal; `false` si ya no se la pudo ubicar. */
  liderIr(pid: number): Promise<boolean>;
  /** ¿Se puede ubicar su ventana? Si no, no se ofrece el botón. */
  liderUbicable(pid: number): Promise<boolean>;
  /**
   * La cola de un líder (electron/cola.ts): lo que se le manda a mitad de un turno espera ahí
   * (en el main, guardado) y sale solo cuando queda libre. Al de una terminal, al terminar su
   * turno se lo trae y sale. Rechaza si el envío no sirve.
   */
  liderEncolar(sid: string, x: Omit<Encolado, "id"> & { clave?: string }): Promise<void>;
  /** Lo elegido en la caja (modelo y esfuerzo) con cola: lo que lleva el mensaje cuando sale de la cola. */
  liderColaSeleccion(sid: string, modelo: string, effort: string): void;
  /** Rechaza si no se pudo (la red cortada): el mensaje sigue en la cola. */
  liderColaQuitar(sid: string, id: number): Promise<void>;
  /** Cambia un mensaje que todavía espera; rechaza si ya salió. */
  liderColaEditar(sid: string, id: number, texto: string, sinImagenes?: number[]): Promise<void>;
  liderColaOrden(sid: string, ids: number[]): void;
  /** Mientras se edita, arrastra o confirma, lo de ese líder no sale (se renueva repitiéndolo). */
  liderColaRetener(sid: string, si: boolean): void;
  /** Ahora: reintenta lo que no había salido y, con `cortar`, corta lo que hace el de la terminal. */
  liderColaYa(sid: string, cortar: boolean): void;
  /** Las colas con algo (al abrir la vista). */
  liderColas(): Promise<AvisoCola[]>;
  alColaLider(fn: (a: AvisoCola) => void): () => void;
  /**
   * Mensajes programados y conversaciones pospuestas (electron/programados.ts): un mensaje que sale solo a una hora y una conversación
   * que se va de la barra hasta una hora. Viven en el main (guardados: un reinicio no los pierde). Rechazan si el pedido no sirve.
   */
  programados(): Promise<EstadoProgramados>;
  programar(x: { sid: string; texto: string; cuando: number; modelo: string; effort: string; modo?: string; nombre?: string; escrito?: string }): Promise<void>;
  programadoQuitar(id: number): Promise<void>;
  programadoReprogramar(id: number, cuando: number): Promise<void>;
  posponerLider(sid: string, hasta: number, nombre?: string): Promise<void>;
  despertarLider(sid: string): Promise<void>;
  alProgramados(fn: (a: AvisoProgramados) => void): () => void;
  alEventoLider(fn: (sid: string, e: EventoLider) => void): () => void;
  /** Cambió el transcript del líder mirado. */
  alTranscript(fn: (sid: string) => void): () => void;
  /** Quién está compactando su contexto ahora (electron/compactando.ts): id de un run o de un líder → epoch (s) desde cuándo. */
  compactando(): Promise<Compactando>;
  alCambiarCompactando(fn: (c: Compactando) => void): () => void;
  /** Los subagentes que lanzó cada sesión con proceso (electron/subagentes.ts): sesión → lista, y el informe entero de uno terminado. */
  subagentes(): Promise<Subagentes>;
  alCambiarSubagentes(fn: (s: Subagentes) => void): () => void;
  subagenteInforme(sid: string, id: string): Promise<string | null>;
  /** Los encargos recientes del orquestador de fondo (electron/orquestador.ts), opcionalmente filtrados por líder. */
  orquestadores(liderSid?: string): Promise<EncargoOrquestador[]>;
  alCambiarOrquestadores(fn: (lista: EncargoOrquestador[]) => void): () => void;
  /** Cerrar del todo (Ctrl+Q, la bandeja) con lo elegido en el diálogo: sale, o devuelve cuántos líderes están respondiendo (para confirmar). */
  salir(x: { modo: "seguir" | "parar"; forzar: boolean }): Promise<number>;
  /** La bandeja del sistema pide Cerrar del todo: la vista abre su diálogo. Sin bandeja (navegador, fixtures) no llega nada. */
  alPedirSalida(fn: () => void): () => void;
  /** Los textos del menú de la bandeja, ya traducidos (se mandan al main con cada cambio de idioma). */
  textosBandeja(t: { abrir: string; cerrar: string }): void;
  /** Qué máquinas hay y cómo están: sin otra configurada, nada se muestra de ellas (src/maquinas.ts). */
  maquinas(): Promise<Maquinas>;
  alCambiarMaquinas(fn: (m: Maquinas) => void): () => void;
  /** Hay un build de trama más nuevo que el que corre: el cartel de la barra (src/barra/Reinicio.tsx). */
  reinicio(): Promise<Reinicio>;
  alCambiarReinicio(fn: (r: Reinicio) => void): () => void;
  /** La PC que esta máquina sabe prender; null donde no hay (la PC misma). Se vuelve a mirar cada vez que se llama. */
  pc(): Promise<EstadoPc | null>;
  alCambiarPc(fn: (e: EstadoPc | null) => void): () => void;
  prenderPc(): void;
  /** Reiniciar: ya, o cuando terminen las tareas que cortaría. */
  pedirReinicio(igual?: boolean): void;
  /** Dejar de esperar: el cartel sigue. */
  cancelarReinicio(): void;
  /** Hay un Claude Code más nuevo que el instalado (`null`: no, o no se pudo saber). */
  avisoClaude(): Promise<AvisoClaude | null>;
  alCambiarAvisoClaude(fn: (a: AvisoClaude | null) => void): () => void;
  /** Dismiss: no avisar más de esa versión. */
  descartarAvisoClaude(): void;
  /** El CHANGELOG de Claude Code en el navegador. */
  abrirChangelog(): void;
  /** Actualizar Claude Code (`claude update`); `abiertos`: líderes de la app que siguen con la vieja. */
  actualizarClaude(): Promise<Actualizado>;
  /** El aviso de "hay una Trama nueva" (release de GitHub); `null` si no hay, no se pudo saber, o esta instalación no viene de un checkout. */
  avisoTrama(): Promise<AvisoClaude | null>;
  alCambiarAvisoTrama(fn: (a: AvisoClaude | null) => void): () => void;
  /** "Check for updates" (Ajustes > General): consulta ya; `ultima` null si no se pudo saber. El aviso de la barra sale solo. */
  buscarTrama(): Promise<BuscadaTrama>;
  /** "Ahora no": no avisar de esa versión. */
  descartarAvisoTrama(): void;
  /** "Release notes" del aviso de Trama: abre la URL (de github.com) en el navegador del sistema. */
  abrirNotasTrama(url: string): void;
  /**
   * Actualizar (`git fetch --tags`, el tag nuevo y el instalador, en el main). "ya" arranca ahora; "esperar" espera a que no haya
   * líder trabajando ni worker vivo. Contesta al arrancar (el instalador reinicia el motor): el avance es `estadoActTrama`.
   */
  actualizarTrama(modo: "ya" | "esperar", clave?: string): Promise<Actualizado>;
  cancelarEsperaTrama(): void;
  /** Reconocer el "instalada" o el error. */
  limpiarTrama(): void;
  estadoActTrama(): Promise<EstadoActTrama>;
  alCambiarActTrama(fn: (e: EstadoActTrama) => void): () => void;
  /** Los eventos de salud de Trama de los últimos `dias` días (`{ t, tipo, ... }`, sin validar): `salud:eventos`, electron/salud-eventos.ts. La cuenta es de `paneles/salud-resumen.ts`. */
  saludEventos(dias: number): Promise<unknown>;
  /** Qué cortaría Actualizar ahora. */
  ocupacionTrama(): Promise<OcupacionTrama>;
  /** Qué equipo es el del motor y si puede actualizarse solo; `null`: no contestó. */
  equipoTrama(): Promise<EquipoTrama | null>;
  /** Reinicia la ventana de la PC (sin el main de la ventana, recarga la página). */
  reiniciarVentana(): void;
  /** Actualizar seguro: la versión anterior guardada a la que se puede volver (`version: null` si no hay); `null` si esta ventana no maneja versiones (el navegador, el celular). */
  versionAnterior(): Promise<{ version: string | null } | null>;
  /** Los pedidos de sudo que ya pasaron (electron/sudo-historial.ts); `null` si no se puede leer (el navegador sin identidad, un main de antes). */
  historialSudo(): Promise<HistorialSudo | null>;
  /** Vuelve a esa versión y reinicia Trama; el error (corto) si no se pudo. */
  volverAVersionAnterior(): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Lo que pasó si Trama volvió sola a la anterior (o con el botón) y todavía no se avisó; se gasta al leerlo. */
  avisoVuelta(): Promise<AvisoVuelta | null>;
  /** Si la AppImage dejó `pa` en una carpeta que no está en el PATH: qué agregar y dónde; se gasta al leerlo. */
  avisoPath(): Promise<AvisoPath | null>;
  /** Lo mismo para Antigravity CLI (`agy`): `null` también si no está instalado. */
  avisoAgy(): Promise<AvisoClaude | null>;
  alCambiarAvisoAgy(fn: (a: AvisoClaude | null) => void): () => void;
  descartarAvisoAgy(): void;
  /** Actualizar agy (sin terminal); `abiertos` es siempre 0. */
  actualizarAgy(): Promise<Actualizado>;
  /** El aviso de Codex CLI, con un comando para copiar si la app no puede actualizarlo. */
  avisoCodex(): Promise<AvisoClaude | null>;
  alCambiarAvisoCodex(fn: (a: AvisoClaude | null) => void): () => void;
  descartarAvisoCodex(): void;
  actualizarCodex(): Promise<Actualizado>;
  /** Qué falta del setup (Handy, agy, Ollama, el login); vacío si todo está o no se avisa en esta máquina. */
  faltasSetup(): Promise<FaltaSetup[]>;
  /** No avisar más de esa falta. */
  descartarSetup(id: FaltaSetup["id"]): void;
  /** Si Claude y Gemini (agy) están conectados, según el motor (electron/cuentas.ts); `null`: no se pudo preguntar. */
  cuentas(): Promise<EstadoCuentas | null>;
  /** Las cuentas por proveedor que dice el CLI `cuentas` del motor; `null`: no está instalado (todo se ve con una cuenta por proveedor). `verificar` le pregunta el login a cada una (lento). */
  listaCuentas(verificar: boolean): Promise<ListaCuentas | null>;
  /** Crea la cuenta (sin login) y devuelve su id. Un fallo vuelve como `{ ok: false, error }` (clave `main.*` o texto del CLI). */
  agregarCuenta(proveedor: ProveedorCuenta, nombre: string): Promise<ResultadoCuenta>;
  renombrarCuenta(id: string, nombre: string): Promise<ResultadoCuenta>;
  /** Saca la cuenta; con `borrarCredenciales`, también su carpeta de sesión. */
  quitarCuenta(id: string, borrarCredenciales: boolean): Promise<ResultadoCuenta>;
  /** El inicio de sesión de esa cuenta en una terminal de la PC; vuelve cuando la persona termina. */
  loginCuenta(id: string): Promise<ResultadoCuenta>;
  /**
   * «Usar un reset de límite»: `claude /limit-reset` en una terminal de la PC (los resets que regala claude.ai se ven, se eligen y
   * se confirman ahí). En Linux vuelve cuando la terminal se cierra, con el uso ya pedido de nuevo; en la carcasa de Windows, al abrirla.
   */
  limiteReset(): Promise<ResultadoCuenta>;
  /** El inicio de sesión de Grok que hay en curso (o cómo terminó el último); `null`: desde acá no se puede conectar (el celular). */
  loginGrok(): Promise<LoginGrok | null>;
  conectarGrok(): Promise<LoginGrok | null>;
  cancelarGrok(): Promise<LoginGrok | null>;
  /** `grok logout`: cierra la sesión de Grok en la PC. */
  salirGrok(): Promise<ResultadoCuenta>;
  /** Cambió la fase (el aviso no trae el código: se vuelve a pedir con `loginGrok`). */
  alCambiarGrok(fn: () => void): () => void;
  /** El plan de una cuenta agregada: el de OpenCode (gratis / go / go-plus) o el de Claude (pro / max), con `cuentas plan`. */
  planCuenta(id: string, plan: PlanCuentaOc | PlanCuentaClaude): Promise<ResultadoCuenta>;
  /** Deja a esa cuenta como la principal de su proveedor; un turno en curso no cambia. */
  preferirCuenta(id: string): Promise<ResultadoCuenta>;
  /** Relanzar con la versión nueva los líderes que no están respondiendo. */
  reiniciarLideres(): Promise<{ reiniciados: number; ocupados: number }>;
}

/** Lo que cortaría reiniciar el motor (electron/actualizacion-trama.ts `Ocupacion`). */
export type OcupacionTrama = { lideres: number; workers: number; otras: number; leyendo: boolean; detalle?: CorriendoTrama[] };
/** Cada cosa que está corriendo (electron/actualizacion-trama.ts `Corriendo`). */
export type CorriendoTrama = { tipo: "chat" | "worker" | "integracion"; id: string; nombre: string; chat?: string; enCola?: true };
/** El equipo del motor (electron/equipo.ts). */
export type EquipoTrama = { so: string; tipo: "pc" | "laptop" | "servidor"; version: string | null; puede: boolean };
export const SIN_OCUPAR: OcupacionTrama = { lideres: 0, workers: 0, otras: 0, leyendo: false };
/** En qué anda Actualizar (electron/actualizacion-trama.ts `EstadoAct`, con la tabla de lo que significa cada uno; `etapaTrama` lo da en una palabra). */
export type EstadoActTrama =
  | { fase: "nada"; preparacion?: "preparando" | "lista"; version?: string }
  | { fase: "esperando"; version: string; preparacion?: "preparando" | "lista"; /** Los chats que se esperan. */ espera?: string[] }
  | { fase: "hecho"; version: string }
  | { fase: "instalando"; version: string; paso?: PasoInstalacion; desde?: number; ultima?: number; registro?: string; previsto?: Partial<Record<PasoInstalacion, number>> }
  | { fase: "error"; error: string };
/** En qué paso va la instalación (electron/actualizacion-trama.ts `PasoAct`). */
export type PasoInstalacion = "bajando" | "compilando" | "motor" | "ventana";
export const PASOS_INSTALACION: readonly PasoInstalacion[] = ["bajando", "compilando", "motor", "ventana"];

export type Actualizado = { ok: true; version: string; abiertos: number } | { ok: false; error: string; abiertos: number; /** Desde el celular: hay que pedir la contraseña de la PC y volver a llamar con ella. */ falta?: "clave" };

/** Los umbrales del anillo de contexto (electron/contexto.ts); `null`, no se pudo leer. */
export type Umbrales = { autoCompact: number | null; /** «Contexto antes de compactar» (modelos.json y PA_AUTOCOMPACT), para resolver el tope de un líder por su modelo. */ tope?: { conf: TopeConf | null; env: TopeEntorno }; /** Ofrecer «Seguir en un chat limpio» (`chat_limpio`). */ limpio?: boolean };

/** `sucio` (sólo el de Trama): el checkout de donde se instaló tiene cambios sin commitear y Actualizar no tocaría nada. */
export type AvisoClaude = { instalada: string; ultima: string; sucio?: boolean; notas?: string; comando?: string; /** Sólo Trama: las primeras viñetas de la nueva y lo que tardó en actualizarse las últimas veces. */ cambios?: string[]; tardaMs?: number };
export type BuscadaTrama = { ultima: string | null; nueva: boolean };
/** Trama volvió a una versión anterior: `de` es la que no sirvió, `a` la que quedó; `motivo`, por qué (electron/arranque-seguro.ts). */
export type AvisoVuelta = { de: string; a: string; motivo: "lento" | "cierres" | "manual" };
const avisoVueltaValido = (x: unknown): AvisoVuelta | null => {
  const o = (x ?? {}) as Partial<AvisoVuelta>;
  const v = (s: unknown): s is string => typeof s === "string" && /^\d+\.\d+\.\d+$/.test(s);
  return v(o.de) && v(o.a) && (o.motivo === "lento" || o.motivo === "cierres" || o.motivo === "manual") ? { de: o.de, a: o.a, motivo: o.motivo } : null;
};

/** La línea que suma ~/.local/bin al PATH (electron/comandos-instalar.ts); `archivo: null`, se corre en una terminal (fish). */
export type AvisoPath = { linea: string; archivo: string | null };
const avisoPathValido = (x: unknown): AvisoPath | null => {
  const o = (x ?? {}) as Partial<AvisoPath>;
  return typeof o.linea === "string" && o.linea && (o.archivo === null || typeof o.archivo === "string") ? { linea: o.linea, archivo: o.archivo } : null;
};

/** Una cuenta de un CLI: `cuenta` es con quién está conectada; `error`, por qué no se pudo saber. */
export type CuentaEstado = { instalado: boolean; logueado: boolean; cuenta: string | null; error: string | null; /** La sesión está pero venció (sólo Claude). */ vencida?: true };
export type EstadoCuentas = { claude: CuentaEstado; agy: CuentaEstado; codex?: CuentaEstado; grok?: CuentaEstado };
const cuentaValida = (x: unknown): CuentaEstado => {
  const o = (x ?? {}) as Partial<CuentaEstado>;
  return { instalado: o.instalado === true, logueado: o.logueado === true, cuenta: typeof o.cuenta === "string" && o.cuenta ? o.cuenta : null, error: typeof o.error === "string" && o.error ? o.error : null, ...(o.vencida === true ? { vencida: true as const } : {}) };
};
/** Sólo la forma esperada; cualquier otra cosa es «no se pudo preguntar». */
export const cuentasValidas = (x: unknown): EstadoCuentas | null => {
  const o = x as { version?: unknown; claude?: unknown; agy?: unknown; codex?: unknown; grok?: unknown } | null;
  return o && o.version === 1 && o.claude && o.agy ? { claude: cuentaValida(o.claude), agy: cuentaValida(o.agy), ...(o.codex ? { codex: cuentaValida(o.codex) } : {}), ...(o.grok ? { grok: cuentaValida(o.grok) } : {}) } : null;
};

/** Lo que falta del setup de esta máquina (electron/setup.ts) y el enlace para conseguirlo. */
export type FaltaSetup = { id: "git" | "handy" | "agy" | "ollama" | "login"; url: string };
const IDS_SETUP = new Set<string>(["git", "handy", "agy", "ollama", "login"]);
/** Sólo ids conocidos y enlaces http(s): lo que llega de afuera no se pinta tal cual. */
const faltasValidas = (x: unknown): FaltaSetup[] => {
  const l = (x as { faltas?: unknown } | null)?.faltas;
  if (!Array.isArray(l)) return [];
  return l.flatMap((f) => {
    const { id, url } = (f ?? {}) as { id?: unknown; url?: unknown };
    return typeof id === "string" && IDS_SETUP.has(id) && typeof url === "string" && /^https?:\/\//.test(url) ? [{ id, url } as FaltaSetup] : [];
  });
};

/**
 * Las máquinas de `maquinas.json` vistas desde esta trama. `estado` de cada otra: `conectando` (todavía no contestó),
 * `conectada`, `soloLectura` (conectada con otra versión: sus filas se ven y nada se le manda) y `sinConexion`
 * (cayó, o no es un motor de trama: sus filas no están).
 */
export type EstadoMaquina = "conectando" | "conectada" | "soloLectura" | "sinConexion";
/** `color`: el que se le eligió en Ajustes (`#rrggbb`), si eligió uno. */
export type Maquinas = { esta: { id: string; nombre: string; color?: string }; otras: { id: string; nombre: string; color?: string; estado: EstadoMaquina }[] };
const SOLA: Maquinas = { esta: { id: "pc", nombre: "PC" }, otras: [] };
const textoNoVacio = (x: unknown, otro: string) => (typeof x === "string" && x !== "" ? x : otro);
const colorValido = (x: unknown): { color?: string } => (typeof x === "string" && /^#[0-9a-f]{6}$/i.test(x) ? { color: x } : {});
const maquinasValidas = (x: unknown): Maquinas => {
  const m = x as { esta?: { id?: unknown; nombre?: unknown; color?: unknown }; otras?: unknown } | null;
  if (!m || typeof m !== "object" || !Array.isArray(m.otras)) return SOLA;
  const id = textoNoVacio(m.esta?.id, "pc");
  return {
    esta: { id, nombre: textoNoVacio(m.esta?.nombre, id), ...colorValido(m.esta?.color) },
    otras: m.otras.flatMap((o: { id?: unknown; nombre?: unknown; color?: unknown; fase?: unknown; acceso?: unknown }) => {
      if (!o || typeof o.id !== "string" || o.id === "") return [];
      const estado: EstadoMaquina =
        o.fase === "conectando" ? "conectando" : o.fase !== "conectada" || o.acceso === "no" ? "sinConexion" : o.acceso === "leer" ? "soloLectura" : "conectada";
      return [{ id: o.id, nombre: textoNoVacio(o.nombre, o.id), ...colorValido(o.color), estado }];
    }),
  };
};
/** Las capturas de dos máquinas: `maquinas`, `maquinas-lider` (conectada), `maquinas-caida` (la otra máquina sin conexión), `maquinas-version` (otra versión, sólo lectura) y `maquinas-selector[-caida]` (la caja de un líder nuevo con el selector abierto). */
const EN_DOS = ["maquinas", "maquinas-caida", "maquinas-version", "maquinas-lider", "maquinas-selector", "maquinas-selector-caida"];
const maquinasDeCaptura = (): Maquinas =>
  DOS_MAQUINAS
    ? maquinasDos()
    : MODO.captura && EN_DOS.includes(MODO.captura)
    ? {
        esta: { id: "pc", nombre: "PC" },
        otras: [{ id: "dell", nombre: "Dell", estado: MODO.captura === "maquinas-caida" || MODO.captura === "maquinas-selector-caida" ? "sinConexion" : MODO.captura === "maquinas-version" ? "soloLectura" : "conectada" }],
      }
    : SOLA;
/** Las filas de la otra máquina: están con la otra máquina conectada (también en sólo lectura); caída, no. */
const filasDelDell = () => MODO.captura === "maquinas" || MODO.captura === "maquinas-version" || MODO.captura === "maquinas-lider";

/**
 * La PC vista desde la otra máquina (electron/pc-estado.ts): `apagada` (no contesta), `prendiendo` (salió el paquete) o `prendida`.
 * `url`: la trama de la PC, para Abrir. `error`: por qué no prendió (lo que dijo el comando, o una clave del main).
 */
export type EstadoPc = { nombre: string; url: string; estado: "apagada" | "prendiendo" | "prendida"; error: string | null };
const pcValida = (x: unknown): EstadoPc | null => {
  const p = x as Partial<EstadoPc> | null;
  if (!p || typeof p.nombre !== "string" || typeof p.url !== "string") return null;
  const estado = p.estado === "prendiendo" || p.estado === "prendida" ? p.estado : "apagada";
  return { nombre: p.nombre, url: p.url, estado, error: typeof p.error === "string" && p.error ? p.error : null };
};
/** Capturas `pc-apagada`, `pc-prendiendo` y `pc-prendida`; fuera de ellas no hay PC (la PC no se prende a sí misma). */
const pcDeCaptura = (): EstadoPc | null => {
  const c = MODO.captura;
  if (c === "pc-apagada") return { nombre: "PC", url: "http://192.0.2.1:4545", estado: "apagada", error: null };
  if (c === "pc-prendiendo") return { nombre: "PC", url: "http://192.0.2.1:4545", estado: "prendiendo", error: null };
  if (c === "pc-prendida") return { nombre: "PC", url: "http://192.0.2.1:4545", estado: "prendida", error: null };
  return null;
};
let pcFija: EstadoPc | null = pcDeCaptura();
const oyentesPc = new Set<(e: EstadoPc | null) => void>();

/**
 * `pedido`: El usuario ya tocó Reiniciar y espera a `tareas` (los líderes de `espera`, por nombre, o una integración).
 * `colgado`: lo que espera lleva 20 min sin un evento y se puede "Reiniciar igual". `saliendo`: se está reiniciando.
 */
export type Reinicio = { hay: boolean; pedido: boolean; tareas: number; saliendo: boolean; espera: string[]; integrando: boolean; colgado: boolean };
const SIN_REINICIO: Reinicio = { hay: false, pedido: false, tareas: 0, saliendo: false, espera: [], integrando: false, colgado: false };
const reinicioValido = (x: unknown): Reinicio => {
  const r = x as Partial<Reinicio> | null;
  if (!r || r.hay !== true) return SIN_REINICIO;
  return {
    hay: true,
    pedido: r.pedido === true,
    tareas: typeof r.tareas === "number" && r.tareas > 0 ? Math.round(r.tareas) : 0,
    saliendo: r.saliendo === true,
    espera: Array.isArray(r.espera) ? r.espera.filter((n): n is string => typeof n === "string" && n !== "") : [],
    integrando: r.integrando === true,
    colgado: r.colgado === true,
  };
};
/**
 * Capturas `actualizacion` (el cartel), `actualizacion-espera` (pedido, esperando a un líder y a uno de sus workers)
 * y `actualizacion-colgado` (lo mismo, sin eventos hace 20 min: "Reiniciar igual").
 */
const reinicioDeCaptura = (): Reinicio => {
  const c = MODO.captura;
  if (c === "actualizacion") return { ...SIN_REINICIO, hay: true };
  if (c === "actualizacion-espera") return { ...SIN_REINICIO, hay: true, pedido: true, tareas: 2, espera: ["ana-ab"] };
  if (c === "actualizacion-colgado") return { ...SIN_REINICIO, hay: true, pedido: true, tareas: 2, espera: ["ana-ab"], colgado: true };
  return SIN_REINICIO;
};
let reinicioFijo: Reinicio = reinicioDeCaptura();
const oyentesReinicio = new Set<(r: Reinicio) => void>();
const ponerReinicioFijo = (r: Reinicio) => {
  reinicioFijo = r;
  oyentesReinicio.forEach((f) => f(r));
};

/** Lo que manda el main, mirado antes de creerle. */
const natural = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
const ocupacionValida = (x: unknown): OcupacionTrama => {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  return { lideres: natural(o.lideres), workers: natural(o.workers), otras: natural(o.otras), leyendo: o.leyendo === true, ...(Array.isArray(o.detalle) ? { detalle: o.detalle.flatMap(corriendoValido) } : {}) };
};
const corriendoValido = (x: unknown): CorriendoTrama[] => {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const tipo = (["chat", "worker", "integracion"] as const).find((t) => t === o.tipo);
  if (!tipo || typeof o.id !== "string") return [];
  return [{ tipo, id: o.id, nombre: typeof o.nombre === "string" ? o.nombre : "", ...(typeof o.chat === "string" && o.chat ? { chat: o.chat } : {}), ...(o.enCola === true ? { enCola: true as const } : {}) }];
};
const equipoValido = (x: unknown): EquipoTrama | null => {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const tipo = (["pc", "laptop", "servidor"] as const).find((t) => t === o.tipo);
  return tipo && typeof o.so === "string" ? { so: o.so, tipo, version: typeof o.version === "string" ? o.version : null, puede: o.puede === true } : null;
};
const estadoActValido = (x: unknown): EstadoActTrama => {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  if (o.fase === "instalando" && typeof o.version === "string" && o.version) {
    const ms = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : undefined);
    const paso = PASOS_INSTALACION.find((p) => p === o.paso);
    const [desde, ultima] = [ms(o.desde), ms(o.ultima)];
    const medidos = PASOS_INSTALACION.flatMap((p) => {
      const v = ms((o.previsto as Record<string, unknown> | undefined)?.[p]);
      return v ? [[p, v] as const] : [];
    });
    return { ...(medidos.length ? { previsto: Object.fromEntries(medidos) } : {}), fase: "instalando", version: o.version, ...(paso ? { paso } : {}), ...(desde ? { desde } : {}), ...(ultima ? { ultima } : {}), ...(typeof o.registro === "string" && o.registro ? { registro: o.registro } : {}) };
  }
  const preparacion = o.preparacion === "preparando" || o.preparacion === "lista" ? { preparacion: o.preparacion as "preparando" | "lista" } : {};
  if (o.fase === "esperando" && typeof o.version === "string" && o.version) {
    const espera = Array.isArray(o.espera) ? o.espera.filter((x): x is string => typeof x === "string" && x !== "") : [];
    return { fase: "esperando", version: o.version, ...preparacion, ...(espera.length ? { espera } : {}) };
  }
  if (o.fase === "hecho" && typeof o.version === "string" && o.version) return { fase: "hecho", version: o.version };
  if (o.fase === "error" && typeof o.error === "string") return { fase: "error", error: o.error };
  if (o.fase === "nada" && preparacion.preparacion && typeof o.version === "string" && o.version) return { fase: "nada", ...preparacion, version: o.version };
  return { fase: "nada" };
};
const buscadaValida = (x: unknown): BuscadaTrama => {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  return { ultima: typeof o.ultima === "string" && o.ultima ? o.ultima : null, nueva: o.nueva === true };
};
const avisoValido = (x: unknown): AvisoClaude | null => {
  const a = x as AvisoClaude | null;
  if (!a || typeof a.instalada !== "string" || typeof a.ultima !== "string") return null;
  return {
    instalada: a.instalada,
    ultima: a.ultima,
    ...(a.sucio === true ? { sucio: true } : {}),
    ...(typeof a.notas === "string" && a.notas.startsWith("https://github.com/") ? { notas: a.notas } : {}),
    ...(typeof a.comando === "string" && a.comando ? { comando: a.comando } : {}),
    ...(Array.isArray(a.cambios) && a.cambios.length ? { cambios: a.cambios.filter((x) => typeof x === "string").slice(0, 3) } : {}),
    ...(typeof a.tardaMs === "number" && a.tardaMs > 0 ? { tardaMs: a.tardaMs } : {}),
  };
};

function actualizacionCli(x: unknown): Actualizado {
  const r = x as Record<string, unknown> | null;
  if (r?.ok === true && typeof r.version === "string") return { ok: true, version: r.version, abiertos: 0 };
  return { ok: false, error: typeof r?.error === "string" && r.error ? textoMain(r.error) : "?", abiertos: 0 };
}

// Con fixtures el aviso sólo sale en sus capturas (las demás quedan como estaban).
let avisoFijo: AvisoClaude | null =
  MODO.captura === "claude" || MODO.captura === "claude-abierto" || MODO.captura === "claude-actualizado" ? { instalada: "2.1.287", ultima: "2.1.300" } : null;
const oyentesAviso = new Set<(a: AvisoClaude | null) => void>();
// Con fixtures no hay aviso de agy ni de Codex (ninguna captura los muestra).
const sinAvisoCli = async () => null;
// `HILOS_VARIANTE=avisos…` suma el aviso de Trama (y las novedades) a cualquier captura, para ver los avisos juntos en el riel.
const CON_AVISOS = MODO.variante?.startsWith("avisos") === true;
// El de Trama sólo sale en sus capturas, forzando una versión vieja (la instalada 0.1.0 contra la última 0.2.0).
let avisoTramaFijo: AvisoClaude | null =
  CON_AVISOS || MODO.captura === "trama" || MODO.captura === "trama-abierto" || MODO.captura === "trama-sucio" || MODO.captura === "trama-ocupado" || MODO.captura === "trama-instalada" || MODO.captura === "trama-clave" || MODO.captura === "trama-esperando" || MODO.captura === "trama-error" || MODO.captura?.startsWith("instalando-")
    ? {
        instalada: "0.1.0",
        ultima: "0.2.0",
        notas: "https://github.com/trama/trama/releases/tag/v0.2.0",
        cambios: ["La barra ocupa menos y se lee de un vistazo.", "El chat aprovecha mejor la pantalla.", "Actualizar ya no tapa nada."],
        tardaMs: 170_000,
        ...(MODO.captura === "trama-sucio" ? { sucio: true } : {}),
      }
    : null;
const oyentesAvisoTrama = new Set<(a: AvisoClaude | null) => void>();
// Actualizar con fixtures: la captura "trama-ocupado" tiene trabajo en curso; la "trama-instalada", la nueva ya instalada.
let ocupacionTramaFija: OcupacionTrama =
  MODO.captura === "trama-ocupado" ? { lideres: 2, workers: 3, otras: 0, leyendo: false } : MODO.captura === "trama-esperando" ? { lideres: 1, workers: 0, otras: 0, leyendo: false } : SIN_OCUPAR;
// Las capturas `instalando-*` (y Ajustes con `HILOS_VARIANTE=trama-instalando`): Trama instalándose en cada paso, con el reloj fijo
// (`INSTANTE_CAPTURA`) para que el tiempo y lo lento salgan siempre iguales. `-lento`: el paso lleva 7 min y el log calló hace 4.
// `-primera`: sin tiempos de actualizaciones anteriores (no hay «Falta cerca de»).
const CAPTURA_INSTALANDO = MODO.captura?.startsWith("instalando-") ? MODO.captura.slice("instalando-".length) : MODO.captura === "ajustes" && MODO.variante === "trama-instalando" ? "compilando" : null;
const T0_CAPTURA = Date.UTC(2026, 10, 11, 12, 0, 0);
export const INSTANTE_CAPTURA: number | undefined = CAPTURA_INSTALANDO ? T0_CAPTURA + (CAPTURA_INSTALANDO === "lento" ? 7 * 60_000 : 72_000) : undefined;
const instalandoFijo = (): EstadoActTrama | null => {
  if (!CAPTURA_INSTALANDO) return null;
  const lento = CAPTURA_INSTALANDO === "lento";
  const paso = lento || CAPTURA_INSTALANDO === "primera" ? "compilando" : PASOS_INSTALACION.find((p) => p === CAPTURA_INSTALANDO);
  const previsto = { bajando: 20_000, compilando: 150_000, motor: 20_000, ventana: 10_000 };
  return { fase: "instalando", version: "0.2.0", ...(paso ? { paso } : {}), ...(CAPTURA_INSTALANDO === "primera" ? {} : { previsto }), desde: T0_CAPTURA, ...(lento ? { ultima: T0_CAPTURA + 3 * 60_000 } : {}), registro: "/tmp/trama-actualizacion.log" };
};
const actCaptura = (): EstadoActTrama | null =>
  MODO.captura === "trama-instalada"
    ? { fase: "hecho", version: "0.2.0" }
    : MODO.captura === "trama-esperando"
      ? { fase: "esperando", version: "0.2.0", preparacion: "lista", espera: ["Copias de seguridad cada noche"] }
      : MODO.captura === "trama-error"
        ? { fase: "error", error: "fatal: unable to access 'github.com': Could not resolve host" }
        : null;
let actTramaFija: EstadoActTrama = actCaptura() ?? instalandoFijo() ?? { fase: "nada" };
const oyentesActTrama = new Set<(e: EstadoActTrama) => void>();
const ponerActTrama = (e: EstadoActTrama) => {
  actTramaFija = e;
  oyentesActTrama.forEach((f) => f(e));
};
const SETUP_FIJO: FaltaSetup[] = [
  { id: "handy", url: "https://handy.computer" },
  { id: "ollama", url: "https://ollama.com/download" },
];

/** Lo que avisa el main de una cola (`AvisoCola`); `null` si no tiene esa forma. */
function avisoCola(x: unknown): AvisoCola | null {
  const a = x as AvisoCola | null;
  const item = (e: unknown) => !!e && typeof (e as Encolado).id === "number" && typeof (e as Encolado).texto === "string";
  if (!a || typeof a.sid !== "string" || !Array.isArray(a.lista) || !a.lista.every(item)) return null;
  if (a.salio && !item(a.salio.item)) return null;
  return { ...a, error: typeof a.error === "string" ? a.error : null };
}

/** Lo que avisa el main de lo programado (`Aviso`); `null` si no tiene esa forma. */
function avisoProgramados(x: unknown): AvisoProgramados | null {
  const a = x as AvisoProgramados | null;
  if (!a || !Array.isArray(a.mensajes) || !Array.isArray(a.pospuestos)) return null;
  const m = (e: unknown) => !!e && typeof (e as { id?: unknown }).id === "number" && typeof (e as { sid?: unknown }).sid === "string" && typeof (e as { texto?: unknown }).texto === "string" && typeof (e as { cuando?: unknown }).cuando === "number";
  const p = (e: unknown) => !!e && typeof (e as { sid?: unknown }).sid === "string" && typeof (e as { hasta?: unknown }).hasta === "number";
  if (!a.mensajes.every(m) || !a.pospuestos.every(p)) return null;
  return a;
}

/** `modo`: sólo para un líder nuevo (el chip de la caja); después se cambia con `liderModo`. */
/** `maquina`: dónde nace un líder nuevo (el selector de la caja); sin él, esta máquina. */
/** Lo que contesta `fuente.liderExtras`. */
export type ResultadoExtras = { ok: boolean; motivo?: string };

export type EnvioLider = { texto: string; /** Los pedidos del tablero abiertos en este chat: el mensaje puede contestar alguno, y lo decide el líder (electron/preguntas-chat.ts). */ preguntas?: number[]; imagenes?: Imagen[]; modelo: string; effort: string; modo?: string; rol?: "analista"; maquina?: string; carpeta?: string; /** Carpeta "Auto" de un líder nuevo: sin `carpeta`, el main de esa máquina elige el proyecto que nombra el mensaje (electron/carpeta-auto.ts). */ auto?: boolean; cuenta?: string; /** Ultracode y Fast que se dejaron prendidos en la caja de un líder nuevo (sólo con un modelo oficial de Anthropic). */ ultracode?: boolean; fast?: boolean; /** Sesión nueva con el relevo compacto, por caché vencida (electron/cache-pregunta.ts). */ empezar?: "resumen"; /** Sólo para la barra: el líder del que salió (resumen o rama), para dejarlo en su misma carpeta. No va al main. */ de?: string; /** La clave del mensaje, si quien lo manda ya tiene una (hilo/salida.ts); si no, se arma al mandar (envio-unico.ts). */ clave?: string };

/** El envío con la clave que trae; sin una, la del envío único. */
const conClave = <T>(sid: string, x: { texto: string; imagenes?: readonly { datos: string }[]; clave?: string }, mandar: (clave: string) => Promise<T>): Promise<T> =>
  x.clave ? mandar(x.clave) : envioUnico(sid, x, mandar);

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Para probar el camino del error: `?falla=cerrar` hace fallar todos los Cerrar; `?falla=lanzar`, retomar un líder. */
const fallaCerrar = MODO.falla === "cerrar" || MODO.falla === "settle";
const fallaLanzar = MODO.falla === "lanzar";

// Lo programado de los fixtures (sin motor): en memoria.
const oyentesProgramados = new Set<(a: AvisoProgramados) => void>();
let programadosFijos: EstadoProgramados | null = null;
/** La captura `programar` arranca con un mensaje programado en el líder de la app y otro líder pospuesto (para ver la lista y la pastilla del pie). */
const fijosProgramados = (): EstadoProgramados => {
  if (programadosFijos) return programadosFijos;
  const ls = MODO.captura === "programar" ? lideresFijos().lideres : [];
  const ahora = Date.now();
  const app = ls.find((l) => l.origen === "app" && l.vivo) ?? ls[0];
  const otro = ls.find((l) => l.id !== app?.id);
  return (programadosFijos = {
    mensajes: app ? [{ id: 1, sid: app.id, texto: "Corré la suite completa y contame qué falla", modelo: app.modelo ?? "claude-fable-5-1", effort: app.effort ?? "med", nombre: app.nombre, cuando: ahora + 90 * 60_000, creado: ahora }] : [],
    pospuestos: otro ? [{ sid: otro.id, hasta: ahora + 26 * 3600_000, desde: ahora, nombre: otro.nombre }] : [],
  });
};
const ponerProgramados = (e: EstadoProgramados) => {
  programadosFijos = e;
  oyentesProgramados.forEach((f) => f(e));
};

const leidosFijos: Leidos = {};
const nombresFijos: Nombres = { titulos: {}, proyectos: {}, ocultos: [], anclados: [...FIJADOS_MUESTRA], orden: { carpetas: [], lideres: {} } };

// Los líderes con fixtures: la charla vive en memoria y la respuesta llega por
// pedacitos, como el stream de `claude`.
const oyentesLider = new Set<(sid: string, e: EventoLider) => void>();
/**
 * Lo que emitió `escenaFija` (capturas y pruebas): se guarda y cada oyente que se anota después lo recibe al anotarse. La escena
 * se arma al montar la barra y quien dibuja la conversación (`hilo/vivo.ts`) recién escucha cuando abre el chat: sin esto la tarjeta
 * de actividad nunca llegaba a dibujarse. El stream real del main no pasa por acá.
 */
const escenaEmitida: Array<[string, EventoLider]> = [];
// La cola puede llegar antes de que se monte el chat. Al suscribirse pide el estado inicial, como en el motor.
let colaDeEscena: AvisoCola | undefined;
// La captura `lider-muerto`: un líder que mataron, con su worker colgando; retomado, pasa a ser de la app.
const oyentesLideres = new Set<(r: RespuestaLideres) => void>();

// Con fixtures no compacta nadie, salvo lo que fuerza la captura `compactando` (o el guion).
let compactandoFijo: Compactando = {};

/** El modelo del dictado de los fixtures: Turbo bajado y elegido, Large v3 sin bajar y otro que Handy ya tiene. */
let dictadoFijo: ModelosDictado = {
  version: 1,
  elegido: MODELO_TURBO,
  motor: "handy",
  modelos: [
    { id: MODELO_TURBO, nombre: "Whisper Large v3 Turbo", bajado: true },
    { id: MODELO_LARGE_V3, nombre: "Whisper Large v3", bajado: false },
    { id: "parakeet-tdt-0.6b-v3", nombre: "Parakeet V3", bajado: true },
  ],
};

/** Lo que dijo el main de los modelos del dictado, validado: versión que no se conoce → error. */
function comoModelosDictado(x: unknown): ModelosDictado {
  const r = x as ModelosDictado | null;
  if (!r || r.version !== 1 || !Array.isArray(r.modelos) || typeof r.elegido !== "string") throw new Error(t("error.version", { que: "dictado", v: String((r as { version?: unknown } | null)?.version), conozco: 1 }));
  return r;
}
const oyentesCompactando = new Set<(c: Compactando) => void>();
/** `id` (un run o un líder) empieza o deja de compactar. Sólo con fixtures. */
export function compactarFijo(id: string, si: boolean) {
  const { [id]: _, ...resto } = compactandoFijo;
  compactandoFijo = si ? { ...resto, [id]: Math.floor(Date.now() / 1000) - 38 } : resto;
  oyentesCompactando.forEach((f) => f(compactandoFijo));
}
// Las capturas de la prensa la prenden y la apagan desde afuera, como el hook.
if (MODO.captura) (globalThis as { __compactar?: typeof compactarFijo }).__compactar = compactarFijo;
/** Lo que manda el main, mirado: sólo los ids con su hora. */
const compactandoDe = (x: unknown): Compactando =>
  x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter((e): e is [string, number] => typeof e[1] === "number")) : {};
/** Lo que manda el main, mirado: sesión → subagentes con los campos de lo que se pinta. */
const subagentesDe = (x: unknown): Subagentes => {
  if (!x || typeof x !== "object") return {};
  const r: Subagentes = {};
  for (const [sid, lista] of Object.entries(x)) {
    if (!Array.isArray(lista)) continue;
    const ok = lista.filter(
      (u): u is Subagente =>
        !!u && typeof u === "object" && typeof u.id === "string" && typeof u.descripcion === "string" && typeof u.inicio === "number" && ["corriendo", "terminado", "error"].includes(u.estado),
    );
    if (ok.length) r[sid] = ok;
  }
  return r;
};
// Las capturas `subagentes` y `subagente-vista`: un líder con dos subagentes corriendo, uno que terminó (con informe más largo) y uno que falló.
const subagentesFijos = (): Subagentes => {
  if (MODO.captura !== "subagentes" && MODO.captura !== "subagente-vista") return {};
  const ahora = Math.floor(Date.now() / 1000);
  const base = { sid: "s-fix-a3", tipo: "general-purpose" };
  return {
    "s-fix-a3": [
      { ...base, id: "b1d2e3f4a5b6c7d8", descripcion: "Revisar los tests del módulo de cauce", modelo: "Sonnet 5.5", esfuerzo: "high", estado: "corriendo", inicio: ahora - 128, ultimo_en: ahora - 9, ultimo: "Bash: npm test -- cauce", tokens: 61200, resultado: null, hay_mas: false },
      {
        ...base,
        id: "c2e3f4a5b6c7d8e9",
        descripcion: "Listar los canales IPC que quedan sin prueba",
        modelo: "Haiku 5.5",
        esfuerzo: "low",
        estado: "terminado",
        inicio: ahora - 400,
        ultimo_en: ahora - 310,
        ultimo: "Quedan 4 canales sin prueba.",
        tokens: 9300,
        resultado: "Quedan 4 canales sin prueba:\n- pasos:mirar\n- pasos:soltar\n- subagentes:leer\n- subagentes:informe",
        hay_mas: true,
      },
      { ...base, id: "d3f4a5b6c7d8e9f0", descripcion: "Medir el arranque en frío", modelo: "Haiku 5.5", esfuerzo: "medium", esfuerzo_heredado: true, estado: "terminado", inicio: ahora - 900, ultimo_en: ahora - 880, ultimo: "Arranque medido: 410 ms en frío.", tokens: 2100, resultado: "Arranque medido: 410 ms en frío.", hay_mas: false },
    ],
  };
};
const oyentesSubagentes = new Set<(s: Subagentes) => void>();
const retomados = new Map<string, string>();
// La captura `lider-terminal`: al escribirle, el de la terminal pasa a ser de la app.
const traidos = new Set<string>();
// La captura `te-espera`: uno de terminal que terminó y uno de la app (el abierto) que pide un permiso.
// La captura `lider-estado` con `dormido`: se fue hace un rato y vuelve en unas horas.
const AUSENCIA_FIJA: Ausencia = { desde: Math.floor(Date.now() / 1000) - 600, hasta: Math.floor(Date.now() / 1000) + 9 * 3600, puede: ["pendiente", "integrar"] };
const conEspera = (r: RespuestaLideres): RespuestaLideres =>
  MODO.captura === "lider-estado" && MODO.variante === "dormido"
    ? { ...r, lideres: r.lideres.map((l) => (l.id === "s-fix-c7" ? { ...l, ausencia: AUSENCIA_FIJA } : l)) }
    : MODO.captura !== "te-espera"
    ? r
    : {
        ...r,
        lideres: r.lideres.map((l) =>
          l.id === "s-fix-a3" ? { ...l, espera: { motivo: "listo" as const, desde: 1 } } : l.id === "s-fix-c7" ? { ...l, espera: { motivo: "pide" as const, desde: 2 }, pide: true } : l,
        ),
      };
const capturaCupoGoogle = MODO.captura === "lider-cierre" && MODO.variante?.startsWith("google-");
const lideresFijos = (): RespuestaLideres =>
  MODO.captura === "dormias" ? lideresDormias(MODO.variante) : conEspera(
    MODO.captura === "lider-gemini" || capturaCupoGoogle
      ? conGemini(lideresBase(), capturaCupoGoogle ? "gemini-4-neon" : undefined)
      : MODO.variante === "grok"
        ? conGemini(lideresBase(), "grok:grok-4.6")
      : MODO.captura === "contexto-prefacio-codex"
        ? conCodex(lideresBase())
        : MODO.captura === "lider-aviso-cambio"
          ? conAvisoCambio(lideresBase())
        : MODO.captura === "lider-limpio"
          ? conLimpio(lideresBase(), MODO.variante)
          : lideresBase(),
  );
/** Captura `lider-gemini` (y las de un líder con `HILOS_VARIANTE=grok`): el líder de la app que se abre corre con Gemini (su razonamiento y sus comandos se ven, no la frase tierna). */
const conGemini = (r: RespuestaLideres, modelo = "gemini-4-hydrogen"): RespuestaLideres => {
  const id = r.lideres.find((l) => l.origen === "app" && l.vivo)?.id ?? r.lideres[0]?.id;
  return { ...r, lideres: r.lideres.map((l) => (l.id === id ? { ...l, modelo, effort: "low" } : l)) };
};
/** Captura `contexto-prefacio-codex`: el líder de la app que se abre corre con ChatGPT (Codex). */
const conCodex = (r: RespuestaLideres): RespuestaLideres => {
  const id = r.lideres.find((l) => l.origen === "app" && l.vivo)?.id ?? r.lideres[0]?.id;
  return { ...r, lideres: r.lideres.map((l) => (l.id === id ? { ...l, modelo: "GPT-6.1 Sol", effort: "medium" } : l)) };
};
/** Captura `lider-aviso-cambio`: el último turno releyó el chat después de más de una hora. */
const conPerdida = (ms: Mensaje[]): Mensaje[] => {
  const k = MODO.captura === "lider-aviso-cambio" ? ms.findLastIndex((m) => m.rol === "assistant" && !!m.texto) : -1;
  return k < 0 ? ms : ms.map((m, i) => (i === k ? { ...m, cachePerdida: { motivo: "hora" as const, tokens: 128_000 } } : m));
};
/** Captura `lider-aviso-cambio`: líder de la app ocioso con caché vivo (`sin-compactar`: motor sin `/compact`). */
const conAvisoCambio = (r: RespuestaLideres): RespuestaLideres => {
  const id = r.lideres.find((l) => l.origen === "app" && l.vivo)?.id ?? r.lideres[0]?.id;
  const ahora = Math.floor(Date.now() / 1000);
  const sinCompactar = MODO.variante === "sin-compactar";
  return {
    ...r,
    lideres: r.lideres.map((l) =>
      l.id === id
        ? {
            ...l,
            ocupado: false,
            vivo: true,
            cache_ttl_s: 3600,
            cache_vence: Math.max(l.cache_vence ?? 0, ahora + 8 * 60 + 40),
            modelo: sinCompactar ? "codex:gpt-6.1-sol" : "claude-opus-5-5",
            effort: sinCompactar ? "medium" : "high",
          }
        : l,
    ),
  };
};
const CON_ESTADOS = ESTADOS && (MODO.captura === "calientes" || MODO.captura === "lista-celular");
const CON_LISTA_A = LISTA_A && (MODO.captura === "calientes" || MODO.captura === "lista-celular");
const hilosDeCaptura = (): RespuestaHilos => {
  if (MODO.boceto) return HILOS_BOCETO;
  if (CON_LISTA_A) return HILOS_CELULAR;
  if (CON_ESTADOS) return HILOS_ESTADOS;
  return MODO.real
      ? (MODO.captura === "calientes" ? HILOS_REAL_CALIENTES : MODO.captura === "lider" ? HILOS_REAL : HILOS_REAL_ACTIVOS)
      : MODO.captura === "lista-celular"
      ? HILOS_CELULAR
      : MODO.captura === "activas"
      ? HILOS_ACTIVAS
      : MODO.captura === "calientes"
      ? MODO.variante?.startsWith("renglones") ? HILOS_RENGLONES : HILOS_CALIENTES
      : MODO.captura === "riel-pulido"
      ? HILOS_RIEL
      : MODO.captura === "atencion"
      ? MODO.variante === "resuelto" ? HILOS_ATENCION_RESUELTO : HILOS_ATENCION
      : MODO.captura === "terminados"
      ? HILOS_TERMINADOS
      : MODO.captura === "lider-sistema" && MODO.variante === "medias"
      ? HILOS_MEDIAS
      : MODO.captura === "lider-estado"
      ? { ...HILOS, hilos: conEstado(HILOS.hilos, MODO.variante) }
      : MODO.captura === "lider-trabaja"
      ? { ...HILOS, hilos: conEstado(HILOS.hilos, vTecho() === "nada" ? "vacio" : "techo") }
      : MODO.captura === "lider-techo"
      ? { ...HILOS, hilos: conEstado(HILOS.hilos, MODO.variante === "una" ? "uno" : /^(?:tres|espera)/.test(MODO.variante ?? "") ? "techo" : "vacio") }
      : MODO.captura === "worker-en-cola"
        ? HILOS_EN_COLA
        : filasDelDell()
          ? { ...HILOS, hilos: [...HILOS.hilos, ...HILOS_DELL] }
          : HILOS;
};
const lideresBase = (): RespuestaLideres => {
  let r = lideresDeCaptura();
  // `prueba-reposo` con `HILOS_VARIANTE=fondo-estados-gestos`: al chat abierto se le suman cinco que trabajan, para medir la lista con sus logos en marcha.
  if (GESTOS && MODO.captura === "lider-trabajando") r = { ...r, lideres: [...r.lideres, ...LIDERES_GESTOS.filter((l) => HACE_GESTOS[l.id])] };
  return DOS_MAQUINAS ? { ...r, lideres: lideresEnDos(r.lideres) } : r;
};
const lideresDeCaptura = (): RespuestaLideres =>
  MODO.boceto
    ? LIDERES_BOCETO
    : CON_LISTA_A
    ? { ...LIDERES, lideres: LIDERES_CELULAR }
    : CON_ESTADOS
    ? { ...LIDERES, lideres: GESTOS ? LIDERES_GESTOS : LIDERES_ESTADOS }
    : MODO.real
    ? (MODO.captura === "calientes" ? LIDERES_REAL_CALIENTES : LIDERES_REAL)
    :
  MODO.captura === "lista-celular"
    ? { ...LIDERES, lideres: LIDERES_CELULAR }
    : MODO.captura === "activas"
    ? { ...LIDERES, lideres: LIDERES_ACTIVAS }
    : MODO.captura === "calientes"
    ? { ...LIDERES, lideres: MODO.variante?.startsWith("renglones") ? LIDERES_RENGLONES : LIDERES_CALIENTES }
    : MODO.captura === "riel-pulido"
    ? { ...LIDERES, lideres: LIDERES_RIEL }
    : MODO.captura === "atencion"
    ? { ...LIDERES, lideres: MODO.variante === "resuelto" ? LIDERES_ATENCION_RESUELTO : LIDERES_ATENCION }
    : filasDelDell()
    ? { ...LIDERES, lideres: [...LIDERES.lideres, LIDER_DELL] }
    : MODO.captura === "terminados"
    ? { ...LIDERES, lideres: [...LIDERES.lideres, LIDER_TERMINADOS] }
    : MODO.captura === "lider-celular"
        ? { ...LIDERES, lideres: [...LIDERES.lideres, LIDER_CELULAR] }
    : MODO.captura !== "lider-muerto" && MODO.captura !== "lider-app-muerto"
        ? traidos.size
          ? { ...LIDERES, lideres: LIDERES.lideres.map((l) => (traidos.has(l.id) ? { ...l, origen: "app" as const, effort: "high" } : l)) }
          : LIDERES
        : {
            ...LIDERES,
            lideres: [
              ...LIDERES.lideres,
              retomados.has(LIDER_MUERTO.id)
                ? { ...LIDER_MUERTO, caido: undefined, origen: "app" as const, effort: "high" }
                : MODO.captura === "lider-app-muerto"
                  ? { ...LIDER_MUERTO, origen: "app" as const, effort: "high", modo: "bypassPermissions" }
                  : LIDER_MUERTO,
            ],
          };
// La cola con fixtures: la misma del main, con líderes de mentira.
const ocupadosFijos = new Set<string>();
const oyentesCola = new Set<(a: AvisoCola) => void>();
/** La revisión de un plan con fixtures: corriendo hace 1 m 20 s, con pasos y un borrador del texto (capturas `lider-revision-*`). */
function revisionFija(sid: string, planId: string, modelo: string, nombre: string): RevisionEstado {
  const fija = MODO.captura === "lider-revision-vivo" || MODO.captura === "lider-revision-chat";
  return {
    id: "f-revision",
    sid,
    planId,
    modelo,
    nombre,
    fase: "corriendo",
    inicio: Date.now() - (fija ? 80_000 : 0),
    fin: null,
    pasos: fija
      ? [
          { k: "leer", v: "electron/lider.ts" },
          { k: "buscar", v: "mandarDirecto" },
          { k: "leer", v: "electron/cola.ts" },
        ]
      : [],
    texto: fija ? "## Qué está bien\n- El plan entrega la revisión por la cola, no por `mandar`.\n\n## Riesgos y huecos\n- No dice qué pasa si el líder ya no existe." : "",
    error: null,
    reintentable: false,
  };
}
/** El debate de un plan con fixtures (capturas `lider-debate`, en vivo; y `lider-debate-acuerdo`, terminado con «Qué se acordó»). */
function debateFijo(sid: string): EstadoDebate | null {
  const vivo = MODO.captura === "lider-debate";
  if (!vivo && MODO.captura !== "lider-debate-acuerdo") return null;
  const tres = MODO.variante === "tres";
  const turno = (n: number, modelo: string, nombre: string, ronda: number, postura: "acuerdo" | "cambio", argumento: string, pasos: { k: "leer" | "otro"; v: string }[] = []): LineaDebate => ({ n, tipo: "turno", modelo, nombre, ronda, postura, argumento, plan: null, pregunta: null, error: null, pasos });
  const lineas: LineaDebate[] = [
    turno(1, "claude-fable-5-2", "Fable 5.2", 1, "acuerdo", "El plan cubre lo pedido. Sólo revisaría el orden de los pasos.", [{ k: "leer", v: "plan-visitas.md" }]),
    turno(2, "gemini-4-hydrogen", "Gemini 4 Hydrogen", 1, "cambio", "Falta confirmar la página sin el panel antes de prometer la copia al cliente.", [{ k: "leer", v: "cavalier-barbershop.html" }]),
    ...(tres ? [turno(3, "claude-opus-5-5", "Opus 5.5", 1, "acuerdo", "Coincido con el plan; la cuota ajustable es razonable.", [{ k: "leer", v: "cuota.md" }])] : []),
    turno(4, "claude-fable-5-2", "Fable 5.2", 2, "cambio", "El mensaje 5 dice «mañana tipo 12» y choca con la ruta del jueves: VC Imagen es a las 11:40 en Paraná 457. Propongo fijar la visita después de las 13.", [{ k: "leer", v: "plan-visitas.md" }, { k: "otro", v: "negotiation" }]),
  ];
  const participantes: EstadoDebate["participantes"] = [
    { modelo: "claude-fable-5-2", nombre: "Fable 5.2", effort: "high", turnos: 2, activo: true },
    { modelo: "gemini-4-hydrogen", nombre: "Gemini 4 Hydrogen", effort: "high", turnos: vivo ? 1 : 2, activo: true, ...(vivo ? { vivo: { texto: "## Postura\ncambio\n\n## Argumento\nCoincido con mover la visita. Falta comprobar que la página funcione sin el panel antes de prometer la cop", pasos: [{ k: "leer" as const, v: "cavalier-barbershop.html" }] } } : {}) },
    ...(tres ? [{ modelo: "claude-opus-5-5", nombre: "Opus 5.5", effort: "high", turnos: 1, activo: true, ...(vivo ? { vivo: { texto: "", pasos: [{ k: "leer" as const, v: "ruta-jueves.md" }] } } : {}) }] : []),
  ];
  if (!vivo) {
    lineas.push(turno(5, "gemini-4-hydrogen", "Gemini 4 Hydrogen", 2, "cambio", "Coincido con mover la visita. Falta comprobar que la página funcione sin el panel antes de prometer la copia."));
    if (tres) lineas.push(turno(6, "claude-opus-5-5", "Opus 5.5", 2, "acuerdo", "De acuerdo con mover la visita después de las 13."));
    lineas.push({ n: 9, tipo: "conclusion", modelo: "claude-fable-5-2", nombre: "Fable 5.2", ronda: 2, postura: null, argumento: "- La visita pasa a después de las 13.\n- La cuota se ajusta cada 3 meses, nunca más que la inflación.", plan: "1. Mover la visita.\n2. Probar la página sin el panel.", pregunta: null, error: null, desacuerdos: "- Quién firma: el rol de Gabriel sigue sin confirmar." });
  }
  return { id: "f-debate", sid, rondas: 2, ronda: 2, fase: vivo ? "corriendo" : "hecho", participantes, lineas, pregunta: null, motivo: vivo ? null : "tope", error: null, inicio: Date.now() - 101_000, fin: vivo ? null : Date.now() };
}
/** Los pedidos abiertos de cada líder de ejemplo, como los lleva el motor: la vista los relee y reemplaza los suyos. */
/** Captura `dormias`: lo contestado no vuelve a figurar abierto al releer. */
const dormiasContestadas = new Set<string>();
const abiertosFijos = new Map<string, Extract<EventoLider, { tipo: "permiso" }>[]>();
const emitir = (sid: string, e: EventoLider) => {
  const suyos = abiertosFijos.get(sid) ?? [];
  if (e.tipo === "permiso") abiertosFijos.set(sid, [...suyos.filter((p) => p.id !== e.id), e]);
  else if (e.tipo === "permisoFuera") abiertosFijos.set(sid, suyos.filter((p) => p.id !== e.id));
  else if (e.tipo === "fin" || e.tipo === "salio") abiertosFijos.set(sid, suyos.filter((p) => p.suelta));
  if (e.tipo === "estado") {
    if (e.ocupado) ocupadosFijos.add(sid);
    else ocupadosFijos.delete(sid);
  }
  oyentesLider.forEach((f) => f(sid, e));
  if (e.tipo === "estado" && !e.ocupado) void colaFija().libre(sid);
};
let laColaFija: ReturnType<typeof crearCola> | null = null;
function colaFija() {
  if (laColaFija) return laColaFija;
  const deTerminal = (sid: string) => !traidos.has(sid) && LIDERES.lideres.some((l) => l.id === sid && l.origen === "terminal");
  laColaFija = crearCola({
    // `HILOS_VARIANTE=trabajando`: el de la terminal está a mitad de algo y no termina solo.
    disponible: async (sid) => (ocupadosFijos.has(sid) ? "ocupado" : !deTerminal(sid) ? "app" : MODO.variante === "trabajando" ? "terminalOcupada" : "terminal"),
    async traer(sid) {
      traidos.add(sid);
      const r = lideresFijos();
      oyentesLideres.forEach((f) => f(r));
      return { ok: true };
    },
    async mandar(sid, x) {
      if (fallaLanzar) throw new Error("claude: could not resume the session");
      responderFijo(sid, x.texto, x.modelo, x.imagenes);
    },
    total: async (sid) => charla(sid).length,
    // Parar el turno: queda libre y la cola sigue (Cortar y enviar).
    cortar: async (sid) => emitir(sid, { tipo: "estado", ocupado: false, vivo: true }),
    textoError: (x) => ("motivo" in x ? x.motivo : String((x.error as Error)?.message ?? x.error)),
    guardar: async () => {},
    avisar: (a) => oyentesCola.forEach((f) => f(a)),
  });
  // La captura del de la terminal trabajando: con un mensaje ya esperando en la cola.
  const t = LIDERES.lideres.find((l) => l.origen === "terminal");
  if (t && MODO.captura === "lider-terminal" && MODO.variante === "trabajando")
    laColaFija.cargar(JSON.stringify({ version: 1, colas: { [t.id]: [{ id: 1, texto: "When you finish that, check the staging deploy.", modelo: "claude-opus-5-5", effort: "high" }] } }));
  return laColaFija;
}
/** Captura `lider-sistema` con `HILOS_VARIANTE=remitente`: lo que le mandan otros líderes (uno corto, uno largo plegado y uno sin nombre). */
function charlaRemitente(): Mensaje[] {
  const base = { herramientas: [], modelo: null, ts: "2026-11-02T14:20:00Z" };
  const textos: Pick<Mensaje, "rol" | "texto" | "remitente">[] = [
    { rol: "user", texto: "Seguí con el mapa de estaciones." },
    { rol: "assistant", texto: "Listo el mapa; ahora reviso los filtros." },
    { rol: "user", texto: "¿Ya integraste lo del selector de fecha?", remitente: { sid: "11111111-2222-4333-8444-555555555555", nombre: "panel del vivero" } },
    { rol: "assistant", texto: "Sí, quedó integrado. Le contesto." },
    {
      rol: "user",
      texto: "Tu cambio del selector de fecha toca el mismo archivo que el mío. Propuesta: no integres el tuyo todavía; cuando termine, pasame el resultado (qué formato devuelve el selector en el celular y qué averiguaste del calendario) y lo sumo al mío.\n\nSi ya lo integraste, avisame y me adapto. No hace falta que lo rehagas: con saber los nombres de las funciones nuevas me alcanza para no pisarlas.",
      remitente: { sid: "11111111-2222-4333-8444-555555555555", nombre: "panel del vivero" },
    },
    { rol: "assistant", texto: "De acuerdo: espero a que termine el tuyo." },
    { rol: "user", texto: "Avisame cuando cierres la rama.", remitente: {} },
  ];
  return textos.map((x, i) => ({ ...base, ...x, i }));
}
const charlas = new Map<string, Mensaje[]>();
/** El `uuid` inventado del mensaje `i` de una charla de muestra (el de un transcript de verdad lo trae `claude`). */
const uuidFijo = (sid: string, i: number) => `00000000-0000-4000-9000-${sid.slice(-8)}${String(i).padStart(4, "0")}`;
/** `eternos` y `tarda` (scripts/prueba-abrir-chat.mjs), con guiones en `HILOS_VARIANTE`: chats de cientos de mensajes, y que llegan tarde como los de otra máquina. */
const ETERNOS = /(?:^|-)eternos(?:-|$)/.test(MODO.variante ?? "");
const TARDA_MS = /(?:^|-)tarda(?:-|$)/.test(MODO.variante ?? "") ? 700 : 0;
const charla = (sid: string) => {
  let c = charlas.get(sid);
  if (!c && ETERNOS) charlas.set(sid, (c = charlaLarga(LIDERES.lideres[0]!.id, 600 + 30 * (sid.charCodeAt(sid.length - 1) % 8))));
  if (!c) charlas.set(sid, (c = MODO.boceto ? charlaBoceto() : MODO.captura === "lista-celular" ? charlaDeLaLista() : MODO.real ? charlaReal([265, 193, 331].map((tono) => imagenFija(960, 600, tono))) : MODO.captura === "lider-sistema" ? MODO.variante?.startsWith("remitente") ? charlaRemitente() : charlaSistema(sid, MODO.variante === "ocho", MODO.variante === "medias") : MODO.captura === "lider-nota-compactar" ? charlaNotaCompactar(sid) : MODO.captura === "lider-tablero-dejado" ? charlaDejado(sid) : MODO.captura === "lider-avisos" ? charlaLimite(sid) : MODO.captura === "lider-cambio-motor" ? charlaCambio(sid) : MODO.captura === "lider-imagenes" ? charlaImagenes(sid) : MODO.captura === "lider-preguntas" && MODO.variante === "contestada" ? charlaPreguntaContestada() : MODO.captura === "lider-preguntas" && MODO.variante === "terminada" ? charlaPreguntaTerminada() : MODO.captura === "mision" && MISION_LLENA && !MODO.real ? charlaMision(sid) : MODO.captura === "lider-trabajando" && MODO.variante === "fondo" ? charlaConFondo(sid) : MODO.captura === "lider-techo" || (MODO.captura === "lider-trabaja" && vTecho() !== "nada") ? charlaTecho(sid) : MODO.captura === "lider-trabajando" && MODO.variante === "turno" ? charlaLarga(sid, 90) : MODO.captura === "lider-editar" ? charlaEditar(sid) : MODO.captura === "lider-revision" ? charlaRevision(sid) : MODO.captura === "lider-tabla" ? charlaTabla(sid) : MODO.captura === "lider-larga" ? charlaRespuestaLarga(sid) : MODO.captura === "lider-listas" ? charlaListas(sid, MODO.variante === "numeros") : MODO.captura === "lider-pensando" && MODO.variante !== "vivo" ? charlaPensando(sid) : MODO.captura === "lider-intermedios" ? charlaIntermedios(sid) : MODO.captura === "lider-pasos" ? charlaPasos(sid, MODO.variante) : MODO.captura === "lider-registro" ? charlaRegistro(sid) : MODO.captura === "lider-formato" ? (MODO.variante === "larga" ? charlaLarga(sid) : MODO.variante === "paginada" ? charlaLarga(sid, 900) : MODO.variante === "rayitas-decisiones" ? charlaRayitasDecisiones(sid) : charlaFormato(sid, MODO.variante === "pegado")) : MODO.captura === "lider-celular" ? charlaCelular(sid) : MODO.captura === "lider-limpio" ? charlaLimpio(sid, MODO.variante) : charlaLider(sid)));
  return c;
};
// La conversación larga de las pruebas (`scripts/prueba-scroll-lideres.mjs`) recibe mensajes nuevos mientras otra está abierta.
if (MODO.captura === "lider-formato" && MODO.variante === "larga")
  (globalThis as { __crecerCharla?: (sid: string, n: number) => void }).__crecerCharla = (sid, n) => {
    const c = charla(sid);
    c.push(...charlaLarga(sid, c.length + n).slice(c.length));
  };
// Un turno que dura (`scripts/prueba-scroll-lideres.mjs`): el mensaje "novela" (como el gatillo de claude-falso) llega palabra por
// palabra, 120 ms cada una, hasta que `__pararTrabajo` lo cierra.
const paraFijo = new Set<string>();
// `paginada` (scripts/prueba-rueda-chat.mjs): la misma, más corta y de a páginas de 50, como la de verdad.
if (MODO.captura === "lider-formato" && (MODO.variante === "larga" || MODO.variante === "paginada"))
  (globalThis as { __pararTrabajo?: (sid: string) => void }).__pararTrabajo = (sid) => void paraFijo.add(sid);
let creados = 0;

/** Captura `mision`: con todo (la de siempre) o `HILOS_VARIANTE=vacio`, un chat sin pendientes ni preguntas ni imágenes (el panel no deja huecos). */
const MISION_LLENA = MODO.variante !== "vacio";
/** Captura `mision`: la charla de siempre con un pedido que trae seis capturas (la sección «Hecho en este chat»). */
function charlaMision(sid: string): Mensaje[] {
  const c = charlaLider(sid);
  const yo: Mensaje = { i: 0, rol: "user", texto: "Rehacé las capturas al tamaño de mi monitor.", herramientas: [], ts: c[0]?.ts ?? null, modelo: null, imagenes: [210, 30, 120, 300, 60, 160].map((tono) => imagenFija(1280, 800, tono)) };
  return [yo, ...c].map((m, i) => ({ ...m, i }));
}

/** Captura `lider-preguntas` (`HILOS_VARIANTE=contestada`): un turno que sólo corrió comandos y preguntó; sigue trabajando tras la respuesta. */
function charlaPreguntaContestada(): Mensaje[] {
  const base = Math.floor(Date.now() / 1000) - 8 * 60;
  return [
    {
      i: 0,
      rol: "user",
      texto: "Tengo un problema con Tailscale en el celular: a veces Immich tarda en cargar o no resuelve DNS hasta que apago y vuelvo a prender Tailscale.",
      herramientas: [],
      ts: new Date(base * 1000).toISOString(),
      modelo: null,
    },
  ];
}

/** Captura `lider-preguntas` (`HILOS_VARIANTE=terminada`): turno terminado con herramientas previas, preguntas contestadas (única y múltiple), una descartada y respuesta final. */
function charlaPreguntaTerminada(): Mensaje[] {
  const base = Math.floor(Date.now() / 1000) - 12 * 60;
  const iso = (s: number) => new Date((base + s) * 1000).toISOString();
  const cmds = [
    "tailscale status --json",
    "tailscale dns status",
    "resolvectl status",
    "dig +short immich.mi-casa.example",
    "ss -tulnp | grep 53",
    "systemctl status tailscaled --no-pager",
    "cat /etc/resolv.conf",
    "ip route show table 52",
    "tailscale ping --c 1 cel",
  ];
  const resp1 =
    'The user answered: "¿Qué se muestra en la fila? La maqueta está en ~/diseno/maquetas/fila.html."="Punto rojo, Hora". Read the answers carefully.';
  const qDesc = {
    question: "¿Querés que también reinicie el resolver DNS del router ahora?",
    header: "Router",
    multiSelect: false,
    options: [
      { label: "Sí, reiniciar ahora", description: "Corta la red unos segundos." },
      { label: "Dejarlo para después", description: "Sólo ajustar la configuración local." },
    ],
  };
  return [
    {
      i: 0,
      rol: "user",
      texto: "Revisá cómo dejamos el chequeo de salud y el DNS de Tailscale para que no se corte en el celular.",
      herramientas: [],
      ts: iso(0),
      modelo: null,
    },
    {
      i: 1,
      rol: "assistant",
      texto: "",
      herramientas: cmds.map((c) => `Bash: ${c}`),
      det: cmds.map((c, k) => ({ nombre: "Bash", entrada: { command: c }, id: `toolu_pt_${k}`, resultado: { texto: "ok", error: false } })),
      ts: iso(45),
      modelo: "claude-opus-5-5",
    },
    {
      i: 2,
      rol: "assistant",
      texto: "",
      herramientas: ["AskUserQuestion"],
      det: [
        {
          nombre: "AskUserQuestion",
          entrada: { questions: [PREGUNTAS_FIJAS[1]] },
          id: "toolu_pq_1",
          resultado: { texto: resp1, error: false, ts: iso(180) },
        },
      ],
      ts: iso(90),
      modelo: "claude-opus-5-5",
    },
    {
      i: 3,
      rol: "assistant",
      texto: "",
      herramientas: ["Read: /etc/systemd/resolved.conf", "Read: /etc/tailscale/dns.json"],
      det: [
        { nombre: "Read", entrada: { file_path: "/etc/systemd/resolved.conf" }, id: "toolu_pr_1", resultado: { texto: "DNSStubListener=yes", error: false } },
        { nombre: "Read", entrada: { file_path: "/etc/tailscale/dns.json" }, id: "toolu_pr_2", resultado: { texto: "{}", error: false } },
      ],
      ts: iso(210),
      modelo: "claude-opus-5-5",
    },
    {
      i: 4,
      rol: "assistant",
      texto: "",
      herramientas: ["AskUserQuestion"],
      det: [
        {
          nombre: "AskUserQuestion",
          entrada: { questions: [qDesc] },
          id: "toolu_pq_2",
          resultado: { texto: "The user declined to answer the questions.", error: true, ts: iso(260) },
        },
      ],
      ts: iso(230),
      modelo: "claude-opus-5-5",
    },
    {
      i: 5,
      rol: "assistant",
      texto: "Listo: el chequeo corre en el main con el punto rojo y la hora en cada fila, y dejo el ajuste del router sin tocar hasta que quieras probarlo.",
      herramientas: ["WebSearch: tailscale forwarder.go DoH"],
      det: [{ nombre: "WebSearch", entrada: { query: "tailscale forwarder.go DoH" }, id: "toolu_pw_1", resultado: { texto: "ok", error: false } }],
      ts: iso(380),
      modelo: "claude-opus-5-5",
    },
  ];
}

/** Captura `lider-imagenes`: la charla de siempre con un pedido que trae dos capturas. */
function charlaImagenes(sid: string): Mensaje[] {
  if (MODO.variante?.startsWith("galeria")) return charlaGaleria(sid, MODO.variante === "galeria-larga");
  const c = charlaLider(sid);
  const ts = c[0]?.ts ?? null;
  const yo: Mensaje = {
    i: 0,
    rol: "user",
    texto: "Mirá estas dos: el panel se corre al abrir Ajustes.",
    herramientas: [],
    ts,
    modelo: null,
    imagenes: [imagenFija(1280, 800, 210), imagenFija(1280, 800, 30)],
  };
  // Lo que el modelo muestra: una ruta de Windows, una `ruta` suelta y un archivo que falta.
  const veo: Mensaje = {
    i: 0,
    rol: "assistant",
    texto: [
      "Las veo. Así queda el panel con Ajustes abierto:",
      "",
      // Una casi cuadrada y grande: en el celular ocupa todo el ancho (scripts/prueba-adjuntar.mjs).
      ...(MODO.variante === "cuadrada" ? ["![Las pantallas](/tmp/trama/fotos/1080x1150-200.png)", ""] : []),
      "![Panel corrido](C:\\Users\\ana\\Pictures\\captura 1.png)",
      "",
      "La otra está en `/tmp/trama/panel.png`, y de esta no encuentro el archivo: ![Antes](C:\\Users\\ana\\Pictures\\falta.png)",
      "",
      "Las capturas quedaron en `~/Imágenes/trama/` y las viejas en `/tmp/no-esta/`.",
    ].join("\n"),
    herramientas: [],
    ts,
    modelo: c[0]?.modelo ?? null,
  };
  return [yo, ...c, veo, ...((MODO.variante ?? "").startsWith("fondo") ? [mensajeFondo(c)] : [])].map((m, i) => ({ ...m, i }));
}

/**
 * HILOS_VARIANTE=galeria (scripts/prueba-galeria.mjs): fotos de la persona y del modelo intercaladas, para pasar de una a otra. Con
 * `galeria-larga`, una foto queda en la primera página y la otra al final, con más de una página de charla en el medio.
 */
function charlaGaleria(sid: string, larga: boolean): Mensaje[] {
  const c = charlaLider(sid);
  const ts = c[0]?.ts ?? null;
  const modelo = c[0]?.modelo ?? null;
  const yo = (texto: string, ...imagenes: { tipo: string; datos: string }[]): Mensaje => ({ i: 0, rol: "user", texto, herramientas: [], ts, modelo: null, ...(imagenes.length ? { imagenes } : {}) });
  const el = (...lineas: string[]): Mensaje => ({ i: 0, rol: "assistant", texto: lineas.join("\n\n"), herramientas: [], ts, modelo });
  const lista = larga
    ? [yo("Así estaba el patio en marzo.", paisajeFijo(200)), ...Array.from({ length: 30 }, (_, k) => [yo(`Paso ${k + 1}.`), el(`Hecho el paso ${k + 1}.`)]).flat(), yo("Y así quedó hoy.", paisajeFijo(20))]
    : [
        yo("Te paso dos fotos del fondo, antes de pintar.", paisajeFijo(205), paisajeFijo(18)),
        el("Con eso armé el plano del cantero:", "![Plano](/tmp/trama/fotos/960x600-120.png)"),
        yo("Y así se ve el patio ahora.", paisajeFijo(110), paisajeFijo(275, 900, 1200)),
        el("Dos ideas para la pared:", "![Idea A](/tmp/trama/fotos/1200x800-40.png)", "![Idea B](/tmp/trama/fotos/800x1100-300.png)"),
        yo("Me quedo con esta luz.", paisajeFijo(45)),
      ];
  return lista.map((m, i) => ({ ...m, i }));
}

/** HILOS_VARIANTE=fondo: dos tareas siguen corriendo de fondo (src/hilo/Fondo.tsx). En `lider-imagenes` y en `lider-trabajando` (el reposo con
 * cosas en marcha que mide scripts/medir-reposo.mjs). */
function mensajeFondo(c: Mensaje[]): Mensaje {
  const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  return {
    i: 0,
    rol: "assistant",
    texto: "Dejé los tests y el build corriendo.",
    herramientas: ["Bash", "Bash"],
    ts: hace(4),
    modelo: c[0]?.modelo ?? null,
    det: [
      { nombre: "Bash", entrada: { command: "npm test", description: "Corre todos los tests", run_in_background: true }, resultado: { texto: "Command running in background with ID: b1. Output is being written to: /tmp/claude-1000/-home-ana-trama/s1/tasks/b1.output", error: false } },
      { nombre: "Bash", entrada: { command: "npx vite build", run_in_background: true }, resultado: { texto: "Command running in background with ID: b2. Output is being written to: /tmp/claude-1000/-home-ana-trama/s1/tasks/b2.output", error: false } },
    ],
  };
}

/** La variante del techo. En `lider-trabaja` (la escena del logo) no hay nada más, o con `junto`, de todo. */
const vTecho = () => (MODO.captura === "lider-trabaja" ? (MODO.variante?.split("-").includes("junto") ? "espera" : "nada") : (MODO.variante ?? "tres"));

/** La espera del primer worker de fixtures-estado.ts: sola no es otra cosa más (src/hilo/techo-logica.ts). */
const ESPERA_TECHO = "pa --esperar atlas --id 20261221-225901-364241";
const charlaTecho = (sid: string): Mensaje[] => {
  const c = charlaLider(sid);
  const m = mensajeFondo(c);
  const espera = { ...m.det![0]!, entrada: { command: ESPERA_TECHO, description: "Esperar el buscador de mapas", run_in_background: true } };
  const v = vTecho();
  const det = v === "nada" ? [] : v === "una" ? [espera] : v === "fondo" ? [m.det![0]!] : [espera, { ...m.det![1]!, entrada: { command: "npm test", description: "Corre todos los tests", run_in_background: true }, resultado: { ...m.det![0]!.resultado!, texto: m.det![0]!.resultado!.texto.replaceAll("b1", "b3") } }];
  const texto = v === "nada" ? "Listo: el buscador ya encuentra las calles con tilde." : "Dejé el buscador de mapas en otro chat y sigo con lo mío.";
  return [...c, { ...m, texto, herramientas: det.map(() => "Bash"), det }].map((x, i) => ({ ...x, i }));
};

/** Captura `lider-trabajando` con `HILOS_VARIANTE=fondo`: la charla de siempre y dos tareas de fondo. */
const charlaConFondo = (sid: string): Mensaje[] => {
  const c = charlaLider(sid);
  return [...c, mensajeFondo(c)].map((m, i) => ({ ...m, i }));
};

/** Captura `lider-editar`: el pedido de siempre con dos capturas y un archivo (el de `lider-imagenes`, con ruta inventada). */
function charlaEditar(sid: string): Mensaje[] {
  const [pedido, ...resto] = charlaLider(sid);
  if (!pedido) return [];
  return [
    {
      ...pedido,
      texto: "Mirá estas dos y el resumen: el panel se corre al abrir Ajustes.\n\nArchivo adjunto (leelo con Read): /ejemplo/resumen.md",
      imagenes: [imagenFija(1280, 800, 210), imagenFija(1280, 800, 30)],
    },
    ...resto,
  ];
}

/** Captura `lider-revision`: la charla de siempre y, al final, la revisión de un plan hecha por otro modelo (el mensaje con marca que recibe el líder). */
function charlaRevision(sid: string): Mensaje[] {
  const base = charlaLider(sid);
  const marca = [
    '[[revision-de-plan modelo="gemini-4-argon" nombre="Gemini 4 Argon"]]',
    "## Qué está bien",
    "- El orden: primero el modelo, después la interfaz, deja probar cada paso.",
    "- Usa el cupo de Google y no toca el de Claude.",
    "",
    "## Riesgos y huecos",
    "- No dice qué pasa si el revisor no contesta a tiempo.",
    "- No nombra el caso de un plan muy largo.",
    "",
    "## Mejoras concretas",
    "- Mostrar la revisión como tarjeta del revisor, no como mensaje tuyo.",
    "- Probar con un revisor simulado antes de usar uno real.",
    "",
    "## Plan mejorado",
    "1. Armar el prompt del revisor.",
    "2. Mostrar la tarjeta en el chat.",
    "3. Mandarle la revisión al líder.",
    "4. Probar de punta a punta.",
    "",
    "## Para vos (líder)",
    "Integrá lo que valga y presentá el plan remasterizado con ExitPlanMode.",
  ].join("\n");
  return [...base, { rol: "user" as const, texto: marca, herramientas: [], ts: null, modelo: null }].map((m, i) => ({ ...m, i }));
}

/** Con fixtures, el analista de Ramas (B22) contesta un veredicto por rama, rotando los cuatro. */
const MOTIVOS: Record<string, string> = {
  integrar: "Complete, tests included.",
  retomar: "Half done: the second part is missing.",
  descartar: "Already done in another branch.",
  revisar: "Touches the schema; worth a look.",
};
function analisisFijo(texto: string): string | null {
  const ids = [...texto.matchAll(/^- id: (\S+)$/gm)].map((m) => m[1]);
  if (!ids.length) return null;
  const vs = Object.keys(MOTIVOS);
  const juicios = ids.map((id, i) => ({ id, veredicto: vs[i % vs.length], motivo: MOTIVOS[vs[i % vs.length]] }));
  return `I looked at the ${ids.length} branches. One is ready, one needs to be picked up again.\n\n\`\`\`json\n${JSON.stringify(juicios, null, 1)}\n\`\`\``;
}

function responderFijo(sid: string, texto: string, modelo: string, imagenes?: Imagen[]) {
  emitir(sid, { tipo: "estado", ocupado: true, vivo: true });
  if (/^\/compact(?:\s|$)/i.test(texto.trim())) {
    emitir(sid, { tipo: "hace", hace: { que: "compactando", nombre: null, detalle: null } });
    setTimeout(() => {
      emitir(sid, { tipo: "aviso", aviso: { clase: "compacto", auto: false, antes: 60_340 } });
      emitir(sid, { tipo: "fin", error: null, ttl: 3600 });
      emitir(sid, { tipo: "estado", ocupado: false, vivo: true });
    }, 900);
    return;
  }
  emitir(sid, { tipo: "hace", hace: { que: "pidiendo", nombre: null, detalle: null } });
  const c = charla(sid);
  const ts = new Date().toISOString();
  c.push({ i: c.length, rol: "user", texto, herramientas: [], ts, modelo: null, ...(imagenes?.length ? { imagenes } : {}) });
  const resp =
    analisisFijo(texto) ??
    (MODO.captura === "lider-larga" ? `Sí, así quedó.\n\n${RESPUESTA_LARGA}` : null) ??
    (imagenes?.length && !texto.trim()
      ? `Veo ${imagenes.length === 1 ? "la imagen" : `las ${imagenes.length} imágenes`}.`
      : `Dale. Miro el estado y te digo: ${texto.split("\n")[0].slice(0, 60)}.`);
  // La captura del analista lo quiere ya contestado: todo de una.
  const novela = texto.trim() === "novela";
  const palabras = MODO.captura === "ramas-analista" || MODO.captura === "guia-ramas-analisis" ? [resp] : novela ? Array.from({ length: 600 }, (_, i) => (i % 9 === 8 ? "palabra\n\n" : "palabra ")) : MODO.captura === "lider-larga" ? resp.split(/(?<=\n\n)/) : resp.split(/(?<= )/);
  let k = 0;
  const paso = () => {
    if (k === 0) {
      emitir(sid, { tipo: "tokens", salida: 12, nuevo: true });
      // Cada turno inventado pesa un poco más: el anillo se mueve en vivo.
      crecido.set(sid, (crecido.get(sid) ?? 0) + 2_400);
      emitir(sid, { tipo: "contexto", usage: { ...usoFijo(sid), output_tokens: 12 } });
      emitir(sid, { tipo: "hace", hace: { que: "herramienta", nombre: "Bash", detalle: "pa --hilos --json" } });
      emitir(sid, { tipo: "mensaje", mid: "f-herr", texto: "", herramientas: ["Bash: pa --hilos --json"], modelo });
      emitir(sid, { tipo: "tokens", salida: 9, nuevo: true });
      emitir(sid, { tipo: "hace", hace: { que: "escribiendo", nombre: null, detalle: null } });
    }
    if (k < palabras.length && !(novela && paraFijo.delete(sid))) {
      emitir(sid, { tipo: "tokens", salida: 9 + 4 * k, nuevo: false });
      emitir(sid, { tipo: "parcial", texto: palabras[k++] });
      setTimeout(paso, novela ? 120 : 45);
      return;
    }
    c.push({ i: c.length, rol: "assistant", texto: resp, herramientas: ["Bash: pa --hilos --json"], ts: new Date().toISOString(), modelo });
    emitir(sid, { tipo: "mensaje", mid: "f-resp", texto: resp, herramientas: [], modelo });
    emitir(sid, { tipo: "fin", error: null, ttl: 3600 });
    emitir(sid, { tipo: "estado", ocupado: false, vivo: true });
  };
  setTimeout(paso, 300);
}
const effortsFijos: Record<string, string> = {};
let cacheFija: PrefCache = "preguntar";
let datosApagadoFijo: Record<string, string> = {};
/** Grok en las capturas de `ajustes`: `cupos-grok-falta` (sin instalar), `-sesion` (sin conectar), `-codigo`, `-listo` (conectado), `-roto` y `-celu` (desde el celular no se conecta). */
const GROK_CODIGO: LoginGrok = { fase: "codigo", url: "https://accounts.x.ai/oauth2/device?user_code=TRMA-2026", codigo: "TRMA-2026", vence: Date.now() + 15 * 60_000, error: null };
const grokFijo = {
  salio: false,
  login: (MODO.variante === "cupos-grok-celu" ? null : MODO.variante === "cupos-grok-codigo" ? GROK_CODIGO : { fase: "nada", url: null, codigo: null, vence: null, error: null }) as LoginGrok | null,
  pasar(l: LoginGrok) {
    return (this.login = l);
  },
  cuenta(): CuentaEstado {
    const v = MODO.variante ?? "";
    const listo = !this.salio && (v === "cupos-grok-listo" || v === "cupos-lista");
    return { instalado: /^cupos-grok-(?!falta)/.test(v) || listo, logueado: listo, cuenta: null, error: v === "cupos-grok-roto" ? "main.grokTiempo" : null };
  },
};
let sinContestarFijo: ConfigSinContestar = CONFIG_SIN_CONTESTAR;

/** Las guías sin motor (el navegador): en el almacenamiento local, si hay; si no (ventana privada, bloqueado) valen sólo mientras la página siga abierta. Las capturas no recuerdan nada. */
let guiasMemoria: EstadoGuias = GUIAS_VACIO;
/** Lo que contesta `novedades:leer`, validado: sin texto no hay novedades, y una versión que no es X.Y.Z es "no sé". */
export type EstadoNovedades = { texto: string; actual: string | null; vista: string | null; queCambio: string | null };
export const novedadesDe = (x: unknown): EstadoNovedades => {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const actual = versionNormal(o.actual);
  // Un motor de antes no manda `queCambio` ni sabe guardarlo: se da por vista.
  return { texto: typeof o.texto === "string" ? o.texto : "", actual, vista: versionNormal(o.vista), queCambio: "queCambio" in o ? versionNormal(o.queCambio) : actual };
};

/**
 * Con fixtures: los eventos de salud de Trama. Sólo las capturas de Ajustes `salud*` traen problemas (`salud-bien*`: nada, «Todo bien»);
 * el resto, nada que mirar.
 */
function saludFija(): unknown[] {
  if (MODO.captura !== "ajustes" || !MODO.variante?.startsWith("salud") || MODO.variante.startsWith("salud-bien")) return [];
  const t = T0_CAPTURA;
  return [
    { t: t - 20 * 86_400_000, tipo: "vuelta-version", version: "0.2.61", motivo: "no arrancó" },
    { t: t - 12 * 86_400_000, tipo: "reinicio", ms: 18_000 },
    { t: t - 9 * 86_400_000, tipo: "reinicio", ms: 6_200 },
    { t: t - 3 * 86_400_000, tipo: "reinicio", ms: 16_400 },
    { t: t - 2 * 86_400_000, tipo: "lideres-cortados", n: 3 },
    { t: t - 86_400_000, tipo: "aviso-descartado", motivo: "sin líder" },
  ];
}

/** Con fixtures: un CHANGELOG corto de muestra. Sólo sus capturas (`novedades*`) llegan con novedades sin ver; el resto, todo visto. */
const CAMBIOS_FIJOS = `# Cambios

## 0.2.57

- Conectores como tienda: pestañas Skills, Conectores, Plugins y Hooks; «Tuyos | Descubrir», con buscador, categoría y orden.
- Selector de modelo: también las versiones anteriores, debajo de **Anteriores** y con su esfuerzo válido.
- Barra: cada carpeta de proyecto muestra su logo chiquito al lado del nombre.

## 0.2.56

- Preguntas de un líder: el panel ya no tapa la conversación. Tiene tope de alto con scroll propio y se pliega a «N preguntas pendientes».
- Rutas de archivo en un mensaje (por ejemplo \`/usr/bin/agy\`): se abren mostrando el archivo en su carpeta.

## 0.2.55

- Actualizar: la ventana se relanza si el build cambió, aunque no haya oído el aviso del motor.
- Pastilla de fondo: se cierra cuando la tarea termina a mitad de un turno.
`;
const CAMBIOS_FIJOS_EN = `# Changes

## 0.2.57

- Connectors store: Skills, Connectors, Plugins and Hooks tabs; «Yours | Discover», with search, category and sorting.
- Model picker: previous versions as well, under **Previous** and with valid effort.
- Sidebar: each project folder shows its small logo next to the name.

## 0.2.56

- Lead questions: the panel no longer covers the chat. Has max height with its own scroll and folds to «N pending questions».
- File paths in a message (for example \`/usr/bin/agy\`): open revealing the file in its folder.

## 0.2.55

- Update: window restarts if the build changed, even without hearing the engine signal.
- Background pill: closes when the task finishes mid-turn.
`;
function novedadesFijas(id?: string): EstadoNovedades {
  const lang = id ?? idioma();
  const nuevas = MODO.real || CON_AVISOS || MODO.captura === "novedades" || (MODO.captura === "ajustes" && MODO.variante === "novedades");
  // La pantalla «Qué cambió» sólo se abre en su captura; con 9.9.9 entran las escenas de cualquier versión.
  if (MODO.captura === "que-cambio") return { texto: lang === "en" ? CAMBIOS_FIJOS_EN : CAMBIOS_FIJOS, actual: "9.9.9", vista: "9.9.9", queCambio: null };
  return { texto: lang === "en" ? CAMBIOS_FIJOS_EN : CAMBIOS_FIJOS, actual: "0.2.57", vista: nuevas ? "0.2.55" : "0.2.57", queCambio: "0.2.57" };
}

function guiasLocal(op?: OpGuias): EstadoGuias {
  const clave = "trama.guias";
  if (!MODO.datosFijos) {
    try {
      guiasMemoria = normalizarGuias(JSON.parse(localStorage.getItem(clave) ?? "null"));
    } catch {
      // sin almacenamiento: queda lo de la memoria
    }
  }
  if (!op) return guiasMemoria;
  guiasMemoria = aplicarOpGuias(guiasMemoria, op);
  if (!MODO.datosFijos) {
    try {
      localStorage.setItem(clave, JSON.stringify(guiasMemoria));
    } catch {
      // idem
    }
  }
  return guiasMemoria;
}

/** Las units de muestra que se prenden y apagan en memoria (nunca toca systemd): id de la unit → ¿prendida? */
const unitsFalsas = new Map<string, boolean>();

/**
 * Sin la máquina: un Ollama andando con dos modelos, dos servicios de llama-server apagados (uno solo puede ocupar la GPU a la vez) y un
 * GGUF suelto. `mdl-apagado` deja sólo lo apagado; `mdl-sinollama` no hay nada; `mdl-win` la misma muestra vista desde Windows.
 */
function deteccionLocalesFalsa(): ResultadoDeteccion {
  const v = MODO.variante ?? "";
  const win = v === "mdl-win";
  const sinOllama = v === "mdl-sinollama";
  const modelos: ModeloDetectado[] = [];
  if (!sinOllama && v !== "mdl-apagado") {
    for (const modelo of ["qwen3-coder:30b", "llama3.2:3b"])
      modelos.push({ id: `puerto:11434:${modelo}`, nombre: modelo, origen: "puerto", origenDetalle: "ollama (puerto 11434)", servidor: "ollama", estadoServidor: "prendido", url: "http://127.0.0.1:11434", modelo, tamanoBytes: modelo === "llama3.2:3b" ? 2_019_393_189 : 18_556_701_041 });
  }
  if (!sinOllama && !win) {
    for (const [unit, nombre, gib] of [["llama-server-codigo.service", "Modelo de código 14B", 9], ["llama-server-general.service", "Modelo general 27B", 16]] as const) {
      const prendida = unitsFalsas.get(unit) ?? false;
      modelos.push({
        id: `systemd:${unit}`,
        nombre,
        origen: "systemd",
        origenDetalle: unit,
        servidor: "llama-server",
        estadoServidor: prendida ? "prendido" : "apagado",
        url: "http://127.0.0.1:8080",
        unit,
        modelo: unit.replace(/^llama-server-|\.service$/g, ""),
        archivoGguf: `/home/usuario/models/${unit.replace(/\.service$/, "")}.gguf`,
        vramEstimadaMiB: Math.round(gib * 1024 * 1.15 + 1024),
        tamanoBytes: gib * 1024 ** 3,
      });
    }
  }
  if (!sinOllama)
    modelos.push({ id: "archivo:/home/usuario/models/gemma-3-4b.gguf", nombre: "gemma 3 4b", origen: "archivo", origenDetalle: "~/models/gemma-3-4b.gguf", servidor: "llama-server", estadoServidor: "apagado", url: "http://127.0.0.1:8080", modelo: "gemma-3-4b", archivoGguf: "/home/usuario/models/gemma-3-4b.gguf", vramEstimadaMiB: 4096, tamanoBytes: 2_700_000_000 });
  modelos.sort((a, b) => (a.estadoServidor === b.estadoServidor ? a.nombre.localeCompare(b.nombre) : a.estadoServidor === "prendido" ? -1 : 1));
  const arneses = [
    { id: "dsh" as const, nombre: "DeepSeek Harness (dsh)", instalado: v === "mdl-dsh", version: null, comando: "" },
    { id: "opencode" as const, nombre: "OpenCode", instalado: true, version: null, comando: "" },
    { id: "ollama" as const, nombre: "Ollama", instalado: !sinOllama, version: null, comando: "" },
  ];
  const hay = (id: ServidorLocal["id"]) => modelos.filter((m) => m.servidor === id);
  const servidor = (id: ServidorLocal["id"], nombre: string, puerto: number, instalado: boolean): ServidorLocal => {
    const suyos = hay(id);
    const andando = suyos.some((m) => m.estadoServidor === "prendido");
    return { id, nombre, instalado: instalado || andando, version: null, estado: andando ? "andando" : instalado ? "apagado" : "no-instalado", puerto, modelos: suyos.map((m) => m.id) };
  };
  const servidores = [
    servidor("llama-server", "llama.cpp (llama-server)", 8080, !sinOllama && !win),
    servidor("lm-studio", "LM Studio", 1234, false),
    servidor("vllm", "vLLM", 8000, false),
    servidor("ollama", "Ollama", 11434, !sinOllama),
  ];
  return { modelos, arneses, servidores, plataforma: win ? "win32" : "linux", vramGpuMiB: 12288 };
}

/**
 * Las cuentas con fixtures: sin variante, el `cuentas` instalado con una cuenta por proveedor; `cuentas-sin` = sin el comando
 * (la lista es `null`); `cupos-cuentas` = Claude con la de siempre y «Trabajo»; `cupos-tres` = Claude con tres; `cupos-todo-dos` = OpenCode con dos. Se puede agregar, renombrar, quitar y conectar
 * (el login tarda un instante y deja la cuenta conectada), todo en memoria.
 */
function cuentasFijas() {
  const nueva = (id: string, proveedor: ProveedorCuenta, nombre: string, logueado: boolean | null, defecto = false): PerfilCuenta => ({ id, proveedor, nombre, defecto, preferida: defecto, logueado });
  let lista: PerfilCuenta[] = [
    nueva("claude", "claude", MODO.variante === "cupos-tres" ? "Personal" : "Claude", true, true),
    nueva("google", "google", "Google AI Pro", (MODO.variante ?? "").startsWith("cupos"), true),
    ...(MODO.variante === "cupos-cuentas" || MODO.captura === "cuenta-lider" ? [nueva("trabajo", "claude", "Trabajo", true)] : []),
    ...(MODO.variante === "cupos-tres" ? [nueva("trabajo", "claude", "Trabajo", true), nueva("estudio", "claude", "Estudio", true)] : []),
    ...(MODO.variante?.startsWith("cupos-todo-dos") ? [nueva("opencode", "opencode", "OpenCode", true, true), nueva("casa", "opencode", "Casa", true)] : []),
  ];
  const pausa = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const ok: ResultadoCuenta = { ok: true };
  const falta = (): ResultadoCuenta => ({ ok: false, error: "main.cuentasDato" });
  return {
    async listaCuentas(): Promise<ListaCuentas | null> {
      return MODO.variante === "cuentas-sin" ? null : { version: 1, cuentas: lista.map((c) => ({ ...c })) };
    },
    async agregarCuenta(proveedor: ProveedorCuenta, nombre: string): Promise<ResultadoCuenta> {
      const base = nombre.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "cuenta";
      let id = base;
      for (let n = 2; lista.some((c) => c.id === id); n++) id = `${base}-${n}`;
      lista = [...lista, nueva(id, proveedor, nombre, false)];
      return { ok: true, id };
    },
    async renombrarCuenta(id: string, nombre: string): Promise<ResultadoCuenta> {
      if (!lista.some((c) => c.id === id)) return falta();
      lista = lista.map((c) => (c.id === id ? { ...c, nombre } : c));
      return ok;
    },
    async quitarCuenta(id: string): Promise<ResultadoCuenta> {
      if (!lista.some((c) => c.id === id && !c.defecto)) return falta();
      lista = lista.filter((c) => c.id !== id);
      return ok;
    },
    async loginCuenta(id: string): Promise<ResultadoCuenta> {
      await pausa(MODO.variante === "cuentas-login-lento" ? 60_000 : 700);
      if (!lista.some((c) => c.id === id)) return falta();
      lista = lista.map((c) => (c.id === id ? { ...c, logueado: true } : c));
      return ok;
    },
    async limiteReset(): Promise<ResultadoCuenta> {
      await pausa(700);
      return ok;
    },
    async planCuenta(id: string, plan: PlanCuentaOc | PlanCuentaClaude): Promise<ResultadoCuenta> {
      const claude = plan === "pro" || plan === "max";
      if (!lista.some((c) => c.id === id && c.proveedor === (claude ? "claude" : "opencode") && !c.defecto)) return falta();
      lista = lista.map((c) => (c.id === id ? (claude ? { ...c, planClaude: plan } : { ...c, plan: plan as PlanCuentaOc }) : c));
      return ok;
    },
    async preferirCuenta(id: string): Promise<ResultadoCuenta> {
      const c = lista.find((x) => x.id === id);
      if (!c) return falta();
      lista = lista.map((x) => (x.proveedor === c.proveedor ? { ...x, preferida: x.id === id } : x));
      return ok;
    },
  };
}

/**
 * El `usage` del líder con fixtures: lo que pesa su conversación contra el
 * umbral de 200 mil. Las capturas del anillo lo fuerzan a
 * 30, 75 y 95 %.
 */
const crecido = new Map<string, number>();
/**
 * Los tres casos del uso: todo (`USO`), el 5 h sin hora de reinicio (`uso-sin-hora`) y ningún límite
 * sabido (`uso-sin-dato`, o `HILOS_VARIANTE=sin-uso` para lo mismo en otra captura).
 */
const medianoche = (dias: number) => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + dias).getTime() / 1000;
const REINICIO_FIJO = { nombre: "Claude", en: medianoche(3) + 9.5 * 3600 };
const enDias = (dias: number) => {
  const d = new Date(medianoche(dias) * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const venceFijo = (modo: ModoPlanDia, hasta: VencePlanDia = "hoy"): EstadoPlanDia["vence"] =>
  modo === "normal" ? null
  : hasta === "hoy" ? { tipo: "hoy", en: medianoche(1) }
  : hasta === "reinicio" ? { tipo: "reinicio", en: REINICIO_FIJO.en }
  : { tipo: "fecha", en: new Date(`${hasta}T00:00:00`).getTime() / 1000 + 86400 };
let planDiaFijo: EstadoPlanDia = {
  modo: MODO.variante?.startsWith("plan-ahorrar") ? "ahorrar" : MODO.variante === "plan-gastar" ? "gastar" : "normal",
  vence: MODO.variante === "plan-ahorrar" ? venceFijo("ahorrar", "reinicio") : MODO.variante === "plan-ahorrar-fecha" ? venceFijo("ahorrar", enDias(5)) : MODO.variante === "plan-gastar" ? venceFijo("gastar") : null,
  reinicio: REINICIO_FIJO,
  tope: enDias(21),
  ausente: MODO.variante === "plan-ausente" ? ["2026-11-15", "2026-11-16"] : [],
};

const esModoPlanDia = (x: unknown): x is ModoPlanDia => x === "ahorrar" || x === "normal" || x === "gastar";
export const planDiaValido = (x: unknown): EstadoPlanDia => {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const modo: ModoPlanDia = esModoPlanDia(o.modo) ? o.modo : "normal";
  const reFecha = /^\d{4}-\d{2}-\d{2}$/;
  const ausente = Array.isArray(o.ausente) ? o.ausente.filter((d): d is string => typeof d === "string" && reFecha.test(d)) : [];
  const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const v = (o.vence && typeof o.vence === "object" ? o.vence : {}) as Record<string, unknown>;
  const r = (o.reinicio && typeof o.reinicio === "object" ? o.reinicio : {}) as Record<string, unknown>;
  return {
    modo,
    vence: modo !== "normal" && num(v.en) && (v.tipo === "hoy" || v.tipo === "fecha" || v.tipo === "reinicio") ? { tipo: v.tipo, en: v.en } : null,
    reinicio: num(r.en) && typeof r.nombre === "string" ? { nombre: r.nombre, en: r.en } : null,
    tope: typeof o.tope === "string" && reFecha.test(o.tope) ? o.tope : "",
    ausente,
  };
};

const usoFixture = (): Uso => {
  if (capturaCupoGoogle && "suscripciones" in USO_GOOGLE) {
    const vuelve = new Date();
    vuelve.setHours(18, 44, 0, 0);
    if (vuelve.getTime() <= Date.now()) vuelve.setDate(vuelve.getDate() + 1);
    const pct = MODO.variante === "google-agotado" ? 100 : 95;
    return {
      ...USO_GOOGLE,
      suscripciones: USO_GOOGLE.suscripciones?.map((s) => ({
        ...s,
        grupos: s.grupos?.map((g) => g.id === "gemini" ? { ...g, ventanas: [{ id: "5h", pct, vuelve: vuelve.getTime() / 1000 }] } : g),
      })),
    };
  }
  if (MODO.real || MODO.boceto) return USO_REAL;
  if (MODO.captura === "uso-sin-hora") return USO_SIN_HORA;
  // La lectura falló con un error largo, como los de Windows: se tiene que poder leer entero.
  if (MODO.variante === "uso-falla") return { version: 1, error: `reparto falló (timeout tras 15s)\n${Array.from({ length: 40 }, (_, i) => `    at paso${i} (C:\\Users\\ana\\AppData\\Local\\Programs\\Trama\\resources\\app\\dist-electron\\cli\\reparto.js:${100 + i}:17)`).join("\n")}` };
  if (MODO.captura === "uso-sin-dato" || MODO.variante === "sin-uso") return { version: 1, ts: 0, five_hour: null, seven_day: null };
  if (MODO.variante === "cupos-google") return USO_GOOGLE;
  if (MODO.variante === "cupos-regalo") return USO_REGALO;
  if (MODO.variante === "cupos-marcado") return USO_GOOGLE_MARCADO;
  if ((MODO.captura === "modelo" && MODO.variante === "sin-cupo") || MODO.variante?.startsWith("cupos-sin-cupo")) return USO_SIN_CUPO;
  if (MODO.captura === "lider-avisos" && MODO.variante?.startsWith("seguir-con")) return usoSeguir(MODO.variante === "seguir-con-nadie");
  if (MODO.variante === "cupos-lista") return USO_LISTA;
  if (MODO.variante === "cupos-lista-justa") return USO_LISTA_JUSTA;
  if (MODO.variante === "cupos-cuentas") return USO_CUENTAS;
  if (MODO.variante === "cupos-tres" || MODO.captura === "lista-celular") return USO_TRES;
  if (MODO.variante?.startsWith("cupos-nim")) return USO_NIM;
  if (MODO.variante?.startsWith("cupos-fable")) return USO_FABLE;
  if (MODO.variante?.startsWith("cupos-todo-dos")) return USO_TODO_DOS;
  if (MODO.variante?.startsWith("cupos-todo")) return USO_TODO;
  return USO;
};

function usoFijo(sid: string): Tokens {
  const leida = MODO.captura === "contexto-75" || MODO.captura === "contexto-abierto" ? 148_300 : MODO.captura === "contexto-95" ? 188_420 : MODO.captura === "contexto-panel" && MODO.variante === "lleno" ? 128_640 : 58_640;
  return { input_tokens: 12, cache_creation_input_tokens: 1_688, cache_read_input_tokens: leida + (crecido.get(sid) ?? 0), output_tokens: 642 };
}

/**
 * Las capturas del indicador y de los avisos: el líder
 * `sid` a mitad de un turno (corre un Bash, la API reintentó) o con un turno
 * que terminó mal (compactó, cerca del límite semanal, tope de 5 h y el
 * proceso que sale con código 1). Sólo con fixtures.
 */
/** Captura `lider-cola`: un comando corriendo y la solapa, en el estado de `HILOS_VARIANTE`. */
function escenaCola(sid: string, ev: (e: EventoLider) => void) {
  const v = MODO.variante ?? "tres";
  const largo = v === "largo" || v === "largo-tres";
  const en = idioma() === "en";
  ev({ tipo: "mensaje", mid: "cola-1", texto: en ? "Sure. I fixed the broken import in the sidebar first, and now I'm running the whole suite to see what's still red." : "Dale. Primero arreglé el import roto de la barra y ahora corro la suite completa para ver qué queda en rojo.", herramientas: [], modelo: "claude-opus-5-5" });
  ev({ tipo: "tokens", salida: 1280, nuevo: true });
  for (const [nombre, detalle] of [["Edit", "src/barra/cauce.ts"], ["Edit", "tests/cauce.test.ts"], ["WebFetch", "https://developer.mozilla.org/es/docs/Web/API"]] as const) ev({ tipo: "hace", hace: { que: "herramienta", nombre, detalle } });
  const real = Date.now;
  // Un paso que arrancó hace 3 minutos: la hora de arranque la anota el store al llegar el evento.
  if (largo) Date.now = () => real() - 3 * 60_000;
  ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Bash", detalle: "npm test -- --reporter dot" } });
  Date.now = real;
  const base = { modelo: "claude-opus-5-5", effort: "high" };
  const t1 = en ? "When it's done, check whether the cauce test also fails with the clock in UTC" : "Cuando termine, fijate si el test de cauce falla también con el reloj en UTC";
  const t2 = en ? "Look at this screenshot: the sidebar gets cut at 300 px, is it the same thing?" : "Mirá esta captura: la barra se corta a 300 px, ¿es lo mismo?";
  const t3 = en ? "And before touching anything, show me the diff of src/barra/cauce.ts" : "Y antes de tocar nada, mostrame el diff de src/barra/cauce.ts";
  const m1 = { id: 1, texto: t1, ...base };
  const m2 = { id: 2, texto: t2, imagenes: [imagenFija(1280, 800, 210)], ...base };
  const m3 = { id: 3, texto: t3, ...base };
  const tres = [m1, m2, m3];
  const c = colaFija();
  const contar = () => c.todas().forEach((a) => oyentesCola.forEach((f) => f(a)));
  if (v === "camino") {
    oyentesCola.forEach((f) => f({ sid, lista: [m3], error: null, camino: [m1, m2] }));
    return;
  }
  const lista =
    v === "celu" || v === "celu-pregunta"
      ? [{ id: 7, texto: "Lo del cronograma lo consultamos con alguien del equipo de diseño", ...base }]
      : v === "uno" || v === "largo"
      ? [m2]
      : v === "aviso"
        ? [{ id: 4, texto: "[Aviso automático de Trama] Worker «Medir el plan de las consultas» terminó bien. Id: w-9f3. Revisalo con `pa --hilo w-9f3`.", aviso: true as const, ...base }, m1]
        : v === "muchos"
          ? [...tres, { id: 4, texto: t1, ...base }, { id: 5, texto: t3, imagenes: [imagenFija(1280, 800, 30), imagenFija(1280, 800, 120), imagenFija(1280, 800, 300), imagenFija(1280, 800, 60)], ...base }, { id: 6, texto: t1, ...base }]
          : v === "visor"
            ? [m2, m1]
            : tres;
  const errores = v === "fallo" ? { [sid]: { texto: en ? "Not sent: the engine didn't start." : "No salió: el motor no arrancó.", id: 1 } } : undefined;
  void Promise.resolve(c.cargar(JSON.stringify({ version: 1, colas: { [sid]: lista }, ...(errores ? { errores } : {}) }))).then(contar);
}

/** Captura `lider-pasos` corriendo: el líder está trabajando (lo que ya terminó está en la charla). */
export function escenaPasos(sid: string) {
  // Lo que llega queda además en la charla, como en el transcript de verdad: al terminar el turno se relee y los pasos siguen ahí.
  const ev = (e: EventoLider) => {
    const c = charla(sid);
    if (e.tipo === "mensaje") c.push({ i: c.length, rol: "assistant", texto: e.texto, herramientas: e.herramientas, det: e.det, ts: new Date().toISOString(), modelo: e.modelo });
    if (e.tipo === "resultado") for (const m of c) for (const d of m.det ?? []) if (d.id === e.id) d.resultado = { texto: e.texto, error: e.error };
    escenaEmitida.push([sid, e]);
    emitir(sid, e);
  };
  ev({ tipo: "estado", ocupado: true, vivo: true });
  // scripts/prueba-pasos.mjs hace llegar pasos por los mismos oyentes que el stream de verdad.
  (globalThis as { __turno?: (e: EventoLider) => void }).__turno = ev;
}

/** Capturas `lider-techo` y `lider-trabaja`: el paso del líder y, con `espera`, un mensaje en la cola. */
export function escenaTecho(sid: string) {
  const v = vTecho();
  if ((v === "nada" && MODO.captura === "lider-techo") || v === "fondo") return;
  const ev = (e: EventoLider) => (escenaEmitida.push([sid, e]), emitir(sid, e));
  ev({ tipo: "estado", ocupado: true, vivo: true });
  ev({ tipo: "tokens", salida: 1280, nuevo: true });
  for (const [nombre, detalle] of [["Read", "src/barra/Barra.tsx"], ["Edit", "src/barra/cauce.ts"]] as const) ev({ tipo: "hace", hace: { que: "herramienta", nombre, detalle } });
  const command = v === "una" ? ESPERA_TECHO : "npm run check:changed";
  const description = v === "una" ? "Esperar el buscador de mapas" : "Probando lo que cambió";
  ev({ tipo: "mensaje", mid: "techo-1", texto: "", herramientas: [`Bash: ${command}`], modelo: "claude-opus-5-5", det: [{ nombre: "Bash", entrada: { command, description }, id: "toolu_techo" }] });
  ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Bash", detalle: command, desc: description } });
  if (v !== "espera") return;
  const c = colaFija();
  const lista = [{ id: 1, texto: "Cuando termines con el buscador, mirá también los audios", modelo: "claude-opus-5-5", effort: "high" }];
  void Promise.resolve(c.cargar(JSON.stringify({ version: 1, colas: { [sid]: lista } }))).then(() => c.todas().forEach((a) => oyentesCola.forEach((f) => f(a))));
}

/** `lider-preguntas` con `HILOS_VARIANTE=tanda-larga`: una tanda de cuatro, con el título de ~330 letras que en el celular tapaba las opciones. */
const PREGUNTAS_LARGAS: Pregunta[] = [
  {
    question:
      "Ficha nueva en Jinxxy: los nueve colores, con el nombre de Año Nuevo 2027, desde US$25 y Champagne parada de portada. Antes de crearla, Jinxxy pide confirmar que se leyeron sus reglas. Las leí: no prohíben una ficha nueva con contenido nuevo, pero sí manipular el orden de búsqueda, así que la vieja no debería quedar como copia al lado. ¿La armo?",
    header: "Ficha nueva",
    multiSelect: false,
    options: [
      { label: "Sí, armala (Recommended)", description: "Confirmo el aviso de las reglas por vos y la dejo en borrador para que la mires antes de publicar." },
      { label: "Mejor actualizar la vieja", description: "Cambio el nombre, los colores y las fotos de la que ya está, sin crear otra ni perder sus ventas." },
    ],
  },
  {
    question: "¿Qué precio le pongo?",
    header: "Precio",
    multiSelect: false,
    options: [
      { label: "US$25 (Recommended)", description: "El mismo de la puffer anterior." },
      { label: "US$30", description: "Trae tres colores más que la anterior." },
    ],
  },
  {
    question:
      "La portada puede llevar a Champagne parada, que es la foto que mejor se lee en chico, o una grilla con los nueve colores juntos, que muestra de un vistazo todo lo que trae pero achica cada prenda hasta que casi no se distinguen las costuras. En Jinxxy la miniatura se ve a unos 300 píxeles de ancho. ¿Cuál va de portada?",
    header: "Portada de la ficha",
    multiSelect: false,
    options: [
      { label: "Champagne parada (Recommended)", description: "Una sola prenda, grande y clara. Los nueve colores van en la segunda foto." },
      { label: "Grilla de los nueve", description: "Todo junto en la primera imagen, con el nombre de cada color abajo." },
      { label: "Dos prendas de frente", description: "Champagne y Medianoche, una al lado de la otra, para que se vea que hay claros y oscuros." },
      { label: "La hago yo después", description: "Dejo la ficha en borrador sin portada y me avisás cuando la tengas." },
    ],
  },
  {
    question: "¿Aviso en Discord cuando salga?",
    header: "Aviso",
    multiSelect: false,
    options: [
      { label: "Sí, el mismo día", description: "" },
      { label: "No por ahora", description: "" },
    ],
  },
];

/** Captura `lider-preguntas` con `HILOS_VARIANTE` (scripts/prueba-pregunta-fotos.mjs), con N de 2 a 4: `fotos-N` una foto muy ancha de la
 *  pregunta y una altísima por opción, con el contexto largo; `sinfotos-N`, la misma sin fotos; `paradas-N`, `acostadas-N` y `mezcla-N`, una
 *  foto por opción con esa forma; `una-N`, opciones cortas y sólo la última con foto (parada), y `cortas-N`, las mismas sin fotos (N hasta 6;
 *  `alguna-N`, dos con foto, una de cada forma; `laminas-N`, láminas 1:5,6 y la foto de la pregunta, con la sugerida (B) primera como la manda
 *  quien pregunta, N hasta 4). Sufijos: `-dos` (dos preguntas a la vez), `-sinmedida` (no dicen su tamaño), `-lentas` (tardan) y `-falta` (en
 *  `laminas`, la última sin foto). */
const FOTOS_PEDIDAS = /^(?:(sin)?fotos|(paradas|acostadas|mezcla|una|alguna|cortas|laminas))-([2-6])(-dos)?(-sinmedida)?(-lentas)?(-falta)?$/;
function preguntasConForma(variante: string): Pregunta[] {
  const [, , forma, n, dos, sinMedida, , falta] = FOTOS_PEDIDAS.exec(variante)!;
  if (!forma) return [preguntaConFotosAltas(variante)];
  const parada: [number, number] = [444, 768];
  if (forma === "laminas") return dos ? [preguntaLaminas(Number(n), !!falta), { question: "¿Y el nombre?", header: "Puede cambiar después.", multiSelect: false, options: [{ label: "Que siga siendo Shark", description: "" }, { label: "Otro", description: "" }] }] : [preguntaLaminas(Number(n), !!falta)];
  if (forma === "una" || forma === "alguna" || forma === "cortas") return [preguntaCorta(forma, Number(n), !!sinMedida)];
  const acostada: [number, number] = [898, 838];
  const medidas = forma === "paradas" ? Array<[number, number]>(6).fill(parada) : forma === "acostadas" ? Array<[number, number]>(6).fill(acostada) : [parada, [960, 600] as [number, number], acostada, parada, acostada, parada];
  const foto = ([ancho, alto]: [number, number], k: number) => ({ foto: { ruta: `/muestra/fotos/${ancho}x${alto}-${[210, 25, 140, 300, 60, 340][k]}.png`, ...(sinMedida ? { ancho: 0, alto: 0 } : { ancho, alto }) } });
  const una: Pregunta = {
    question: "¿Cómo querés que se vea la bandeja mientras el modelo mira una foto y vos le hablás?",
    header: "Hoy la foto es muy chica, el logo queda encima y la bandeja salta cuando hablás. Las opciones lo arreglan de forma distinta.",
    multiSelect: false,
    options: ["A, la foto grande y la bandeja siempre del mismo alto (Recommended)", "B, la foto va al chat y abajo queda un renglón", "C, el pago se abre al costado y la bandeja no se mueve", "D, sólo el título", "E, la foto chica al costado", "F, sin foto"]
      .slice(0, Number(n))
      .map((label, k) => ({ label, description: "", ...foto(medidas[k]!, k) })),
  };
  return dos ? [una, { question: "¿Y el logo?", header: "Se puede quedar o irse.", multiSelect: false, options: [{ label: "Que se quede", description: "" }, { label: "Que se vaya", description: "" }] }] : [una];
}
/** El caso de las láminas altísimas (1 de ancho por 5,6 de alto) con una foto general arriba. */
function preguntaLaminas(n: number, falta: boolean): Pregunta {
  const foto = (ancho: number, alto: number, tono: number) => ({ foto: { ruta: `/muestra/fotos/${ancho}x${alto}-${tono}.png`, ancho, alto } });
  return {
    question: "¿Cuál de estos tres querés que sea el cuerpo nuevo del personaje?",
    header: "Los tres arrancan en blanco y van ganando marcas, colores y objetos según lo que viven. Es sólo un dibujo para elegir, todavía no cambia nada.",
    multiSelect: false,
    ...foto(540, 1160, 220),
    options: [
      { label: "B, Manta: un manto que flota, con ojos de luz en la sombra (Recommended)", description: "", ...foto(400, 2240, 180) },
      { label: "A, Aleta: alto, con cabeza de aleta y cola de tiburón", description: "", ...foto(400, 2240, 215) },
      { label: "C, Zanco: patas larguísimas y orejas que usa como brazos", description: "", ...foto(400, 2240, 340) },
      { label: "D, Farol: una panza de luz que cambia de color según el humor", description: "", ...foto(400, 2240, 40) },
    ]
      .slice(0, n)
      .map(({ foto: suya, ...o }, k) => (falta && k === n - 1 ? o : { ...o, foto: suya })),
  };
}
/** Opciones de pocas palabras, con foto en ninguna, en la última o en dos. */
function preguntaCorta(forma: string, n: number, sinMedida: boolean): Pregunta {
  const textos = ["Publicarla ahora (Recommended)", "Ver primero las capturas", "No publicarla por ahora", "Mandársela sólo a un cliente", "Cambiarle el nombre antes", "Probarla una semana más"].slice(0, n);
  const foto = (k: number): [number, number] | null => (forma === "una" ? (k === n - 1 ? [444, 768] : null) : forma === "alguna" ? (k === 0 ? [898, 838] : k === n - 1 ? [444, 768] : null) : null);
  return {
    question: "¿Publicamos la demo del asistente para que la puedas mostrar desde el celular?",
    header: "Es un chat donde una IA contesta como si fuera el negocio, con una peluquería y un taller inventados. Usa el cupo gratis, no se conecta a WhatsApp y avisa que es una demo.",
    multiSelect: false,
    options: textos.map((label, k) => {
      const m = foto(k);
      return { label, description: "", ...(m ? { foto: { ruta: `/muestra/fotos/${m[0]}x${m[1]}-${[210, 25, 140, 300, 60, 340][k]}.png`, ancho: sinMedida ? 0 : m[0], alto: sinMedida ? 0 : m[1] } } : {}) };
    }),
  };
}
function preguntaConFotosAltas(variante: string): Pregunta {
  const [, sin, , n] = FOTOS_PEDIDAS.exec(variante)!;
  const foto = (ancho: number, alto: number, tono: number) => (sin ? {} : { foto: { ruta: `/muestra/fotos/${ancho}x${alto}-${tono}.png`, ancho, alto } });
  return {
    question: "¿Cuál de las formas te gusta más para mostrar el jardín en la página?",
    header:
      "Todas mantienen el fondo, el barco y los márgenes del celular, y quedan debajo de 1,5 MB en total (unos 70 a 88 KB antes de ver los videos). Las animaciones usadas son provisorias hasta que terminen las grabaciones finales en inglés y en español, que se están haciendo ahora.",
    multiSelect: false,
    ...foto(1440, 364, 200),
    options: [
      { label: "A — Vela viva y tres escenas que se turnan al bajar", description: "", ...foto(1440, 2934, 265) },
      { label: "B — Un pedido contado en cinco pasos, uno por pantalla", description: "", ...foto(1440, 2934, 30) },
      { label: "C — El logo animado real es el protagonista grande y tocable (piensa, lee, corre, compacta) sobre la app de escritorio, con el celular andando al lado. (Recommended)", description: "", ...foto(1440, 2934, 140) },
      { label: "D — Sólo texto grande y una foto al final", description: "", ...foto(1440, 2934, 330) },
    ].slice(0, Number(n)),
  };
}

export function escenaFija(sid: string, escena: "trabajando" | "avisos" | "plan" | "permiso" | "preguntas" | "preguntas-dos" | "compactando" | "relevo" | "relevado" | "pensando" | "gemini" | "cola") {
  const ev = (e: EventoLider) => {
    escenaEmitida.push([sid, e]);
    emitir(sid, e);
  };
  const ahora = Math.floor(Date.now() / 1000);
  ev({ tipo: "estado", ocupado: true, vivo: true });
  // `lider-trabajando` con `HILOS_VARIANTE=turno` (scripts/prueba-chat-activo.mjs): el turno que llega lo maneja la prueba, por los
  // mismos oyentes que el stream de verdad.
  if (escena === "trabajando" && MODO.captura === "lider-trabajando" && MODO.variante === "turno") {
    (globalThis as { __turno?: (e: EventoLider) => void }).__turno = ev;
    // scripts/prueba-avisos-llegan.mjs hace llegar avisos por donde entra lo que sale de la cola a mitad de un turno.
    (globalThis as { __llega?: (texto: string, remitente?: Mensaje["remitente"]) => void }).__llega = (texto, remitente) =>
      void import("../hilo/vivo").then((v) => v.entroEnTurno(sid, texto, undefined, undefined, remitente));
  }
  if (MODO.real && (escena === "cola" || escena === "trabajando")) {
    const modelo = "claude-opus-5-5";
    ev({ tipo: "mensaje", mid: "real-1", texto: "Los proyectos ya entran sin otra barra de desplazamiento. Estoy probando cómo se ve el chat mientras corren las pruebas.", herramientas: [], modelo });
    ev({ tipo: "tokens", salida: 729, nuevo: true });
    if (MODO.realAccion === "pensando") {
      ev({ tipo: "hace", hace: { que: "pensando", nombre: null, detalle: null } });
      ev({ tipo: "pensamiento", texto: "Checking how each action icon sits inside the status ring before running the suite." });
    } else if (MODO.realAccion === "leyendo") {
      ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Read", detalle: "/home/ana/Proyectos/trama/app/src/hilo/Actividad.tsx" } });
    } else if (MODO.realAccion === "editando") {
      ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Edit", detalle: "/home/ana/Proyectos/trama/app/src/hilo/tarjeta-frase.css" } });
    } else {
      ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Bash", detalle: "npm run check:changed" } });
    }
    if (escena === "cola") {
      const mensaje = { id: 1, texto: "Cuando termines, mostrame también cómo queda en el celular.", modelo, effort: "xhigh" };
      const aviso = { sid, lista: [], error: null, camino: [mensaje] };
      colaDeEscena = aviso;
      oyentesCola.forEach((f) => f(aviso));
    }
    return;
  }
  if (escena === "cola") return escenaCola(sid, ev);
  if (escena === "compactando") {
    // B19: compacta y no termina nunca (la captura lo agarra a mitad).
    ev({ tipo: "hace", hace: { que: "compactando", nombre: null, detalle: null } });
    compactarFijo(sid, true);
    return;
  }
  if (escena === "gemini") {
    // Gemini a mitad de un turno: su razonamiento paso a paso y tres comandos (uno ok, uno con error, uno corriendo).
    const m = "gemini-4-hydrogen";
    const paso = (mid: string, pensado: string, texto: string, nombre: string, entrada: Record<string, unknown>, id: string, resumen: string) =>
      ev({ tipo: "mensaje", mid, texto, herramientas: [`${nombre}: ${resumen}`], modelo: m, pensado, det: [{ nombre, entrada, id }] });
    paso("g1", "**Revisando el índice**\nPrimero miro qué pasa al correr los tests de cauce.", "", "Bash", { command: "npm test -- cauce", description: "Tests de cauce" }, "tg1", "npm test -- cauce");
    ev({ tipo: "resultado", id: "tg1", texto: "12 passing, 1 failing\n  1) índice · rechaza cauces vacíos", error: true });
    paso("g2", "**Buscando el índice**\nFalla el índice de cauce: busco dónde se arma antes de tocar nada.", "", "Bash", { command: "grep -rn \"armarIndice\" src/", description: "Dónde se arma el índice" }, "tg2", 'grep -rn "armarIndice" src/');
    ev({ tipo: "resultado", id: "tg2", texto: "src/cauce/indice.ts:41:export function armarIndice(cauces: Cauce[]) {", error: false });
    paso("g3", "**Leyendo el código**\nLa función no filtra los cauces vacíos: leo el archivo entero para ver el contexto antes de editar.", "", "Read", { file_path: "src/cauce/indice.ts" }, "tg3", "src/cauce/indice.ts");
    // `HILOS_VARIANTE=abierta`: la tarjeta desplegada con una lista larga (más de lo que entra), para ver su único scroll y su degradado.
    if (MODO.variante?.startsWith("abierta")) {
      for (let i = 4; i <= 12; i++)
        paso(`g${i}`, "", "", "Bash", { command: `npm test -- caso${i}`, description: `Corre el caso ${i} de los tests y mira por qué se corta el renglón de abajo` }, `tg${i}`, `npm test -- caso${i}`);
    }
    ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Read", detalle: "src/cauce/indice.ts" } });
    ev({ tipo: "pensamiento", texto: "**Planeando el arreglo**\nDespués de leerlo, filtro los vacíos al armar el índice y agrego el caso a los tests." });
    return;
  }
  if (escena === "pensando") {
    // El líder razona y todavía no dijo nada: el texto de su razonamiento llega de a pedazos.
    ev({ tipo: "hace", hace: { que: "pensando", nombre: null, detalle: null } });
    for (const texto of PENSANDO_FIJO) ev({ tipo: "pensamiento", texto });
    return;
  }
  if (escena === "relevo" || escena === "relevado") {
    // B19: el líder corre `relevo` (bin/relevo); con "relevado", ya arrancó la sesión nueva.
    const command = "pa --nota 'B19 a medias: faltan las capturas' && relevo";
    ev({
      tipo: "mensaje",
      mid: "f-relevo",
      texto: "El contexto pasó el 70 %: dejo la nota y paso la posta.",
      herramientas: [`Bash: ${command}`],
      modelo: "claude-opus-5-5",
      det: [{ nombre: "Bash", entrada: { command, description: "Nota y relevo" }, id: "toolu_relevo" }],
    });
    ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Bash", detalle: command } });
    if (escena === "relevo") return;
    ev({
      tipo: "resultado",
      id: "toolu_relevo",
      texto: "relevo: sesión nueva corriendo (pid 4242) · traspaso ~/.claude/plans/relevo-20261003-120000.md",
      error: false,
    });
    // Sin `estado` libre: así el chat sigue mostrando la tanda del stream (el transcript es el de las fixtures).
    ev({ tipo: "fin", error: null, ttl: 3600 });
    return;
  }
  if (escena === "plan") {
    // B13: el líder en plan mode terminó de planear y pide salir (ExitPlanMode).
    ev({ tipo: "modo", modo: "plan" });
    ev({ tipo: "hace", hace: { que: "herramienta", nombre: "ExitPlanMode", detalle: null } });
    ev({ tipo: "permiso", id: "f-plan", herramienta: "ExitPlanMode", detalle: null, plan: PLAN_FIJO, preguntas: null, tool_use_id: "toolu_f1" });
    return;
  }
  if (escena === "permiso") {
    // `ajustes`: en bypass, lo que pregunta la guardia de los ajustes (motor/hooks/ajustes-guard.mjs), con su motivo.
    if (MODO.variante === "ajustes") {
      const detalle = "jq '.permissions.allow += [\"Bash(git push *)\"]' ~/.claude/settings.json > /tmp/s.json && mv /tmp/s.json ~/.claude/settings.json";
      ev({ tipo: "modo", modo: "bypassPermissions" });
      ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Bash", detalle } });
      ev({ tipo: "permiso", id: "f-ajustes", herramienta: "Bash", detalle, motivo: "Esto cambia ~/.claude/settings.json: es parte de los ajustes que limitan al agente (settings, hooks, MCP o permisos). Decí que sí sólo si se lo pediste.", plan: null, preguntas: null, tool_use_id: "toolu_f2a" });
      return;
    }
    ev({ tipo: "modo", modo: "default" });
    // `descrito` y `largo`: con la llamada entera (descripción y comando), como llega de verdad; el segundo, de 30 renglones.
    if (MODO.variante === "descrito" || MODO.variante === "largo") {
      const command = MODO.variante === "largo" ? ["set -e", ...Array.from({ length: 29 }, (_, i) => `cp -n fotos/lote-${i + 1}/*.jpg /mnt/copia/lote-${i + 1}/ && echo "lote ${i + 1} listo"`)].join("\n") : "npm run build -- --mode produccion";
      const description = MODO.variante === "largo" ? "Copia los 29 lotes de fotos al disco de respaldo, sin pisar las que ya están" : "Arma la página para ver si compila entera";
      ev({ tipo: "mensaje", mid: "f-perm", texto: "", herramientas: ["Bash"], modelo: "claude-opus-5-5", det: [{ nombre: "Bash", entrada: { command, description }, id: "toolu_f2d" }] });
      ev({ tipo: "permiso", id: "f-descrito", herramienta: "Bash", detalle: description, plan: null, preguntas: null, tool_use_id: "toolu_f2d" });
      return;
    }
    ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Bash", detalle: "npm run build" } });
    ev({ tipo: "permiso", id: "f-bash", herramienta: "Bash", detalle: "npm run build", plan: null, preguntas: null, tool_use_id: "toolu_f2" });
    return;
  }
  if (escena === "preguntas") {
    if (MODO.variante === "terminada") {
      ev({ tipo: "estado", ocupado: false, vivo: true });
      return;
    }
    if (MODO.variante === "contestada") {
      const modelo = "claude-opus-5-5";
      const cmds = [
        "tailscale status --json",
        "tailscale dns status",
        "resolvectl status",
        "dig +short immich.mi-casa.example",
        "ss -tulnp | grep 53",
        "systemctl status tailscaled --no-pager",
        "cat /etc/resolv.conf",
        "ip route show table 52",
        "tailscale ping --c 1 cel",
      ];
      ev({
        tipo: "mensaje",
        mid: "f-pq-pre",
        texto: "",
        herramientas: cmds.map((c) => `Bash: ${c}`),
        modelo,
        det: cmds.map((c, k) => ({ nombre: "Bash", entrada: { command: c }, id: `toolu_pc_${k}` })),
      });
      cmds.forEach((_, k) => ev({ tipo: "resultado", id: `toolu_pc_${k}`, texto: "ok", error: false }));
      const qs = [
        {
          question: "¿Cómo preferís resolver el acceso a Immich desde el celular?",
          header: "Acceso",
          multiSelect: false,
          options: [
            { label: "Arreglar el DNS de Tailscale (Recommended)", description: "Mantiene todo privado en la tailnet." },
            { label: "Exponerlo con proxy inverso", description: "Acceso directo sin depender del DNS de la VPN." },
            { label: "Usar IP directa de Tailscale", description: "Evita el resolver de nombres." },
          ],
        },
        {
          question: "¿Qué querés que verifique también mientras investigo?",
          header: "Alcance",
          multiSelect: true,
          options: [
            { label: "Split DNS", description: "Dominios internos por Tailscale." },
            { label: "Fallback DoH", description: "Qué pasa cuando no responde el upstream." },
            { label: "Logs del celular", description: "Errores de conectividad en Android." },
          ],
        },
      ];
      ev({
        tipo: "mensaje",
        mid: "f-pq-ask",
        texto: "",
        herramientas: ["AskUserQuestion"],
        modelo,
        det: [{ nombre: "AskUserQuestion", entrada: { questions: qs }, id: "toolu_pc_q" }],
      });
      const resp =
        'The user answered: "¿Cómo preferís resolver el acceso a Immich desde el celular?"="Como tenemos mi-casa.example podríamos tal vez hacer una pública pero segura", "¿Qué querés que verifique también mientras investigo?"="Split DNS, Fallback DoH". Read the answers carefully.';
      ev({ tipo: "resultado", id: "toolu_pc_q", texto: resp, error: false, ts: new Date((ahora - 4 * 60) * 1000).toISOString() });
      ev({ tipo: "hace", hace: { que: "herramienta", nombre: "WebSearch", detalle: 'tailscale forwarder.go "Only known DoH provider"' } });
      ev({ tipo: "hace", hace: { que: "pensando", nombre: null, detalle: null } });
      return;
    }
    if (MODO.real) {
      const modelo = "claude-opus-5-5";
      const ejemplos: Pregunta[] = [
        { header: "Where should the project shortcuts go?", question: "Where should the project shortcuts go?", multiSelect: false, options: [
          { label: "Sidebar", description: "" }, { label: "Header", description: "" }, { label: "Both", description: "" },
        ] },
        { header: "", question: "What should we check before launch?", multiSelect: false, options: [] },
      ];
      ev({ tipo: "mensaje", mid: "preguntas-intro", texto: "The layouts are ready to compare. The first decision is where to keep the project shortcuts.", herramientas: [], modelo });
      ejemplos.forEach((pregunta, n) => {
        const id = `preguntas-ronda-${n}`;
        ev({ tipo: "mensaje", mid: id, texto: n ? "There’s one more thing to settle before we ship." : "", herramientas: ["AskUserQuestion"], modelo,
          det: [{ nombre: "AskUserQuestion", entrada: { questions: [pregunta] }, id }],
        });
        ev({ tipo: "permiso", id, herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: [pregunta], tool_use_id: id });
      });
      return;
    }
    if (MODO.variante === "larga") {
      // Una pregunta con todo largo (texto, opciones y aclaraciones): se tiene que leer entera, en la ventana y en el celular.
      ev({ tipo: "hace", hace: { que: "herramienta", nombre: "AskUserQuestion", detalle: null } });
      ev({ tipo: "permiso", id: "f-preguntas-larga", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: PREGUNTA_LARGA, tool_use_id: "toolu_f3l" });
      return;
    }
    if (MODO.variante === "tres") {
      // Tanda de tres preguntas: con la captura estática abre en la 2.ª (flechas ‹ y › habilitadas); con `pantalla` arranca en la 1.ª.
      ev({ tipo: "hace", hace: { que: "herramienta", nombre: "AskUserQuestion", detalle: null } });
      ev({ tipo: "permiso", id: "f-preguntas-tres", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: PREGUNTAS_TRES, tool_use_id: "toolu_f3t" });
      return;
    }
    if (MODO.variante === "tanda-larga") {
      ev({ tipo: "hace", hace: { que: "herramienta", nombre: "AskUserQuestion", detalle: null } });
      ev({ tipo: "permiso", id: "f-preguntas-tanda-larga", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: PREGUNTAS_LARGAS, tool_use_id: "toolu_f3l" });
      return;
    }
    if (MODO.variante && FOTOS_PEDIDAS.test(MODO.variante)) {
      ev({ tipo: "hace", hace: { que: "herramienta", nombre: "AskUserQuestion", detalle: null } });
      ev({ tipo: "permiso", id: "f-preguntas-fotos", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: preguntasConForma(MODO.variante), tool_use_id: "toolu_f3f" });
      return;
    }
    // AskUserQuestion: dos preguntas, una de varias opciones.
    ev({ tipo: "hace", hace: { que: "herramienta", nombre: "AskUserQuestion", detalle: null } });
    ev({ tipo: "permiso", id: "f-preguntas", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: PREGUNTAS_FIJAS, tool_use_id: "toolu_f3" });
    return;
  }
  if (escena === "preguntas-dos") {
    // Dos AskUserQuestion a la vez, cuatro preguntas largas cada una: se muestra una sola ("1 de 2").
    ev({ tipo: "hace", hace: { que: "herramienta", nombre: "AskUserQuestion", detalle: null } });
    ev({ tipo: "permiso", id: "f-preguntas-a", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: tanda("Cómo se organiza el trabajo de la etapa"), tool_use_id: "toolu_f4" });
    ev({ tipo: "permiso", id: "f-preguntas-b", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: tanda("Qué se prueba antes de integrar"), tool_use_id: "toolu_f5" });
    return;
  }
  // Los estados de la tarjeta (`lider-trabajando` con `HILOS_VARIANTE=…`): un comando con descripción, sin ella, ya devuelto, callado, y el turno que termina.
  const vt = MODO.captura === "lider-trabajando" ? MODO.variante : undefined;
  // `paralelo`: tres herramientas en un mismo mensaje (un subagente, un comando y una búsqueda ya devuelta).
  if (escena === "trabajando" && vt === "paralelo") {
    const det = [
      { nombre: "Task", entrada: { description: "Leer los manejadores de IPC", subagent_type: "Explore" }, id: "toolu_p1" },
      { nombre: "Bash", entrada: { command: "npx tsc -p tsconfig.json --noEmit", description: "Correr los tipos" }, id: "toolu_p2" },
      { nombre: "Grep", entrada: { pattern: "lider:conversacion", path: "electron" }, id: "toolu_p3" },
    ];
    ev({ tipo: "mensaje", mid: "f-par", texto: "", herramientas: ["Task: Leer los manejadores de IPC", "Bash: npx tsc", "Grep: lider:conversacion"], modelo: "claude-opus-5-5", det });
    ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Bash", detalle: "npx tsc -p tsconfig.json --noEmit", desc: "Correr los tipos" } });
    ev({ tipo: "tokens", salida: 1280, nuevo: true });
    ev({ tipo: "resultado", id: "toolu_p3", texto: "electron/nucleo.ts:412:  lider:conversacion", error: false });
    return;
  }
  if (escena === "trabajando" && (vt === "uno" || vt === "sin-desc" || vt === "corrio" || vt === "quieto" || vt === "listo" || vt === "fallo" || vt === "parado")) {
    const command = "pa estado --workers --json | jq -r '.[] | select(.vivo) | .id' \\\n  && tablero lista --abiertas --proyecto atlas";
    const desc = vt === "sin-desc" ? undefined : "Revisando workers y tablero";
    ev({ tipo: "mensaje", mid: "f-tar", texto: "", herramientas: [`Bash: ${command.split("\n")[0]}`], modelo: "claude-opus-5-5", det: [{ nombre: "Bash", entrada: { command, ...(desc ? { description: desc } : {}) }, id: "toolu_tar" }] });
    ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Bash", detalle: command.replace(/\s+/g, " "), ...(desc ? { desc } : {}) } });
    ev({ tipo: "tokens", salida: 1280, nuevo: true });
    if (vt === "uno" || vt === "sin-desc" || vt === "quieto" || vt === "parado") return;
    const corrio = (error: boolean) => ev({ tipo: "resultado", id: "toolu_tar", texto: error ? "tablero: no se pudo abrir la base de tareas\nsalió con código 1" : "cauce-e9  corriendo  21 m  pa/cauce/0312\ncauce-f2  corriendo  4 m  pa/cauce/0313", error });
    if (vt === "corrio") return corrio(false);
    // Un rato después, así la captura muestra lo que tardó y el pliegue de verdad.
    setTimeout(() => {
      corrio(vt === "fallo");
      if (vt === "listo") ev({ tipo: "mensaje", mid: "f-tar2", texto: "Hay dos workers en marcha en cauce y ninguno trabado. En el tablero quedan tres pendientes.", herramientas: [], modelo: "claude-opus-5-5" });
      ev({ tipo: "fin", error: vt === "fallo" ? "tablero: no se pudo abrir la base de tareas\ndatabase is locked (hay otra sesión escribiendo)" : null, ttl: 3600 });
      ev({ tipo: "estado", ocupado: false, vivo: true });
    }, 2000);
    return;
  }
  if (escena === "trabajando") {
    if (vt !== "varias" && vt !== "detalle") ev({ tipo: "aviso", aviso: { clase: "reintento", intento: 2, max: 10, espera_ms: 4000, estado: 529, error: "overloaded" } });
    ev({ tipo: "tokens", salida: 1280, nuevo: true });
    // Los pasos de atrás de la tarjeta (src/hilo/Actividad.tsx): cinco, así se ve el "+N pasos".
    for (const [nombre, detalle, extra] of [
      ["Read", "src/barra/Barra.tsx", undefined],
      ["Grep", "cauce", "src"],
      ["Edit", "src/barra/cauce.ts", undefined],
      ["Edit", "tests/cauce.test.ts", undefined],
      ["WebFetch", "https://developer.mozilla.org/es/docs/Web/API", undefined],
    ] as const)
      ev({ tipo: "hace", hace: { que: "herramienta", nombre, detalle, ...(extra ? { extra } : {}) } });
    const pruebas = "npm test -- --reporter dot riel-logica";
    ev({ tipo: "mensaje", mid: "f-var", texto: "", herramientas: [`Bash: ${pruebas}`], modelo: "claude-opus-5-5", det: [{ nombre: "Bash", entrada: { command: pruebas, description: "Probando la barra" }, id: "toolu_var" }] });
    ev({ tipo: "hace", hace: { que: "herramienta", nombre: "Bash", detalle: pruebas, desc: "Probando la barra" } });
    return;
  }
  const limite = "You've hit your session limit · resets 7pm";
  ev({ tipo: "aviso", aviso: { clase: "compacto", auto: true, antes: 167_000 } });
  ev({ tipo: "aviso", aviso: { clase: "limite", rechazado: false, ventana: "seven_day", hasta: ahora + 3 * 86_400, uso: 0.82 } });
  ev({ tipo: "aviso", aviso: { clase: "limite", rechazado: true, ventana: "five_hour", hasta: ahora + 2 * 3600 + 14 * 60, uso: 1 } });
  ev({ tipo: "aviso", aviso: { clase: "error", texto: limite, codigo: "rate_limit" } });
  ev({ tipo: "fin", error: limite, ttl: null });
  ev({ tipo: "salio", codigo: 1, error: "Error: socket hang up" });
  ev({ tipo: "estado", ocupado: false, vivo: false });
}

const PREGUNTAS_FIJAS = [
  {
    question: "¿Dónde corre el chequeo de salud?",
    header: "Dónde",
    multiSelect: false,
    options: [
      { label: "En el main (Recommended)", description: "Un proceso de fondo por integración, con tope de 30 min." },
      { label: "En un worker", description: "Lo lanza pa; más aislado, pero tarda en arrancar." },
    ],
  },
  {
    question: "¿Qué se muestra en la fila? La maqueta está en ~/diseno/maquetas/fila.html.",
    header: "Fila",
    multiSelect: true,
    options: [
      { label: "Punto rojo", description: "Sólo si falló." },
      { label: "Badge auto", description: "Si la integró la app sola." },
      { label: "Hora", description: "Cuándo se chequeó por última vez." },
    ],
  },
];

const PREGUNTA_LARGA = [
  {
    header: "Copias de seguridad",
    question:
      "El disco donde van las copias de las fotos quedó al 91 % y con el ritmo de este mes se llena en unas tres semanas. Puedo borrar las copias diarias de hace más de 60 días (libera unos 380 GB y quedan las semanales y las mensuales), pasarlas al disco externo que hoy está apagado, o dejar todo como está y avisarte cuando llegue al 97 %. Ninguna toca las fotos originales. ¿Qué hago?",
    multiSelect: false,
    options: [
      { label: "Borrar las diarias de hace más de 60 días y dejar las semanales y las mensuales (Recommended)", description: "Libera unos 380 GB hoy mismo. Para volver a un día puntual de septiembre u octubre vas a tener sólo la copia de esa semana." },
      { label: "Pasarlas al disco externo", description: "No se pierde ninguna, pero hay que prenderlo y dejarlo enchufado unas cinco horas; mientras tanto las copias de esta noche esperan." },
      { label: "Dejar todo como está", description: "Te aviso cuando llegue al 97 %. Si se llena antes, las copias nuevas fallan hasta que haya lugar." },
    ],
  },
];
const PREGUNTAS_TRES = [
  PREGUNTAS_FIJAS[0],
  {
    question: "¿Qué hacemos si falla el chequeo después de integrar?",
    header: "Falla",
    multiSelect: false,
    options: [
      { label: "Avisar y dejar la rama (Recommended)", description: "Muestra el aviso en el chat para que decidas si revertir." },
      { label: "Revertir sola", description: "Vuelve atrás el merge automáticamente y abre una tarea." },
      { label: "Sólo anotar en el tablero", description: "Deja un pendiente sin frenar el resto." },
    ],
  },
  PREGUNTAS_FIJAS[1],
];

/** Una tanda de cuatro preguntas largas (la captura `lider-preguntas-dos`): no entra en la pantalla. */
const tanda = (tema: string) =>
  ["Alcance", "Orden", "Riesgo", "Cierre"].map((header, i) => ({
    question: `${tema}: ¿cómo preferís resolver el punto ${i + 1}, sabiendo que cambiarlo después obliga a rehacer parte del trabajo ya integrado?`,
    header,
    multiSelect: i % 2 === 1,
    options: [
      { label: `Hacerlo ahora (${header})`, description: "Se resuelve en esta etapa, con su prueba, antes de seguir con lo demás; tarda más pero no deja deuda." },
      { label: "Dejarlo para la etapa siguiente", description: "Se anota como pendiente y se retoma después de integrar; es más rápido pero queda una costura a la vista." },
      { label: "Resolverlo a medias", description: "Sólo lo imprescindible hoy y el resto después, con el riesgo de que se olvide." },
    ],
  }));

const PLAN_FIJO = `# Settle en lote

## Qué cambia
- Un botón **Settle all** en el encabezado de cada carpeta.
- Archiva los workers terminados; los que tienen rama piden segundo clic.

## Pasos
1. \`src/barra/Barra.tsx\`: el botón y su confirmación en línea.
2. \`electron/settle.ts\`: la regla, una sola vez por hilo.
3. Tests: \`tests/settle.test.ts\`.`;

/** Conversaciones de Claude Code inventadas (con fixtures): de atlas, de la carpeta personal y de carpetas sueltas (una ya borrada y una de otra cuenta). */
/** Un PNG de 24×15 (un degradé) para las muestras. */
// Un PDF de una página con la palabra «Informe», inventado: para ver el visor de archivos en las capturas.
/** Lo que "escribió" una tarea de fondo de muestra (variante `fondo`): el final de una corrida de tests. */
const SALIDA_TAREA_MUESTRA = [
  "✔ lee las cuentas del disco (12 ms)",
  "✔ suma el gasto por proveedor (4 ms)",
  "✔ ordena los hilos por último mensaje (7 ms)",
  "✔ descarta una línea cortada al principio (3 ms)",
  "✔ no sigue enlaces fuera de la carpeta (9 ms)",
  "▶ cola de mensajes",
  "  ✔ junta lo encolado en un solo mensaje (21 ms)",
  "  ✔ no pierde lo que no entró (15 ms)",
].join("\n");
const PDF_MUESTRA = "JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBvYmo8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PmVuZG9iagozIDAgb2JqPDwvVHlwZS9QYWdlL1BhcmVudCAyIDAgUi9NZWRpYUJveFswIDAgMzAwIDIwMF0vQ29udGVudHMgNCAwIFIvUmVzb3VyY2VzPDwvRm9udDw8L0YxIDUgMCBSPj4+Pj4+ZW5kb2JqCjQgMCBvYmo8PC9MZW5ndGggNDQ+PnN0cmVhbQpCVCAvRjEgMjQgVGYgNDAgMTAwIFRkIChJbmZvcm1lKSBUaiBFVAplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmo8PC9UeXBlL0ZvbnQvU3VidHlwZS9UeXBlMS9CYXNlRm9udC9IZWx2ZXRpY2E+PmVuZG9iagp0cmFpbGVyPDwvUm9vdCAxIDAgUi9TaXplIDY+PgolJUVPRgo=";
const IMAGEN_MUESTRA =
  "iVBORw0KGgoAAAANSUhEUgAAABgAAAAPCAIAAABxxpiMAAACfUlEQVR42g3MocquMACA4XM5fzKZbCaTyba0pEVWXJEFYSAsCAPDMAzLsLyWmXZ753su4Pn3J6gEtaARtIJO0AsGgRBIwSiYBYtgFWyCXXAITsEluAWP4BV8giL49yepJLWkkbSSTtJLBomQSMkomSWLZJVskl1ySE7JJbklj+SVfJIif9FENVFPNBPtRDfRTwwTYkJOjBPzxDKxTmwT+8QxcU5cE/fEM/FOfBNl+kWKSlErGkWr6BS9YlAIhVSMilmxKFbFptgVh+JUXIpb8Shexaco6hdpKk2taTStptP0mkEjNFIzambNolk1m2bXHJpTc2luzaN5NZ+m6F9kqAy1oTG0hs7QGwaDMEjDaJgNi2E1bIbdcBhOw2W4DY/hNXyGYn6RpbLUlsbSWjpLbxkswiIto2W2LJbVsll2y2E5LZfltjyW1/JZiv1FjspROxpH6+gcvWNwCId0jI7ZsThWx+bYHYfjdFyO2/E4XsfnKO4XeSpP7Wk8rafz9J7BIzzSM3pmz+JZPZtn9xye03N5bs/jeT2fp/hfFKgCdaAJtIEu0AeGgAjIwBiYA0tgDWyBPXAEzsAVuANP4A18gRJ+UaSK1JEm0ka6SB8ZIiIiI2NkjiyRNbJF9sgROSNX5I48kTfyRUr8RYkqUSeaRJvoEn1iSIiETIyJObEk1sSW2BNH4kxciTvxJN7ElyjpF0EFNTTQQgc9DCBAwggzLLDCBjsccMIFNzzwwgeFX5SpMnWmybSZLtNnhozIyMyYmTNLZs1smT1zZM7MlbkzT+bNfJmSf1GhKtSFptAWukJfGAqiIAtjYS4shbWwFfbCUTgLV+EuPIW38BVK4T/RtEuzVZSmRAAAAABJRU5ErkJggg==";

const claudeCodeFijas = (): ConvClaudeCode[] => {
  const ahora = Date.now();
  const hace = (min: number) => ahora - min * 60_000;
  const c = (sid: string, titulo: string, min: number, modelo: string | null, cwd: string, proyecto: string | null, extra: Partial<ConvClaudeCode> = {}): ConvClaudeCode => ({
    sid: `00000000-0000-4000-8000-${sid.padStart(12, "0")}`,
    titulo,
    ms: hace(min),
    modelo,
    cwd,
    proyecto,
    existe: true,
    ajena: false,
    ...extra,
  });
  const atlas = "/home/ana/atlas";
  return [
    c("1", "Migrar el webhook de pagos a la cola nueva", 25, "claude-opus-5-5", atlas, "atlas"),
    c("2", "Por qué fallan los tests de integración en CI", 60 * 3, "claude-sonnet-5-5", atlas, "atlas"),
    c("3", "Revisar el diseño de la pantalla de ajustes", 60 * 26, "claude-sonnet-5-5", atlas, "atlas"),
    c("4", "Renombrar las variables del parser", 60 * 24 * 3, "claude-haiku-5-5", atlas, "atlas"),
    c("9", "Agregar paginado a la lista de pedidos", 60 * 24 * 4, "claude-sonnet-5-5", atlas, "atlas"),
    c("10", "Ordenar los imports del módulo de cobros", 60 * 24 * 5, "claude-haiku-5-5", atlas, "atlas"),
    c("11", "Explicame cómo funciona el scheduler", 60 * 24 * 6, "claude-opus-5-5", atlas, "atlas"),
    c("12", "Bajar el tiempo de arranque de la app", 60 * 24 * 12, "claude-sonnet-5-5", atlas, "atlas"),
    c("13", "Escribir el changelog de la versión 2", 60 * 24 * 30, "claude-sonnet-5-5", atlas, "atlas"),
    c("5", "Preparar la presentación del viernes", 60 * 5, "claude-opus-5-5", "/home/ana", "general"),
    c("6", "Script para ordenar las fotos del viaje", 60 * 24 * 9, "claude-sonnet-5-5", "/home/ana/fotos", null),
    c("7", "Probar la receta de pan de masa madre", 60 * 24 * 20, "claude-haiku-5-5", "/home/ana/viejo", null, { existe: false }),
    c("8", "Cuenta del trabajo: revisar el contrato", 60 * 24 * 2, "claude-opus-5-5", "/home/ana/trabajo", null, { ajena: true }),
  ];
};

/** Los chats borrados del historial en esta sesión de muestra (las fixtures no tocan nada de verdad). */
const borradosFijos = new Set<string>();

/** El historial de muestra: los mismos chats que la maqueta (atlas, cauce, brote), con archivados y cerrados, de varias semanas. */
const historialFijo = (): ChatHistorial[] => {
  const ahora = Date.now();
  const dia = 86_400_000;
  const h = (n: number, titulo: string, d: number, modelo: string, como: "archivado" | "cerrado", proyecto: string): ChatHistorial => ({
    sid: `00000000-0000-4000-8000-${`h${n}`.padStart(12, "0")}`,
    titulo,
    ms: ahora - d * dia,
    cuando: ahora - d * dia,
    modelo,
    cwd: `/home/ana/${proyecto}`,
    proyecto,
    existe: true,
    ajena: false,
    como,
  });
  return [
    h(1, "ana-a3", 3, "claude-opus-5-5", "archivado", "atlas"),
    h(2, "ana-b1", 5, "claude-sonnet-5-5", "cerrado", "atlas"),
    h(3, "ana-9f", 7, "claude-opus-5-5", "cerrado", "atlas"),
    h(4, "cauce-e2", 7, "claude-sonnet-5-5", "archivado", "cauce"),
    h(5, "cauce-d7", 13, "claude-fable-5-2", "cerrado", "cauce"),
    h(6, "brote-a1", 22, "claude-haiku-5-5", "cerrado", "brote"),
    h(7, "brote-9c", 36, "claude-sonnet-5-5", "archivado", "brote"),
  ];
};

/** Los slash commands de una sesión inventada (con fixtures). */
const COMANDOS_FIJOS: ComandoClaude[] = [
  { nombre: "review", descripcion: "Review a pull request", args: null },
  { nombre: "init", descripcion: "Initialize a new CLAUDE.md file with codebase documentation", args: null },
  { nombre: "context", descripcion: "Visualize current context usage as a colored grid", args: null },
  { nombre: "cost", descripcion: "Show the total cost and duration of the current session", args: null },
  { nombre: "pr-comments", descripcion: "Get comments from a GitHub pull request", args: null },
  { nombre: "security-review", descripcion: "Complete a security review of the pending changes on the current branch", args: null },
  { nombre: "design", descripcion: "Open Claude Design access and settings", args: null },
  // Los de `agy` (con `agy: true`): una skill compartida con Claude (sin marca) y una sólo de Google.
  { nombre: "security-review", descripcion: "Complete a security review of the pending changes on the current branch", args: null, agy: true },
  { nombre: "review", descripcion: "Review a pull request", args: null, agy: true },
  { nombre: "brainstorm", descripcion: "Explore options with Gemini before deciding", args: null, agy: true },
];

/** `nombres.json` como llega del main, sin validar. */
function nombresDe(x: unknown): Nombres {
  const j = x as Partial<Nombres> | null;
  const mapa = (x: unknown) =>
    x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter((e): e is [string, string] => typeof e[1] === "string")) : {};
  return {
    titulos: mapa(j?.titulos),
    proyectos: mapa(j?.proyectos),
    fijadas: mapa(j?.fijadas),
    ocultos: Array.isArray(j?.ocultos) ? j.ocultos.filter((x): x is string => typeof x === "string") : [],
    anclados: Array.isArray(j?.anclados) ? j.anclados.filter((x): x is string => typeof x === "string") : [],
    orden: ordenDe(j?.orden),
  };
}

const fija: Fuente = {
  async subagentes() {
    return subagentesFijos();
  },
  alCambiarSubagentes(fn) {
    oyentesSubagentes.add(fn);
    return () => void oyentesSubagentes.delete(fn);
  },
  async subagenteInforme(sid, id) {
    const u = subagentesFijos()[sid]?.find((x) => x.id === id);
    return u?.resultado ? `${u.resultado}\n\nEl informe entero sigue acá: cada canal con el archivo donde se registra y el test que le falta.` : null;
  },
  async orquestadores() {
    return [];
  },
  alCambiarOrquestadores() {
    return () => {};
  },
  async compactando() {
    return compactandoFijo;
  },
  alCambiarCompactando(fn) {
    oyentesCompactando.add(fn);
    return () => void oyentesCompactando.delete(fn);
  },
  async salir(x) {
    return (await main?.salir(x)) ?? 0;
  },
  alPedirSalida() {
    return () => {};
  },
  textosBandeja() {},
  async maquinas() {
    return maquinasDeCaptura();
  },
  alCambiarMaquinas() {
    return () => {};
  },
  async reinicio() {
    return reinicioFijo;
  },
  alCambiarReinicio(fn) {
    oyentesReinicio.add(fn);
    return () => void oyentesReinicio.delete(fn);
  },
  pedirReinicio() {
    if (reinicioFijo.hay) ponerReinicioFijo({ ...reinicioFijo, pedido: true, tareas: 2, espera: ["ana-ab"] });
  },
  cancelarReinicio() {
    if (reinicioFijo.hay) ponerReinicioFijo({ ...reinicioFijo, pedido: false, tareas: 0, espera: [], colgado: false });
  },
  async pc() {
    return pcFija;
  },
  alCambiarPc(fn) {
    oyentesPc.add(fn);
    return () => void oyentesPc.delete(fn);
  },
  prenderPc() {
    if (pcFija?.estado === "apagada") {
      pcFija = { ...pcFija, estado: "prendiendo", error: null };
      oyentesPc.forEach((f) => f(pcFija));
    }
  },
  async avisoClaude() {
    return avisoFijo;
  },
  alCambiarAvisoClaude(fn) {
    oyentesAviso.add(fn);
    return () => void oyentesAviso.delete(fn);
  },
  descartarAvisoClaude() {
    avisoFijo = null;
    oyentesAviso.forEach((f) => f(null));
  },
  abrirChangelog() {},
  async actualizarClaude() {
    await new Promise((r) => setTimeout(r, 600));
    return { ok: true, version: avisoFijo?.ultima ?? "2.1.300", abiertos: 2 };
  },
  avisoAgy: sinAvisoCli,
  avisoCodex: sinAvisoCli,
  async avisoTrama() {
    return avisoTramaFijo;
  },
  alCambiarAvisoTrama(fn) {
    oyentesAvisoTrama.add(fn);
    return () => void oyentesAvisoTrama.delete(fn);
  },
  async buscarTrama() {
    return { ultima: avisoTramaFijo?.ultima ?? "0.2.0", nueva: avisoTramaFijo !== null };
  },
  descartarAvisoTrama() {
    avisoTramaFijo = null;
    oyentesAvisoTrama.forEach((f) => f(null));
  },
  abrirNotasTrama() {},
  async actualizarTrama(modo, clave = "") {
    const version = avisoTramaFijo?.ultima ?? "0.2.0";
    // Con fixtures, la captura `trama-clave` hace de celular: la pide, y «mal» es incorrecta.
    if (MODO.captura === "trama-clave" && (!clave || clave === "mal")) return { ok: false, error: t(clave ? "main.claveMal" : "main.claveFalta"), abiertos: 0, falta: "clave" };
    ponerActTrama(modo === "esperar" && ocupacionTramaFija.lideres + ocupacionTramaFija.workers > 0 ? { fase: "esperando", version } : { fase: "instalando", version });
    if (modo === "ya" || actTramaFija.fase === "instalando") setTimeout(() => ponerActTrama({ fase: "hecho", version }), 900);
    return { ok: true, version, abiertos: 0 };
  },
  cancelarEsperaTrama() {
    ponerActTrama({ fase: "nada" });
  },
  limpiarTrama() {
    ponerActTrama({ fase: "nada" });
  },
  async estadoActTrama() {
    return actTramaFija;
  },
  alCambiarActTrama(fn) {
    oyentesActTrama.add(fn);
    return () => void oyentesActTrama.delete(fn);
  },
  async saludEventos() {
    return saludFija();
  },
  async ocupacionTrama() {
    return ocupacionTramaFija;
  },
  async equipoTrama() {
    return { so: "linux", tipo: "pc" as const, version: "0.1.0", puede: true };
  },
  reiniciarVentana() {},
  // Las capturas (`HILOS_VARIANTE=volver|volver-aviso`) fingen una anterior guardada y el aviso de que se volvió sola.
  async historialSudo() {
    return MODO.captura === "ajustes-sudo" ? historialSudoDeMuestra(Date.now(), MODO.variante) : null;
  },
  async versionAnterior() {
    return { version: (MODO.variante ?? "").startsWith("volver") ? "0.2.25" : null };
  },
  async volverAVersionAnterior() {
    return { ok: true as const };
  },
  async avisoVuelta() {
    return MODO.variante === "volver-aviso" ? { de: "0.2.26", a: "0.2.25", motivo: "cierres" as const } : null;
  },
  async avisoPath() {
    return MODO.variante === "path-aviso" ? { linea: 'export PATH="$HOME/.local/bin:$PATH"', archivo: "~/.bashrc" } : null;
  },
  // Con fixtures sólo sale en la captura `setup` (las demás quedan como estaban).
  async faltasSetup() {
    return MODO.captura === "setup" || MODO.captura === "setup-abierto" ? SETUP_FIJO : [];
  },
  descartarSetup() {},
  // Con fixtures: Claude conectado, Gemini sin conectar (la captura `cuentas` de Ajustes).
  async cuentas() {
    // La bienvenida de una máquina recién instalada (HILOS_VARIANTE=proveedores-sin).
    if (MODO.variante === "proveedores-sin") {
      const falta = { instalado: false, logueado: false, cuenta: null, error: null };
      return { claude: falta, agy: falta, codex: falta, grok: falta };
    }
    return {
      claude: { instalado: true, logueado: true, cuenta: "ana@ejemplo.org", error: null },
      agy: MODO.variante === "cuentas-error" ? { instalado: true, logueado: false, cuenta: null, error: "sin conexión con el servicio de Google" } : { instalado: true, logueado: (MODO.variante ?? "").startsWith("cupos") || (MODO.captura === "lider-plan" && !!MODO.variante) || (MODO.captura === "lider-revision-vivo" || MODO.captura === "lider-revision-chat"), cuenta: null, error: null },
      // Codex sin instalar: la tarjeta ChatGPT de Plan y cupos explica cómo conectarlo.
      codex: { instalado: false, logueado: false, cuenta: null, error: null },
      grok: grokFijo.cuenta(),
    };
  },
  loginGrok: async () => grokFijo.login,
  conectarGrok: async () => grokFijo.pasar({ ...GROK_CODIGO }),
  cancelarGrok: async () => grokFijo.pasar({ ...GROK_CODIGO, fase: "cancelado", url: null, codigo: null, vence: null }),
  async salirGrok() {
    grokFijo.salio = true;
    return { ok: true };
  },
  alCambiarGrok: () => () => {},
  ...cuentasFijas(),
  alCambiarAvisoAgy: () => () => {},
  descartarAvisoAgy() {},
  async actualizarAgy() {
    return { ok: true, version: "1.4.3", abiertos: 0 };
  },
  alCambiarAvisoCodex: () => () => {},
  descartarAvisoCodex() {},
  async actualizarCodex() {
    return { ok: true, version: "0.177.3", abiertos: 0 };
  },
  async reiniciarLideres() {
    return { reiniciados: 2, ocupados: 0 };
  },
  async hilosGuardados() {
    return null;
  },
  async hilos() {
    // Las pruebas del mapa ponen y cambian sus workers (scripts/prueba-flujo.mjs).
    const puestos = (globalThis as { __hilosPrueba?: Hilo[] }).__hilosPrueba;
    if (puestos) return { version: 1, hilos: puestos };
    if (MODO.captura === "dormias") return { version: 1, hilos: [] };
    const r = hilosDeCaptura();
    return DOS_MAQUINAS ? { ...r, hilos: hilosEnDos(r.hilos, lideresBase().lideres) } : r;
  },
  alCambiarHilos(fn) {
    addEventListener("hilos-prueba", fn);
    return () => removeEventListener("hilos-prueba", fn);
  },
  async lideres() {
    return lideresFijos();
  },
  alCambiarLideres(fn) {
    oyentesLideres.add(fn);
    return () => void oyentesLideres.delete(fn);
  },
  alEvento() {
    return () => {};
  },
  alEventoPa(fn) {
    // Capturas: lo que `pa` dijo antes de que la lista (~11 s) lo trajera. Las horas son de la hora de ahora (quieta en las comparadas).
    const ahora = Math.floor(Date.now() / 1000);
    if (MODO.captura === "arrancando") setTimeout(() => fn([{ tipo: "inicio", ...ARRANCANDO, ts: ahora - 4 }]), 0);
    if (MODO.captura === "frenado") setTimeout(() => fn([{ tipo: "parar", ...FRENADO, ts: ahora - 95 }]), 0);
    return () => {};
  },
  async conversacion(h, antes) {
    // La captura `leyendo`: la lectura del transcript no termina nunca, para ver lo que se muestra mientras dura.
    if (MODO.captura === "leyendo") return new Promise<RespuestaHilo>(() => {});
    // Recién lanzado: todavía no hay transcript que leer.
    if (h.id === ARRANCANDO.id || h.id === EN_COLA.id) return { version: 1, id: h.id, proyecto: h.proyecto, transcript: null, total: 0, desde: 0, hasta: 0, mensajes: [], usage: null, modelo: null };
    const resp = MODO.captura === "sistema" ? conversacionSistema(h) : conversacion(h, antes, 50, MODO.captura === "herramientas-resultados");
    if (MODO.captura === "chat-rutas" && resp.mensajes.length > 0) {
      const ult = resp.mensajes.length - 1;
      const textoRutas = "Dejé los bocetos en \`~/Proyectos/trama/maquetas/taller\` y armé el prototipo en /home/ana/proyectos/trama/maquetas/taller/e-taller.html para revisar.";
      return { ...resp, mensajes: resp.mensajes.map((m, i) => (i === ult && m.rol === "assistant" ? { ...m, texto: textoRutas } : m)) };
    }
    if ((MODO.captura === "chat-archivos" || MODO.captura?.startsWith("visor-imagen")) && resp.mensajes.length > 0) {
      const ult = resp.mensajes.length - 1;
      // El visor se mira con cinco imágenes en el chat (el «N de M» y las flechas); `chat-archivos`, con las tres de siempre.
      const textoArchivos = MODO.captura?.startsWith("visor-imagen")
        ? "La tarjeta ya tiene al nene en el centro, en `~/Imágenes/invitacion-juan-manuel-7.jpg` (para WhatsApp) y `~/Imágenes/invitacion-juan-manuel.png`. El recorte solo está en `~/Imágenes/juan-manuel-recorte.png`; probé el fondo en `~/Imágenes/luna-ciudad.png` y la letra en `~/Imágenes/letra-prueba.png`."
        : "La tarjeta ya tiene al nene en el centro, en `~/Imágenes/invitacion-juan-manuel-7.jpg` (para WhatsApp) y `~/Imágenes/invitacion-juan-manuel-7.png`. El recorte solo está en `~/Imágenes/juan-manuel-recorte.png`.";
      return { ...resp, mensajes: resp.mensajes.map((m, i) => (i === ult && m.rol === "assistant" ? { ...m, texto: textoArchivos } : m)) };
    }
    return resp;
  },
  async parar() {
    await espera(300);
  },
  async iconos() {
    // `calientes` con `letras`: los proyectos sin logo, con las dos letras en el círculo.
    if (MODO.boceto) return ICONOS_BOCETO;
    return MODO.real ? ICONOS_REAL : MODO.captura === "calientes" && MODO.variante === "letras" ? {} : ICONOS;
  },
  async titulos() {
    return MODO.real ? {} : TITULOS;
  },
  async cerrar(h) {
    await espera(350);
    if (fallaCerrar) throw new Error(comoSettle(h) === "integrar" ? "red tests: 2 fail in the integration" : "pa --archivar failed");
  },
  async uso() {
    return usoFixture();
  },
  alCambiarUso() {
    return () => {};
  },
  async releerUso() {
    return usoFixture();
  },
  async planDia() {
    return planDiaFijo;
  },
  async fijarPlanDia(modo, hasta) {
    planDiaFijo = { ...planDiaFijo, modo, vence: venceFijo(modo, hasta) };
    return planDiaFijo;
  },
  async presenciaTocar() {
    return { desde: null };
  },
  async leidos() {
    return leidosFijos;
  },
  marcarLeido(id, ts) {
    leidosFijos[id] = ts;
  },
  async nombres() {
    return nombresFijos;
  },
  guardarTitulo(id, titulo) {
    const t = titulo.replace(/\s+/g, " ").trim();
    if (t) nombresFijos.titulos[id] = t;
    else delete nombresFijos.titulos[id];
  },
  guardarProyecto(sid, slug) {
    delete nombresFijos.fijadas?.[sid];
    if (slug) nombresFijos.proyectos[sid] = slug;
    else delete nombresFijos.proyectos[sid];
  },
  guardarFijada(sid, slug) {
    if (!nombresFijos.proyectos[sid]) (nombresFijos.fijadas ??= {})[sid] = slug;
  },
  guardarOculto(slug, si) {
    nombresFijos.ocultos = nombresFijos.ocultos.filter((x) => x !== slug).concat(si ? [slug] : []);
  },
  guardarAnclado(sid, si) {
    nombresFijos.anclados = nombresFijos.anclados.filter((x) => x !== sid).concat(si ? [sid] : []);
  },
  guardarOrden(orden) {
    nombresFijos.orden = orden;
  },
  alCambiarNombres() {
    return () => {};
  },
  alCambiarOrden() {
    return () => {};
  },
  async carpetas() {
    if (MODO.real) return PROYECTOS_REAL;
    if (MODO.boceto) return PROYECTOS_BOCETO;
    // Los de los hilos y otros del registry inventado: la lista de "Mover a proyecto…" larga, con su buscador.
    const otros = ["boceto", "campo", "delta", "ensayo", "faro", "grano", "huerta", "isla"];
    return [...new Set([...HILOS.hilos.map((h) => h.proyecto), ...otros])].sort();
  },
  async slugsPorNombre() {
    if (MODO.real) return Object.fromEntries(PROYECTOS_REAL.map((p) => [p, p]));
    return Object.fromEntries(HILOS.hilos.filter((h) => h.proyecto !== GENERAL).map((h) => [h.proyecto, h.proyecto]));
  },
  async effortsPorModelo() {
    return effortsFijos;
  },
  guardarEffort(modelo, effort) {
    effortsFijos[modelo] = effort;
  },
  async cacheVencida() {
    return cacheFija;
  },
  guardarCacheVencida(v) {
    cacheFija = v;
  },
  guardarIdioma() {},
  guardarApariencia() {},
  guardarTiernos() {},
  guardarAvisarEspera() {},
  async datosApagado() {
    return datosApagadoFijo;
  },
  async marcarDatosApagado(proveedor, si) {
    const { [proveedor]: _, ...resto } = datosApagadoFijo;
    return (datosApagadoFijo = si ? { ...resto, [proveedor]: new Date().toLocaleDateString("sv") } : resto);
  },
  async sinContestar() {
    return sinContestarFijo;
  },
  async guardarSinContestar(c) {
    return (sinContestarFijo = configSinContestar(sinContestarFijo, c));
  },
  guardarVidrio() {},
  guardarAvisarWorkers() {},
  guardarTerminalAgentes() {},
  guardarAvisoLider() {},
  alAvisoWorker(fn) {
    // Captura `avisos-muerte`: workers que mueren al abrir (uno, o tres con `varias`) para ver el cartelito.
    if (MODO.captura !== "avisos-muerte") return () => {};
    const n = MODO.variante === "varias" ? 3 : 1;
    const t0 = Date.now();
    const id = setTimeout(() => {
      for (let i = 0; i < n; i++) fn({ tipo: "falla", clave: `fx${i}:falla`, id: `fx${i}`, proyecto: "trama", tarea: ["Pulir la barra lateral", "Probar el instalador", "Revisar los avisos"][i]!, modelo: "sonnet", jefe_id: null, jefe: null, motivo: "", ts: t0 + 400 });
    }, 400);
    return () => clearTimeout(id);
  },
  async relanzarWorker() {},
  async seguirConWorker() {},
  guardarConsumo() {},
  async bienvenidaPendiente() {
    return false;
  },
  guardarBienvenida() {},
  async guias() {
    return guiasLocal();
  },
  async novedades(id?: string) {
    return novedadesFijas(id);
  },
  cerrarNovedades() {},
  async guardarGuias(op) {
    return guiasLocal(op);
  },
  async consumoMirar(pedido) {
    return consumoFijo(pedido);
  },
  consumoSoltar() {},
  async consumoDisponible() {
    return true;
  },
  alCambiarConsumo() {
    return () => {};
  },
  async pasosMirar(id) {
    // Sólo las capturas de la vista de worker traen pasos; las demás ven la conversación de siempre.
    if (MODO.captura === "worker-vista") return pasosFijos(id, false, MODO.variante === "largo");
    if (MODO.captura === "worker-vista-vivo") return pasosFijos(id, true);
    if (MODO.captura === "worker-vista-hilo") return pasosHiloFijos(id, (MODO.variante ?? "trabajando") as VarianteHilo);
    if (MODO.captura === "worker-vista-rutas") return pasosRutasFijos(id);
    if (MODO.captura === "subagente-vista" && id.startsWith("sub:")) return pasosSubFijos(id, MODO.variante !== "terminado");
    return vistaDe({ id, hay: false });
  },
  async pasosAdelantar() {
    return null;
  },
  pasosSoltar() {},
  alCambiarPasos() {
    return () => {};
  },
  async liderNuevo(x) {
    await espera(150);
    const sid = `00000000-0000-4000-8000-${String(++creados).padStart(12, "0")}`;
    charlas.set(sid, []);
    responderFijo(sid, x.texto, x.modelo, x.imagenes);
    return sid;
  },
  async liderMandar(sid, x) {
    if (fallaLanzar) throw new Error("claude: could not resume the session");
    responderFijo(sid, x.texto, x.modelo, x.imagenes);
    return null;
  },
  async liderMandarYa(sid, x) {
    // Fixtures: el líder de muestra no tiene un turno real al que entrarle; el mensaje se contesta como cualquier otro.
    responderFijo(sid, x.texto, x.modelo, x.imagenes);
  },
  async liderRebobinar(sid, uuid, x) {
    // Fixtures: la conversación se recorta en el mensaje y sigue con lo nuevo.
    const lista = charlas.get(sid);
    const k = lista?.findIndex((_, i) => uuidFijo(sid, i) === uuid) ?? -1;
    if (lista && k >= 0) lista.length = k + 1;
    responderFijo(sid, x.texto, x.modelo, x.imagenes);
    return null;
  },
  async liderRamificar(sid, uuid) {
    const nuevo = `00000000-0000-4000-8000-${String(++creados).padStart(12, "0")}`;
    const lista = charlas.get(sid) ?? [];
    const k = lista.findIndex((_, i) => uuidFijo(sid, i) === uuid);
    charlas.set(nuevo, lista.slice(0, k + 1));
    return nuevo;
  },
  async liderPuntos(sid) {
    if (MODO.captura !== "lider-puntos") return [];
    // Captura: el primer turno de la charla tocó tres archivos.
    const lista = charlas.get(sid) ?? charlaLider(sid);
    const desde = Date.parse(lista.find((m) => m.rol === "user")?.ts ?? "");
    // Termina justo antes del segundo pedido: ése es otro turno, sin punto.
    const hasta = Date.parse(lista.filter((m) => m.rol === "user")[1]?.ts ?? "") - 10_000;
    if (!Number.isFinite(desde) || !Number.isFinite(hasta)) return [];
    return [
      {
        id: "fixture",
        ts: desde - 1000,
        fin: hasta,
        terminado: true,
        archivos: [
          { ruta: "src/indice/migra.ts", estado: "M", mas: 6, menos: 2 },
          { ruta: "tests/indice-migra.test.ts", estado: "A", mas: 18, menos: 0 },
          { ruta: "docs/viejo.md", estado: "D", mas: 0, menos: 7 },
        ],
      },
    ];
  },
  async liderPuntoDif() {
    return {
      texto: "diff --git a/src/indice/migra.ts b/src/indice/migra.ts\n--- a/src/indice/migra.ts\n+++ b/src/indice/migra.ts\n@@ -12,6 +12,10 @@ export function migrar(db: Base) {\n   const filas = db.leer(\"indice\");\n-  for (const f of filas) {\n-    db.escribir(f.id, f.valor);\n+  for (const f of filas) {\n+    if (f.valor == null) continue;\n+    db.escribir(f.id, f.valor);\n+    contador++;\n+    registro.push(f.id);\n   }\n+  return contador;\n }\n",
      cortado: false,
    };
  },
  async liderPuntoVolver() {
    return { restaurados: 0, borrados: 0 };
  },
  async liderRevisores(ids) {
    return ids;
  },
  async liderRevisarPlan(sid, id, x) {
    // Fixtures: una revisión que arranca (la real corre en el main y avisa por el evento `revision`).
    const e = revisionFija(sid, id, x.modelo, x.nombre);
    emitir(sid, { tipo: "revision", estado: e });
    return e;
  },
  async liderRevisionDe(sid) {
    return MODO.captura === "lider-revision-vivo" || MODO.captura === "lider-revision-chat" ? revisionFija(sid, "f-plan", "claude-fable-5-2", "Fable 5.2") : null;
  },
  async liderRevisionCancelar() {
    return true;
  },
  async liderRevisionReintentar() {
    return null;
  },
  async liderRevisionDescartar() {},
  async liderDebatirPlan() {
    throw new Error("sin debate en las fixtures");
  },
  async debateDe(sid) {
    return debateFijo(sid);
  },
  async debateResponder() {
    return false;
  },
  async debateCortar() {},
  async debateCancelar() {},
  async debateDescartar() {},
  alDebate() {
    return () => {};
  },
  async liderCierres() {
    return [];
  },
  async ponerRetomarCierre() {},
  alCierreLider() {
    return () => {};
  },
  async liderSeguirCon(sid) {
    // Fixtures: un líder nuevo con lo hablado hasta ahora (el resumen de verdad lo arma el main).
    const nuevo = `00000000-0000-4000-8000-${String(++creados).padStart(12, "0")}`;
    charlas.set(nuevo, [...(charlas.get(sid) ?? [])]);
    return nuevo;
  },
  async liderArchivo(nombre, datos, _maquina, control) {
    // Las pruebas de ventana frenan la subida para verla (scripts/prueba-enviar-ya.mjs).
    await (globalThis as { tramaSubidaDePrueba?: (bytes: number, control?: Control) => Promise<void> }).tramaSubidaDePrueba?.(datos.byteLength, control);
    return `/tmp/trama-adjuntos/${nombre}`;
  },
  async liderFrenarTarea() {},
  async liderParar(sid) {
    // `lider-trabajando` con `HILOS_VARIANTE=parado`: el Parar de la caja hace lo mismo que con `claude` de verdad.
    if (MODO.captura !== "lider-trabajando" || MODO.variante !== "parado") return;
    emitir(sid, { tipo: "fin", error: "interrumpido", ttl: null });
    emitir(sid, { tipo: "estado", ocupado: false, vivo: true });
  },
  async dictar(datos) {
    const falso = (globalThis as { __dictarFalso?: (d: Uint8Array) => Promise<string> }).__dictarFalso;
    if (falso) return falso(datos);
    return "texto dictado de muestra";
  },
  async dictadoModelos() {
    return dictadoFijo;
  },
  async elegirDictadoModelo(id) {
    dictadoFijo = { ...dictadoFijo, elegido: id };
    return dictadoFijo;
  },
  async locales() {
    return localesFalsos();
  },
  async detectarLocales() {
    return deteccionLocalesFalsa();
  },
  async prenderLocal(unit) {
    // Nunca arranca nada: marca la unit de muestra como prendida (y apaga las otras, que comparten el puerto).
    for (const u of unitsFalsas.keys()) unitsFalsas.set(u, false);
    unitsFalsas.set(unit, true);
    return { ok: true };
  },
  async apagarLocal(unit) {
    unitsFalsas.set(unit, false);
    return { ok: true };
  },
  async guardarLocal(id, ctx, opciones) {
    localesFalsos(id, ctx, opciones);
    return localesFalsos();
  },
  async probarLocal(id, ctx, opciones) {
    // Nunca carga nada: dice que entra si cabe en la cuenta de las fixtures (con las opciones pedidas).
    const l = localesFalsos().modelos.find((m) => m.id === id);
    const est = l?.gpu && opciones ? estimar(l.gpu, l.cuenta, undefined, opciones, l.ram) : l?.est;
    const entra = !!est && ctx <= est.maxCtx;
    if (entra) localesFalsos(id, ctx, opciones);
    return entra
      ? { ok: true, nCtx: ctx, usadoMiB: 22400, total: 24576, error: null }
      : { ok: false, nCtx: null, usadoMiB: null, total: null, error: "\u0001i18n:main.localNoCargo\u0001{\"motivo\":\"out of memory\"}\u0001" };
  },
  async vram() {
    return vramFalsa();
  },
  async liberarVram(id) {
    // Nunca libera nada de verdad: quita al servicio de la lista de muestra.
    return vramLiberarFalso(id);
  },
  async liderModo(sid, modo) {
    emitir(sid, { tipo: "modo", modo });
  },
  async liderCuenta() {},
  async liderLimpio(sid) {
    if (MODO.variante === "error") throw new Error(t("main.limpioFondo"));
    return sid;
  },
  async liderLimpioNo() {},
  async liderAusencia() {},
  async liderExtras() {
    // `rechazo-motor`: el motor no lo acepta (scripts/prueba-modos-logo.mjs).
    return MODO.variante === "rechazo-motor" ? { ok: false, motivo: "Ultracode is not available" } : { ok: true };
  },
  async liderPermiso(sid, id, ok) {
    if (MODO.captura === "dormias") dormiasContestadas.add(sid);
    emitir(sid, { tipo: "permisoFuera", id });
    if (id === "f-preguntas" || id === "f-preguntas-b") emitir(sid, { tipo: "estado", ocupado: false, vivo: true });
    if (ok && id === "f-plan") emitir(sid, { tipo: "modo", modo: "bypassPermissions" });
  },
  async liderFoto(sid) {
    const hace = GESTOS ? HACE_GESTOS[sid] : undefined;
    return hace ? { ocupado: true, desde: Math.floor(Date.now() / 1000) - 40, hace, trabajo: [] } : null;
  },
  async liderPendientes(sid) {
    if (MODO.captura === "dormias") return dormiasContestadas.has(sid) ? [] : pendientesDormias(sid, MODO.variante);
    if (MODO.captura === "lista-celular") return pendientesCelular(sid);
    if (MODO.boceto) return sid === CHAT_BOCETO ? [{ tipo: "permiso" as const, id: "f-boceto", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: PREGUNTA_BOCETO, tool_use_id: "toolu_b1" }] : [];
    // Captura `mision`: el líder tiene una pregunta abierta en su chat («Tu turno»); con `vacio`, nada.
    // En la real la pregunta es del tablero, no del chat.
    if (MODO.captura === "mision" && !MODO.real && MODO.variante !== "vacio" && MODO.variante !== "quieto")
      return [{ tipo: "permiso" as const, id: "f-mision", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: PREGUNTAS_FIJAS, tool_use_id: "toolu_m1" }];
    return abiertosFijos.get(sid) ?? [];
  },
  async liderComandos() {
    return COMANDOS_FIJOS;
  },
  async liderEstilos() {
    return { actual: "default", lista: ["default", "Explanatory", "Learning", "Concise"] };
  },
  async liderEstilo(sid, estilo) {
    emitir(sid, { tipo: "estilos", actual: estilo, lista: null });
    return "vivo" as const;
  },
  async umbralContexto() {
    return { autoCompact: 200_000, limpio: MODO.captura === "lider-limpio" };
  },
  async liderCerrar(sid) {
    paginasLider.olvidar(sid);
  },
  async claudeCodeListar() {
    return MODO.real ? [] : claudeCodeFijas();
  },
  async historialChats() {
    return MODO.real ? [] : (CON_LISTA_A ? historialListaA() : MODO.captura === "lista-celular" && FRIA ? historialFrio() : historialFijo()).filter((c) => !borradosFijos.has(c.sid));
  },
  async historialBorrar(sid) {
    if (/en-curso/.test(sid)) return { ok: false, motivo: "enCurso" };
    borradosFijos.add(sid);
    paginasLider.olvidar(sid);
    return { ok: true };
  },
  // Muestras: toda ruta existe menos las que dicen "falta" (para ver el "Imagen no disponible").
  async imagenLocal(ruta) {
    // `lider-preguntas` con `fotos-N-lentas`: tardan en llegar, para ver que el lugar reservado no salta.
    if (MODO.captura === "lider-preguntas" && MODO.variante?.endsWith("-lentas")) await new Promise((r) => setTimeout(r, 2500));
    // Una prueba puede poner fotos de verdad en esas rutas (scripts/prueba-pregunta-fotos.mjs).
    const puesta = (globalThis as { __fotosPrueba?: Record<string, { tipo: string; datos: string }> }).__fotosPrueba?.[ruta];
    return /falta/i.test(ruta) ? null : (puesta ?? fotoFija(ruta) ?? { tipo: "image/png", datos: IMAGEN_MUESTRA });
  },
  // Muestras: la salida de la primera tarea de fondo ya trae renglones; la segunda todavía no escribió nada (variante `fondo`).
  // Las pruebas ponen su worker falso en `__workerVivo` (scripts/prueba-escena-trabaja.mjs).
  async workerVivo(x) {
    return (globalThis as { __workerVivo?: (x: unknown) => unknown }).__workerVivo?.(x) ?? null;
  },
  async tareaSalida(ruta) {
    return /b2\.output$/.test(ruta) ? null : { texto: SALIDA_TAREA_MUESTRA, recortado: true };
  },
  // Muestras: por tipo; las que dicen "falta" no están (el "Archivo ya no disponible").
  async archivoVisto(ruta) {
    if (/falta/i.test(ruta)) return null;
    const { tipo, mime } = tipoDeArchivo(ruta);
    if (tipo === "imagen") {
      if (typeof document !== "undefined") {
        const f = fotoFija(ruta);
        if (f) return { tipo, mime: f.tipo, datos: f.datos };
        const recorte = /recorte/i.test(ruta);
        const alta = MODO.captura === "visor-imagen-alta" && !recorte;
        const img = alta ? imagenFija(800, 3000, 210) : imagenFija(recorte ? 640 : 900, recorte ? 480 : 600, recorte ? 35 : 210);
        return { tipo, mime: img.tipo, datos: img.datos };
      }
      return { tipo, mime: "image/png", datos: IMAGEN_MUESTRA };
    }
    if (tipo === "texto" || tipo === "markdown") return { tipo, texto: tipo === "markdown" ? "# Notas\n\nUn **resumen** de lo hecho:\n\n- primero\n- segundo\n" : "export function usarCuenta() {\n  return 1;\n}\n", recortado: false };
    return tipo === "otro" ? null : { tipo, mime, datos: tipo === "pdf" ? PDF_MUESTRA : "AAAA" };
  },
  async archivoExisten(rutas) {
    // Muestras: existe todo lo que no dice "falta" ni "no-esta"; lo que lleva extensión es archivo.
    return rutas.map((r) => (/falta|no-esta/.test(r) ? null : /\.[A-Za-z0-9]{1,8}$/.test(r) ? "archivo" : "carpeta"));
  },
  async medioMotivo(ruta) {
    return /falta|no-esta/.test(ruta) ? "falta" : null;
  },
  async archivoAbrir() {
    return true;
  },
  async archivoGuardarComo() {
    return "guardado";
  },
  async carpetaAbrir(ruta) {
    return !ruta.includes("no-esta");
  },
  async capturaVentana() {
    return null;
  },
  async reporteAnonimo() {
    return MODO.variante !== "reporte-github";
  },
  async enviarReporte() {
    await new Promise((r) => setTimeout(r, 400));
    return MODO.variante === "reporte-falla" ? { ok: false, error: "No hay conexión a internet." } : { ok: true };
  },
  async armarReporte() {
    await new Promise((r) => setTimeout(r, 400));
    return MODO.variante === "reporte-falla" ? { ok: false, error: "EACCES: permission denied" } : { ok: true, carpeta: "/home/ana/Descargas/trama-reporte-20261114-2310", url: "https://github.com/duenio/trama/issues/new" };
  },
  async liderRetomar(sid, x) {
    // `HILOS_VARIANTE=no`: la conversación ya no está en disco.
    if (MODO.variante === "no") return { ok: false, motivo: "sinSesion" };
    retomados.set(sid, x.modelo);
    const r = lideresFijos();
    oyentesLideres.forEach((f) => f(r));
    return { ok: true };
  },
  async liderConversacion(sid, antes, opts) {
    if (MODO.captura === "leyendo") return new Promise<RespuestaHilo>(() => {});
    if (MODO.variante === "rayitas-3000") return paginaLenta(sid, antes, opts, (i) => uuidFijo(sid, i));
    if (TARDA_MS) await new Promise((r) => setTimeout(r, TARDA_MS));
    const c = charla(sid);
    const hasta = Math.min(c.length, antes ?? c.length);
    // La conversación larga llega entera: lo que se mide es pintarla, no paginarla.
    const desde = Math.max(0, hasta - (MODO.variante === "larga" && MODO.captura === "lider-formato" ? c.length : 50));
    return {
      version: 1,
      id: sid,
      proyecto: "",
      transcript: "/inventado.jsonl",
      total: c.length,
      desde,
      hasta,
      mensajes: conPerdida(c.slice(desde, hasta)).map((x) => (x.compacto ? x : { ...x, uuid: uuidFijo(sid, x.i), ...(x.i > 0 ? { previo: uuidFijo(sid, x.i - 1) } : {}) })),
      usage: usoFijo(sid),
      modelo: null,
      compactaciones: MODO.captura === "contexto-abierto" ? 2 : MODO.captura === "lider-limpio" && MODO.variante !== "nuevo" ? 9 : 0,
    };
  },
  async liderMarcas(_sid, antes, cola) {
    return MODO.variante === "rayitas-3000" ? marcasLentas(antes, !!cola) : null;
  },
  async liderImagenes(sid) {
    return { version: 1, id: sid, imagenes: [] };
  },
  async liderConteo() {
    return null;
  },
  liderMirar() {},
  async registroDelChat() {
    return MODO.captura === "lider-registro" ? renglonesDeCaptura() : [];
  },
  alRegistro() {
    return () => {};
  },
  liderVisto() {},
  esperaEstado() {},
  esperaNotificar() {},
  alAbrirEspera() {
    return () => {};
  },
  async liderTraer(sid, x) {
    // `HILOS_VARIANTE=trabajando`: está a mitad de algo y hay que confirmar el corte.
    if (MODO.variante === "trabajando" && !x.cortar) return { ok: false, motivo: "trabajando" };
    traidos.add(sid);
    const r = lideresFijos();
    oyentesLideres.forEach((f) => f(r));
    return { ok: true };
  },
  async liderIr() {
    return true;
  },
  // `HILOS_VARIANTE=sin-ventana`: no se la pudo ubicar, no hay botón.
  async liderUbicable() {
    return MODO.variante !== "sin-ventana";
  },
  async liderEncolar(sid, x) {
    colaFija().encolar(sid, x);
  },
  liderColaSeleccion(sid, modelo, effort) {
    colaFija().elegir(sid, { modelo, effort });
  },
  async liderColaQuitar(sid, id) {
    colaFija().quitar(sid, id);
  },
  async liderColaEditar(sid, id, texto, sinImagenes) {
    if (!colaFija().editar(sid, id, texto, sinImagenes)) throw new Error(t("main.colaYaSalio"));
  },
  liderColaOrden(sid, ids) {
    colaFija().ordenar(sid, ids);
  },
  liderColaRetener(sid, si) {
    colaFija().retener(sid, si);
  },
  liderColaYa(sid, cortar) {
    void colaFija().ya(sid, cortar);
  },
  async liderColas() {
    return colaDeEscena ? [colaDeEscena] : colaFija().todas();
  },
  // Sin motor (fixtures, capturas, navegador de prueba): lo programado vive en memoria y no sale solo.
  async programados() {
    return fijosProgramados();
  },
  async programar(x) {
    const e = fijosProgramados();
    const mensajes = [...e.mensajes, { ...x, id: e.mensajes.reduce((n, m) => Math.max(n, m.id), 0) + 1, creado: Date.now() }].sort((a, b) => a.cuando - b.cuando);
    ponerProgramados({ mensajes, pospuestos: e.pospuestos });
  },
  async programadoQuitar(id) {
    const e = fijosProgramados();
    ponerProgramados({ mensajes: e.mensajes.filter((m) => m.id !== id), pospuestos: e.pospuestos });
  },
  async programadoReprogramar(id, cuando) {
    const e = fijosProgramados();
    ponerProgramados({ mensajes: e.mensajes.map(({ error: _, ...m }) => (m.id === id ? { ...m, cuando } : m)), pospuestos: e.pospuestos });
  },
  async posponerLider(sid, hasta, nombre) {
    const e = fijosProgramados();
    ponerProgramados({ mensajes: e.mensajes, pospuestos: [...e.pospuestos.filter((p) => p.sid !== sid), { sid, hasta, desde: Date.now(), ...(nombre ? { nombre } : {}) }] });
  },
  async despertarLider(sid) {
    const e = fijosProgramados();
    ponerProgramados({ mensajes: e.mensajes, pospuestos: e.pospuestos.filter((p) => p.sid !== sid) });
  },
  alProgramados(fn) {
    oyentesProgramados.add(fn);
    return () => void oyentesProgramados.delete(fn);
  },
  alColaLider(fn) {
    oyentesCola.add(fn);
    return () => void oyentesCola.delete(fn);
  },
  alEventoLider(fn) {
    oyentesLider.add(fn);
    for (const [sid, e] of escenaEmitida) fn(sid, e);
    return () => void oyentesLider.delete(fn);
  },
  alTranscript() {
    return () => {};
  },
};

// --- Con `pa` ------------------------------------------------------------------

/** La última corrida aceptada y, por id, la fila que se le dio a la UI con su JSON. */
let ultima: Lectura | null = null;
let respuesta: RespuestaHilos | null = null;
let filas = new Map<string, { json: string; h: Hilo }>();

/** `pa --hilos` trae la tarea casi siempre (del transcript); la de las pocas corridas que no, no se adivina. */

/**
 * Lo que vino del main, como respuesta para la UI. Las filas que no cambiaron
 * conservan su objeto: `Fila` es `memo` y no vuelve a renderizar.
 */
function armar(datos: unknown): RespuestaHilos {
  const d = datos as { version?: unknown; hilos?: unknown };
  if (typeof d?.version !== "number") throw new Error(t("error.sinVersion"));
  if (!Array.isArray(d.hilos)) return { version: d.version, hilos: [] };
  const nuevas = new Map<string, { json: string; h: Hilo }>();
  const hilos = (d.hilos as Hilo[]).map((h) => {
    const json = JSON.stringify(h);
    const viejo = filas.get(h.id);
    const f = viejo && viejo.json === json ? viejo : { json, h: h.tarea ? h : { ...h, tarea: "" } };
    nuevas.set(h.id, f);
    return f.h;
  });
  filas = nuevas;
  return { version: d.version, hilos };
}

/** El número de la lectura entera a la que corresponden `filas` (más las diferencias aplicadas): una diferencia cierra si parte de ahí. */
let baseN: number | null = null;

/** La fila de un hilo que llegó: con `tarea` siempre y su JSON para compararla en la próxima lista entera. */
const filaDe = (h: Hilo) => ({ json: JSON.stringify(h), h: h.tarea ? h : { ...h, tarea: "" } });

/** La primera lectura de la lista, mientras no llegó. */
let leyendo: Promise<Lectura> | null = null;
/** Cuánto espera una diferencia a esa lectura: si quedó colgada (el celular cambió de red), se pide la entera aparte. */
const ESPERA_PRIMERA_MS = 3000;

/** Se queda con la lectura si es más nueva que la que había. */
function aceptar(l: Lectura): boolean {
  if (ultima && l.n <= ultima.n) return false;
  // Si `armar` tira (versión desconocida, JSON raro), no queda aceptada: la próxima vuelve a leer.
  const r = "datos" in l ? armar(l.datos) : null;
  ultima = l;
  respuesta = r;
  baseN = r ? l.n : null;
  return true;
}

/**
 * Aplica lo que cambió contra la lista que se tiene. `true`: quedó aplicada; `false`: era vieja, se ignora;
 * `null`: no cierra con esta lista (se perdió una) y hay que pedir la entera.
 */
function aceptarDif(l: { n: number; dif: Parameters<typeof aplicarDif>[1] }): boolean | null {
  if (ultima && l.n <= ultima.n) return false;
  if (baseN === null || l.dif.base !== baseN || !respuesta) return null;
  const nuevas = aplicarDif(filas, l.dif, (h) => filaDe(h as Hilo));
  if (!nuevas) return null;
  filas = nuevas;
  respuesta = { version: respuesta.version, hilos: [...nuevas.values()].map((f) => f.h) };
  ultima = { n: l.n, datos: null };
  baseN = l.n;
  return true;
}

let statusline: Promise<Statusline> | null = null;
// Una lectura rechazada no se guarda: la próxima llamada reintenta en vez de fallar para siempre.
const leerStatusline = () => {
  if (!statusline) {
    const p = main!.statusline.leer();
    statusline = p;
    p.catch(() => {
      if (statusline === p) statusline = null;
    });
  }
  return statusline;
};

const almacen = esVentana() ? null : almacenDelNavegador();
const delTelefono = almacen ? crearImagenesDelTelefono(almacen) : null;

/** Lo que contestó `imagen:leer`, validado. */
function imagenVista(r: unknown): ImagenVista | EnPc | FalloImagen | null {
  if (esEnPc(r)) return { enPc: true };
  if (esFalloImagen(r)) return { motivo: r.motivo };
  const img = imagenDe(r);
  if (!img) return null;
  const o = r as { animada?: unknown; ancho?: unknown; alto?: unknown };
  return {
    ...img,
    ...(o.animada === true ? { animada: true as const } : {}),
    ...(typeof o.ancho === "number" && o.ancho > 0 && typeof o.alto === "number" && o.alto > 0 ? { medida: [o.ancho, o.alto] as const } : {}),
  };
}

const conPa = (m: NonNullable<typeof main>): Fuente => ({
  async subagentes() {
    return subagentesDe(await m.subagentes.leer().catch(() => null));
  },
  alCambiarSubagentes(fn) {
    return m.subagentes.alCambiar((s) => fn(subagentesDe(s)));
  },
  subagenteInforme(sid, id) {
    return m.subagentes.informe(sid, id).catch(() => null);
  },
  async orquestadores(liderSid) {
    const r = await m.orquestador.listar(liderSid).catch(() => []);
    return Array.isArray(r) ? (r as EncargoOrquestador[]) : [];
  },
  alCambiarOrquestadores(fn) {
    return m.orquestador.alCambiar((lista) => {
      if (Array.isArray(lista)) fn(lista as EncargoOrquestador[]);
    });
  },
  async compactando() {
    return compactandoDe(await m.compactando.leer().catch(() => null));
  },
  alCambiarCompactando(fn) {
    return m.compactando.alCambiar((c) => fn(compactandoDe(c)));
  },
  async salir(x) {
    return m.salir(x).catch(() => 0);
  },
  alPedirSalida(fn) {
    return m.bandeja?.alPedirSalida(fn) ?? (() => {});
  },
  textosBandeja(t) {
    void m.bandeja?.textos(t).catch(() => {});
  },
  async maquinas() {
    return maquinasValidas(await m.maquinas.leer().catch(() => null));
  },
  alCambiarMaquinas(fn) {
    return m.maquinas.alCambiar((e) => fn(maquinasValidas(e)));
  },
  async reinicio() {
    return reinicioValido(await m.reinicio.leer().catch(() => null));
  },
  alCambiarReinicio(fn) {
    return m.reinicio.alCambiar((r) => fn(reinicioValido(r)));
  },
  pedirReinicio(igual) {
    void m.reinicio.pedir(igual === true).catch(() => {});
  },
  cancelarReinicio() {
    void m.reinicio.cancelar().catch(() => {});
  },
  async pc() {
    return pcValida(await m.pc.leer().catch(() => null));
  },
  alCambiarPc(fn) {
    return m.pc.alCambiar((e) => fn(pcValida(e)));
  },
  prenderPc() {
    void m.pc.prender().catch(() => {});
  },
  async avisoClaude() {
    return avisoValido(await m.claude.version().catch(() => null));
  },
  alCambiarAvisoClaude(fn) {
    return m.claude.alCambiar((a) => fn(avisoValido(a)));
  },
  descartarAvisoClaude() {
    void m.claude.descartar().catch(() => {});
  },
  abrirChangelog() {
    void m.claude.changelog().catch(() => {});
  },
  async actualizarClaude() {
    const r = (await m.claude.actualizar().catch((e) => ({ ok: false, error: mensaje(e) }))) as Record<string, unknown> | null;
    const abiertos = typeof r?.abiertos === "number" ? r.abiertos : 0;
    if (r?.ok === true && typeof r.version === "string") return { ok: true, version: r.version, abiertos };
    return { ok: false, error: typeof r?.error === "string" && r.error ? textoMain(r.error) : "?", abiertos };
  },
  async avisoAgy() {
    return avisoValido(await m.agy.version().catch(() => null));
  },
  async avisoCodex() {
    return avisoValido(await m.codex.version().catch(() => null));
  },
  async avisoTrama() {
    return avisoValido(await m.trama.version().catch(() => null));
  },
  alCambiarAvisoTrama(fn) {
    return m.trama.alCambiar((a) => fn(avisoValido(a)));
  },
  async buscarTrama() {
    return buscadaValida(await m.trama.buscar().catch(() => null));
  },
  descartarAvisoTrama() {
    void m.trama.descartar().catch(() => {});
  },
  abrirNotasTrama(url) {
    void m.trama.notas(url).catch(() => {});
  },
  async actualizarTrama(modo, clave = "") {
    const r = (await m.trama.actualizar(modo, clave).catch((e) => ({ ok: false, error: mensaje(e) }))) as Record<string, unknown> | null;
    if (r?.ok === true && typeof r.version === "string") return { ok: true, version: r.version, abiertos: 0 };
    // El error puede venir como clave de `main.*` (electron/errores.ts): se traduce acá, antes de que el globito lo corte.
    return { ok: false, error: typeof r?.error === "string" && r.error ? textoMain(r.error) : "?", abiertos: 0, ...(r?.falta === "clave" ? { falta: "clave" as const } : {}) };
  },
  cancelarEsperaTrama() {
    void m.trama.cancelarEspera().catch(() => {});
  },
  limpiarTrama() {
    void m.trama.limpiar().catch(() => {});
  },
  async estadoActTrama() {
    return estadoActValido(await m.trama.actualizacion().catch(() => null));
  },
  alCambiarActTrama(fn) {
    return m.trama.alCambiarActualizacion((e) => fn(estadoActValido(e)));
  },
  async saludEventos(dias) {
    return await m.salud.eventos(dias).catch(() => []);
  },
  async equipoTrama() {
    // Un puente anterior no tiene `equipo`: también es «no contestó».
    try {
      return equipoValido(await m.trama.equipo());
    } catch {
      return null;
    }
  },
  async ocupacionTrama() {
    return ocupacionValida(await m.trama.ocupacion().catch(() => null));
  },
  reiniciarVentana() {
    if (m.trama.reiniciarVentana) void m.trama.reiniciarVentana().catch(() => {});
    else location.reload();
  },
  async historialSudo() {
    if (!m.sudo?.historial) return null;
    return m.sudo.historial().catch(() => null);
  },
  async versionAnterior() {
    if (!m.trama.anterior) return null;
    try {
      const v = await m.trama.anterior();
      return { version: typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v) ? v : null };
    } catch {
      return null;
    }
  },
  async volverAVersionAnterior() {
    if (!m.trama.volverAnterior) return { ok: false as const, error: "" };
    const r = (await m.trama.volverAnterior().catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }))) as { ok?: unknown; error?: unknown } | null;
    return r?.ok === true ? { ok: true as const } : { ok: false as const, error: typeof r?.error === "string" ? r.error.slice(0, 200) : "" };
  },
  async avisoVuelta() {
    return avisoVueltaValido(await m.trama.avisoVuelta?.());
  },
  async avisoPath() {
    return avisoPathValido(await m.trama.avisoPath?.());
  },
  async faltasSetup() {
    return faltasValidas(await m.setup.estado().catch(() => null));
  },
  descartarSetup(id) {
    void m.setup.descartar(id).catch(() => {});
  },
  async cuentas() {
    return cuentasValidas(await m.cuentas.estado().catch(() => null));
  },
  async listaCuentas(verificar) {
    return listaValida(await m.cuentas.lista(verificar).catch(() => null));
  },
  async agregarCuenta(proveedor, nombre) {
    return resultadoValido(await m.cuentas.agregar(proveedor, nombre).catch(() => null));
  },
  async renombrarCuenta(id, nombre) {
    return resultadoValido(await m.cuentas.renombrar(id, nombre).catch(() => null));
  },
  async quitarCuenta(id, borrar) {
    return resultadoValido(await m.cuentas.quitar(id, borrar).catch(() => null));
  },
  async loginCuenta(id) {
    return resultadoValido(await m.cuentas.login(id).catch(() => null));
  },
  async limiteReset() {
    return resultadoValido(await m.cuentas.limiteReset().catch(() => null));
  },
  async loginGrok() {
    return loginGrokValido(await m.grok?.estado().catch(() => null));
  },
  async conectarGrok() {
    return loginGrokValido(await m.grok?.conectar().catch(() => null));
  },
  async cancelarGrok() {
    return loginGrokValido(await m.grok?.cancelar().catch(() => null));
  },
  async salirGrok() {
    return resultadoValido(await m.grok?.salir().catch(() => null));
  },
  alCambiarGrok: (fn) => m.grok?.alCambiar(() => fn()) ?? (() => {}),
  async planCuenta(id, plan) {
    return resultadoValido(await m.cuentas.plan(id, plan).catch(() => null));
  },
  async preferirCuenta(id) {
    const r = resultadoValido(await m.cuentas.preferir(id).catch(() => null));
    // El chat abierto tiene que mostrarlo ya, sin esperar a que la ventana vuelva a tener el foco.
    globalThis.window?.dispatchEvent(new Event(EVENTO_CUENTAS));
    return r;
  },
  alCambiarAvisoAgy(fn) {
    return m.agy.alCambiar((a) => fn(avisoValido(a)));
  },
  descartarAvisoAgy() {
    void m.agy.descartar().catch(() => {});
  },
  async actualizarAgy() {
    return actualizacionCli(await m.agy.actualizar().catch((e) => ({ ok: false, error: mensaje(e) })));
  },
  alCambiarAvisoCodex(fn) {
    return m.codex.alCambiar((a) => fn(avisoValido(a)));
  },
  descartarAvisoCodex() {
    void m.codex.descartar().catch(() => {});
  },
  async actualizarCodex() {
    return actualizacionCli(await m.codex.actualizar().catch((e) => ({ ok: false, error: mensaje(e) })));
  },
  async reiniciarLideres() {
    const r = (await m.claude.reiniciar().catch(() => null)) as { reiniciados?: unknown; ocupados?: unknown } | null;
    const n = (x: unknown) => (typeof x === "number" ? x : 0);
    return { reiniciados: n(r?.reiniciados), ocupados: n(r?.ocupados) };
  },
  async hilosGuardados() {
    const d = await m.hilos.guardados().catch(() => null);
    if (!d || ultima) return null;
    try {
      return armar(d);
    } catch {
      return null;
    }
  },
  async hilos() {
    if (!ultima) {
      // Cada llamada hace su pedido: compartir uno colgado dejaba también a los reintentos sin lista.
      const esta = m.hilos.leer().finally(() => {
        if (leyendo === esta) leyendo = null;
      });
      leyendo = esta;
      aceptar(await esta);
    }
    if (ultima && "error" in ultima) throw new Error(ultima.error);
    if (!respuesta) throw new Error(t("error.sinVersion"));
    return respuesta;
  },
  alCambiarHilos(fn) {
    let pidiendo = false;
    let otraVez = false;
    // No cierra con la lista de acá: se pide la entera. Si llega otra diferencia mientras tanto, se pide de nuevo al volver.
    const pedir = () => {
      if (pidiendo) return void (otraVez = true);
      pidiendo = true;
      otraVez = false;
      void m.hilos
        .completa()
        .then((c) => aceptar(c) && fn())
        .catch(() => {})
        .finally(() => {
          pidiendo = false;
          if (otraVez) pedir();
        });
    };
    const poner = (l: Parameters<typeof aceptarDif>[0]) => {
      const r = aceptarDif(l);
      if (r) fn();
      else if (r === null) pedir();
    };
    return m.hilos.alCambiar((l) => {
      if (!esDif(l)) return void (aceptar(l) && fn());
      if (ultima || !leyendo) return poner(l);
      // La primera lista viene en camino (y suele ser esta misma lectura): se la espera un poco en vez de pedir otra entera.
      const seguir = () => {
        if (tope === null) return;
        clearTimeout(tope);
        tope = null;
        poner(l);
      };
      let tope: ReturnType<typeof setTimeout> | null = setTimeout(seguir, ESPERA_PRIMERA_MS);
      void leyendo.then(seguir, seguir);
    });
  },
  async lideres() {
    return (await leerStatusline()).lideres;
  },
  alCambiarLideres(fn) {
    return m.statusline.alCambiar((s) => fn(s.lideres));
  },
  alEvento(fn) {
    return m.hilos.alEvento(fn);
  },
  alEventoPa(fn) {
    return m.hilos.alEventoPa((x) => {
      const es = (Array.isArray(x) ? x : []).filter(
        (e): e is EventoPa => typeof e?.tipo === "string" && typeof e.id === "string" && typeof e.proyecto === "string" && typeof e.ts === "number",
      );
      if (es.length) fn(es);
    });
  },
  async conversacion(h, antes) {
    // `pa` nombra distinto los campos del transcript: a la forma de `Mensaje` (src/datos/paHilo.ts).
    // `sinImagenes`: la vista del worker no pinta base64 de resultados, así ahorra megas por la red.
    return hiloDePa(
      await m.pa.hilo({ id: h.id, n: 50, antes, sinImagenes: true }).catch((e) => {
        throw new Error(mensaje(e));
      }),
    );
  },
  async parar(h) {
    await m.pa.parar(h.id).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async iconos() {
    return m.iconos().catch(() => ({}));
  },
  async titulos() {
    const j = await m.titulos().catch(() => null);
    return j && typeof j === "object" ? Object.fromEntries(Object.entries(j).filter((e): e is [string, string] => typeof e[1] === "string")) : {};
  },
  async cerrar(h) {
    await m.pa.cerrar({ id: h.id, proyecto: h.proyecto, rama: h.rama, origen: h.origen }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async uso() {
    return (await leerStatusline()).uso;
  },
  alCambiarUso(fn) {
    return m.statusline.alCambiar((s) => fn(s.uso));
  },
  async releerUso() {
    const nueva = m.statusline.sincronizar();
    const s = await nueva;
    statusline = nueva;
    return s.uso;
  },
  async planDia() {
    return planDiaValido(
      await m.planDia.leer().catch((e) => {
        throw new Error(mensaje(e));
      }),
    );
  },
  async fijarPlanDia(modo, hasta) {
    return planDiaValido(
      await m.planDia.fijar(modo, hasta).catch((e) => {
        throw new Error(mensaje(e));
      }),
    );
  },
  async presenciaTocar() {
    // Contra un motor anterior no existe el canal: no hay ausencias que contar.
    const r = (await m.presencia?.tocar()) as { desde?: unknown } | null | undefined;
    return { desde: typeof r?.desde === "number" ? r.desde : null };
  },
  async leidos() {
    return m.leidos.leer().catch(() => ({}));
  },
  marcarLeido(id, ts) {
    void m.leidos.marcar(id, ts).catch(() => {});
  },
  async nombres() {
    return nombresDe(await m.nombres.leer().catch(() => null));
  },
  alCambiarNombres(fn) {
    return m.nombres.alCambiar((c) => {
      // El orden va por su canal (`alCambiarOrden`): acá no se toca.
      const { orden: _, ...resto } = nombresDe(c);
      fn(resto);
    });
  },
  guardarTitulo(id, titulo) {
    void m.nombres.titulo(id, titulo).catch(() => {});
  },
  guardarProyecto(sid, slug) {
    void m.nombres.proyecto(sid, slug).catch(() => {});
  },
  guardarFijada(sid, slug) {
    void m.nombres.proyecto(sid, slug, true).catch(() => {});
  },
  guardarOculto(slug, si) {
    void m.nombres.oculto(slug, si).catch(() => {});
  },
  guardarAnclado(sid, si) {
    void m.nombres.anclar(sid, si).catch(() => {});
  },
  guardarOrden(orden) {
    void m.nombres.orden(orden).catch(() => {});
  },
  alCambiarOrden(fn) {
    return m.nombres.alOrden((o) => fn(ordenDe(o)));
  },
  async carpetas() {
    const j = await m.carpetas().catch(() => []);
    return Array.isArray(j) ? j.filter((x): x is string => typeof x === "string").sort() : [];
  },
  async slugsPorNombre() {
    const j = await m.slugsPorNombre().catch(() => null);
    return j && typeof j === "object" ? Object.fromEntries(Object.entries(j).filter((x): x is [string, string] => typeof x[1] === "string")) : {};
  },
  async effortsPorModelo() {
    return m.preferencias
      .leer()
      .then((p) => ({ ...p.effort }))
      .catch(() => ({}));
  },
  guardarEffort(modelo, effort) {
    void m.preferencias.effort(modelo, effort).catch(() => {});
  },
  async cacheVencida() {
    return (await m.preferencias.leer()).cacheVencida ?? "preguntar";
  },
  guardarCacheVencida(v) {
    void m.preferencias.cacheVencida(v).catch(() => {});
  },
  guardarIdioma(idioma) {
    void m.preferencias.idioma(idioma).catch(() => {});
  },
  guardarApariencia(a) {
    void m.preferencias.apariencia(a).catch(() => {});
  },
  guardarTiernos(si) {
    void m.preferencias.tiernos(si).catch(() => {});
  },
  guardarAvisarWorkers(si) {
    void m.preferencias.avisarWorkers(si).catch(() => {});
  },
  guardarTerminalAgentes(t) {
    void m.preferencias.terminalAgentes(t).catch(() => {});
  },
  guardarAvisoLider(v) {
    void m.preferencias.avisoLider(v).catch(() => {});
  },
  alAvisoWorker(fn) {
    return m.workers?.alAviso((x) => {
      const a = x as Partial<AvisoWorker> | null;
      if (a && typeof a.clave === "string" && typeof a.tipo === "string" && typeof a.id === "string" && typeof a.ts === "number") fn(a as AvisoWorker);
    }) ?? (() => {});
  },
  async relanzarWorker(id) {
    const r = (await m.workers?.relanzar(id).catch((e) => {
      throw new Error(mensaje(e));
    })) as { rc?: number; dijo?: string } | undefined;
    if (r && r.rc !== 0) throw new Error(textoMain(r.dijo ?? "") || `pa: ${r.rc}`);
  },
  async seguirConWorker(id, modelo) {
    const r = (await m.workers?.seguirCon(id, modelo).catch((e) => {
      throw new Error(mensaje(e));
    })) as { rc?: number; dijo?: string } | undefined;
    if (r && r.rc !== 0) throw new Error(textoMain(r.dijo ?? "") || `pa: ${r.rc}`);
  },
  async datosApagado() {
    return (await m.preferencias.leer()).datosApagado ?? {};
  },
  async marcarDatosApagado(proveedor, si) {
    return ((await m.preferencias.datosApagado(proveedor, si)) ?? {}) as Record<string, string>;
  },
  async sinContestar() {
    return (await m.preferencias.leer()).sinContestar ?? CONFIG_SIN_CONTESTAR;
  },
  guardarSinContestar(c) {
    return m.preferencias.sinContestar(c);
  },
  guardarAvisarEspera(si) {
    void m.preferencias.avisarEspera(si).catch(() => {});
  },
  guardarVidrio(si) {
    void m.preferencias.vidrio(si).catch(() => {});
  },
  guardarConsumo(si) {
    void m.preferencias.consumo(si).catch(() => {});
  },
  bienvenidaPendiente() {
    return m.preferencias.bienvenidaPendiente().catch(() => false);
  },
  guardarBienvenida(si) {
    void m.preferencias.bienvenida(si).catch(() => {});
  },
  async guias() {
    return normalizarGuias(await m.preferencias.guias().catch(() => null));
  },
  async novedades(id?: string) {
    return novedadesDe(await m.novedades.leer(id ?? idioma()).catch(() => null));
  },
  cerrarNovedades(version, cual) {
    void m.novedades.cerrar(version, cual).catch(() => {});
  },
  async guardarGuias(op) {
    return normalizarGuias(await m.preferencias.guiasOp(op).catch(() => null));
  },
  async consumoMirar(pedido) {
    return consumoDe(await m.consumo.mirar(pedido));
  },
  consumoSoltar() {
    void m.consumo.soltar().catch(() => {});
  },
  // `soltar` no hace nada si nadie mira: sirve de sonda sin efectos. Sólo el rechazo "canal desconocido" dice que no; otro error, se supone que sí.
  async consumoDisponible() {
    try {
      await m.consumo.soltar();
      return true;
    } catch (e) {
      return !/canal desconocido/i.test(mensaje(e));
    }
  },
  alCambiarConsumo(fn) {
    return m.consumo.alCambiar((c) => fn(consumoDe(c)));
  },
  async pasosMirar(id) {
    return vistaDe(await m.pasos.mirar(id));
  },
  async pasosAdelantar(id) {
    return vistaDe(await m.pasos.mirar(id, true));
  },
  pasosSoltar() {
    void m.pasos.soltar().catch(() => {});
  },
  alCambiarPasos(fn) {
    return m.pasos.alCambiar((c) => {
      const x = cambioDe(c);
      if (x) fn(x);
    });
  },
  async liderNuevo(x) {
    // Sin líder todavía, lo que distingue un reintento es el destino: el mismo texto para otra carpeta u otro modelo es otro chat.
    const destino = JSON.stringify(["nuevo", x.maquina, x.carpeta, x.auto, x.cuenta, x.modelo, x.effort, x.modo, x.rol]);
    return conClave(destino, x, (clave) => m.lider.nuevo({ ...x, clave })).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderMandar(sid, x) {
    return conClave(sid, x, (clave) => m.lider.mandar({ sid, ...x, clave })).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderMandarYa(sid, x) {
    await envioUnico(sid, x, (clave) => m.lider.mandarYa({ sid, ...x, clave })).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderRebobinar(sid, uuid, x, previa) {
    const destino = JSON.stringify(["volver", sid, uuid, x.modelo, x.effort]);
    return conClave(destino, x, (clave) => m.lider.rebobinar({ sid, uuid, texto: x.texto, imagenes: x.imagenes, modelo: x.modelo, effort: x.effort, ...(previa ? { previa } : {}), clave })).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderRamificar(sid, uuid, x) {
    return m.lider.ramificar({ sid, uuid, ...x }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderPuntos(sid) {
    const r = await m.lider.puntos(sid).catch(() => []);
    return puntosValidos(r);
  },
  async liderPuntoDif(sid, id, ruta) {
    const r = (await m.lider.puntoDif({ sid, id, ...(ruta ? { ruta } : {}) }).catch((e) => {
      throw new Error(mensaje(e));
    })) as { texto?: unknown; cortado?: unknown; enPc?: unknown } | null;
    return { texto: typeof r?.texto === "string" ? r.texto : "", cortado: r?.cortado === true, ...(r?.enPc === true ? { enPc: true } : {}) };
  },
  async liderPuntoVolver(sid, id) {
    const r = (await m.lider.puntoVolver({ sid, id }).catch((e) => {
      throw new Error(mensaje(e));
    })) as { restaurados?: unknown; borrados?: unknown } | null;
    return { restaurados: Number(r?.restaurados) || 0, borrados: Number(r?.borrados) || 0 };
  },
  async liderRevisores(ids) {
    const r = await m.lider.revisores(ids);
    if (!Array.isArray(r)) throw new TypeError("Lista de revisores inválida");
    return r.filter((i) => typeof i === "string");
  },
  async liderRevisarPlan(sid, id, x) {
    const r = await m.lider.revisarPlan({ sid, id, modelo: x.modelo, effort: x.effort, nombre: x.nombre }).catch((e) => {
      throw new Error(mensaje(e));
    });
    return r as RevisionEstado;
  },
  async liderRevisionDe(sid) {
    return ((await m.lider.revisionDe(sid).catch(() => null)) as RevisionEstado | null) ?? null;
  },
  async liderRevisionCancelar(sid) {
    return m.lider.revisionCancelar(sid).catch(() => false);
  },
  async liderRevisionReintentar(sid) {
    return (await m.lider.revisionReintentar(sid).catch((e) => {
      throw new Error(mensaje(e));
    })) as RevisionEstado | null;
  },
  async liderRevisionDescartar(sid) {
    await m.lider.revisionDescartar(sid).catch(() => {});
  },
  async liderDebatirPlan(sid, id, x) {
    const r = await m.lider.debatirPlan({ sid, id, ...x }).catch((e) => {
      throw new Error(mensaje(e));
    });
    return r as EstadoDebate;
  },
  async debateDe(sid) {
    return ((await m.lider.debateDe(sid).catch(() => null)) as EstadoDebate | null) ?? null;
  },
  async debateResponder(sid, respuesta) {
    return m.lider.debateResponder({ sid, respuesta }).catch(() => false);
  },
  async debateCortar(sid) {
    await m.lider.debateCortar(sid).catch(() => {});
  },
  async debateCancelar(sid) {
    await m.lider.debateCancelar(sid).catch(() => {});
  },
  async debateDescartar(sid) {
    await m.lider.debateDescartar(sid).catch(() => {});
  },
  alDebate(fn) {
    return m.lider.alDebate((e) => {
      const x = e as EventoDebate | null;
      if (x && typeof x === "object" && x.estado && typeof x.estado.sid === "string") fn(x);
    });
  },
  async liderCierres() {
    const r = await m.lider.cierres().catch(() => []);
    return Array.isArray(r) ? (r as CierreVisto[]) : [];
  },
  async ponerRetomarCierre(sid, on) {
    await m.lider.cierreRetomar({ sid, on }).catch(() => {});
  },
  alCierreLider(fn) {
    return m.lider.alCierre((x) => {
      if (Array.isArray(x)) fn(x as CierreVisto[]);
    });
  },
  async liderSeguirCon(sid, x) {
    return m.lider.seguirCon({ sid, modelo: x.modelo, effort: x.effort }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  liderArchivo(nombre, datos, maquina, control) {
    const x = { nombre, datos, ...(maquina ? { maquina } : {}) };
    // En la misma máquina es instantáneo: va entero. A otra (o desde el celular), en partes y con su avance.
    return (maquina || !esVentana() ? subirPorPartes((p) => m.lider.archivo(p), x, control) : m.lider.archivo(x)).catch((e) => {
      const motivo = mensaje(e);
      throw new Error(motivo === "subida-sin-avance" ? t("adjunto.sinAvance") : motivo);
    });
  },
  async liderFrenarTarea(sid, tarea) {
    await m.lider.frenarTarea(sid, tarea);
  },
  async liderParar(sid) {
    await m.lider.parar(sid).catch(() => {});
  },
  locales() {
    return m.locales.leer().catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  detectarLocales() {
    return m.locales.detectar().catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  prenderLocal(unit) {
    return m.locales.prender(unit).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  apagarLocal(unit) {
    return m.locales.apagar(unit).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  guardarLocal(id, ctx, opciones) {
    return m.locales.guardar({ id, ctx, opciones }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  probarLocal(id, ctx, opciones) {
    return m.locales.probar({ id, ctx, opciones }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  vram() {
    return m.vram.leer().catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  liberarVram(id) {
    return m.vram.liberar({ id }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  dictar(datos) {
    return m.dictado.transcribir({ datos }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  dictadoModelos() {
    return m.dictado.modelos().then(comoModelosDictado, (e) => {
      throw new Error(mensaje(e));
    });
  },
  elegirDictadoModelo(id) {
    return m.dictado.elegirModelo(id).then(comoModelosDictado, (e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderModo(sid, modo) {
    await m.lider.modo({ sid, modo }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderCuenta(sid, cuenta) {
    await m.lider.cuenta({ sid, cuenta }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderLimpio(sid) {
    return String(
      await m.lider.limpio(sid).catch((e) => {
        throw new Error(mensaje(e));
      }),
    );
  },
  async liderLimpioNo(sid, n) {
    await m.lider.limpio(sid, n).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderAusencia(sid, x) {
    await m.lider.ausencia({ sid, ausencia: x }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderExtras(sid, x) {
    const r = await m.lider.extras({ sid, ...x }).catch((e) => {
      throw new Error(mensaje(e));
    });
    const o = r as { ok?: unknown; motivo?: unknown } | null;
    return { ok: o?.ok === true, ...(typeof o?.motivo === "string" && o.motivo ? { motivo: o.motivo } : {}) };
  },
  async liderPermiso(sid, id, ok, msj, respuestas) {
    await m.lider.permiso({ sid, id, ok, mensaje: msj, respuestas }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderFoto(sid) {
    const f = (await m.lider.foto(sid)) as Partial<FotoTurno> | null;
    if (!f || typeof f.ocupado !== "boolean") return null;
    const trabajo = Array.isArray(f.trabajo) ? f.trabajo.filter((x) => (x?.tipo === "escribe" || x?.tipo === "salida") && typeof x.id === "string") : [];
    return { ocupado: f.ocupado, desde: typeof f.desde === "number" ? f.desde : null, hace: typeof f.hace?.que === "string" ? f.hace : null, trabajo };
  },
  async liderPendientes(sid) {
    const l = await m.lider.pendientes(sid);
    if (!Array.isArray(l)) throw new TypeError("Lista de pedidos pendientes inválida");
    return (l as Extract<EventoLider, { tipo: "permiso" }>[]).filter((p) => p?.tipo === "permiso" && typeof p.id === "string");
  },
  async liderComandos() {
    const l = await m.lider.comandos().catch(() => []);
    return Array.isArray(l) ? (l as ComandoClaude[]).filter((c) => typeof c?.nombre === "string") : [];
  },
  async liderEstilos() {
    const e = (await m.lider.estilos().catch(() => null)) as { actual?: unknown; lista?: unknown } | null;
    return {
      actual: typeof e?.actual === "string" ? e.actual : null,
      lista: Array.isArray(e?.lista) ? e.lista.filter((x): x is string => typeof x === "string") : [],
    };
  },
  async liderEstilo(sid, estilo) {
    const r = await m.lider.estilo({ sid, estilo }).catch((e) => {
      throw new Error(mensaje(e));
    });
    return r === "pendiente" ? "pendiente" : "vivo";
  },
  async umbralContexto() {
    const u = (await m.paneles.umbralContexto().catch(() => null)) as { autoCompact?: unknown; tope?: unknown; limpio?: unknown } | null;
    const n = (x: unknown) => (typeof x === "number" && x > 0 ? x : null);
    return { autoCompact: n(u?.autoCompact), tope: topeSano(u?.tope), limpio: u?.limpio === true };
  },
  async liderCerrar(sid, motivo) {
    paginasLider.olvidar(sid);
    await m.lider.cerrar(sid, motivo).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async claudeCodeListar() {
    return convsClaudeCodeDe(await m.claudeCode.listar().catch(() => []));
  },
  async historialChats() {
    return chatsHistorialDe(await m.historialChats.listar().catch(() => []));
  },
  async historialBorrar(sid) {
    const r = borradoChatDe(await m.historialChats.borrar(sid).catch(() => null));
    if (r.ok) paginasLider.olvidar(sid);
    return r;
  },
  async imagenLocal(ruta, maquina, sid, ancho, cuadro) {
    const opciones = { ...(ancho ? { ancho } : {}), ...(cuadro ? { cuadro: true } : {}), conMotivo: true };
    const pedir = (siMtime?: number) => {
      const o = siMtime === undefined ? opciones : { ...opciones, siMtime };
      return m.imagen.leer(ruta, maquina, sid, o);
    };
    const cual = { maquina: maquina ?? "", ruta, sid: sid ?? "", variante: `${ancho ?? 0}:${cuadro ? 1 : 0}` };
    // En el teléfono, lo ya visto queda guardado y la PC sólo confirma que sigue igual (datos/imagenes-telefono.ts).
    return imagenVista(await (delTelefono ? delTelefono.obtener(cual, pedir) : pedir()).catch(() => null));
  },
  async archivoVisto(ruta, sid) {
    return archivoVistoDe(await m.archivoVer(ruta, sid).catch(() => null));
  },
  async medioMotivo(ruta, sid) {
    try {
      const x = await m.medioMotivo(ruta, sid);
      return x === "falta" || x === "protegida" ? x : null;
    } catch {
      return "red";
    }
  },
  async workerVivo(x) {
    return (await m.workerVivo?.(x).catch(() => null)) ?? null;
  },
  async tareaSalida(ruta) {
    return salidaDe(await m.tareaSalida(ruta).catch(() => null));
  },
  async archivoExisten(rutas) {
    const r = await m.archivoExisten?.(rutas).catch(() => null);
    return rutas.map((_, i) => (Array.isArray(r) && (r[i] === "archivo" || r[i] === "carpeta") ? r[i] : null));
  },
  async archivoAbrir(ruta) {
    return (await m.archivo?.abrir(ruta).catch(() => false)) === true;
  },
  async archivoGuardarComo(ruta) {
    return (await m.archivo?.guardarComo(ruta).catch(() => "fallo" as const)) ?? "fallo";
  },
  async capturaVentana() {
    const c = await m.captura?.().catch(() => null);
    return typeof c === "string" && c ? c : null;
  },
  async reporteAnonimo() {
    return (await (m.reporte?.anonimo?.() ?? Promise.resolve(false)).catch(() => false)) === true;
  },
  async enviarReporte(x) {
    const r = (await (m.reporte?.enviar?.(x) ?? Promise.resolve(null)).catch((e) => ({ ok: false, error: mensaje(e) }))) as { ok?: unknown; error?: unknown } | null;
    if (r?.ok === true) return { ok: true };
    return { ok: false, error: typeof r?.error === "string" ? r.error : "?" };
  },
  async armarReporte(x) {
    return reporteValido(await (m.reporte?.armar(x) ?? Promise.resolve(null)).catch((e) => ({ ok: false, error: mensaje(e) })));
  },
  async carpetaAbrir(ruta) {
    // Sin `catch`: un rechazo (el canal no existe en el main que corre) lo ve quien pidió, no se toma por «no es una carpeta».
    return (await m.archivo?.abrirCarpeta(ruta)) === true;
  },
  async liderRetomar(sid, x) {
    return retomadoDe(
      await m.lider.retomar({ sid, ...x }).catch((e) => {
        throw new Error(mensaje(e));
      }),
    );
  },
  async liderConversacion(sid, antes, opts) {
    const r = (await m.lider.conversacion({ sid, antes, ...opts }).catch((e) => {
      throw new Error(mensaje(e));
    })) as RespuestaHilo;
    anotarMedidas(sid, r?.medidas);
    return r;
  },
  liderMarcas(sid, antes, cola) {
    return m.lider.marcas({ sid, antes, ...cola });
  },
  async liderImagenes(sid, antes, opts) {
    const r = await m.lider.conversacion({ sid, antes, ...(opts?.n ? { n: opts.n } : {}), soloImagenes: true }).catch((e) => {
      throw new Error(mensaje(e));
    });
    return imagenesDeRespuesta(r, sid);
  },
  async liderConteo(sid) {
    const r = (await m.lider.conversacion({ sid, soloConteo: true }).catch(() => null)) as { compactaciones?: unknown; dejo?: unknown } | null;
    if (typeof r?.compactaciones !== "number") return null;
    return { compactaciones: r.compactaciones, ...(typeof r.dejo === "number" ? { dejo: r.dejo } : {}) };
  },
  registroDelChat(sid) {
    return m.registro.delChat(sid);
  },
  alRegistro(fn) {
    return m.registro.alCambio(() => fn());
  },
  liderMirar(sid) {
    void m.lider.mirar(sid).catch(() => {});
  },
  liderVisto(sid) {
    void m.lider.visto(sid).catch(() => {});
  },
  esperaEstado(x) {
    void m.espera?.estado(x).catch(() => {});
  },
  esperaNotificar(x) {
    void m.espera?.notificar(x).catch(() => {});
  },
  alAbrirEspera(fn) {
    return m.espera?.alAbrir(fn) ?? (() => {});
  },
  async liderTraer(sid, x) {
    return traidoDe(
      await m.lider.traer({ sid, ...x }).catch((e) => {
        throw new Error(mensaje(e));
      }),
    );
  },
  liderIr(pid) {
    return m.lider.ir(pid).catch(() => false);
  },
  liderUbicable(pid) {
    return m.lider.ubicable(pid).catch(() => false);
  },
  async liderEncolar(sid, x) {
    await conClave(sid, x, (clave) => m.lider.encolar({ sid, ...x, clave })).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  liderColaSeleccion(sid, modelo, effort) {
    void m.lider.colaSeleccion({ sid, modelo, effort }).catch(() => {});
  },
  async liderColaQuitar(sid, id) {
    await m.lider.colaQuitar({ sid, id }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async liderColaEditar(sid, id, texto, sinImagenes) {
    await m.lider.colaEditar({ sid, id, texto, ...(sinImagenes?.length ? { sinImagenes } : {}) }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  liderColaOrden(sid, ids) {
    void m.lider.colaOrden({ sid, ids }).catch(() => {});
  },
  liderColaRetener(sid, si) {
    void m.lider.colaRetener({ sid, si }).catch(() => {});
  },
  liderColaYa(sid, cortar) {
    void m.lider.colaYa({ sid, cortar }).catch(() => {});
  },
  async liderColas() {
    // Rechaza si no se pudo leer: «no sé» no es «no hay nada en la cola».
    const r = await m.lider.colas();
    return (Array.isArray(r) ? r : []).flatMap((x) => avisoCola(x) ?? []);
  },
  async programados() {
    const a = avisoProgramados(await m.programados.leer().catch(() => null));
    return a ? { mensajes: a.mensajes, pospuestos: a.pospuestos, ...(a.roto === true ? { roto: true } : {}) } : { mensajes: [], pospuestos: [] };
  },
  async programar({ escrito, ...x }) {
    // La hora va como se escribió: «en 1 h», otra vez, cae unos segundos después y sigue siendo el mismo pedido.
    const destino = JSON.stringify(["programar", x.sid, escrito ?? x.cuando, x.modelo, x.effort, x.modo]);
    await envioUnico(destino, x, (clave) => m.programados.programar({ ...x, clave })).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async programadoQuitar(id) {
    await m.programados.quitar(id).catch(() => {});
  },
  async programadoReprogramar(id, cuando) {
    await m.programados.reprogramar({ id, cuando }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async posponerLider(sid, hasta, nombre) {
    await m.programados.posponer({ sid, hasta, ...(nombre ? { nombre } : {}) }).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async despertarLider(sid) {
    await m.programados.despertar(sid).catch(() => {});
  },
  alProgramados(fn) {
    return m.programados.alCambio((x) => {
      const a = avisoProgramados(x);
      if (a) fn(a);
    });
  },
  alColaLider(fn) {
    return m.lider.alCola((x) => {
      const a = avisoCola(x);
      if (a) fn(a);
    });
  },
  alEventoLider(fn) {
    return m.lider.alEvento(({ sid, e }) => fn(sid, e));
  },
  alTranscript(fn) {
    return m.lider.alTranscript(fn);
  },
});

export const fuente: Fuente = MODO.fixtures || !main ? fija : conPa(main);

// --- Memoria buscable (docs/diseno/memoria-buscable.md, pedazo 9) ---------------
// El puente (`window.hilos.memoria`) devuelve lo que el main contesta. Acá todo sale normalizado:
// lo que no tiene la forma se descarta o toma el defecto, y ningún error sale como excepción (vuelve
// `{ ok: false, error }` con el texto legible). Los modelos se listan acá a mano: `electron/memoria-config.ts`
// no se importa desde la ventana (trae `node:fs`).

/** Resultado de una llamada a la memoria: lo normalizado o un error legible. */
export type Resultado<T> = { ok: true; datos: T } | { ok: false; error: string };

const MODELOS_MEMORIA_VISTA: readonly ModeloMemoria[] = ["embeddinggemma-300m", "multilingual-e5-small"];
const FUENTES_MEMORIA: readonly FuenteMemoria[] = ["hilo", "memoria", "tablero", "doc"];
const SIN_MEMORIA = "La memoria buscable no está disponible en esta ventana.";

const objeto = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const texto = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string" && s.trim() !== "") : []);
const numero = (x: unknown, defecto: number) => (typeof x === "number" && Number.isFinite(x) ? x : defecto);
const modeloDe = (x: unknown): ModeloMemoria => (MODELOS_MEMORIA_VISTA.includes(x as ModeloMemoria) ? (x as ModeloMemoria) : MODELOS_MEMORIA_VISTA[0]);

/** Un acierto con ruta y fragmento de texto; el resto de los campos viene del main tal cual. */
function aciertoDe(x: unknown): AciertoMemoria | null {
  const h = objeto(x);
  if (!h || typeof h.ruta !== "string" || typeof h.fragmento !== "string") return null;
  return { ...h, maquina: typeof h.maquina === "string" ? h.maquina : "" } as unknown as AciertoMemoria;
}

/** La respuesta de `memoria:buscar`: modo válido, aciertos con forma y nombres de máquinas que no contestaron. */
export function respuestaMemoriaDe(x: unknown): RespuestaBusqueda {
  const r = objeto(x) ?? {};
  const resultados = Array.isArray(r.resultados) ? r.resultados.map(aciertoDe).filter((h): h is AciertoMemoria => h !== null) : [];
  return { activa: r.activa === true, modo: r.modo === "hibrido" ? "hibrido" : "palabras", resultados, sin_respuesta: texto(r.sin_respuesta) };
}

/** Lo que se ve del estado del índice (`memoria:estado`), con el defecto apagado si la forma no cuadra. */
export function estadoMemoriaDe(x: unknown): EstadoMemoria {
  const e = objeto(x) ?? {};
  const i = objeto(e.indice);
  const s = objeto(e.servicio);
  return {
    activa: e.activa === true,
    modelo: modeloDe(e.modelo),
    indice: i
      ? { documentos: objeto(i.documentos) ?? {}, fragmentos: numero(i.fragmentos, 0), sinVector: numero(i.sinVector, 0) }
      : null,
    ultima_barrida: numero(e.ultima_barrida, 0),
    servicio: s ? (s as unknown as EstadoServicio) : null,
    embebedor: typeof e.embebedor === "string" ? e.embebedor : "apagado",
  };
}

/** La config que se ve en la ventana: lo que `memoria:configLeer` contesta, sin los campos que no toca. */
export function configMemoriaDe(x: unknown): ConfigVistaMemoria {
  const c = objeto(x) ?? {};
  return { activada: c.activada === true, modelo: modeloDe(c.modelo), carpetasExtra: texto(c.carpetasExtra), raices: texto(c.raices) };
}

/** Sólo los campos válidos de un cambio de config: lo demás no sale hacia el main (que los ignora igual). */
export function cambiosConfigMemoria(x: Partial<ConfigVistaMemoria>): Partial<ConfigVistaMemoria> {
  const sale: Partial<ConfigVistaMemoria> = {};
  if (typeof x.activada === "boolean") sale.activada = x.activada;
  if (MODELOS_MEMORIA_VISTA.includes(x.modelo as ModeloMemoria)) sale.modelo = x.modelo;
  if (x.carpetasExtra !== undefined) sale.carpetasExtra = texto(x.carpetasExtra);
  if (x.raices !== undefined) sale.raices = texto(x.raices);
  return sale;
}

/** Llama al puente de la memoria: sin el puente o con un error, vuelve `{ ok: false, error }` legible. */
async function llamarMemoria<T>(f: (m: NonNullable<Main["memoria"]>) => Promise<unknown>, normalizar: (x: unknown) => T): Promise<Resultado<T>> {
  const m = main?.memoria;
  if (!m) return { ok: false, error: SIN_MEMORIA };
  try {
    return { ok: true, datos: normalizar(await f(m)) };
  } catch (e) {
    return { ok: false, error: mensaje(e) };
  }
}

/** Busca en la memoria (híbrida si hay vectores; sólo palabras si no). La consulta va recortada y las fuentes sólo si son de las conocidas. */
export function buscarMemoria(q: { consulta: string; fuentes?: readonly FuenteMemoria[]; proyecto?: string; desde?: number; limite?: number }): Promise<Resultado<RespuestaBusqueda>> {
  const pedido: ConsultaMemoria = { consulta: q.consulta.trim().slice(0, 2000) };
  const fuentes = (q.fuentes ?? []).filter((f): f is FuenteMemoria => FUENTES_MEMORIA.includes(f));
  if (fuentes.length) pedido.fuentes = fuentes;
  if (q.proyecto) pedido.proyecto = q.proyecto;
  if (typeof q.desde === "number") pedido.desde = q.desde;
  if (typeof q.limite === "number") pedido.limite = q.limite;
  return llamarMemoria((m) => m.buscar(pedido), respuestaMemoriaDe);
}

export function estadoMemoria(): Promise<Resultado<EstadoMemoria>> {
  return llamarMemoria((m) => m.estado(), estadoMemoriaDe);
}

/** Reindexa las fuentes; `completo` borra el índice y lo rehace desde los archivos. */
export function reindexarMemoria(completo = false): Promise<Resultado<{ ok: boolean; activa: boolean }>> {
  return llamarMemoria(
    (m) => m.reindexar(completo ? { completo: true } : undefined),
    (x) => {
      const r = objeto(x) ?? {};
      return { ok: r.ok === true, activa: r.activa === true };
    },
  );
}

export function leerConfigMemoria(): Promise<Resultado<ConfigVistaMemoria>> {
  return llamarMemoria((m) => m.configLeer(), configMemoriaDe);
}

/** Guarda sólo los cambios válidos y devuelve la config tal como quedó. */
export function guardarConfigMemoria(cambios: Partial<ConfigVistaMemoria>): Promise<Resultado<ConfigVistaMemoria>> {
  return llamarMemoria((m) => m.configGuardar(cambiosConfigMemoria(cambios)), configMemoriaDe);
}
