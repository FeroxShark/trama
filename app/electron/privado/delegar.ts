// Privado: «Consultar a Claude». El host recibe por un socket lo que un chat quiere preguntar, lo filtra, se lo muestra a la
// persona y sólo con su toque corre `claude -p` con la suscripción, sin herramientas, sin MCP, sin ajustes y fuera de la
// bóveda. La aprobación la impone este proceso y no Claude Code: el agente puede escribir sus propios permisos.
// Los ajustes y el registro viven en `.anfitrion/`, dentro de la bóveda pero tapada en el encierro (lanzador.ts): el
// agente no puede leer la lista, prenderse la función ni retocar lo que ya salió.
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { closeSync, constants, openSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import { lineaUsuario } from "../lider-arma.ts";
import { MOTIVO_PARA_EL_MODELO, revisarConsulta, TOPE_CONSULTA, type Detector, type MotivoFiltro } from "./filtro.ts";
import { abrirArchivoSinEnlaces, enCarpetaSinEnlaces, leerArchivoSinEnlaces, leerColaSinEnlaces } from "./sin-enlaces.ts";

/** La carpeta de la bóveda que el encierro tapa. */
export const CARPETA_HOST = ".anfitrion";
export const MODELOS_CONSULTA = ["sonnet", "opus"] as const;
export type ModeloConsulta = (typeof MODELOS_CONSULTA)[number];
export type AjustesConsulta = { activa: boolean; prohibidas: string[] };
export type EstadoConsulta = "pendiente" | "enviando" | "respondida" | "rechazada" | "frenada" | "fallo" | "cancelada";
export type Consulta = {
  id: string;
  ts: number;
  estado: EstadoConsulta;
  texto: string;
  paraQue: string;
  modelo: ModeloConsulta | null;
  respuesta?: string;
  motivo?: MotivoFiltro;
};
export type RespuestaConsulta = { ok: boolean; texto?: string; modelo?: string };

/** Cuánto espera una consulta a que la persona decida: menos que el tope de un turno con la bóveda por bloquearse. */
export const ESPERA_PERSONA_MS = 29 * 60_000;
export const ESPERA_CLAUDE_MS = 10 * 60_000;
const TOPE_PEDIDO = 64 * 1024;
const TOPE_RESPUESTA = 100_000;
const TOPE_REGISTRO = 8 * 1024 * 1024;
/** Los pedidos que el filtro frena en un turno y todavía se anotan; los que siguen se contestan sin dejar tarjeta. */
export const TOPE_FRENADOS = 5;
/** La deja el host al armar `.anfitrion/`: sin ella, lo que haya adentro pudo escribirlo el agente (bóvedas de antes de la tapa). */
const MARCA = "host";

const SISTEMA = "Respondé la consulta que sigue, en su idioma. No tenés herramientas, archivos ni contexto adicional.";

const noExiste = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";

function leerJson(carpeta: string, nombre: string): any {
  return JSON.parse(leerArchivoSinEnlaces(join(carpeta, nombre)));
}

/** Por un temporal y `rename`: un corte no deja el archivo a medias, y un enlace puesto ahí se reemplaza. */
function escribirJson(carpeta: string, nombre: string, datos: unknown): void {
  const temporal = join(carpeta, `.ajuste-${randomUUID()}.tmp`);
  const fd = openSync(temporal, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(datos) + "\n");
  } finally {
    closeSync(fd);
  }
  try {
    renameSync(temporal, join(carpeta, nombre));
  } catch (error) {
    unlinkSync(temporal);
    throw error;
  }
}

/**
 * Arma `.anfitrion/` si falta (un enlace puesto ahí se aparta). Antes de cada encierro: tiene que haber dónde montar la
 * tapa. Si la primera vez ya traía algo, no lo escribió el host: las consultas quedan apagadas.
 */
export function prepararCarpetaHost(raiz: string): void {
  enCarpetaSinEnlaces(raiz, [CARPETA_HOST], true, (carpeta) => {
    const hay = readdirSync(carpeta);
    if (hay.includes(MARCA)) return;
    if (hay.length) {
      let prohibidas: string[] = [];
      try {
        prohibidas = normalizarProhibidas(leerJson(carpeta, "consultas.json")?.prohibidas);
      } catch {
        // Sin lista que rescatar.
      }
      try {
        escribirJson(carpeta, "consultas.json", { activa: false, prohibidas });
      } catch {
        // Lo que ocupe ese lugar tampoco se puede leer: apagadas igual.
      }
    }
    escribirJson(carpeta, MARCA, { v: 1 });
  });
  enCarpetaSinEnlaces(raiz, [CARPETA_HOST, "consultas"], true, () => {});
}

export function normalizarProhibidas(x: unknown): string[] {
  if (!Array.isArray(x)) return [];
  const limpias = x.filter((p): p is string => typeof p === "string").map((p) => p.trim().slice(0, 100)).filter(Boolean);
  return [...new Set(limpias)].slice(0, 500);
}

/** Sin archivo, apagada. Uno que no se entiende también apaga: perder la lista no puede dejar la puerta abierta. */
export function leerAjustesConsulta(raiz: string): AjustesConsulta {
  try {
    const j = enCarpetaSinEnlaces(raiz, [CARPETA_HOST], false, (c) => {
      leerJson(c, MARCA);
      return leerJson(c, "consultas.json");
    });
    if (!Array.isArray(j?.prohibidas)) return { activa: false, prohibidas: [] };
    return { activa: j.activa === true, prohibidas: normalizarProhibidas(j.prohibidas) };
  } catch {
    return { activa: false, prohibidas: [] };
  }
}

export function guardarAjustesConsulta(raiz: string, a: AjustesConsulta): void {
  prepararCarpetaHost(raiz);
  enCarpetaSinEnlaces(raiz, [CARPETA_HOST], false, (c) => escribirJson(c, "consultas.json", a));
}

/** El interruptor «Internet» de Privado. Sin archivo, prendido; uno que no se entiende, apagado. */
export function leerInternet(raiz: string): boolean {
  try {
    return enCarpetaSinEnlaces(raiz, [CARPETA_HOST], false, (c) => leerJson(c, "internet.json"))?.activo === true;
  } catch (error) {
    return noExiste(error);
  }
}

export function guardarInternet(raiz: string, activo: boolean): void {
  prepararCarpetaHost(raiz);
  enCarpetaSinEnlaces(raiz, [CARPETA_HOST], false, (c) => escribirJson(c, "internet.json", { activo }));
}

export function anotarConsulta(raiz: string, chat: string, c: Consulta): void {
  prepararCarpetaHost(raiz);
  enCarpetaSinEnlaces(raiz, [CARPETA_HOST, "consultas"], true, (carpeta) => {
    const fd = abrirArchivoSinEnlaces(join(carpeta, `${chat}.jsonl`), constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND);
    try {
      writeFileSync(fd, JSON.stringify(c) + "\n");
    } finally {
      closeSync(fd);
    }
  });
}

/** Las consultas de un chat: la última anotación de cada una. */
export function consultasDe(raiz: string, chat: string): Consulta[] {
  let texto: string;
  try {
    texto = enCarpetaSinEnlaces(raiz, [CARPETA_HOST, "consultas"], false, (c) => leerColaSinEnlaces(join(c, `${chat}.jsonl`), TOPE_REGISTRO));
  } catch (error) {
    if (noExiste(error)) return [];
    throw error;
  }
  const porId = new Map<string, Consulta>();
  for (const linea of texto.split("\n").filter(Boolean)) {
    // Una línea cortada (se llenó el disco, se cerró a mitad) se saltea: no tira abajo el historial.
    try {
      const c = JSON.parse(linea) as Consulta;
      porId.set(c.id, c);
    } catch {
      continue;
    }
  }
  // Una que quedó «enviando» de una sesión cortada no va a tener respuesta.
  return [...porId.values()].map((c) => (c.estado === "enviando" ? { ...c, estado: "fallo" as const } : c));
}

export function borrarConsultas(raiz: string, chat: string): void {
  try {
    enCarpetaSinEnlaces(raiz, [CARPETA_HOST, "consultas"], false, (c) => unlinkSync(join(c, `${chat}.jsonl`)));
  } catch (error) {
    if (!noExiste(error)) throw error;
  }
}

/** Armado desde cero: nada de claves de API (la consulta va por la suscripción) ni de la sesión que abrió Trama. */
export function entornoConsulta(env: Record<string, string | undefined>): Record<string, string> {
  const salida: Record<string, string> = {};
  for (const k of ["PATH", "HOME", "USER", "LOGNAME", "LANG", "CLAUDE_CONFIG_DIR"]) if (env[k]) salida[k] = env[k]!;
  return {
    ...salida,
    CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
    DISABLE_TELEMETRY: "1",
  };
}

/** Sin herramientas, sin MCP, sin ajustes ni CLAUDE.md, sin guardar la sesión. El texto va por stdin, nunca por argv. */
export function argvConsulta(modelo: ModeloConsulta): string[] {
  return [
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--model", modelo,
    "--tools", "",
    "--strict-mcp-config",
    "--setting-sources", "",
    "--safe-mode",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--no-chrome",
    "--system-prompt", SISTEMA,
  ];
}

type Correr = {
  claude: string;
  texto: string;
  modelo: ModeloConsulta;
  env: Record<string, string | undefined>;
  /** Donde se arma la carpeta vacía en la que corre (fuera de la bóveda). */
  base: string;
  señal: AbortSignal;
};

export async function correrClaude(x: Correr): Promise<string> {
  const carpeta = await mkdtemp(join(x.base, "privado-consulta-"));
  try {
    return await new Promise<string>((ok, mal) => {
      if (x.señal.aborted) return mal(new Error("cortada"));
      const hijo = spawn(x.claude, argvConsulta(x.modelo), { cwd: carpeta, env: entornoConsulta(x.env), stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
      let salida = "";
      const matar = () => { hijo.kill("SIGKILL"); };
      const reloj = setTimeout(matar, ESPERA_CLAUDE_MS);
      x.señal.addEventListener("abort", matar, { once: true });
      const fin = () => {
        clearTimeout(reloj);
        x.señal.removeEventListener("abort", matar);
      };
      hijo.stdout.setEncoding("utf8").on("data", (t: string) => {
        salida += t;
        if (salida.length > 4 * TOPE_RESPUESTA) matar();
      });
      hijo.stdin.on("error", () => {});
      hijo.on("error", (e) => { fin(); mal(e); });
      hijo.on("close", () => {
        fin();
        for (const linea of salida.split("\n")) {
          try {
            const j = JSON.parse(linea);
            if (j?.type === "result" && !j.is_error && typeof j.result === "string" && j.result.trim() && !x.señal.aborted)
              return ok(j.result.slice(0, TOPE_RESPUESTA));
          } catch {
            // No es una línea del stream.
          }
        }
        mal(new Error("sin respuesta"));
      });
      hijo.stdin.end(lineaUsuario(x.texto));
    });
  } finally {
    await rm(carpeta, { recursive: true, force: true });
  }
}

export type DepsConsultas = {
  raiz: string;
  /** `$XDG_RUNTIME_DIR`: el socket y la carpeta de trabajo van en `trama/`, adentro. */
  runtime: string;
  claude: string;
  env: Record<string, string | undefined>;
  detector: Detector;
  emitir(chat: string, c: Consulta): void;
  esperaMs?: number;
};

type Pendiente = { c: Consulta; conexion: Socket; reloj: ReturnType<typeof setTimeout>; corte: AbortController };

export function crearConsultas(d: DepsConsultas) {
  const pendientes = new Map<string, Pendiente>();
  const canales = new Set<() => void>();
  const frenados = new Map<string, number>();

  const contestar = (conexion: Socket, ok: boolean, texto: string) => {
    if (conexion.writable) conexion.end(JSON.stringify({ ok, texto }));
  };

  /** Una consulta que ya no espera nada: se anota, se saca y se le contesta al modelo. */
  function cerrarCon(chat: string, p: Pendiente, c: Consulta, paraElModelo: string): void {
    if (pendientes.get(chat) !== p) return;
    pendientes.delete(chat);
    clearTimeout(p.reloj);
    p.corte.abort();
    try {
      anotarConsulta(d.raiz, chat, c);
    } catch {
      // Sin poder anotarla igual se cierra: el texto, si salió, ya quedó anotado como «enviando».
    }
    d.emitir(chat, c);
    contestar(p.conexion, c.estado === "respondida", paraElModelo);
  }

  function cancelar(chat: string): void {
    const p = pendientes.get(chat);
    if (p) cerrarCon(chat, p, { ...p.c, estado: "cancelada" }, "The consultation was cancelled.");
  }

  /** Terminó el turno o se cerró el canal: cae lo pendiente y la cuenta de frenados vuelve a cero. */
  function finDeTurno(chat: string): void {
    frenados.delete(chat);
    cancelar(chat);
  }

  function recibir(chat: string, conexion: Socket, linea: string): void {
    let texto: unknown, paraQue: unknown;
    try {
      ({ pregunta: texto, para_que: paraQue } = JSON.parse(linea));
    } catch {
      // Queda sin texto.
    }
    if (typeof texto !== "string") return contestar(conexion, false, "Bad request.");
    const a = leerAjustesConsulta(d.raiz);
    if (!a.activa) return contestar(conexion, false, "Consulting Claude is turned off.");
    if (pendientes.has(chat)) return contestar(conexion, false, "There is already a consultation waiting for the person. Wait for it.");
    const c: Consulta = {
      id: randomUUID(), ts: Date.now(), estado: "pendiente", modelo: null,
      texto: texto.slice(0, TOPE_CONSULTA + 1),
      paraQue: typeof paraQue === "string" ? paraQue.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 300) : "",
    };
    const motivo = revisarConsulta(texto, a.prohibidas, d.detector);
    if (motivo) {
      const van = (frenados.get(chat) ?? 0) + 1;
      frenados.set(chat, van);
      // Un modelo en bucle no puede llenar el registro ni el chat.
      if (van > TOPE_FRENADOS) return contestar(conexion, false, "Too many blocked consultations in this turn. Stop consulting and go on without it.");
      const frenada: Consulta = { ...c, estado: "frenada", motivo };
      anotarConsulta(d.raiz, chat, frenada);
      d.emitir(chat, frenada);
      return contestar(conexion, false, `Trama blocked the consultation before showing it: ${MOTIVO_PARA_EL_MODELO[motivo]}. Nothing was sent.`);
    }
    const p: Pendiente = {
      c, conexion, corte: new AbortController(),
      reloj: setTimeout(() => cerrarCon(chat, p, { ...p.c, estado: "cancelada" }, "The person did not answer. Nothing was sent."), d.esperaMs ?? ESPERA_PERSONA_MS),
    };
    pendientes.set(chat, p);
    // Si el agente corta la herramienta, la tarjeta se va.
    conexion.once("close", () => { if (pendientes.get(chat) === p) cancelar(chat); });
    d.emitir(chat, c);
  }

  async function enviar(chat: string, p: Pendiente, texto: string, modelo: ModeloConsulta): Promise<void> {
    try {
      const respuesta = await correrClaude({ claude: d.claude, texto, modelo, env: d.env, base: join(d.runtime, "trama"), señal: p.corte.signal });
      cerrarCon(chat, p, { ...p.c, estado: "respondida", respuesta }, respuesta);
    } catch {
      cerrarCon(chat, p, { ...p.c, estado: "fallo" }, "Claude could not be reached.");
    }
  }

  return {
    cancelar,
    finDeTurno,
    pendiente(chat: string): Consulta | null {
      return pendientes.get(chat)?.c ?? null;
    },
    /** Lo que la persona decidió sobre la tarjeta. Devuelve `frenada` (y la deja esperando) si lo editado no puede salir. */
    responder(chat: string, id: string, r: RespuestaConsulta): { ok: true } | { ok: false; error: "falta" | "frenada"; motivo?: MotivoFiltro } {
      const p = pendientes.get(chat);
      if (!p || p.c.id !== id || p.c.estado !== "pendiente") return { ok: false, error: "falta" };
      if (!r.ok) {
        cerrarCon(chat, p, { ...p.c, estado: "rechazada" }, "The person rejected this consultation. Nothing was sent. Do not retry it unless they ask.");
        return { ok: true };
      }
      const modelo = MODELOS_CONSULTA.find((m) => m === r.modelo);
      const a = leerAjustesConsulta(d.raiz);
      if (!modelo || typeof r.texto !== "string" || !a.activa) return { ok: false, error: "falta" };
      const motivo = revisarConsulta(r.texto, a.prohibidas, d.detector);
      if (motivo) return { ok: false, error: "frenada", motivo };
      clearTimeout(p.reloj);
      p.c = { ...p.c, estado: "enviando", texto: r.texto, modelo, ts: Date.now() };
      // Anotado antes de mandar: si no se puede dejar constancia, no sale.
      anotarConsulta(d.raiz, chat, p.c);
      d.emitir(chat, p.c);
      void enviar(chat, p, r.texto, modelo);
      return { ok: true };
    },
    /** El socket de un proceso encerrado; lo que entre por ahí es de ese chat. */
    async abrirCanal(chat: string): Promise<{ socket: string; cerrar(): void }> {
      const carpeta = join(d.runtime, "trama");
      await mkdir(carpeta, { recursive: true, mode: 0o700 });
      const socket = join(carpeta, `privado-delegar-${randomBytes(4).toString("hex")}.sock`);
      const conexiones = new Set<Socket>();
      const servidor = createServer((conexion) => {
        conexiones.add(conexion);
        conexion.once("close", () => conexiones.delete(conexion));
        conexion.on("error", () => {});
        let entrada = "";
        let leida = false;
        conexion.setEncoding("utf8").on("data", (trozo: string) => {
          if (leida) return;
          entrada += trozo;
          const fin = entrada.indexOf("\n");
          if (fin < 0) {
            if (entrada.length > TOPE_PEDIDO) conexion.destroy();
            return;
          }
          leida = true;
          try {
            recibir(chat, conexion, entrada.slice(0, fin));
          } catch {
            contestar(conexion, false, "The consultation could not be completed.");
          }
        });
      });
      servidor.maxConnections = 8;
      await new Promise<void>((ok, mal) => {
        servidor.once("error", mal);
        servidor.listen(socket, ok);
      });
      await chmod(socket, 0o600);
      const cerrar = () => {
        if (!canales.delete(cerrar)) return;
        finDeTurno(chat);
        for (const c of conexiones) c.end();
        // Cerrar el servidor borra el archivo del socket.
        servidor.close();
      };
      canales.add(cerrar);
      return { socket, cerrar };
    },
    cerrar(): void {
      for (const chat of [...pendientes.keys()]) cancelar(chat);
      for (const c of [...canales]) c();
    },
  };
}
