// Qué le dice cada vista al motor sobre lo que se está escribiendo (src/hilo/escribiendo.ts), con relojes inyectados.
import assert from "node:assert/strict";
import test from "node:test";
import { crearEscribiendo, DEMORA_MS, REPETIR_MS } from "../src/hilo/escribiendo.ts";

test("dice sólo lo que cambió, sin el texto, y lo repite mientras siga", () => {
  const cajas = new Set<string>();
  const dichos: [string, boolean][] = [];
  const relojes = new Map<number, { ms: number; f: () => void }>();
  let n = 0;
  const cambio = crearEscribiendo({
    claves: () => cajas,
    decir: (sid, hay) => void dichos.push([sid, hay]),
    poner: (ms, f) => (relojes.set(++n, { ms, f }), n),
    soltar: (r) => void relojes.delete(r as number),
  });
  const pasar = (ms: number) => {
    for (const [k, r] of [...relojes]) if (r.ms === ms) (relojes.delete(k), r.f());
    return dichos.splice(0);
  };
  cajas.add("lider:a");
  cajas.add("lider-nuevo");
  cambio();
  cambio();
  assert.equal(relojes.size, 1, "teclear seguido es un solo aviso");
  assert.deepEqual(pasar(DEMORA_MS), [["a", true]]);
  cambio();
  assert.deepEqual(pasar(DEMORA_MS), []);
  cajas.add("lider:pc:b");
  cambio();
  assert.deepEqual(pasar(DEMORA_MS), [["pc:b", true]]);
  assert.deepEqual(pasar(REPETIR_MS), [["a", true], ["pc:b", true]]);
  cajas.clear();
  cambio();
  assert.deepEqual(pasar(DEMORA_MS), [["a", false], ["pc:b", false]]);
  assert.equal(relojes.size, 0, "sin nada escrito no queda ningún reloj");
});
