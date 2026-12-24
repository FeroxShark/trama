// Fixture de tests/runner-tope.test.ts: lo corre scripts/test.mjs con TRAMA_TEST_DIR (no es un test del proyecto).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ensuciar } from "./ensuciar.ts";

test("falla y deja una carpeta", () => {
  ensuciar();
  assert.fail("a propósito");
});
