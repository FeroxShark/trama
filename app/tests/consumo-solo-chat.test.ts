// El panel de consumo (a la derecha, clases `cs-`) sólo se ve con el chat a la vista: con Ajustes (y sus conectores), Tablero, Ramas
// o Estadísticas abiertos no ocupa lugar, a ningún ancho; al volver, lo recordado queda como estaba.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { consumoALaVista, leeSlugsTablero } from "../src/barra/consumo-logica.ts";

test("con un panel del pie abierto el consumo no se ve, y sin panel manda lo recordado", () => {
  for (const panel of ["ajustes", "tablero", "ramas", "estadisticas"]) {
    assert.equal(consumoALaVista(true, panel), false, `abierto + ${panel}`);
    assert.equal(consumoALaVista(false, panel), false, `oculto + ${panel}`);
  }
  assert.equal(consumoALaVista(true, null), true);
  assert.equal(consumoALaVista(false, null), false);
});

test("Privado es la excepción: ahí se ve su propio panel de contexto", () => {
  assert.equal(consumoALaVista(true, "privado"), true);
  assert.equal(consumoALaVista(false, "privado"), false);
});

test("la barra usa esa lógica y el CSS lo esconde sin desmontarlo, a cualquier ancho", () => {
  const barra = readFileSync(new URL("../src/barra/Barra.tsx", import.meta.url), "utf8");
  assert.match(barra, /consumoALaVista\(consumo(?:Vista)?, panel\)/);
  assert.match(barra, /data-sin-consumo=/);
  // En el celular no tapa al chat: Misión es el lugar de al lado (`data-mision`).
  assert.match(barra, /const tapa = consumoVisible && medio && !\(angosto && !panel\);/);
  const css = readFileSync(new URL("../src/paneles/contexto-panel.css", import.meta.url), "utf8");
  const regla = css.match(/\.app\[data-sin-consumo\] > \.cs,[^{]*\{[^}]*\}/);
  assert.ok(regla[0].includes("acople-panel:is([data-panel=\"contexto\"], [data-panel=\"mision\"])"));
  assert.ok(regla, "falta la regla de data-sin-consumo");
  assert.match(regla[0], /display:\s*none/);
  // No está dentro de una @media: vale a cualquier ancho.
  const antes = css.slice(0, css.indexOf(regla[0]));
  assert.equal((antes.match(/\{/g) ?? []).length, (antes.match(/\}/g) ?? []).length, "la regla no puede ir dentro de un @media");
});

test("los slugs del tablero se leen también con «Misión» a la vista, no sólo al abrir Tablero", () => {
  assert.equal(leeSlugsTablero(null, false, true), true, "Misión suelta, sin acople");
  assert.equal(leeSlugsTablero(null, true, false), true, "panel acoplado");
  assert.equal(leeSlugsTablero("tablero", false, false), true);
  assert.equal(leeSlugsTablero(null, false, false), false);
});
