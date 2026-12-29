import assert from "node:assert/strict";
import { test } from "node:test";
import { ALTO_MINIMO_REM, faltaAlto } from "../src/hilo/sin-alto.ts";

test("la escena se recoge sólo cuando al chat le falta alto, a la escala de la letra", () => {
  assert.equal(faltaAlto(250, 15), true);
  assert.equal(faltaAlto(650, 16), false);
  assert.equal(faltaAlto(ALTO_MINIMO_REM * 16, 16), false);
  assert.equal(faltaAlto(ALTO_MINIMO_REM * 16, 17), true);
  // Todavía sin medir: no se recoge por las dudas.
  assert.equal(faltaAlto(0, 16), false);
});
