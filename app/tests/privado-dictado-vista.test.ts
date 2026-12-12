import assert from "node:assert/strict";
import { test } from "node:test";
import { en } from "../src/i18n/en.ts";
import { es } from "../src/i18n/es.ts";
import { claveError, claveEtiqueta, unirDictado } from "../src/privado/dictado-vista.ts";

const diccionarios: Record<"es" | "en", Record<string, string>> = { es, en };

test("el botón tiene una etiqueta por estado", () => {
  assert.equal(claveEtiqueta("reposo"), "privado.dictado.dictar");
  assert.equal(claveEtiqueta("grabando"), "privado.dictado.parar");
  assert.equal(claveEtiqueta("transcribiendo"), "privado.dictado.transcribiendo");
});

test("cada código de error del puente tiene su mensaje y lo desconocido cae en el genérico", () => {
  assert.equal(claveError("dictado"), "privado.dictado.error.dictado");
  assert.equal(claveError("falta"), "privado.dictado.error.falta");
  assert.equal(claveError("cerrada"), "privado.dictado.error.cerrada");
  assert.equal(claveError("otro"), "privado.dictado.error.generico");
  assert.equal(claveError(""), "privado.dictado.error.generico");
});

test("lo dictado se une al borrador con un espacio sólo si el borrador no termina en blanco", () => {
  assert.equal(unirDictado("", "hola"), "hola");
  assert.equal(unirDictado("Revisá", "el índice"), "Revisá el índice");
  assert.equal(unirDictado("Revisá ", "el índice"), "Revisá el índice");
  assert.equal(unirDictado("Revisá\n", "el índice"), "Revisá\nel índice");
  assert.equal(unirDictado("Revisá", "  el índice  "), "Revisá el índice");
  assert.equal(unirDictado("Revisá", "   "), "Revisá");
});

test("las claves privado.dictado.* están en los dos idiomas con las mismas variables", () => {
  const claves = (diccionario: Record<string, string>) => Object.keys(diccionario).filter((k) => k.startsWith("privado.dictado.")).sort();
  const ingles = claves(en);
  assert.ok(ingles.length >= 9, "faltan claves privado.dictado.*");
  assert.deepEqual(claves(es), ingles);
  const variables = (texto: string) => Array.from(texto.matchAll(/\{(\w+)\}/g), (m) => m[1]).sort();
  for (const clave of ingles) {
    assert.ok(es[clave] && en[clave], clave);
    assert.deepEqual(variables(es[clave]), variables(en[clave]), clave);
  }
});

test("cada clave que puede devolver el dictado existe en los dos idiomas", () => {
  const usadas = [claveEtiqueta("reposo"), claveEtiqueta("grabando"), claveEtiqueta("transcribiendo"),
    claveError("dictado"), claveError("falta"), claveError("cerrada"), claveError("otro")];
  for (const idioma of ["es", "en"] as const) {
    for (const clave of usadas) assert.ok(diccionarios[idioma][clave], `${idioma}: ${clave}`);
  }
});

test("la nota dice que el micrófono no guarda y que Alt+E sí queda en el historial de Handy", () => {
  assert.equal(es["privado.dictado.nota"], "Este micrófono no guarda lo dictado. Alt+E sí queda en el historial de Handy.");
  assert.equal(en["privado.dictado.nota"], "This microphone does not keep what you dictate. Alt+E is kept in Handy's history.");
});
