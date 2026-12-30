// Preload sandboxeado (CommonJS a la fuerza): lo único que ve el frontend del
// proceso main pasa por `window.hilos` y `window.trama.privado`.
import { contextBridge, ipcRenderer } from "electron";
// Sólo tipos: un preload con sandbox no puede cargar otro archivo. Los canales salen de la lista única (electron/canales/contrato.ts):
// uno que no esté ahí no compila, y tests/canales.test.ts comprueba que cada uno de la lista se usa acá.
import type { CanalEnvio, CanalEvento, CanalInvoke } from "./canales/contrato.ts";

/** Pedirle algo al main por un canal de la lista. */
const invocar = (canal: CanalInvoke, ...args: unknown[]): Promise<any> => (CON_MODELO.includes(canal) ? conPago(canal, args[0] as Pedido) : ipcRenderer.invoke(canal, ...args));

/** Los canales que ponen un modelo (la misma lista que `CANALES_CON_MODELO` de pago-celular.ts, que acá no se puede importar). */
const CON_MODELO: readonly CanalInvoke[] = ["lider:mandar", "lider:mandarYa", "lider:encolar", "lider:colaSeleccion", "lider:rebobinar", "lider:retomar", "lider:traer", "programados:programar", "lider:nuevo", "lider:ramificar", "lider:seguirCon", "lider:revisarPlan", "debate:iniciar", "workers:seguirCon", "pa:lanzar", "orq:auditar"];
type Pedido = { sid?: unknown; pagoConfirmado?: string[] };
/** La pregunta «se paga aparte, ¿usarlo?» la pone la ventana (src/hilo/PreguntaPago.tsx). */
let preguntarPago: ((x: { modelo: string; canal: string; sid: string | null }) => Promise<boolean>) | null = null;
/** El motor rechaza con `main.pagoSinConfirmar` lo que pide un modelo de pago sin confirmar: se pregunta y, si sí, va el mismo pedido con la marca. */
async function conPago(canal: CanalInvoke, x: Pedido): Promise<any> {
  for (let pedido = x; ; ) {
    try {
      return await ipcRenderer.invoke(canal, pedido);
    } catch (e) {
      const dato = /main\.pagoSinConfirmar\u0001(\{[^\u0001]*\})/.exec(String((e as Error)?.message ?? e))?.[1];
      const modelo: unknown = dato ? JSON.parse(dato).id : null;
      const ya = pedido.pagoConfirmado ?? [];
      const sid = typeof pedido.sid === "string" ? pedido.sid : null;
      if (typeof modelo !== "string" || ya.includes(modelo) || !preguntarPago || !(await preguntarPago({ modelo, canal, sid }))) throw e;
      pedido = { ...pedido, pagoConfirmado: [...ya, modelo] };
    }
  }
}

/** Suscribirse a un canal del main; devuelve cómo desuscribirse. */
const oir = (canal: CanalEvento) => (fn: (dato: unknown) => void) => {
  const f = (_e: unknown, dato: unknown) => fn(dato);
  ipcRenderer.on(canal, f);
  return () => {
    ipcRenderer.off(canal, f);
  };
};

const puente = {
  /** Quién hace la pregunta de un modelo que se paga aparte. */
  pago: { alPreguntar: (fn: NonNullable<typeof preguntarPago>): void => void (preguntarPago = fn) },
  bench: {
    modo: (): Promise<boolean> => invocar("bench:modo"),
    listo: (): Promise<number> => invocar("bench:listo"),
    cpu: (): Promise<unknown> => invocar("bench:cpu"),
    fin: (reporte: unknown): Promise<void> => invocar("bench:fin", reporte),
  },
  statusline: {
    leer: (): Promise<unknown> => invocar("statusline:leer"),
    sincronizar: (): Promise<unknown> => invocar("statusline:sincronizar"),
    alCambiar: oir("statusline:cambio"),
  },
  hilos: {
    leer: (): Promise<unknown> => invocar("hilos:leer"),
    /** La última lista entera (si se perdió el hilo de las diferencias de `alCambiar`). */
    completa: (): Promise<unknown> => invocar("hilos:completa"),
    guardados: (): Promise<unknown> => invocar("hilos:guardados"),
    alCambiar: oir("hilos:cambio"),
    /** Los ids que nombró cada tanda nueva de `eventos.jsonl`. */
    alEvento: oir("eventos:ids"),
    /** Cada línea nueva: un worker que arranca o se frena (`EventoPa`). */
    alEventoPa: oir("eventos:pa"),
  },
  presencia: {
    tocar: (): Promise<unknown> => invocar("presencia:tocar"),
  },
  leidos: {
    leer: (): Promise<unknown> => invocar("leidos:leer"),
    marcar: (id: string, ts: number): Promise<void> => invocar("leidos:marcar", id, ts),
  },
  nombres: {
    leer: (): Promise<unknown> => invocar("nombres:leer"),
    titulo: (id: string, titulo: string): Promise<void> => invocar("nombres:titulo", id, titulo),
    proyecto: (sid: string, slug: string | null, fijada?: boolean): Promise<void> => invocar("nombres:proyecto", sid, slug, fijada),
    oculto: (slug: string, si: boolean): Promise<void> => invocar("nombres:oculto", slug, si),
    anclar: (sid: string, si: boolean): Promise<void> => invocar("nombres:anclar", sid, si),
    orden: (orden: unknown): Promise<void> => invocar("nombres:orden", orden),
    alOrden: oir("nombres:orden"),
    alCambiar: oir("nombres:cambio"),
  },
  /** Los slugs del registry (Mover a proyecto…). */
  carpetas: (maquina?: string): Promise<unknown> => invocar("proyectos:carpetas", ...(maquina ? [{ maquina }] : [])),
  /** Cada nombre del registry con el slug de su carpeta (Iniciar una tarea del tablero). */
  slugsPorNombre: (): Promise<unknown> => invocar("proyectos:nombres"),
  preferencias: {
    leer: (): Promise<unknown> => invocar("preferencias:leer"),
    effort: (modelo: string, effort: string): Promise<void> => invocar("preferencias:effort", modelo, effort),
    idioma: (idioma: string): Promise<void> => invocar("preferencias:idioma", idioma),
    apariencia: (a: unknown): Promise<void> => invocar("preferencias:apariencia", a),
    tiernos: (si: boolean): Promise<void> => invocar("preferencias:tiernos", si),
    avisarEspera: (si: boolean): Promise<void> => invocar("preferencias:avisarEspera", si),
    sinContestar: (c: unknown): Promise<unknown> => invocar("preferencias:sinContestar", c),
    datosApagado: (proveedor: string, si: boolean): Promise<unknown> => invocar("preferencias:datosApagado", proveedor, si),
    vidrio: (si: boolean): Promise<void> => invocar("preferencias:vidrio", si),
    avisarWorkers: (si: boolean): Promise<void> => invocar("preferencias:avisarWorkers", si),
    terminalAgentes: (t: string): Promise<void> => invocar("preferencias:terminalAgentes", t),
    avisoLider: (v: string): Promise<void> => invocar("preferencias:avisoLider", v),
    cacheVencida: (v: string): Promise<void> => invocar("preferencias:cacheVencida", v),
    consumo: (si: boolean): Promise<void> => invocar("preferencias:consumo", si),
    bienvenidaPendiente: (): Promise<boolean> => invocar("preferencias:bienvenidaPendiente"),
    bienvenida: (si: boolean): Promise<void> => invocar("preferencias:bienvenida", si),
    guias: (): Promise<unknown> => invocar("preferencias:guias"),
    guiasOp: (op: unknown): Promise<unknown> => invocar("preferencias:guiasOp", op),
  },
  /** Las novedades de cada versión: el CHANGELOG del build y la última que se cerró con «Listo». */
  novedades: {
    leer: (idioma?: string): Promise<unknown> => invocar("novedades:leer", idioma),
    cerrar: (version: string, cual?: "queCambio"): Promise<void> => invocar("novedades:cerrar", version, cual),
  },
  planDia: {
    leer: (): Promise<unknown> => invocar("planDia:leer"),
    fijar: (modo: string, hasta?: string): Promise<unknown> => invocar("planDia:fijar", modo, hasta),
  },
  /** El panel de consumo (a la derecha): lo que consumió cada modelo y cómo va cada sesión. */
  consumo: {
    mirar: (pedido: unknown): Promise<unknown> => invocar("consumo:mirar", pedido),
    soltar: (): Promise<void> => invocar("consumo:soltar"),
    alCambiar: oir("consumo:cambio"),
  },
  /** Lo que hace ahora un worker (electron/worker-vivo.ts), sin validar; `null` si no hay nada que leer. */
  workerVivo: (x: string | { id: string; salida: string; comando: string | null }): Promise<unknown> => invocar("worker:vivo", x),
  /** Los pasos de un worker (la vista de worker): `mirar` contesta la vista entera, después llegan los cambios por lotes. */
  pasos: {
    mirar: (id: string, adelantar?: boolean): Promise<unknown> => invocar("pasos:mirar", id, adelantar),
    soltar: (): Promise<void> => invocar("pasos:soltar"),
    alCambiar: oir("pasos:cambio"),
  },
  pa: {
    cerrar: (h: unknown): Promise<void> => invocar("pa:cerrar", h),
    hilo: (x: unknown): Promise<unknown> => invocar("pa:hilo", x),
    parar: (id: string): Promise<void> => invocar("pa:parar", id),
  },
  /** slug → `titulo` del registry de cada proyecto que tiene uno. */
  titulos: (): Promise<unknown> => invocar("proyectos:titulos"),
  /** Los proyectos del registry con su nombre para mostrar (electron/proyectos-alias.ts); `renombrar` lo cambia (`null`: lo saca). */
  proyectosNombres: {
    /** `maquina`: los proyectos de otra máquina (el selector del chat nuevo); sin ella, los de acá. */
    lista: (maquina?: string): Promise<unknown> => invocar("proyectos:lista", ...(maquina ? [{ maquina }] : [])),
    renombrar: (slug: string, nombre: string | null): Promise<unknown> => invocar("proyectos:renombrar", slug, nombre),
    /** Guarda el logo elegido a mano (la data URL que devolvió `elegirLogo`); `null`: vuelve al automático. */
    logo: (slug: string, logo: string | null): Promise<unknown> => invocar("proyectos:logo", slug, logo),
    /** «Borrar proyecto…»: lo que muestra el diálogo, quitar de Trama, deshacerlo, y quitar + carpeta a la papelera (nombre escrito; sólo PC). */
    borrarVista: (slug: string): Promise<unknown> => invocar("proyectos:borrarVista", slug),
    quitar: (slug: string): Promise<unknown> => invocar("proyectos:quitar", slug),
    reactivar: (slug: string): Promise<unknown> => invocar("proyectos:reactivar", slug),
    papelera: (slug: string, nombre: string): Promise<unknown> => invocar("proyectos:papelera", slug, nombre),
  },
  /** slug → data URL del logo de cada proyecto que tiene uno (electron/iconos.ts). */
  iconos: (): Promise<unknown> => invocar("proyectos:iconos"),
  dictado: {
    transcribir: (x: unknown): Promise<string> => invocar("dictado:transcribir", x),
    modelos: (): Promise<unknown> => invocar("dictado:modelos"),
    elegirModelo: (id: string): Promise<unknown> => invocar("dictado:elegirModelo", id),
  },
  /** Los modelos locales (electron/locales.ts): su contexto, la cuenta de la VRAM y Probar. */
  locales: {
    leer: (): Promise<unknown> => invocar("locales:leer"),
    guardar: (x: unknown): Promise<unknown> => invocar("locales:guardar", x),
    probar: (x: unknown): Promise<unknown> => invocar("locales:probar", x),
    detectar: (): Promise<unknown> => invocar("locales:detectar"),
    prender: (unit: string): Promise<unknown> => invocar("locales:prender", unit),
    apagar: (unit: string): Promise<unknown> => invocar("locales:apagar", unit),
  },
  /** Quién tiene la GPU y cómo liberarla (electron/vram.ts). */
  vram: {
    leer: (): Promise<unknown> => invocar("vram:leer"),
    liberar: (x: unknown): Promise<unknown> => invocar("vram:liberar", x),
  },
  /** La memoria buscable local (electron/memoria-*.ts, docs/diseno/memoria-buscable.md). */
  memoria: {
    buscar: (x: unknown): Promise<unknown> => invocar("memoria:buscar", x),
    estado: (): Promise<unknown> => invocar("memoria:estado"),
    reindexar: (x?: unknown): Promise<unknown> => invocar("memoria:reindexar", x),
    configLeer: (): Promise<unknown> => invocar("memoria:configLeer"),
    configGuardar: (x: unknown): Promise<unknown> => invocar("memoria:configGuardar", x),
  },
  /** Las conversaciones de Claude Code que no son de Trama (electron/claude-code.ts). */
  claudeCode: {
    listar: (): Promise<unknown> => invocar("claudeCode:listar"),
  },
  /** El historial de chats archivados o cerrados (electron/historial-chats.ts): lista y borrar del todo (el transcript, a la papelera). */
  historialChats: {
    listar: (): Promise<unknown> => invocar("historialChats:listar"),
    borrar: (sid: string): Promise<unknown> => invocar("historialChats:borrar", sid),
  },
  /** Una imagen local que nombra un líder (electron/imagen-local.ts): `{ tipo, datos }` en base64, motivo o `null` si no está. */
  imagen: {
    leer: (ruta: string, maquina?: string, sid?: string, opts?: { ancho?: number; conMotivo?: boolean }): Promise<unknown> =>
      invocar("imagen:leer", ...(opts ? [ruta, maquina ?? "", sid ?? "", opts] : sid ? [ruta, maquina ?? "", sid] : maquina ? [ruta, maquina] : [ruta])),
  },
  /** Un archivo que nombra la actividad de un worker (electron/archivo-ver.ts), sin validar; `null` si ya no está. */
  archivoVer: (ruta: string, sid?: string): Promise<unknown> => invocar("archivo:ver", ...(sid ? [ruta, sid] : [ruta])),
  medioMotivo: (ruta: string, sid?: string): Promise<unknown> => invocar("medio:motivo", ...(sid ? [ruta, sid] : [ruta])),
  /** De cada ruta, si existe y es `"archivo"` o `"carpeta"` (electron/archivo-existe.ts); `null` si no está. */
  archivoExisten: (rutas: string[]): Promise<unknown> => invocar("archivo:existen", rutas),
  /** Las últimas líneas de la salida de una tarea de fondo (electron/tarea-salida.ts), sin validar; `null` si no hay. */
  tareaSalida: (ruta: string): Promise<unknown> => invocar("tarea:salida", ruta),
  lider: {
    nuevo: (x: unknown): Promise<string> => invocar("lider:nuevo", x),
    mandar: (x: unknown): Promise<string | null> => invocar("lider:mandar", x),
    mandarYa: (x: unknown): Promise<void> => invocar("lider:mandarYa", x),
    archivo: (x: unknown): Promise<string> => invocar("lider:archivo", x),
    parar: (sid: string): Promise<void> => invocar("lider:parar", sid),
    frenarTarea: (sid: string, tarea: string): Promise<void> => invocar("lider:frenarTarea", sid, tarea),
    modo: (x: unknown): Promise<void> => invocar("lider:modo", x),
    cuenta: (x: unknown): Promise<void> => invocar("lider:cuenta", x),
    ausencia: (x: unknown): Promise<unknown> => invocar("lider:ausencia", x),
    limpio: (sid: string, no?: number): Promise<unknown> => invocar("lider:limpio", sid, ...(no === undefined ? [] : [no])),
    escribiendo: (x: unknown): Promise<unknown> => invocar("lider:escribiendo", x),
    extras: (x: unknown): Promise<unknown> => invocar("lider:extras", x),
    permiso: (x: unknown): Promise<void> => invocar("lider:permiso", x),
    pendientes: (sid: string): Promise<unknown> => invocar("lider:pendientes", sid),
    foto: (sid: string): Promise<unknown> => invocar("lider:foto", sid),
    comandos: (): Promise<unknown> => invocar("lider:comandos"),
    estilos: (): Promise<unknown> => invocar("lider:estilos"),
    estilo: (x: unknown): Promise<unknown> => invocar("lider:estilo", x),
    cerrar: (sid: string, motivo?: string): Promise<void> => invocar("lider:cerrar", sid, motivo),
    retomar: (x: unknown): Promise<unknown> => invocar("lider:retomar", x),
    rebobinar: (x: unknown): Promise<string | null> => invocar("lider:rebobinar", x),
    ramificar: (x: unknown): Promise<string> => invocar("lider:ramificar", x),
    seguirCon: (x: unknown): Promise<string> => invocar("lider:seguirCon", x),
    revisarPlan: (x: unknown): Promise<unknown> => invocar("lider:revisarPlan", x),
    revisores: (ids: string[]): Promise<string[]> => invocar("lider:revisores", ids),
    revisionDe: (sid: string): Promise<unknown> => invocar("lider:revisionDe", sid),
    revisionCancelar: (sid: string): Promise<boolean> => invocar("lider:revisionCancelar", sid),
    revisionReintentar: (sid: string): Promise<unknown> => invocar("lider:revisionReintentar", sid),
    revisionDescartar: (sid: string): Promise<void> => invocar("lider:revisionDescartar", sid),
    /** El debate entre modelos sobre un plan: cada turno y cada cambio de estado (`EventoDebate`, electron/debate-texto.ts). */
    alDebate: oir("debate:turno"),
    debatirPlan: (x: unknown): Promise<unknown> => invocar("debate:iniciar", x),
    debateDe: (sid: string): Promise<unknown> => invocar("debate:estado", sid),
    debateResponder: (x: unknown): Promise<boolean> => invocar("debate:responder", x),
    debateCortar: (sid: string): Promise<void> => invocar("debate:cortar", sid),
    debateCancelar: (sid: string): Promise<void> => invocar("debate:cancelar", sid),
    debateDescartar: (sid: string): Promise<void> => invocar("debate:descartar", sid),
    /** El cierre por cupo en cada chat (tarjeta «Cupo bajo»): lo que hay, el interruptor de retomar solo y los cambios. */
    cierres: (): Promise<unknown> => invocar("lider:cierres"),
    cierreRetomar: (x: unknown): Promise<void> => invocar("lider:cierreRetomar", x),
    alCierre: oir("lider:cierre"),
    puntos: (sid: string): Promise<unknown> => invocar("lider:puntos", sid),
    puntoDif: (x: unknown): Promise<unknown> => invocar("lider:puntoDif", x),
    puntoVolver: (x: unknown): Promise<unknown> => invocar("lider:puntoVolver", x),
    conversacion: (x: unknown): Promise<unknown> => invocar("lider:conversacion", x),
    marcas: (x: unknown): Promise<unknown> => invocar("lider:marcas", x),
    mirar: (sid: string | null): Promise<void> => invocar("lider:mirar", sid),
    visto: (sid: string): Promise<void> => invocar("lider:visto", sid),
    traer: (x: unknown): Promise<unknown> => invocar("lider:traer", x),
    ir: (pid: number): Promise<boolean> => invocar("lider:ir", pid),
    ubicable: (pid: number): Promise<boolean> => invocar("lider:ubicable", pid),
    encolar: (x: unknown): Promise<void> => invocar("lider:encolar", x),
    colaSeleccion: (x: unknown): Promise<void> => invocar("lider:colaSeleccion", x),
    colaQuitar: (x: unknown): Promise<void> => invocar("lider:colaQuitar", x),
    colaEditar: (x: unknown): Promise<void> => invocar("lider:colaEditar", x),
    colaOrden: (x: unknown): Promise<void> => invocar("lider:colaOrden", x),
    colaRetener: (x: unknown): Promise<void> => invocar("lider:colaRetener", x),
    colas: (): Promise<unknown> => invocar("lider:colas"),
    colaYa: (x: unknown): Promise<void> => invocar("lider:colaYa", x),
    alCola: oir("lider:cola"),
    /** Lo que sale del stream de un líder de la app: `{ sid, e }`. */
    alEvento: oir("lider:evento"),
    /** Cambió el transcript del líder mirado (su sid). */
    alTranscript: oir("lider:transcript"),
  },
  /** Mensajes programados y conversaciones pospuestas (electron/programados.ts). */
  programados: {
    leer: (): Promise<unknown> => invocar("programados:leer"),
    programar: (x: unknown): Promise<void> => invocar("programados:programar", x),
    quitar: (id: number): Promise<void> => invocar("programados:quitar", id),
    reprogramar: (x: unknown): Promise<void> => invocar("programados:reprogramar", x),
    posponer: (x: unknown): Promise<void> => invocar("programados:posponer", x),
    despertar: (sid: string): Promise<void> => invocar("programados:despertar", sid),
    alCambio: oir("programados:cambio"),
  },
  /** Qué se fue cambiando en cada proyecto (electron/registro-cambios.ts; los tipos, en registro-contrato.ts), sin validar. */
  registro: {
    leer: (): Promise<unknown> => invocar("registro:leer"),
    cambios: (proyecto: string, cuantos?: number): Promise<unknown> => invocar("registro:cambios", proyecto, cuantos),
    delChat: (sid: string): Promise<unknown> => invocar("registro:chat", sid),
    alCambio: oir("registro:cambio"),
  },
  paneles: {
    ajustes: (): Promise<unknown> => invocar("ajustes:leer"),
    umbralContexto: (): Promise<unknown> => invocar("contexto:umbral"),
    medicion: (): Promise<unknown> => invocar("medicion:leer"),
    historial: (dias: number, rol: string | null): Promise<unknown> => invocar("historial:consultar", dias, rol),
    arranqueMedido: (): Promise<unknown> => invocar("historial:arranque"),
    medirArranque: (): Promise<unknown> => invocar("historial:medir"),
    rama: (accion: string, h: unknown): Promise<unknown> => invocar("pa:rama", accion, h),
    lanzar: (x: unknown): Promise<unknown> => invocar("pa:lanzar", x),
    routing: (cambios: unknown): Promise<unknown> => invocar("routing:guardar", cambios),
    modelos: (): Promise<unknown> => invocar("modelos:leer"),
    efectivoModelos: (): Promise<unknown> => invocar("modelos:efectivo"),
    compactaModelos: (pedidos: { modelo: string; tope: number | null }[]): Promise<unknown> => invocar("modelos:compacta", pedidos),
    guardarModelos: (config: unknown, base?: unknown): Promise<unknown> => invocar("modelos:guardar", config, base),
    cambiarModelos: (cambios: unknown): Promise<unknown> => invocar("modelos:cambiar", cambios),
    sondearOllama: (url: string): Promise<unknown> => invocar("modelos:sondear", url),
    bajarModelo: (url: string, modelo: string): Promise<unknown> => invocar("modelos:bajar", url, modelo),
    cancelarBajada: (url: string, modelo: string): Promise<void> => invocar("modelos:cancelarBajada", url, modelo),
    bajadas: (): Promise<unknown> => invocar("modelos:bajadas"),
    entornoOllama: (): Promise<unknown> => invocar("modelos:entorno"),
    estadoDsh: (): Promise<unknown> => invocar("dsh:estado"),
    instalarDsh: (): Promise<unknown> => invocar("dsh:instalar"),
    claveDsh: (nombre: string, valor: string | null): Promise<unknown> => invocar("dsh:clave", nombre, valor),
    probarDsh: (proveedor: string, url?: string): Promise<unknown> => invocar("dsh:probar", proveedor, url),
    estadoMcp: (x: { motor: string; local?: boolean; fresco?: boolean }): Promise<unknown> => invocar("mcp:estado", x),
    listaMcp: (): Promise<unknown> => invocar("mcp:lista"),
    guardarMcp: (entrada: unknown): Promise<unknown> => invocar("mcp:guardar", entrada),
    quitarMcp: (nombre: string): Promise<unknown> => invocar("mcp:quitar", nombre),
    apagadosMcp: (): Promise<unknown> => invocar("mcp:apagados"),
    fijarApagadoMcp: (nombre: string, apagado: boolean): Promise<unknown> => invocar("mcp:fijarApagado", nombre, apagado),
    inventarioConectores: (): Promise<unknown> => invocar("conectores:inventario"),
    alternarConector: (id: string, activo: boolean): Promise<unknown> => invocar("conectores:alternar", id, activo),
    desgloseContexto: (x: ({ lider: string } | { worker: string } | { subagente: { lider: string; id: string } }) & { fresco?: boolean }): Promise<unknown> => invocar("contexto:desglose", x),
    subagentesContexto: (x: { lider: string }): Promise<unknown> => invocar("contexto:subagentes", x),
    sesionLider: (id: string): Promise<unknown> => invocar("sesion:leer", id),
    previaContexto: (x: { tipo: "lider" | "worker"; proyecto?: string; modelo?: string }): Promise<unknown> => invocar("contexto:previa", x),
    auditarContexto: (x: { proyecto: string; modelo?: string; effort?: string }): Promise<unknown> => invocar("contexto:auditar", x),
    auditoriaContexto: (x: { proyecto: string }): Promise<unknown> => invocar("contexto:auditoria", x),
    aplicarHallazgos: (x: { id: string; hallazgos: string[] }): Promise<unknown> => invocar("contexto:aplicarHallazgo", x),
    capturarBaseContexto: (x: { forzar?: boolean } = {}): Promise<unknown> => invocar("contexto:capturarBase", x),
    catalogoSkills: (x: { q?: string; sid?: string } = {}): Promise<unknown> => invocar("skills:catalogo", x),
    leerApagados: (): Promise<unknown> => invocar("apagados:leer"),
    fijarApagado: (tipo: string, nombre: string, apagado: boolean): Promise<unknown> => invocar("apagados:fijar", tipo, nombre, apagado),
    presets: (): Promise<unknown> => invocar("presets:leer"),
    guardarPresets: (x: unknown): Promise<unknown> => invocar("presets:guardar", x),
    catalogosPlugins: (): Promise<unknown> => invocar("plugins:catalogos"),
    agregarCatalogoPlugins: (repo: string, cuenta?: string): Promise<unknown> => invocar("plugins:agregarCatalogo", repo, cuenta),
    instalarPlugin: (plugin: string, catalogo: string, cuenta?: string): Promise<unknown> => invocar("plugins:instalar", plugin, catalogo, cuenta),
    quitarPlugin: (plugin: string, catalogo: string, cuenta?: string): Promise<unknown> => invocar("plugins:quitar", plugin, catalogo, cuenta),
    catalogoDescubrir: (actualizar?: boolean): Promise<unknown> => invocar("descubrir:catalogo", actualizar === true),
    previaDescubrir: (id: string): Promise<unknown> => invocar("descubrir:previa", id),
    instalarDescubrir: (id: string, huella?: string): Promise<unknown> => invocar("descubrir:instalar", id, huella),
    repartoTabla: (): Promise<unknown> => invocar("reparto:tabla"),
    planes: (): Promise<unknown> => invocar("planes:leer"),
    curva: (): Promise<unknown> => invocar("curva:leer"),
    estadoAA: (): Promise<unknown> => invocar("aa:estado"),
    refrescarAA: (): Promise<unknown> => invocar("aa:refrescar"),
    estadoOpencode: (): Promise<unknown> => invocar("opencode:estado"),
    actualizarOpencode: (): Promise<unknown> => invocar("opencode:actualizar"),
    planOpencode: (): Promise<unknown> => invocar("opencode:plan"),
    guardarPlanOpencode: (plan: string): Promise<unknown> => invocar("opencode:planGuardar", plan),
    creditos: (): Promise<unknown> => invocar("creditos:leer"),
    guardarClaveCreditos: (clave: string): Promise<unknown> => invocar("creditos:clave", clave),
    modoCreditos: (modo: string): Promise<unknown> => invocar("creditos:modo", modo),
    reiniciarCreditos: (): Promise<unknown> => invocar("creditos:reiniciar"),
    diaCreditos: (dia: number | null): Promise<unknown> => invocar("creditos:dia", dia),
    estadoNvidia: (): Promise<unknown> => invocar("nvidia:estado"),
    guardarModelosNvidia: (lista: string[]): Promise<unknown> => invocar("nvidia:modelos", lista),
    probarNvidia: (): Promise<unknown> => invocar("nvidia:probar"),
    alBajar: oir("modelos:bajando"),
    alCambiarModelos: oir("modelos:cambio"),
    alTablaNueva: oir("reparto:tablaNueva"),
    guardarAjustes: (cambio: unknown): Promise<unknown> => invocar("ajustes:guardar", cambio),
    remoto: (): Promise<unknown> => invocar("remoto:leer"),
    guardarRemoto: (config: unknown): Promise<unknown> => invocar("remoto:guardar", config),
    permitirRemoto: (nombre: string): Promise<unknown> => invocar("remoto:permitir", nombre),
    maquinasConfig: (): Promise<unknown> => invocar("maquinas:config"),
    guardarMaquinas: (config: unknown): Promise<unknown> => invocar("maquinas:guardar", config),
    equiposTailnet: (): Promise<unknown> => invocar("maquinas:equipos"),
    brief: (hs: unknown): Promise<unknown> => invocar("ramas:brief", hs),
    limpieza: (): Promise<unknown> => invocar("limpieza:leer"),
    guardarLimpieza: (cambio: unknown): Promise<unknown> => invocar("limpieza:guardar", cambio),
    verLimpieza: (dias: number): Promise<unknown> => invocar("limpieza:ver", dias),
    aplicarLimpieza: (dias: number): Promise<unknown> => invocar("limpieza:aplicar", dias),
    leccionesPendientes: (): Promise<unknown> => invocar("orq:lecciones"),
    textoPoda: (slug: string): Promise<string> => invocar("orq:podaTexto", slug),
    leerLecciones: (slug: string): Promise<string> => invocar("orq:leccionesLeer", slug),
    guardarLecciones: (slug: string, texto: string): Promise<unknown> => invocar("orq:leccionesGuardar", slug, texto),
    auditar: (x: unknown): Promise<unknown> => invocar("orq:auditar", x),
    agentsMd: (slug: string): Promise<unknown> => invocar("orq:agentsMd", slug),
    mdEstado: (slug: string): Promise<unknown> => invocar("orq:mdEstado", slug),
    mdPlan: (slug: string): Promise<unknown> => invocar("orq:mdPlan", slug),
    mdAplicar: (slug: string, huella: string): Promise<unknown> => invocar("orq:mdAplicar", slug, huella),
    mdFusionar: (slug: string, tipo?: "acortar" | "fusionar"): Promise<unknown> => invocar("orq:mdFusionar", slug, tipo),
    leerAgents: (slug: string): Promise<string> => invocar("orq:agentsLeer", slug),
    guardarAgents: (slug: string, texto: string): Promise<unknown> => invocar("orq:agentsGuardar", slug, texto),
    retomar: (h: unknown): Promise<unknown> => invocar("hilo:retomar", h),
    pasar: (h: unknown): Promise<string> => invocar("hilo:pasar", h),
  },
  /** Qué máquinas hay y cómo están (el ícono del líder y el "sin conexión" de la barra). */
  maquinas: {
    leer: (): Promise<unknown> => invocar("maquinas:leer"),
    alCambiar: oir("maquinas:cambio"),
  },
  /** Los modelos que agrega `~/.config/trama/modelos.json` (Gemini, Ollama, el líder por defecto); `null` sin el archivo. */
  modelos: {
    config: (): Promise<unknown> => invocar("modelos:config"),
  },
  /** El nombre del dueño de la máquina (electron/dueno.ts). */
  dueno: {
    nombre: (): Promise<string | null> => invocar("dueno:nombre"),
  },
  /** La salud de lo integrado (B25, electron/salud.ts). */
  salud: {
    leer: (): Promise<unknown> => invocar("salud:leer"),
    arreglar: (h: unknown): Promise<unknown> => invocar("salud:arreglar", h),
    /** Lo que le pasó a Trama los últimos `dias` días (electron/salud-eventos.ts). */
    eventos: (dias: number): Promise<unknown> => invocar("salud:eventos", dias),
    alCambiar: oir("salud:cambio"),
  },
  /** "Integrar solo lo seguro" de Ramas (electron/autointegrar.ts). */
  auto: {
    leer: (): Promise<unknown> => invocar("auto:leer"),
    prender: (si: boolean): Promise<void> => invocar("auto:prender", si),
    alCambiar: oir("auto:cambio"),
  },
  /** El aviso de Claude Code nuevo del pie (electron/actualizacion.ts). */
  claude: {
    version: (): Promise<unknown> => invocar("claude:version"),
    descartar: (): Promise<void> => invocar("claude:descartar"),
    actualizar: (): Promise<unknown> => invocar("claude:actualizar"),
    reiniciar: (): Promise<unknown> => invocar("claude:reiniciar"),
    changelog: (): Promise<void> => invocar("claude:changelog"),
    alCambiar: oir("claude:version"),
  },
  /** El aviso de Antigravity CLI (`agy`) nuevo del pie (electron/actualizacion-agy.ts). */
  agy: {
    version: (): Promise<unknown> => invocar("agy:version"),
    descartar: (): Promise<void> => invocar("agy:descartar"),
    actualizar: (): Promise<unknown> => invocar("agy:actualizar"),
    alCambiar: oir("agy:version"),
  },
  /** El aviso de Codex CLI nuevo del pie (electron/actualizacion-codex.ts). */
  codex: {
    version: (): Promise<unknown> => invocar("codex:version"),
    descartar: (): Promise<void> => invocar("codex:descartar"),
    actualizar: (): Promise<unknown> => invocar("codex:actualizar"),
    alCambiar: oir("codex:version"),
  },
  /** El aviso de "hay una Trama nueva" del pie (electron/actualizacion-trama.ts). */
  trama: {
    version: (): Promise<unknown> => invocar("trama:version"),
    buscar: (): Promise<unknown> => invocar("trama:buscar"),
    descartar: (): Promise<void> => invocar("trama:descartar"),
    /** `clave`: sólo la mira el pedido que llega del celular (la contraseña de la PC; "" si todavía no se la pidió). */
    actualizar: (modo: "ya" | "esperar", clave: string): Promise<unknown> => invocar("trama:actualizar", modo, clave),
    cancelarEspera: (): Promise<void> => invocar("trama:cancelarEspera"),
    limpiar: (): Promise<void> => invocar("trama:limpiar"),
    actualizacion: (): Promise<unknown> => invocar("trama:actualizacion"),
    ocupacion: (): Promise<unknown> => invocar("trama:ocupacion"),
    equipo: (): Promise<unknown> => invocar("trama:equipo"),
    reiniciarVentana: (): Promise<void> => invocar("trama:reiniciarVentana"),
    notas: (url: string): Promise<void> => invocar("trama:notas", url),
    anterior: (): Promise<unknown> => invocar("trama:anterior"),
    volverAnterior: (): Promise<unknown> => invocar("trama:volverAnterior"),
    avisoVuelta: (): Promise<unknown> => invocar("trama:avisoVuelta"),
    avisoPath: (): Promise<unknown> => invocar("trama:avisoPath"),
    alCambiar: oir("trama:version"),
    alCambiarActualizacion: oir("trama:actualizacion"),
  },
  /** Lo que falta del setup (electron/setup.ts). */
  setup: {
    estado: (): Promise<unknown> => invocar("setup:estado"),
    descartar: (id: string): Promise<void> => invocar("setup:descartar", id),
  },
  /** Conectar y desconectar Grok (electron/grok-login.ts); `alCambiar` trae sólo la fase, el código se pide con `estado`. */
  grok: {
    estado: (): Promise<unknown> => invocar("grok:estado"),
    conectar: (): Promise<unknown> => invocar("grok:conectar"),
    cancelar: (): Promise<unknown> => invocar("grok:cancelar"),
    salir: (): Promise<unknown> => invocar("grok:salir"),
    alCambiar: oir("grok:cambio"),
  },
  /** Si Claude y Gemini (agy) están conectados (electron/cuentas.ts). */
  cuentas: {
    estado: (): Promise<unknown> => invocar("cuentas:estado"),
    lista: (verificar: boolean): Promise<unknown> => invocar("cuentas:lista", verificar),
    agregar: (proveedor: string, nombre: string): Promise<unknown> => invocar("cuentas:agregar", proveedor, nombre),
    renombrar: (id: string, nombre: string): Promise<unknown> => invocar("cuentas:renombrar", id, nombre),
    quitar: (id: string, borrarCredenciales: boolean): Promise<unknown> => invocar("cuentas:quitar", id, borrarCredenciales),
    login: (id: string): Promise<unknown> => invocar("cuentas:login", id),
    /** `claude /limit-reset` en una terminal (electron/lider.ts, `abrirLimiteReset`): vuelve al cerrarla. */
    limiteReset: (): Promise<unknown> => invocar("cuentas:limiteReset"),
    plan: (id: string, plan: string): Promise<unknown> => invocar("cuentas:plan", id, plan),
    preferir: (id: string): Promise<unknown> => invocar("cuentas:preferir", id),
  },
  /** Sólo por la tailnet (lo arma electron/remoto-cliente.ts; en la ventana no llega nunca): `false` = se cayó la conexión con la PC. */
  conexion: {
    alCambiar: oir("remoto:conexion"),
  },
  /** El tablero de pendientes (electron/tablero.ts): lo lee de `vista.json`, lo escribe el CLI `tablero`. */
  tablero: {
    leer: (): Promise<unknown> => invocar("tablero:leer"),
    mover: (id: number, columna: string): Promise<void> => invocar("tablero:mover", id, columna),
    cerrar: (id: number): Promise<void> => invocar("tablero:cerrar", id),
    tirar: (id: number): Promise<void> => invocar("tablero:tirar", id),
    tildar: (id: number | string, numeros: number[], hecho: boolean): Promise<void> => invocar("tablero:tildar", id, numeros, hecho),
    posponer: (id: number, hasta: string): Promise<void> => invocar("tablero:posponer", id, hasta),
    agregar: (texto: string, proyecto: string | null, maquina?: string): Promise<unknown> => invocar("tablero:agregar", texto, proyecto, maquina),
    responder: (id: number, r: unknown): Promise<void> => invocar("tablero:responder", id, r),
    esperan: (): Promise<unknown> => invocar("tablero:esperan"),
    /** El CLI reescribió la vista. */
    alCambiar: oir("tablero:cambio"),
  },
  /** Lo que el usuario tocó en el tablero nuevo y todavía no mandó (electron/pendientes.ts). */
  pendientes: {
    leer: (): Promise<unknown> => invocar("pendientes:leer"),
    guardar: (x: unknown): Promise<void> => invocar("pendientes:guardar", x),
    /** Otra pantalla (o ésta) cambió lo guardado. */
    alCambiar: oir("pendientes:cambio"),
  },
  /** Quién está compactando su contexto (electron/compactando.ts): id → desde cuándo. */
  compactando: {
    leer: (): Promise<unknown> => invocar("compactando:leer"),
    alCambiar: oir("compactando:cambio"),
  },
  /** Los subagentes de cada sesión con proceso (electron/subagentes.ts): sesión → lista, sin validar; y el informe entero de uno. */
  subagentes: {
    leer: (): Promise<unknown> => invocar("subagentes:leer"),
    informe: (sid: string, id: string): Promise<string | null> => invocar("subagentes:informe", sid, id),
    alCambiar: oir("subagentes:cambio"),
  },
  /** Cómo reparten los líderes (pantalla «Modelos»): lo que la persona ya tiene en Claude Code y las reglas (electron/reglas-lider.ts). */
  orquestacion: {
    estado: (): Promise<unknown> => invocar("orquestacion:estado"),
    guardarReglas: (cambio: unknown, base?: unknown): Promise<unknown> => invocar("orquestacion:reglas", cambio, base),
    alCambiar: oir("orquestacion:cambio"),
  },
  /** El orquestador de fondo (electron/orquestador.ts): encargos recientes, lanzar o retomar uno y cambios en vivo. */
  orquestador: {
    listar: (liderSid?: string): Promise<unknown> => invocar("orquestador:listar", liderSid),
    encargar: (x: unknown): Promise<unknown> => invocar("orquestador:encargar", x),
    alCambiar: oir("orquestador:cambio"),
  },
  /** Pedidos de sudo pendientes de aprobación humana (electron/sudo-pedidos.ts). */
  sudo: {
    pendientes: (): Promise<unknown> => invocar("sudo:pendientes"),
    historial: (): Promise<unknown> => invocar("sudo:historial"),
    archivos: (id: string, comando: string, maquina: string): Promise<unknown> => invocar("sudo:archivos", id, comando, maquina),
    aprobar: (id: string, comando: string, clave: string, leido: unknown): Promise<unknown> => invocar("sudo:aprobar", id, comando, clave, leido),
    rechazar: (id: string): Promise<unknown> => invocar("sudo:rechazar", id),
    /** Lo que espera sudo, junto: los pedidos de los líderes y los comandos del tablero (electron/sudo-espera.ts). */
    espera: (): Promise<unknown> => invocar("sudo:espera"),
    aprobarTablero: (id: string, leido: string, maquina: string, clave: string, visto: unknown): Promise<unknown> => invocar("sudo:aprobarTablero", id, leido, maquina, clave, visto),
    rechazarTablero: (id: string, leido: string): Promise<unknown> => invocar("sudo:rechazarTablero", id, leido),
    destrabar: (): Promise<unknown> => invocar("sudo:destrabar"),
    alCambiar: oir("sudo:cambio"),
  },
  /** Para la captura offscreen: avisa que los datos ya están pintados. */
  pintado: (): void => ipcRenderer.send("captura:pintado" satisfies CanalEnvio),
  /** Actualizar seguro: la página dibujó (src/avisar-dibujada.ts). */
  pagina: { dibujada: (): void => ipcRenderer.send("pagina:dibujada") },
  salir: (x: { modo: "seguir" | "parar"; forzar: boolean }): Promise<number> => invocar("app:salir", x),
  /** La bandeja del sistema (sólo la ventana de la PC): los textos de su menú ya traducidos, y el pedido de "Cerrar del todo" desde ahí. */
  bandeja: {
    textos: (t: { abrir: string; cerrar: string }): Promise<void> => invocar("bandeja:textos", t),
    alPedirSalida: oir("app:pedirSalida"),
  },
  /** "Te espera" en la pantalla de la PC (sólo la ventana): el número en la bandeja, la notificación y el toque a la notificación. */
  espera: {
    estado: (x: { n: number; texto: string }): Promise<void> => invocar("espera:estado", x),
    notificar: (x: { sid: string; titulo: string; cuerpo: string }): Promise<void> => invocar("espera:notificar", x),
    alAbrir: oir("espera:abrir"),
  },
  /** El texto del portapapeles leído por el main, por si el Ctrl+V del navegador no lo trae (sólo la ventana). */
  portapapeles: { texto: (): Promise<string> => invocar("portapapeles:texto") },
  /** El selector nativo de carpetas (el campo "Carpeta" de un líder nuevo); sólo la ventana de la PC. */
  carpeta: { elegir: (): Promise<string | null> => invocar("carpeta:elegir") },
  /** El selector nativo de una imagen para el logo de un proyecto: la imagen ya achicada a 64 px (data URL) o `null` si se canceló; sólo la ventana de la PC. */
  archivo: { elegirLogo: (): Promise<string | null> => invocar("archivo:elegirLogo"), abrir: (ruta: string): Promise<boolean> => invocar("archivo:abrir", ruta), abrirCarpeta: (ruta: string): Promise<boolean> => invocar("archivo:abrirCarpeta", ruta), guardarComo: (ruta: string): Promise<"guardado" | "cancelado" | "fallo"> => invocar("archivo:guardarComo", ruta) },
  /** La captura de esta ventana (PNG en base64) para «Reportar un bug»; sólo la ventana de la PC. */
  captura: (): Promise<string | null> => invocar("ventana:captura"),
  /** «Reportar un bug»: la carpeta en Descargas con la captura y el log, y la URL del issue (electron/reporte.ts). */
  reporte: {
    armar: (x: { descripcion: string; captura: string | null; log: boolean }): Promise<unknown> => invocar("reporte:armar", x),
    /** «Enviar anónimo» (electron/reporte-anonimo.ts): si esta Trama tiene receptor, y mandarlo. */
    anonimo: (): Promise<unknown> => invocar("reporte:anonimo"),
    enviar: (x: { descripcion: string; captura: string | null; log: boolean }): Promise<unknown> => invocar("reporte:enviar", x),
  },
  /** Vuelve a cargar la ventana (el cartel de error); sólo en la ventana de la PC. */
  recargar: (): Promise<void> => invocar("app:recargar"),
  /** Un error del renderer, al log del main (electron/log.ts). */
  bitacora: (x: { donde: string; detalle: string }): Promise<void> => invocar("bitacora:escribir", x),
  /** El cartel "Hay una actualización disponible" (un build de trama más nuevo que el que corre). */
  /** "PC apagada · Prender" (sólo con una PC configurada en maquinas.json de la otra máquina). */
  workers: {
    /** Un worker terminó, falló o se colgó (electron/avisos-worker.ts). */
    alAviso: oir("workers:aviso"),
    relanzar: (id: string): Promise<unknown> => invocar("workers:relanzar", { id }),
    seguirCon: (id: string, modelo: string): Promise<unknown> => invocar("workers:seguirCon", { id, modelo }),
  },
  pc: {
    leer: (): Promise<unknown> => invocar("pc:leer"),
    prender: (): Promise<unknown> => invocar("pc:prender"),
    alCambiar: oir("pc:cambio"),
  },
  reinicio: {
    leer: (): Promise<unknown> => invocar("reinicio:leer"),
    pedir: (igual?: boolean): Promise<void> => invocar("reinicio:pedir", igual === true),
    cancelar: (): Promise<void> => invocar("reinicio:cancelar"),
    marca: (paso: string): Promise<void> => invocar("reinicio:marca", paso),
    alCambiar: oir("reinicio:cambio"),
  },
  /** Volver como estaba tras ese reinicio: lo que la ventana tenía abierto y escrito. */
  volver: {
    leer: (): Promise<unknown> => invocar("volver:leer"),
    guardar: (vista: unknown): Promise<void> => invocar("volver:guardar", vista),
    alPedir: oir("volver:pedir"),
    anotar: (vista: unknown): Promise<void> => invocar("volver:anotar", vista),
  },
  /** Lo escrito sin mandar, en disco (electron/borradores.ts): lo de la vez anterior, y la foto entera con cada cambio. */
  borradores: {
    leer: (): Promise<unknown> => invocar("borradores:leer"),
    guardar: (foto: unknown): Promise<void> => invocar("borradores:guardar", foto),
    imagen: (tipo: string, datos: string): Promise<string> => invocar("borradores:imagen", tipo, datos),
  },
};

// El navegador también ejecuta este preload con un IPC simulado, sin el proceso de Electron.
const trama = typeof process !== "undefined" && process.type === "renderer" && process.platform === "linux" ? {
  privado: {
    estado: () => invocar("privado:estado"),
    crear: (frase: string) => invocar("privado:crear", frase),
    abrir: (frase: string) => invocar("privado:abrir", frase),
    bloquear: (): Promise<void> => invocar("privado:bloquear"),
    listar: () => invocar("privado:listar"),
    crearProyecto: (nombre: string) => invocar("privado:crearProyecto", nombre),
    nuevo: (proyecto: string, opciones?: { arnes: "claude" | "dsh" }) => invocar("privado:nuevo", proyecto, opciones),
    historial: (id: string) => invocar("privado:historial", id),
    enviar: (id: string, texto: string) => invocar("privado:enviar", id, texto),
    parar: (id: string): Promise<void> => invocar("privado:parar", id),
    modo: (id: string, modo: string) => invocar("privado:modo", id, modo),
    effort: (id: string, effort: string) => invocar("privado:effort", id, effort),
    permiso: (id: string, pedido: string, respuesta: unknown) => invocar("privado:permiso", id, pedido, respuesta),
    responderConsulta: (id: string, consulta: string, respuesta: unknown) => invocar("privado:consulta-responder", id, consulta, respuesta),
    consultas: () => invocar("privado:consultas"),
    ajustarConsultas: (x: unknown) => invocar("privado:consultas-ajustar", x),
    borrar: (id: string) => invocar("privado:borrar", id),
    renombrar: (id: string, titulo: string) => invocar("privado:renombrar", id, titulo),
    adjuntar: (id: string, nombre: string, datos: Uint8Array) => invocar("privado:adjuntar", id, nombre, datos),
    transcribir: (wav: Uint8Array) => invocar("privado:transcribir", wav),
    tocar: () => void invocar("privado:tocar"),
    vista: (visible: boolean, seleccion = false) => invocar("privado:vista", visible, seleccion),
    ajustes: () => invocar("privado:ajustes"),
    ajustar: (x: unknown) => invocar("privado:ajustar", x),
    cambiarFrase: (vieja: string, nueva: string) => invocar("privado:cambiarFrase", vieja, nueva),
    modeloInfo: (chatId?: string | null) => invocar("privado:modelo-info", chatId ?? null),
    alEvento: oir("privado:evento"),
  },
} : undefined;

contextBridge.exposeInMainWorld("hilos", { ...puente, ...trama });
if (trama) contextBridge.exposeInMainWorld("trama", trama);
