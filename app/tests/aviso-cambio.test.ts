// El aviso de cambiar de modelo a mitad de un chat (src/hilo/aviso-cambio.ts): cuándo sale y que no se repite después de seguir igual.
import assert from "node:assert/strict";
import { test } from "node:test";

const disco = new Map<string, string>();
Object.assign(globalThis, {
  window: globalThis,
  location: { search: "", hash: "", protocol: "http:", host: "x", pathname: "/" },
  localStorage: { getItem: (k: string) => disco.get(k) ?? null, setItem: (k: string, v: string) => void disco.set(k, v) },
});
const { aceptarCambio, cambioAceptado, queCambia } = await import("../src/hilo/aviso-cambio.ts");

const base = { antes: { modelo: "claude-opus-5-5", effort: "high" }, modelo: "claude-opus-5-5", effort: "high", tokens: 128_000, vence: 2000, ahora: 1000 };

test("avisa al cambiar de modelo con el chat largo y la caché viva", () => {
  assert.equal(queCambia({ ...base, modelo: "claude-sonnet-5-5" }), "modelo");
  assert.equal(queCambia(base), null);
  assert.equal(queCambia({ ...base, modelo: "claude-sonnet-5-5", tokens: 39_000 }), null, "chat corto");
  assert.equal(queCambia({ ...base, modelo: "claude-sonnet-5-5", antes: null }), null, "chat nuevo");
  assert.equal(queCambia({ ...base, modelo: "claude-sonnet-5-5", vence: 999 }), null, "ya vencida: pregunta el diálogo de la caché");
});

test("el esfuerzo avisa sólo donde se pierde la caché de verdad", () => {
  assert.equal(queCambia({ ...base, effort: "max" }), null);
  const viejo = { ...base, antes: { modelo: "claude-opus-4-8", effort: "high" }, modelo: "claude-opus-4-8" };
  assert.equal(queCambia({ ...viejo, effort: "max" }), "esfuerzo");
  assert.equal(queCambia({ ...viejo, antes: { ...viejo.antes, effort: null as never }, effort: "max" }), null, "sin saber el de antes, calla");
});

test("seguir igual vale para ese chat y sobrevive a cerrar la ventana", () => {
  assert.equal(cambioAceptado("a"), false);
  aceptarCambio("a");
  assert.equal(cambioAceptado("a"), true);
  assert.equal(cambioAceptado("b"), false);
  assert.deepEqual(JSON.parse(disco.get("trama:cambio-aceptado")!), ["a"]);
});
