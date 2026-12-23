import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DURACION_MAX,
  DURACION_MIN,
  UMBRAL_TOMA,
  VELOCIDAD_ENVION,
  alcanceGesto,
  cajaSeLoQueda,
  desplazamientoGesto,
  destinoAlSoltar,
  duracionFinal,
  progresoLista,
  tomarGesto,
  velocidadFinal,
} from "../src/deslizar.ts";

test("toma el gesto a los 8 px si es más horizontal que vertical", () => {
  assert.equal(tomarGesto(7, 0), "esperar");
  assert.equal(tomarGesto(UMBRAL_TOMA, 3), "tomar");
  assert.equal(tomarGesto(-9, 4), "tomar");
});

test("un movimiento más vertical que horizontal es del navegador", () => {
  assert.equal(tomarGesto(3, 9), "ceder");
  assert.equal(tomarGesto(8, 8), "ceder");
  assert.equal(tomarGesto(4, 5), "esperar");
});

test("tomar el gesto no da salto: nada hasta el umbral y 1 a 1 pasado el tramo de alcance", () => {
  assert.equal(desplazamientoGesto(5), 0);
  assert.equal(desplazamientoGesto(UMBRAL_TOMA), 0);
  assert.equal(desplazamientoGesto(48), 48);
  assert.equal(desplazamientoGesto(200), 200);
  assert.equal(desplazamientoGesto(-200), -200);
  // Continuo y creciente: nunca retrocede de un cuadro al siguiente.
  let antes = 0;
  for (let dx = 0; dx <= 80; dx++) {
    const d = desplazamientoGesto(dx);
    assert.ok(d >= antes - 1e-9, `retrocede en ${dx}`);
    assert.ok(d - antes <= 1.5, `salta en ${dx}`);
    antes = d;
  }
});

test("el progreso sigue al dedo y se queda dentro de la lista", () => {
  assert.equal(progresoLista(0, 100, 400), 0.25);
  assert.equal(progresoLista(1, -100, 400), 0.75);
  assert.equal(progresoLista(0, -50, 400), 0);
  assert.equal(progresoLista(1, 50, 400), 1);
  assert.equal(progresoLista(0.5, 100, 0), 0.5);
});

test("la velocidad es la de los últimos 100 ms y 0 si el dedo estuvo quieto", () => {
  const rapido = [{ t: 0, x: 100 }, { t: 40, x: 140 }, { t: 90, x: 190 }, { t: 100, x: 200 }];
  assert.equal(velocidadFinal(rapido, 100), 1);
  const quieto = [{ t: 0, x: 100 }, { t: 40, x: 140 }];
  assert.equal(velocidadFinal(quieto, 300), 0);
  const izquierda = [{ t: 0, x: 200 }, { t: 50, x: 150 }];
  assert.equal(velocidadFinal(izquierda, 50), -1);
});

test("al soltar, un envión decide por su sentido y sin envión la mitad", () => {
  assert.equal(destinoAlSoltar(0.1, VELOCIDAD_ENVION), 1);
  assert.equal(destinoAlSoltar(0.9, -VELOCIDAD_ENVION), 0);
  assert.equal(destinoAlSoltar(0.7, 0.1), 1);
  assert.equal(destinoAlSoltar(0.3, 0.1), 0);
  assert.equal(destinoAlSoltar(0.7, -0.1), 1);
  assert.equal(destinoAlSoltar(0.5, 0), 0);
});

test("la duración va de 150 a 300 ms según lo que falta", () => {
  assert.equal(duracionFinal(0.5, 1, 0, 400), 225);
  assert.equal(duracionFinal(0, 1, 0, 400), DURACION_MAX);
  assert.equal(duracionFinal(1, 1, 0, 400), DURACION_MIN);
  assert.equal(duracionFinal(0.4, 0, 0, 400), 210);
});

test("si el dedo ya iba rápido hacia el destino, termina antes (nunca menos de 150 ms)", () => {
  assert.equal(duracionFinal(0.8, 1, 2, 400), DURACION_MIN);
  assert.ok(duracionFinal(0.2, 1, 2, 400) < duracionFinal(0.2, 1, 0, 400));
  // Un envión en contra no alarga ni acorta: cuenta como sin velocidad.
  assert.equal(duracionFinal(0.2, 1, -2, 400), duracionFinal(0.2, 1, 0, 400));
});

const LOS_DOS = { lista: true, mision: true };

test("desde el chat se va a los dos costados; desde un costado sólo se vuelve al chat", () => {
  assert.deepEqual(alcanceGesto(0, LOS_DOS), { min: -1, max: 1 });
  assert.deepEqual(alcanceGesto(1, LOS_DOS), { min: 0, max: 1 });
  assert.deepEqual(alcanceGesto(-1, LOS_DOS), { min: -1, max: 0 });
  assert.deepEqual(alcanceGesto(-0.4, LOS_DOS), { min: -1, max: 0 });
  // El mismo gesto no pasa de Misión a la lista aunque el dedo cruce la pantalla.
  assert.equal(progresoLista(-1, 900, 400, -1, 0), 0);
});

test("sin nada en Misión, hacia ese lado no se mueve", () => {
  assert.deepEqual(alcanceGesto(0, { lista: true, mision: false }), { min: 0, max: 1 });
  assert.equal(progresoLista(0, -200, 400, 0, 1), 0);
});

test("Misión sigue al dedo y al soltar decide igual que la lista", () => {
  assert.equal(progresoLista(0, -100, 400, -1, 1), -0.25);
  assert.equal(destinoAlSoltar(-0.3, 0), 0);
  assert.equal(destinoAlSoltar(-0.7, 0), -1);
  assert.equal(destinoAlSoltar(-0.1, -VELOCIDAD_ENVION), -1);
  assert.equal(destinoAlSoltar(-0.9, VELOCIDAD_ENVION), 0);
  assert.equal(duracionFinal(-0.5, -1, 0, 400), 225);
  assert.ok(duracionFinal(-0.2, -1, -2, 400) < duracionFinal(-0.2, -1, 0, 400));
});

test("un bloque de código o una tabla se queda con el dedo mientras le quede lugar hacia ese lado", () => {
  const caja = { scrollWidth: 800, clientWidth: 380 };
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 0 }, -20), true);
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 0 }, 20), false);
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 420 }, -20), false);
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 420 }, 20), true);
});
