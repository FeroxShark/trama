import { test } from "node:test";
import assert from "node:assert/strict";
import { crearHistoria } from "../src/paneles/apariencia-historia.ts";

test("deshacer vuelve paso a paso y «antes» es lo de antes del primer cambio", () => {
  let t = 0;
  const h = crearHistoria<string>(1000, () => t);
  h.anotar("tema", "grafito");
  t = 2000;
  h.anotar("letra", "13");
  assert.equal(h.inicio(), "grafito");
  assert.equal(h.deshacer(), "13");
  assert.equal(h.deshacer(), "grafito");
  assert.equal(h.deshacer(), null);
  assert.equal(h.inicio(), null);
});

test("arrastrar un control cuenta como un solo paso, y «Listo» borra todo", () => {
  let t = 0;
  const h = crearHistoria<number>(1000, () => t);
  for (const v of [1, 2, 3]) h.anotar("acento", v), (t += 100);
  assert.equal(h.pasos(), 1);
  h.borrar();
  assert.equal(h.pasos(), 0);
  assert.equal(h.inicio(), null);
});
