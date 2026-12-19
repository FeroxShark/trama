#!/usr/bin/env node
// `claude` falso para la portada (hero.png y flujo.gif): respuestas con guion, sin red. Deriva de scripts/claude-falso.mjs.
// Todo lo que dice está inventado. Lo instala `sandbox.sh` como `claude` dentro de la caja; nunca corre fuera de ella.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const val = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
if (args[0] === "auth") { console.log(JSON.stringify({ loggedIn: true, email: "dev@example.com" })); process.exit(0); }
if (args[0] === "--version") { console.log("2.1.340 (Claude Code)"); process.exit(0); }
const sid = val("--session-id") ?? val("--resume") ?? "00000000-0000-4000-8000-000000000000";
const model = val("--model") ?? "sonnet";
// El modo que pidió Trama (nunca bypass en la demo: el ícono saldría rojo).
const modo = val("--permission-mode") ?? "default";
const full = () => (model.startsWith("claude-") ? model : model === "opus" ? "claude-opus-5-5" : "claude-sonnet-5-5");
const dir = path.join(process.env.HOME, ".claude", "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-"));
mkdirSync(dir, { recursive: true });
const file = path.join(dir, `${sid}.jsonl`);
let n = 0, parent = null;
const write = (o) => {
  const uuid = `${sid.slice(0, 8)}-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  appendFileSync(file, JSON.stringify({ ...o, uuid, parentUuid: parent, sessionId: sid, cwd: process.cwd(), timestamp: new Date().toISOString(), isSidechain: false }) + "\n");
  parent = uuid;
};
// FAKE_PACE > 1 lo vuelve más lento (el gif se graba a cámara lenta y se acelera después: así cada cuadro distinto cuenta).
const PACE = Number(process.env.FAKE_PACE ?? 1);
const sleep = (t) => new Promise((r) => setTimeout(r, t * PACE));
const usageOf = (k) => ({ input_tokens: 3, cache_creation_input_tokens: 400, cache_read_input_tokens: k * 1000 - 403, output_tokens: 200 });

// ---- worker sin cabeza (-p <tarea> --output-format json)
if (args.includes("-p") && val("--output-format") === "json") {
  const head = (val("-p") ?? "").split("\n")[0];
  write({ type: "user", message: { role: "user", content: head } });
  const tool = (name, input) => write({ type: "assistant", message: { id: `m${n}`, model: full(), role: "assistant", content: [{ type: "tool_use", id: `t${n}`, name, input }], usage: usageOf(38) } });
  const done = (result) => {
    writeFileSync("notes.md", head + "\n"); execSync("git add notes.md && git commit -qm update");
    console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result, session_id: sid, num_turns: 9, duration_ms: 64000, total_cost_usd: 0, usage: usageOf(41) })); process.exit(0);
  };
  tool("Read", { file_path: "README.md" });
  tool("Bash", { command: "npm test", description: "Run the test suite" });
  if (/document|compress/i.test(head)) { await sleep(1500); done("RESULTADO: Done and verified.\nARCHIVOS: docs/api.md\nVERIFICACION: npm test\n12 passing\nDECISION: nada\nSIGUE: nada"); }
  else if (/pricing|annual/i.test(head)) { await sleep(2000); done("RESULTADO: Both layouts are ready.\nARCHIVOS: src/pricing.tsx\nVERIFICACION: npm test\n8 passing\nDECISION: Choose whether annual pricing is shown first.\nSIGUE: nada"); }
  else if (/upgrade|migrate/i.test(head)) { await sleep(1200); process.stderr.write("Error: build failed: incompatible peer dependency\n"); process.exit(1); }
  else { setInterval(() => tool("Edit", { file_path: "src/index.ts" }), 4000); await new Promise(() => {}); }
}

// ---- líder (stream-json)
const out = (o) => process.stdout.write(JSON.stringify({ ...o, session_id: sid }) + "\n");
let ctx = 24, msgs = 0, started = false;

// k0: lo que pesa la primera llamada de la respuesta (lo fijo; así el anillo baja a ~12 % tras compactar).
async function say(text, { tools = [], k = ctx, delay = 28, k0 } = {}) {
  const id = `msg_${sid.slice(0, 4)}_${++msgs}`;
  for (const [i, [name, input, ms]] of tools.entries()) {
    const tid = `toolu_${sid.slice(0, 4)}_${msgs}_${i}`;
    const m = { id: `${id}t${i}`, model: full(), role: "assistant", content: [{ type: "tool_use", id: tid, name, input }], usage: usageOf(i === 0 && k0 ? k0 : k) };
    out({ type: "assistant", parent_tool_use_id: null, message: m });
    write({ type: "assistant", message: m });
    await sleep(ms ?? 700);
    const r = { role: "user", content: [{ type: "tool_result", tool_use_id: tid, content: "ok" }] };
    out({ type: "user", parent_tool_use_id: null, message: r });
    write({ type: "user", message: r });
  }
  out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { id, usage: usageOf(k) } } });
  out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
  for (const t of text.match(/\s*\S+\s*/g)) {
    await sleep(delay);
    out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } } });
  }
  const m = { id, model: full(), role: "assistant", content: [{ type: "text", text }], usage: usageOf(k) };
  out({ type: "assistant", parent_tool_use_id: null, message: m });
  write({ type: "assistant", message: m });
  out({ type: "result", subtype: "success", is_error: false, result: text, usage: usageOf(k), modelUsage: { [full()]: { inputTokens: 3, outputTokens: 200, contextWindow: 1000000 } } });
}

const NOTE = `[[nota-compactar]]
- Objective: protect the public API from bursts.
- Decisions: token bucket, 100 req/min per API key; answer 429 with Retry-After.
- Status: invoices endpoint limited and tested (14 passing).
- Next: apply the same limiter to webhooks.
- Do not: change the response schema.
[[/nota-compactar]]`;

async function turn(text) {
  if (!started) { started = true; out({ type: "system", subtype: "init", cwd: process.cwd(), model: full(), permissionMode: modo, output_style: "default", slash_commands: ["compact"] }); }
  write({ type: "user", message: { role: "user", content: text } });
  out({ type: "system", subtype: "status", status: "requesting" });
  const now = Math.floor(Date.now() / 1000);
  out({ type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: now + 9000, rateLimitType: "five_hour", unifiedWindows: { five_hour: { utilization: 0.18, resetsAt: now + 9000 }, seven_day: { utilization: 0.31, resetsAt: now + 300000 } } } });
  if (/^\/compact/.test(text)) {
    out({ type: "system", subtype: "status", status: "compacting" });
    await sleep(3200);
    out({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "manual", pre_tokens: ctx * 1000 } });
    write({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "manual", preTokens: ctx * 1000 } });
    ctx = 23;
    out({ type: "result", subtype: "success", is_error: false, result: "", usage: {} });
    return;
  }
  // El encargo termina con el contexto en 74 % (148k de 200k), con la nota para compactar.
  if (/wrap up/i.test(text)) {
    ctx = 148;
    return say(`Tests added and the work is wrapped up: invoices allow **100 requests per minute** per API key, 14 tests pass.\n\n${NOTE}`, {
      delay: 40, tools: [["Edit", { file_path: "test/rate-limit.test.ts", old_string: "a", new_string: "b" }, 900], ["Bash", { command: "npm test", description: "Run the test suite" }, 900]],
    });
  }
  // La tarea siguiente arranca con el contexto compactado (~12 %).
  if (/webhook/i.test(text)) {
    ctx = 29;
    return say("Done. Webhooks use the same limiter as invoices: token bucket, **100 req/min** per API key, 429 with `Retry-After`. Response schema unchanged.", {
      k0: 24, tools: [["Edit", { file_path: "src/routes/webhooks.ts", old_string: "a", new_string: "b" }, 2600], ["Bash", { command: "npm test", description: "Run the test suite" }, 1600]],
    });
  }
  if (/rate limit/i.test(text)) {
    ctx = 146;
    return say("Invoices are now rate limited: **100 requests per minute** per API key, with a 429 and `Retry-After`. Tests are still missing.", {
      delay: 1, k0: 24, tools: [["Read", { file_path: "src/routes/invoices.ts" }, 200], ["Edit", { file_path: "src/middleware/rate-limit.ts", old_string: "a", new_string: "b" }, 200]],
    });
  }
  if (/pricing/i.test(text)) { ctx = 52; return say("The new pricing section is in place with three plans. A worker compared both layouts; I need your call on which billing period shows first.", { delay: 1 }); }
  if (/offline/i.test(text)) { ctx = 67; return say("Working on the offline queue.", { delay: 1, tools: [["Read", { file_path: "src/sync/queue.ts" }, 300], ["Bash", { command: "npm run e2e", description: "Run the end-to-end tests" }, 600000]] }); }
  return say("Done.", { delay: 1 });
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
  } else if (o.type === "user") {
    const c = o.message?.content;
    const text = typeof c === "string" ? c : (c ?? []).filter((b) => b.type === "text").map((b) => b.text).join(" ");
    chain = chain.then(() => turn(text));
  }
}).on("close", () => process.exit(0));
