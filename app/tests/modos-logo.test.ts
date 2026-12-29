import assert from "node:assert/strict";
import { test } from "node:test";
import { MODOS_LOGO, prendidos } from "../src/hilo/modos-logo.ts";

test("los tres modos tienen su gesto y sólo Ultracode y Fast son interruptores", () => {
  assert.deepEqual(MODOS_LOGO.map((m) => m.gesto), ["equipo", "estela", "plan"]);
  assert.deepEqual(MODOS_LOGO.filter((m) => m.interruptor).map((m) => m.id), ["ultracode", "fast"]);
});

test("qué modelo permite cada modo y cuáles quedan prendidos", () => {
  const [ultra, fast] = MODOS_LOGO;
  assert.equal(ultra!.permite("claude-sonnet-5-6"), true);
  assert.equal(fast!.permite("claude-sonnet-5-6"), false);
  assert.equal(fast!.permite("claude-opus-5-6"), true);
  assert.deepEqual(prendidos({ fast: true, ultracode: true }).map((m) => m.id), ["ultracode", "fast"]);
});
