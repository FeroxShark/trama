#!/usr/bin/env node
// Un `claude -p --input-format stream-json --output-format stream-json` falso
// para probar los líderes de la app sin gastar nada (HILOS_CLAUDE=scripts/claude-falso.mjs).
// Por cada línea de usuario contesta "eco: <texto>" en tres deltas, con un
// mensaje entero al final y un `result`. Si el texto dice "herramienta", antes
// usa un Bash. Atiende el interrupt (control_request) cortando la respuesta.
// Palabras gatillo (B12): "reintento" manda un api_retry antes de contestar;
// "límite" contesta con el tope de 5 h (rate_limit_event rechazado, assistant
// con error y result is_error); "crédito extra" dice que ese tope se llenó pero contesta igual (isUsingOverage); "morite" escribe en stderr y sale con 1 a mitad del turno;
// "colgate" no contesta nunca ni sale al cerrarle el stdin (sólo con una señal): un líder colgado.
// Modos (B13), como el `claude` real con `--permission-prompt-tool stdio`: arranca en
// bypass con --dangerously-skip-permissions, si no en --permission-mode (default
// "default"); contesta initialize (commands, current_permission_mode) y
// set_permission_mode (y avisa con system/status). En plan, cada turno termina
// pidiendo ExitPlanMode (can_use_tool con el plan): allow vuelve al modo de antes (si sigue en plan) y
// contesta "plan aprobado: …"; deny contesta "sigo planeando: <message>". En default,
// "herramienta" pide permiso para el Bash antes de usarlo. Con TRAMA_FALSO_RAZON=<texto> lo pide en cualquier modo y con ese motivo, como
// cuando un hook de PreToolUse contesta "ask" (claude 2.1.354: decision_reason y decision_reason_type "hook").
// Un brief del analista de Ramas (líneas "- id: X") se contesta con veredictos en un bloque json.
// "despacio" tarda 1,5 s antes de contestar (para encolar mientras responde).
// "compactá" compacta antes de contestar, como el real: system/status compacting, 2,5 s
// (TRAMA_FALSO_COMPACTA_MS), el compact_boundary y sigue.
// "muchos pasos" usa el Bash 6 veces (TRAMA_FALSO_PASOS), una cada 300 ms (TRAMA_FALSO_PASO_MS),
// cada una con su descripción ("Paso 3 de 6"), y después contesta.
// "comando largo" corre un Bash de más de 200 caracteres (TRAMA_FALSO_LARGO_MS de espera, default 4000): el pliegue de la tarjeta.
// "preguntame" usa AskUserQuestion (dos preguntas, la segunda multiSelect), como el real en cualquier
// modo: can_use_tool con requires_user_interaction; allow con `answers` → tool_result "The user answered: …"
// y contesta "respuestas: <answers en JSON>"; deny → "sin respuesta: <message>".
// Como el real, un mensaje que llega con esa pregunta abierta se absorbe recién cuando se contesta (o se la suelta).
// "una pregunta sola" pregunta una sola cosa (el color, de una opción).
// "tres preguntas" pregunta igual, pero en una tanda de tres, todas de una sola opción. Con "en un rato", pregunta recién a los 4 s.
// TRAMA_FALSO_MCP=<mcp-trama.js>: el mensaje que llega con la nota de las preguntas abiertas (electron/preguntas-chat.ts) lo mira este
//   «líder»: por cada pregunta de la nota de la que el mensaje nombra una opción entera, llama a contestar_pregunta por ese MCP de verdad.
// TRAMA_FALSO_TRANSCRIPT=1: escribe la conversación en $CLAUDE_CONFIG_DIR/projects/<carpeta>/<sid>.jsonl, como el real (lo que se ve al recargar).
// Cambios en vivo, como el real: set_model cambia el modelo de lo que sigue y
// apply_flag_settings el esfuerzo (`effortLevel`), Ultracode (`ultracode`) y Fast (`fastMode`); los dos contestan success.
// update_settings (/output-style) recuerda el estilo (en $HILOS_STATE/claude-falso-estilo, como el real en
// settings.local.json) y lo dice el próximo init. No escribe nada en ~/.claude.
//   TRAMA_FALSO_LOG=<archivo>  agrega una línea JSON por arranque (argv, cwd y las claves del entorno)
//                              y otra por set_model / apply_flag_settings ({ control, model | settings }).
//   TRAMA_FALSO_DICHO=<archivo> agrega una línea JSON por mensaje de usuario que le llega ({ sid, texto }): el
//                              texto exacto, para comprobar qué recibió cada líder (la vista lo muestra como markdown).
// "novela" contesta un texto largo en markdown (párrafos, lista, código, tabla) de a un delta por
// palabra, como el stream de verdad: para probar que el texto se ve mientras llega.
// "pensá" razona antes de contestar: un bloque `thinking` con un delta por palabra (`thinking_delta`), su
// mensaje entero (el bloque `thinking` solo, como el real) y después el texto "eco: …".
//   TRAMA_FALSO_MS=<ms>        pausa entre deltas (default 30).
//   TRAMA_FALSO_TOKEN_MS=<ms>  pausa entre las palabras de "novela" (default 4).
//   TRAMA_FALSO_VERSION=<v>    lo que contesta `--version` (default 2.1.287).
//   TRAMA_FALSO_USO=<5h>,<sem> el uso del plan que dice cada turno, en % (default 12,34): rate_limit_event
//                              "allowed" con `unifiedWindows`, como el real.
//   TRAMA_FALSO_USO_OFICIAL=<5h>,<sem>  lo que contesta `get_usage` (el uso que dice claude.ai, el botón
//                              Actualizar límites), en % (default: el de TRAMA_FALSO_USO); `no` contesta el error
//                              de una versión que no lo conoce.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { crc32, deflateSync } from "node:zlib";

const args = process.argv.slice(2);
// El aviso de versión nueva (electron/actualizacion.ts) pregunta esto; no cuenta como arranque.
// `update` (el botón Actualizar) deja la nueva en $HILOS_STATE/claude-falso-version y desde
// ahí `--version` dice esa; con TRAMA_FALSO_UPDATE_FALLA sale con 1 y un error en stderr.
const instalada = () => {
  try {
    return readFileSync(path.join(process.env.HILOS_STATE ?? "/nonexistent", "claude-falso-version"), "utf8").trim();
  } catch {
    return process.env.TRAMA_FALSO_VERSION ?? "2.1.287";
  }
};
// `claude auth status` (Ajustes y el selector preguntan si hay sesión): el falso siempre tiene una.
if (args[0] === "auth" && args[1] === "status") {
  process.stdout.write(JSON.stringify({ loggedIn: true, email: "falso@ejemplo.com" }) + "\n");
  process.exit(0);
}
if (args[0] === "--version") {
  process.stdout.write(`${instalada()} (Claude Code)\n`);
  process.exit(0);
}
if (args[0] === "update") {
  await new Promise((r) => setTimeout(r, 400));
  if (process.env.TRAMA_FALSO_UPDATE_FALLA) {
    process.stderr.write("Error: EACCES: permission denied, rename '/usr/lib/node_modules/@anthropic-ai/claude-code'\nTry running with sudo or fix your npm prefix\n");
    process.exit(1);
  }
  const nueva = process.env.TRAMA_FALSO_NUEVA ?? "2.1.300";
  const antes = instalada();
  if (process.env.HILOS_STATE) writeFileSync(path.join(process.env.HILOS_STATE, "claude-falso-version"), nueva + "\n");
  process.stdout.write(`Current version: ${antes}\nChecking for updates...\nSuccessfully updated from ${antes} to version ${nueva}\n`);
  process.exit(0);
}
const val = (f) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : null;
};
const sid = val("--session-id") ?? val("--resume") ?? "00000000-0000-4000-8000-000000000000";
let modelo = val("--model") ?? "claude-opus-5-5";
const ms = Number(process.env.TRAMA_FALSO_MS ?? 30);
let modo = args.includes("--dangerously-skip-permissions") ? "bypassPermissions" : (val("--permission-mode") ?? "default");
const archivoEstilo = process.env.HILOS_STATE ? path.join(process.env.HILOS_STATE, "claude-falso-estilo") : null;
let estilo = "default";
// Ultracode como el real (2.1.329): apply_flag_settings { ultracode } lo pide y contesta success siempre; get_settings dice si quedó en vigor
// (applied.ultracode) y un effortLevel posterior lo apaga. TRAMA_FALSO_ULTRACODE=no: nunca queda en vigor (modelo que no lo soporta o flujos apagados).
let ultracodePedido = false;
let esfuerzoVivo = val("--effort") ?? "high";
try {
  if (archivoEstilo) estilo = readFileSync(archivoEstilo, "utf8").trim() || "default";
} catch {}
let antesDelPlan = modo === "plan" ? "default" : modo;
const COMANDOS = [
  { name: "compact", description: "Clear conversation history but keep a summary in context", argumentHint: "<optional custom summarization instructions>" },
  { name: "review", description: "Review a pull request", argumentHint: "" },
  { name: "doctor", description: "Diagnose and verify your Claude Code installation", argumentHint: "" },
  { name: "falso-skill", description: "Una skill inventada del claude falso", argumentHint: "" },
];
if (process.env.TRAMA_FALSO_LOG)
  appendFileSync(
    process.env.TRAMA_FALSO_LOG,
    JSON.stringify({ args, cwd: process.cwd(), env: Object.keys(process.env).sort(), path: process.env.PATH, configDir: process.env.CLAUDE_CONFIG_DIR ?? null }) + "\n",
  );

// "Medir exacto" (electron/arranque.ts): `claude -p <mensaje> --output-format json` contesta una vez y sale, con el
// `usage` del primer pedido según lo que se apagó: todo apagado (--safe-mode) pesa 14 300; las skills, 3 100
// (--disable-slash-commands); MCP, 1 700 (--strict-mcp-config); el resto (CLAUDE.md, plugins…), 14 380.
// TRAMA_FALSO_MEDIR_FALLA=sin-uso contesta sin `usage`; =error, un error de claude (rc 1, stderr).
if (args.includes("-p") && val("--output-format") === "json") {
  if (process.env.TRAMA_FALSO_MEDIR_FALLA === "error") {
    process.stderr.write("Error: not logged in\n");
    process.exit(1);
  }
  const vacio = args.includes("--safe-mode");
  const total = 14_300 + (vacio || args.includes("--disable-slash-commands") ? 0 : 3_100) + (vacio || args.includes("--strict-mcp-config") ? 0 : 1_700) + (vacio ? 0 : 14_380);
  const usage = process.env.TRAMA_FALSO_MEDIR_FALLA === "sin-uso" ? undefined : { input_tokens: 6, cache_creation_input_tokens: total - 6 - 100, cache_read_input_tokens: 100, output_tokens: 4 };
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "ok", session_id: sid, usage }) + "\n");
  process.exit(0);
}

const transcript = process.env.TRAMA_FALSO_TRANSCRIPT && process.env.CLAUDE_CONFIG_DIR ? path.join(process.env.CLAUDE_CONFIG_DIR, "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-"), `${sid}.jsonl`) : null;
let ultimoUuid = null;
/** Una línea del transcript, encadenada a la anterior. */
function anotar(o) {
  if (!transcript) return;
  mkdirSync(path.dirname(transcript), { recursive: true });
  const uuid = randomUUID();
  appendFileSync(transcript, JSON.stringify({ parentUuid: ultimoUuid, isSidechain: false, ...o, uuid, timestamp: new Date().toISOString(), sessionId: sid }) + "\n");
  ultimoUuid = uuid;
}
const out = (o) => {
  if (o.type === "assistant" || (o.type === "user" && !o.isReplay)) anotar({ type: o.type, message: o.message });
  // La compactación también queda en el transcript, como la escribe el real.
  if (o.subtype === "compact_boundary") anotar({ type: "system", subtype: o.subtype, compactMetadata: { trigger: o.compact_metadata.trigger, preTokens: o.compact_metadata.pre_tokens } });
  process.stdout.write(JSON.stringify({ ...o, session_id: sid }) + "\n");
};
const espera = (t) => new Promise((r) => setTimeout(r, t));
/** Cada turno dice cuánto va del plan, como el real: las dos ventanas, de 0 a 1 (`TRAMA_FALSO_USO`). */
function usoDelPlan() {
  const [h, sem] = (process.env.TRAMA_FALSO_USO ?? "12,34").split(",").map(Number);
  const ya = Math.floor(Date.now() / 1000);
  const ventanas = { five_hour: { utilization: h / 100, resetsAt: ya + 3 * 3600 + 20 * 60 }, seven_day: { utilization: sem / 100, resetsAt: ya + 4 * 86400 } };
  out({ type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: ventanas.five_hour.resetsAt, rateLimitType: "five_hour", isUsingOverage: false, unifiedWindows: ventanas } });
}
let n = 0;
let cortado = false;
let iniciado = false;
let cola = Promise.resolve();
// Como el CLI real con --replay-user-messages: un mensaje que llega con una herramienta en vuelo se absorbe en
// el próximo límite de tool_result (un `user` con isReplay y el mismo turno); sin herramienta corre como turno propio.
const replay = process.argv.includes("--replay-user-messages");
/** Turnos en curso o esperando (para saber si un mensaje llega a mitad de uno). */
let enTurnos = 0;
let herramientaEnVuelo = false;
// Lo que llega mientras compacta el real lo junta en un solo mensaje, que corre como el turno siguiente. Con `uuid`, devuelve el eco de cada
// uno (menos el último) y el eco del mensaje junto lleva el `uuid` del último y los textos de todos; sin `uuid`, sólo el eco junto.
let compactando = false;
let juntos = null;
const absorbidos = [];
// Los can_use_tool sin contestar: request_id → resolver (con la respuesta o null si se cortó).
const pendientes = new Map();
let pedidosN = 0;

function ponerModo(m) {
  if (m === "plan" && modo !== "plan") antesDelPlan = modo;
  modo = m;
  out({ type: "system", subtype: "status", status: null, permissionMode: modo });
}

/** Pide permiso como el real (`requires_user_interaction` en ExitPlanMode) y espera la respuesta. */
function pedir(tool_name, input, tool_use_id, razon) {
  const request_id = `falso-${++pedidosN}`;
  out({ type: "control_request", request_id, request: { subtype: "can_use_tool", tool_name, display_name: tool_name, input, tool_use_id, requires_user_interaction: tool_name === "ExitPlanMode" || tool_name === "AskUserQuestion", ...(razon ? { decision_reason: razon, decision_reason_type: "hook", decision_reason_hook_event: "PreToolUse", decision_reason_hook_source: "settings" } : {}) } });
  return new Promise((r) => pendientes.set(request_id, r));
}

let mensajesN = 0;

/** Lo que contesta "novela": largo (más alto que la ventana) y con todo lo que el markdown arma de a poco. */
const NOVELA = [
  "# La huerta del fondo",
  ...Array.from({ length: 6 }, (_, i) => `Capítulo ${i + 1}. El brote salió despacio, una hoja por vez, y nadie en la casa lo miraba crecer hasta que una mañana ya tapaba la ventana del fondo y hubo que correr la mesa para que entrara la luz.`),
  "- regar a la mañana\n- **no** podar en invierno\n- anotar cada brote nuevo",
  "```js\nconst brote = { hojas: 3, alto: 12 };\nbrote.hojas += 1;\n```",
  "| Planta | Hojas |\n| --- | --- |\n| Albahaca | 14 |\n| Menta | 31 |",
  ...Array.from({ length: 6 }, (_, i) => `Epílogo ${i + 1}. Al final del verano la huerta ocupaba medio patio y los vecinos pasaban a pedir gajos, que se iban envueltos en papel de diario con las instrucciones escritas a lápiz.`),
  "Fin de la novela.",
].join("\n\n");
const msToken = Number(process.env.TRAMA_FALSO_TOKEN_MS ?? 4);

/** Lo que razona "pensá": un delta por palabra. */
const RAZONA = "Ana pide algo corto. Pienso en cómo contestarlo y lo respondo sin vueltas.".match(/\s*\S+/g);

/** Una captura inventada de 206×140: la pantalla de una tienda con el botón chico (antes) o grande (ahora). */
function capturaFalsa(grande) {
  const [w, h] = [206, 140];
  const filas = Buffer.alloc((w * 3 + 1) * h);
  const boton = grande ? [20, 96, 186, 126] : [132, 104, 186, 120];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const en = (x0, y0, x1, y1) => x >= x0 && x < x1 && y >= y0 && y < y1;
      const c = en(...boton) ? [143, 181, 240] : en(20, 20, 130, 30) ? [220, 222, 229] : en(20, 44, 186, 52) || en(20, 62, 160, 70) ? [90, 90, 100] : [31, 31, 35];
      filas.set(c, y * (w * 3 + 1) + 1 + x * 3);
    }
  const trozo = (tipo, datos) => {
    const cuerpo = Buffer.concat([Buffer.from(tipo), datos]);
    const b = Buffer.alloc(cuerpo.length + 8);
    b.writeUInt32BE(datos.length, 0);
    cuerpo.copy(b, 4);
    b.writeUInt32BE(crc32(cuerpo), cuerpo.length + 4);
    return b;
  };
  const cab = Buffer.alloc(13);
  cab.writeUInt32BE(w, 0);
  cab.writeUInt32BE(h, 4);
  cab.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), trozo("IHDR", cab), trozo("IDAT", deflateSync(filas)), trozo("IEND", Buffer.alloc(0))]).toString("base64");
}

let compactado = false;
async function contestar(mid, resp, trozos = [resp.slice(0, 3), resp.slice(3, 8), resp.slice(8)], pausa = ms, razona = null) {
  // El peso de la conversación (B16, el anillo de contexto): crece con cada mensaje (o el fijado por TRAMA_FALSO_CONTEXTO).
  const baseRead = process.env.TRAMA_FALSO_CONTEXTO && !compactado ? Number(process.env.TRAMA_FALSO_CONTEXTO) : 61_000 + 3_000 * mensajesN++;
  const usage = { input_tokens: 3, cache_creation_input_tokens: 400, cache_read_input_tokens: baseRead, output_tokens: 1 };
  out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { id: mid, usage } } });
  if (razona) {
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } } });
    for (const t of razona) {
      await espera(msToken);
      if (cortado) break;
      out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: t } } });
    }
    out({ type: "assistant", parent_tool_use_id: null, message: { id: mid, model: modelo, role: "assistant", content: [{ type: "thinking", thinking: razona.join(""), signature: "firma-falsa" }] } });
  }
  const bloque = razona ? 1 : 0;
  out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: bloque, content_block: { type: "text", text: "" } } });
  let dicho = "";
  for (const t of trozos) {
    await espera(pausa);
    if (cortado) break;
    dicho += t;
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: bloque, delta: { type: "text_delta", text: t } } });
  }
  out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_delta", delta: {}, usage: { output_tokens: dicho.length } } });
  if (dicho) out({ type: "assistant", parent_tool_use_id: null, message: { id: mid, model: modelo, role: "assistant", content: [{ type: "text", text: dicho }] } });
  out({
    type: "result",
    subtype: "success",
    is_error: false,
    result: dicho,
    usage: { cache_creation: { ephemeral_1h_input_tokens: 100, ephemeral_5m_input_tokens: 0 } },
    modelUsage: { [modelo]: { inputTokens: 3, outputTokens: dicho.length, contextWindow: 1_000_000 } },
  });
}

const NOTA = /^\[trama\] Nota interna[\s\S]*?\n\n/;
/** Contesta por el MCP de Trama lo que el mensaje nombra de la nota; devuelve lo que dijo la herramienta (`null`: no había nada que contestar). */
async function contestarNota(crudo) {
  const nota = NOTA.exec(crudo)?.[0];
  if (!nota || !process.env.TRAMA_FALSO_MCP) return null;
  const dicho = crudo.slice(nota.length);
  const respuestas = [...nota.matchAll(/^- id "([^"]+)": .*\((?:opciones|una o varias de): (.*)\)$/gm)].flatMap(([, id, ops]) => {
    const o = ops.split(" | ").find((x) => dicho.toLowerCase().includes(x.toLowerCase()));
    return o ? [{ id, texto: dicho.split("\n")[0], opciones: [o] }] : [];
  });
  if (!respuestas.length) return null;
  const chat = /chat "([^"]+)"/.exec(nota)?.[1];
  const p = spawn(process.execPath, [process.env.TRAMA_FALSO_MCP], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, PA_WORKER: "", ELECTRON_RUN_AS_NODE: "1" } });
  p.stdin.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "contestar_pregunta", arguments: { chat, respuestas } } }) + "\n");
  let t = "";
  for await (const b of p.stdout) t += b;
  return JSON.parse(t).result.content[0].text;
}

async function turno(crudo) {
  const anotado = await contestarNota(crudo);
  const texto = crudo.replace(NOTA, "");
  cortado = false;
  if (!iniciado) {
    iniciado = true;
    out({
      type: "system",
      subtype: "init",
      cwd: process.cwd(),
      model: modelo,
      permissionMode: modo,
      output_style: estilo,
      slash_commands: [...COMANDOS.map((c) => c.name), "doctor"],
      terminal_slash_commands: ["doctor"],
    });
  }
  const mid = `msg_falso_${++n}`;
  out({ type: "system", subtype: "status", status: "requesting" });
  usoDelPlan();
  // El primer mensaje de un chat limpio cita pedidos viejos (electron/chat-limpio.ts): como el real, no los toma como gatillo.
  if (texto.startsWith("[[chat-limpio ")) return contestar(mid, "Retomo lo de antes; falta lo próximo.");
  if (/despacio/.test(texto)) await espera(1500);
  if (/^\/compact(?:\s|$)|compactá/.test(texto)) {
    compactado = true;
    mensajesN = 0;
    compactando = true;
    out({ type: "system", subtype: "status", status: "compacting" });
    await espera(Number(process.env.TRAMA_FALSO_COMPACTA_MS ?? 2500));
    compactando = false;
    out({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: /^\/compact/.test(texto) ? "manual" : "auto", pre_tokens: 167000 } });
    out({ type: "system", subtype: "status", status: "requesting" });
    if (/^\/compact\s*$/.test(texto)) return contestar(mid, "compactado", ["compactado"]);
  }
  if (/reintento/.test(texto)) {
    out({ type: "system", subtype: "api_retry", attempt: 1, max_retries: 10, retry_delay_ms: 1200, error_status: 529, error: "overloaded" });
    await espera(ms);
  }
  if (/crédito extra/.test(texto)) out({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: Math.floor(Date.now() / 1000) + 3600, rateLimitType: "five_hour", isUsingOverage: true } });
  if (/límite/.test(texto)) {
    const resetsAt = Math.floor(Date.now() / 1000) + 3 * 3600 + 20 * 60;
    const dice = "You've hit your session limit · resets 7pm";
    out({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt, rateLimitType: "five_hour", isUsingOverage: false } });
    out({
      type: "assistant",
      parent_tool_use_id: null,
      error: "rate_limit",
      message: { id: mid, model: "<synthetic>", role: "assistant", content: [{ type: "text", text: dice }] },
    });
    out({ type: "result", subtype: "success", is_error: true, result: dice, usage: {} });
    return;
  }
  if (/colgate/.test(texto)) {
    // Un handle vivo y una promesa que no se resuelve: el turno no termina, ni cerrando el stdin.
    setInterval(() => {}, 1 << 30);
    return new Promise(() => {});
  }
  if (/morite/.test(texto)) {
    await espera(ms);
    process.stderr.write("Error: socket hang up\n");
    process.exit(1);
  }
  if (/escena repetici[oó]n|repaso (corto|fallado)/.test(texto)) {
    // Un turno largo de mentira para la repetición (scripts/prueba-repeticion.mjs): leer, mirar, buscar, cambiar, probar y volver a mirar.
    let k = 0;
    const usar = async (name, input, content) => {
      const id = `rp${k++}_${n}`;
      out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}${id}`, model: modelo, role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
      await espera(40);
      out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] } });
      await espera(40);
    };
    const foto = (grande) => [{ type: "image", source: { type: "base64", media_type: "image/png", data: capturaFalsa(grande) } }];
    const d = "/srv/demo-tienda";
    const probar = (pasaron, fallaron) => `> demo-tienda@1.0.0 test\n> node --test\n\nℹ tests ${pasaron + fallaron}\nℹ suites 0\nℹ pass ${pasaron}\nℹ fail ${fallaron}\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 810`;
    const lineas = (n, x) => Array.from({ length: n }, (_, i) => `${x} ${i}`).join("\n");
    if (/repaso corto/.test(texto)) {
      // Tres momentos y el final, como el boceto: la barra lleva los nombres.
      for (const f of ["chat.ts", "caja.css", "dictado.ts", "boton.css", "textos.ts", "celu.css"]) await usar("Read", { file_path: `${d}/src/${f}` }, "1\texport {}");
      await usar("Edit", { file_path: `${d}/src/boton.css`, old_string: lineas(3, "antes"), new_string: lineas(12, "ahora") }, "ok");
      await usar("Edit", { file_path: `${d}/src/celu.css`, old_string: "a", new_string: "b" }, "ok");
      await usar("Bash", { command: "npm test", description: "Probar la tienda" }, probar(12, 0));
      return contestar(mid, "Agrandé el botón de enviar y las 12 pruebas pasaron.");
    }
    if (/repaso fallado/.test(texto)) {
      for (let i = 1; i <= 14; i++) await usar("Read", { file_path: `${d}/src/pantalla-${i}.tsx` }, "1\texport {}");
      await usar("Bash", { command: "npm test", description: "Probar la tienda" }, probar(30, 2));
      return contestar(mid, "Quedan 2 pruebas en rojo.");
    }
    for (const f of ["chat.ts", "caja.css", "dictado.ts", "boton.css", "textos.ts", "celu.css", "envio.ts"]) await usar("Read", { file_path: `${d}/src/${f}` }, "1\texport {}");
    await usar("Read", { file_path: `${d}/capturas/caja.png` }, foto(false));
    await usar("Grep", { pattern: "enviar" }, "src/chat.ts");
    for (const f of ["boton.css", "celu.css"]) await usar("Edit", { file_path: `${d}/src/${f}`, old_string: "a", new_string: "b" }, "ok");
    await usar("Bash", { command: "npm test", description: "Probar la tienda" }, probar(12, 0));
    await usar("Read", { file_path: `${d}/capturas/caja.png` }, foto(true));
    return contestar(mid, "Agrandé el botón de enviar y las 12 pruebas pasaron. Falta que lo mires en tu teléfono.");
  }
  if (/pensá/.test(texto)) return contestar(mid, `eco: ${texto}`, undefined, ms, RAZONA);
  if (/novela/.test(texto)) return contestar(mid, NOVELA, NOVELA.match(/\s*\S+/g), msToken);
  // Lo que un líder hace de verdad por la consola: leer con `sed -n`, escribir con `cat > f <<'E'` y lanzar ayudantes con `pa`.
  if (/escena comandos/.test(texto)) {
    const paso = Number(process.env.TRAMA_FALSO_ESCENA_MS ?? 650);
    const uso = { input_tokens: 3, cache_creation_input_tokens: 400, cache_read_input_tokens: 61_000, output_tokens: 1 };
    const consola = async (k, command, salida, antes) => {
      const id = `c${k}_${n}`;
      // Como el CLI real: primero sólo el nombre de la herramienta y, cuando terminó de escribir el comando, el mensaje entero.
      out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { id: `${mid}c${k}`, usage: uso } } });
      out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type: "tool_use", id, name: "Bash", input: {} } } });
      await espera(Math.round(paso * 0.4));
      out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}c${k}`, model: modelo, role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command } }] } });
      antes?.();
      await espera(Math.round(paso * 0.2));
      out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: salida }] } });
      await espera(paso);
    };
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { id: `${mid}a`, usage: uso } } });
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } } });
    await espera(paso);
    await consola(1, "cd /srv/demo-tienda && sed -n '1,40p' src/carrito.ts", "export function abrirCarrito() {\n  const carrito = []\n  dibujar(carrito)\n  return carrito\n}");
    await consola(2, "cat > src/guardado.ts <<'E'\nexport function guardar(carrito) {\n  localStorage.setItem(\"carrito\", JSON.stringify(carrito))\n}\n\nexport function leerGuardado() {\n  return JSON.parse(localStorage.getItem(\"carrito\") ?? \"null\")\n}\nE", "");
    await consola(3, "cat > /tmp/brief.md <<'E'\nObjetivo: probar el carrito en el celular\nE\ncd ~ && pa demo-tienda --async \"Probar el carrito en el celular\"", "pa: 'demo-tienda' lanzado en background en el puesto 1", () => {
      // El ayudante que «lanzó»: `pa` de prueba lo lista a nombre de este líder.
      if (!process.env.TRAMA_FALSO_HILOS) return;
      const ya = Math.floor(Date.now() / 1000);
      const hilos = ["Probar el carrito en el celular", "Revisar los textos del carrito"].map((tarea, i) => ({ id: `20261228-120000-${i}`, proyecto: "demo-tienda", tarea, modelo: i ? "gemini-4-argon" : "claude-opus-5-5", effort: "medium", origen: "jefe", jefe: "lider", jefe_id: sid, sigue_de: null, estado: "trabajando", en_cola: false, inicio: ya, duracion_s: null, puesto: "1", rama: null, commits: 0, decision: null, decision_nada: null, resultado: null, archivado: null, leer: false }));
      writeFileSync(process.env.TRAMA_FALSO_HILOS, JSON.stringify({ version: 1, hilos }));
      if (process.env.PA_STATE) for (const h of hilos) appendFileSync(path.join(process.env.PA_STATE, "eventos.jsonl"), `${JSON.stringify({ version: 1, ts: ya, tipo: "inicio", id: h.id, proyecto: h.proyecto })}\n`);
    });
    return contestar(mid, "Quedó guardado el carrito y mandé dos ayudantes a probarlo.");
  }
  if (/escena completa/.test(texto)) {
    const paso = Number(process.env.TRAMA_FALSO_ESCENA_MS ?? 650);
    // 1. Pensando (con thinking_delta).
    const uso = { input_tokens: 3, cache_creation_input_tokens: 400, cache_read_input_tokens: 61_000, output_tokens: 1 };
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { id: `${mid}a`, usage: uso } } });
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } } });
    for (const w of "Primero miro dónde se guarda hoy el carrito para no perderlo al volver.".match(/\s*\S+/g)) {
      await espera(20);
      out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: w } } });
    }
    await espera(paso);
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}a`, model: modelo, role: "assistant", content: [{ type: "thinking", thinking: "Primero miro dónde se guarda hoy el carrito para no perderlo al volver.", signature: "firma-falsa" }] } });
    // Lista de tareas inicial (0 de 3).
    const todo0 = { todos: [{ content: "Carrito guardado al volver", status: "in_progress" }, { content: "Botón de pagar arreglado", status: "pending" }, { content: "Probado en el celular sin fallas", status: "pending" }] };
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}td0`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: `td0_${n}`, name: "TodoWrite", input: todo0 }] } });
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `td0_${n}`, content: "ok" }] } });
    // 2. Leyendo carrito.ts.
    const rId = `rd_${n}`;
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}r`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: rId, name: "Read", input: { file_path: "/srv/demo-tienda/src/carrito.ts" } }] } });
    await espera(Math.round(paso * 0.4));
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: rId, content: "1\texport function abrirCarrito() {\n2\t  const carrito = []\n3\t  dibujar(carrito)\n4\t  return carrito\n5\t}" }] } });
    await espera(paso);
    // 3. Escribiendo carrito.ts en pedazos (input_json_delta).
    const eId = `ed_${n}`;
    const editInput = {
      file_path: "/srv/demo-tienda/src/carrito.ts",
      old_string: "export function abrirCarrito() {\n  const carrito = []\n  dibujar(carrito)\n  return carrito\n}",
      new_string: "export function abrirCarrito() {\n  const carrito = leerGuardado() ?? []\n  dibujar(carrito)\n  guardar(carrito)\n  return carrito\n}",
    };
    const editJson = JSON.stringify(editInput);
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { id: `${mid}e`, usage: uso } } });
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: eId, name: "Edit", input: {} } } });
    for (let i = 0; i < editJson.length; i += 28) {
      await espera(35);
      out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: editJson.slice(i, i + 28) } } });
    }
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_stop", index: 0 } });
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}e`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: eId, name: "Edit", input: editInput }] } });
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: eId, content: "ok" }] } });
    await espera(paso);
    // Avance de tareas: 2 de 3 listas.
    const todo2 = { todos: [{ content: "Carrito guardado al volver", status: "completed" }, { content: "Botón de pagar arreglado", status: "completed" }, { content: "Probado en el celular sin fallas", status: "in_progress" }] };
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}td2`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: `td2_${n}`, name: "TodoWrite", input: todo2 }] } });
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `td2_${n}`, content: "ok" }] } });
    // 4. Corriendo pruebas.
    const bId = `bs_${n}`;
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}b`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: bId, name: "Bash", input: { command: "npm test -- carrito", description: "Probar el carrito" } }] } });
    await espera(Math.round(paso * 0.4));
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: bId, content: "abre vacío la primera vez\nguarda lo que agregaste\nvuelve con lo mismo al otro día\n8 pruebas, todas bien" }] } });
    await espera(paso);
    // 5. Delegando.
    const dId = `dg_${n}`;
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}d`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: dId, name: "Agent", input: { description: "Probar en el celular", prompt: "Probar carrito en 412px" } }] } });
    await espera(paso);
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: dId, content: "Pasó en 412 px sin fallas." }] } });
    // 3 de 3 listas.
    const todo3 = { todos: [{ content: "Carrito guardado al volver", status: "completed" }, { content: "Botón de pagar arreglado", status: "completed" }, { content: "Probado en el celular sin fallas", status: "completed" }] };
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}td3`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: `td3_${n}`, name: "TodoWrite", input: todo3 }] } });
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `td3_${n}`, content: "ok" }] } });
    return contestar(mid, "La prueba en el celular pasó sin fallas. Quedó todo listo.");
  }
  if (/fallá y arreglalo/.test(texto)) {
    const paso = Number(process.env.TRAMA_FALSO_ESCENA_MS ?? 650);
    const correr = async (id, error) => {
      out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}${id}`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: `${id}_${n}`, name: "Bash", input: { command: "npm test", description: "Probar el carrito" } }] } });
      await espera(paso);
      out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `${id}_${n}`, content: error ? "1 prueba falló" : "8 pruebas, todas bien", is_error: error }] } });
    };
    await correr("f1", true);
    await espera(paso * 3);
    // Un mensaje largo y rápido: 600 tokens en algo más de un segundo.
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { id: `${mid}v`, usage: { input_tokens: 3, output_tokens: 1 } } } });
    await espera(1200);
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_delta", usage: { output_tokens: 600 } } });
    await espera(paso * 3);
    await correr("f2", false);
    await espera(paso * 4);
    return contestar(mid, "Las pruebas del carrito pasan.");
  }
  if (/dejá de fondo/.test(texto)) {
    const todo2 = { todos: [{ content: "Carrito guardado al volver", status: "completed" }, { content: "Botón de pagar arreglado", status: "completed" }, { content: "Probar en el celular", status: "in_progress" }] };
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}tf`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: `tf_${n}`, name: "TodoWrite", input: todo2 }] } });
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `tf_${n}`, content: "ok" }] } });
    const bgId = `bg_${n}`;
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}bg`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: bgId, name: "Bash", input: { command: "npm run test:celular", description: "Probando en el celular", run_in_background: true } }] } });
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: bgId, content: `Command running in background with ID: bg${n}. Output is being written to: /tmp/bg${n}.output` }] } });
    return contestar(mid, "Ya quedó el guardado y el botón de pagar. Te dejo corriendo la prueba en el celular.");
  }
  if (/preguntá al final/.test(texto)) {
    const todo3 = { todos: [{ content: "Carrito guardado al volver", status: "completed" }, { content: "Botón de pagar arreglado", status: "completed" }, { content: "Probado en el celular sin fallas", status: "completed" }] };
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}tp`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: `tp_${n}`, name: "TodoWrite", input: todo3 }] } });
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `tp_${n}`, content: "ok" }] } });
    return contestar(mid, "Quedaron las tres cosas hechas. Antes de subirlo, ¿publico los cambios del carrito ahora o preferís esperar?");
  }
  // Cada etapa queda quieta hasta que la prueba crea `TRAMA_FALSO_ETAPAS/<n>`: así se puede entrar a mitad y mirar sin carreras.
  if (/turno por etapas/.test(texto)) {
    const etapa = async (k) => {
      while (!cortado && !existsSync(path.join(process.env.TRAMA_FALSO_ETAPAS, String(k)))) await espera(100);
    };
    const usa = (k, name, input) => out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}p${k}`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: `pe${k}_${n}`, name, input }] } });
    const volvio = (k, content) => out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `pe${k}_${n}`, content }] } });
    const ev = (event) => out({ type: "stream_event", parent_tool_use_id: null, event });
    // 1. Leyó un archivo y lo piensa.
    usa(1, "Read", { file_path: "/srv/demo-tienda/src/carrito.ts" });
    await espera(150);
    volvio(1, "1\texport function abrirCarrito() {\n2\t  const carrito = []\n3\t  dibujar(carrito)\n4\t}");
    await etapa(1);
    // 2. Escribiendo un archivo, a medio llegar.
    const editar = { file_path: "/srv/demo-tienda/src/pagar.ts", old_string: "const total = 0", new_string: "const total = sumar(carrito)\nconst envio = calcularEnvio(total)\npagar(total + envio)" };
    const json = JSON.stringify(editar);
    const corte = json.indexOf("pagar(total") + 5;
    ev({ type: "message_start", message: { id: `${mid}p2`, usage: { input_tokens: 3, output_tokens: 1 } } });
    ev({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: `pe2_${n}`, name: "Edit", input: {} } });
    for (let i = 0; i < corte; i += 40) {
      await espera(150);
      ev({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: json.slice(i, Math.min(i + 40, corte)) } });
    }
    await etapa(2);
    ev({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: json.slice(corte) } });
    ev({ type: "content_block_stop", index: 0 });
    usa(2, "Edit", editar);
    volvio(2, "ok");
    // 3. Un comando que espera al reloj.
    usa(3, "Bash", { command: "sleep 30; ping -c 3 pc", description: "Medir de nuevo" });
    await etapa(3);
    volvio(3, "3 packets transmitted, 3 received");
    // 4. Mirando una imagen.
    usa(4, "Read", { file_path: process.env.TRAMA_FALSO_IMAGEN });
    await espera(150);
    volvio(4, [{ type: "image", source: { type: "base64", media_type: "image/png", data: readFileSync(process.env.TRAMA_FALSO_IMAGEN).toString("base64") } }]);
    await etapa(4);
    return contestar(mid, "Listo, medí de nuevo y quedó bien.");
  }
  if (/turno lento/.test(texto)) {
    const durMs = Number(process.env.TRAMA_FALSO_LENTO_MS ?? 8000);
    const fin = Date.now() + durMs;
    let k = 0;
    while (Date.now() < fin && !cortado) {
      const id = `tl_${n}_${++k}`;
      const esEdit = k % 2 === 1;
      if (esEdit) {
        const inp = { file_path: "/srv/demo-tienda/src/carrito.ts", old_string: `const paso = ${k - 1}`, new_string: `const paso = ${k}` };
        out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}l${k}`, model: modelo, role: "assistant", content: [{ type: "tool_use", id, name: "Edit", input: inp }] } });
      } else {
        out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}l${k}`, model: modelo, role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command: `npm test -- paso-${k}`, description: `Paso ${k}` } }] } });
      }
      await espera(Math.min(1200, Math.max(100, fin - Date.now())));
      if (cortado) break;
      out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: `paso ${k} ok` }] } });
    }
    return contestar(mid, `Terminó el turno largo (${k} pasos).`);
  }
  if (anotado !== null) return contestar(mid, `anotado: ${anotado}`);
  if (/escena pregunta/.test(texto)) {
    const paso = Number(process.env.TRAMA_FALSO_ESCENA_MS ?? 750);
    const e1 = `ep1_${n}`;
    const inp1 = { file_path: "/srv/demo-tienda/src/caja.css", old_string: ".enviar { right: 8px; }", new_string: ".enviar { right: 12px; }" };
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}e1`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: e1, name: "Edit", input: inp1 }] } });
    await espera(paso);
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: e1, content: "ok" }] } });
    const qId = `toolu_ep${n}`;
    const qInput = {
      questions: [
        {
          question: "¿Dónde va el botón de enviar?",
          header: "",
          multiSelect: false,
          options: [
            { label: "Abajo (Recommended)", description: "" },
            { label: "En la barra", description: "" },
          ],
        },
      ],
    };
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}q`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: qId, name: "AskUserQuestion", input: qInput }] } });
    herramientaEnVuelo = true;
    const r = await pedir("AskUserQuestion", qInput, qId);
    herramientaEnVuelo = false;
    const answers = r?.behavior === "allow" ? r.updatedInput?.answers : null;
    if (!answers) {
      out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: qId, is_error: true, content: r?.message ?? "cortado" }] } });
      return contestar(mid, `sin respuesta: ${r?.message ?? "cortado"}`);
    }
    const dicho = Object.entries(answers).map(([q, a]) => `"${q}"="${a}"`).join(", ");
    const content = `The user answered: ${dicho}. Read the answers carefully — they may request clarification, changes, or that you not proceed — and follow what they actually say.`;
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: qId, content }] }, tool_use_result: { ...r.updatedInput } });
    const elegida = Object.values(answers)[0] ?? "";
    const e2 = `ep2_${n}`;
    const inp2 = { file_path: "/srv/demo-tienda/src/caja.css", old_string: ".enviar { right: 12px; }", new_string: `.enviar { /* ${elegida} */ right: 12px; }` };
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}e2`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: e2, name: "Edit", input: inp2 }] } });
    await espera(paso);
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: e2, content: "ok" }] } });
    return contestar(mid, `Listo, quedó el botón: ${elegida}.`);
  }
  if (/preguntame|tres preguntas|una pregunta sola/.test(texto)) {
    const una = (question, header, ...ops) => ({ question, header, multiSelect: false, options: ops.map((label) => ({ label, description: "" })) });
    const input = /una pregunta sola/.test(texto) ? { questions: [una("¿De qué color va el botón de pagar?", "Color", "Azul", "Negro")] } : /tres preguntas/.test(texto) ? { questions: [una("¿Qué base usamos?", "Base", "Postgres", "SQLite"), una("¿Lo publico hoy?", "Salida", "Publicar ya", "Esperar al lunes"), una("¿Qué idioma va primero?", "Idioma", "Español", "Inglés")] } : {
      questions: [
        { question: "¿Qué color?", header: "Color", multiSelect: false, options: [{ label: "Rojo", description: "El rojo" }, { label: "Azul", description: "El azul" }] },
        { question: "¿Qué frutas?", header: "Frutas", multiSelect: true, options: [{ label: "Manzana", description: "" }, { label: "Pera", description: "" }, { label: "Ciruela", description: "" }] },
      ],
    };
    const id = `toolu_q${n}`;
    if (/en un rato/.test(texto)) await new Promise((r) => setTimeout(r, 4000));
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}q`, model: modelo, role: "assistant", content: [{ type: "tool_use", id, name: "AskUserQuestion", input }] } });
    herramientaEnVuelo = true;
    const r = await pedir("AskUserQuestion", input, id);
    herramientaEnVuelo = false;
    const answers = r?.behavior === "allow" ? r.updatedInput?.answers : null;
    if (!answers) {
      out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: true, content: r?.message ?? "cortado" }] } });
      // Lo que llegó mientras esperaba entra con el resultado de la herramienta, en el mismo turno.
      const llego = absorbidos.splice(0);
      for (const a of llego) anotar({ type: "attachment", attachment: { type: "queued_command", commandMode: "prompt", prompt: a } });
      for (const a of llego) out({ type: "user", isReplay: true, parent_tool_use_id: null, message: { role: "user", content: [{ type: "text", text: a }] } });
      if (llego.length) {
        const dijo = (await Promise.all(llego.map(contestarNota))).filter((x) => x !== null);
        return contestar(mid, dijo.length ? `anotado: ${dijo.join(" + ")}` : `seguí con: ${llego.map((a) => a.replace(NOTA, "")).join(" + ")}`);
      }
      return contestar(mid, `sin respuesta: ${r?.message ?? "cortado"}`);
    }
    const dicho = Object.entries(answers).map(([q, a]) => `"${q}"="${a}"`).join(", ");
    const content = `The user answered: ${dicho}. Read the answers carefully — they may request clarification, changes, or that you not proceed — and follow what they actually say.`;
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] }, tool_use_result: { ...r.updatedInput } });
    return contestar(mid, `respuestas: ${JSON.stringify(answers)}`);
  }
  if (modo === "plan") {
    const plan = `# Plan falso\n\n1. Leer: ${texto}\n2. Hacerlo.`;
    const input = { plan, planFilePath: "/tmp/plan-falso.md" };
    out({
      type: "assistant",
      parent_tool_use_id: null,
      message: { id: `${mid}p`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: `toolu_p${n}`, name: "ExitPlanMode", input }] },
    });
    const r = await pedir("ExitPlanMode", input, `toolu_p${n}`);
    if (r?.behavior === "allow") {
      // Como el real: vuelve al modo de antes sólo si sigue en plan (la app pudo pedir bypass antes).
      if (modo === "plan") ponerModo(antesDelPlan);
      return contestar(mid, `plan aprobado: ${texto}`);
    }
    return contestar(mid, `sigo planeando: ${r?.message ?? "cortado"}`);
  }
  if (/muchos pasos/.test(texto)) {
    const total = Number(process.env.TRAMA_FALSO_PASOS ?? 6);
    for (let k = 1; k <= total && !cortado; k++) {
      const id = `tp${n}_${k}`;
      const input = { command: `echo paso ${k}`, description: `Paso ${k} de ${total}` };
      out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}s${k}`, model: modelo, role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input }] } });
      await espera(Number(process.env.TRAMA_FALSO_PASO_MS ?? 300));
      out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: `paso ${k}` }] } });
    }
  }
  // "comando largo": un Bash con un comando de más de 200 caracteres (el pliegue de la tarjeta), corriendo un rato.
  if (/comando largo/.test(texto)) {
    const id = `tl${n}`;
    const command = `cd ~/trama/app && ${"npm run prueba -- actividad --verbose --sin-cache "}${"--tope 120 ".repeat(18)}&& echo listo-${n}`;
    const input = { command, description: "Prueba larga de la tarjeta" };
    out({ type: "assistant", parent_tool_use_id: null, message: { id: `${mid}l`, model: modelo, role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input }] } });
    herramientaEnVuelo = true;
    await espera(Number(process.env.TRAMA_FALSO_LARGO_MS ?? 4000));
    herramientaEnVuelo = false;
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "listo" }] } });
    for (const a of absorbidos) out({ type: "user", isReplay: true, parent_tool_use_id: null, message: { role: "user", content: [{ type: "text", text: a }] } });
    if (absorbidos.length) return contestar(mid, `eco: ${[texto, ...absorbidos.splice(0)].join(" + ")}`);
  }
  if (/herramienta/.test(texto)) {
    const razon = process.env.TRAMA_FALSO_RAZON;
    if (modo === "default" || razon) {
      const r = await pedir("Bash", { command: "ls -la ~", description: "List home" }, "t1", razon);
      if (r?.behavior !== "allow") return contestar(mid, `negado: ${r?.message ?? "cortado"}`);
    }
    out({
      type: "assistant",
      parent_tool_use_id: null,
      message: { id: `${mid}t`, model: modelo, role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls -la ~" } }] },
    });
    out({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] } });
  }
  // El analista de Ramas (B22): por cada "- id: X" del brief, un veredicto (rotan) en un bloque json.
  const ids = [...texto.matchAll(/^- id: (\S+)$/gm)].map((m) => m[1]);
  if (ids.length) {
    const vs = ["integrar", "retomar", "descartar", "revisar"];
    const juicios = ids.map((id, i) => ({ id, veredicto: vs[i % vs.length], motivo: `motivo falso ${i + 1}` }));
    return contestar(mid, `Miré ${ids.length} ramas.\n\n\`\`\`json\n${JSON.stringify(juicios)}\n\`\`\``);
  }
  return contestar(mid, `eco: ${texto}`);
}

const rl = createInterface({ input: process.stdin });
rl.on("line", (l) => {
  let o;
  try {
    o = JSON.parse(l);
  } catch {
    return;
  }
  if (o.type === "control_request") {
    const q = o.request ?? {};
    let r = {};
    if (q.subtype === "interrupt") {
      cortado = true;
      for (const [id, f] of pendientes) {
        out({ type: "control_cancel_request", request_id: id });
        f(null);
      }
      pendientes.clear();
    }
    if (q.subtype === "initialize")
      r = { commands: COMANDOS, current_permission_mode: modo, output_style: estilo, available_output_styles: ["default", "Explanatory", "Learning", "Concise"] };
    // `/output-style`, como /config: el real lo guarda en settings.local.json; el falso, en $HILOS_STATE (y lo anota).
    if (q.subtype === "update_settings") {
      if (typeof q.settings?.outputStyle === "string") {
        estilo = q.settings.outputStyle;
        if (archivoEstilo) writeFileSync(archivoEstilo, estilo + "\n");
      }
      if (process.env.TRAMA_FALSO_LOG) appendFileSync(process.env.TRAMA_FALSO_LOG, JSON.stringify({ control: q.subtype, source: q.source, settings: q.settings }) + "\n");
    }
    if (q.subtype === "get_settings") {
      const vigor = ultracodePedido && process.env.TRAMA_FALSO_ULTRACODE !== "no";
      r = { applied: { model: modelo, effort: esfuerzoVivo, ultracode: vigor, ultracodeRequested: ultracodePedido, ultracodeAvailable: process.env.TRAMA_FALSO_ULTRACODE !== "no" } };
    }
    if (q.subtype === "set_model" || q.subtype === "apply_flag_settings") {
      if (q.subtype === "set_model") modelo = q.model ?? "claude-opus-5-5";
      if (q.subtype === "apply_flag_settings") {
        if (typeof q.settings?.effortLevel === "string") {
          esfuerzoVivo = q.settings.effortLevel;
          ultracodePedido = false;
        }
        if (typeof q.settings?.ultracode === "boolean") ultracodePedido = q.settings.ultracode;
      }
      if (process.env.TRAMA_FALSO_LOG)
        appendFileSync(process.env.TRAMA_FALSO_LOG, JSON.stringify({ control: q.subtype, model: q.model, settings: q.settings }) + "\n");
    }
    if (q.subtype === "set_permission_mode") {
      ponerModo(q.mode);
      r = { mode: modo };
    }
    // Como el real desde 2.1.300: utilization de 0 a 100 y resets_at en ISO 8601.
    if (q.subtype === "get_usage") {
      const oficial = process.env.TRAMA_FALSO_USO_OFICIAL ?? process.env.TRAMA_FALSO_USO ?? "12,34";
      if (process.env.TRAMA_FALSO_LOG) appendFileSync(process.env.TRAMA_FALSO_LOG, JSON.stringify({ control: q.subtype }) + "\n");
      if (oficial === "no") {
        out({ type: "control_response", response: { subtype: "error", request_id: o.request_id, error: "Unsupported control request subtype: get_usage" } });
        return;
      }
      const [h, sem] = oficial.split(",").map(Number);
      const ya = Date.now();
      const ventana = (u, s) => ({ utilization: u, resets_at: new Date(ya + s * 1000).toISOString() });
      r = { rate_limits: { five_hour: ventana(h, 3 * 3600 + 20 * 60), seven_day: ventana(sem, 4 * 86400) } };
    }
    out({ type: "control_response", response: { subtype: "success", request_id: o.request_id, response: r } });
  } else if (o.type === "control_response") {
    const id = o.response?.request_id;
    const f = pendientes.get(id);
    if (f) {
      pendientes.delete(id);
      f(o.response?.response ?? null);
    }
  } else if (o.type === "user") {
    const c = o.message?.content;
    // Con imágenes (B26), `content` viene en bloques: el texto y "[N imágenes]" para el eco.
    const bs = Array.isArray(c) ? c : [];
    const n = bs.filter((b) => b?.type === "image").length;
    const texto =
      typeof c === "string"
        ? c
        : [n ? `[${n} ${n === 1 ? "imagen" : "imágenes"}]` : "", ...bs.filter((b) => b?.type === "text").map((b) => b.text)].filter(Boolean).join(" ");
    if (process.env.TRAMA_FALSO_DICHO) appendFileSync(process.env.TRAMA_FALSO_DICHO, JSON.stringify({ sid, texto }) + "\n");
    if (replay && herramientaEnVuelo) absorbidos.push(texto);
    else if (replay && compactando) {
      if (juntos) return void juntos.push({ c, texto, uuid: o.uuid });
      juntos = [{ c, texto, uuid: o.uuid }];
      enTurnos++;
      cola = cola.then(async () => {
        const lote = juntos;
        juntos = null;
        const eco = (content, uuid) => out({ type: "user", isReplay: true, parent_tool_use_id: null, ...(uuid ? { uuid } : {}), message: { role: "user", content } });
        for (const m of lote.slice(0, -1)) if (m.uuid) eco([{ type: "text", text: m.texto }], m.uuid);
        const junto = lote.every((m) => typeof m.c === "string") ? lote.map((m) => m.c).join("\n") : lote.flatMap((m) => (typeof m.c === "string" ? [{ type: "text", text: m.c }] : m.c));
        const todo = lote.map((m) => m.texto).join("\n");
        eco([{ type: "text", text: todo }], lote.at(-1).uuid);
        anotar({ type: "user", message: { role: "user", content: junto } });
        await turno(todo);
        enTurnos--;
      });
    } else {
      // Como el CLI real: con --replay-user-messages también el que llegó a mitad de un turno y corre como el siguiente se devuelve
      // (`isReplay`), si no la app lo dejaría marcado "en cola" para siempre.
      const aMitad = enTurnos > 0;
      enTurnos++;
      cola = cola.then(async () => {
        if (replay && aMitad) out({ type: "user", isReplay: true, parent_tool_use_id: null, message: { role: "user", content: [{ type: "text", text: texto }] } });
        // Como el real, el transcript guarda los bloques enteros (las imágenes también), no el resumen del eco.
        anotar({ type: "user", message: { role: "user", content: c } });
        await turno(texto);
        enTurnos--;
      });
    }
  }
});
rl.on("close", () => void cola.then(() => process.exit(0)));
