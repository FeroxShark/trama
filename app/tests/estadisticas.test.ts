import assert from "node:assert/strict";
import { test } from "node:test";
import type { Corrida } from "../src/datos/paneles.ts";
import { nombreLindo, tendenciaTiempoCache } from "../src/paneles/estadisticas-logica.ts";

const DIA = 86400;
const AHORA = 100 * DIA;
const c = (hace: number, duracion_s: number, tokens: number, cache_read: number | null) =>
  ({ ts: AHORA - hace * DIA, duracion_s, tokens, cache_read }) as Corrida;

test("tendencia de tiempo y caché: 7 días contra los 7 anteriores", () => {
  const r = tendenciaTiempoCache([c(1, 700, 100, 90), c(8, 350, 100, 50), c(20, 999, 100, 0)], AHORA, AHORA - 30 * DIA);
  assert.deepEqual(r.tiempo, { actual: 100, antes: 50 });
  assert.deepEqual(r.cache, { actual: 0.9, antes: 0.5 });
});

test("sin datos de los 7 anteriores no hay contra qué comparar, y la caché se topa en 100 %", () => {
  const r = tendenciaTiempoCache([c(1, 60, 100, 300)], AHORA, AHORA - 3 * DIA);
  assert.equal(r.tiempo.antes, null);
  assert.equal(r.tiempo.actual, 20);
  assert.deepEqual(r.cache, { actual: 1, antes: null });
});

test("los ids de modelo se leen con su nombre; lo desconocido queda como vino", () => {
  assert.equal(nombreLindo("claude-opus-5-5"), "Opus 5.5");
  assert.equal(nombreLindo("agy:claude-sonnet-5-5-high"), "Sonnet 5.5 (Google) · high");
  assert.equal(nombreLindo("gemini-4-argon-high"), "Gemini 4 Argon · high");
  assert.equal(nombreLindo("gpt-6.2-sol"), "gpt-6.2-sol");
});
