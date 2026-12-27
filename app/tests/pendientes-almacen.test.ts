// Lo que Ana tocó en el tablero nuevo y no mandó (electron/pendientes.ts): se guarda en un archivo propio y
// vuelve igual tras un reinicio; lo raro del archivo (o de un cliente roto) no entra.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ITEMS_MAX, TEXTO_MAX, almacenPendientes, limpiarTocado } from "../electron/pendientes.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const dir = carpetaTemporal("hilos-pendientes-");
const escribir = async (archivo: string, texto: string) => writeFileSync(archivo, texto);

test("limpiarTocado: sólo entra lo contestado y bien formado", () => {
  const t = limpiarTocado({
    q: {
      "9001": { op: "a", otra: "" },
      "9002": { op: "otra", otra: "  " },
      "9003": { op: "otra", otra: "escrito" },
      "x": { op: "a", otra: "" },
      "9004": { op: "", otra: "" },
      "9005": { op: "a".repeat(41), otra: "" },
      "9006": "no es objeto",
    },
    p: {
      "9011": { res: "anda", nota: "" },
      "9012": { res: "no-anda", nota: "n".repeat(TEXTO_MAX + 50) },
      "9013": { res: "tal vez", nota: "" },
      "7": null,
    },
  });
  assert.deepEqual(Object.keys(t.q).sort(), ["9001", "9003"]);
  assert.deepEqual(t.q["9003"], { op: "otra", otra: "escrito" });
  assert.deepEqual(Object.keys(t.p).sort(), ["9011", "9012"]);
  assert.equal(t.p["9012"]!.nota.length, TEXTO_MAX);
  for (const raro of [null, undefined, "x", 3, [], { q: [], p: "no" }]) assert.deepEqual(limpiarTocado(raro), { q: {}, p: {} });
});

test("limpiarTocado: no pasa de ITEMS_MAX por lado", () => {
  const q = Object.fromEntries(Array.from({ length: ITEMS_MAX + 40 }, (_, i) => [String(i + 1), { op: "a", otra: "" }]));
  assert.equal(Object.keys(limpiarTocado({ q, p: {} }).q).length, ITEMS_MAX);
});

test("el almacén guarda en su archivo y otro arranque lo lee igual", async () => {
  const archivo = path.join(dir, "pendientes.json");
  const uno = almacenPendientes(archivo, escribir);
  assert.deepEqual(await uno.leer(), { q: {}, p: {} });
  await uno.guardar({ q: { "9002": { op: "c", otra: "" } }, p: { "9011": { res: "anda", nota: "ok" } }, basura: 1 });
  assert.equal(JSON.parse(readFileSync(archivo, "utf8")).version, 1);
  assert.equal("basura" in JSON.parse(readFileSync(archivo, "utf8")), false);
  const otro = almacenPendientes(archivo, escribir);
  assert.deepEqual(await otro.leer(), { q: { "9002": { op: "c", otra: "" } }, p: { "9011": { res: "anda", nota: "ok" } } });
  // Una foto vacía (una pantalla de antes) no borra nada; mandar vacía lo mandado, de a uno.
  assert.equal(await otro.guardar({ q: {}, p: {} }), false);
  assert.equal(await otro.guardar({ cambios: true, q: { "9002": { op: null, hace: 0 } }, p: { "9011": { res: null, hace: 0 } } }), true);
  assert.deepEqual(await almacenPendientes(archivo, escribir).leer(), { q: {}, p: {} });
});

test("guardar junta por pregunta: gana lo tocado más tarde y lo borrado no revive, ni tras reiniciar", async () => {
  const archivo = path.join(dir, "juntar.json");
  let reloj = 1_000_000;
  const uno = almacenPendientes(archivo, escribir, () => reloj);
  // Dos pantallas a la vez, recién arrancado (antes de leer el archivo).
  await Promise.all([uno.guardar({ cambios: true, q: { "1": { op: "a", hace: 0 } }, p: {} }), uno.guardar({ cambios: true, q: { "2": { op: "b", hace: 0 } }, p: {} })]);
  assert.deepEqual(Object.keys((await uno.leer()).q), ["1", "2"]);
  reloj += 10_000;
  assert.equal(await uno.guardar({ cambios: true, q: { "1": { op: "c", hace: 20_000 } }, p: {} }), false, "más viejo que lo guardado");
  await uno.guardar({ cambios: true, q: { "2": { op: null, hace: 0 } }, p: {} });
  const otro = almacenPendientes(archivo, escribir, () => reloj);
  assert.equal(await otro.guardar({ cambios: true, q: { "2": { op: "b", hace: 5_000 } }, p: {} }), false, "anterior al borrado");
  assert.equal(await otro.guardar({ q: { "2": { op: "b", otra: "" } }, p: {} }), false, "la foto de una pantalla de antes");
  // Lo mal formado no borra ni entra.
  assert.equal(await otro.guardar({ cambios: true, q: { "1": {}, "x": { op: "a", hace: 0 } }, p: { "3": { res: "tal vez" } } }), false);
  assert.deepEqual(await otro.leer(), { q: { "1": { op: "a", otra: "", hace: 10_000 } }, p: {} });
});

test("guardar por cambios no pasa de ITEMS_MAX: se va lo más viejo", async () => {
  const a = almacenPendientes(path.join(dir, "tope.json"), escribir);
  await a.guardar({ cambios: true, q: { "9999": { op: "a", hace: 60_000 } }, p: {} });
  await a.guardar({ cambios: true, q: Object.fromEntries(Array.from({ length: ITEMS_MAX }, (_, i) => [String(i + 1), { op: "a", hace: 0 }])), p: {} });
  const q = (await a.leer()).q;
  assert.equal(Object.keys(q).length, ITEMS_MAX);
  assert.equal("9999" in q, false);
});

test("un archivo roto, vacío o de otra versión se lee como vacío", async () => {
  const archivo = path.join(dir, "roto.json");
  for (const contenido of ["", "{no es json", JSON.stringify({ version: 2, q: { "1": { op: "a", otra: "" } }, p: {} }), "null"]) {
    writeFileSync(archivo, contenido);
    assert.deepEqual(await almacenPendientes(archivo, escribir).leer(), { q: {}, p: {} });
  }
  assert.deepEqual(await almacenPendientes(path.join(dir, "no-existe.json"), escribir).leer(), { q: {}, p: {} });
  rmSync(dir, { recursive: true, force: true });
});
