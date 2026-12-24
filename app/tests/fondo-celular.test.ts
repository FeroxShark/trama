// El fondo del celular (src/fondo-puro.ts): lo guardado, las medidas y que ninguna foto quede más clara (u oscura) de lo que el texto aguanta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { acotarLuz, claveBorroso, conCambio, DE_FABRICA, desenfocar, escribirEleccion, esDeFabrica, FONDOS, FONDO_FOTO, leerEleccion, LUZ_MAX_OSCURO, LUZ_MIN_CLARO, luminancia, medidaFoto, PASOS_VIEJOS, PISO, planBorroso, selloFoto, SIN_FONDO } from "../src/fondo-puro.ts";

const leer = (...r: string[]) => readFileSync(path.join(import.meta.dirname, "..", ...r), "utf8");

test("lo guardado: lo válido vuelve igual y lo roto es «Sin fondo»", () => {
  for (const id of [...FONDOS, FONDO_FOTO]) {
    const e = { id, ver: 45, piezas: 85, barras: 90, borroso: 30 };
    assert.deepEqual(leerEleccion(escribirEleccion(e)), e);
  }
  for (const roto of [null, undefined, "", "{", "null", "3", "[]", '"aurora"', '{"id":"playa"}', '{"id":7,"ver":60,"v":3}', '{"ver":60,"v":3}']) assert.deepEqual(leerEleccion(roto), SIN_FONDO, String(roto));
  // Un número roto es el de fábrica; uno fuera de rango queda en el borde: nada baja de su piso.
  assert.deepEqual(leerEleccion('{"id":"marea","ver":"60","piezas":3,"barras":null,"borroso":900,"v":3}'), { id: "marea", ver: 100, piezas: PISO.piezas, barras: 100, borroso: 100 });
});

test("de fábrica, como Telegram: el fondo entero, todo lo demás sólido y sin desenfoque", () => {
  assert.deepEqual(DE_FABRICA, { ver: 100, piezas: 100, barras: 100, borroso: 0 });
  assert.ok(esDeFabrica(SIN_FONDO) && !esDeFabrica({ ...SIN_FONDO, barras: 95 }));
  const marea = { ...SIN_FONDO, id: "marea" as const };
  // Elegir un fondo es querer verlo; lo ya regulado se respeta.
  assert.deepEqual(conCambio({ ...marea, ver: 0 }, { id: "brasa" }), { ...marea, id: "brasa" });
  assert.deepEqual(conCambio({ ...marea, ver: 30 }, { id: "brasa" }), { ...marea, id: "brasa", ver: 30 });
  // Mover uno no toca los otros.
  for (const k of ["ver", "piezas", "barras", "borroso"] as const) assert.deepEqual(conCambio(marea, { [k]: 80 }), { ...marea, [k]: 80 });
});

test("lo guardado con los cuatro pasos de antes: el mismo fondo, igual de visible", () => {
  for (const [paso, ver] of [["nada", 0], ["poca", 28], ["media", 60], ["mucha", 100], ["toda", 0]] as const) {
    assert.deepEqual(leerEleccion(JSON.stringify({ id: "marea", paso, v: 2 })), { id: "marea", ...DE_FABRICA, ver }, paso);
  }
  // Lo de antes de esa versión no se pintaba.
  assert.deepEqual(leerEleccion('{"id":"marea","paso":"mucha"}'), { id: "marea", ...DE_FABRICA, ver: 0 });
});

test("el desenfoque: más porcentaje, más borroso, sin aclarar ni oscurecer, y con una imagen más chica", () => {
  const salto = (d: number) => {
    const px = foto(60, 20, (x) => (x < 30 ? [20, 20, 20] : [220, 220, 220]));
    desenfocar(px, 60, 20, d);
    const filas = Array.from({ length: 20 }, (_, y) => px[(y * 60 + 30) * 4]);
    assert.equal(new Set(filas).size, 1, "parejo de arriba abajo");
    assert.ok(Math.min(...px.filter((_, i) => i % 4 < 3)) >= 19 && Math.max(...px.filter((_, i) => i % 4 < 3)) <= 221);
    assert.ok(px.every((v, i) => i % 4 < 3 || v === 255), "opaca");
    return px[30 * 4] - px[29 * 4];
  };
  assert.equal(salto(0), 200);
  const [poco, mucho] = [salto(2), salto(6)];
  assert.ok(poco < 200 && mucho < poco && mucho > 0, `${poco} ${mucho}`);
  let antes = planBorroso(5);
  for (let n = 10; n <= 100; n += 5) {
    const p = planBorroso(n);
    assert.ok(p.lado <= antes.lado && p.desvio / p.lado > antes.desvio / antes.lado, String(n));
    assert.ok(p.desvio < 9, `${n}: la cuenta sigue corta`);
    antes = p;
  }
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
  // Los pasos viejos, los pisos y la clave de la imagen desenfocada, escritos dos veces: tienen que decir lo mismo.
  for (const [paso, ver] of Object.entries(PASOS_VIEJOS)) if (ver) assert.ok(html.includes(`${paso}: ${ver}`), paso);
  for (const k of ["ver", "piezas", "barras", "borroso"] as const) assert.ok(html.includes(`pct(f.${k}, ${PISO[k]}, ${DE_FABRICA[k]})`), k);
  assert.ok(html.includes('f.id + ":" + borroso + ":" + (foto ? foto.sello : "")') && html.includes('x.oscuro.size + "-" + x.claro.size'));
  assert.equal(claveBorroso("foto", 40, selloFoto({ oscuro: { size: 7 }, claro: { size: 9 } })), "foto:40:7-9");
  const css = leer("src", "fondo-celular.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(css, /backdrop-filter|[^-]filter:|blur\(/);
  for (const id of FONDOS) assert.ok(css.includes(`[data-fondo="${id}"]`), id);
});
