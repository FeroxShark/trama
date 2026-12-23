// Por qué espera un worker en cola, dicho para la persona (src/barra/cola-motivo.ts): «Espera memoria» y el detalle, en los dos idiomas.
import assert from "node:assert/strict";
import { test } from "node:test";
import { colaCorta, colaDetalle } from "../src/barra/cola-motivo.ts";
import { cambiarIdioma } from "../src/i18n/index.ts";

// Lo que escribe `pa` (electron/cli/pa/puestos.ts).
const RAM = "ram: disponible 6144 MB, reservada 2048 MB (workers recién arrancados) y hacen falta 8192 MB";

test("la memoria: frase corta y detalle en gigas, en español", () => {
  cambiarIdioma("es");
  assert.equal(colaCorta(RAM), "Espera memoria");
  assert.equal(colaDetalle(RAM), "Necesita 8 GB de memoria. Hay 6 GB libres y 2 GB son para workers que recién arrancan. Sale solo cuando haya lugar.");
});

test("la memoria, en inglés", () => {
  cambiarIdioma("en");
  assert.equal(colaCorta(RAM), "Waiting for memory");
  assert.equal(colaDetalle(RAM), "It needs 8 GB of memory. 6 GB are free, and 2 GB of that is for workers that just started. It starts on its own when there is room.");
});

test("lo demás: en español va también lo que dijo pa; en inglés, sólo la razón traducida", () => {
  cambiarIdioma("es");
  assert.equal(colaCorta("tope global: 6 de 6"), "Espera lugar");
  assert.ok(colaDetalle("tope global: 6 de 6").endsWith("(tope global: 6 de 6)"));
  cambiarIdioma("en");
  assert.equal(colaCorta("tope global: 6 de 6"), "Waiting for a slot");
  assert.ok(!colaDetalle("tope global: 6 de 6").includes("tope"));
  assert.ok(colaCorta(null).length > 0);
});
