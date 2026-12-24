// Fixture de tests/runner-tope.test.ts: lo corre scripts/test.mjs con TRAMA_TEST_DIR (no es un test del proyecto).
// Seis casos (o TRAMA_TEST_CASOS) sincrónicos de 0,8 s (como los de la paridad: no ceden el hilo) y, con TRAMA_TEST_CUELGA, uno más que se cuelga sin ceder.
import { test } from "node:test";

const casos = Number(process.env.TRAMA_TEST_CASOS) || 6;
for (let i = 1; i <= casos; i++) {
  test(`caso ${i}`, () => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 800));
}
if (process.env.TRAMA_TEST_CUELGA) {
  test("se cuelga", () => {
    for (;;) {
      /* no cede */
    }
  });
}
