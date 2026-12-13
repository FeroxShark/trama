import { spawn, type ChildProcessByStdio } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { cortar, lineaParar, lineaUsuario, parsearLinea, sinMcpConfig, type Evento } from "../lider-arma.ts";
import type { Sesion } from "./boveda.ts";
import { argvClaudePrivado, argvDshPrivado, argvEncierro, entornoDshPrivado, entornoPrivado, nodoAdentro, type CarpetasDsh, type FaltaDsh, type RutaSistema } from "./lanzador.ts";
import * as registro from "./registro.ts";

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
  | { tipo: "registro" };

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

/**
 * Lee `estado/<arnés>/mcp.json` dentro de la bóveda sin seguir enlaces simbólicos (un agente adentro no puede redirigir
 * la lectura afuera). Si no existe el archivo ni alguna carpeta del camino, devuelve `null`.
 */
function leerMcpJson(raiz: string, arnes: registro.Arnes): string | null {
  const sinSeguir = (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const recorrer = (base: string, resto: string[]): string | null => {
    if (!resto.length) {
      const ruta = join(base, "mcp.json");
      if (process.platform !== "linux" && !lstatSync(ruta).isFile()) throw new Error("no es un archivo");
      const fd = openSync(ruta, constants.O_RDONLY | sinSeguir);
      try {
        if (!fstatSync(fd).isFile()) throw new Error("no es un archivo");
        return readFileSync(fd, "utf8");
      } finally {
        closeSync(fd);
      }
    }
    const [parte, ...siguientes] = resto;
    const ruta = join(base, parte);
    if (process.platform !== "linux") {
      if (!lstatSync(ruta).isDirectory()) throw new Error("no es una carpeta");
      return recorrer(ruta, siguientes);
    }
    const fd = openSync(ruta, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      return recorrer(`/proc/self/fd/${fd}`, siguientes);
    } finally {
      closeSync(fd);
    }
  };
  try {
    return recorrer(raiz, ["estado", arnes]);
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

type Proceso = {
  id: string;
  modelo: string;
  url: string;
  ctx: number;
  hijo: ChildProcessByStdio<Writable, Readable, null>;
  salida: Promise<void>;
  detencion?: Promise<void>;
  avisoMcp?: string;
};
type Turno = { proceso: Proceso; reloj?: ReturnType<typeof setTimeout>; vigia?: ReturnType<typeof setTimeout> };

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
  let vivo: Proceso | undefined;
  let turno: Turno | undefined;
  let preparando = false;
  let cerrando: Promise<void> | undefined;
  const usadosPorChat = new Map<string, number>();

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

  function terminarTurno(proceso: Proceso, fin: Extract<Evento, { tipo: "fin" }>, completo: boolean): void {
    if (!turno || turno.proceso !== proceso) return;
    clearTimeout(turno.reloj);
    clearTimeout(turno.vigia);
    turno = undefined;
    const { id } = proceso;
    try {
      registro.anotar(raiz, id, { t: "ev", e: fin, ts: Date.now() });
      if (completo) registro.tocar(raiz, id, { turnos: chatDe(id).turnos + 1 });
    } catch {
      fin = { tipo: "fin", error: fin.error ?? "falta", ttl: null };
    }
    deps.emitir({ tipo: "chat", id, evento: fin });
    avisarTurno(id, false);
    deps.emitir({ tipo: "registro" });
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

  async function lanzarProceso(chat: registro.Chat, m: Awaited<ReturnType<Deps["modelo"]>>): Promise<Proceso> {
    const enDsh = chat.arnes === "dsh";
    let dsh: CarpetasDsh | undefined;
    if (enDsh) {
      const hay = deps.dsh?.() ?? { falta: "dsh" as const };
      if ("falta" in hay) throw new ErrorPrivado("sin-dsh", hay.falta);
      dsh = hay;
    }
    let env: Record<string, string>;
    try {
      env = (enDsh ? entornoDshPrivado : entornoPrivado)({ ...m, lang: deps.lang });
      if (!Number.isSafeInteger(m.ctx) || m.ctx <= 0 || [m.modelo, m.effort].some((v) => !v || v.startsWith("-") || /[\s\0]/.test(v)))
        throw new ErrorPrivado("modelo");
    } catch {
      throw new ErrorPrivado("modelo");
    }

    // Cada arnés tiene el suyo. El de dsh lo lee el puente adentro del encierro: acá se valida para avisar y, si está mal, pedirle que no lo use.
    const mcp = validarMcpJson(raiz, chat.arnes);
    if (enDsh && !mcp.ok) env.TRAMA_DSH_SIN_MCP = "1";
    let hijo: Proceso["hijo"];
    try {
      const cwd = `/boveda/proyectos/${chat.proyecto}`;
      let comando: string[];
      if (dsh) comando = argvDshPrivado({ ...m, sid: chat.id, nombre: chat.id, cwd, nodo: nodoAdentro(dsh) });
      else {
        const base = argvClaudePrivado({ ...m, sid: chat.id, nombre: chat.id, resume: chat.turnos > 0 });
        comando = mcp.ok ? base : sinMcpConfig(base);
      }
      const { cmd, args } = argvEncierro({
        pidGuardian: boveda.pidGuardian, uid: deps.uid, gid: deps.gid, montaje: boveda.montaje,
        // En cada lanzamiento: NetworkManager y compañía cambian el enlace con la bóveda abierta.
        resolv: { origen: boveda.resolv, destino: destinoResolv(deps.resolvConf) },
        claude: deps.claude, cwd, sistema: deps.sistema, ...(dsh ? { dsh } : {}),
        // El título viene del chat. El nombre del CLI usa el UUID porque el argv se lee desde afuera.
        comando,
      });
      hijo = (deps.lanzar ?? spawn)(cmd, args, { env, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    } catch {
      throw new ErrorPrivado("lanzar");
    }

    let avisarSalida!: () => void;
    const salida = new Promise<void>((resolver) => { avisarSalida = resolver; });
    const avisoMcp = mcp.ok ? undefined : `mcp.json tiene un error (${mcp.detalle}): este turno va sin MCP`;
    const proceso: Proceso = { id: chat.id, modelo: m.modelo, url: m.url, ctx: m.ctx, hijo, salida, avisoMcp };
    vivo = proceso;

    function fallo(codigo: "lanzar" | "falta") {
      void detener(proceso);
      terminarTurno(proceso, { tipo: "fin", error: codigo, ttl: null }, false);
    }

    function recibir(linea: string): void {
      let eventos: Evento[];
      try {
        eventos = parsearLinea(linea);
      } catch {
        fallo("lanzar");
        return;
      }
      for (const crudo of eventos) {
        // Un proceso que se está bajando ya no escribe en el chat.
        if (crudo.tipo === "permiso" || cerrando || vivo !== proceso || proceso.detencion) continue;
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
      avisarSalida();
      terminarTurno(proceso, { tipo: "fin", error: "lanzar", ttl: null }, false);
    });
    return proceso;
  }

  async function preparar(chat: registro.Chat): Promise<Proceso> {
    const actual = vivo;
    if (actual?.id === chat.id && !actual.detencion) {
      const m = await revisarModelo();
      if (actual.modelo === m.modelo && actual.url === m.url && actual.ctx === m.ctx) return actual;
      await detener(actual);
      verificarAbierta();
      return lanzarProceso(chat, m);
    }
    if (actual) await detener(actual);
    verificarAbierta();
    const m = await revisarModelo();
    return lanzarProceso(chat, m);
  }

  function cerrar(): Promise<void> {
    usadosPorChat.clear();
    return cerrando ??= Promise.resolve().then(() => vivo ? detener(vivo) : undefined);
  }
  boveda.alCerrar(() => { void cerrar(); });

  return {
    listar() {
      verificarAbierta();
      return leerRegistro(() => registro.listar(raiz));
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
          registro.tocar(raiz, id, chat.titulo ? {} : { titulo: registro.tituloDe(texto) });
        });
        if (proceso.avisoMcp) {
          deps.emitir({ tipo: "chat", id, evento: { tipo: "aviso", aviso: { clase: "nota", texto: proceso.avisoMcp, grave: false } } });
          proceso.avisoMcp = undefined;
        }
        turno = { proceso };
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
    async borrar(id: string) {
      verificarAbierta();
      if (turno || preparando) throw new ErrorPrivado("ocupado");
      chatDe(id);
      preparando = true;
      try {
        if (vivo?.id === id) await detener(vivo);
        verificarAbierta();
        leerRegistro(() => registro.borrarChat(raiz, id));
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
    cerrar,
  };
}
