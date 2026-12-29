// Qué pasa con los avisos que aparecen en un chat (src/hilo/avisos-llegada-logica.ts): cuándo se anima y cuántos cuenta la cápsula.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cuantosAvisos, estaMirando, PRESENTE_MS, queEs, repartir, turno } from "../src/hilo/avisos-llegada-logica.ts";
import { MARGEN_LLEGADA, type Sistema } from "../src/hilo/sistema-logica.ts";

const ABIERTO = Date.parse("2026-12-29T10:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const base = { desde: ABIERTO, visto: ABIERTO - 6 * 3600_000, mirando: true, alAbrir: false };

test("sólo cuenta como mirando con la ventana a la vista, con el foco y un gesto reciente", () => {
  const o = { visible: true, foco: true, quieto: 0 };
  assert.equal(estaMirando(o), true);
  assert.equal(estaMirando({ ...o, visible: false }), false);
  assert.equal(estaMirando({ ...o, foco: false }), false);
  assert.equal(estaMirando({ ...o, quieto: PRESENTE_MS }), false);
});

test("se anima sólo lo que llega a la vista; lo que llegó sin mirar queda sin ver", () => {
  assert.equal(queEs(iso(ABIERTO + 9000), base), "vivo");
  assert.equal(queEs(iso(ABIERTO + 9000), { ...base, mirando: false }), "sinVer");
});

test("chat recién abierto: lo posterior a la última vez que se miró queda sin ver, sin animarse", () => {
  const hace2h = iso(ABIERTO - 2 * 3600_000);
  assert.equal(queEs(hace2h, { ...base, alAbrir: true }), "sinVer");
  // La lectura fresca llega después de la guardada: lo mismo.
  assert.equal(queEs(hace2h, base), "sinVer");
  assert.equal(queEs(iso(base.visto - 1000), { ...base, alAbrir: true }), "visto");
  assert.equal(queEs(iso(base.visto + MARGEN_LLEGADA - 1), { ...base, alAbrir: true }), "visto");
  assert.equal(queEs(hace2h, { ...base, alAbrir: true, visto: null }), "visto");
  assert.equal(queEs(iso(ABIERTO), { ...base, alAbrir: true, visto: ABIERTO }), "visto");
  assert.equal(queEs(null, { ...base, alAbrir: true }), "visto");
});

test("uno o dos vuelan; tres o más juntos, uno solo que dice cuántos", () => {
  const n = (...ns: number[]) => ns.map((x, i) => ({ n: x, i }));
  assert.deepEqual(repartir(n(1)).map((r) => [r.vuela, r.cuantos]), [[true, 1]]);
  assert.deepEqual(repartir(n(1, 1)).map((r) => r.vuela), [true, true]);
  assert.deepEqual(repartir(n(1, 1, 1)).map((r) => [r.vuela, r.cuantos]), [[false, 0], [false, 0], [true, 3]]);
  // Un solo renglón con la tanda de nueve workers.
  assert.deepEqual(repartir(n(9)).map((r) => [r.vuela, r.cuantos]), [[true, 9]]);
  assert.equal(repartir(n(...Array(9).fill(1))).filter((r) => r.vuela).length, 1);
  assert.deepEqual(repartir([]), []);
});

test("lo que llega en pleno vuelo no hace cola: suma al que está volando", () => {
  let t = turno(null, 1, 0, 1000);
  assert.equal(t.vuela, true);
  for (let i = 1; i <= 8; i++) {
    t = turno(t.vuelo, 1, i * 100, 1000);
    assert.equal(t.vuela, false);
  }
  assert.equal(t.vuelo.total, 9);
  t = turno(t.vuelo, 1, 1000, 1000);
  assert.deepEqual([t.vuela, t.vuelo.total], [true, 1]);
});

test("la tanda de workers cuenta uno por cada uno", () => {
  const trabajos = [{}, {}, {}];
  assert.equal(cuantosAvisos({ tipo: "linea", clase: "aviso", aviso: { trabajos } } as unknown as Sistema), 3);
  assert.equal(cuantosAvisos({ tipo: "linea", clase: "aviso", aviso: { trabajos: [] } } as unknown as Sistema), 1);
  assert.equal(cuantosAvisos({ tipo: "tarjeta", clase: "tarea" } as unknown as Sistema), 1);
});
