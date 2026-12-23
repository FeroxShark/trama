// El fondo del celular (src/fondo-puro.ts): lo guardado, las medidas y que ninguna foto quede más clara (u oscura) de lo que el texto aguanta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { acotarLuz, FONDOS, FONDO_FOTO, leerEleccion, conCambio, escribirEleccion, LUZ_MAX_OSCURO, LUZ_MIN_CLARO, luminancia, medidaFoto, PASOS, SIN_FONDO } from "../src/fondo-puro.ts";

const leer = (...r: string[]) => readFileSync(path.join(import.meta.dirname, "..", ...r), "utf8");

test("lo guardado: lo válido vuelve igual y lo roto es «Sin fondo»", () => {
  for (const id of [...FONDOS, FONDO_FOTO]) for (const paso of PASOS) assert.deepEqual(leerEleccion(escribirEleccion({ id, paso })), { id, paso });
  for (const roto of [null, undefined, "", "{", "null", "3", "[]", '"aurora"', '{"id":"playa"}', '{"id":7,"paso":"media"}', '{"paso":"mucha"}']) assert.deepEqual(leerEleccion(roto), SIN_FONDO, String(roto));
  assert.deepEqual(leerEleccion('{"id":"marea","paso":"toda","v":2}'), { id: "marea", paso: "nada" });
});

test("el celular es sólido de fábrica: lo guardado antes conserva el fondo sin transparencia, y elegir uno lo muestra", () => {
  assert.equal(SIN_FONDO.paso, "nada");
  assert.deepEqual(leerEleccion('{"id":"marea","paso":"mucha"}'), { id: "marea", paso: "nada" });
  assert.deepEqual(conCambio({ id: "marea", paso: "nada" }, { id: "brasa" }), { id: "brasa", paso: "poca" });
  assert.deepEqual(conCambio({ id: "marea", paso: "mucha" }, { id: "brasa" }), { id: "brasa", paso: "mucha" });
  assert.deepEqual(conCambio({ id: "marea", paso: "mucha" }, { paso: "nada" }), { id: "marea", paso: "nada" });
});

test("la medida: 1000 px de lado mayor, con su proporción y sin agrandar", () => {
  assert.deepEqual(medidaFoto(4000, 3000), { ancho: 1000, alto: 750 });
  assert.deepEqual(medidaFoto(3024, 4032), { ancho: 750, alto: 1000 });
  assert.deepEqual(medidaFoto(120, 80), { ancho: 120, alto: 80 });
  assert.deepEqual(medidaFoto(12000, 10), { ancho: 1000, alto: 1 });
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

test("la preparación conserva los bordes de la foto", () => {
  for (const claro of [false, true]) {
    const borde = foto(60, 20, (x) => (x < 30 ? [0, 0, 0] : [255, 255, 255]));
    acotarLuz(borde, claro);
    assert.ok(borde[30 * 4] - borde[29 * 4] > 30);
  }
});

test("cada ilustración tiene las dos paletas y pesa menos de 40 KB", () => {
  for (const id of FONDOS) for (const luz of ["oscuro", "claro"]) {
    const svg = leer("public", "fondos", `${id}-${luz}.svg`);
    assert.ok(Buffer.byteLength(svg) <= 40_000);
    assert.match(svg, /<(path|rect) /);
    assert.doesNotMatch(svg, /<filter|<image|<animate|<script/);
    for (const [, hex] of svg.matchAll(/(?:fill|stroke)="#([\da-f]{6})"/g)) {
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const l = luminancia(r, g, b);
      assert.ok(luz === "oscuro" ? l <= 0.08 : l >= 0.55, `${id} ${luz}: ${hex} (${l})`);
    }
  }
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
