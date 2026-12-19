// Dónde queda la lista al abrir el panel en el celular (src/barra/ver-abierto.ts): el chat abierto arriba, abajo, ya visible y ninguno.
import assert from "node:assert/strict";
import { test } from "node:test";
import { scrollParaVer } from "../src/barra/ver-abierto.ts";

const CAJA = { top: 100, bottom: 700 }; // 600 de alto
const chat = (top: number, alto = 80) => ({ top, bottom: top + alto });

test("el chat abierto más abajo de lo que se ve: la lista baja y lo deja al medio", () => {
  // Está 1000 px por debajo de la caja con la lista arriba de todo: queda centrado (260 px de aire a cada lado).
  assert.equal(scrollParaVer(CAJA, chat(1100), 0), 1100 - 100 - 260);
});

test("el chat abierto más arriba de lo que se ve: la lista sube hasta él", () => {
  // Con la lista desplazada 900 px, el chat quedó 500 px por encima de la caja.
  assert.equal(scrollParaVer(CAJA, chat(-400), 900), 900 + (-400 - 100) - 260);
});

test("no pasa del principio ni del final de la lista", () => {
  assert.equal(scrollParaVer(CAJA, chat(-50), 20), 0);
  assert.equal(scrollParaVer(CAJA, chat(1100), 0, 300), 300);
});

test("ya se ve entero: no se mueve nada", () => {
  assert.equal(scrollParaVer(CAJA, chat(300), 50), null);
  assert.equal(scrollParaVer(CAJA, chat(100), 50), null);
  assert.equal(scrollParaVer(CAJA, chat(620), 50), null);
});

test("sin chat abierto, o con la lista escondida sin alto, no se mueve nada", () => {
  assert.equal(scrollParaVer(CAJA, null, 120), null);
  assert.equal(scrollParaVer({ top: 0, bottom: 0 }, chat(1100), 0), null);
});

test("un chat más alto que la caja queda con su borde de arriba pegado al de la caja", () => {
  assert.equal(scrollParaVer(CAJA, chat(900, 800), 0), 800);
});

test("si ya estaría donde se lo dejaría, devuelve null (no reasigna el scroll)", () => {
  assert.equal(scrollParaVer(CAJA, { top: 360, bottom: 440 }, 0), null);
});
