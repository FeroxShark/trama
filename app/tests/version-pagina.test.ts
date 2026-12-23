import { test } from "node:test";
import assert from "node:assert/strict";
import { claveAviso, faseEfectiva, faseVigente, yaEstrenada } from "../src/barra/version-pagina.ts";

test("yaEstrenada: si la página ya corre la versión instalada no se pide reiniciar la ventana; sin saberla, sí", () => {
  assert.equal(yaEstrenada("0.2.76", "0.2.76"), true);
  assert.equal(yaEstrenada("0.2.76", "0.2.75"), false, "la ventana todavía corre la vieja");
  assert.equal(yaEstrenada("0.2.76", null), false, "sin la versión de la página, como antes");
  assert.equal(yaEstrenada("0.3.9", "0.3.10"), true, "una más nueva que la del aviso (número a número)");
  assert.equal(yaEstrenada("0.3.10", "0.3.9"), false);
});

test("el cartel «Reiniciá la ventana» sale sólo en una ventana vieja, no en la que ya se relanzó", () => {
  const hecho = { fase: "hecho" as const, version: "0.3.89" };
  assert.deepEqual(faseEfectiva(true, { tipo: "nada" }, hecho, "0.3.88"), { tipo: "instalada", version: "0.3.89" }, "ventana vieja");
  assert.deepEqual(faseEfectiva(true, { tipo: "nada" }, hecho, "0.3.89"), { tipo: "nada" }, "ya relanzada");
  assert.deepEqual(faseEfectiva(true, { tipo: "nada" }, hecho, "0.3.90"), { tipo: "nada" }, "un aviso viejo que nadie cerró");
});

test("faseEfectiva: al reintentar tras un error de Trama, fase actualizando gana sobre act.fase === error para deshabilitar el botón", () => {
  const errMain = { fase: "error" as const, error: "falló antes" };
  assert.deepEqual(faseEfectiva(true, { tipo: "nada" }, errMain, "0.2.75"), { tipo: "error", texto: "falló antes" });
  assert.deepEqual(faseEfectiva(true, { tipo: "actualizando" }, errMain, "0.2.75"), { tipo: "actualizando" });
  assert.deepEqual(faseEfectiva(true, { tipo: "error", texto: "nuevo fallo" }, errMain, "0.2.75"), { tipo: "error", texto: "nuevo fallo" });
  assert.deepEqual(faseEfectiva(false, { tipo: "actualizando" }, errMain, "0.2.75"), { tipo: "actualizando" });
});

test("faseVigente: el error de Actualizar de un CLI se va si el aviso se fue o cambió (ya está instalada la última)", () => {
  const err = { tipo: "error" as const, texto: "The terminal closed", aviso: claveAviso({ instalada: "1.4.2", ultima: "1.4.3" }) };
  assert.deepEqual(faseVigente(err, { instalada: "1.4.2", ultima: "1.4.3" }), err, "mismo aviso: el error sigue");
  assert.deepEqual(faseVigente(err, null), { tipo: "nada" }, "ya no hay aviso: instalada = última");
  assert.deepEqual(faseVigente(err, { instalada: "1.4.3", ultima: "1.4.4" }), { tipo: "nada" }, "otra versión: el error era de la anterior");
  assert.deepEqual(faseVigente({ tipo: "hecho", version: "1.4.3", abiertos: 1 }, null), { tipo: "hecho", version: "1.4.3", abiertos: 1 }, "lo demás no se toca");
});

test("faseVigente: vale igual para Claude, agy y Codex (la instalada ya es la última: el error se va)", () => {
  for (const cual of ["claude", "agy", "codex"]) {
    const err = { tipo: "error" as const, texto: `${cual}: The terminal closed`, aviso: claveAviso({ instalada: "0.3.73", ultima: "0.3.74" }) };
    assert.deepEqual(faseVigente(err, { instalada: "0.3.73", ultima: "0.3.74" }), err, `${cual}: sigue el aviso`);
    assert.deepEqual(faseVigente(err, null), { tipo: "nada" }, `${cual}: instalada = última`);
  }
});
