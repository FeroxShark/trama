#!/usr/bin/env node
// `claude` falso para las grabaciones de la portada: respuestas con guion, sin red. Deriva de scripts/claude-falso.mjs.
// Todo lo que dice está inventado, en el idioma de PORTADA_IDIOMA (textos.json). Lo instala `sandbox.sh` como `claude` dentro de la caja; nunca corre fuera de ella.
import { appendFileSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { execSync, spawn } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const val = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
if (args[0] === "auth") { console.log(JSON.stringify({ loggedIn: true, email: "dev@example.com" })); process.exit(0); }
if (args[0] === "--version") { console.log("2.1.340 (Claude Code)"); process.exit(0); }
const sid = val("--session-id") ?? val("--resume") ?? "00000000-0000-4000-8000-000000000000";
const model = val("--model") ?? "sonnet";
// El modo que pidió Trama (nunca bypass en la demo: el ícono saldría rojo).
const modo = args.includes("--dangerously-skip-permissions") ? "bypassPermissions" : (val("--permission-mode") ?? "default");
const full = () => (model.startsWith("claude-") ? model : model === "opus" ? "claude-opus-5-5" : "claude-sonnet-5-6");
const dir = path.join(process.env.HOME, ".claude", "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-"));
mkdirSync(dir, { recursive: true });
const file = path.join(dir, `${sid}.jsonl`);
let n = 0, parent = null;
const write = (o) => {
  const uuid = `${sid.slice(0, 8)}-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  appendFileSync(file, JSON.stringify({ ...o, uuid, parentUuid: parent, sessionId: sid, cwd: process.cwd(), timestamp: new Date().toISOString(), isSidechain: false }) + "\n");
  parent = uuid;
};
const sleep = (t) => new Promise((r) => setTimeout(r, t));
const T = JSON.parse(readFileSync("/opt/portada/textos.json", "utf8"))[process.env.PORTADA_IDIOMA || "en"];
const usageOf = (k) => ({ input_tokens: 3, cache_creation_input_tokens: 400, cache_read_input_tokens: k * 1000 - 403, output_tokens: 200 });

const CODIGO = ['import { Router } from "express";', 'import { invoices } from "../db";', "", "export const router = Router();", "",
  'router.get("/invoices", async (req, res) => {', "  res.json(await invoices.list(req.account));", "});", "",
  'router.post("/invoices", async (req, res) => {', "  const created = await invoices.create(req.account, req.body);", "  res.status(201).json(created);", "});"];
const ANTES = 'import { Router } from "express";\n\nexport const router = Router();';
const DESPUES = `import { Router } from "express";
import { rateLimit } from "../middleware/rate-limit";

${T.comentario}
const limit = rateLimit({
  perKey: (req) => req.header("x-api-key"),
  capacity: 100,
  refillMs: 60_000,
});

export const router = Router();
router.use("/invoices", limit);`;
const PRUEBAS = "> billing-api@1.0.0 test\n> vitest run\n\n ✓ test/invoices.test.ts (8)\n ✓ test/rate-limit.test.ts (6)\n\n Test Files  2 passed (2)\n      Tests  14 passed (14)";
const leido = () => CODIGO.map((l, i) => `${String(i + 1).padStart(6)}\t${l}`).join("\n");

// ---- worker sin cabeza (-p <tarea> --output-format json)
if (args.includes("-p") && val("--output-format") === "json") {
  const tarea = val("-p") ?? "";
  write({ type: "user", message: { role: "user", content: tarea.split("\n")[0] } });
  let k = 0;
  const texto = (t) => write({ type: "assistant", message: { id: `m${n}`, model: full(), role: "assistant", content: [{ type: "text", text: t }], usage: usageOf(38) } });
  const tool = async (name, input, ms, salida = "ok") => {
    const id = `t_${sid.slice(0, 8)}_${++k}`;
    write({ type: "assistant", message: { id: `m${n}`, model: full(), role: "assistant", content: [{ type: "tool_use", id, name, input }], usage: usageOf(38 + k) } });
    await sleep(ms);
    write({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: salida }] } });
  };
  const done = (result) => {
    writeFileSync(`notes-${sid.slice(0, 8)}.md`, tarea.split("\n")[0] + "\n"); execSync("git add -- notes-*.md && git commit -qm update");
    console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result, session_id: sid, num_turns: 9, duration_ms: 64000, total_cost_usd: 0, usage: usageOf(41) })); process.exit(0);
  };
  const informe = (decision = "nada") => `RESULTADO: ${decision === "nada" ? T.listoWorker : T.resultadoWorker}\nARCHIVOS: src/index.ts\nVERIFICACION: npm test\n14 passing\nDECISION: ${decision}\nSIGUE: nada`;
  const es = (lista) => lista.findIndex((x) => tarea.includes(x));
  const leer = (f) => ["Read", { file_path: path.join(process.cwd(), f) }];
  const editar = (f) => ["Edit", { file_path: path.join(process.cwd(), f), old_string: ANTES, new_string: DESPUES }];
  const correr = (c) => ["Bash", { command: c, description: T.nombreTests }];
  // Las del recorrido: cortas, vuelven antes de que el líder pregunte.
  if (es(T.tareas) >= 0) {
    const i = es(T.tareas);
    await tool(...leer("src/routes/invoices.ts"), 900 + i * 500, leido());
    await tool(...correr("npm test"), 900 + i * 600, PRUEBAS);
    done(informe());
  }
  // La del equipo que corre Claude: busca y lee, sin terminar. Las otras dos las corren codex y agy (motores-demo.mjs).
  else if (es(T.equipoTareas) >= 0) {
    const buscar = (pattern) => ["Grep", { pattern, path: path.join(process.cwd(), "src") }];
    const vuelta = [[...buscar("chargeCard"), 2400], [...leer("src/checkout.ts"), 2600, leido()], [...buscar("idempotencyKey"), 2200], [...leer("src/routes/invoices.ts"), 2000, leido()]];
    for (let j = 0; ; j++) await tool(...vuelta[j % vuelta.length]);
  }
  else if (/pricing|precios/i.test(tarea.split("\n")[0])) { await sleep(2000); done(informe(T.decisionWorker)); }
  else if (tarea.includes(T.upgrade)) { await sleep(1200); process.stderr.write("Error: build failed: incompatible peer dependency\n"); process.exit(1); }
  else { await tool(...leer("src/index.ts"), 1500, leido()); for (;;) { await tool(...editar("src/index.ts"), 4000); await tool(...correr("npm test"), 3000, PRUEBAS); } }
}

// ---- líder (stream-json)
const out = (o) => process.stdout.write(JSON.stringify({ ...o, session_id: sid }) + "\n");
const ev = (event) => out({ type: "stream_event", parent_tool_use_id: null, event });
let ctx = 24, msgs = 0, tools = 0, started = false;
const esperas = new Map();

function mensaje() {
  const id = `msg_${sid.slice(0, 4)}_${++msgs}`;
  ev({ type: "message_start", message: { id, usage: usageOf(ctx) } });
  return id;
}
function entero(id, block) {
  const m = { id, model: full(), role: "assistant", content: [block], usage: usageOf(ctx) };
  out({ type: "assistant", parent_tool_use_id: null, message: m });
  write({ type: "assistant", message: m });
}
async function pensar(texto, ms) {
  const id = mensaje();
  ev({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } });
  const partes = texto.match(/\s*\S+\s*/g);
  for (const p of partes) { await sleep(ms / partes.length); ev({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: p } }); }
  ev({ type: "content_block_stop", index: 0 });
  entero(id, { type: "thinking", thinking: texto, signature: "x" });
}
/** Una herramienta: la entrada llega de a poco durante `escribe` ms (así se ve escribir), corre `corre` ms y contesta `salida`. */
async function herramienta(name, input, { escribe = 150, corre = 800, salida = "ok", antes } = {}) {
  const id = mensaje(), tid = `toolu_${sid.slice(0, 4)}_${++tools}`;
  ev({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: tid, name, input: {} } });
  const json = JSON.stringify(input), pasos = Math.max(1, Math.round(escribe / 90));
  const largo = Math.ceil(json.length / pasos);
  for (let i = 0; i < json.length; i += largo) { await sleep(escribe / pasos); ev({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: json.slice(i, i + largo) } }); }
  ev({ type: "content_block_stop", index: 0 });
  entero(id, { type: "tool_use", id: tid, name, input });
  await antes?.(tid);
  await sleep(corre);
  const r = { role: "user", content: [{ type: "tool_result", tool_use_id: tid, content: salida }] };
  out({ type: "user", parent_tool_use_id: null, message: r });
  write({ type: "user", message: r });
}
async function decir(texto, delay = 45) {
  const id = mensaje();
  ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  for (const t of texto.match(/\s*\S+\s*/g)) { await sleep(delay); ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } }); }
  ev({ type: "content_block_stop", index: 0 });
  entero(id, { type: "text", text: texto });
}
const fin = (texto = "") => out({ type: "result", subtype: "success", is_error: false, result: texto, usage: usageOf(ctx), modelUsage: { [full()]: { inputTokens: 3, outputTokens: 200, contextWindow: 200000 } } });
const leer = (f, o) => herramienta("Read", { file_path: path.join(process.cwd(), f) }, { salida: leido(), ...o });
const editar = (f, o) => herramienta("Edit", { file_path: path.join(process.cwd(), f), old_string: ANTES, new_string: DESPUES }, o);
const probar = (o) => herramienta("Bash", { command: "npm test", description: T.nombreTests }, { salida: PRUEBAS, ...o });
/** `pa` de verdad: el worker queda como de este chat. */
function repartir(tarea, corre, modelo = "sonnet") {
  const proj = path.basename(process.cwd());
  return herramienta("Bash", { command: `pa ${proj} -m ${modelo} "${tarea}"`, description: tarea }, {
    corre, escribe: 250,
    antes: () => spawn("/opt/bin/pa", [proj, "--tipo", "codigo-acotado", "-m", modelo, tarea], { env: { ...process.env, PA_JEFE_ID: sid, PA_JEFE: "lead", PA_RAM_WORKER_MB: "64", PA_RAM_RESERVA_MB: "0", PA_TOPE_VIVOS: "0" }, detached: true, stdio: ["ignore", "ignore", openSync(`/out/pa-lider-${sid.slice(0, 4)}-${tools}.log`, "w")] }).unref(),
  });
}
async function preguntar(question, header, opciones) {
  const id = mensaje(), tid = `toolu_${sid.slice(0, 4)}_${++tools}`, rid = `req_${tid}`;
  const input = { questions: [{ question, header, multiSelect: false, options: opciones.map(([label, description]) => ({ label, description })) }] };
  ev({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: tid, name: "AskUserQuestion", input: {} } });
  ev({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } });
  ev({ type: "content_block_stop", index: 0 });
  entero(id, { type: "tool_use", id: tid, name: "AskUserQuestion", input });
  const contestada = new Promise((r) => esperas.set(rid, r));
  out({ type: "control_request", request_id: rid, request: { subtype: "can_use_tool", tool_name: "AskUserQuestion", input, tool_use_id: tid } });
  // La respuesta elegida, como la devuelve Claude Code: así la tarjeta muestra lo que se eligió.
  const a = (await contestada).response?.updatedInput?.answers ?? {};
  const dicho = Object.entries(a).map(([q, v]) => `"${q}"="${v}"`).join(", ");
  const r = { role: "user", content: [{ type: "tool_result", tool_use_id: tid, content: `Your questions have been answered: ${dicho}. You can now continue with the user's answers in mind.` }] };
  out({ type: "user", parent_tool_use_id: null, message: r });
  write({ type: "user", message: r });
}

async function turn(text) {
  if (!started) { started = true; out({ type: "system", subtype: "init", cwd: process.cwd(), model: full(), permissionMode: modo, output_style: "default", slash_commands: ["compact"] }); }
  write({ type: "user", message: { role: "user", content: text } });
  out({ type: "system", subtype: "status", status: "requesting" });
  const now = Math.floor(Date.now() / 1000);
  out({ type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: now + 9000, rateLimitType: "five_hour", unifiedWindows: { five_hour: { utilization: 0.18, resetsAt: now + 9000 }, seven_day: { utilization: 0.31, resetsAt: now + 300000 } } } });
  if (text === T.previo) { await decir(T.previoResp, 1); return fin(T.previoResp); }
  // El recorrido entero: pensar, leer, escribir, correr, repartir, preguntar, terminar.
  if (text === T.titulo) {
    ctx = 38;
    await sleep(500);
    await pensar(T.pensar, 2300);
    await leer("src/routes/invoices.ts", { corre: 1700 });
    await editar("src/routes/invoices.ts", { escribe: 2300, corre: 600 });
    await probar({ corre: 1700 });
    for (const [i, t] of T.tareas.entries()) await repartir(t, i < T.tareas.length - 1 ? 450 : 2600);
    await preguntar(T.pregunta, T.cabecera, T.opciones);
    await sleep(500);
    await decir(T.final, 40);
    return fin(T.final);
  }
  // Los estados del logo, uno tras otro (después se compacta con /compact).
  if (text === T.logosPedido) {
    ctx = 146;
    await pensar(T.piensaLargo, 1900);
    await leer("src/routes/invoices.ts", { corre: 1400 });
    await editar("src/routes/invoices.ts", { escribe: 1700, corre: 300 });
    await probar({ corre: 1500 });
    out({ type: "system", subtype: "status", status: "compacting" });
    await sleep(2600);
    out({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: ctx * 1000, post_tokens: 23000 } });
    write({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "auto", preTokens: ctx * 1000, postTokens: 23000 } });
    ctx = 23;
    await sleep(2500);
    await decir(T.falta, 20);
    return fin(T.falta);
  }
  if (text === T.equipoPedido) {
    ctx = 41;
    await pensar(T.piensaLargo, 1200);
    // Uno de cada empresa: busca Claude, escribe Gemini (agy) y prueba ChatGPT (codex).
    const quien = ["sonnet", "agy:gemini-3.6-flash-high", "codex:gpt-6.2-sol-medium"];
    for (const [i, t] of T.equipoTareas.entries()) await repartir(t, 250, quien[i]);
    await herramienta("Bash", { command: "pa --esperar", description: T.esperarEquipo }, { corre: 600000 });
    return fin();
  }
  if (text === T.pedidoPregunta) {
    ctx = 57;
    await pensar(T.piensaLargo, 1800);
    await preguntar(T.preguntaPago, T.cabeceraPago, T.opcionesPago);
    await sleep(2500);
    await decir(T.pagoFin, 60);
    return fin(T.pagoFin);
  }
  if (text === T.otroTitulo) { ctx = 52; await decir(T.pricing, 1); return fin(T.pricing); }
  if (text === T.tercerTitulo) { ctx = 67; await decir(T.offline, 1); await herramienta("Bash", { command: "npm run e2e", description: T.e2e }, { corre: 600000 }); return fin(); }
  fin();   // avisos de la app (volvió un worker): sin contestar nada
}

let chain = Promise.resolve();
createInterface({ input: process.stdin }).on("line", (l) => {
  let o;
  try { o = JSON.parse(l); } catch { return; }
  if (o.type === "control_request") {
    const q = o.request ?? {};
    let r = {};
    if (q.subtype === "initialize") r = { commands: [{ name: "compact", description: "Compact", argumentHint: "" }], current_permission_mode: modo, output_style: "default", available_output_styles: ["default"] };
    if (q.subtype === "set_permission_mode") r = { mode: q.mode };
    if (q.subtype === "get_usage") r = { rate_limits: { five_hour: { utilization: 18, resets_at: new Date(Date.now() + 9e6).toISOString() }, seven_day: { utilization: 31, resets_at: new Date(Date.now() + 3e8).toISOString() } } };
    out({ type: "control_response", response: { subtype: "success", request_id: o.request_id, response: r } });
  } else if (o.type === "control_response") {
    esperas.get(o.response?.request_id)?.(o.response);
  } else if (o.type === "user") {
    const c = o.message?.content;
    const text = typeof c === "string" ? c : (c ?? []).filter((b) => b.type === "text").map((b) => b.text).join(" ");
    chain = chain.then(() => turn(text.trim()));
  }
}).on("close", () => process.exit(0));
