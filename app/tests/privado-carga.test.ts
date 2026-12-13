import assert from "node:assert/strict";
import { test } from "node:test";
import { inicioDeCarga, reloj } from "../src/privado/carga.ts";

test("la carga arranca cuando se la ve, se mantiene y se borra al terminar", () => {
  const a = inicioDeCarga("cargando", undefined, null, 1000);
  assert.equal(a, 1000);
  assert.equal(inicioDeCarga("cargando", undefined, a, 9000), 1000);
  assert.equal(inicioDeCarga("listo", undefined, a, 9000), null);
  assert.equal(inicioDeCarga(undefined, undefined, a, 9000), null);
});

test("si el motor dice desde cuándo, manda eso", () => {
  assert.equal(inicioDeCarga("cargando", 500, 1000, 9000), 500);
});

test("el reloj cuenta en minutos y segundos, sin negativos", () => {
  assert.equal(reloj(23_400), "0:23");
  assert.equal(reloj(65_000), "1:05");
  assert.equal(reloj(-50), "0:00");
});
