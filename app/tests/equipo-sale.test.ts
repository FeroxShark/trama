// El equipo que sale del logo (src/hilo/equipo-logica.ts): de qué dato sale cada cosa. Las llamadas reales a `worker:vivo`, con el
// componente andando, las cuenta `scripts/prueba-escena-trabaja.mjs` (`COMBO=equipo`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { aPedir, claveAyudante, enOrden, hayEquipo, loQueTrajo, MARGEN_VUELO_MS, piezasEquipo, puedeVolar } from "../src/hilo/equipo-logica.ts";
import { TALLE } from "../src/hilo/logo-trabaja-logica.ts";
import type { WorkerTrabajo } from "../src/hilo/trabajando-tipos.ts";

const w = (id: string, o: Partial<WorkerTrabajo> = {}): WorkerTrabajo => ({ id, nombre: id, modelo: null, paso: null, volvio: false, fallo: false, ...o });
const varios = (n: number) => Array.from({ length: n }, (_, i) => w(`20261228-10000${i}-1`));

test("loQueTrajo: la primera oración, limpia; sin resultado, nada", () => {
  assert.equal(loQueTrajo("El dictado **anda** en `PC`. Falta el celular."), "El dictado anda en PC");
  assert.equal(loQueTrajo("Subí la versión 0.4.11 sin problemas"), "Subí la versión 0.4.11 sin problemas");
  assert.equal(loQueTrajo("- Ver [la tabla](docs/a.md) quedó igual."), "Ver la tabla quedó igual");
  for (const nada of [null, undefined, "", "   ", "**"]) assert.equal(loQueTrajo(nada), null);
  const larga = loQueTrajo("a ".repeat(200))!;
  assert.ok(larga.length <= 140 && larga.endsWith("…"));
  assert.ok(!loQueTrajo("Guardé la clave sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 en el archivo")!.includes("abcdefghij"));
});

test("con 1, 3 y 8 ayudantes: cuántos entran y cuántos van en «y N más», en la PC y en el celular", () => {
  for (const [talle, angosto] of [[TALLE.pc, false], [TALLE.celu, true]] as const) {
    for (const n of [1, 3]) assert.deepEqual([piezasEquipo(n, talle.cerrado, angosto).ver, piezasEquipo(n, talle.cerrado, angosto).otros], [n, 0]);
    const ocho = piezasEquipo(8, talle.cerrado, angosto);
    assert.deepEqual([ocho.ver, ocho.otros], [2, 6]);
    const abierta = piezasEquipo(8, talle.abierto, angosto);
    assert.deepEqual([abierta.ver, abierta.otros], [8, 0]);
  }
});

test("worker:vivo se pide sólo para los que están a la vista, vivos y ya listados", () => {
  const ws = [w("20261228-1-1"), w("20261228-2-1", { volvio: true }), w("20261228-3-1", { volvio: true, fallo: true }), w("espera:20261228-4-1"), w("pc:20261228-5-1")];
  assert.deepEqual(aPedir(ws), ["20261228-1-1", "pc:20261228-5-1"]);
  const ocho = varios(8);
  const { ver } = piezasEquipo(ocho.length, TALLE.celu.cerrado, true);
  assert.equal(aPedir(ocho.slice(0, ver)).length, 2);
});

test("vuela una sola vez y sólo el que arrancó con el chat abierto", () => {
  const abierto = 1_700_000_000_000;
  const nuevo = w("20261228-1-1", { desde: abierto / 1000 + 5 });
  assert.equal(puedeVolar(nuevo, abierto, new Set()), true);
  assert.equal(puedeVolar(nuevo, abierto, new Set([claveAyudante(nuevo.id)])), false);
  assert.equal(puedeVolar(w("x", { desde: (abierto - MARGEN_VUELO_MS) / 1000 - 1 }), abierto, new Set()), false);
  assert.equal(puedeVolar(w("x", { volvio: true }), abierto, new Set()), false);
  assert.equal(puedeVolar(w("espera:x"), abierto, new Set()), false);
  assert.equal(claveAyudante("espera:pc:20261228-1-1"), "20261228-1-1");
});

test("el orden es el de arranque, no el de su estado, y el equipo se arma desde dos vivos", () => {
  const ws = [w("20261228-3-1"), w("pc:20261228-1-1", { volvio: true }), w("espera:20261228-2-1")];
  assert.deepEqual(enOrden(ws).map((x) => claveAyudante(x.id)), ["20261228-1-1", "20261228-2-1", "20261228-3-1"]);
  assert.equal(hayEquipo(ws), true);
  assert.equal(hayEquipo([w("a"), w("b", { volvio: true })]), false);
});
