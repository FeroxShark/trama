// Fixture de tests/runner-tope.test.ts: con TRAMA_TEST_SOBRA deja una carpeta nuestra sin borrar; sin ella usa carpetaTemporal y falla.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { carpetaTemporal } from "../../temporales.mjs";

test("crea su carpeta", () => {
  if (process.env.TRAMA_TEST_SOBRA) mkdtempSync(path.join(os.tmpdir(), "pa-juego-"));
  else {
    carpetaTemporal("pa-juego-");
    throw new Error("falla a propósito");
  }
});
