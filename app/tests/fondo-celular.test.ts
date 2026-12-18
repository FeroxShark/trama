// El fondo del celular (src/fondo-puro.ts): lo guardado, las medidas y que ninguna foto quede más clara (u oscura) de lo que el texto aguanta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { acotarLuz, desenfocar, FONDOS, FONDO_FOTO, leerEleccion, LUZ_MAX_OSCURO, LUZ_MIN_CLARO, luminancia, medidaFoto, PASOS, SIN_FONDO } from "../src/fondo-puro.ts";

const leer = (...r: string[]) => readFileSync(path.join(import.meta.dirname, "..", ...r), "utf8");

test("lo guardado: lo válido vuelve igual y lo roto es «Sin fondo»", () => {
  for (const id of [...FONDOS, FONDO_FOTO]) for (const paso of PASOS) assert.deepEqual(leerEleccion(JSON.stringify({ id, paso })), { id, paso });
  for (const roto of [null, undefined, "", "{", "null", "3", "[]", '"aurora"', '{"id":"playa"}', '{"id":7,"paso":"media"}', '{"paso":"mucha"}']) assert.deepEqual(leerEleccion(roto), SIN_FONDO, String(roto));
  assert.deepEqual(leerEleccion('{"id":"marea","paso":"toda"}'), { id: "marea", paso: "media" });
});

test("la medida: 200 px de lado mayor, con su proporción y sin agrandar", () => {
  assert.deepEqual(medidaFoto(4000, 3000), { ancho: 200, alto: 150 });
  assert.deepEqual(medidaFoto(3024, 4032), { ancho: 150, alto: 200 });
  assert.deepEqual(medidaFoto(120, 80), { ancho: 120, alto: 80 });
  assert.deepEqual(medidaFoto(12000, 10), { ancho: 200, alto: 1 });
  assert.deepEqual(medidaFoto(0, 0), { ancho: 1, alto: 1 });
});

/** Una foto de prueba: cada píxel sale de `f`. */
const foto = (ancho: number, alto: number, f: (x: number, y: number) => [number, number, number]) => {
  const px = new Uint8ClampedArray(ancho * alto * 4);
  for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) px.set([...f(x, y), 255], (y * ancho + x) * 4);
  return px;
};
const luces = (px: Uint8ClampedArray) => Array.from({ length: px.length / 4 }, (_, i) => luminancia(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]));

test("la luz queda acotada con cualquier foto, en los dos temas, y conserva algo de dibujo", () => {
  const fotos = {
    blanca: foto(40, 30, () => [255, 255, 255]),
    negra: foto(40, 30, () => [0, 0, 0]),
    cuadros: foto(40, 30, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? [255, 255, 255] : [0, 0, 0]),
    saturada: foto(40, 30, (x) => (x < 14 ? [255, 255, 0] : x < 27 ? [0, 255, 255] : [0, 0, 255])),
    clara: foto(40, 30, (x) => [200 + x, 210 + x, 215 + x]),
  };
  for (const [nombre, px] of Object.entries(fotos)) {
    const oscura = new Uint8ClampedArray(px);
    acotarLuz(oscura, false);
    assert.ok(Math.max(...luces(oscura)) <= LUZ_MAX_OSCURO, `${nombre} en oscuro`);
    const clara = new Uint8ClampedArray(px);
    acotarLuz(clara, true);
    assert.ok(Math.min(...luces(clara)) >= LUZ_MIN_CLARO, `${nombre} en claro: ${Math.min(...luces(clara))}`);
    if (nombre === "cuadros" || nombre === "clara") assert.ok(Math.max(...luces(oscura)) - Math.min(...luces(oscura)) > 0.01, `${nombre}: quedó lisa`);
  }
});

test("el desenfoque alisa los bordes y no cambia una foto lisa", () => {
  const lisa = foto(30, 20, () => [90, 120, 150]);
  desenfocar(lisa, 30, 20);
  assert.deepEqual([...lisa.slice(0, 4)], [90, 120, 150, 255]);
  const borde = foto(60, 20, (x) => (x < 30 ? [0, 0, 0] : [255, 255, 255]));
  desenfocar(borde, 60, 20);
  const fila = Array.from({ length: 60 }, (_, x) => borde[(10 * 60 + x) * 4]);
  assert.ok(Math.max(...fila.slice(1).map((v, i) => v - fila[i])) < 40);
  assert.ok(fila[0] < 5 && fila[59] > 250);
});

test("index.html conoce los mismos fondos, y en vivo no se desenfoca nada", () => {
  const html = leer("index.html");
  const ids = html.match(/\[("aurora"[^\]]+)\]\.indexOf/);
  assert.deepEqual(JSON.parse(`[${ids?.[1]}]`), [...FONDOS, FONDO_FOTO]);
  assert.ok(html.includes('localStorage.getItem("trama.fondo")'));
  const css = leer("src", "fondo-celular.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(css, /backdrop-filter|[^-]filter:|blur\(/);
  for (const id of FONDOS) assert.ok(css.includes(`[data-fondo="${id}"]`), id);
});
