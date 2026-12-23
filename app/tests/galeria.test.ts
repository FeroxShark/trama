// Pasar de una foto a otra en el visor: la rueda (una por gesto), el dedo, las que llegan de más arriba y un solo visor para todas.
// Con la app abierta: scripts/prueba-galeria.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PAUSA_GESTO, pasoDeDedo, ruedaDeVisor, sumarAnteriores, type FotoGaleria, type GestoRueda } from "../src/hilo/visor-zoom.ts";

/** Una tanda de eventos de rueda, `cada` ms: qué hizo cada uno. */
function tanda(deltas: number[], { pasa = true, ctrl = false, cada = 16, desde = 1000, antes = null as GestoRueda | null } = {}) {
  let gesto = antes;
  const acciones = deltas.map((delta, i) => {
    const r = ruedaDeVisor(gesto, { delta, ahora: desde + i * cada, pasa, ctrl });
    gesto = r.gesto;
    return r.accion;
  });
  return { acciones, gesto };
}

test("rueda: un diente pasa una, hacia abajo la siguiente y hacia arriba la anterior", () => {
  assert.deepEqual(tanda([120]).acciones, [1]);
  assert.deepEqual(tanda([-120]).acciones, [-1]);
});

test("rueda: un gesto de trackpad con inercia pasa una sola, no cinco", () => {
  const { acciones } = tanda([4, 12, 30, 48, 60, 60, 44, 30, 22, 14, 9, 5, 3, 2, 1, ...Array<number>(40).fill(8)]);
  assert.equal(acciones.filter((a) => a !== null).length, 1);
});

test("rueda: pasada la pausa es otro gesto y vuelve a pasar", () => {
  const uno = tanda([120]);
  assert.deepEqual(tanda([120], { desde: 1000 + PAUSA_GESTO + 1, antes: uno.gesto }).acciones, [1]);
});

test("rueda: agrandada o sola agranda; el mismo impulso que la achica hasta entrar no salta de foto", () => {
  const achicando = tanda([120, 120], { pasa: false });
  assert.deepEqual(achicando.acciones, ["zoom", "zoom"]);
  assert.deepEqual(tanda([120], { desde: 1040, antes: achicando.gesto }).acciones, ["zoom"]);
});

test("rueda: Ctrl (y el pellizco del trackpad) siempre agranda", () => {
  assert.deepEqual(tanda([120, -3], { ctrl: true }).acciones, ["zoom", "zoom"]);
});

test("dedo: de costado pasa, por distancia o de un tirón; en diagonal o apenas, no", () => {
  assert.equal(pasoDeDedo(-200, 10, 400, 390), 1);
  assert.equal(pasoDeDedo(200, -10, 400, 390), -1);
  assert.equal(pasoDeDedo(-40, 0, 60, 390), 1);
  assert.equal(pasoDeDedo(-40, 0, 400, 390), null);
  assert.equal(pasoDeDedo(-120, 130, 200, 390), null);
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
  const conVisor = archivos.filter((f) => /<Visor\b|function Visor\b/.test(readFileSync(path.join(src, f), "utf8")));
  assert.deepEqual(conVisor, []);
});
