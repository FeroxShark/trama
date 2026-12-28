// Un GIF (o WebP) animado se reconoce por sus bytes, con mime o sin él, y no se confunde con una imagen quieta.
// Un GIF de dos cuadros, armado a mano, tiene que seguir siendo GIF con los mismos bytes: lo que se baja y se
// comparte sale de esos bytes. Sin DOM: rutas y bytes inventados.
import assert from "node:assert/strict";
import { test } from "node:test";
import { esAnimada, esAnimadaDatos, extensionAnimada } from "../src/imagen-animada.ts";

/** Un GIF89a de 1×1 con dos cuadros (cada uno, un bloque de imagen mínimo). */
function gifDeDosCuadros(): Uint8Array {
  const cuadro = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x44, 0x01, 0x00];
  return Uint8Array.from([...Buffer.from("GIF89a"), 1, 0, 1, 0, 0x00, 0, 0, ...cuadro, ...cuadro, 0x3b]);
}

/** Un WebP con cabecera VP8X: `flags` es el byte 20 (bit 0x02 = animación). */
function webpVp8x(flags: number): Uint8Array {
  const b = new Uint8Array(32);
  b.set(Buffer.from("RIFF"), 0);
  b.set(Buffer.from("WEBP"), 8);
  b.set(Buffer.from("VP8X"), 12);
  b[20] = flags;
  return b;
}

test("un GIF de dos cuadros es animado y sigue siendo GIF con los mismos bytes", () => {
  const gif = gifDeDosCuadros();
  assert.equal(esAnimada("image/gif", gif), true);
  const datos = Buffer.from(gif).toString("base64");
  assert.equal(esAnimadaDatos({ mime: "image/gif", datos }), true);
  assert.equal(extensionAnimada("image/gif"), "gif");
  // Los bytes que salen del base64 son los del archivo, sin tocar.
  assert.deepEqual(new Uint8Array(Buffer.from(datos, "base64")), gif);
});

test("un WebP con animación cuenta como animado; uno quieto no", () => {
  assert.equal(esAnimada("image/webp", webpVp8x(0x02)), true);
  assert.equal(esAnimada("image/webp", webpVp8x(0x00)), false);
  assert.equal(extensionAnimada("image/webp"), "webp");
});

test("una foto o un PNG no son animados", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  assert.equal(esAnimada("image/png", png), false);
  assert.equal(esAnimada("image/jpeg", Uint8Array.from([0xff, 0xd8, 0xff])), false);
  assert.equal(esAnimadaDatos({ mime: "image/jpeg", datos: "/9j/4AAQ" }), false);
});

test("datos rotos no lanzan y no son animados", () => {
  assert.equal(esAnimadaDatos({ mime: "image/gif", datos: "@@@@" }), false);
  assert.equal(esAnimada("image/gif", new Uint8Array(0)), false);
});
