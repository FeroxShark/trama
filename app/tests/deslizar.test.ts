import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALCANCE_MS,
  ASOMA,
  DURACION_MAX,
  DURACION_MIN,
  GOMA_MAX,
  UMBRAL_FINAL,
  UMBRAL_TOMA,
  VELOCIDAD_ENVION,
  alcanceGesto,
  asomaGesto,
  atraso,
  cajaSeLoQueda,
  conGoma,
  curvaFinal,
  destinoAlSoltar,
  duracionFinal,
  progresoLista,
  sinGoma,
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

test("el panel acompaña desde los primeros px de costado, antes de tomar el gesto, y no con un scroll", () => {
  assert.equal(asomaGesto(ASOMA - 1, 0), false);
  assert.equal(asomaGesto(ASOMA, 0), true);
  assert.equal(asomaGesto(-12, -9), true);
  assert.equal(asomaGesto(-140, -170), false);
  assert.equal(asomaGesto(3, 40), false);
});

test("al empezar a seguir no salta: debe todo lo que el dedo llevaba y en 90 ms no debe nada", () => {
  assert.equal(atraso(-20, 0), -20);
  assert.equal(atraso(-20, ALCANCE_MS), 0);
  assert.equal(atraso(-20, ALCANCE_MS * 3), 0);
  let antes = 20;
  for (let ms = 1; ms <= ALCANCE_MS; ms++) {
    const debe = atraso(20, ms);
    assert.ok(debe <= antes && debe >= 0, `crece en ${ms}`);
    antes = debe;
  }
  assert.equal(atraso(0, 10), 0);
});

test("en un tope cede cada vez menos, nunca más que la goma, y adentro no cambia nada", () => {
  assert.equal(conGoma(0.5, 400, 0, 1), 0.5);
  assert.equal(conGoma(1, 400, 0, 1), 1);
  const cede = (px: number) => (conGoma(1 + px / 400, 400, 0, 1) - 1) * 400;
  assert.ok(cede(40) > 8 && cede(40) < 40);
  assert.ok(cede(240) > cede(40) && cede(240) < GOMA_MAX);
  assert.ok(cede(1e5) < GOMA_MAX);
  // Del otro lado, igual y con signo.
  assert.ok(Math.abs((conGoma(-0.6, 400, 0, 1) - 0) * 400 + cede(240)) < 1e-9);
});

test("lo pasado de una punta se agarra en el aire sin saltar", () => {
  for (const p of [1.02, 1.08, -1.1]) {
    const [min, max] = p > 0 ? [0, 1] : [-1, 0];
    assert.ok(Math.abs(conGoma(sinGoma(p, 400), 400, min, max) - p) < 1e-9, `salta en ${p}`);
  }
  assert.equal(sinGoma(0.4, 400), 0.4);
});

test("el progreso sigue al dedo y se queda dentro de la lista", () => {
  assert.equal(progresoLista(0, 100, 400), 0.25);
  assert.equal(progresoLista(1, -100, 400), 0.75);
  assert.equal(progresoLista(0, -50, 400), 0);
  assert.equal(progresoLista(1, 50, 400), 1);
  assert.equal(progresoLista(0.5, 100, 0), 0.5);
});

test("la velocidad es la de los últimos 80 ms y 0 si el dedo estuvo quieto", () => {
  const rapido = [{ t: 0, x: 100 }, { t: 40, x: 140 }, { t: 90, x: 190 }, { t: 100, x: 200 }];
  assert.equal(velocidadFinal(rapido, 100), 1);
  const quieto = [{ t: 0, x: 100 }, { t: 40, x: 140 }];
  assert.equal(velocidadFinal(quieto, 300), 0);
  const izquierda = [{ t: 0, x: 200 }, { t: 50, x: 150 }];
  assert.equal(velocidadFinal(izquierda, 50), -1);
});

test("si el navegador juntó todo el recorrido en un movimiento, el envión se mide desde el anterior", () => {
  assert.ok(velocidadFinal([{ t: 0, x: 0 }, { t: 260, x: -120 }], 262) < -VELOCIDAD_ENVION);
  // Quieto antes de soltar: sigue siendo cero.
  assert.equal(velocidadFinal([{ t: 0, x: 0 }, { t: 100, x: -120 }], 260), 0);
});

test("si el dedo dio la vuelta al final cuenta sólo la vuelta, y el temblor de levantarlo no", () => {
  const vuelta = [{ t: 0, x: 100 }, { t: 30, x: 160 }, { t: 50, x: 180 }, { t: 60, x: 170 }, { t: 70, x: 160 }];
  assert.equal(velocidadFinal(vuelta, 70), -1);
  const temblor = [{ t: 0, x: 100 }, { t: 30, x: 130 }, { t: 60, x: 160 }, { t: 70, x: 158 }];
  assert.ok(velocidadFinal(temblor, 70) > 0.5);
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

test("si al final el dedo vuelve, gana la vuelta aunque venga despacio", () => {
  // Salió del chat, pasó la mitad hacia la lista y vuelve a 0,12 px/ms.
  assert.equal(destinoAlSoltar(0.65, -0.12, 400, 0), 0);
  // Lo mismo hacia Misión.
  assert.equal(destinoAlSoltar(-0.65, 0.12, 400, 0), 0);
  // Y desde la lista yéndose al chat.
  assert.equal(destinoAlSoltar(0.35, 0.12, 400, 1), 1);
});

test("sin envión mira un poco más adelante: cerca de la mitad y avanzando, cambia", () => {
  assert.equal(destinoAlSoltar(0.48, 0.12, 400, 0), 1);
  assert.equal(destinoAlSoltar(0.45, 0.12, 400, 0), 0);
  assert.equal(destinoAlSoltar(0.48, 0, 400, 0), 0);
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
  // Con lugar para frenar, dura 2,5 veces lo que tardaría a esa velocidad: la curva arranca igual que el dedo.
  assert.equal(duracionFinal(0.6, 1, 2, 400), 200);
  assert.equal(duracionFinal(0.75, 1, 2, 400), 125);
  assert.ok(duracionFinal(0.4, 1, 2, 400) < duracionFinal(0.4, 1, 0, 400));
  // Un envión en contra no alarga ni acorta: cuenta como sin velocidad.
  assert.equal(duracionFinal(0.4, 1, -2, 400), duracionFinal(0.4, 1, 0, 400));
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
  assert.ok(duracionFinal(-0.4, -1, -2, 400) < duracionFinal(-0.4, -1, 0, 400));
});

test("un bloque de código o una tabla se queda con el dedo mientras le quede lugar hacia ese lado", () => {
  const caja = { scrollWidth: 800, clientWidth: 380 };
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 0 }, -20), true);
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 0 }, 20), false);
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 420 }, -20), false);
  assert.equal(cajaSeLoQueda({ ...caja, scrollLeft: 420 }, 20), true);
});
