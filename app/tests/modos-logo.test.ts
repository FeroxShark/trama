import assert from "node:assert/strict";
import { test } from "node:test";
import { argsCodex } from "../electron/codex-stream.ts";
import { MODOS_LOGO, prendidos, proveedorDe } from "../src/hilo/modos-logo.ts";

const ids = (m: { id: string; proveedor: string }[]) => m.map((x) => `${x.id}/${x.proveedor}`);

test("cada entrada tiene su gesto, y los interruptores son de su proveedor", () => {
  assert.deepEqual(MODOS_LOGO.map((m) => m.gesto), ["equipo", "estela", "estela", "plan"]);
  const de = (modelo: string) => ids(MODOS_LOGO.filter((m) => m.interruptor && m.proveedor === proveedorDe(modelo)));
  assert.deepEqual(de("claude-opus-5-6"), ["ultracode/claude", "fast/claude"]);
  assert.deepEqual(de("codex:gpt-6.1-sol"), ["fast/chatgpt"]);
  assert.deepEqual(de("ollama:qwen3"), []);
});

test("qué modelo permite cada modo y cuáles quedan prendidos", () => {
  const todo = { fast: true, ultracode: true, plan: true };
  assert.deepEqual(ids(prendidos(todo, "claude-opus-5-6")), ["ultracode/claude", "fast/claude", "plan/permiso"]);
  assert.deepEqual(ids(prendidos(todo, "claude-sonnet-5-6")), ["ultracode/claude", "plan/permiso"]);
  assert.deepEqual(ids(prendidos(todo, "codex:gpt-6.1-sol")), ["fast/chatgpt", "plan/permiso"]);
});

test("Fast de ChatGPT es `service_tier` en el turno, y apagado no se pasa nada", () => {
  const base = { modelo: "gpt-6.1-sol", effort: "high", sandbox: "read-only", cwd: "/tmp/p", imagenes: [], thread: "t" };
  const con = argsCodex({ ...base, fast: true }, "linux");
  assert.equal(con[con.indexOf('service_tier="fast"') - 1], "-c");
  assert.ok(con.indexOf('service_tier="fast"') < con.indexOf("resume"));
  assert.ok(argsCodex({ ...base, fast: true }, "win32").includes("service_tier=fast"));
  assert.ok(!argsCodex(base, "linux").some((a) => a.startsWith("service_tier")));
});
