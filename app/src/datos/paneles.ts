// Los datos de los tres paneles del pie (Ajustes, Ramas, Estadísticas): de
// `pa` y sus archivos por el main o, en bench y capturas, de los fixtures.
import { MODO } from "../modo";
import { fraseError, t, textoMain } from "../i18n";
import { ErrorPa, RC_CONFLICTO } from "./errorpa";
import { main, mensaje } from "../puente";
import { textoT } from "../../electron/errores";
import { promptPasar } from "./asistente";
import { promptActualizar, promptAnalista } from "./analista";
import { promptRetomar } from "./retomar";
import { promptArreglar } from "./arreglar";
import { salud as saludDe, type EstadoSalud } from "./salud";
import type { Hilo } from "./contrato";
import { claveCalidad } from "../paneles/modelos-workers";
import { ACCESOS_FALSOS, AJUSTES, AUTO, COMPACTA_FALSA, ENTORNO_OLLAMA, ESTADO_DSH, ESTADO_NIM, CATALOGOS_FIJOS, CONECTORES_FIJOS, DESCUBRIR_FIJO, ESTADO_MCP, ESTADO_MCP_APAGADOS, ESTADO_MCP_FIJOS, ESTADO_OPENCODE, MODELOS_FIJOS, PLAN_GO, PLANES_PRIORS, TABLA_REPARTO, OLLAMA_FALSO, arranqueMedidoFalso, historialFalso, MEDICION, REMOTO, SALUD, URL_REMOTO_FALSA } from "./fixtures-paneles";
import type { EstadoAuto } from "../../electron/autointegrar";
import type { Consulta, PiezaConsulta } from "../../electron/historial";
import type { Arranque, Medido } from "../../electron/arranque";
import type { EstadoModelos, Sondeo } from "../../electron/modelos-config";
import type { Compacta, PedidoCompacta } from "../../electron/compacta-real";
import { leerConfig, type ConfigModelos } from "../../electron/modelos-tipos";
import { ponerCampo, type CambioCelular } from "../../electron/modelos-celular";
import { presetsFabrica, type ConfigPresets } from "../../electron/presets-tipos";
import type { EstadoPresets } from "../../electron/presets";
import type { Bajada } from "../../electron/ollama-bajar";
import type { EntornoOllama } from "../../electron/ollama-entorno";
import type { EstadoDsh, Prueba } from "../../electron/dsh-ajustes";
import type { EstadoMcp } from "../../electron/mcp";
import type { EntradaMcp, VistaServidorMcp } from "../../electron/mcp-config";
import type { Conector, Inventario } from "../../electron/conectores-claude";
import type { Catalogo, EstadoCatalogos, PluginCatalogo } from "../../electron/plugins-claude";
import type { CatalogoDescubrir, Previa, ResultadoInstalar } from "../../electron/descubrir";
import type { NombreClave } from "../../electron/claves";
import { FORMA_CLAVE_CREDITOS, type EstadoCreditos, type ModoCreditos } from "../../electron/creditos-claude-tipos";
import { creditosDe, proximoDia } from "./fixtures-creditos";
import type { EstadoOpencodeUi } from "../../electron/opencode-ajustes";
import type { VistaPlanGo } from "../../electron/opencode-go";
import type { VistaPlanes } from "../../electron/costo-planes-texto";
import type { VistaCurva } from "../../electron/curva-modelos";
import { VISTA_CURVA } from "./fixtures-curva";
import type { EstadoNim, PruebaNim } from "../../electron/nvidia-nim";
import type { TablaReparto } from "../../electron/reparto-tabla";
import type { EstadoAA, ResultadoAA } from "../../electron/artificial-analysis";
import type { DatosAgentsMd, LeccionesPendiente } from "../../electron/orquestacion";
import type { EntradaMaquinas, VistaMaquinas } from "../../electron/maquinas-escribir";
import type { Equipos } from "../../electron/maquinas-equipos";

export type { TablaReparto, EstadoAA, ResultadoAA };
export type { DatosAgentsMd, LeccionesPendiente };
/** AGENTS.md de un proyecto: lo que dijo `pa --agents-md` y dónde vive el proyecto. */
export type AgentsMd = DatosAgentsMd & { proyecto: string; ruta: string | null };
/** Un worker de rama para auditar: `pa <proy> --auditar <id> -m <modelo> --async` (sólo Claude). */
export type PedidoAuditar = { id: string; proyecto: string; modelo: string };
export type { CatalogoDescubrir, Previa, ResultadoInstalar, Catalogo, Conector, EntradaMcp, EstadoCatalogos, EstadoMcp, Inventario, PluginCatalogo, VistaServidorMcp };
export type { Arranque, Bajada, ConfigModelos, ConfigPresets, Consulta, EntornoOllama, EstadoAuto, EstadoDsh, EstadoNim, PruebaNim, EstadoModelos, EstadoOpencodeUi, EstadoPresets, EstadoSalud, Medido, NombreClave, PiezaConsulta, Prueba, Sondeo, VistaPlanGo };
export { presetsFabrica };

/** Los proveedores de DeepSeek Harness que se pueden probar desde Ajustes. */
export type ProveedorDshUi = "opencode" | "deepseek" | "ollama";

/** El registro histórico de los últimos 7 o 30 días (electron/historial.ts), o por qué no se pudo. */
export type Historial = Consulta | { version: number; error: string };

/** Lo que el main junta para Ajustes (electron/paneles.ts). */
export type Ajustes = {
  version: number;
  /** `pa --plan`: "pro" o "max". `null` si `pa` no lo dijo (el porqué va en `plan_error`). */
  plan: string | null;
  plan_error: string | null;
  /** `autoCompactWindow` de `~/.claude/settings.json`; `null` si no está. */
  red_seguridad: number | null;
  routing: Routing;
};

export type Rol = "codigo" | "explorar" | "diseno";

/** Una fila de worker de la tabla de routing de `~/CLAUDE.md`. `modelo === null`: lo decide el líder. */
export type FilaRouting = {
  rol: Rol;
  modelo: string | null;
  /** La primera palabra de la celda Effort, si es un effort. */
  effort: string | null;
  /** La celda Effort entera ("medium acotado, high si toca varias partes"). */
  nota: string;
};

/** Lo que dice la tabla (o por qué no se pudo leer o escribir: entonces no se escribió nada). */
export type Routing = { version: number; filas: FilaRouting[] } | { version: number; error: string };

/** Un dispositivo que entró por la tailnet (electron/celular-accesos.ts): sistema e IP si Tailscale los dijo; `visto` en epoch, milisegundos. */
export type AccesoCelular = { nombre: string; sistema: string | null; ip: string | null; visto: number };

/** El acceso desde el celular (`remoto.json`), dónde escucha ahora y quién entró hace poco; por la tailnet no se edita (`editable: false`). */
export type EstadoRemoto =
  | { version: number; editable: false; sinTailscale?: "linux" | "win32" | "darwin" }
  | {
      version: number; editable: true; activo: boolean; puerto: number; dispositivos: string[];
      escuchando: string[]; accesos: AccesoCelular[];
      /** Los nombres con los que llegó un equipo de otra identidad y no entró. */
      cambiados?: string[];
      avisoHttps?: import("../../electron/remoto-https").AvisoHttpsRemoto;
    };

/** Lo que Ajustes cambia del plan y de la red de seguridad (electron/ajustes-editar.ts). */
export type CambioAjustes = { plan?: string; red_seguridad?: number | null };

export type CambioRouting = { rol: Rol; modelo: string | null; effort: string | null };

/** Una corrida de `medicion.tsv`. `costo_usd` no cruza: El usuario paga suscripción. */
export type Corrida = {
  /** Cuándo terminó (epoch, segundos). */
  ts: number;
  proyecto: string;
  modelo: string;
  duracion_s: number;
  /** input + cache_read + output (así lo anota `pa`). */
  tokens: number;
  bien: "si" | "parcial" | "no" | null;
  /** `null` en las corridas de antes de que existiera la columna. */
  compactaciones: number | null;
  cache_read: number | null;
  /** Segundos que esperó un puesto o lugar del tope antes de arrancar (0: no esperó); `null` en las corridas de antes. */
  espera_s: number | null;
};

/** Un `-m claude-*` que pa pasó a agy porque allá había más cupo libre (`reparto/sustituciones.jsonl`). */
export type Sustitucion = { ts: number; de: string; a: string };

/** Una línea de `statusline/historial.jsonl`: % real de la cuota de 5 h y semanal, y cuándo se renuevan. */
export type Muestra = { ts: number; h5: number; h5_reset: number; sem: number; sem_reset: number };

/**
 * Las corridas de los últimos 60 días; `desde`, la primera fila de todo el
 * archivo; `cuota`, el historial (`null` si todavía no existe).
 */
export type Medicion =
  | { version: number; corridas: Corrida[]; desde: number | null; cuota: Muestra[] | null; sustituciones?: Sustitucion[] }
  | { version: number; error: string }
  | { version: number; vacia: true };

export type AccionRama = "integrar" | "descartar" | "revertir";

/** Un worker de rama lanzado con el modelo y el effort que eligió el usuario (el paso previo de Ramas); el tipo lo pone el main. */
export type LanzarRama = { accion: "actualizar"; id: string; proyecto: string; modelo: string; effort: string; texto?: string; verificar?: string };

/** Con este código `pa <proy> --integrar <id> --tests` avisa que los tests dieron rojo y no tocó main. */
const RC_TESTS_ROJOS = 93;

export interface FuentePaneles {
  ajustes(): Promise<Ajustes>;
  medicion(): Promise<Medicion>;
  /** En qué se fueron los tokens (y qué pesó el arranque) en los últimos 7 o 30 días, de todos o de un rol. */
  historial(dias: 7 | 30, rol?: "lider" | "worker" | "subagente"): Promise<Historial>;
  /** Lo último que se midió del peso de arrancar ("Medir exacto"), o `null` si nunca. */
  arranqueMedido(): Promise<Medido | null>;
  /** Mide ahora el peso exacto de arrancar (cuatro pedidos cortos a `claude`); nunca rechaza. */
  medirArranque(): Promise<Arranque>;
  /**
   * Integrar: `pa <proy> --integrar <id> --tests`. Descartar: `pa --descartar <id>`.
   * Deshacer: `pa --revertir <id>`. Rechaza con lo que dijo `pa`.
   */
  rama(accion: AccionRama, h: Hilo): Promise<void>;
  /** Lanza ese worker (`pa <proy> --actualizar <id> --async -m … --effort … --tipo …`). Rechaza con lo que dijo `pa`. */
  lanzar(x: LanzarRama): Promise<void>;
  /** Los proyectos cuyas lecciones pasaron el tope (`lecciones.necesita-poda`). */
  leccionesPendientes(): Promise<LeccionesPendiente[]>;
  /** La instrucción de `pa <proy> --lecciones-podar` (para que un agente reescriba las lecciones). Rechaza con lo que dijo `pa`. */
  textoPoda(proyecto: string): Promise<string>;
  leerLecciones(proyecto: string): Promise<string>;
  /** Guarda lecciones.md (y saca el aviso si ya entra en el tope). */
  guardarLecciones(proyecto: string, texto: string): Promise<{ necesitaPoda: boolean }>;
  /** Lanza el revisor de sólo lectura de esa rama (`--auditar … --async`). Rechaza con lo que dijo `pa`. */
  auditar(x: PedidoAuditar): Promise<void>;
  /** `pa <proy> --agents-md`: la plantilla si falta el archivo. */
  agentsMd(proyecto: string): Promise<AgentsMd>;
  /** Reescribe esas filas de la tabla de routing; devuelve cómo quedó o el error. */
  guardarRouting(cambios: CambioRouting[]): Promise<Routing>;
  /** La config de modelos (`~/.config/trama/modelos.json`): lo que hay, o lo de hoy si no hay archivo. */
  modelos(): Promise<EstadoModelos>;
  /** Lo que `pa --modelos --json` dice que corre hoy y lo que elegiría `reparto`: tarda (corre `reparto` por tipo), así que `modelos()` viene sin esto y se pide aparte. */
  efectivoModelos(): Promise<EstadoModelos["efectivo"]>;
  /** Con cuántos tokens compacta de verdad un chat con ese modelo y ese tope, medido con Claude Code; en el orden pedido. Sin medir (o si falla), `ok: false`. */
  compactaModelos(pedidos: PedidoCompacta[]): Promise<Compacta[]>;
  /** Guarda esa config (y las filas de `~/CLAUDE.md` que salen de ella); rechaza con el motivo sin haber escrito nada. */
  /** `base`: lo que la pantalla tenía al abrirse; con ella sólo se escribe lo que cambió y no se pisa lo ajeno. */
  guardarModelos(config: ConfigModelos, base?: ConfigModelos): Promise<EstadoModelos>;
  /** Cambia los campos permitidos desde el celular (lista cerrada). Rechaza si en la PC cambió lo mismo mientras tanto. */
  cambiarModelos(cambios: CambioCelular[]): Promise<EstadoModelos>;
  /** Cambió `modelos.json` desde otro aparato o ventana: conviene releer Ajustes > Modelos. */
  alCambiarModelos(fn: () => void): () => void;
  /** Presets de skills por tipo de worker (`~/.config/trama/presets.json`). */
  presets(): Promise<EstadoPresets>;
  /** Guarda los presets de skills; rechaza con el motivo sin haber escrito nada. */
  guardarPresets(config: ConfigPresets): Promise<EstadoPresets>;
  /** Qué modelos tiene instalados el Ollama de esa dirección, o por qué no contesta. */
  sondearOllama(url: string): Promise<Sondeo>;
  /** Empieza a bajar un modelo de Ollama por su nombre (`ollama pull`); el progreso llega por `alBajar`. Rechaza con el motivo. */
  bajarModelo(url: string, modelo: string): Promise<Bajada>;
  cancelarBajada(url: string, modelo: string): Promise<void>;
  /** Las bajadas en curso o terminadas (para una página recién cargada). */
  bajadas(): Promise<Bajada[]>;
  alBajar(fn: (b: Bajada) => void): () => void;
  /** Qué hay en esta máquina para Ollama (instalado, distro, GPU y VRAM, comandos de instalar y arrancar); sólo lee. */
  entornoOllama(): Promise<EntornoOllama>;
  /** DeepSeek Harness: si `dsh` está instalado (y su versión), qué API keys hay (nunca su valor) y el comando para instalarlo. */
  estadoDsh(): Promise<EstadoDsh>;
  /** `npm i -g @deepseek-ai/dsh`; devuelve el estado de después o rechaza con el motivo. */
  instalarDsh(): Promise<EstadoDsh>;
  /** Guarda (o, con `null`, borra) una API key; devuelve el estado. La key no vuelve. */
  claveDsh(nombre: NombreClave, valor: string | null): Promise<EstadoDsh>;
  /** Créditos de API de Claude: el estado, pegar la clave (no vuelve), cuándo usarlos y qué día se renuevan. */
  creditos(): Promise<EstadoCreditos>;
  guardarClaveCreditos(clave: string): Promise<EstadoCreditos>;
  modoCreditos(modo: ModoCreditos): Promise<EstadoCreditos>;
  diaCreditos(dia: number | null): Promise<EstadoCreditos>;
  reiniciarCreditos(): Promise<EstadoCreditos>;
  /** Prueba un proveedor con la key guardada (`GET /models`; Ollama, `/api/tags`); nunca rechaza por no contestar. */
  probarDsh(proveedor: ProveedorDshUi, url?: string): Promise<Prueba>;
  /** Conectores: lo que ve un líder de ese motor (`claude mcp list` y los propios de Trama). `fresco`: sin la caché de medio minuto. */
  estadoMcp(motor: string, local?: boolean, fresco?: boolean): Promise<EstadoMcp>;
  /** Los servidores MCP propios de Trama; de las variables sólo se sabe si hay valor. */
  listaMcp(): Promise<VistaServidorMcp[]>;
  /** Agrega o reemplaza uno por nombre (los valores nuevos van a `claves.env`); devuelve la lista o rechaza con el motivo. */
  guardarMcp(entrada: EntradaMcp): Promise<VistaServidorMcp[]>;
  quitarMcp(nombre: string): Promise<VistaServidorMcp[]>;
  /** Los conectores que Claude Code apagó para el proyecto del líder (`disabledMcpServers` de la cuenta activa): sólo los nombres. */
  apagadosMcp(): Promise<string[]>;
  /** Apaga (`true`) o prende uno de esos conectores: escribe sólo esa clave del proyecto. Devuelve la lista nueva. */
  fijarApagadoMcp(nombre: string, apagado: boolean): Promise<string[]>;
  /** Lo que tiene conectado Claude Code en esta máquina (skills, plugins, MCP, hooks); nunca un secreto. */
  inventarioConectores(): Promise<Inventario>;
  /** Prende o apaga un plugin o un servidor de `.mcp.json` (los demás no se pueden desde acá). */
  alternarConector(id: string, activo: boolean): Promise<Inventario>;
  /** Los catálogos de plugins de Claude Code (los oficiales de Anthropic y los agregados) con sus plugins y cuáles están instalados. */
  catalogosPlugins(): Promise<EstadoCatalogos>;
  /** `claude plugin marketplace add <usuario/repo>` (con la cuenta elegida; vacía = la de siempre); devuelve los catálogos o rechaza con el motivo. */
  agregarCatalogoPlugins(repo: string, cuenta?: string): Promise<EstadoCatalogos>;
  /** `claude plugin install <plugin>@<catálogo>`; devuelve los catálogos. */
  instalarPlugin(plugin: string, catalogo: string, cuenta?: string): Promise<EstadoCatalogos>;
  /** `claude plugin uninstall <plugin>@<catálogo>`; devuelve los catálogos. */
  quitarPlugin(plugin: string, catalogo: string, cuenta?: string): Promise<EstadoCatalogos>;
  /** Ajustes > Conectores > Descubrir: skills de `anthropics/skills` y conectores del registro MCP. De la caché, o bajado si no hay de hoy o con `actualizar`. */
  catalogoDescubrir(actualizar?: boolean): Promise<CatalogoDescubrir>;
  /** Lo que pasaría al instalar un item (archivos y scripts de una skill; dominio de un conector), para la confirmación. */
  previaDescubrir(id: string): Promise<Previa>;
  /** Instala un item ya confirmado (la huella viene de la previa de una skill). Rechaza con el motivo; nunca ejecuta un paquete. */
  instalarDescubrir(id: string, huella?: string): Promise<ResultadoInstalar>;
  /** `reparto --tabla --json`: los modelos que reparto conoce con su inteligencia y cupo; `null` si no hay `reparto` (o es uno viejo). */
  repartoTabla(): Promise<TablaReparto | null>;
  /** Datos de planes de Priors, el plan de Claude detectado y si hay `agy`; nunca rechaza por la red (sin datos: `datos: null`). */
  planes(): Promise<VistaPlanes>;
  /** Lo de «Qué modelo conviene»: Artificial Analysis (caché o foto) y la vista de planes; rechaza si no se pudo leer. */
  curva(): Promise<VistaCurva>;
  /** La caché de Artificial Analysis se actualizó de fondo: conviene volver a pedir la tabla. */
  alTablaNueva(fn: () => void): () => void;
  /** Artificial Analysis: si hay key y de cuándo es la caché (la key se guarda con `claveDsh`). */
  estadoAA(): Promise<EstadoAA>;
  /** Baja la lista de Artificial Analysis ahora; nunca rechaza: dice qué pasó (key mala, límite diario, sin red…). */
  refrescarAA(): Promise<{ resultado: ResultadoAA; estado: EstadoAA }>;
  /** OpenCode (el programa `opencode`): instalado, versión, login y cuántos modelos ofrece. */
  estadoOpencode(): Promise<EstadoOpencodeUi>;
  /** Vuelve a listar los modelos de `opencode`; devuelve el estado de después o rechaza con el motivo. */
  actualizarOpencode(): Promise<EstadoOpencodeUi>;
  /** OpenCode Go (plan pago, apagado por defecto): el plan elegido y los topes por modelo. */
  planOpencode(): Promise<VistaPlanGo>;
  /** Elige el plan de OpenCode (`gratis`, `go` o `go-plus`); devuelve la vista de después o rechaza con el motivo. */
  guardarPlanOpencode(plan: "gratis" | "go" | "go-plus"): Promise<VistaPlanGo>;
  /** NVIDIA NIM (gratis, con clave propia): si hay clave (la clave se guarda con `claveDsh`), los modelos que ofrece reparto y el tope por minuto. */
  estadoNvidia(): Promise<EstadoNim>;
  /** Qué modelos de NIM ofrece reparto; devuelve el estado de después o rechaza con el motivo. */
  guardarModelosNvidia(lista: string[]): Promise<EstadoNim>;
  /** Una llamada mínima con la clave guardada; nunca rechaza por no contestar. */
  probarNvidia(): Promise<PruebaNim>;
  /** Guarda el plan (`pa --plan`) y/o la red de seguridad (`autoCompactWindow`); devuelve Ajustes como quedó o rechaza con el motivo. */
  guardarAjustes(cambio: CambioAjustes): Promise<Ajustes>;
  /** El acceso desde el celular: cómo está y dónde escucha. */
  remoto(): Promise<EstadoRemoto>;
  /** Guarda el acceso desde el celular (el servidor queda como dice); rechaza con el motivo sin haber escrito nada. */
  guardarRemoto(config: { activo: boolean; puerto: number; dispositivos: string[] }): Promise<EstadoRemoto>;
  permitirRemoto(nombre: string): Promise<EstadoRemoto>;
  /** Las otras máquinas de maquinas.json para editar (la vista de electron/maquinas-escribir.ts). */
  maquinasConfig(): Promise<VistaMaquinas>;
  /** Guarda maquinas.json: el main lo valida y rechaza con el motivo sin haber escrito nada. */
  guardarMaquinas(config: EntradaMaquinas): Promise<VistaMaquinas>;
  /** Los equipos de la tailnet para elegir otra máquina (`tailscale status`, electron/maquinas-equipos.ts). */
  equiposTailnet(): Promise<Equipos>;
  /** El primer mensaje del analista de Ramas (B22) o, con `actualizar`, el que le repasa la lista. */
  brief(hs: Hilo[], actualizar: boolean): Promise<string>;
  /** El primer mensaje del líder que retoma una corrida caída (B22). */
  retomar(h: Hilo): Promise<string>;
  /** "Integrar solo lo seguro" (B22). */
  auto: {
    leer(): Promise<EstadoAuto>;
    prender(si: boolean): Promise<void>;
    alCambiar(fn: (e: EstadoAuto) => void): () => void;
  };
  /** La salud de lo integrado (B25): revertidas, `bien=no` y los tests sobre main. */
  salud: {
    leer(): Promise<EstadoSalud>;
    alCambiar(fn: (e: EstadoSalud) => void): () => void;
  };
  /** El primer mensaje del líder de "Mandar a verificar y arreglar" (B25). */
  arreglar(h: Hilo, estado: string): Promise<string>;
  /** El primer mensaje de "Pasárselo a un líder" (un worker sin líder que espera una decisión). */
  pasar(h: Hilo): Promise<string>;
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

const commitsFijos = (n: number) =>
  Array.from({ length: Math.min(n, 3) }, (_, i) => `${(0xa1b2c3 + i * 4099).toString(16)} step ${i + 1} of the task`);

const fallar = (e: unknown): never => {
  throw new Error(mensaje(e));
};

/** Lo que dicen los paneles cuando no cargan (fixtures): uno conocido, uno que no, otro de red. */
const FALLAS_PANEL = {
  ajustes: "pa: límite de sesión de la suscripción hasta las 15:00. No lanzo.",
  medicion: "fetch failed",
  historial: "EACCES: permission denied, open 'historial/indice.json'",
} as const;
/** Lo que dice "Medir exacto" cuando `claude` falla (fixtures, variante `error-medir`). */
const FALLA_MEDIR = "claude: not logged in";
const pedidos = new Map<string, number>();
/** Los Guardar que ya fallaron una vez en las fixtures (`ajustes-guardar`, `remoto-guardar`). */
const FALLO = new Set<string>();

/**
 * Fixtures de un panel que no carga: `?falla=paneles` (todos, siempre), `?falla=paneles-una` (el primer pedido
 * de cada uno; después anda, para probar Reintentar) y, en las capturas, las variantes `error` (Ajustes y
 * Estadísticas) y `error-historial` (sólo el registro histórico, adentro de Estadísticas).
 */
function cae(que: keyof typeof FALLAS_PANEL): boolean {
  const n = (pedidos.get(que) ?? 0) + 1;
  pedidos.set(que, n);
  if (MODO.falla === "paneles-una") return n === 1;
  if (MODO.falla === "paneles") return true;
  return MODO.variante === "error" ? que !== "historial" : MODO.variante === "error-historial" && que === "historial";
}

/** La config de modelos de los fixtures: se arma al primer pedido y vive mientras la página. */
let modelosFijos: EstadoModelos | undefined;
/** Los presets de skills de los fixtures: arrancan con fábrica y se actualizan al guardar. */
let presetsFijos: EstadoPresets | undefined;
/** DeepSeek Harness de los fixtures (instalado o no, con qué keys): vive mientras la página. */
let dshFijo: EstadoDsh | undefined;
let creditosFijos: EstadoCreditos | null = null;
let mcpFijo: VistaServidorMcp[] = ESTADO_MCP_FIJOS(MODO.variante);
let mcpApagadosFijo: string[] = ESTADO_MCP_APAGADOS(MODO.variante);
let conectoresFijos: Inventario = CONECTORES_FIJOS(MODO.variante);
let catalogosFijos: EstadoCatalogos = CATALOGOS_FIJOS(MODO.variante);
let descubrirFijo: CatalogoDescubrir = DESCUBRIR_FIJO(MODO.variante);
const cambiarPluginFijo = async (plugin: string, catalogo: string, instalado: boolean) => {
  await espera(500);
  const p = catalogosFijos.catalogos.find((c: Catalogo) => c.id === catalogo)?.plugins.find((x: PluginCatalogo) => x.nombre === plugin);
  if (p) p.instalado = instalado;
  return structuredClone(catalogosFijos);
};
/** Artificial Analysis en las capturas: la caché es de ayer en las variantes `mdl-wk-aa*` y `automatico-key` (bienvenida) y no hay en las demás hasta que se refresca. */
let aaFecha: number | null | undefined;
const estadoAAFijo = () => {
  aaFecha ??= MODO.variante?.startsWith("mdl-wk-aa") || MODO.variante === "automatico-key" ? Date.now() - 20 * 3_600_000 : null;
  return { version: 1 as const, hayClave: (dshFijo ?? ESTADO_DSH(MODO.variante)).claves.ARTIFICIAL_ANALYSIS_API_KEY, fecha: aaFecha, modelos: aaFecha ? 187 : 0 };
};
let ocFijo: EstadoOpencodeUi | undefined;
let nimFijo: string[] | undefined;
let planFijo: "gratis" | "go" | "go-plus" | undefined;

const FALLA_CONFLICTO = "pa: conflicts merging into main. A worker can resolve it: pa atlas --actualizar 20261003-100000-11111";

/** Las bajadas de las fixtures: un "ollama pull" falso que sube solo (`mdl-bajando` deja una a mitad). */
const bajadasFalsas = new Map<string, Bajada>(
  MODO.variante === "mdl-bajando"
    ? [["qwen3:8b", { url: "http://localhost:11434", modelo: "qwen3:8b", estado: "bajando", texto: "pulling 7a4b3c2d1e0f", completado: 2_100_000_000, total: 5_000_000_000, motivo: null }]]
    : [],
);
const bajadosFalsos: { nombre: string; bytes: number | null }[] = [];
const cortesFalsos = new Map<string, () => void>();
const oyentesBajada = new Set<(b: Bajada) => void>();
const oyentesModelos = new Set<() => void>();
const avisarModelos = () => oyentesModelos.forEach((fn) => fn());
function avisarBajada(b: Bajada) {
  bajadasFalsas.set(b.modelo, b);
  for (const fn of oyentesBajada) fn({ ...b });
}

/** Las otras máquinas y los equipos de la tailnet de las capturas (Ajustes > Máquinas y el paso «Tus máquinas» de la bienvenida). */
const MAQUINAS_FIJAS: VistaMaquinas = { esta: "laptop", nombre: "Laptop", color: "#d9a441", maquinas: [{ id: "dell", nombre: "Dell", url: "http://100.64.0.10:8791" }], nueva: false };
const EQUIPOS_FIJOS: Equipos = {
  estado: "ok",
  equipos: [
    { nombre: "dell", id: "dell", url: "http://100.64.0.10:8791", sistema: "windows", enLinea: true, mismoUsuario: true, etiquetado: false },
    { nombre: "servidor", id: "servidor", url: "http://100.64.0.11:8791", sistema: "linux", enLinea: true, mismoUsuario: true, etiquetado: false },
    { nombre: "notebook-casa", id: "notebook-casa", url: "http://100.64.0.12:8791", sistema: "linux", enLinea: false, mismoUsuario: true, etiquetado: false },
    { nombre: "celu", id: "celu", url: "http://100.64.0.13:8791", sistema: "android", enLinea: true, mismoUsuario: true, etiquetado: false },
    { nombre: "ajeno", id: "ajeno", url: "http://100.64.0.14:8791", sistema: "linux", enLinea: true, mismoUsuario: false, etiquetado: false },
    { nombre: "etiquetada", id: "etiquetada", url: null, sistema: "linux", enLinea: true, mismoUsuario: true, etiquetado: true },
  ],
};

const fija: FuentePaneles = {
  async ajustes() {
    if (cae("ajustes")) throw new Error(FALLAS_PANEL.ajustes);
    // `?falla=routing`: un CLAUDE.md sin los marcadores (ni se lee ni se guarda).
    if (MODO.falla === "routing") return { ...AJUSTES, routing: await this.guardarRouting([]) };
    return AJUSTES;
  },
  async guardarAjustes(cambio) {
    await espera(150);
    // `?falla=ajustes-guardar`: el primer Guardar falla con un `pa --plan` que no acepta (el error queda en línea y nada cambia); el siguiente anda.
    if (MODO.falla === "ajustes-guardar" && !FALLO.has("ajustes")) {
      FALLO.add("ajustes");
      throw new Error(FALLAS_PANEL.ajustes);
    }
    if (cambio.plan !== undefined) AJUSTES.plan = cambio.plan;
    if (cambio.red_seguridad !== undefined) AJUSTES.red_seguridad = cambio.red_seguridad;
    return AJUSTES;
  },
  async modelos() {
    if (MODO.variante === "cargando") return new Promise(() => {});
    // La barra del dueño está en perfil de ahorro (el chanchito bajo los cupos).
    if (MODO.real) modelosFijos ??= { ...MODELOS_FIJOS(false), config: { ...MODELOS_FIJOS(false).config, perfil: "ahorro" } };
    modelosFijos ??= MODELOS_FIJOS(MODO.variante?.startsWith("mdl") === true, /^mdl-(auto|comparar)/.test(MODO.variante ?? ""));
    if (MODO.variante === "mdl-compactar-igual") delete modelosFijos.config.autocompact_lider;
    // `mdl-curva*`: con ChatGPT Plus elegido, para que el gráfico tenga las tres suscripciones.
    if (MODO.variante?.startsWith("mdl-curva")) modelosFijos.config.planes = { openai: "ChatGPT Plus" };
    // Como el real: la config enseguida, sin `efectivo` (eso va por `efectivoModelos`).
    // `mdl-cel`, `mdl-compactar-cel`: lo que ve quien entra desde el celular (sólo cambia el consejero y el contexto).
    // `mdl-grok`: Grok conectado, en los tipos de tarea; `mdl-grok-sesion`: instalado sin sesión, con el porqué.
    if (MODO.variante?.startsWith("mdl-grok")) {
      const listo = MODO.variante === "mdl-grok";
      modelosFijos.grok = { listo, modelos: listo ? ["4.6", "4.5"].map((v) => ({ slug: `grok-${v}`, nombre: `Grok ${v}`, efforts: ["low", "medium", "high", "xhigh"] })) : [] };
      if (listo) modelosFijos.config = { ...modelosFijos.config, reparto: "fijo", workers: { ...modelosFijos.config.workers, lectura: { modelo: "grok:grok-4.6-high" } } };
    }
    const fijos = structuredClone(modelosFijos);
    // `mdl-pago-cel`: la computadora dejó en una tarea un modelo que se paga aparte; desde el celular se ve apagado en las demás.
    if (MODO.variante === "mdl-pago-cel") fijos.config.workers = { ...fijos.config.workers, lectura: { modelo: "dsh:deepseek/deepseek-v4-flash", fijo: true } };
    return { ...fijos, efectivo: null, soloPc: MODO.variante?.startsWith("mdl") === true && MODO.variante.endsWith("-cel") };
  },
  async efectivoModelos() {
    // `mdl-efectivo-tarda`: `pa --modelos` no contesta nunca (se ve «Hoy elegiría» en espera con el resto ya a la vista).
    if (MODO.variante === "mdl-efectivo-tarda") return new Promise(() => {});
    await espera(400);
    return structuredClone((modelosFijos ?? MODELOS_FIJOS(MODO.variante?.startsWith("mdl") === true, /^mdl-(auto|comparar)/.test(MODO.variante ?? ""))).efectivo);
  },
  async compactaModelos(pedidos) {
    if (MODO.variante === "mdl-compactar-midiendo") return new Promise(() => {});
    await espera(200);
    return pedidos.map((x) => COMPACTA_FALSA(x, MODO.variante));
  },
  async guardarModelos(config) {
    await espera(150);
    // `?falla=modelos-guardar`: el primer Guardar falla (el archivo de ahora no se puede leer); el siguiente anda.
    if (MODO.falla === "modelos-guardar" && !FALLO.has("modelos")) {
      FALLO.add("modelos");
      throw new Error(textoT("main.modelosRoto", { ruta: "~/.config/trama/modelos.json", e: "Unexpected token } in JSON at position 41" }));
    }
    modelosFijos = { ...(modelosFijos ?? MODELOS_FIJOS(false)), existe: true, config: structuredClone(config) };
    avisarModelos();
    return { ...structuredClone(modelosFijos), efectivo: null };
  },
  async cambiarModelos(cambios) {
    await espera(150);
    if (MODO.falla === "modelos-guardar" && !FALLO.has("modelos")) {
      FALLO.add("modelos");
      throw new Error(textoT("main.modelosRoto", { ruta: "~/.config/trama/modelos.json", e: "Unexpected token } in JSON at position 41" }));
    }
    const hoy = modelosFijos ?? MODELOS_FIJOS(false);
    let c: Record<string, unknown> = structuredClone(hoy.config);
    for (const x of cambios) c = ponerCampo(c, x.campo, x.valor);
    modelosFijos = { ...hoy, existe: true, config: leerConfig(c) };
    avisarModelos();
    return { ...structuredClone(modelosFijos), efectivo: null, soloPc: true };
  },
  alCambiarModelos(fn) {
    oyentesModelos.add(fn);
    return () => void oyentesModelos.delete(fn);
  },
  async presets() {
    presetsFijos ??= { version: 1, ruta: "presets.json", existe: false, config: presetsFabrica() };
    return structuredClone(presetsFijos);
  },
  async guardarPresets(config) {
    await espera(150);
    presetsFijos = { version: 1, ruta: "presets.json", existe: true, config: structuredClone(config) };
    return structuredClone(presetsFijos);
  },
  async sondearOllama(url) {
    await espera(250);
    // `mdl-sinollama`: la dirección de siempre no contesta (hasta que se "instala").
    if (/caido|apagado/.test(url) || ((MODO.variante === "mdl-sinollama" || MODO.variante === "mdl-apagado") && /localhost:11434/.test(url))) return { ok: false, motivo: textoT("main.ollamaNoContesta") };
    return { ok: true, modelos: [...OLLAMA_FALSO, ...bajadosFalsos] };
  },
  async entornoOllama() {
    await espera(120);
    return structuredClone(ENTORNO_OLLAMA(MODO.variante));
  },
  async estadoDsh() {
    if (MODO.variante === "cargando-dsh") return new Promise(() => {});
    await espera(80);
    dshFijo ??= ESTADO_DSH(MODO.variante);
    return structuredClone(dshFijo);
  },
  async instalarDsh() {
    await espera(900);
    if (MODO.variante === "dsh-falla") throw new Error(textoT("main.dshInstalarFallo", { cmd: "npm i -g @deepseek-ai/dsh", e: "npm error code EACCES\nnpm error path /usr/lib/node_modules" }));
    dshFijo = { ...(dshFijo ?? ESTADO_DSH(MODO.variante)), instalado: true, versionDsh: "0.2.1" };
    return structuredClone(dshFijo);
  },
  async creditos() {
    await espera(60);
    creditosFijos ??= creditosDe(MODO.variante);
    return { ...creditosFijos };
  },
  async guardarClaveCreditos(clave) {
    await espera(300);
    if (!FORMA_CLAVE_CREDITOS.test(clave.trim())) throw new Error(textoT("main.creditosClave"));
    const antes = creditosFijos ?? creditosDe(MODO.variante);
    creditosFijos = { ...creditosDe("cr-nuevo"), modo: antes.conectado ? antes.modo : "nunca", dia: antes.dia, renueva: antes.renueva };
    return { ...creditosFijos };
  },
  async modoCreditos(modo) {
    await espera(80);
    creditosFijos = { ...(creditosFijos ?? creditosDe(MODO.variante)), modo };
    return { ...creditosFijos };
  },
  async reiniciarCreditos() {
    return { ...(await this.creditos()), problema: null, modo: "nunca" };
  },
  async diaCreditos(dia) {
    await espera(80);
    creditosFijos = { ...(creditosFijos ?? creditosDe(MODO.variante)), dia, renueva: dia === null ? null : Math.floor(proximoDia(dia) / 1000) };
    return { ...creditosFijos };
  },
  async claveDsh(nombre, valor) {
    await espera(120);
    dshFijo ??= ESTADO_DSH(MODO.variante);
    dshFijo = { ...dshFijo, claves: { ...dshFijo.claves, [nombre]: valor !== null } };
    return structuredClone(dshFijo);
  },
  async estadoMcp(motor, local) {
    await espera(120);
    return ESTADO_MCP(motor, local === true, mcpFijo);
  },
  async listaMcp() {
    await espera(60);
    return structuredClone(mcpFijo);
  },
  async guardarMcp(entrada) {
    await espera(100);
    const previo = mcpFijo.find((x) => x.nombre === entrada.nombre);
    const nuevo: VistaServidorMcp = {
      ...entrada,
      variables: entrada.variables.map((v) => ({ tipo: v.tipo, nombre: v.nombre, hay: !!v.valor || !!previo?.variables.find((y) => y.tipo === v.tipo && y.nombre === v.nombre)?.hay })),
    };
    mcpFijo = previo ? mcpFijo.map((x) => (x === previo ? nuevo : x)) : [...mcpFijo, nuevo];
    return structuredClone(mcpFijo);
  },
  async apagadosMcp() {
    await espera(60);
    return [...mcpApagadosFijo];
  },
  async fijarApagadoMcp(nombre, apagado) {
    await espera(60);
    mcpApagadosFijo = apagado ? [...new Set([...mcpApagadosFijo, nombre])] : mcpApagadosFijo.filter((n) => n !== nombre);
    return [...mcpApagadosFijo];
  },
  async quitarMcp(nombre) {
    await espera(60);
    mcpFijo = mcpFijo.filter((x) => x.nombre !== nombre);
    return structuredClone(mcpFijo);
  },
  async inventarioConectores() {
    await espera(80);
    return structuredClone(conectoresFijos);
  },
  async alternarConector(id, activo) {
    await espera(60);
    conectoresFijos = { ...conectoresFijos, items: conectoresFijos.items.map((x) => (x.id === id && x.conmutable ? { ...x, activo } : x)) };
    return structuredClone(conectoresFijos);
  },
  async catalogosPlugins() {
    await espera(80);
    return structuredClone(catalogosFijos);
  },
  async agregarCatalogoPlugins(repo) {
    await espera(400);
    const r = repo.trim().toLowerCase();
    const hay = catalogosFijos.catalogos.find((c) => c.repo.toLowerCase() === r);
    if (hay) hay.agregado = true;
    else catalogosFijos.catalogos.push({ id: r.split("/")[1] ?? r, repo: repo.trim(), conocido: false, agregado: true, plugins: [] });
    return structuredClone(catalogosFijos);
  },
  async instalarPlugin(plugin, catalogo) {
    return cambiarPluginFijo(plugin, catalogo, true);
  },
  async catalogoDescubrir(actualizar) {
    await espera(actualizar ? 600 : 80);
    return structuredClone(descubrirFijo);
  },
  async previaDescubrir(id) {
    await espera(200);
    const s = descubrirFijo.skills.find((x) => x.id === id);
    if (s)
      return {
        tipo: "skill",
        id,
        nombre: s.nombre,
        destino: `~/.claude/skills/${s.nombre}`,
        archivos: [{ ruta: "SKILL.md", tam: 4_210 }, { ruta: "LICENSE.txt", tam: 11_345 }, ...(s.scripts ? [{ ruta: "scripts/servidor.py", tam: 3_870 }] : [])],
        total: 19_425,
        scripts: s.scripts ? ["scripts/servidor.py"] : [],
        huella: "fijo",
      };
    const m = descubrirFijo.mcp.find((x) => x.id === id);
    if (!m?.remoto?.seguro) throw new Error(textoT("main.descubrirHttps"));
    return { tipo: "mcp", id, nombre: m.nombre, url: m.remoto.url, dominio: m.remoto.dominio, cabeceras: m.cabeceras };
  },
  async instalarDescubrir(id) {
    await espera(600);
    const s = descubrirFijo.skills.find((x) => x.id === id);
    if (s) {
      s.instalado = true;
      return { tipo: "skill", nombre: s.nombre, carpeta: `~/.claude/skills/${s.nombre}`, archivos: s.archivos };
    }
    const m = descubrirFijo.mcp.find((x) => x.id === id);
    if (!m) throw new Error(textoT("main.descubrirNoExiste"));
    m.agregado = true;
    return { tipo: "mcp", nombre: m.nombre.split("/").pop() ?? m.nombre };
  },
  async quitarPlugin(plugin, catalogo) {
    return cambiarPluginFijo(plugin, catalogo, false);
  },
  async probarDsh(proveedor) {
    await espera(500);
    // `dsh-falla`: DeepSeek rechaza la key; el resto responde.
    if (MODO.variante === "dsh-falla" && proveedor === "deepseek") return { ok: false, motivo: textoT("main.dshClaveMala", { k: "DEEPSEEK_API_KEY" }) };
    if (proveedor === "ollama") return { ok: true, modelos: OLLAMA_FALSO.length };
    return { ok: true, modelos: proveedor === "opencode" ? 14 : 3 };
  },
  alTablaNueva() {
    return () => undefined;
  },
  async planes() {
    await espera(60);
    // `mdl-wk-sin-planes`: Priors no contestó y no hay caché (todo con la estimación de siempre).
    return { datos: MODO.variante === "mdl-wk-sin-planes" ? null : PLANES_PRIORS, claude: "Claude Max 5x", agy: true };
  },
  async curva() {
    await espera(60);
    // `mdl-curva-vacio`: sin caché de AA ni foto; `mdl-curva-viejo`: hace 4 días que no se actualiza.
    // `mdl-comparar-sindato`: la hoja sin datos de ningún plan.
    if (MODO.variante === "mdl-comparar-sindato") return { ...VISTA_CURVA(Date.now()), planes: { datos: null, claude: null, agy: false } };
    if (MODO.variante === "mdl-curva-vacio") return { aa: null, planes: { datos: null, claude: null, agy: false } };
    return VISTA_CURVA(Date.now() - (MODO.variante === "mdl-curva-viejo" ? 4 * 24 : 2) * 3_600_000);
  },
  async repartoTabla() {
    // `mdl-wk-cargando`: la tabla no llega nunca (se ve su esqueleto con el resto del panel ya a la vista).
    if (MODO.variante === "mdl-wk-cargando") return new Promise(() => {});
    await espera(120);
    if (MODO.variante === "mdl-wk-sin") return null;
    // Los fixtures reflejan lo guardado: la inteligencia que se fijó deja de ser «estimada».
    const cal = (modelosFijos ?? MODELOS_FIJOS(MODO.variante?.startsWith("mdl") === true)).config.calidad;
    const t = TABLA_REPARTO(MODO.variante?.startsWith("mdl-wk-aa") === true);
    return { ...t, modelos: t.modelos.map((f) => (claveCalidad(f) in cal && cal[claveCalidad(f)] !== f.calidad ? { ...f, calidad: cal[claveCalidad(f)]!, estimada: false, origen: "usuario", aaFecha: null } : f)) };
  },
  async estadoAA() {
    await espera(60);
    return estadoAAFijo();
  },
  async refrescarAA() {
    await espera(700);
    if (!dshFijo?.claves.ARTIFICIAL_ANALYSIS_API_KEY && !ESTADO_DSH(MODO.variante).claves.ARTIFICIAL_ANALYSIS_API_KEY) return { resultado: { ok: false, tipo: "sin-clave" }, estado: estadoAAFijo() };
    if (MODO.variante === "mdl-wk-aa-mala" || MODO.variante === "automatico-mala") return { resultado: { ok: false, tipo: "clave" }, estado: estadoAAFijo() };
    aaFecha = Date.now();
    return { resultado: { ok: true, vigente: false, modelos: 187, fetched: new Date(aaFecha).toISOString() }, estado: estadoAAFijo() };
  },
  async estadoOpencode() {
    await espera(80);
    ocFijo ??= ESTADO_OPENCODE(MODO.variante);
    return structuredClone(ocFijo);
  },
  async actualizarOpencode() {
    await espera(600);
    ocFijo = { ...(ocFijo ?? ESTADO_OPENCODE(MODO.variante)), actualizado: Date.now() };
    return structuredClone(ocFijo);
  },
  async planOpencode() {
    await espera(60);
    planFijo ??= MODO.variante === "oc-go" ? "go" : "gratis";
    return PLAN_GO(planFijo);
  },
  async estadoNvidia() {
    await espera(60);
    return ESTADO_NIM(MODO.variante, dshFijo ?? ESTADO_DSH(MODO.variante), nimFijo);
  },
  async guardarModelosNvidia(lista) {
    await espera(100);
    if (lista.some((m) => !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(m))) throw new Error(textoT("main.nimModeloId", { v: lista.find((m) => !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(m)) ?? "" }));
    nimFijo = [...new Set(lista)];
    return ESTADO_NIM(MODO.variante, dshFijo ?? ESTADO_DSH(MODO.variante), nimFijo);
  },
  async probarNvidia() {
    await espera(500);
    if (!(dshFijo ?? ESTADO_DSH(MODO.variante)).claves.NVIDIA_API_KEY) return { ok: false, motivo: textoT("main.nimSinClave") };
    if (MODO.variante === "nim-falla") return { ok: false, motivo: textoT("main.nimClaveMala") };
    return { ok: true, modelo: (nimFijo ?? ESTADO_NIM(MODO.variante, dshFijo ?? ESTADO_DSH(MODO.variante)).modelos)[0] ?? "deepseek-ai/deepseek-v4.1-flash" };
  },
  async guardarPlanOpencode(plan) {
    await espera(120);
    planFijo = plan;
    if (ocFijo) ocFijo = { ...ocFijo, plan, go: plan === "gratis" ? 0 : 11 };
    return PLAN_GO(plan);
  },
  async bajarModelo(url, modelo) {
    const nombre = modelo.trim();
    if (!/^[A-Za-z0-9][\w.:/-]{0,120}$/.test(nombre)) throw new Error(textoT("main.ollamaNombre"));
    if (/^(no-existe|nada)/.test(nombre)) {
      const b: Bajada = { url, modelo: nombre, estado: "error", texto: "", completado: null, total: null, motivo: "pull model manifest: file does not exist" };
      setTimeout(() => avisarBajada(b), 300);
      return { ...b, estado: "bajando", motivo: null };
    }
    const total = 4_700_000_000;
    let hecho = 0;
    const b: Bajada = { url, modelo: nombre, estado: "bajando", texto: "pulling manifest", completado: null, total: null, motivo: null };
    bajadasFalsas.set(nombre, b);
    // Cada 350 ms sube un 7 %: unos 5 s en total.
    const paso = setInterval(() => {
      hecho += total * 0.07;
      const act = bajadasFalsas.get(nombre);
      if (!act || act.estado !== "bajando") return clearInterval(paso);
      if (hecho >= total) {
        clearInterval(paso);
        bajadosFalsos.push({ nombre, bytes: total });
        return avisarBajada({ ...act, estado: "listo", texto: "success", completado: total, total, motivo: null });
      }
      avisarBajada({ ...act, texto: "pulling 7a4b3c2d1e0f", completado: Math.round(hecho), total });
    }, 350);
    cortesFalsos.set(nombre, () => {
      clearInterval(paso);
      avisarBajada({ ...b, estado: "error", motivo: textoT("main.ollamaCancelada") });
    });
    return { ...b };
  },
  async cancelarBajada(_url, modelo) {
    cortesFalsos.get(modelo.trim())?.();
  },
  async bajadas() {
    return [...bajadasFalsas.values()].map((b) => ({ ...b }));
  },
  alBajar(fn) {
    oyentesBajada.add(fn);
    return () => void oyentesBajada.delete(fn);
  },
  async maquinasConfig() {
    return { ...MAQUINAS_FIJAS, maquinas: MAQUINAS_FIJAS.maquinas.map((m) => ({ ...m })) };
  },
  async guardarMaquinas(entrada) {
    await espera(150);
    Object.assign(MAQUINAS_FIJAS, {
      esta: entrada.esta,
      nombre: entrada.nombre,
      color: entrada.color,
      maquinas: (entrada.maquinas ?? []).map((m) => ({ id: m.id, nombre: m.nombre ?? m.id, url: m.url })),
    });
    return this.maquinasConfig();
  },
  async equiposTailnet() {
    await espera(150);
    return EQUIPOS_FIJOS;
  },
  async remoto() {
    if (MODO.variante === "cargando") return new Promise(() => {});
    // `prendiendo` (captura): apagado todavía, mientras el motor contesta al prender.
    const apagado = MODO.variante === "prendiendo";
    return { version: 1, editable: true, ...REMOTO, ...(apagado ? { activo: false } : {}), escuchando: REMOTO.activo && !apagado ? [URL_REMOTO_FALSA(REMOTO.puerto)] : [], accesos: ACCESOS_FALSOS().filter((a) => REMOTO.dispositivos.includes(a.nombre)) };
  },
  async guardarRemoto(config) {
    await espera(150);
    // `?falla=remoto-guardar`: sólo el primero falla (no se pudo escribir `remoto.json`); el siguiente anda.
    if (MODO.falla === "remoto-guardar" && !FALLO.has("remoto")) {
      FALLO.add("remoto");
      throw new Error("EACCES: permission denied, open 'remoto.json'");
    }
    Object.assign(REMOTO, config);
    return this.remoto();
  },
  async permitirRemoto() {
    await espera(150);
    return this.remoto();
  },
  async medicion() {
    if (cae("medicion")) return { version: 1, error: FALLAS_PANEL.medicion };
    if (MODO.captura === "estadisticas-vacia") return { version: 1, vacia: true };
    return MEDICION;
  },
  async historial(dias, rol) {
    if (cae("historial")) return { version: 1, error: FALLAS_PANEL.historial };
    // Para ver el período nuevo llegando (scripts/prueba-historial.mjs): la prueba le pone una demora desde la página.
    const demora = (globalThis as { __historialDemora?: number }).__historialDemora;
    if (demora) await espera(demora);
    return historialFalso(dias, rol);
  },
  async arranqueMedido() {
    return MODO.captura === "estadisticas-medido" ? arranqueMedidoFalso : null;
  },
  async medirArranque() {
    await espera(600);
    return MODO.variante === "error-medir" ? { version: 1, error: FALLA_MEDIR } : arranqueMedidoFalso;
  },
  async rama(accion) {
    await espera(350);
    // Para probar el camino del error: `?falla=integrar` (tests rojos), `descartar` o `revertir`.
    // `?falla=conflicto`: Integrar choca con main (80) y la fila ofrece Actualizar.
    if (MODO.falla === "conflicto" && accion === "integrar") throw new ErrorPa(FALLA_CONFLICTO, RC_CONFLICTO);
    if (MODO.falla !== accion) return;
    throw new Error(accion === "integrar" ? t("error.testsRojos") : `pa --${accion} failed`);
  },
  async lanzar() {
    await espera(350);
    // Para probar el camino del error: `?falla=lanzar`.
    if (MODO.falla === "lanzar") throw new Error("pa: effort 'max' with 'claude-opus-5-5' needs --ok-dueno");
  },
  async leccionesPendientes() {
    return MODO.captura === "tablero-lecciones" ? [{ proyecto: "atlas", motivo: "34 líneas, 3410 caracteres (tope 30 / 3000)" }] : [];
  },
  async textoPoda(proyecto) {
    await espera(150);
    return `Podá las lecciones de '${proyecto}' (no abre nada: lo hace un agente). Releé lecciones.md y reescribilo más corto: máximo 30 líneas y 3000 caracteres.`;
  },
  async leerLecciones() {
    return LECCIONES_FALSAS.texto;
  },
  async guardarLecciones(_p, texto) {
    await espera(200);
    if (MODO.falla === "lecciones") throw new Error("EACCES: permission denied");
    LECCIONES_FALSAS.texto = texto;
    return { necesitaPoda: texto.split("\n").filter(Boolean).length > 30 };
  },
  async auditar() {
    await espera(300);
    if (MODO.falla === "auditar") throw new Error("pa: --auditar: no encuentro esa corrida ni esa rama");
  },
  async agentsMd(proyecto) {
    await espera(200);
    return { existe: false, plantilla: "# AGENTS.md\n\n## Qué es\n<una o dos líneas>", aviso: "", proyecto, ruta: `~/Proyectos/${proyecto}` };
  },
  async guardarRouting(cambios) {
    await espera(150);
    if (MODO.falla === "routing")
      return { version: 1, error: textoT("main.routingSinMarcas") };
    const r = AJUSTES.routing;
    if ("error" in r) return r;
    const filas = r.filas.map((f) => {
      const c = cambios.find((x) => x.rol === f.rol);
      if (!c || (c.modelo === f.modelo && c.effort === f.effort)) return f;
      return { ...c, nota: c.modelo === null ? "—" : c.modelo !== f.modelo && c.effort === f.effort ? f.nota : (c.effort ?? "") };
    });
    AJUSTES.routing = { version: 1, filas };
    return AJUSTES.routing;
  },
  async brief(hs, actualizar) {
    const ahora = Math.floor(Date.now() / 1000);
    const ramas = hs.map((h) => ({
      id: h.id,
      proyecto: h.proyecto,
      ruta: `~/Proyectos/${h.proyecto}`,
      rama: h.rama ?? "",
      estado: h.estado,
      tarea: h.tarea,
      resultado: h.resultado,
      decision: h.decision,
      commits: commitsFijos(h.commits),
      archivos: ["src/index.ts", "tests/index.test.ts"],
      edad_s: ahora - h.inicio - (h.duracion_s ?? 0),
      lider_vivo: h.jefe_id ? false : null,
    }));
    return (actualizar ? promptActualizar : promptAnalista)(ramas);
  },
  async retomar(h) {
    return promptRetomar({
      id: h.id,
      proyecto: h.proyecto,
      ruta: `~/Proyectos/${h.proyecto}`,
      rama: h.rama,
      commits: commitsFijos(h.commits),
      tope: 20,
      tarea: h.tarea,
      resultado: h.resultado,
      decision: h.decision,
      estado: h.estado,
      tests: true,
    });
  },
  auto: {
    async leer() {
      return AUTO;
    },
    async prender(si) {
      AUTO.prendido = si;
    },
    alCambiar() {
      return () => {};
    },
  },
  salud: {
    async leer() {
      return SALUD;
    },
    alCambiar() {
      return () => {};
    },
  },
  async arreglar(h, estado) {
    const f = SALUD.integradas[h.id];
    const s = saludDe(h.id, estado, SALUD);
    return promptArreglar({
      id: h.id,
      proyecto: h.proyecto,
      ruta: `~/Proyectos/${h.proyecto}`,
      rama: h.rama,
      head_antes: f?.head_antes ?? null,
      head_despues: f?.head_despues ?? null,
      commits: commitsFijos(h.commits),
      tope: 30,
      motivo: s.rojo ? s.motivo : "tests",
      tests: "npm test",
      cola: s.rojo ? s.cola : null,
      rc: s.rojo ? s.rc : null,
    });
  },
  async pasar(h) {
    return promptPasar({
      id: h.id,
      proyecto: h.proyecto,
      ruta: `~/Proyectos/${h.proyecto}`,
      rama: h.rama,
      commits: commitsFijos(h.commits),
      tope: 20,
      tarea: h.tarea,
      resultado: h.resultado,
      decision: h.decision,
    });
  },
};

/** Las lecciones de muestra (fixtures): se editan y quedan hasta recargar. */
const LECCIONES_FALSAS = {
  texto: Array.from({ length: 34 }, (_, i) => `- 2026-10-${String((i % 26) + 1).padStart(2, "0")} Lección ${i + 1}: correr los tests con npm test antes de integrar.`).join("\n") + "\n",
};

const conPa = (m: NonNullable<typeof main>): FuentePaneles => ({
  async ajustes() {
    return (await m.paneles.ajustes()) as Ajustes;
  },
  async medicion() {
    return (await m.paneles.medicion()) as Medicion;
  },
  async historial(dias, rol) {
    return (await m.paneles.historial(dias, rol ?? null)) as Historial;
  },
  async arranqueMedido() {
    return (await m.paneles.arranqueMedido()) as Medido | null;
  },
  async medirArranque() {
    return (await m.paneles.medirArranque()) as Arranque;
  },
  async rama(accion, h) {
    const r = await m.paneles.rama(accion, { id: h.id, proyecto: h.proyecto }).catch((e) => {
      throw new Error(mensaje(e));
    });
    if (r.rc === 0) return;
    throw new ErrorPa(
      accion === "integrar" && r.rc === RC_TESTS_ROJOS
        ? t("error.testsRojos")
        : textoMain(r.dijo) || fraseError(t("error.paSalio", { accion, rc: r.rc }), r.rc),
      r.rc,
    );
  },
  async lanzar(x) {
    const r = await m.paneles.lanzar(x).catch((e) => {
      throw new Error(mensaje(e));
    });
    if (r.rc === 0) return;
    throw new ErrorPa(textoMain(r.dijo) || fraseError(t("error.paSalio", { accion: x.accion, rc: r.rc }), r.rc), r.rc);
  },
  async leccionesPendientes() {
    const r = await m.paneles.leccionesPendientes().catch(() => []);
    return Array.isArray(r) ? (r as LeccionesPendiente[]) : [];
  },
  async textoPoda(proyecto) {
    return m.paneles.textoPoda(proyecto).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async leerLecciones(proyecto) {
    return m.paneles.leerLecciones(proyecto).catch((e) => {
      throw new Error(mensaje(e));
    });
  },
  async guardarLecciones(proyecto, texto) {
    return (await m.paneles.guardarLecciones(proyecto, texto).catch((e) => {
      throw new Error(mensaje(e));
    })) as { necesitaPoda: boolean };
  },
  async auditar(x) {
    const r = await m.paneles.auditar(x).catch((e) => {
      throw new Error(mensaje(e));
    });
    if (r.rc === 0) return;
    throw new ErrorPa(textoMain(r.dijo) || fraseError(t("error.paSalio", { accion: "auditar", rc: r.rc }), r.rc), r.rc);
  },
  async agentsMd(proyecto) {
    return (await m.paneles.agentsMd(proyecto).catch((e) => {
      throw new Error(mensaje(e));
    })) as AgentsMd;
  },
  async guardarRouting(cambios) {
    return (await m.paneles.routing(cambios).catch((e) => ({ version: 1, error: mensaje(e) }))) as Routing;
  },
  async modelos() {
    return (await m.paneles.modelos().catch(fallar)) as EstadoModelos;
  },
  async efectivoModelos() {
    return (await m.paneles.efectivoModelos().catch(() => null)) as EstadoModelos["efectivo"];
  },
  async compactaModelos(pedidos) {
    return ((await m.paneles.compactaModelos(pedidos).catch(() => null)) as Compacta[] | null) ?? pedidos.map(() => ({ ok: false, motivo: "sin-respuesta" }));
  },
  async guardarModelos(config, base) {
    return (await m.paneles.guardarModelos(config, base).catch(fallar)) as EstadoModelos;
  },
  async cambiarModelos(cambios) {
    return (await m.paneles.cambiarModelos(cambios).catch(fallar)) as EstadoModelos;
  },
  alCambiarModelos(fn) {
    return m.paneles.alCambiarModelos(fn);
  },
  async presets() {
    return (await m.paneles.presets().catch(fallar)) as EstadoPresets;
  },
  async guardarPresets(config) {
    return (await m.paneles.guardarPresets(config).catch(fallar)) as EstadoPresets;
  },
  async sondearOllama(url) {
    return (await m.paneles.sondearOllama(url).catch(fallar)) as Sondeo;
  },
  async bajarModelo(url, modelo) {
    return (await m.paneles.bajarModelo(url, modelo).catch(fallar)) as Bajada;
  },
  async cancelarBajada(url, modelo) {
    await m.paneles.cancelarBajada(url, modelo).catch(fallar);
  },
  async bajadas() {
    return ((await m.paneles.bajadas().catch(() => [])) as Bajada[]) ?? [];
  },
  async entornoOllama() {
    return (await m.paneles.entornoOllama().catch(fallar)) as EntornoOllama;
  },
  async estadoDsh() {
    return (await m.paneles.estadoDsh().catch(fallar)) as EstadoDsh;
  },
  async instalarDsh() {
    return (await m.paneles.instalarDsh().catch(fallar)) as EstadoDsh;
  },
  async creditos() {
    return (await m.paneles.creditos().catch(fallar)) as EstadoCreditos;
  },
  async guardarClaveCreditos(clave) {
    return (await m.paneles.guardarClaveCreditos(clave).catch(fallar)) as EstadoCreditos;
  },
  async modoCreditos(modo) {
    return (await m.paneles.modoCreditos(modo).catch(fallar)) as EstadoCreditos;
  },
  async reiniciarCreditos() {
    return (await m.paneles.reiniciarCreditos().catch(fallar)) as EstadoCreditos;
  },
  async diaCreditos(dia) {
    return (await m.paneles.diaCreditos(dia).catch(fallar)) as EstadoCreditos;
  },
  async claveDsh(nombre, valor) {
    return (await m.paneles.claveDsh(nombre, valor).catch(fallar)) as EstadoDsh;
  },
  async probarDsh(proveedor, url) {
    return (await m.paneles.probarDsh(proveedor, url).catch(fallar)) as Prueba;
  },
  async estadoMcp(motor, local, fresco) {
    return (await m.paneles.estadoMcp({ motor, local, fresco }).catch(fallar)) as EstadoMcp;
  },
  async listaMcp() {
    return (await m.paneles.listaMcp().catch(fallar)) as VistaServidorMcp[];
  },
  async guardarMcp(entrada) {
    return (await m.paneles.guardarMcp(entrada).catch(fallar)) as VistaServidorMcp[];
  },
  async inventarioConectores() {
    return (await m.paneles.inventarioConectores().catch(fallar)) as Inventario;
  },
  async alternarConector(id, activo) {
    return (await m.paneles.alternarConector(id, activo).catch(fallar)) as Inventario;
  },
  async catalogosPlugins() {
    return (await m.paneles.catalogosPlugins().catch(fallar)) as EstadoCatalogos;
  },
  async agregarCatalogoPlugins(repo, cuenta) {
    return (await m.paneles.agregarCatalogoPlugins(repo, cuenta).catch(fallar)) as EstadoCatalogos;
  },
  async instalarPlugin(plugin, catalogo, cuenta) {
    return (await m.paneles.instalarPlugin(plugin, catalogo, cuenta).catch(fallar)) as EstadoCatalogos;
  },
  async quitarPlugin(plugin, catalogo, cuenta) {
    return (await m.paneles.quitarPlugin(plugin, catalogo, cuenta).catch(fallar)) as EstadoCatalogos;
  },
  async catalogoDescubrir(actualizar) {
    return (await m.paneles.catalogoDescubrir(actualizar).catch(fallar)) as CatalogoDescubrir;
  },
  async previaDescubrir(id) {
    return (await m.paneles.previaDescubrir(id).catch(fallar)) as Previa;
  },
  async instalarDescubrir(id, huella) {
    return (await m.paneles.instalarDescubrir(id, huella).catch(fallar)) as ResultadoInstalar;
  },
  async apagadosMcp() {
    return (await m.paneles.apagadosMcp().catch(fallar)) as string[];
  },
  async fijarApagadoMcp(nombre, apagado) {
    return (await m.paneles.fijarApagadoMcp(nombre, apagado).catch(fallar)) as string[];
  },
  async quitarMcp(nombre) {
    return (await m.paneles.quitarMcp(nombre).catch(fallar)) as VistaServidorMcp[];
  },
  async repartoTabla() {
    return (await m.paneles.repartoTabla().catch(fallar)) as TablaReparto | null;
  },
  async curva() {
    return (await m.paneles.curva().catch(fallar)) as VistaCurva;
  },
  async planes() {
    return (await m.paneles.planes().catch(() => ({ datos: null, claude: null, agy: false }))) as VistaPlanes;
  },
  alTablaNueva(fn) {
    return m.paneles.alTablaNueva(fn);
  },
  async estadoAA() {
    return (await m.paneles.estadoAA().catch(fallar)) as EstadoAA;
  },
  async refrescarAA() {
    return (await m.paneles.refrescarAA().catch(fallar)) as { resultado: ResultadoAA; estado: EstadoAA };
  },
  async estadoOpencode() {
    return (await m.paneles.estadoOpencode().catch(fallar)) as EstadoOpencodeUi;
  },
  async actualizarOpencode() {
    return (await m.paneles.actualizarOpencode().catch(fallar)) as EstadoOpencodeUi;
  },
  async planOpencode() {
    return (await m.paneles.planOpencode().catch(fallar)) as VistaPlanGo;
  },
  async guardarPlanOpencode(plan) {
    return (await m.paneles.guardarPlanOpencode(plan).catch(fallar)) as VistaPlanGo;
  },
  async estadoNvidia() {
    return (await m.paneles.estadoNvidia().catch(fallar)) as EstadoNim;
  },
  async guardarModelosNvidia(lista) {
    return (await m.paneles.guardarModelosNvidia(lista).catch(fallar)) as EstadoNim;
  },
  async probarNvidia() {
    return (await m.paneles.probarNvidia().catch(fallar)) as PruebaNim;
  },
  alBajar(fn) {
    return m.paneles.alBajar((b) => {
      if (b && typeof b === "object" && typeof (b as Bajada).modelo === "string") fn(b as Bajada);
    });
  },
  async guardarAjustes(cambio) {
    return (await m.paneles.guardarAjustes(cambio).catch(fallar)) as Ajustes;
  },
  async maquinasConfig() {
    return (await m.paneles.maquinasConfig().catch(fallar)) as VistaMaquinas;
  },
  async guardarMaquinas(config) {
    return (await m.paneles.guardarMaquinas(config).catch(fallar)) as VistaMaquinas;
  },
  async equiposTailnet() {
    return (await m.paneles.equiposTailnet().catch(fallar)) as Equipos;
  },
  async remoto() {
    return (await m.paneles.remoto().catch(fallar)) as EstadoRemoto;
  },
  async guardarRemoto(config) {
    return (await m.paneles.guardarRemoto(config).catch(fallar)) as EstadoRemoto;
  },
  async permitirRemoto(nombre) {
    return (await m.paneles.permitirRemoto(nombre).catch(fallar)) as EstadoRemoto;
  },
  async brief(hs, actualizar) {
    const ramas = await m.paneles
      .brief(
        hs.map((h) => ({
          id: h.id,
          proyecto: h.proyecto,
          rama: h.rama ?? "",
          estado: h.estado,
          commits: h.commits,
          tarea: h.tarea,
          resultado: h.resultado,
          decision: h.decision,
          fin: h.inicio + (h.duracion_s ?? 0),
          jefe_id: h.jefe_id ?? null,
        })),
      )
      .catch(fallar);
    return (actualizar ? promptActualizar : promptAnalista)(ramas);
  },
  async retomar(h) {
    const d = await m.paneles
      .retomar({
        id: h.id,
        proyecto: h.proyecto,
        rama: h.rama,
        commits: h.commits,
        tarea: h.tarea,
        resultado: h.resultado,
        decision: h.decision,
        estado: h.estado,
      })
      .catch(fallar);
    return promptRetomar(d);
  },
  auto: {
    async leer() {
      return (await m.auto.leer()) as EstadoAuto;
    },
    async prender(si) {
      await m.auto.prender(si).catch(fallar);
    },
    alCambiar(fn) {
      return m.auto.alCambiar((e) => fn(e as EstadoAuto));
    },
  },
  salud: {
    async leer() {
      return (await m.salud.leer()) as EstadoSalud;
    },
    alCambiar(fn) {
      return m.salud.alCambiar((e) => fn(e as EstadoSalud));
    },
  },
  async arreglar(h, estado) {
    const d = (await m.salud.arreglar({ id: h.id, proyecto: h.proyecto, rama: h.rama }).catch(fallar)) as {
      id: string;
      proyecto: string;
      ruta: string | null;
      rama: string | null;
      fila: { head_antes: string; head_despues: string; accion: string } | null;
      chequeo: { head: string; rc: number; cola: string; ts: number } | null;
      bienNo: boolean;
      commits: string[] | null;
      tope: number;
      tests: string | null;
    };
    const s = saludDe(h.id, estado, {
      version: 1,
      integradas: d.fila ? { [h.id]: d.fila as EstadoSalud["integradas"][string] } : {},
      bienNo: d.bienNo ? [h.id] : [],
      chequeos: d.chequeo ? { [h.id]: d.chequeo } : {},
      corriendo: [],
    });
    return promptArreglar({
      id: d.id,
      proyecto: d.proyecto,
      ruta: d.ruta,
      rama: d.rama,
      head_antes: d.fila?.head_antes || null,
      head_despues: d.fila?.head_despues || null,
      commits: d.commits,
      tope: d.tope,
      motivo: s.rojo ? s.motivo : "tests",
      tests: d.tests,
      cola: s.rojo ? s.cola : null,
      rc: s.rojo ? s.rc : null,
    });
  },
  async pasar(h) {
    return m.paneles
      .pasar({
        id: h.id,
        proyecto: h.proyecto,
        rama: h.rama,
        commits: h.commits,
        tarea: h.tarea,
        resultado: h.resultado,
        decision: h.decision,
      })
      .then(promptPasar, (e) => {
        throw new Error(mensaje(e));
      });
  },
});

export const fuentePaneles: FuentePaneles = MODO.fixtures || !main ? fija : conPa(main);
