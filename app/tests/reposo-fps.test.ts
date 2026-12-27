// La repetición de una sola medida de cuadros por segundo que sale del rango (scripts/reposo-fps.mjs, tarjeta 3412).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fpsConReintento } from "../scripts/reposo-fps.mjs";

const medida = (canto_fps: number | null, gira_fps: number, rafs_s = 60) => ({ canto_fps, gira_fps, rafs_s });

test("una medida mala seguida de una buena repite la vista una sola vez y pasa, mostrando las dos medidas", async () => {
  const medidas = [medida(52.3, 52.3), medida(60.1, 60.1)];
  let llamadas = 0;
  const r = await fpsConReintento(async () => medidas[llamadas++], { min: 55, max: 65 });
  assert.equal(llamadas, 2);
  assert.equal(r.repeticiones, 1);
  assert.equal(r.pasa, true);
  assert.deepEqual(r.medidas, medidas);
  assert.match(r.mensaje, /adentro del rango/);
  assert.match(r.mensaje, /52\.3/);
  assert.match(r.mensaje, /60\.1/);
  assert.match(r.mensaje, /rango 55-65/);
});

test("dos medidas malas fallan mostrando las dos, y una buena no repite", async () => {
  let llamadas = 0;
  const malas = [medida(52.3, 52.3), medida(51.8, 51.8)];
  const dosMalas = await fpsConReintento(async () => malas[llamadas++], { min: 55, max: 65 });
  assert.equal(llamadas, 2);
  assert.equal(dosMalas.repeticiones, 1);
  assert.equal(dosMalas.pasa, false);
  assert.match(dosMalas.mensaje, /luz del canto a 51\.8 fps y spinner a 51\.8 fps/);
  assert.match(dosMalas.mensaje, /52\.3 fps; spinner a 52\.3 fps; rango 55-65.*→.*51\.8 fps/);

  llamadas = 0;
  const buena = await fpsConReintento(async () => (llamadas++, medida(null, 60.1)), { min: 55, max: 65 });
  assert.equal(llamadas, 1);
  assert.equal(buena.repeticiones, 0);
  assert.equal(buena.pasa, true);
  assert.doesNotMatch(buena.mensaje, /luz del canto/);
});

test("el piso se ajusta a la medición cuando rAF baja de 58 Hz", async () => {
  const r = await fpsConReintento(async () => medida(52, 52, 50), {
    min: (m) => (m.rafs_s < 58 ? Math.floor(m.rafs_s * 0.88) : 55),
    max: 65,
  });
  assert.equal(r.repeticiones, 0);
  assert.equal(r.pasa, true);
  assert.match(r.mensaje, /rango 44-65/);
});
