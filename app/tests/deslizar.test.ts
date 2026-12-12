import assert from "node:assert/strict";
import { test } from "node:test";
import { direccionDeslizar } from "../src/deslizar.ts";

const inicio = { x: 150, y: 100 };

test("reconoce un deslizamiento a la derecha", () => {
  assert.equal(direccionDeslizar(inicio, { x: 240, y: 110 }, 240), "derecha");
});

test("reconoce un deslizamiento a la izquierda", () => {
  assert.equal(direccionDeslizar(inicio, { x: 70, y: 108 }, 220), "izquierda");
});

test("ignora un deslizamiento casi vertical aunque recorra más de 60 px en horizontal", () => {
  assert.equal(direccionDeslizar(inicio, { x: 220, y: 250 }, 180), null);
});

test("ignora un deslizamiento corto", () => {
  assert.equal(direccionDeslizar(inicio, { x: 209, y: 105 }, 130), null);
});

test("ignora un deslizamiento de 600 ms o más", () => {
  assert.equal(direccionDeslizar(inicio, { x: 230, y: 105 }, 600), null);
  assert.equal(direccionDeslizar(inicio, { x: 230, y: 105 }, 750), null);
});

test("acepta justo 60 px y el doble del recorrido vertical", () => {
  assert.equal(direccionDeslizar(inicio, { x: 90, y: 70 }, 599), "izquierda");
});
