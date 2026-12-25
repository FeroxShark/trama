// (También sirve a los líderes de `opencode:<proveedor>/<modelo>`, con `opencode acp` por detrás, y a los de `grok:<modelo>`, con `grok agent stdio`:
// el motor sale del prefijo del modelo. Lo propio de Grok —permisos, guardia, candado— está en grok-lider.ts.)
// El puente de un líder de DeepSeek Harness (`dsh`): un proceso Node que habla el stream-json de `claude -p` por
// stdin/stdout (lo que lider.ts ya maneja: cola, interrupción, estado, fin de turno) y por dentro corre UN `dsh --profile acp`
// vivo por líder, hablándole ACP (acp.ts). Lo lanza lider.ts en lugar de `claude` (como agy-puente.ts con Gemini). Sin Electron.
//
//   node dsh-puente.js --sid <uuid> --nombre <n> --modelo dsh:<proveedor>/<modelo> --cwd <carpeta>
//   HILOS_DSH=<binario>             el `dsh` (default: HILOS_DSH → PATH → ~/.local/bin → prefijo de npm; ver dsh.ts)
//   TRAMA_DSH_PREFACIO=<texto>      lo que se le dice antes del primer mensaje de una sesión nueva (dsh no lee CLAUDE.md)
//   TRAMA_DSH_RELEVO=<archivo>      lo hablado con otro motor, si la conversación venía de uno (cambio de motor): va después del prefacio
//   TRAMA_DSH_URL=<url>             otra baseURL para el proveedor (Ollama en otra máquina)
//   TRAMA_DSH_IMAGENES=1            el modelo (de Ollama) acepta imágenes: se declara en el parche
//   TRAMA_DSH_CONTEXTO=<n>          ventana de contexto del modelo de Ollama (sin él, un modelo local toma su LLAMA_CTX de ~/.config/trama/locales)
//
// Continuidad: la sesión ACP (`session/new` la primera vez) queda en `$HILOS_STATE/dsh/<sid>.json`; al volver (otro puente, otro
// `dsh`) se retoma con `session/resume` —dsh guarda la sesión en su DSH_HOME, con los resultados de cada herramienta—. Si no se
// puede retomar, sesión nueva con lo hablado (del transcript de este puente) como prefacio.
//
// dsh no hace streaming token a token: ACP entrega un bloque entero por paso del modelo (razonamiento, texto, herramienta).
// Eso sale como `thinking` / `text` / `tool_use` / `tool_result` de Claude, con sus `stream_event` de un solo delta.
//
// Escribe además, como Claude Code: su transcript (`$HILOS_STATE/dsh/<sid>.jsonl`, mismo formato que el de agy-puente) y su
// `sessions/<pid>.json` (la barra lo ve vivo; `pa` busca al jefe de un worker subiendo por los padres hasta un pid con ese archivo).
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import path from "node:path";
import os from "node:os";
import { ClienteAcp, ErrorAcp, describirError, type BloqueAcp, type DecisionPermiso, type PedidoPermiso } from "./acp.ts";
import { entornoAgy, hallarGrok } from "./binario.ts";
import { idiomaDeEstado } from "./nota-compactar-main.ts";
import { armarGrokLider, decidirGrok, entradaClaude, errorConocidoGrok, nombreGrok, parsearGrok, pedidoGrok, ponerPluginGuardia } from "./grok-lider.ts";
import { VENTANA_GROK_DEFECTO } from "./cli/grok-modelos.ts";
import { grokSinConversacion } from "./cli/pa/cupo-grok.ts";
import { carpetaHooksNota } from "./cierre-cupo-texto.ts";
import { urlConCuerpo } from "./dsh-cuerpo.ts";
import { contextoLocal, entornoDsh, escribirParche, esErrorCuota, falta, mensajeCuotaOpencode, parsearModelo, resolverDsh, valorModeloAcp } from "./dsh.ts";
import { effortParaAcp, esModeloGo, politicaOpencode, entornoOpencode, conPermisoFuera, esErrorCuota as esCuotaOc, mensajeCuotaOpencode as mensajeCuotaOc, parsearModelo as parsearOpencode, resolverOpencode } from "./opencode.ts";
import { esLimiteGratisOpencode, marcarModeloGoAgotado, marcarOpencodeAgotado } from "./opencode-agotado.ts";
import { anotarPedidos, cuentaPedidos } from "./opencode-pedidos.ts";
import { conCuentaOpencode, cuentaAgregadaDe } from "./opencode-cuenta.ts";
import { textoT } from "./errores.ts";
import { leerClavesSync, type NombreClave } from "./claves.ts";
import { cortesDeEntorno, sinCortadas } from "./cortes.ts";
import { deDueno, dueno } from "./dueno.ts";
import { ESTADO } from "./estado.ts";
import { colaDeHablado, empiezaConSobre, renglonHablado } from "./mensaje-lider.ts";
import { SESIONES } from "./sesiones.ts";

type Obj = Record<string, any>;

function arg(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}

const sid = arg("sid") ?? "";
const nombre = arg("nombre") ?? "";
const modelo = arg("modelo") ?? "";
const cwd = arg("cwd") || process.cwd();
/** El esfuerzo del líder (sólo opencode lo usa: `variant` del modelo por ACP). Cambiarlo relanza el puente (lider.ts), así que vale para toda su vida. */
const effort = arg("effort") ?? "";
// Si la conversación venía de otro motor, lider.ts deja lo hablado en un archivo (es largo: no entra en el entorno): va después del prefacio.
const relevo = (() => {
  try {
    return process.env.TRAMA_DSH_RELEVO ? readFileSync(process.env.TRAMA_DSH_RELEVO, "utf8").trim() : "";
  } catch {
    return "";
  }
})();
/** El de Grok va en un archivo: en Windows puede superar el tope de una variable de entorno. */
const prefacioArchivo = (() => {
  try {
    return process.env.TRAMA_DSH_PREFACIO_ARCHIVO ? readFileSync(process.env.TRAMA_DSH_PREFACIO_ARCHIVO, "utf8") : "";
  } catch {
    return "";
  }
})();
const prefacio = [prefacioArchivo || (process.env.TRAMA_DSH_PREFACIO ?? ""), relevo].filter(Boolean).join("\n\n---\n\n");
/** Lo que se descartó al volver atrás (lider.ts, `Guardado.cortes`): no se repite en una sesión nueva. Y si el relevo es de una vuelta atrás, ya trae todo. */
const CORTES = cortesDeEntorno(process.env.TRAMA_CORTES);
const SIN_REPETIR = process.env.TRAMA_SIN_REPETIR === "1";
/** Cuánto de lo hablado se repite si hay que empezar una sesión nueva (caracteres). */
const TOPE_REPETIR = 12000;
/** Lo que se espera a que dsh cierre el turno tras un `session/cancel` antes de matarlo (se retoma la sesión después). */
const MS_CANCELAR = Number(process.env.TRAMA_DSH_CANCELAR_MS ?? 10000);
/** Al parar (no un «Mandar ya»): si dsh no cierra el turno en esto se lo mata. Menor que el plazo de `lider.ts` (3 s), que si no mata al puente entero. */
const MS_PARAR = Number(process.env.TRAMA_DSH_PARAR_MS ?? 2000);
const EXTENSIONES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
/**
 * En Privado dsh lleva `web_fetch` (su proveedor `http` va directo al sitio pedido) y no `web_search`, que es un servicio de
 * la nube de DeepSeek: para buscar se sale por Bash, como con Claude. Con el internet apagado no lleva ninguna de las dos.
 */
const SIN_NUBE_WEB =
  "- id: web\n  config:\n    searchProvider: deepseek-official\n    fetchProvider: http\n- id: tool-web\n  config:\n    search: false\n    fetch: true\n" +
  ["web-search-deepseek", "web-deepseek-api", ...(process.env.TRAMA_DSH_SIN_RED === "1" ? ["tool-web"] : [])].map((id) => `- id: ${id}\n  disabled: true\n`).join("");

/** El motor de este puente: `dsh:<proveedor>/<modelo>` (dsh --profile acp) u `opencode:<proveedor>/<modelo>` (opencode acp; mismo puente, otro agente ACP). */
const oc = parsearOpencode(modelo);
/** El modelo de Grok (`grok-4.6`) si el chat es de Grok. */
const grok = parsearGrok(modelo);
const MOTOR = grok ? "grok" : oc ? "opencode" : "dsh";
/** El modo de permisos del chat. Sólo Grok lo usa: dsh y opencode corren siempre como `acceptEdits`. */
let modo = grok ? (arg("modo") ?? "default") : "acceptEdits";

const DIR = path.join(ESTADO, MOTOR);
const TRANSCRIPT = path.join(DIR, `${sid}.jsonl`);
const LADO = path.join(DIR, `${sid}.json`);
const PARCHE = path.join(DIR, `${sid}.patch.yml`);
mkdirSync(DIR, { recursive: true });

const salir = (o: object) => process.stdout.write(JSON.stringify(o) + "\n");
const respuesta = (id: string, r: object) => salir({ type: "control_response", response: { subtype: "success", request_id: id, response: r } });
const fallo = (id: string, error: string) => salir({ type: "control_response", response: { subtype: "error", request_id: id, error } });

// --- sessions/<pid>.json ---------------------------------------------------------------------------------------

const archivoSesion = path.join(SESIONES, `${process.pid}.json`);
const arranque = Date.now();
let procStart: string | null = null;
try {
  const t = readFileSync("/proc/self/stat", "utf8");
  procStart = t.slice(t.lastIndexOf(")") + 2).split(" ")[19] ?? null;
} catch {
  /* sin /proc: la sesión se anota sin procStart */
}

function anotarSesion(status: "busy" | "idle") {
  try {
    mkdirSync(SESIONES, { recursive: true });
    const tmp = `${archivoSesion}.${process.pid}.tmp`;
    writeFileSync(
      tmp,
      JSON.stringify({ pid: process.pid, sessionId: sid, name: nombre, cwd, kind: "interactive", entrypoint: "sdk-cli", status, startedAt: arranque, updatedAt: Date.now(), ...(procStart ? { procStart } : {}) }),
    );
    renameSync(tmp, archivoSesion);
  } catch {
    /* no poder anotarla no frena al líder */
  }
}

function limpiar() {
  try {
    unlinkSync(archivoSesion);
  } catch {
    /* ya no estaba */
  }
}

// --- transcript y sesión de dsh ----------------------------------------------------------------------------------

function anotar(o: Record<string, unknown>) {
  try {
    appendFileSync(TRANSCRIPT, JSON.stringify({ ...o, timestamp: new Date().toISOString(), sessionId: sid, uuid: randomUUID(), cwd, isSidechain: false }) + "\n");
  } catch {
    /* sin transcript la vista sigue con lo del stream */
  }
}

function leerLado(): { acp_session: string | null; contexto: number | null; sin_red?: boolean } {
  try {
    const o = JSON.parse(readFileSync(LADO, "utf8"));
    return { acp_session: typeof o?.acp_session === "string" ? o.acp_session : null, contexto: typeof o?.contexto === "number" ? o.contexto : null, ...(o?.sin_red === true ? { sin_red: true } : {}) };
  } catch {
    return { acp_session: null, contexto: null };
  }
}

function guardarLado(acp: string | null, contexto: number | null = leerLado().contexto) {
  try {
    const tmp = `${LADO}.${process.pid}.tmp`;
    const sinRed = process.env.TRAMA_DSH_SIN_RED === "1";
    writeFileSync(tmp, JSON.stringify({ version: 1, sid, acp_session: acp, modelo, ...(contexto ? { contexto } : {}), ...(sinRed ? { sin_red: true } : {}) }) + "\n");
    renameSync(tmp, LADO);
  } catch {
    /* se pierde la continuidad por dsh: la próxima vez se repite lo hablado */
  }
}

/** Lo hablado, del transcript propio, en texto: para empezar en una sesión nueva de dsh sin perder el hilo. */
function hablado(): string {
  // El relevo ya trae toda la conversación hasta el punto al que se volvió: no se repite en la sesión nueva.
  if (SIN_REPETIR && !leerLado().acp_session) return "";
  let texto = "";
  try {
    texto = readFileSync(TRANSCRIPT, "utf8");
  } catch {
    return "";
  }
  const partes: string[] = [];
  for (const l of sinCortadas(texto.split("\n"), CORTES)) {
    if (!l) continue;
    try {
      const o = JSON.parse(l);
      const c = o?.message?.content;
      if (o.type === "user" && typeof c === "string") partes.push(renglonHablado(dueno(), c));
      else if (o.type === "assistant" && Array.isArray(c)) {
        const t = c.filter((b: any) => b?.type === "text").map((b: any) => b.text).join("\n");
        const h = c.filter((b: any) => b?.type === "tool_use").map((b: any) => `[usaste ${b.name}]`).join(" ");
        const dicho = [t, h].filter(Boolean).join(" ");
        if (dicho) partes.push(`Vos: ${dicho}`);
      }
    } catch {
      /* línea rota */
    }
  }
  let todo = partes.join("\n\n");
  todo = colaDeHablado(todo, TOPE_REPETIR);
  return todo;
}

// --- las herramientas de dsh como las de Claude -------------------------------------------------------------------

const texto = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Una herramienta de dsh como la de Claude Code que hace lo mismo: el nombre y los campos que la vista sabe leer. */
function herramientaClaude(nombre: string, entrada: unknown): { name: string; input: Obj } {
  const p = (entrada && typeof entrada === "object" ? entrada : {}) as Obj;
  const ruta = texto(p.file_path) ?? texto(p.filePath) ?? texto(p.filepath) ?? texto(p.path);
  const con = (name: string, campos: Obj) => ({ name, input: Object.fromEntries(Object.entries(campos).filter(([, v]) => v !== null && v !== undefined)) });
  switch (nombre) {
    case "bash":
    case "shell":
      return con("Bash", { command: texto(p.command), description: texto(p.description) });
    case "read":
      return con("Read", { file_path: ruta });
    case "write":
      return con("Write", { file_path: ruta, content: texto(p.content) });
    case "edit":
      return con("Edit", { file_path: ruta, old_string: texto(p.old_string) ?? texto(p.oldString), new_string: texto(p.new_string) ?? texto(p.newString) });
    case "glob":
      return con("Glob", { pattern: texto(p.pattern), path: texto(p.path) });
    case "grep":
      return con("Grep", { pattern: texto(p.pattern), path: texto(p.path) });
    case "web_fetch":
    case "webfetch":
      return con("WebFetch", { url: texto(p.url) });
    case "web_search":
    case "websearch":
      return con("WebSearch", { query: texto(p.query) });
    case "list":
      return con("LS", { path: ruta });
    case "task":
      return con("Task", { description: texto(p.description), prompt: texto(p.prompt) });
    default:
      return { name: nombre || "?", input: { ...p } };
  }
}

/** Lo que devolvió una herramienta (`tool_call_update.content`) en texto. */
function textoDeContenido(c: unknown): string {
  if (!Array.isArray(c)) return "";
  return c
    .map((x: any) => (typeof x?.content?.text === "string" ? x.content.text : typeof x?.text === "string" ? x.text : x?.type === "diff" && typeof x.path === "string" ? `editado ${x.path}` : ""))
    .filter(Boolean)
    .join("\n");
}

type Uso = { input_tokens: number; output_tokens: number };

/** Traduce los `session/update` de UN turno de dsh a las líneas del stream de Claude. */
class Traductor {
  /** Lo último que dijo `usage_update`: lo que pesa el contexto y la ventana del modelo. */
  usado = 0;
  ventana = 0;
  /** Los pedidos al modelo en este turno (OpenCode manda un `usage_update` por paso) y si dijo algo: lo que se cuenta del cupo (opencode-pedidos.ts). */
  pasos = 0;
  hablo = false;
  private buf: { id: string; pensado: string; texto: string; bloque: "" | "thinking" | "text"; indice: number } | null = null;
  private herramientas = new Map<string, { name: string; input: Obj; emitida: boolean; resultado: boolean }>();
  private n = 0;
  private cerrado = false;
  /** ¿Hay una herramienta anunciada que todavía no devolvió su resultado? (una herramienta larga calla; no es un cuelgue) */
  get herramientaAbierta(): boolean {
    for (const h of this.herramientas.values()) if (!h.resultado) return true;
    return false;
  }
  private readonly base = () => ({ parent_tool_use_id: null, session_id: sid });

  private ev(event: Obj): Obj {
    return { type: "stream_event", event, ...this.base() };
  }

  private uso(): Uso | null {
    return this.usado ? { input_tokens: this.usado, output_tokens: 0 } : null;
  }

  /** Un `session/update` → las líneas de Claude. */
  actualizacion(u: Obj): Obj[] {
    if (u.sessionUpdate === "agent_message_chunk" || u.sessionUpdate === "agent_thought_chunk" || u.sessionUpdate === "tool_call") this.hablo = true;
    switch (u.sessionUpdate) {
      case "agent_thought_chunk":
        return this.trozo(u, "thinking");
      case "agent_message_chunk":
        return this.trozo(u, "text");
      case "tool_call":
        return this.llamada(u);
      case "tool_call_update":
        return this.resultado(u);
      case "usage_update":
        this.pasos++;
        if (typeof u.used === "number") this.usado = u.used;
        if (typeof u.size === "number") this.ventana = u.size;
        return [];
      default:
        return []; // config_option_update y lo que venga
    }
  }

  private trozo(u: Obj, tipo: "thinking" | "text"): Obj[] {
    const t = typeof u.content?.text === "string" ? u.content.text : "";
    if (!t) return [];
    const out: Obj[] = [];
    // Sin `messageId` (opcional en ACP) el chunk sigue el mensaje abierto; sólo abre uno nuevo si no hay (lo cierra una herramienta o el fin del turno).
    const id = texto(u.messageId) ?? this.buf?.id ?? `m${++this.n}`;
    if (this.buf && this.buf.id !== id) out.push(...this.vaciar());
    if (!this.buf) {
      this.buf = { id, pensado: "", texto: "", bloque: "", indice: -1 };
      out.push(this.ev({ type: "message_start", message: { id: `msg_dsh_${id}`, usage: { input_tokens: this.usado, output_tokens: 0 } } }));
    }
    const b = this.buf;
    if (b.bloque !== tipo) {
      if (b.bloque) out.push(this.ev({ type: "content_block_stop", index: b.indice }));
      b.bloque = tipo;
      b.indice++;
      out.push(this.ev({ type: "content_block_start", index: b.indice, content_block: tipo === "thinking" ? { type: "thinking", thinking: "" } : { type: "text", text: "" } }));
    }
    if (tipo === "thinking") b.pensado += t;
    else b.texto += t;
    out.push(this.ev({ type: "content_block_delta", index: b.indice, delta: tipo === "thinking" ? { type: "thinking_delta", thinking: t } : { type: "text_delta", text: t } }));
    return out;
  }

  /** Cierra el mensaje en curso (razonamiento + texto del mismo paso) como un `assistant` entero. */
  private vaciar(): Obj[] {
    const b = this.buf;
    if (!b) return [];
    this.buf = null;
    const out: Obj[] = [];
    if (b.bloque) out.push(this.ev({ type: "content_block_stop", index: b.indice }));
    const pensado = b.pensado.trim();
    const dicho = b.texto.replace(/\s+$/, "");
    if (pensado || dicho) {
      const u = this.uso();
      out.push({
        type: "assistant",
        message: { id: `msg_dsh_${b.id}`, role: "assistant", model: modelo, content: [...(pensado ? [{ type: "thinking", thinking: pensado }] : []), ...(dicho ? [{ type: "text", text: dicho }] : [])], ...(u ? { usage: u } : {}) },
        ...this.base(),
      });
    }
    out.push(this.ev({ type: "message_stop" }));
    return out;
  }

  /**
   * dsh manda el `tool_call` con la entrada completa. opencode lo manda con el nombre de la herramienta (`title: "bash"`) y sólo el
   * `cwd` en `rawInput`: la entrada llega en los `tool_call_update` siguientes (donde el `title` pasa a ser el comando). Por eso la
   * herramienta de opencode se anuncia recién cuando trae su entrada (o al terminar), con el nombre del primer aviso.
   */
  private llamada(u: Obj): Obj[] {
    const id = texto(u.toolCallId);
    if (!id || this.herramientas.has(id)) return [];
    const out = this.vaciar();
    if (grok) {
      const { nombre, claude } = nombreGrok(u);
      const input = u.rawInput && typeof u.rawInput === "object" ? u.rawInput : {};
      this.herramientas.set(id, { name: claude ?? nombre, input, emitida: false, resultado: false });
      if (this.conEntrada(input)) out.push(...this.anunciar(id));
      return out;
    }
    const t = herramientaClaude(texto(u.title) ?? "?", u.rawInput);
    this.herramientas.set(id, { name: texto(u.title) ?? "?", input: u.rawInput && typeof u.rawInput === "object" ? u.rawInput : {}, emitida: false, resultado: false });
    if (!oc || this.conEntrada(u.rawInput)) out.push(...this.anunciar(id, t));
    return out;
  }

  private conEntrada = (raw: unknown) => !!raw && typeof raw === "object" && Object.keys(raw as Obj).some((k) => k !== "cwd");

  /** El `tool_use` de la herramienta `id` (una sola vez), con el nombre y la entrada que se le conocen hasta ahora. */
  private anunciar(id: string, t?: { name: string; input: Obj }): Obj[] {
    const h = this.herramientas.get(id);
    if (!h || h.emitida) return [];
    h.emitida = true;
    const c = t ?? (grok ? { name: h.name, input: entradaClaude(h.name, h.input) } : herramientaClaude(h.name, h.input));
    return [
      this.ev({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id, name: c.name, input: {} } }),
      { type: "assistant", message: { id: `msg_dsh_t_${id}`, role: "assistant", model: modelo, content: [{ type: "tool_use", id, name: c.name, input: c.input }] }, ...this.base() },
    ];
  }

  private resultado(u: Obj): Obj[] {
    const id = texto(u.toolCallId);
    const h = id ? this.herramientas.get(id) : undefined;
    if (!id || !h || h.resultado) return [];
    const terminada = u.status === "completed" || u.status === "failed";
    if (u.rawInput && typeof u.rawInput === "object") h.input = { ...h.input, ...u.rawInput };
    if (!terminada) return (oc || grok) && this.conEntrada(h.input) ? this.anunciar(id) : [];
    const out = this.anunciar(id);
    h.resultado = true;
    const malo = u.status === "failed";
    let contenido = textoDeContenido(u.content);
    if (!contenido && typeof u.rawOutput?.output === "string") contenido = u.rawOutput.output;
    if (!contenido && grok) contenido = texto(u.rawOutput) ?? texto(u.rawOutput?.output_for_prompt) ?? texto(u.rawOutput?.error) ?? "";
    // Lo que Trama negó: Grok sólo sabe que se rechazó; el motivo lo pone la ventana.
    const negado = negados.get(id);
    if (negado && malo) contenido = [negado, contenido].filter(Boolean).join("\n");
    contenido = contenido.replace(/^Error: /, malo ? "Error: " : "");
    out.push({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: contenido, ...(malo ? { is_error: true } : {}) }] }, ...this.base() });
    return out;
  }

  /** Se cortó el turno con herramientas a medias: cada una queda cerrada con un error, para que el chat no la muestre corriendo. */
  cerrarAbiertas(motivo: string): Obj[] {
    const out = this.vaciar();
    for (const [id, h] of this.herramientas) {
      if (h.resultado) continue;
      out.push(...this.anunciar(id));
      h.resultado = true;
      out.push({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: motivo, is_error: true }] }, ...this.base() });
    }
    return out;
  }

  /** El `result` del turno (o su error). */
  fin(error: string | null, duracionMs: number): Obj[] {
    if (this.cerrado) return [];
    this.cerrado = true;
    return [
      ...this.cerrarAbiertas(error ?? "El turno terminó antes de que esta herramienta contestara."),
      {
        type: "result",
        subtype: error ? "error_during_execution" : "success",
        is_error: !!error,
        result: error ?? "",
        duration_ms: duracionMs,
        num_turns: 1,
        usage: { input_tokens: this.usado, output_tokens: 0 },
        modelUsage: { [modelo]: { contextWindow: this.ventana || (grok ? VENTANA_GROK_DEFECTO : 262144) } },
        ...this.base(),
      },
    ];
  }
}

// --- dsh ---------------------------------------------------------------------------------------------------------

// --- los permisos de Grok -------------------------------------------------------------------------------------------

/** Por qué Trama negó una herramienta (por su id): sale en su resultado. */
const negados = new Map<string, string>();
/** Los permisos que esperan a la persona, por el id del pedido a la ventana. */
const esperando = new Map<string, (d: DecisionPermiso, motivo?: string) => void>();
let nPermiso = 0;

const carpetaHooks = grok ? carpetaHooksNota() : null;
const GUARDIA = carpetaHooks && existsSync(path.join(carpetaHooks, "grok-guard.mjs")) ? path.join(carpetaHooks, "grok-guard.mjs") : null;

/** Un `session/request_permission` de Grok: la guardia y el candado deciden primero; lo que queda se lo pregunta a la ventana como `claude -p`. */
async function permisoGrok(p: PedidoPermiso): Promise<DecisionPermiso> {
  const id = String(p.toolCall.toolCallId ?? "");
  if (interrumpido || !ocupado || p.sessionId !== acpSid) return "cancelar";
  const pedido = pedidoGrok(p);
  const d = await decidirGrok(pedido, { modo, cwd, guardia: GUARDIA, env: process.env, idioma: idiomaDeEstado(ESTADO) });
  if (interrumpido || !ocupado) return "cancelar";
  if (d.que === "permitir") return "permitir";
  if (d.que === "negar") {
    negados.set(id, d.motivo);
    return "rechazar";
  }
  const pid = `grok-${process.pid}-${++nPermiso}`;
  return new Promise((ok) => {
    esperando.set(pid, (r, motivo) => {
      esperando.delete(pid);
      if (r === "rechazar" && motivo) negados.set(id, motivo);
      ok(r);
    });
    salir({
      type: "control_request",
      request_id: pid,
      request: { subtype: "can_use_tool", tool_name: pedido!.claude, input: pedido!.input, ...(id ? { tool_use_id: id } : {}), ...(d.motivo ? { decision_reason_type: "hook", decision_reason: d.motivo } : {}) },
    });
  });
}

/** El turno terminó o se cortó: lo que esperaba el sí se cancela y la ventana lo saca. */
function soltarPermisos() {
  for (const [id, f] of [...esperando]) {
    salir({ type: "control_cancel_request", request_id: id });
    f("cancelar");
  }
}

type Imagen = { tipo: string; datos: string };
/** Un mensaje de la persona: el texto, sus imágenes y si es un «Mandar ya» (`trama_directo`: entra a mitad del turno). */
type Mensaje = { texto: string; imagenes: Imagen[]; directo: boolean };

function mensajeDeUsuario(o: any): Mensaje {
  const c = o?.message?.content;
  const directo = o?.trama_directo === true;
  if (typeof c === "string") return { texto: c, imagenes: [], directo };
  if (!Array.isArray(c)) return { texto: "", imagenes: [], directo };
  const t = c.filter((b: any) => b?.type === "text" && typeof b.text === "string").map((b: any) => b.text).join("\n");
  const imagenes: Imagen[] = c
    .filter((b: any) => b?.type === "image" && b.source?.type === "base64" && typeof b.source.data === "string" && EXTENSIONES.has(String(b.source.media_type)))
    .map((b: any) => ({ tipo: String(b.source.media_type), datos: b.source.data }));
  return { texto: t, imagenes, directo };
}

const salida = (o: Record<string, any>) => {
  salir(o);
  if (o.type === "assistant" || (o.type === "user" && Array.isArray(o.message?.content) && o.message.content[0]?.type === "tool_result")) anotar({ type: o.type, message: o.message });
};

const eco = (t: string) => salir({ type: "user", isReplay: true, parent_tool_use_id: null, session_id: sid, message: { role: "user", content: [{ type: "text", text: t }] } });

const NOTA_DIRECTO = () => `[Mensaje ${deDueno()} a mitad del turno, mientras trabajabas: tenelo en cuenta y seguí con lo que estabas haciendo si no dice otra cosa.]`;

const prov = parsearModelo(modelo);
let cliente: ClienteAcp | null = null;
/** El stderr del `dsh` que no arrancó bien (se descarta el cliente, pero el error que sube todavía lo necesita). */
let stderrPerdido = "";
let acpSid: string | null = null;
/** El turno en curso (para traducir lo que dsh va diciendo). */
let actual: Traductor | null = null;
let iniciando: Promise<void> | null = null;
/** Se abrió una sesión de dsh nueva y todavía no se le dio el prefacio (ni lo hablado, si se perdió la anterior). */
let faltaPrefacio = false;
/** Privado: la sesión retomada se abrió con otro estado de internet y lo que se le dijo entonces ya no vale. */
let avisoRed = "";

/** La key (de claves.env) que usa el proveedor, si usa una. */
const claveDelProveedor = (): NombreClave | null => (prov?.proveedor === "opencode" ? "OPENCODE_API_KEY" : prov?.proveedor === "deepseek" ? "DEEPSEEK_API_KEY" : null);
/** Lo que decía claves.env cuando arrancó este puente (lider.ts la puso en el entorno si no había otra): para saber si el valor del entorno era esa. */
let guardadaAlArrancar: string | undefined = claveDelProveedor() ? leerClavesSync()[claveDelProveedor()!] : undefined;
/** La key con que se lanzó el `dsh` vivo (`""`: ninguna). */
let claveLevantada = "";

/**
 * Una key guardada, cambiada o borrada en Ajustes mientras el líder vive tiene que valer en el próximo turno: se vuelve a leer claves.env
 * y, si cambió la del proveedor, se descarta el `dsh` (el siguiente `asegurar` lo relanza y retoma la MISMA sesión: la conversación sigue).
 * Una key puesta en el entorno de verdad (distinta de la que había guardada al arrancar) gana, como siempre.
 */
function refrescarClave() {
  const n = claveDelProveedor();
  if (!n) return;
  const hoy = leerClavesSync()[n];
  if (hoy !== guardadaAlArrancar) {
    if (process.env[n] === guardadaAlArrancar) {
      if (hoy) process.env[n] = hoy;
      else delete process.env[n];
    }
    guardadaAlArrancar = hoy;
  }
  if (cliente && claveLevantada !== (process.env[n] ?? "")) {
    cliente.matar();
    cliente = null;
    acpSid = null;
  }
}

/** Los valores secretos de los servidores MCP (env y cabeceras): para sacarlos de un error antes de mostrarlo. */
function secretosMcp(): string[] {
  const r: string[] = [];
  for (const s of mcpDeEntorno() as { env?: { value?: unknown }[]; headers?: { value?: unknown }[] }[])
    for (const x of [...(s.env ?? []), ...(s.headers ?? [])]) if (typeof x?.value === "string") r.push(x.value);
  return r;
}

function mcpDeEntorno(): unknown[] {
  // En Privado los MCP son los de la bóveda (`estado/dsh/mcp.json`) y se leen acá, adentro del encierro.
  // Con `TRAMA_DSH_SIN_MCP` la app ya vio que ese archivo está mal y lo avisó en el chat.
  if (process.env.TRAMA_PRIVADO === "1") {
    const propios = process.env.TRAMA_DSH_SIN_MCP === "1" ? [] : mcpDeArchivo(path.join(ESTADO, "mcp.json"));
    // «Consultar a Claude» (privado/delegar.ts). Uno de la bóveda con el mismo nombre no puede haber: ACP los rechaza.
    const consulta = process.env.TRAMA_DSH_CONSULTA;
    return consulta ? [...propios.filter((s) => (s as { name?: unknown }).name !== "trama"), JSON.parse(consulta)] : propios;
  }
  try {
    const x = JSON.parse(process.env.TRAMA_MCP_ACP || "[]");
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
}

/** Un `mcp.json` como el de Claude (`{ mcpServers: { nombre: … } }`) en la forma de ACP; sin archivo o roto, ninguno. */
function mcpDeArchivo(ruta: string): unknown[] {
  const pares = (o: unknown) => Object.entries((o ?? {}) as Obj).filter(([, v]) => typeof v === "string").map(([name, value]) => ({ name, value }));
  try {
    const servidores = Object.entries((JSON.parse(readFileSync(ruta, "utf8")).mcpServers ?? {}) as Record<string, Obj>);
    return servidores.flatMap(([name, x]): unknown[] => {
      if (typeof x?.command === "string") return [{ name, command: x.command, args: Array.isArray(x.args) ? x.args : [], env: pares(x.env) }];
      if (typeof x?.url === "string") return [{ type: x.type === "sse" ? "sse" : "http", name, url: x.url, headers: pares(x.headers) }];
      return [];
    });
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== "ENOENT") process.stderr.write("dsh-puente: mcp.json ilegible: se sigue sin MCP\n");
    return [];
  }
}

// --- opencode colgado: el error del servidor que nunca cierra el turno -----------------------------------------------------------

/** Cuánto aguanta un turno de opencode sin NINGÚN evento (y sin herramienta corriendo) antes de darlo por colgado. */
const MS_SIN_EVENTOS = Number(process.env.TRAMA_OPENCODE_SIN_EVENTOS_MS ?? 180_000);
/** Cuándo llegó el último `session/update` del turno en curso. */
let ultimaActividad = Date.now();
/** Por qué se cortó el turno a la fuerza: el texto del error del servidor, o `"sin-eventos"` si opencode se colgó callado. */
let causaCorte: string | null = null;
let vigilante: NodeJS.Timeout | null = null;

/** ¿Es el error crudo del proveedor de opencode (límite gratis, llamada fallida, reintentos agotados)? Sólo estos cortan el turno. */
const esErrorDeServidorOpencode = (t: string): boolean => esLimiteGratisOpencode(t) || /AI_RetryError|AI_APICallError.*(?:429|quota|limit)/i.test(t);

/** opencode (1.19) no cierra el `session/prompt` cuando el servidor le contesta el límite gratis: se anota la causa y se lo mata para que el turno termine con el aviso. */
/** Lo dicho por el agente desde el principio del turno hasta su primera herramienta (`null`: ya hubo una); para reconocer el error del servidor. */
let inicioDicho: string | null = null;
/** El stderr de opencode desde que empezó el turno. */
let stderrDelTurno = "";

function cortarPorErrorDelServidor(c: ClienteAcp, t: string) {
  if (causaCorte) return;
  causaCorte = t;
  c.matar();
}

/** Mientras haya un turno de opencode en curso, vigila que lleguen eventos. Sin ellos (ni herramienta corriendo) lo corta y el turno dice por qué. */
function vigilarSilencio() {
  if (!oc || vigilante) return;
  vigilante = setInterval(() => {
    if (!ocupado || !actual || causaCorte || interrumpido || !cliente?.activo || actual.herramientaAbierta) return;
    if (Date.now() - ultimaActividad < MS_SIN_EVENTOS) return;
    causaCorte = "sin-eventos";
    cliente.matar();
  }, Math.max(50, Math.min(5000, Math.floor(MS_SIN_EVENTOS / 4))));
  vigilante.unref();
}

const conCuerpo = urlConCuerpo();

/** La URL del modelo que se le da a dsh: con `TRAMA_DSH_CUERPO`, la de un paso en loopback que se lo suma a cada pedido. */
function urlDelModelo(): Promise<string> | string | undefined {
  const { TRAMA_DSH_URL: url, TRAMA_DSH_CUERPO: cuerpo } = process.env;
  if (!url || !cuerpo) return url;
  return conCuerpo(url, cuerpo);
}

/** Grok: ¿el proceso vivo se lanzó en modo plan? Entrar o salir de plan lo relanza (y retoma la misma sesión). */
let enPlan = false;

/** Su guía pide `{ value: "…" }`; ACP, el texto solo. Se prueba en ese orden. */
async function configurarGrok(c: ClienteAcp, s: string, id: string, valor: string): Promise<Obj[]> {
  return (
    await c.configurar(s, id, { value: valor }).catch((e) => {
      if (!(e instanceof ErrorAcp)) throw e;
      return c.configurar(s, id, valor);
    })
  ).configOptions;
}

/** El `dsh` vivo con su sesión lista (lanzándolo y retomando o abriendo la sesión si hace falta). */
function asegurar(): Promise<void> {
  if (cliente?.activo && acpSid) return Promise.resolve();
  return (iniciando ??= levantar().finally(() => (iniciando = null)));
}

async function levantar(): Promise<void> {
  stderrPerdido = "";
  if (!prov && !oc && !grok) throw new Error(`modelo «${modelo}» no es de dsh ni de opencode (dsh:<proveedor>/<modelo>, opencode:<proveedor>/<modelo>)`);
  const env0 = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "CLAUDE_CONFIG_DIR" && k !== "TRAMA_MCP_ACP"));
  let env: Record<string, string | undefined>;
  let comando: string;
  let args: string[];
  if (grok) {
    const programa = hallarGrok(process.env, os.homedir());
    if (!programa) throw new Error(textoT("main.grokFalta"));
    if (!GUARDIA) throw new Error(textoT("main.grokSinGuardia"));
    comando = programa;
    enPlan = modo === "plan";
    ({ args, env } = armarGrokLider({ programa, slug: grok, plan: enPlan, guardia: ponerPluginGuardia(ESTADO, GUARDIA), env: env0, home: os.homedir(), sid, nombre, cwd }));
  } else if (oc) {
    // opencode usa el login y la config de la persona (su HOME/XDG, sin tocarlos): el modelo se elige por ACP después de abrir la sesión.
    // Con TRAMA_OPENCODE_CUENTA=<id> corre con la cuenta agregada de OpenCode (su XDG_DATA_HOME y XDG_STATE_HOME; opencode-cuenta.ts): si no se puede armar, tira (no se usa
    // la de la persona en silencio). El entorno de la cuenta va ANTES de entornoOpencode: el modelo chico depende del plan de esa cuenta.
    env = { ...conPermisoFuera(entornoOpencode(entornoAgy(conCuentaOpencode(env0), os.homedir())), "ask"), PWD: path.resolve(cwd) }; // opencode toma su directorio de PWD
    comando = resolverOpencode(process.env, os.homedir());
    args = ["acp"];
  } else {
    const falto = falta(prov!.proveedor, env0);
    if (falto) throw new Error(`falta ${falto} para usar ${modelo}`);
    claveLevantada = (claveDelProveedor() && process.env[claveDelProveedor()!]) || "";
    env = entornoDsh(prov!.proveedor, entornoAgy(env0, os.homedir()));
    // Un modelo local (ollama) lleva su `-c` real (LLAMA_CTX de ~/.config/trama/locales) si no viene TRAMA_DSH_CONTEXTO.
    const contexto = Number(process.env.TRAMA_DSH_CONTEXTO) || (prov!.proveedor === "ollama" ? contextoLocal(prov!.modelo) : null) || undefined;
    const parche = escribirParche({ ...prov!, baseURL: (await urlDelModelo()) || undefined, imagenes: process.env.TRAMA_DSH_IMAGENES === "1", contexto });
    writeFileSync(PARCHE, process.env.TRAMA_PRIVADO === "1" ? parche + SIN_NUBE_WEB : parche);
    mkdirSync(env.DSH_HOME!, { recursive: true });
    comando = resolverDsh(process.env, os.homedir());
    args = ["--profile", "acp", "--patch", PARCHE];
  }
  const c = new ClienteAcp({
    comando,
    args,
    cwd,
    env,
    raiz: cwd,
    ...(oc ? { permiso: politicaOpencode(cwd) } : grok ? { permiso: permisoGrok, soloUnaVez: true } : {}),
    // Los servidores MCP propios de Trama (Ajustes > Conectores), ya resueltos por lider.ts; ilegible = ninguno.
    mcpServers: mcpDeEntorno(),
    alActualizar: (s, u) => {
      if (s !== acpSid || !actual) return;
      ultimaActividad = Date.now();
      // opencode a veces cuenta el error del servidor como si fuera lo que dijo el modelo: si es lo PRIMERO del turno, es el error.
      const dicho = u.sessionUpdate === "agent_message_chunk" && typeof u.content?.text === "string" ? u.content.text : "";
      // El error puede venir después de un pensamiento o partido en varios chunks: se junta lo dicho hasta la primera herramienta (con tope).
      if (u.sessionUpdate === "tool_call") inicioDicho = null;
      else if (dicho && inicioDicho !== null && inicioDicho.length < 1500) inicioDicho += dicho;
      if (oc && dicho && inicioDicho !== null && esErrorDeServidorOpencode(inicioDicho)) return cortarPorErrorDelServidor(c, inicioDicho);
      for (const o of actual.actualizacion(u)) salida(o);
    },
    alStderr: (t) => {
      process.stderr.write(`${MOTOR}: ${t}`);
      // La línea puede llegar partida entre dos `data`: se mira lo acumulado del turno, no sólo el último pedazo.
      stderrDelTurno = (stderrDelTurno + t).slice(-2000);
      if (oc && ocupado && !causaCorte && esErrorDeServidorOpencode(stderrDelTurno)) cortarPorErrorDelServidor(c, stderrDelTurno);
    },
  });
  cliente = c;
  acpSid = null;
  try {
    await c.iniciar();
    const lado = leerLado();
    let nueva = true;
    let opciones: Obj[] = [];
    // Grok: si no sabe retomar sin reenviar la historia, la carga (lo que reenvía no se muestra: `acpSid` todavía no está).
    if (lado.acp_session && (c.puedeRetomar || (grok && c.puedeCargar))) {
      try {
        opciones = (await (c.puedeRetomar ? c.retomar(lado.acp_session, cwd) : c.cargar(lado.acp_session, cwd))).configOptions;
        acpSid = lado.acp_session;
        nueva = false;
        if (process.env.TRAMA_DSH_AVISO_RED && !!lado.sin_red !== (process.env.TRAMA_DSH_SIN_RED === "1")) {
          avisoRed = process.env.TRAMA_DSH_AVISO_RED;
          guardarLado(acpSid);
        }
      } catch (e) {
        if (!(e instanceof ErrorAcp)) throw e; // se cayó dsh: eso no es "no hay sesión"
        // Sin sesión iniciada, sin cupo o sin red la conversación guardada sigue sirviendo: no se tira.
        if (grok && !grokSinConversacion(`${e.message} ${JSON.stringify(e.data ?? "")}`)) throw e;
        process.stderr.write(`dsh-puente: no se pudo retomar ${lado.acp_session} (${e.message}): sesión nueva\n`);
      }
    }
    if (!acpSid) {
      const s = await c.nuevaSesion(cwd);
      acpSid = s.sessionId;
      opciones = s.configOptions;
      guardarLado(acpSid);
    }
    // Una sesión retomada trae el modelo con el que se guardó: si el líder cambió de modelo, se le dice.
    const quiero = grok ?? (oc ? oc.valor : valorModeloAcp(prov!.proveedor, prov!.modelo));
    const actualOpt = opciones.find((o) => o?.id === "model")?.currentValue;
    if (grok) {
      if (actualOpt !== quiero) opciones = await configurarGrok(c, acpSid, "model", quiero);
      if (effort) await configurarGrok(c, acpSid, "reasoning_effort", effort).catch((e) => process.stderr.write(`grok: esfuerzo «${effort}» no aplicado (${String((e as Error)?.message ?? e).slice(0, 200)})\n`));
    } else if (actualOpt !== undefined && actualOpt !== quiero) opciones = (await c.configurar(acpSid, "model", quiero)).configOptions;
    // opencode sin la opción `model` (o sin su valor actual) en `configOptions`: no se sabe con qué modelo quedó la sesión, se lo elige igual
    // (si lo rechaza se avisa por stderr y el turno sigue). dsh no: lleva el modelo fijo en su `--patch`.
    else if (actualOpt === undefined && oc) {
      opciones = await c.configurar(acpSid, "model", quiero).then(
        (r) => r.configOptions,
        (e) => (process.stderr.write(`opencode: modelo «${quiero}» no aplicado (${String((e as Error)?.message ?? e).slice(0, 200)})\n`), opciones),
      );
    }
    // opencode: el esfuerzo es el `variant` del modelo; va DESPUÉS de elegir el modelo (si no, se aplica al de antes). Un modelo que no razona lo
    // rechaza: se avisa por stderr y el turno sigue sin esfuerzo (nunca falla por esto).
    if (oc) {
      const nivel = effortParaAcp(opciones, effort);
      if (nivel) await c.configurar(acpSid, "effort", nivel).catch((e) => process.stderr.write(`opencode: esfuerzo «${nivel}» no aplicado (${String((e as Error)?.message ?? e).slice(0, 200)})\n`));
    }
    faltaPrefacio = faltaPrefacio || nueva;
  } catch (e) {
    stderrPerdido = c.stderr;
    c.matar();
    cliente = null;
    acpSid = null;
    throw e;
  }
}

/**
 * Lo que se le muestra a la persona cuando falla un turno: el error con su causa real (`error.data`, el stderr de dsh) sin claves;
 * y si es de cuota de OpenCode, el mensaje que dice qué hacer (distinto con clave propia que con la pública).
 */
function textoDeError(e: unknown): string {
  const secretos = [process.env.OPENCODE_API_KEY, process.env.DEEPSEEK_API_KEY, ...secretosMcp()];
  // El detalle de un error JSON-RPC (`error.data`) también puede traer la cuota: cuenta como parte del error.
  const datos = e instanceof ErrorAcp && e.data != null ? (typeof e.data === "string" ? e.data : JSON.stringify(e.data)) : "";
  if (grok) {
    const conocido = errorConocidoGrok(`${String((e as Error)?.message ?? e)}\n${datos}\n${cliente?.stderr || stderrPerdido}`);
    if (conocido) return conocido;
  }
  const err = [cliente?.stderr || stderrPerdido, causaCorte && causaCorte !== "sin-eventos" ? causaCorte : "", datos].filter(Boolean).join("\n");
  // OpenCode Go: el cupo es por modelo. Un 429 marca agotado SOLO este modelo (~5 h); los demás de Go y el límite de los gratis no se tocan.
  if (oc && esModeloGo(oc.valor) && esCuotaOc(`${String((e as Error)?.message ?? e)}\n${err}`)) {
    marcarModeloGoAgotado(modelo, undefined, process.env, Date.now(), cuentaAgregadaDe(process.env));
    return textoT("main.opencodeGoSinCupo", { modelo: oc.valor });
  }
  // El uso gratis de OpenCode es uno solo para todos sus modelos gratis: se anota para Trama (reparto, selector) y se dice qué hacer.
  if (oc && !esModeloGo(oc.valor) && esLimiteGratisOpencode(`${String((e as Error)?.message ?? e)}\n${err}`)) {
    marcarOpencodeAgotado(undefined, process.env, Date.now(), cuentaAgregadaDe(process.env));
    return textoT("main.opencodeSinCupo", { modelo: oc.valor });
  }
  if (oc && esCuotaOc(`${String((e as Error)?.message ?? e)}\n${err}`)) return mensajeCuotaOc(oc.valor);
  // Colgado sin decir nada (ni error ni eventos): no se sabe la causa, pero la persona tiene que enterarse y poder cambiar de modelo.
  if (oc && causaCorte === "sin-eventos") return textoT("main.opencodeSinRespuesta", { modelo: oc.valor, seg: Math.round(MS_SIN_EVENTOS / 1000) });
  if (prov?.proveedor === "opencode" && esErrorCuota(`${String((e as Error)?.message ?? e)}\n${err}`)) return mensajeCuotaOpencode(!!process.env.OPENCODE_API_KEY);
  return describirError(e, err, secretos, 400);
}

/** Los bloques del prompt: el texto y las imágenes (si el modelo no las acepta, un aviso en su lugar). */
function bloques(t: string, imagenes: Imagen[]): BloqueAcp[] {
  const out: BloqueAcp[] = [];
  let tx = t;
  if (imagenes.length && !cliente?.aceptaImagenes) {
    tx += `${tx ? "\n" : ""}[${dueno()} adjuntó ${imagenes.length} imagen(es), pero ${modelo} no acepta imágenes: pedile que las describa.]`;
    imagenes = [];
  }
  if (tx.trim()) out.push({ type: "text", text: tx });
  for (const i of imagenes) out.push({ type: "image", data: i.datos, mimeType: i.tipo });
  return out;
}

function conPrefacio(t: string, repetir: string): string {
  const partes = [prefacio];
  if (repetir) partes.push(`Lo que ya hablaron antes de que se perdiera tu sesión interna (los resultados de los comandos no se conservan):\n\n${repetir}`);
  partes.push(empiezaConSobre(t) ? t : `Mensaje ${deDueno()}:\n${t}`);
  return partes.filter(Boolean).join("\n\n---\n\n");
}

// --- un turno ---------------------------------------------------------------------------------------------------

let ocupado = false;
let interrumpido = false;
let stdinCerrado = false;
const cola: Mensaje[] = [];
/** «Mandar ya» pendientes: entran apenas dsh cierra el paso cortado. */
const directos: Mensaje[] = [];
/** Llegó un «Mandar ya»: se cortó el prompt en curso (`session/cancel`) y el turno sigue con ese mensaje. */
let corte = false;
let temporizadorCancelar: NodeJS.Timeout | null = null;

/** `session/cancel`; si dsh no cierra el turno a tiempo se lo mata (la sesión se retoma después). */
function cancelarPrompt(plazo = MS_CANCELAR) {
  soltarPermisos();
  if (!cliente || !acpSid) return;
  cliente.cancelar(acpSid);
  if (temporizadorCancelar) clearTimeout(temporizadorCancelar);
  const c = cliente;
  temporizadorCancelar = setTimeout(() => c.matar(), Math.min(plazo, MS_CANCELAR));
  temporizadorCancelar.unref();
}

function pedirDirecto(m: Mensaje) {
  directos.push(m);
  if (!actual || corte || interrumpido) return; // entre vueltas: sale al terminar el turno; o ya se está cortando
  corte = true;
  cancelarPrompt();
}

function interrumpir() {
  if (!ocupado) return;
  interrumpido = true;
  cancelarPrompt(MS_PARAR);
}

/** Un `session/prompt` hasta que dsh lo cierra. Devuelve cómo terminó; si se cayó dsh, lanza. */
async function correrPrompt(contenido: BloqueAcp[]): Promise<string> {
  try {
    return (await cliente!.prompt(acpSid!, contenido)).stopReason;
  } finally {
    if (temporizadorCancelar) clearTimeout(temporizadorCancelar);
    temporizadorCancelar = null;
  }
}

/**
 * Los «Mandar ya» pendientes, a la vista (su eco) y al transcript, como el texto que se le manda a dsh: la nota y los mensajes,
 * con `previo` por delante si el prompt anterior no llegó a dsh.
 */
function plegar(previo: string | null, imagenesPrevias: Imagen[]): { texto: string; imagenes: Imagen[] } {
  const lote = directos.splice(0);
  for (const d of lote) eco(d.texto);
  const textos = lote.map((d) => (empiezaConSobre(d.texto) ? d.texto : `${NOTA_DIRECTO()}\n${d.texto}`));
  // Una entrada por mensaje: así cada uno se reconoce (de quién es y si ya entró).
  for (const content of textos) anotar({ type: "user", message: { role: "user", content } });
  const t = textos.join("\n\n");
  return { texto: previo === null ? t : `${previo}\n\n${t}`, imagenes: [...imagenesPrevias, ...lote.flatMap((d) => d.imagenes)] };
}

async function turno(m: Mensaje) {
  ocupado = true;
  interrumpido = false;
  corte = false;
  causaCorte = null;
  ultimaActividad = Date.now();
  vigilarSilencio();
  anotarSesion("busy");
  if (m.directo) eco(m.texto); // llegó sin turno en curso: es un mensaje normal, pero lider.ts espera su eco
  const t0 = Date.now();
  const previo = hablado(); // antes de anotar este mensaje (por si hay que empezar una sesión nueva)
  anotar({ type: "user", message: { role: "user", content: m.imagenes.length ? `${m.texto}\n[${m.imagenes.length} imagen(es) adjunta(s)]`.trim() : m.texto } });
  inicioDicho = "";
  stderrDelTurno = "";
  let tr = (actual = new Traductor());
  tr.usado = leerLado().contexto ?? 0;
  let error: string | null = null;
  try {
    refrescarClave();
    if (grok && cliente?.activo && enPlan !== (modo === "plan")) {
      await cliente.cerrar();
      cliente = null;
      acpSid = null;
    }
    await asegurar();
    let enviado = { texto: faltaPrefacio ? conPrefacio(m.texto, previo) : m.texto, imagenes: m.imagenes };
    faltaPrefacio = false;
    if (grok && modo === "plan") enviado = { ...enviado, texto: `${NOTA_PLAN}\n\n${enviado.texto}` };
    if (avisoRed) enviado = { ...enviado, texto: `${avisoRed}\n\n${enviado.texto}` };
    avisoRed = "";
    // Un «Mandar ya» que llegó mientras arrancaba dsh (todavía no había qué cancelar) va junto con el mensaje, en el mismo prompt.
    if (corte && !interrumpido) {
      corte = false;
      enviado = plegar(enviado.texto, enviado.imagenes);
    }
    for (;;) {
      const motivo = await correrPrompt(bloques(enviado.texto, enviado.imagenes)).catch((e: Error) => {
        if (corte || interrumpido) return "cancelled"; // lo mató el plazo de cancelar: la sesión se retoma en el próximo turno
        throw e;
      });
      if (corte && !interrumpido) {
        for (const o of tr.cerrarAbiertas("El mensaje que mandaste a mitad del turno cortó este paso.")) salida(o);
        corte = false;
        await asegurar();
        // Si dsh murió y la sesión se perdió (sesión nueva), el mensaje directo lleva el prefacio y lo hablado como cualquier primer prompt.
        const previoCorte = faltaPrefacio ? hablado() : "";
        enviado = plegar(null, []); // dsh guarda el mensaje cortado: el nuevo va solo
        if (faltaPrefacio) {
          enviado = { ...enviado, texto: conPrefacio(enviado.texto, previoCorte) };
          faltaPrefacio = false;
        }
        continue;
      }
      if (grok && motivo === "refusal") error = textoT("main.grokRechazo");
      if (motivo === "max_tokens") error = `${modelo} llegó al máximo de tokens de salida y cortó la respuesta.`;
      break;
    }
  } catch (e) {
    error = interrumpido ? null : textoDeError(e);
  }
  actual = null;
  soltarPermisos();
  negados.clear();
  const ultimo = tr;
  for (const o of ultimo.cerrarAbiertas(interrumpido ? "Interrumpido." : (error ?? "El turno terminó antes de que esta herramienta contestara."))) salida(o);
  if (ultimo.usado) guardarLado(acpSid ?? leerLado().acp_session, ultimo.usado);
  for (const o of ultimo.fin(error, Date.now() - t0)) salir(o);
  // Los gratis y los de Go tienen cupo: se cuentan los pedidos de este turno (sin `usage_update`, uno si el modelo contestó algo).
  if (oc && cuentaPedidos(oc.valor)) anotarPedidos(oc.valor, ultimo.pasos || (ultimo.hablo ? 1 : 0));
  cerrarTurno();
}

/** `turno` sin que un throw mate el puente: el turno termina con un error que lo dice y el puente sigue atendiendo. */
async function turnoSeguro(m: Mensaje) {
  try {
    await turno(m);
  } catch (e) {
    const motivo = `el puente de ${MOTOR} falló: ${String((e as Error)?.message ?? e).slice(0, 300)}`;
    process.stderr.write(`dsh-puente: ${motivo}\n`);
    try {
      for (const o of new Traductor().fin(motivo, 0)) salir(o);
    } catch {
      /* ni el aviso se pudo escribir: se sigue igual */
    }
    actual = null;
    cerrarTurno();
  }
}

function cerrarTurno() {
  ocupado = false;
  corte = false;
  anotarSesion("idle");
  // Un «Mandar ya» que no alcanzó a entrar (llegó entre vueltas o con el `result` ya dado) sale primero, como turno propio.
  cola.unshift(...directos.splice(0));
  const siguiente = cola.shift();
  // Un turno que arranca solo (sale de la cola) no pasa por `mandar` de lider.ts: este aviso es lo que lo vuelve a poner como ocupado.
  if (siguiente !== undefined) salir({ type: "system", subtype: "status", status: "requesting", session_id: sid });
  if (siguiente !== undefined) void turnoSeguro(siguiente);
  else if (stdinCerrado) void terminarLimpio(0);
}

function terminar(codigo: number) {
  limpiar();
  cliente?.matar();
  process.exit(codigo);
}

let cerrando = false;
/**
 * Salir sin cortar a dsh/opencode en seco (B108): se le cierra el stdin y se espera a que se vaya solo (`cerrar` lo mata si pasa de 2 s),
 * para que alcance a volcar la sesión a disco. Para el stdin cerrado en reposo y un SIGINT en reposo; lo urgente (SIGTERM, SIGHUP, un error) sigue en `terminar`.
 */
async function terminarLimpio(codigo: number) {
  if (cerrando) return;
  cerrando = true;
  try {
    await cliente?.cerrar();
  } catch {
    /* terminar lo mata igual */
  }
  terminar(codigo);
}

// --- stdin: el protocolo de claude -------------------------------------------------------------------------------

anotarSesion("idle");
process.on("SIGTERM", () => terminar(143));
process.on("SIGINT", () => {
  // Un segundo corte con el turno ya interrumpido: dsh no contestó el cancel; se lo mata ya en vez de reiniciar el plazo.
  if (ocupado && interrumpido && cliente?.activo) cliente.matar();
  else if (ocupado) interrumpir();
  else void terminarLimpio(130);
});
process.on("exit", () => {
  // dsh es hijo directo y no tiene stdin: si el puente se va (exit, SIGTERM, error sin atrapar), no queda huérfano.
  cliente?.matarAlSalir();
  limpiar();
});
process.on("SIGHUP", () => terminar(129));
process.on("uncaughtException", (e) => {
  process.stderr.write(`dsh-puente: error sin atrapar: ${String((e as Error)?.stack ?? e)}\n`);
  terminar(1);
});
process.on("unhandledRejection", (e) => {
  process.stderr.write(`dsh-puente: promesa rechazada sin atrapar: ${String((e as Error)?.stack ?? e)}\n`);
});

/** En plan Grok no puede editar (`--deny Edit`): se le dice, para que no lo intente. */
const NOTA_PLAN = "[Modo plan: podés leer, buscar y pensar, pero no editar archivos ni cambiar nada. Proponé el plan en tu respuesta; la persona cambia de modo cuando lo aprueba.]";
const MODOS_GROK = new Set(["default", "acceptEdits", "plan", "bypassPermissions"]);

const lector = createInterface({ input: process.stdin });
lector.on("line", (linea) => {
  let o: any;
  try {
    o = JSON.parse(linea);
  } catch {
    return;
  }
  if (o?.type === "control_request" && typeof o.request_id === "string") {
    const q = o.request ?? {};
    switch (q.subtype) {
      case "initialize":
        // dsh corre en `workspace-write` (escribe sólo bajo el cwd, sin preguntar); sin comandos ni output styles.
        // El chat de Grok sí tiene modos: los aplica `permisoGrok`.
        return respuesta(o.request_id, { commands: [], current_permission_mode: modo, available_output_styles: [] });
      case "interrupt":
        interrumpir();
        return respuesta(o.request_id, {});
      case "set_permission_mode":
        if (grok && MODOS_GROK.has(q.mode)) modo = q.mode;
        return respuesta(o.request_id, { mode: modo });
      default:
        return fallo(o.request_id, `${MOTOR}: ${String(q.subtype)} no aplica a un líder de ${MOTOR}`);
    }
  }
  if (o?.type === "control_response") {
    // Sólo un `allow` claro permite; cualquier otra cosa niega.
    const r = o.response?.subtype === "success" ? o.response.response : null;
    esperando.get(String(o.response?.request_id))?.(r?.behavior === "allow" ? "permitir" : "rechazar", typeof r?.message === "string" ? r.message : undefined);
    return;
  }
  if (o?.type === "user") {
    const m = mensajeDeUsuario(o);
    if (!m.texto.trim() && !m.imagenes.length) return;
    if (!ocupado) void turnoSeguro(m);
    else if (m.directo) pedirDirecto(m);
    else cola.push(m);
  }
});
lector.on("close", () => {
  stdinCerrado = true;
  if (!ocupado) void terminarLimpio(0);
});
