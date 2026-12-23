// Pasar de una foto a otra en el visor: el dedo, las que llegan de más arriba y un solo visor para todas.
// Con la app abierta: scripts/prueba-galeria.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pasoDeDedo, sumarAnteriores, type FotoGaleria } from "../src/hilo/visor-zoom.ts";

test("dedo: pasa por distancia o de un tirón; apenas, o volviendo, no", () => {
  assert.equal(pasoDeDedo(-200, 0, 412), 1);
  assert.equal(pasoDeDedo(200, 0, 412), -1);
  assert.equal(pasoDeDedo(-40, -0.8, 412), 1);
  assert.equal(pasoDeDedo(-40, 0, 412), null);
  assert.equal(pasoDeDedo(-200, 0.8, 412), null);
  assert.equal(pasoDeDedo(-5, -2, 412), null);
});

test("las que llegan de más arriba entran adelante, sin repetir un archivo ya visto", () => {
  const a = (ruta: string): FotoGaleria => ({ clave: `r:${ruta}`, ruta });
  const b = (src: string, clave = src): FotoGaleria => ({ clave, src });
  const viejas = [b("data:2", "b:1"), a("/x.png")];
  const nuevas = [a("/x.png"), b("data:0"), a("/y.png"), b("data:2", "b:9"), a("/x.png")];
  assert.deepEqual(sumarAnteriores(viejas, nuevas).map((f) => f.ruta ?? f.src), ["data:0", "/y.png", "data:2", "/x.png"]);
  assert.deepEqual(sumarAnteriores(viejas, viejas), viejas);
});

test("un solo visor de fotos: nadie más dibuja una imagen a pantalla completa", () => {
  const src = path.join(import.meta.dirname, "..", "src");
  const archivos = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));
  const con = (que: RegExp) => archivos.filter((f) => que.test(readFileSync(path.join(src, f), "utf8"))).map((f) => path.basename(f)).sort();
  assert.deepEqual(con(/<MarcoVisor\b/), ["VisorArchivo.tsx", "VisorImagen.tsx"]);
  assert.deepEqual(con(/<Visor\b|function Visor\b/), []);
});
