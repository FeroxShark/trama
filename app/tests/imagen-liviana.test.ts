// Las miniaturas de cualquier formato (imagen-jpeg.ts, imagen-gif.ts, imagen-miniatura.ts) y su guardado en disco.
import assert from "node:assert/strict";
import { readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { comprimirBase64 } from "../electron/comprimir.ts";
import { crearDiscoImagenes } from "../electron/imagen-disco.ts";
import { cuadroDeGif } from "../electron/imagen-gif.ts";
import { armarJpeg, planosDeJpeg } from "../electron/imagen-jpeg.ts";
import { leerImagenConMtime } from "../electron/imagen-local.ts";
import { medidaDeImagen, miniaturaDeImagen, ponerDiscoMiniaturas } from "../electron/imagen-miniatura.ts";

/** Una foto con ruido, para que pese: la luz sube de izquierda a derecha. */
function foto(ancho: number, alto: number, semilla = 1, extra?: Uint8Array): Buffer {
  let s = semilla;
  const y = Uint8Array.from({ length: ancho * alto }, (_, i) => ((s = (s * 48271) % 2147483647), 40 + ((i % ancho) * 150) / ancho + (s % 40)));
  const c = Math.ceil(ancho / 2), d = Math.ceil(alto / 2);
  return Buffer.from(armarJpeg({ ancho, alto, cAncho: c, cAlto: d, y, cb: new Uint8Array(c * d).fill(90), cr: new Uint8Array(c * d).fill(170) }, 92, extra));
}

/** Un GIF sin apretar (cada punto con su código y la tabla limpia seguido): `n` cuadros, el primero todo del color 1. */
function gif(ancho: number, alto: number, n: number): Buffer {
  const u16 = (v: number) => [v & 255, v >> 8];
  const partes: number[][] = [[...Buffer.from("GIF89a"), ...u16(ancho), ...u16(alto), 0xf6, 0, 0], Array.from({ length: 128 * 3 }, (_, i) => (i < 3 ? 0 : i < 6 ? [250, 20, 30][i - 3]! : i & 255))];
  for (let k = 0; k < n; k++) {
    // Con 7 bits por punto cada código ocupa un byte.
    const cod: number[] = [];
    for (let i = 0; i < ancho * alto; i++) {
      if (i % 100 === 0) cod.push(128);
      cod.push(k ? (i * 7) % 128 : 1);
    }
    cod.push(129);
    partes.push([0x2c, 0, 0, 0, 0, ...u16(ancho), ...u16(alto), 0, 7]);
    for (let i = 0; i < cod.length; i += 255) partes.push([Math.min(255, cod.length - i), ...cod.slice(i, i + 255)]);
    partes.push([0]);
  }
  partes.push([0x3b]);
  return Buffer.concat(partes.map((x) => Buffer.from(x)));
}

test("un JPEG se achica, conserva los colores y la orientación, y uno cortado no rompe nada", () => {
  const giro = Uint8Array.from([0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
  const b = foto(1600, 1200, 1, giro);
  assert.deepEqual(medidaDeImagen(b, "image/jpeg"), [1200, 1600], "de costado, como la saca el teléfono");
  const m = planosDeJpeg(b, 400)!;
  assert.deepEqual([m.ancho, m.alto], [400, 300]);
  assert.ok(Math.abs(m.y[150 * 400 + 10]! - 63) < 14 && Math.abs(m.y[150 * 400 + 390]! - 206) < 14, "la luz quedó en su lugar");
  assert.ok(Math.abs(m.cb[5000]! - 90) < 3 && Math.abs(m.cr[5000]! - 170) < 3);
  const chica = Buffer.from(armarJpeg(m, 78, m.extra));
  assert.deepEqual(medidaDeImagen(chica, "image/jpeg"), [300, 400], "la chica sigue girada");
  assert.equal(planosDeJpeg(b.subarray(0, 200), 400), null);
  assert.equal(planosDeJpeg(Buffer.from("no es"), 400), null);
});

test("GIF: el primer cuadro sólo si se pide, avisa que se mueve; sin pedirlo va entero", async () => {
  const b = gif(640, 480, 2);
  const c = cuadroDeGif(b)!;
  assert.deepEqual([c.ancho, c.alto, c.seMueve, c.opaco, ...c.rgba.subarray(0, 4)], [640, 480, true, true, 250, 20, 30, 255]);
  assert.equal(cuadroDeGif(gif(32, 32, 1))!.seMueve, false);
  assert.equal(cuadroDeGif(b.subarray(0, 5000)), null, "cortado");
  assert.equal(await miniaturaDeImagen(b, "image/gif", 320), null);
  const m = (await miniaturaDeImagen(b, "image/gif", 320, undefined, { cuadro: true }))!;
  assert.equal(m.animada, true);
  assert.deepEqual(medidaDeImagen(m.datos, m.tipo), [320, 240]);
  assert.ok(m.datos.length < b.length / 10);
});

test("guardado en disco: sirve tras reiniciar, respeta el tope, una que cambió se hace de nuevo y sin permiso no sale", async (t) => {
  const dir = carpetaTemporal("trama-minis-");
  t.after(async () => {
    ponerDiscoMiniaturas(null);
    await rm(dir, { recursive: true, force: true });
  });
  const guardado = path.join(dir, "minis");
  const TOPE = 60_000;
  const d = crearDiscoImagenes(guardado, { maxBytes: TOPE });
  ponerDiscoMiniaturas(d);
  const cuantas = async () => (await d.listo(), (await readdir(guardado).catch(() => [])).length);
  const ruta = path.join(dir, "foto.jpg");
  await writeFile(ruta, foto(1200, 900, 1));
  const zona = { plat: process.platform, home: path.join(dir, "casa"), libres: [], caches: [], tmps: [], claudes: [], hilos: path.join(dir, "estado"), real: async (r: string) => r } as never;
  const pedir = (puesta: boolean, siMtime?: number) => leerImagenConMtime(ruta, { ancho: 320, conMotivo: true, zona, puesta: async () => puesta, siMtime }) as Promise<{ datos?: string; mtime?: number; miniatura?: true; enPc?: true }>;

  const una = await pedir(true);
  assert.equal(una.miniatura, true);
  assert.equal(await cuantas(), 1);
  // Otro arranque: la clave de memoria es otra, los bytes son los mismos, y no se guarda una segunda.
  await utimes(ruta, new Date(), new Date(Date.now() - 60_000));
  assert.equal((await pedir(true)).datos, una.datos);
  assert.equal(await cuantas(), 1);

  assert.deepEqual(await pedir(false), { enPc: true }, "guardada y todo, sin permiso no se ve");
  assert.deepEqual(await pedir(false, una.mtime), { enPc: true }, "ni preguntando si cambió");

  await writeFile(ruta, foto(1200, 900, 77));
  assert.notEqual((await pedir(true)).datos, una.datos, "cambió: es la nueva");

  for (let k = 2; k < 9; k++) await miniaturaDeImagen(foto(1200, 900, k), "image/jpeg", 320);
  await d.listo();
  const pesos = await Promise.all((await readdir(guardado)).map(async (n) => (await stat(path.join(guardado, n))).size));
  assert.ok(pesos.length > 0 && pesos.length < 9 && pesos.reduce((a, x) => a + x, 0) <= TOPE, `${pesos}`);
});

test("base64 por red: vuelve a pesar lo que pesa la imagen", async () => {
  const b = foto(1200, 900, 5);
  const cuerpo = Buffer.from(JSON.stringify({ ok: true, valor: { datos: b.toString("base64") } }));
  const z = await comprimirBase64(cuerpo);
  assert.ok(z.length < b.length * 1.03, `${z.length} de ${b.length}`);
  assert.deepEqual(gunzipSync(z), cuerpo);
});
