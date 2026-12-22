// El aviso semanal de ideas para repasar (src/aviso-repaso.ts): uno por semana, sólo con más de 10, y el interruptor de Ajustes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { avisarRepaso, cambiarAvisarRepaso, crearAvisoRepaso } from "../src/aviso-repaso.ts";

const HORA = 3_600_000;
const DIA = 24 * HORA;

test("avisa una vez por semana aunque se mire cada hora, y sólo con más de 10", async () => {
  let ahora = Date.parse("2026-12-22T10:00:00Z");
  let ultimo: number | null = null;
  let n = 10;
  let cuentas = 0;
  let si = true;
  const avisos: number[] = [];
  const mirar = crearAvisoRepaso({ prendido: () => si, ultimo: { leer: () => ultimo, guardar: (x) => void (ultimo = x) }, contar: async () => (cuentas++, n), notificar: (x) => void avisos.push(x), ahora: () => ahora });
  const horas = async (h: number) => {
    for (let i = 0; i < h; i++, ahora += HORA) await mirar();
  };
  await horas(24);
  assert.deepEqual([avisos.length, cuentas], [0, 1]);
  n = 11;
  await horas(24 * 7);
  assert.deepEqual(avisos, [11]);
  await horas(24 * 7);
  assert.deepEqual(avisos, [11, 11]);
  si = false;
  await horas(24 * 21);
  assert.equal(avisos.length, 2);
  assert.ok(cuentas <= 4, `leyó el tablero ${cuentas} veces`);
});

test("si leer el tablero falla no avisa y se vuelve a intentar", async () => {
  let ultimo: number | null = null;
  let falla = true;
  let avisos = 0;
  const mirar = crearAvisoRepaso({
    prendido: () => true,
    ultimo: { leer: () => ultimo, guardar: (x) => void (ultimo = x) },
    contar: async () => {
      if (falla) throw new Error("sin CLI");
      return 40;
    },
    notificar: () => void avisos++,
    ahora: () => 100 * DIA,
  });
  assert.equal(await mirar(), false);
  assert.equal(ultimo, null);
  falla = false;
  // Dos miradas a la vez son un solo aviso.
  assert.deepEqual(await Promise.all([mirar(), mirar()]), [true, false]);
  assert.equal(avisos, 1);
});

test("viene prendido y se apaga", () => {
  assert.equal(avisarRepaso(), true);
  cambiarAvisarRepaso(false);
  assert.equal(avisarRepaso(), false);
});
