import assert from "node:assert/strict";
import { test } from "node:test";
import { filoTocado, MARGEN_FILO, TOQUE_FILO, type Zona } from "../src/filos-logica.ts";

const z: Zona = { izq: 0, der: 412, arriba: 52, abajo: 740 };
const medio = (z.arriba + z.abajo) / 2;

test("al lado de la agarradera cada filo se toca en 44 px", () => {
  assert.equal(filoTocado(TOQUE_FILO, medio, z), "lista");
  assert.equal(filoTocado(TOQUE_FILO + 1, medio, z), null);
  assert.equal(filoTocado(z.der - TOQUE_FILO, medio, z), "mision");
  assert.equal(filoTocado(z.der - TOQUE_FILO - 1, medio, z), null);
});

test("lejos de la agarradera sólo cuenta el margen, que no tiene texto", () => {
  assert.equal(filoTocado(MARGEN_FILO, 100, z), "lista");
  assert.equal(filoTocado(MARGEN_FILO + 1, 100, z), null);
  assert.equal(filoTocado(z.der - 2, 700, z), "mision");
});

test("ni la cabecera ni la caja de escribir abren un costado", () => {
  assert.equal(filoTocado(2, 30, z), null);
  assert.equal(filoTocado(z.der - 2, 800, z), null);
});
