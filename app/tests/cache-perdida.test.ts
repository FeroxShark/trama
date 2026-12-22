// Por qué un pedido no encontró la caché (electron/cache-perdida.ts), desde las líneas de un transcript hasta el turno que ve la persona.
import assert from "node:assert/strict";
import { test } from "node:test";
import { esfuerzoPierdeCache } from "../electron/cache-perdida.ts";
import { conversacionDe } from "../electron/lider-arma.ts";
import { turnos } from "../src/hilo/turnos.ts";

const INI = Date.parse("2026-12-22T10:00:00Z");
type P = { min: number; leidos: number; escritos: number; modelo?: string; effort?: string; ttl?: 300 | 3600 };
let n = 0;
const yo = (min: number) => JSON.stringify({ type: "user", timestamp: new Date(INI + min * 60_000).toISOString(), uuid: `u${++n}`, message: { role: "user", content: `pedido ${n}` } });
const el = ({ min, leidos, escritos, modelo = "claude-opus-5-5", effort = "high", ttl = 3600 }: P) =>
  JSON.stringify({
    type: "assistant", timestamp: new Date(INI + min * 60_000).toISOString(), uuid: `a${++n}`, effort,
    message: { id: `m${n}`, role: "assistant", model: modelo, content: [{ type: "text", text: `respuesta ${n}` }], usage: { input_tokens: 2, cache_read_input_tokens: leidos, cache_creation_input_tokens: escritos, cache_creation: ttl === 300 ? { ephemeral_5m_input_tokens: escritos } : { ephemeral_1h_input_tokens: escritos } } },
  });
const compacta = (min: number) => JSON.stringify({ type: "system", subtype: "compact_boundary", timestamp: new Date(INI + min * 60_000).toISOString(), uuid: `c${++n}`, compactMetadata: { trigger: "auto", preTokens: 200_000 } });
const motivo = (...lineas: string[]) => {
  const r = conversacionDe("s", null, lineas.join("\n"));
  const items = turnos(r.mensajes as never);
  return items.flatMap((x) => (x.tipo === "turno" && x.perdida ? [x.perdida] : []));
};
const primero = el({ min: 1, leidos: 0, escritos: 100_000 });

test("dice el motivo según lo que pasó entre los dos pedidos", () => {
  assert.deepEqual(motivo(yo(0), primero, yo(2), el({ min: 3, leidos: 0, escritos: 101_000, modelo: "claude-fable-5-2" })), [{ motivo: "modelo", tokens: 101_002, modelo: "claude-fable-5-2" }]);
  assert.equal(motivo(yo(0), primero, yo(90), el({ min: 91, leidos: 13_000, escritos: 90_000 }))[0]?.motivo, "hora");
  assert.equal(motivo(yo(0), el({ min: 1, leidos: 0, escritos: 100_000, ttl: 300 }), yo(9), el({ min: 10, leidos: 0, escritos: 101_000, ttl: 300 }))[0]?.motivo, "minutos");
  assert.equal(motivo(yo(0), primero, compacta(2), yo(3), el({ min: 4, leidos: 13_000, escritos: 30_000 }))[0]?.motivo, "compacto");
});

test("sin nada que lo explique dice que no se sabe, aunque haya cambiado el esfuerzo", () => {
  assert.equal(motivo(yo(0), primero, yo(2), el({ min: 3, leidos: 0, escritos: 101_000 }))[0]?.motivo, "nose");
  assert.equal(motivo(yo(0), primero, yo(2), el({ min: 3, leidos: 0, escritos: 101_000, effort: "xhigh" }))[0]?.motivo, "nose");
  const viejo = { modelo: "claude-opus-4-8" };
  assert.equal(motivo(yo(0), el({ min: 1, leidos: 0, escritos: 100_000, ...viejo }), yo(2), el({ min: 3, leidos: 0, escritos: 101_000, effort: "xhigh", ...viejo }))[0]?.motivo, "esfuerzo");
});

test("no dice nada si la caché se aprovechó, aunque haya cambiado algo, ni en un chat corto", () => {
  assert.deepEqual(motivo(yo(0), primero, yo(90), el({ min: 91, leidos: 100_000, escritos: 900, modelo: "claude-fable-5-2", effort: "low" })), []);
  assert.deepEqual(motivo(yo(0), el({ min: 1, leidos: 0, escritos: 30_000 }), yo(90), el({ min: 91, leidos: 0, escritos: 31_000 })), []);
});

test("con qué modelo y esfuerzo quedó la caché", () => {
  assert.deepEqual(conversacionDe("s", null, [yo(0), primero, yo(2), el({ min: 3, leidos: 100_000, escritos: 900, effort: "max" })].join("\n")).cacheDe, { modelo: "claude-opus-5-5", effort: "max" });
});

test("el esfuerzo sólo cuenta en los modelos de la lista: uno nuevo o de otra empresa, no", () => {
  for (const m of ["claude-opus-4-8", "claude-sonnet-5", "claude-sonnet-4-6"]) assert.equal(esfuerzoPierdeCache(m), true, m);
  for (const m of ["claude-opus-5-5", "claude-opus-5-6", "claude-fable-5-2", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-9", "gemini-4-neon", "codex:gpt-6.2-sol", null]) assert.equal(esfuerzoPierdeCache(m), false, String(m));
});
