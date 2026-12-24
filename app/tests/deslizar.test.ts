import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DURACION_MAX,
  DURACION_MIN,
  UMBRAL_FINAL,
  UMBRAL_TOMA,
  VELOCIDAD_ENVION,
  alcanceGesto,
  cajaSeLoQueda,
  curvaFinal,
  desplazamientoGesto,
  destinoAlSoltar,
  duracionFinal,
  progresoLista,
  repartoGesto,
  tomarGesto,
  velocidadFinal,
} from "../src/deslizar.ts";

test("toma el gesto a los 12 px sólo si el costado domina sobre lo vertical", () => {
  assert.equal(tomarGesto(11, 0), "esperar");
  assert.equal(tomarGesto(UMBRAL_TOMA, 4), "tomar");
  assert.equal(tomarGesto(-12, 8), "tomar");
  assert.equal(tomarGesto(12, 9), "esperar");
  assert.equal(tomarGesto(-14, -10), "esperar");
});

test("un movimiento claramente vertical es del navegador; una diagonal sigue esperando", () => {
  assert.equal(tomarGesto(3, 12), "ceder");
  assert.equal(tomarGesto(8, 12), "ceder");
  assert.equal(tomarGesto(9, 12), "esperar");
  assert.equal(tomarGesto(6, 6), "esperar");
});

test("tomar el gesto no da salto: nada hasta el umbral y desde ahí sigue al dedo 1 a 1", () => {
  assert.equal(desplazamientoGesto(5), 0);
  assert.equal(desplazamientoGesto(UMBRAL_TOMA), 0);
  assert.equal(desplazamientoGesto(48), 36);
  assert.equal(desplazamientoGesto(200), 188);
  assert.equal(desplazamientoGesto(-200), -188);
  // Continuo y creciente: nunca retrocede y cada píxel del dedo mueve un píxel.
  let antes = 0;
  for (let dx = 0; dx <= 80; dx++) {
    const d = desplazamientoGesto(dx);
    assert.ok(d >= antes - 1e-9, `retrocede en ${dx}`);
    assert.ok(d - antes <= 1, `salta en ${dx}`);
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

test("al soltar, un envión decide por su sentido y sin envión manda la mitad", () => {
  assert.equal(destinoAlSoltar(0.1, VELOCIDAD_ENVION), 1);
  assert.equal(destinoAlSoltar(0.9, -VELOCIDAD_ENVION), 0);
  assert.equal(destinoAlSoltar(0.6, 0.05), 1);
  assert.equal(destinoAlSoltar(0.4, 0.05), 0);
  assert.equal(destinoAlSoltar(0.7, -0.05), 1);
  assert.equal(destinoAlSoltar(UMBRAL_FINAL + 0.01, 0), 1);
  assert.equal(destinoAlSoltar(UMBRAL_FINAL, 0), 0);
  assert.ok(VELOCIDAD_ENVION <= 0.2);
});

test("un deslizamiento corto y lento alcanza si trae un envión normal de pulgar", () => {
  // 90 px en 300 ms: 0.30 px/ms, con p apenas 0.2 de pantalla.
  assert.equal(destinoAlSoltar(0.2, 0.3), 1);
  // 70 px en 300 ms (0.23): todavía alcanza.
  assert.equal(destinoAlSoltar(0.15, 0.23), 1);
  // Muy lento y corto vuelve.
  assert.equal(destinoAlSoltar(0.2, 0.1), 0);
});

test("la duración va de 110 a 300 ms según lo que falta", () => {
  assert.equal(duracionFinal(0.5, 1, 0, 400), 244);
  assert.equal(duracionFinal(0, 1, 0, 400), DURACION_MAX);
  assert.equal(duracionFinal(1, 1, 0, 400), DURACION_MIN);
  assert.equal(duracionFinal(0.4, 0, 0, 400), 230);
});

test("si el dedo ya iba rápido hacia el destino, termina antes (nunca menos de 110 ms)", () => {
  assert.equal(duracionFinal(0.8, 1, 2, 400), DURACION_MIN);
  assert.ok(duracionFinal(0.2, 1, 2, 400) < duracionFinal(0.2, 1, 0, 400));
  // Un envión en contra no alarga ni acorta: cuenta como sin velocidad.
  assert.equal(duracionFinal(0.2, 1, -2, 400), duracionFinal(0.2, 1, 0, 400));
});

test("la curva del final arranca con la velocidad del dedo y frena", () => {
  const y1 = (c: string) => Number(/cubic-bezier\(0\.2, ([0-9.]+), 0\.2, 1\)/.exec(c)?.[1]);
  const quieto = y1(curvaFinal(0, 1, 0, 400, 300));
  const suave = y1(curvaFinal(0, 1, 0.5, 400, 300));
  const rapido = y1(curvaFinal(0, 1, 1.5, 400, 300));
  assert.ok(quieto > 0 && quieto < suave && suave < rapido);
  // Si el dedo venía en contra, arranca suave como si estuviera quieto.
  assert.equal(y1(curvaFinal(0, 1, -1, 400, 300)), quieto);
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
  assert.equal(duracionFinal(-0.5, -1, 0, 400), 244);
  assert.ok(duracionFinal(-0.2, -1, -2, 400) < duracionFinal(-0.2, -1, 0, 400));
});

test("el arrastre sobre una caja se reparte con la página cuando la caja llega a su tope", () => {
  assert.deepEqual(repartoGesto(-50, 0, 300), { scrollLeft: 50, dxPagina: 0 });
  assert.deepEqual(repartoGesto(-80, 280, 300), { scrollLeft: 300, dxPagina: -60 });
  assert.deepEqual(repartoGesto(-80, 300, 300), { scrollLeft: 300, dxPagina: -80 });
  assert.deepEqual(repartoGesto(30, 0, 300), { scrollLeft: 0, dxPagina: 30 });
  assert.deepEqual(repartoGesto(30, 300, 300), { scrollLeft: 270, dxPagina: 0 });
});

test("un bloque de código o una tabla se queda con el dedo mientras le quede lugar hacia ese lado", () => {
  const caja = { scrollWidth: 800, clientWidth: 380 };
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 0 }, -20), true);
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 0 }, 20), false);
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 420 }, -20), false);
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 420 }, 20), true);
});
