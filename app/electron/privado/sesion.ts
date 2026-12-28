import { spawn, type ChildProcessByStdio } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, constants, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import {
  aplicarModo, autoaprueba, cortar, esModo, lineaModo, lineaParar, lineaPermiso, lineaUsuario, MODO_DEFAULT, parsearLinea, sinMcpConfig,
  type Evento, type Modo,
} from "../lider-arma.ts";
import { inputRespondido, respuestasValidas } from "../preguntas.ts";
import type { Sesion } from "./boveda.ts";
import { borrarConsultas, consultasDe, crearConsultas, guardarAjustesConsulta, guardarInternet, leerAjustesConsulta, leerInternet, normalizarProhibidas, prepararCarpetaHost, type Consulta, type RespuestaConsulta } from "./delegar.ts";
import type { Detector } from "./filtro.ts";
import {
  argvClaudePrivado, argvDshPrivado, argvEncierro, argvMcpConsulta, entornoDshConsulta, entornoDshPrivado, entornoPrivado, HERRAMIENTA_CONSULTA, nodoAdentro,
  type CarpetasDsh, type FaltaDsh, type McpConsulta, type RutaSistema,
} from "./lanzador.ts";
import { pedidoDe, type PedidoPrivado } from "./pedido.ts";
import * as registro from "./registro.ts";
import { abrirArchivoSinEnlaces, enCarpetaSinEnlaces, leerArchivoSinEnlaces } from "./sin-enlaces.ts";

type CodigoModelo = "modelo" | "gpu-ocupada" | "arranque" | "espera" | "slots" | "volcado";
type Codigo = "ocupado" | "cerrada" | "nombre" | "arnes" | CodigoModelo | "lanzar" | "falta" | "sin-dsh";
class ErrorPrivado extends Error {
  readonly codigo: Codigo;
  /** Sólo con `sin-dsh`: qué es lo que falta. */
  readonly motivo?: FaltaDsh["falta"];

  constructor(codigo: Codigo, motivo?: FaltaDsh["falta"]) {
    super(codigo);
    this.codigo = codigo;
    if (motivo) this.motivo = motivo;
  }
}

/**
 * Por qué no se usó el modelo (electron/privado-modelo.ts): `slots` si el servidor expone sus prompts, `volcado` si
 * puede volcar su memoria al disco, `gpu-ocupada` si hay un juego en curso, `arranque` si la unit no arrancó,
 * `espera` si no estuvo lista a tiempo; si no, `modelo`.
 */
function codigoDeModelo(error: unknown): CodigoModelo {
  try {
    const codigo = error && typeof error === "object" && "codigo" in error ? error.codigo : null;
    return codigo === "slots" || codigo === "volcado" || codigo === "gpu-ocupada" || codigo === "arranque" || codigo === "espera"
      ? codigo
      : "modelo";
  } catch {
    return "modelo";
  }
}

/** Con un turno en curso, cada cuánto se mira si el modelo contesta, y cuántas veces seguidas puede no hacerlo. */
export const CADA_SALUD_MS = 3000;
export const FALLOS_SALUD = 3;

export type EventoPrivado = { tipo: "chat"; id: string; evento: Evento }
  | { tipo: "turno"; id: string; enCurso: boolean }
  | { tipo: "registro" }
  | { tipo: "pedido"; id: string; pedido: PedidoPrivado }
  | { tipo: "pedidoFuera"; id: string; pedido: string }
  | { tipo: "consulta"; id: string; consulta: Consulta }
  /** El chat quedó esperando a la persona (aprobación, plan, pregunta o consulta), o dejó de esperar: la barra avisa. */
  | { tipo: "te-espera"; id: string; espera: boolean };

export type RespuestaPedido = { ok: boolean; mensaje?: string; respuestas?: unknown };

export type Deps = {
  boveda: Sesion;
  uid: number;
  gid: number;
  claude: string;
  sistema: RutaSistema[];
  /** El paquete de dsh, la `dist-electron` y el `node` de hoy, o lo que falta para correr dsh. Se pide en cada lanzamiento. */
  dsh?(): CarpetasDsh | FaltaDsh;
  modelo(): Promise<{ url: string; ctx: number; modelo: string; effort: string; niveles?: readonly string[] }>;
  emitir(e: EventoPrivado): void;
  alTurno(enCurso: boolean): void;
  /** `true` si el modelo de esa URL contesta `/health` (electron/privado-modelo.ts). */
  salud(url: string): Promise<boolean>;
  lanzar?: typeof spawn;
  lang?: string;
  /** El `resolv.conf` del host (para las pruebas). */
  resolvConf?: string;
  /** Lo que «Consultar a Claude» necesita del host; sin esto no existe. */
  consulta?: {
    runtime: string;
    env: Record<string, string | undefined>;
    detector: Detector;
    /** El MCP que entra al encierro, o `null` si esta instalación no lo tiene a mano. */
    mcp(): McpConsulta | null;
    esperaMs?: number;
  };
};

/** Dónde termina hoy el `resolv.conf` del host (suele ser un enlace a /run); `null` si no lleva a ningún archivo. */
export function destinoResolv(ruta = "/etc/resolv.conf"): string | null {
  try {
    return realpathSync(ruta);
  } catch {
    return null;
  }
}

export type ResultadoMcp = { ok: true } | { ok: false; detalle: string };

const noExiste = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";

/** Lee `estado/<arnés>/mcp.json` sin seguir enlaces; si no existe el archivo ni alguna carpeta del camino, `null`. */
function leerMcpJson(raiz: string, arnes: registro.Arnes): string | null {
  try {
    return enCarpetaSinEnlaces(raiz, ["estado", arnes], false, (ruta) => leerArchivoSinEnlaces(join(ruta, "mcp.json")));
  } catch (error) {
    if (noExiste(error)) return null;
    throw error;
  }
}

/**
 * Valida `estado/<arnés>/mcp.json` antes de lanzar `claude` o `dsh`: si no existe, es válido (se lanza como siempre);
 * si existe, tiene que ser JSON válido y un objeto con `mcpServers` objeto. Nunca modifica ni borra el archivo.
 */
export function validarMcpJson(raiz: string, arnes: registro.Arnes = "claude"): ResultadoMcp {
  let texto: string | null;
  try {
    texto = leerMcpJson(raiz, arnes);
  } catch {
    return { ok: false, detalle: "no se pudo leer" };
  }
  if (texto === null) return { ok: true };
  let datos: unknown;
  try {
    datos = JSON.parse(texto);
  } catch {
    return { ok: false, detalle: "JSON inválido" };
  }
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
    return { ok: false, detalle: "debe ser un objeto JSON" };
  }
  const servidores = (datos as Record<string, unknown>).mcpServers;
  if (!servidores || typeof servidores !== "object" || Array.isArray(servidores)) {
    return { ok: false, detalle: "falta el objeto mcpServers" };
  }
  return { ok: true };
}

/**
 * `true` si `claude` ya guardó la sesión de ese chat: pasa aunque el primer turno se haya cortado, y entonces sólo se
 * puede retomar (`--session-id` contesta «already in use»). No sigue enlaces; ante cualquier duda, `false`.
 */
function haySesionDeClaude(raiz: string, sid: string): boolean {
  const base = ["estado", "claude", "projects"];
  try {
    const carpetas = enCarpetaSinEnlaces(raiz, base, false, (ruta) => readdirSync(ruta, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
    return carpetas.some((nombre) => {
      try {
        enCarpetaSinEnlaces(raiz, [...base, nombre], false, (ruta) => closeSync(abrirArchivoSinEnlaces(join(ruta, `${sid}.jsonl`), constants.O_RDONLY)));
        return true;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

/** Lo que dice `claude` por stderr al pedirle una sesión nueva con un id que ya guardó. */
const SESION_EN_USO = /Session ID \S+ is already in use/;

type Proceso = {
  id: string;
  modelo: string;
  url: string;
  ctx: number;
  effort: string;
  /** Lo que `claude` preguntó y la persona todavía no contestó. */
  pedidos: Map<string, { ev: PedidoPrivado; input: unknown; tool_use_id: string | null }>;
  /** Los `set_permission_mode` mandados que `claude` todavía no contestó. */
  modosEnVuelo: Set<string>;
  hijo: ChildProcessByStdio<Writable, Readable, Readable>;
  salida: Promise<void>;
  detencion?: Promise<void>;
  avisoMcp?: string;
  /** Se lanzó con `consultar_claude` a mano. */
  consulta: boolean;
  /** Se lanzó con la red del guardián; `false`, en el namespace sin internet. */
  internet: boolean;
};
type Turno = { proceso: Proceso; texto: string; reloj?: ReturnType<typeof setTimeout>; vigia?: ReturnType<typeof setTimeout> };

function leerRegistro<T>(hacer: () => T): T {
  try {
    return hacer();
  } catch (error) {
    const codigo = error instanceof registro.ErrorRegistro ? error.codigo : null;
    throw new ErrorPrivado(codigo === "nombre" || codigo === "arnes" ? codigo : "falta");
  }
}

function sinErrorCrudo(e: Evento): Evento {
  if (e.tipo === "fin" && e.error !== null) return { ...e, error: "lanzar" };
  if (e.tipo === "control" && !e.ok) return { ...e, error: "lanzar" };
  if (e.tipo === "aviso") {
    const a = e.aviso;
    if (a.clase === "reintento" && a.error !== null) return { ...e, aviso: { ...a, error: "lanzar" } };
    if (a.clase === "salio" && a.texto !== null) return { ...e, aviso: { ...a, texto: "lanzar" } };
    if (a.clase === "error") return { ...e, aviso: { ...a, texto: "lanzar", codigo: "lanzar" } };
    if (a.clase === "nota" && a.grave) return { ...e, aviso: { ...a, texto: "lanzar" } };
  }
  return e;
}

export function crearPrivado(deps: Deps) {
  const { boveda } = deps;
  const raiz = boveda.raiz;
  // Antes de que corra ningún agente: así la carpeta del host nace marcada.
  try {
    prepararCarpetaHost(raiz);
  } catch {
    // Se vuelve a intentar antes de cada encierro, que sin ella no se lanza.
  }
  let vivo: Proceso | undefined;
  let turno: Turno | undefined;
  let preparando = false;
  let cerrando: Promise<void> | undefined;
  const usadosPorChat = new Map<string, number>();
  /** Los chats con algo que sólo la persona puede contestar. */
  const esperando = new Set<string>();
  const consultas = deps.consulta && crearConsultas({
    ...deps.consulta, raiz, claude: deps.claude,
    emitir: (id, consulta) => {
      deps.emitir({ tipo: "consulta", id, consulta });
      avisarEspera(id);
    },
  });
  function avisarEspera(id: string): void {
    const espera = (vivo?.id === id && vivo.pedidos.size > 0) || consultas?.pendiente(id)?.estado === "pendiente";
    if (espera === esperando.has(id)) return;
    if (espera) esperando.add(id);
    else esperando.delete(id);
    deps.emitir({ tipo: "te-espera", id, espera });
  }
  /** El MCP a ofrecer ahora, o `null`: apagado en los ajustes de la bóveda, o no disponible acá. */
  const mcpConsulta = () => (deps.consulta && leerAjustesConsulta(raiz).activa ? deps.consulta.mcp() : null);

  function verificarAbierta(): void {
    if (cerrando) throw new ErrorPrivado("cerrada");
  }

  function chatDe(id: string): registro.Chat {
    const chat = leerRegistro(() => registro.listar(raiz)).chats.find((c) => c.id === id);
    if (!chat) throw new ErrorPrivado("falta");
    return chat;
  }

  function avisarTurno(id: string, enCurso: boolean): void {
    deps.alTurno(enCurso);
    deps.emitir({ tipo: "turno", id, enCurso });
  }

  function quitarPedido(proceso: Proceso, pedido: string): void {
    if (!proceso.pedidos.delete(pedido)) return;
    deps.emitir({ tipo: "pedidoFuera", id: proceso.id, pedido });
    avisarEspera(proceso.id);
  }

  function terminarTurno(proceso: Proceso, fin: Extract<Evento, { tipo: "fin" }>, completo: boolean): void {
    if (!turno || turno.proceso !== proceso) return;
    clearTimeout(turno.reloj);
    clearTimeout(turno.vigia);
    turno = undefined;
    const { id } = proceso;
    for (const pedido of [...proceso.pedidos.keys()]) quitarPedido(proceso, pedido);
    consultas?.finDeTurno(id);
    try {
      registro.anotar(raiz, id, { t: "ev", e: fin, ts: Date.now() });
      if (completo) registro.tocar(raiz, id, { turnos: chatDe(id).turnos + 1 });
    } catch {
      fin = { tipo: "fin", error: fin.error ?? "falta", ttl: null };
    }
    deps.emitir({ tipo: "chat", id, evento: fin });
    avisarTurno(id, false);
    // Apagaron el internet a mitad del turno: no queda nada del chat corriendo con red.
    cortarSiSobraRed();
    deps.emitir({ tipo: "registro" });
  }

  /** Con el interruptor apagado y sin turno en curso, baja el proceso que todavía tiene internet. */
  function cortarSiSobraRed(): void {
    if (vivo?.internet && !turno && !preparando && !leerInternet(raiz)) void detener(vivo);
  }

  function detener(proceso: Proceso): Promise<void> {
    return proceso.detencion ??= (async () => {
      const { hijo } = proceso;
      hijo.stdin.end();
      const reloj = setTimeout(() => hijo.kill("SIGKILL"), 2000);
      try {
        await proceso.salida;
      } finally {
        clearTimeout(reloj);
      }
    })();
  }

  // Con el modelo caído, `claude` reintenta durante minutos contra un servidor que se reinicia: se corta el turno.
  function vigilar(actual: Turno, fallos = 0): void {
    actual.vigia = setTimeout(async () => {
      let contesta = false;
      try {
        contesta = await deps.salud(actual.proceso.url);
      } catch {
        // Un sondeo que falla cuenta como sin respuesta.
      }
      if (turno !== actual) return;
      const seguidos = contesta ? 0 : fallos + 1;
      if (seguidos < FALLOS_SALUD) return vigilar(actual, seguidos);
      const { proceso } = actual;
      // El turno cuenta: `claude` ya guardó el mensaje en su sesión, y el que sigue la tiene que retomar.
      terminarTurno(proceso, { tipo: "fin", error: "modelo-caido", ttl: null }, true);
      proceso.hijo.kill("SIGINT");
      void detener(proceso);
    }, CADA_SALUD_MS);
  }

  // Corre antes de cada turno: un servidor reiniciado vuelve a los límites de su unit.
  async function revisarModelo(): ReturnType<Deps["modelo"]> {
    let m: Awaited<ReturnType<Deps["modelo"]>>;
    try {
      m = await deps.modelo();
    } catch (error) {
      verificarAbierta();
      throw new ErrorPrivado(codigoDeModelo(error));
    }
    verificarAbierta();
    return m;
  }

  // El de la persona si eligió uno; si no, el del modelo.
  const effortDe = (chat: registro.Chat, m: Awaited<ReturnType<Deps["modelo"]>>) => chat.effort ?? m.effort;

  function pedir(proceso: Proceso, e: Extract<Evento, { tipo: "permiso" }>): void {
    const chat = chatDe(proceso.id);
    // La aprobación de una consulta es la tarjeta del host (delegar.ts): no se pide dos veces.
    if ((proceso.consulta && e.herramienta === HERRAMIENTA_CONSULTA) || autoaprueba(chat.modo ?? MODO_DEFAULT, e.herramienta, chat.modoPrevio)) {
      proceso.hijo.stdin.write(lineaPermiso(e.id, { behavior: "allow", updatedInput: e.input }, e.tool_use_id));
      return;
    }
    const ev = pedidoDe(e);
    proceso.pedidos.set(e.id, { ev, input: e.input, tool_use_id: e.tool_use_id });
    deps.emitir({ tipo: "pedido", id: proceso.id, pedido: ev });
    avisarEspera(proceso.id);
  }

  /** Guarda el modo del chat y, con su `claude` vivo, se lo dice (también a mitad de un turno), salvo que venga de él. */
  function ponerModo(chat: registro.Chat, modo: Modo, deClaude = false): void {
    const g = { modo: chat.modo ?? MODO_DEFAULT, modoPrevio: chat.modoPrevio };
    if (!aplicarModo(g, modo)) return;
    leerRegistro(() => registro.configurar(raiz, chat.id, { modo: g.modo, modoPrevio: g.modoPrevio }));
    if (!deClaude && vivo?.id === chat.id && !vivo.detencion) {
      const pedido = randomUUID();
      vivo.modosEnVuelo.add(pedido);
      vivo.hijo.stdin.write(lineaModo(pedido, modo));
    }
    deps.emitir({ tipo: "registro" });
  }

  async function lanzarProceso(id: string, elegido: Awaited<ReturnType<Deps["modelo"]>>, retomar = false): Promise<Proceso> {
    // El socket se abre antes de leer el chat: desde esa lectura no puede haber esperas. Sin consultas, no se espera nada.
    const mcpHost = mcpConsulta();
    if (!mcpHost) return lanzarCon(id, elegido, retomar);
    let canal: { socket: string; cerrar(): void };
    try {
      canal = await consultas!.abrirCanal(id);
    } catch {
      throw new ErrorPrivado("lanzar");
    }
    try {
      verificarAbierta();
      return lanzarCon(id, elegido, retomar, { ...mcpHost, socket: canal.socket }, canal);
    } catch (error) {
      canal.cerrar();
      throw error;
    }
  }

  function lanzarCon(
    id: string, elegido: Awaited<ReturnType<Deps["modelo"]>>, retomar: boolean,
    consulta?: McpConsulta & { socket: string }, canal?: { cerrar(): void },
  ): Proceso {
    // Recién acá: mientras cargaba el modelo o bajaba el `claude` anterior la persona pudo cambiar el modo o el esfuerzo.
    // Desde esta lectura hasta que el proceso queda vivo no hay esperas.
    const chat = chatDe(id);
    const m = { ...elegido, effort: effortDe(chat, elegido) };
    const enDsh = chat.arnes === "dsh";
    let dsh: CarpetasDsh | undefined;
    if (enDsh) {
      const hay = deps.dsh?.() ?? { falta: "dsh" as const };
      if ("falta" in hay) throw new ErrorPrivado("sin-dsh", hay.falta);
      dsh = hay;
    }
    const internet = leerInternet(raiz);
    let env: Record<string, string>;
    try {
      env = enDsh ? entornoDshPrivado({ ...m, lang: deps.lang, internet }) : entornoPrivado({ ...m, lang: deps.lang });
      // Claude Code tiene que aguantar a que la persona decida; dsh se entera por su MCP.
      if (consulta) Object.assign(env, enDsh ? entornoDshConsulta(consulta, internet) : { MCP_TOOL_TIMEOUT: String(30 * 60_000) });
      if (!Number.isSafeInteger(m.ctx) || m.ctx <= 0 || [m.modelo, m.effort].some((v) => !v || v.startsWith("-") || /[\s\0]/.test(v)))
        throw new ErrorPrivado("modelo");
    } catch {
      throw new ErrorPrivado("modelo");
    }

    // Cada arnés tiene el suyo. El de dsh lo lee el puente adentro del encierro: acá se valida para avisar y, si está mal, pedirle que no lo use.
    const mcp = validarMcpJson(raiz, chat.arnes);
    if (enDsh && !mcp.ok) env.TRAMA_DSH_SIN_MCP = "1";
    let hijo: Proceso["hijo"];
    const resume = !enDsh && (retomar || chat.turnos > 0 || haySesionDeClaude(raiz, chat.id));
    try {
      const cwd = `/boveda/proyectos/${chat.proyecto}`;
      let comando: string[];
      if (dsh) comando = argvDshPrivado({ ...m, sid: chat.id, nombre: chat.id, cwd, nodo: nodoAdentro(dsh) });
      else {
        const base = argvClaudePrivado({ ...m, sid: chat.id, nombre: chat.id, resume, modo: chat.modo, consulta, internet });
        comando = mcp.ok ? base : sinMcpConfig(base);
        if (consulta) comando = [...comando, ...argvMcpConsulta(consulta)];
      }
      // El encierro entra a la red por el pid: si ya es otro, podría ser una con internet.
      if (!internet && !boveda.sinRedSigue()) throw new ErrorPrivado("lanzar");
      // Donde se monta la tapa sobre los archivos del host.
      prepararCarpetaHost(raiz);
      const { cmd, args } = argvEncierro({
        pidGuardian: boveda.pidGuardian, uid: deps.uid, gid: deps.gid, montaje: boveda.montaje,
        // En cada lanzamiento: NetworkManager y compañía cambian el enlace con la bóveda abierta.
        resolv: { origen: boveda.resolv, destino: destinoResolv(deps.resolvConf) },
        ...(internet ? {} : { sinRed: boveda.pidSinRed }),
        claude: deps.claude, cwd, sistema: deps.sistema, ...(dsh ? { dsh } : {}), ...(consulta ? { consulta } : {}),
        // El título viene del chat. El nombre del CLI usa el UUID porque el argv se lee desde afuera.
        comando,
      });
      hijo = (deps.lanzar ?? spawn)(cmd, args, { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    } catch {
      throw new ErrorPrivado("lanzar");
    }

    let avisarSalida!: () => void;
    const salida = new Promise<void>((resolver) => { avisarSalida = resolver; });
    const avisoMcp = mcp.ok ? undefined : `mcp.json tiene un error (${mcp.detalle}): este turno va sin MCP`;
    const proceso: Proceso = { id: chat.id, modelo: m.modelo, url: m.url, ctx: m.ctx, effort: m.effort, pedidos: new Map(), modosEnVuelo: new Set(), hijo, salida, avisoMcp, consulta: !!consulta, internet };
    vivo = proceso;

    function fallo(codigo: "lanzar" | "falta") {
      void detener(proceso);
      terminarTurno(proceso, { tipo: "fin", error: codigo, ttl: null }, false);
    }

    function recibir(linea: string): void {
      let eventos: Evento[];
      try {
        // Un chat privado no hace mirar el disco por las rutas que nombra.
        eventos = parsearLinea(linea, { sinDisco: true });
      } catch {
        fallo("lanzar");
        return;
      }
      for (const crudo of eventos) {
        // Un proceso que se está bajando ya no escribe en el chat.
        if (cerrando || vivo !== proceso || proceso.detencion) continue;
        if (crudo.tipo === "permiso") {
          try {
            pedir(proceso, crudo);
          } catch {
            fallo("falta");
            return;
          }
          continue;
        }
        if (crudo.tipo === "permisoFuera") {
          quitarPedido(proceso, crudo.id);
          continue;
        }
        if (crudo.tipo === "control") proceso.modosEnVuelo.delete(crudo.id);
        if (crudo.tipo === "modo") {
          // Si `claude` quedó en otro modo, manda el suyo. Con un cambio propio sin contestar lo que informa es viejo (al
          // aprobar un plan pasa un momento por otro modo). dsh no tiene modos.
          if (chat.arnes === "claude" && !proceso.modosEnVuelo.size) {
            try {
              ponerModo(chatDe(chat.id), crudo.modo, true);
            } catch {
              fallo("falta");
              return;
            }
          }
          continue;
        }
        const evento = sinErrorCrudo(crudo);
        if (evento.tipo === "contexto") {
          const n = registro.tokensDeUso(evento.usage);
          if (n !== null) usadosPorChat.set(chat.id, n);
        } else if (evento.tipo === "aviso" && evento.aviso.clase === "compacto") {
          usadosPorChat.delete(chat.id);
        }
        if (evento.tipo === "fin") {
          terminarTurno(proceso, evento, true);
          continue;
        }
        try {
          registro.anotar(raiz, chat.id, { t: "ev", e: evento, ts: Date.now() });
        } catch {
          fallo("falta");
          return;
        }
        deps.emitir({ tipo: "chat", id: chat.id, evento });
      }
    }

    // Sólo para reconocer ese error: queda la cola en memoria, no se anota ni se muestra.
    let errores = "";
    hijo.stderr?.on("data", (trozo) => { errores = (errores + String(trozo)).slice(-2000); });
    hijo.stderr?.on("error", () => {});

    let resto = "";
    hijo.stdout.setEncoding("utf8").on("data", (trozo: string) => {
      const corte = cortar(resto, trozo);
      resto = corte.resto;
      for (const linea of corte.lineas) recibir(linea);
    });
    hijo.stdout.on("error", () => fallo("lanzar"));
    hijo.stdin.on("error", () => fallo("lanzar"));
    hijo.on("error", () => fallo("lanzar"));
    hijo.once("close", () => {
      if (resto) recibir(resto);
      resto = "";
      if (vivo === proceso) vivo = undefined;
      canal?.cerrar();
      avisarSalida();
      const actual = turno;
      // Respaldo de `haySesionDeClaude`: se relanza retomando y se le vuelve a mandar el mensaje.
      if (!enDsh && !resume && !cerrando && !proceso.detencion && actual?.proceso === proceso && actual.reloj === undefined && SESION_EN_USO.test(errores)) {
        void retomarTurno(actual, elegido);
        return;
      }
      terminarTurno(proceso, { tipo: "fin", error: "lanzar", ttl: null }, false);
    });
    return proceso;
  }

  async function retomarTurno(actual: Turno, elegido: Awaited<ReturnType<Deps["modelo"]>>): Promise<void> {
    const anterior = actual.proceso;
    try {
      const proceso = await lanzarProceso(anterior.id, elegido, true);
      // Mientras tanto el turno se pudo cortar.
      if (turno !== actual) return void detener(proceso);
      actual.proceso = proceso;
      proceso.hijo.stdin.write(lineaUsuario(actual.texto));
    } catch {
      terminarTurno(anterior, { tipo: "fin", error: "lanzar", ttl: null }, false);
    }
  }

  async function preparar(chat: registro.Chat): Promise<Proceso> {
    const actual = vivo;
    if (actual?.id === chat.id && !actual.detencion) {
      const m = await revisarModelo();
      if (actual.modelo === m.modelo && actual.url === m.url && actual.ctx === m.ctx && actual.effort === effortDe(chatDe(chat.id), m)
        && actual.consulta === !!mcpConsulta() && actual.internet === leerInternet(raiz)) return actual;
      await detener(actual);
      verificarAbierta();
      return lanzarProceso(chat.id, m);
    }
    if (actual) await detener(actual);
    verificarAbierta();
    const m = await revisarModelo();
    return lanzarProceso(chat.id, m);
  }

  function cerrar(): Promise<void> {
    usadosPorChat.clear();
    // Ya, sin esperar al proceso: lo que se esté mandando se corta con la bóveda.
    consultas?.cerrar();
    return cerrando ??= Promise.resolve().then(() => vivo ? detener(vivo) : undefined);
  }
  boveda.alCerrar(() => { void cerrar(); });

  return {
    listar() {
      verificarAbierta();
      const datos = leerRegistro(() => registro.listar(raiz));
      // Lo que rige de verdad: apagado, y sin un proceso que todavía tenga red terminando su turno.
      return { ...datos, sinInternet: !leerInternet(raiz) && !(vivo?.internet && !vivo.detencion), esperan: [...esperando] };
    },
    crearProyecto(nombre: string) {
      verificarAbierta();
      leerRegistro(() => registro.crearProyecto(raiz, nombre));
      deps.emitir({ tipo: "registro" });
    },
    nuevo(proyecto: string, arnes?: registro.Arnes) {
      verificarAbierta();
      const nuevo = leerRegistro(() => registro.nuevoChat(raiz, proyecto, arnes));
      deps.emitir({ tipo: "registro" });
      return nuevo;
    },
    historial(id: string) {
      verificarAbierta();
      return leerRegistro(() => registro.historial(raiz, id));
    },
    /** Las consultas a Claude del chat: las terminadas y, si hay, la que espera. Salen del registro del host. */
    consultas(id: string): Consulta[] {
      verificarAbierta();
      chatDe(id);
      const hechas = leerRegistro(() => consultasDe(raiz, id));
      const espera = consultas?.pendiente(id);
      return espera ? [...hechas.filter((c) => c.id !== espera.id), espera] : hechas;
    },
    responderConsulta(id: string, consulta: string, r: RespuestaConsulta) {
      verificarAbierta();
      chatDe(id);
      return consultas?.responder(id, consulta, r) ?? { ok: false as const, error: "falta" as const };
    },
    ajustesConsulta() {
      verificarAbierta();
      return { ...leerAjustesConsulta(raiz), disponible: !!deps.consulta?.mcp(), internet: leerInternet(raiz) };
    },
    ajustarConsulta(x: { activa?: boolean; prohibidas?: unknown; internet?: boolean }) {
      verificarAbierta();
      if (x.internet !== undefined) {
        guardarInternet(raiz, x.internet);
        cortarSiSobraRed();
        // El chat muestra «Sin internet».
        deps.emitir({ tipo: "registro" });
      }
      if (x.activa === undefined && x.prohibidas === undefined) return;
      const antes = leerAjustesConsulta(raiz);
      const nuevo = {
        activa: x.activa ?? antes.activa,
        prohibidas: x.prohibidas === undefined ? antes.prohibidas : normalizarProhibidas(x.prohibidas),
      };
      guardarAjustesConsulta(raiz, nuevo);
      // Apagarla corta lo que esté esperando o saliendo.
      if (!nuevo.activa && vivo) consultas?.cancelar(vivo.id);
    },
    async enviar(id: string, texto: string) {
      verificarAbierta();
      if (turno || preparando) throw new ErrorPrivado("ocupado");
      const chat = chatDe(id);
      preparando = true;
      try {
        const proceso = await preparar(chat);
        verificarAbierta();
        if (proceso !== vivo || proceso.detencion) throw new ErrorPrivado("lanzar");
        leerRegistro(() => {
          registro.anotar(raiz, id, { t: "yo", texto, ts: Date.now() });
          // Se relee: mientras cargaba el modelo la persona pudo renombrar el chat.
          registro.tocar(raiz, id, chatDe(id).titulo ? {} : { titulo: registro.tituloDe(texto) });
        });
        if (proceso.avisoMcp) {
          deps.emitir({ tipo: "chat", id, evento: { tipo: "aviso", aviso: { clase: "nota", texto: proceso.avisoMcp, grave: false } } });
          proceso.avisoMcp = undefined;
        }
        turno = { proceso, texto };
        vigilar(turno);
        // Node entrega los datos de stdout después de esta escritura.
        proceso.hijo.stdin.write(lineaUsuario(texto));
        avisarTurno(id, true);
      } finally {
        preparando = false;
      }
    },
    parar(id: string) {
      verificarAbierta();
      const actual = turno;
      if (!actual || actual.proceso.id !== id || actual.reloj !== undefined) return;
      const { hijo } = actual.proceso;
      actual.reloj = setTimeout(() => {
        if (turno === actual) hijo.kill("SIGINT");
      }, 3000);
      hijo.stdin.write(lineaParar(randomUUID()));
    },
    cambiarModo(id: string, modo: unknown) {
      verificarAbierta();
      if (!esModo(modo)) throw new ErrorPrivado("falta");
      const chat = chatDe(id);
      // dsh no tiene modos.
      if (chat.arnes === "dsh") throw new ErrorPrivado("arnes");
      ponerModo(chat, modo);
    },
    // Rige desde el próximo mensaje: `preparar` relanza `claude` con `--resume`.
    cambiarEffort(id: string, effort: string) {
      verificarAbierta();
      chatDe(id);
      leerRegistro(() => registro.configurar(raiz, id, { effort }));
      deps.emitir({ tipo: "registro" });
    },
    renombrar(id: string, titulo: string) {
      verificarAbierta();
      const limpio = leerRegistro(() => registro.renombrarChat(raiz, id, titulo));
      deps.emitir({ tipo: "registro" });
      return limpio;
    },
    pedidos(id: string): PedidoPrivado[] {
      verificarAbierta();
      return vivo?.id === id ? [...vivo.pedidos.values()].map((p) => p.ev) : [];
    },
    responder(id: string, pedido: string, r: RespuestaPedido) {
      verificarAbierta();
      const proceso = vivo;
      const q = proceso?.id === id && !proceso.detencion ? proceso.pedidos.get(pedido) : undefined;
      if (!proceso || !q) throw new ErrorPrivado("falta");
      let input = q.input;
      if (r.ok && q.ev.preguntas) {
        const answers = respuestasValidas(q.ev.preguntas, r.respuestas);
        if (!answers) throw new ErrorPrivado("falta");
        input = inputRespondido(q.input, answers);
      }
      const chat = chatDe(id);
      proceso.hijo.stdin.write(lineaPermiso(pedido, r.ok
        ? { behavior: "allow", updatedInput: input }
        : { behavior: "deny", message: r.mensaje?.trim() || "The user denied this." }, q.tool_use_id));
      quitarPedido(proceso, pedido);
      // Aprobado el plan, vuelve al modo de antes.
      if (r.ok && q.ev.herramienta === "ExitPlanMode" && chat.modo === "plan") ponerModo(chat, chat.modoPrevio ?? MODO_DEFAULT);
    },
    async borrar(id: string) {
      verificarAbierta();
      if (turno || preparando) throw new ErrorPrivado("ocupado");
      chatDe(id);
      preparando = true;
      try {
        if (vivo?.id === id) await detener(vivo);
        verificarAbierta();
        leerRegistro(() => {
          registro.borrarChat(raiz, id);
          borrarConsultas(raiz, id);
        });
        usadosPorChat.delete(id);
        deps.emitir({ tipo: "registro" });
      } finally {
        preparando = false;
      }
    },
    ocupado() {
      verificarAbierta();
      return preparando || turno !== undefined;
    },
    usados(id: string): number | null {
      verificarAbierta();
      if (usadosPorChat.has(id)) return usadosPorChat.get(id)!;
      try {
        return registro.usadosDeHistorial(leerRegistro(() => registro.historial(raiz, id)));
      } catch {
        return null;
      }
    },
    /**
     * Se llegó al tope de un turno con el bloqueo pendiente: antes de cerrar queda en el hilo por qué se cortó.
     * `texto` recibe si el turno estaba esperando a la persona.
     */
    cortarPorTope(texto: (esperaba: boolean) => string): void {
      if (cerrando || !turno) return;
      const { proceso } = turno;
      const { id } = proceso;
      try {
        deps.emitir({ tipo: "chat", id, evento: registro.anotarNota(raiz, id, texto(esperando.has(id))) });
      } catch {
        // Sin poder anotarlo igual se corta.
      }
      terminarTurno(proceso, { tipo: "fin", error: null, ttl: null }, false);
    },
    cerrar,
  };
}
