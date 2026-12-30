// El contrato entre motores de trama en dos máquinas: qué se hace con cada canal y
// cada evento, y el saludo con el que se reconocen. Sin estado ni efectos: lo usan nucleo.ts, quien junta
// (maquinas.ts) y el transporte (maquina-cliente.ts), y lo prueba tests/nucleo.test.ts.
import { createHash } from "node:crypto";
import type { EstadoPedido, Motivo, PedidoRemoto } from "./workers-remotos.ts";

/**
 * Trama en dos máquinas: qué hace con cada canal la trama que junta a las otras.
 * "juntar": se le pide a cada máquina y se unen las respuestas (cada fila con su `maquina`).
 * "maquina": va sólo al motor de la máquina de la fila (el `maquina` del hilo o del líder, o el prefijo del id).
 * "local": lo contesta esta máquina sola (sus preferencias, su pantalla, su estado propio).
 * Todo canal que se pide (núcleo, ventana, preload) tiene que estar acá: lo comprueba tests/nucleo.test.ts.
 * Sin otra máquina configurada nadie mira esto: todo es local, como siempre.
 */
export type Ruta = "juntar" | "maquina" | "local";
export const RUTAS: Readonly<Record<string, Ruta>> = {
  // Lo que se ve en la barra: las filas de las dos máquinas.
  "statusline:leer": "juntar",
  "hilos:leer": "juntar",
  "hilos:completa": "juntar",
  "hilos:guardados": "juntar",
  "compactando:leer": "juntar",
  "subagentes:leer": "local",
  "subagentes:informe": "local",
  "orquestador:listar": "local",
  "orquestador:encargar": "local",
  // Pedidos de sudo: el motor/MCP pide (`sudo:pedir`) y la ventana o el celular en tailnet aprueban/rechazan.
  "sudo:pedir": "local",
  "sudo:pendientes": "local",
  "sudo:historial": "local",
  "sudo:archivos": "local",
  "sudo:aprobar": "local",
  "sudo:rechazar": "local",
  // Lo que espera sudo, con los comandos del tablero de esta máquina.
  "sudo:espera": "local",
  "sudo:aprobarTablero": "local",
  "sudo:rechazarTablero": "local",
  "sudo:destrabar": "local",
  "lider:colas": "juntar",
  "tablero:leer": "juntar",
  "tablero:esperan": "juntar",
  // La memoria buscable: se busca en las dos; su índice, su config y reindexar son de cada máquina.
  "memoria:buscar": "juntar",
  "memoria:estado": "local",
  "memoria:reindexar": "local",
  "memoria:configLeer": "local",
  "memoria:configGuardar": "local",
  // Lo que se le hace a una fila: a su máquina.
  "lider:nuevo": "maquina",
  "lider:mandar": "maquina",
  "lider:mandarYa": "maquina",
  "lider:archivo": "maquina",
  "lider:parar": "maquina",
  "lider:frenarTarea": "maquina",
  "lider:modo": "maquina",
  "lider:cuenta": "maquina",
  "lider:ausencia": "maquina",
  "lider:limpio": "maquina",
  "lider:escribiendo": "maquina",
  "lider:extras": "maquina",
  "lider:permiso": "maquina",
  "lider:pendientes": "maquina",
  "lider:foto": "maquina",
  "lider:estilo": "maquina",
  "lider:cerrar": "maquina",
  "lider:retomar": "maquina",
  "lider:rebobinar": "maquina",
  "lider:ramificar": "maquina",
  "lider:seguirCon": "maquina",
  "lider:revisarPlan": "maquina",
  "lider:revisores": "maquina",
  "lider:revisionDe": "maquina",
  "lider:revisionCancelar": "maquina",
  "lider:revisionReintentar": "maquina",
  "lider:revisionDescartar": "maquina",
  "debate:iniciar": "maquina",
  "debate:estado": "maquina",
  "debate:responder": "maquina",
  "debate:cortar": "maquina",
  "debate:cancelar": "maquina",
  "debate:descartar": "maquina",
  "lider:cierres": "local",
  "lider:cierreRetomar": "local",
  "lider:puntos": "maquina",
  "lider:puntoDif": "maquina",
  "lider:puntoVolver": "maquina",
  "lider:conversacion": "maquina",
  "lider:marcas": "maquina",
  "lider:mirar": "maquina",
  "lider:visto": "maquina",
  "lider:traer": "maquina",
  "lider:encolar": "maquina",
  "lider:colaSeleccion": "maquina",
  "lider:colaQuitar": "maquina",
  "lider:colaEditar": "maquina",
  "lider:colaOrden": "maquina",
  "lider:colaRetener": "maquina",
  "lider:colaYa": "maquina",
  // El MCP de Trama de esta máquina (cli/mcp-trama.ts) le deja un mensaje a un líder de esta máquina.
  "lider:encolarAgente": "local",
  "lider:listarAgente": "local",
  "lider:leerAgente": "local",
  "lider:abrirAgente": "local",
  "lider:contestarAgente": "local",
  // Lo programado y lo pospuesto es de esta máquina (sus líderes): no se junta con el de la otra.
  "programados:leer": "local",
  "programados:programar": "local",
  "programados:quitar": "local",
  "programados:reprogramar": "local",
  "programados:posponer": "local",
  "programados:despertar": "local",
  "pa:cerrar": "maquina",
  "pa:hilo": "maquina",
  "pa:parar": "maquina",
  "pa:rama": "maquina",
  "pa:lanzar": "maquina",
  "workers:relanzar": "local",
  "workers:seguirCon": "local",
  "ramas:brief": "maquina",
  // La orquestación de `pa`: las lecciones y AGENTS.md son de esta máquina; auditar va a la del worker.
  "orq:auditar": "maquina",
  "limpieza:leer": "local",
  "limpieza:guardar": "local",
  "limpieza:ver": "local",
  "limpieza:aplicar": "local",
  "orq:lecciones": "local",
  "orq:podaTexto": "local",
  "orq:leccionesLeer": "local",
  "orq:leccionesGuardar": "local",
  "orq:agentsMd": "local",
  // Unificar instrucciones y el nombre para mostrar de los proyectos: archivos y registry de esta máquina.
  "orq:mdEstado": "local",
  "orq:mdPlan": "local",
  "orq:mdAplicar": "local",
  "orq:mdFusionar": "local",
  "orq:agentsLeer": "local",
  "orq:agentsGuardar": "local",
  "proyectos:lista": "maquina",
  "proyectos:renombrar": "local",
  "proyectos:logo": "local",
  "proyectos:borrarVista": "local",
  "proyectos:quitar": "local",
  "proyectos:reactivar": "local",
  "proyectos:papelera": "local",
  "hilo:retomar": "maquina",
  "hilo:pasar": "maquina",
  "salud:arreglar": "maquina",
  "tablero:responder": "maquina",
  "tablero:mover": "maquina",
  "tablero:cerrar": "maquina",
  "tablero:tirar": "maquina",
  "tablero:tildar": "maquina",
  "tablero:posponer": "maquina",
  "tablero:agregar": "maquina",
  // De esta máquina: el uso es de la misma cuenta, el consumo y el historial no se juntan.
  "maquina:saludo": "local",
  // Qué máquinas hay y cómo están, para el ícono y el "sin conexión" de la barra (M3): lo que ve esta trama.
  "maquinas:leer": "local",
  // Las otras máquinas de maquinas.json (Ajustes y el primer arranque): el archivo es de esta máquina, y la lista de la tailnet también.
  "maquinas:config": "local",
  "maquinas:guardar": "local",
  "maquinas:equipos": "local",
  // Los modelos que agrega modelos.json (Gemini, Ollama, el líder por defecto): el archivo es de esta máquina.
  "modelos:config": "local",
  // El nombre del dueño sale del perfil de esta máquina.
  "dueno:nombre": "local",
  "statusline:sincronizar": "local",
  "salud:leer": "local",
  // Lo que le pasó a Trama en esta máquina (electron/salud-eventos.ts).
  "salud:eventos": "local",
  "auto:leer": "local",
  "auto:prender": "local",
  // Ajustes y el acceso del celular: el plan, la red de seguridad y remoto.json son de esta máquina.
  "ajustes:leer": "local",
  "ajustes:guardar": "local",
  "planDia:leer": "local",
  "planDia:fijar": "local",
  "remoto:leer": "local",
  "remoto:guardar": "local",
  "remoto:permitir": "local",
  "contexto:umbral": "local",
  "medicion:leer": "local",
  "claudeCode:listar": "local",
  // El historial de chats (archivados y cerrados) y su borrado: del disco de esta máquina.
  "historialChats:listar": "local",
  "historialChats:borrar": "local",
  // Una imagen que nombra un mensaje: se lee de esta máquina o, si viene con máquina, de la máquina del chat (sólo imágenes, validadas allá).
  "imagen:leer": "maquina",
  // Un archivo de la actividad de un worker (archivo-ver.ts): también se lee de esta máquina.
  "archivo:ver": "local",
  "medio:motivo": "local",
  // Si un nombre suelto del chat existe en una carpeta de esta máquina (archivo-existe.ts): también se mira acá, nunca en otra.
  "archivo:existen": "local",
  // Las últimas líneas de la salida de una tarea de fondo del líder (tarea-salida.ts): también se lee de esta máquina.
  "tarea:salida": "local",
  // El registro de cambios (registro-cambios.ts): los repos y el estado de `pa` de esta máquina.
  "registro:leer": "local",
  "registro:cambios": "local",
  "registro:chat": "local",
  "historial:consultar": "local",
  "historial:arranque": "local",
  "historial:medir": "local",
  "routing:guardar": "local",
  // La config de modelos (`~/.config/trama/modelos.json`) es de esta máquina, como el resto de Ajustes.
  "modelos:leer": "local",
  "modelos:efectivo": "local",
  "modelos:compacta": "local",
  "modelos:guardar": "local",
  "modelos:cambiar": "local",
  // La orquestación y las reglas de los líderes: lo de esta máquina.
  "orquestacion:estado": "local",
  "orquestacion:reglas": "local",
  "modelos:sondear": "local",
  "modelos:bajar": "local",
  "modelos:cancelarBajada": "local",
  "modelos:bajadas": "local",
  "modelos:entorno": "local",
  // DeepSeek Harness: instalado o no, sus API keys y la prueba de cada proveedor son de esta máquina.
  "dsh:estado": "local",
  "dsh:instalar": "local",
  "dsh:clave": "local",
  "dsh:probar": "local",
  // Los créditos de API de Claude: la clave, el interruptor y la cuenta son de esta máquina.
  "creditos:leer": "local",
  "creditos:clave": "local",
  "creditos:modo": "local",
  "creditos:dia": "local",
  "creditos:reiniciar": "local",
  // Conectores (servidores MCP propios): de esta máquina, como el resto de Ajustes.
  "mcp:estado": "local",
  "mcp:lista": "local",
  "mcp:guardar": "local",
  "mcp:quitar": "local",
  "mcp:apagados": "local",
  "mcp:fijarApagado": "local",
  "conectores:inventario": "local",
  "conectores:alternar": "local",
  // El panel de contexto: el desglose y los subagentes salen del transcript, así que los contesta la máquina de la fila (la dice el prefijo
  // del id). El apagado global es de cada máquina (su config).
  "contexto:desglose": "maquina",
  "contexto:previa": "local",
  "contexto:auditar": "local",
  "contexto:auditoria": "local",
  "contexto:aplicarHallazgo": "local",
  "contexto:capturarBase": "local",
  "contexto:subagentes": "maquina",
  // La bitácora de un líder (panel «Misión»): el archivo está en la máquina donde corre el líder (la dice el prefijo del id).
  "sesion:leer": "maquina",
  "skills:catalogo": "local",
  "apagados:leer": "local",
  "apagados:fijar": "local",
  "presets:leer": "local",
  "presets:guardar": "local",
  "plugins:catalogos": "local",
  "plugins:agregarCatalogo": "local",
  "plugins:instalar": "local",
  "plugins:quitar": "local",
  // Descubrir skills y conectores MCP (descubrir.ts): baja, cachea e instala en esta máquina.
  "descubrir:catalogo": "local",
  "descubrir:previa": "local",
  "descubrir:instalar": "local",
  "reparto:tabla": "local",
  "planes:leer": "local",
  "curva:leer": "local",
  "aa:estado": "local",
  "aa:refrescar": "local",
  "opencode:estado": "local",
  "opencode:actualizar": "local",
  "opencode:plan": "local",
  "opencode:planGuardar": "local",
  "nvidia:estado": "local",
  "nvidia:modelos": "local",
  "nvidia:probar": "local",
  "leidos:leer": "local",
  "leidos:marcar": "local",
  "presencia:tocar": "local",
  "nombres:leer": "juntar",
  "nombres:titulo": "maquina",
  "nombres:proyecto": "local",
  "nombres:oculto": "local",
  // El fijado vive en la máquina del chat; si no se puede ahora, queda pendiente acá (nombres.ts).
  "nombres:anclar": "maquina",
  "nombres:orden": "local",
  // Los proyectos de la máquina que se elige en el chat nuevo (selector `maquina` en el 1.er argumento; sin él, los de acá).
  "proyectos:carpetas": "maquina",
  "proyectos:nombres": "local",
  "proyectos:titulos": "local",
  "proyectos:iconos": "local",
  "preferencias:leer": "local",
  "preferencias:effort": "local",
  "preferencias:idioma": "local",
  "preferencias:apariencia": "local",
  "preferencias:tiernos": "local",
  "preferencias:avisarEspera": "local",
  "preferencias:sinContestar": "local",
  "preferencias:datosApagado": "local",
  "preferencias:vidrio": "local",
  "preferencias:avisarWorkers": "local",
  "preferencias:terminalAgentes": "local",
  "preferencias:avisoLider": "local",
  "preferencias:cacheVencida": "local",
  "preferencias:consumo": "local",
  "preferencias:bienvenidaPendiente": "local",
  "preferencias:bienvenida": "local",
  "preferencias:guias": "local",
  "preferencias:guiasOp": "local",
  // Las novedades de la versión de esta Trama (su CHANGELOG y lo que ya se cerró): cada motor las suyas.
  "novedades:leer": "local",
  "novedades:cerrar": "local",
  "consumo:mirar": "local",
  "consumo:soltar": "local",
  // Los pasos de un worker, de su transcript: el de esta máquina (el de otra se pediría a su motor, todavía no).
  "pasos:mirar": "local",
  "pasos:soltar": "local",
  // Lo que hace ahora un worker, para la escena del chat (worker-vivo.ts): lo lee la máquina donde corre.
  "worker:vivo": "maquina",
  // Dictar: Handy y el micrófono de quien pide; el audio se transcribe en el motor al que está conectada la ventana.
  "dictado:transcribir": "local",
  "dictado:modelos": "local",
  "dictado:elegirModelo": "local",
  // Los modelos locales son los de la GPU de esta máquina (cada motor la suya): nunca se juntan ni se enrutan.
  "locales:leer": "local",
  "locales:guardar": "local",
  "locales:probar": "local",
  "locales:detectar": "local",
  "locales:prender": "local",
  "locales:apagar": "local",
  "vram:leer": "local",
  "vram:liberar": "local",
  "lider:comandos": "local",
  "lider:estilos": "local",
  "bitacora:escribir": "local",
  // La PC que la otra máquina prende (electron/pc-estado.ts): de la otra máquina sola, nunca se junta ni se enruta.
  "pc:leer": "local",
  "pc:prender": "local",
  "reinicio:leer": "local",
  "reinicio:pedir": "local",
  "reinicio:cancelar": "local",
  "borradores:leer": "local",
  "borradores:guardar": "local",
  "borradores:imagen": "local",
  "pendientes:leer": "local",
  "pendientes:guardar": "local",
  "claude:version": "local",
  "claude:descartar": "local",
  "claude:actualizar": "local",
  "claude:reiniciar": "local",
  "agy:version": "local",
  "agy:descartar": "local",
  "agy:actualizar": "local",
  "codex:version": "local",
  "codex:descartar": "local",
  "codex:actualizar": "local",
  "trama:version": "local",
  "trama:buscar": "local",
  "trama:descartar": "local",
  "trama:actualizar": "local",
  "trama:cancelarEspera": "local",
  "trama:limpiar": "local",
  "trama:actualizacion": "local",
  "trama:ocupacion": "local",
  "trama:equipo": "local",
  "trama:reiniciarVentana": "local",
  "trama:notas": "local",
  "trama:anterior": "local",
  "trama:volverAnterior": "local",
  "trama:avisoVuelta": "local",
  "trama:avisoPath": "local",
  "setup:estado": "local",
  "cuentas:estado": "local",
  "cuentas:lista": "local",
  "cuentas:agregar": "local",
  "cuentas:renombrar": "local",
  "cuentas:quitar": "local",
  "cuentas:login": "local",
  "cuentas:limiteReset": "local",
  "cuentas:plan": "local",
  "cuentas:preferir": "local",
  "grok:estado": "local",
  "grok:conectar": "local",
  "grok:cancelar": "local",
  "grok:salir": "local",
  "setup:descartar": "local",
  // La pantalla de la PC (ventana-canales.ts, bench.ts): no existen en un motor sin ventana.
  "app:salir": "local",
  "app:pararTodo": "local",
  "lider:ocupados": "local",
  "bandeja:textos": "local",
  "espera:estado": "local",
  "espera:notificar": "local",
  "portapapeles:texto": "local",
  "carpeta:elegir": "local",
  "archivo:elegirLogo": "local",
  "archivo:abrir": "local",
  "archivo:abrirCarpeta": "local",
  "archivo:guardarComo": "local",
  "ventana:captura": "local",
  "privado:estado": "local",
  "privado:crear": "local",
  "privado:abrir": "local",
  "privado:bloquear": "local",
  "privado:listar": "local",
  "privado:crearProyecto": "local",
  "privado:nuevo": "local",
  "privado:historial": "local",
  "privado:enviar": "local",
  "privado:parar": "local",
  "privado:modo": "local",
  "privado:effort": "local",
  "privado:permiso": "local",
  "privado:consulta-responder": "local",
  "privado:consultas": "local",
  "privado:consultas-ajustar": "local",
  "privado:borrar": "local",
  "privado:renombrar": "local",
  "privado:adjuntar": "local",
  "privado:transcribir": "local",
  "privado:tocar": "local",
  "privado:vista": "local",
  "privado:ajustes": "local",
  "privado:ajustar": "local",
  "privado:cambiarFrase": "local",
  "privado:modelo-info": "local",
  "reporte:armar": "local",
  "reporte:anonimo": "local",
  "reporte:enviar": "local",
  "app:recargar": "local",
  "volver:leer": "local",
  "volver:guardar": "local",
  "volver:anotar": "local",
  "reinicio:marca": "local",
  "lider:ir": "local",
  "lider:ubicable": "local",
  "claude:changelog": "local",
  "bench:modo": "local",
  "bench:listo": "local",
  "bench:cpu": "local",
  "bench:fin": "local",
};

/**
 * Lo que se difunde (`enviar`): "reenviar" sale también del motor de la otra máquina hacia quien junta,
 * con su `maquina`; "local" es de esta máquina sola. Lo comprueba tests/nucleo.test.ts contra el código.
 */
export const EVENTOS: Readonly<Record<string, "reenviar" | "local">> = {
  "hilos:cambio": "reenviar",
  "eventos:pa": "reenviar",
  "eventos:ids": "reenviar",
  "statusline:cambio": "reenviar",
  "compactando:cambio": "reenviar",
  "subagentes:cambio": "local",
  "orquestador:cambio": "local",
  "sudo:cambio": "local",
  "lider:evento": "reenviar",
  "lider:transcript": "reenviar",
  "lider:cola": "reenviar",
  "lider:cierre": "local",
  "debate:turno": "local",
  "programados:cambio": "local",
  "registro:cambio": "local",
  "tablero:cambio": "reenviar",
  "pendientes:cambio": "local",
  "maquinas:cambio": "local",
  "auto:cambio": "local",
  "salud:cambio": "local",
  "claude:version": "local",
  "agy:version": "local",
  "codex:version": "local",
  "trama:version": "local",
  "trama:actualizacion": "local",
  "consumo:cambio": "local",
  "grok:cambio": "local",
  "pasos:cambio": "local",
  "modelos:bajando": "local",
  "modelos:cambio": "local",
  "orquestacion:cambio": "local",
  "reparto:tablaNueva": "local",
  "nombres:orden": "local",
  "nombres:cambio": "reenviar",
  "reinicio:cambio": "local",
  "pc:cambio": "local",
  "workers:aviso": "local",
};

/**
 * La versión del contrato entre motores: subirla al cambiar la forma de un canal que se junta o se enruta.
 * Además el saludo lleva una huella (`huellaDe`): si alguien agrega o mueve un canal que cruza sin subirla, igual se nota.
 */
export const PROTOCOLO = 2;
/** `color`: el que se le eligió a esa máquina (`#rrggbb`), si eligió uno; no cuenta para la compatibilidad. */
export type Saludo = { version: number; protocolo: number; huella: string; maquina: string; color?: string };
/** El canal del saludo: la primera pregunta de quien junta a otra máquina. */
export const CANAL_SALUDO = "maquina:saludo";
/** Qué se le puede hacer a otra máquina según su saludo (`compatible`). */
export type Acceso = "si" | "leer" | "no";
/**
 * El canal interno de los workers en otra máquina (docs/diseno/workers-en-otra-maquina.md). No es de la ventana ni se junta ni se
 * enruta, por eso no está en `RUTAS` ni entre los manejadores del IPC: lo atienden `llamarRemoto` (sólo la tailnet: lanzar,
 * consultar, bandeja y acusar) y `llamarLocal` (sólo el socket local: lo que el origen le pide a su propio motor). Va en la huella
 * para que sólo se hable con un motor que lo conoce. Sin `TRAMA_WORKERS_REMOTOS=1` no existe.
 */
export const CANAL_WORKERS = "workers:entreMaquinas";

/** Lo que viaja de una máquina a otra: cada pedido lleva el saludo de quien lo manda. */
export type OpEntreMaquinas = { saludo: Saludo } & (
  | { op: "lanzar"; pedido: PedidoRemoto }
  | { op: "consultar"; pedido: string }
  | { op: "bandeja" }
  | { op: "acusar"; claves: string[] }
);
/** Lo que se le pide al motor propio por su socket local. */
export type OpLocalWorkers =
  | { op: "enviar"; maquina: string; pedido: Omit<PedidoRemoto, "id"> & { id?: string } }
  | { op: "estado"; maquina: string; pedido: string }
  | { op: "encargos"; jefe?: string };

/** Un encargo como lo guarda la máquina de origen. `confirmacion-pendiente`: la otra todavía no contestó. */
export type Encargo = {
  maquina: string;
  pedido: string;
  proyecto: string;
  jefe_id: string;
  /** `""` hasta que la otra máquina contesta. */
  corrida: string;
  estado: EstadoPedido | "confirmacion-pendiente";
  /** epoch ms de lo último que se supo (o de cuando se anotó). */
  actualizado: number;
};
export type MotivoWorkers = Motivo | "no-autorizado" | "incompatible" | "maquina-desconocida" | "no-es-lider";

/**
 * Lo que cruza y no cuenta para la huella: los fijados. Un motor anterior ya contesta estos canales igual (ignora la hora), así que
 * juntarlos no puede dejar en sólo lectura a dos máquinas con versiones distintas. Acá sólo va lo que cumple eso.
 */
const SIN_HUELLA: ReadonlySet<string> = new Set(["nombres:leer", "nombres:anclar", "nombres:cambio"]);

/**
 * 12 hex del sha256 de lo que cruza entre máquinas: los canales "juntar" y "maquina", los eventos "reenviar" y el canal
 * interno. Lo "local" no entra: una versión que sólo agrega un canal propio de cada máquina sigue hablando con la anterior.
 */
export function huellaDe(rutas: Readonly<Record<string, Ruta>>, eventos: Readonly<Record<string, "reenviar" | "local">>): string {
  const cruzan = (t: Readonly<Record<string, string>>) =>
    Object.entries(t)
      .filter(([canal, que]) => que !== "local" && !SIN_HUELLA.has(canal))
      .sort();
  return createHash("sha256")
    .update(JSON.stringify([cruzan(rutas), cruzan(eventos), CANAL_WORKERS]))
    .digest("hex")
    .slice(0, 12);
}
/** Va en el saludo. */
export const HUELLA = huellaDe(RUTAS, EVENTOS);
/**
 * Qué se puede con la otra máquina según su saludo: "si", todo; "leer", sólo mirarla (otro build: sus filas
 * se ven pero nada se le manda); "no", no es un motor de trama o no se entiende lo que dice.
 */
export function compatible(otro: unknown): Acceso {
  const o = otro as Partial<Saludo> | null;
  if (!o || typeof o !== "object" || o.version !== 1 || typeof o.protocolo !== "number" || typeof o.huella !== "string") return "no";
  return o.protocolo === PROTOCOLO && o.huella === HUELLA ? "si" : "leer";
}
