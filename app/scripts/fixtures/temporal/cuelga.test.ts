// Fixture de tests/runner-tope.test.ts: lo corre scripts/test.mjs con TRAMA_TEST_DIR (no es un test del proyecto).
import { test } from "node:test";
import { ensuciar } from "./ensuciar.ts";

test("se cuelga con una carpeta hecha", () => {
  ensuciar();
  for (;;) {
    /* no cede */
  }
});
