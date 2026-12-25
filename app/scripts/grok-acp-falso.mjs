// El `grok agent stdio` (ACP) de mentira: lo abre grok-falso.mjs. Nunca toca la red ni una cuenta. Qué hace lo dice el mensaje, línea por línea:
//   «correr: <comando>», «escribir: <archivo>», «leer: <archivo>» piden (o no) permiso y siguen según la respuesta; «rara» pide permiso para algo
//   que nadie conoce; «despacio» espera el `session/cancel`; «me niego», «sin cupo», «sin sesión» y «morite» terminan mal. Lo demás se repite.
// Las sesiones quedan en $GROK_HOME/sesiones-falsas; con GROK_FALSO_LOG anota cada pedido, para que la prueba mire qué se mandó.
// GROK_FALSO=sin-retomar: no sabe `session/resume`, sólo `session/load`, que reenvía la historia.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const modo = process.env.GROK_FALSO ?? "bien";
const casa = path.join(process.env.GROK_HOME ?? "/nada", "sesiones-falsas");
const log = (o) => process.env.GROK_FALSO_LOG && appendFileSync(process.env.GROK_FALSO_LOG, `${JSON.stringify({ acp: true, pid: process.pid, ...o })}\n`);
const enviar = (o) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...o })}\n`);
const archivo = (s) => path.join(casa, `${s}.json`);
const opciones = () => [
  { id: "model", type: "select", currentValue: modelo, options: [] },
  { id: "reasoning_effort", type: "select", currentValue: esfuerzo, options: [] },
];
let modelo = args[args.indexOf("-m") + 1];
let esfuerzo = "medium";
let sesion = null;
let turnos = [];
let cancelar = null;
let cancelado = false;
let n = 0;
const esperan = new Map();

const avisar = (update) => enviar({ method: "session/update", params: { sessionId: sesion, update } });
const decir = (text, tipo = "agent_message_chunk") => avisar({ sessionUpdate: tipo, content: { type: "text", text } });

/** Una herramienta entera: la anuncia, pide permiso si hace falta y, si le dicen que sí, la «hace». */
async function herramienta(nombre, kind, rawInput, hacer, pide = true) {
  const toolCallId = `call_${process.pid}_${++n}`;
  const toolCall = { toolCallId, title: nombre, kind, rawInput, _meta: { "x.ai/tool": { name: nombre } } };
  avisar({ sessionUpdate: "tool_call", status: "pending", ...toolCall });
  let elegida = "allow-once";
  if (pide) {
    const id = `permiso-${n}`;
    const options = [
      { optionId: "allow-always", name: "Always", kind: "allow_always" },
      { optionId: "allow-once", name: "Yes", kind: "allow_once" },
      { optionId: "reject-once", name: "No", kind: "reject_once" },
    ];
    const r = await new Promise((ok) => {
      esperan.set(id, ok);
      enviar({ id, method: "session/request_permission", params: { sessionId: sesion, toolCall, options } });
    });
    elegida = r?.outcome?.outcome === "selected" ? r.outcome.optionId : "cancelada";
    log({ permiso: nombre, elegida });
  }
  const si = elegida.startsWith("allow");
  avisar({ sessionUpdate: "tool_call_update", toolCallId, status: si ? "completed" : "failed", content: [{ type: "content", content: { type: "text", text: si ? hacer() : "The user rejected this tool call." } }] });
  return elegida;
}

async function turno(id, params) {
  cancelado = false;
  const texto = params.prompt.filter((b) => b.type === "text").map((b) => b.text).join("\n");
  const imagenes = params.prompt.filter((b) => b.type === "image").length;
  // Sólo se obedece lo último que se dijo: lo de antes es el prefacio, que también viaja.
  const dicho = texto.split("\n").slice(-3).join("\n");
  const pide = (re) => re.exec(dicho)?.[1]?.trim();
  const mal = (code, message, data) => enviar({ id, error: { code, message, ...(data ? { data } : {}) } });
  if (/morite/.test(dicho)) {
    process.stderr.write("panic: me muero\n");
    process.exit(3);
  }
  if (/sin cupo/.test(dicho)) return mal(-32603, "Internal error", "You have hit your usage limit (429 rate_limit_exceeded)");
  if (/sin sesión/.test(dicho)) return mal(-32000, "Authentication required", "auth_required");
  decir("pienso", "agent_thought_chunk");
  if (/me niego/.test(dicho)) return enviar({ id, result: { stopReason: "refusal" } });
  if (/despacio/.test(dicho)) {
    decir("arranco despacio");
    await new Promise((ok) => (cancelar = ok));
    return enviar({ id, result: { stopReason: "cancelled" } });
  }
  const hechos = [];
  const comando = pide(/correr: (.+)/);
  const escribir = pide(/escribir: (.+)/);
  const leer = pide(/leer: (.+)/);
  if (comando) hechos.push(await herramienta("run_terminal_cmd", "execute", { command: comando }, () => `corrí ${comando}`));
  if (escribir)
    hechos.push(
      await herramienta("write", "edit", { file_path: escribir, content: "hola\n" }, () => {
        writeFileSync(path.resolve(params.cwd ?? process.cwd(), escribir), "hola\n");
        return "listo";
      }),
    );
  if (leer) hechos.push(await herramienta("read_file", "read", { target_file: leer }, () => "contenido", false));
  if (/rara/.test(dicho)) hechos.push(await herramienta("teletransportar", "other", { destino: "luna" }, () => "llegué"));
  if (cancelado) return enviar({ id, result: { stopReason: "cancelled" } });
  turnos.push(dicho);
  writeFileSync(archivo(sesion), JSON.stringify(turnos));
  avisar({ sessionUpdate: "usage_update", used: 1000 * turnos.length, size: 256000 });
  decir(`eco: ${dicho.split("\n").at(-1)} (turno ${turnos.length})${imagenes ? ` con ${imagenes} imagen` : ""}${hechos.length ? ` [${hechos.join(",")}]` : ""}`);
  enviar({ id, result: { stopReason: "end_turn" } });
}

function abrir(id, sessionId, historia) {
  if (!existsSync(archivo(sessionId))) return enviar({ id, error: { code: -32002, message: `Session not found: ${sessionId}` } });
  sesion = sessionId;
  turnos = JSON.parse(readFileSync(archivo(sessionId), "utf8"));
  if (historia) for (const t of turnos) decir(`VIEJO ${t}`);
  enviar({ id, result: { configOptions: opciones() } });
}

log({ args, clave: process.env.XAI_API_KEY ?? null, cwd: process.cwd(), subagentes: process.env.GROK_SUBAGENTS ?? null });
createInterface({ input: process.stdin }).on("close", () => process.exit(0)).on("line", (l) => {
  const m = JSON.parse(l);
  if (!m.method) {
    esperan.get(m.id)?.(m.result);
    return void esperan.delete(m.id);
  }
  log({ metodo: m.method, params: m.params });
  if (m.method === "session/cancel") {
    cancelado = true;
    cancelar?.();
    for (const f of esperan.values()) f({ outcome: { outcome: "cancelled" } });
    return esperan.clear();
  }
  switch (m.method) {
    case "initialize":
      return enviar({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: modo === "sin-retomar" ? {} : { resume: {} }, promptCapabilities: { image: true } } } });
    case "session/new":
      if (modo === "sin-sesion") return enviar({ id: m.id, error: { code: -32000, message: "Authentication required" } });
      mkdirSync(casa, { recursive: true });
      sesion = `grok-${process.pid}`;
      turnos = [];
      writeFileSync(archivo(sesion), "[]");
      return enviar({ id: m.id, result: { sessionId: sesion, configOptions: opciones() } });
    case "session/resume":
      return abrir(m.id, m.params.sessionId, false);
    case "session/load":
      return abrir(m.id, m.params.sessionId, true);
    case "session/set_config_option":
      if (m.params.configId === "model") modelo = m.params.value?.value;
      else esfuerzo = m.params.value?.value;
      return enviar({ id: m.id, result: { configOptions: opciones() } });
    case "session/prompt":
      return void turno(m.id, m.params);
    default:
      return enviar({ id: m.id, error: { code: -32601, message: `falso: ${m.method}` } });
  }
});
