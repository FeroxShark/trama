import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricanteDe, llenasDe, marcaModelo } from "../src/ui/marca-modelo.ts";

test("marcaModelo: fabricante, nombre corto y nivel de un Claude", () => {
  assert.deepEqual(marcaModelo("claude-fable-5-2", "xhigh"), { fabricante: "anthropic", nombre: "Fable 5.2", esfuerzo: "xhigh", llenas: 4 });
  assert.deepEqual(marcaModelo("claude-opus-5-5", "high"), { fabricante: "anthropic", nombre: "Opus 5.5", esfuerzo: "high", llenas: 3 });
  assert.deepEqual(marcaModelo("claude-sonnet-5-5[1m]", "medium"), { fabricante: "anthropic", nombre: "Sonnet 5.5", esfuerzo: "medium", llenas: 2 });
  assert.deepEqual(marcaModelo("claude-haiku-5-5", "low"), { fabricante: "anthropic", nombre: "Haiku 5.5", esfuerzo: "low", llenas: 1 });
});

test("marcaModelo: max, ultra y persistent tienen índice cinco y conservan la palabra", () => {
  for (const effort of ["max", "ultra", "persistent"]) {
    const m = marcaModelo("claude-opus-5-5", effort)!;
    assert.equal(m.llenas, 5, effort);
    assert.equal(m.esfuerzo, effort, effort);
  }
});

test("marcaModelo: el esfuerzo manda por mayúsculas y por el id (Codex, Gemini)", () => {
  assert.equal(marcaModelo("claude-opus-5-5", "XHigh")!.llenas, 4);
  const gpt = marcaModelo("codex:gpt-6.2-sol-high", null)!;
  assert.deepEqual([gpt.fabricante, gpt.nombre, gpt.esfuerzo, gpt.llenas], ["openai", "GPT-6.2 Sol", "high", 3]);
  const gem = marcaModelo("gemini-4-argon-low", null)!;
  assert.deepEqual([gem.fabricante, gem.nombre, gem.esfuerzo, gem.llenas], ["google", "Argon 4", "low", 1]);
});

test("marcaModelo: lo de agy y OpenCode tiene su fabricante", () => {
  assert.equal(marcaModelo("agy:claude-sonnet-5-5-high", null)!.fabricante, "agy");
  assert.equal(marcaModelo("opencode:opencode/big-pickle", null)!.fabricante, "opencode");
});

test("marcaModelo: sin fabricante conocido (local, gratuito) lleva el ícono genérico, no un hueco", () => {
  assert.equal(marcaModelo("ollama:qwen3-coder:30b", "off")!.fabricante, "generico");
  assert.equal(marcaModelo("modelo-local-ejemplo", "medium")!.fabricante, "generico");
  assert.equal(fabricanteDe("dsh:deepseek-v4"), "generico");
  assert.equal(fabricanteDe(""), "generico");
});

test("marcaModelo: sin esfuerzo conocido va sin ícono ni palabra", () => {
  for (const effort of [null, undefined, "", "-", "off", "raro"]) {
    const m = marcaModelo("claude-opus-5-5", effort)!;
    assert.equal(m.llenas, 0, String(effort));
    assert.equal(m.esfuerzo, null, String(effort));
  }
  assert.equal(marcaModelo("modelo-local-ejemplo", "off")!.esfuerzo, null);
});

test("marcaModelo: sin modelo no hay marca", () => {
  assert.equal(marcaModelo(null, "high"), null);
  assert.equal(marcaModelo("", "high"), null);
  assert.equal(marcaModelo(undefined), null);
});

test("llenasDe: low 1, medium 2, high 3, xhigh 4, max 5", () => {
  assert.deepEqual(["low", "medium", "high", "xhigh", "max"].map(llenasDe), [1, 2, 3, 4, 5]);
  assert.equal(llenasDe(null), 0);
});
