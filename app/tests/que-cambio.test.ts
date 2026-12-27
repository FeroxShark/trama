import { after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("trama-que-cambio-");
process.env.HILOS_STATE = tmp;
for (const k of ["HILOS_BENCH", "HILOS_CAPTURA", "HILOS_CAPTURA_PNG", "HILOS_PRUEBA", "HILOS_GUION", "HILOS_FIXTURES"]) delete process.env[k];
after(() => rmSync(tmp, { recursive: true, force: true }));

const { queMostrar, seAbreSola, mirarPagina, alDeslizar, escalaDe } = await import("../src/novedades/logica.ts");
const prefs = await import("../electron/preferencias.ts");

const escena = (id: string, version: string) => ({ id, version, aparato: "ambos" as const, frase: "qc.nombre" as const, ayuda: "qc.nombre" as const, destino: null, ancho: 10, alto: 10, dura: 1, Dibujo: () => null });
const ESCENAS = ["1.0.1", "1.0.2", "1.0.3", "1.0.4", "1.0.5", "1.0.6", "1.0.7"].map((v) => escena(v, v));
const ENTRADAS = ESCENAS.map((e) => ({ version: e.version, items: ["a", "b"] }));
const ids = (vista: string | null, actual: string) => queMostrar(ESCENAS, ENTRADAS, vista, actual);

test("qué se muestra: una versión, cinco salteadas, más de cinco, ya vista y vuelta a una versión vieja", () => {
  assert.deepEqual(ids("1.0.6", "1.0.7").escenas.map((e) => e.id), ["1.0.7"]);
  assert.equal(ids("1.0.6", "1.0.7").mas, 1);
  assert.deepEqual(ids("1.0.2", "1.0.7").escenas.map((e) => e.id), ["1.0.7", "1.0.6", "1.0.5", "1.0.4", "1.0.3"]);
  assert.equal(ids("1.0.2", "1.0.7").mas, 5);
  assert.equal(ids("1.0.0", "1.0.7").escenas.length, 5);
  assert.equal(ids("1.0.0", "1.0.7").mas, 9, "las dos que no entran también cuentan");
  assert.deepEqual(ids("1.0.7", "1.0.7").escenas, []);
  assert.deepEqual(ids("1.0.7", "1.0.3").escenas, []);
});

test("nunca vista (ya usaba Trama): las cinco últimas hasta la actual, sin contar el historial entero", () => {
  const t = ids(null, "1.0.6");
  assert.deepEqual(t.escenas.map((e) => e.id), ["1.0.6", "1.0.5", "1.0.4", "1.0.3", "1.0.2"]);
  assert.equal(t.mas, 5);
  assert.deepEqual(ids(null, "dev").escenas, []);
});

test("no se abre sola con nada de esto", () => {
  const libre = { escribio: false, borrador: false, pide: false, encima: false, dictando: false };
  assert.equal(seAbreSola(libre), true);
  for (const k of Object.keys(libre)) assert.equal(seAbreSola({ ...libre, [k]: true }), false, k);
});

test("lo que se mira en la página: texto sin mandar, un diálogo a la vista y un dictado", () => {
  const nodo = (o: object) => ({ closest: () => null, getClientRects: () => [1], ...o });
  const pagina = (campos: object[], ventanas: object[], dic = false) => ({ querySelectorAll: (s: string) => (s.startsWith("textarea") ? campos : ventanas), querySelector: () => (dic ? {} : null) }) as unknown as ParentNode;
  assert.deepEqual(mirarPagina(pagina([{ value: "  " }], [nodo({ getClientRects: () => [] }), nodo({ closest: () => ({}) })])), { borrador: false, encima: false, dictando: false });
  assert.deepEqual(mirarPagina(pagina([{ value: "hola" }], [nodo({})], true)), { borrador: true, encima: true, dictando: true });
});

test("deslizar y escalar", () => {
  assert.equal(alDeslizar(0, 3, -80), 1);
  assert.equal(alDeslizar(0, 3, 80), 0);
  assert.equal(alDeslizar(2, 3, -80), 2);
  assert.equal(alDeslizar(1, 3, 20), 1);
  assert.equal(escalaDe({ ancho: 360, alto: 400 }, { ancho: 640, alto: 440 }, 1.25), 0.5625);
  assert.equal(escalaDe({ ancho: 2000, alto: 2000 }, { ancho: 640, alto: 440 }, 1.25), 1.25);
});

test("el campo queCambio: instalación nueva, quien ya usaba Trama, guardar sin retroceder y corrida de prueba", async () => {
  const archivo = path.join(tmp, "preferencias.json");
  const guardado = () => JSON.parse(readFileSync(archivo, "utf8"));
  // Instalación nueva: se anota la actual (y aunque después se anote `novedades`, no se abre).
  assert.equal(await prefs.queCambioVista("1.0.0"), "1.0.0");
  assert.equal(guardado().queCambio, "1.0.0");
  await prefs.guardarQueCambio("1.0.2");
  await prefs.guardarQueCambio("1.0.1");
  await prefs.guardarQueCambio("basura");
  assert.equal(await prefs.queCambioVista("1.0.3"), "1.0.2");
  for (const usado of [{ bienvenida: true }, { novedades: "0.9.0" }]) {
    writeFileSync(archivo, JSON.stringify({ version: 1, effort: {}, ...usado }));
    const otro = await import(`../electron/preferencias.ts?${Object.keys(usado)[0]}`);
    assert.equal(await otro.queCambioVista("1.0.0"), null);
    assert.equal(guardado().queCambio, undefined);
    process.env.HILOS_CAPTURA = "1";
    assert.equal(await otro.queCambioVista("1.0.0"), "1.0.0");
    delete process.env.HILOS_CAPTURA;
  }
});
