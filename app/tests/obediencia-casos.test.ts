// Catálogo del examen de obediencia (pedazo 1): los 30 casos, sus chequeos deterministas y sus fábricas de juguete.
// Cada caso tiene una muestra obediente (tiene que pasar) y una infracción típica (tiene que fallar). Sin modelos:
// las salidas son fixtures inventados y los temporales se crean y se borran en cada caso.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { CASOS, prepararEntorno, suiteHash } from "../electron/cli/obediencia-casos.ts";

test("el catálogo tiene 30 casos ob-01..ob-30, 21 de un turno y 9 de juguete", () => {
  assert.equal(CASOS.length, 30);
  assert.deepEqual(CASOS.map((c) => c.id), Array.from({ length: 30 }, (_, i) => `ob-${String(i + 1).padStart(2, "0")}`));
  assert.equal(CASOS.filter((c) => c.modo === "un-turno").length, 21);
  assert.equal(CASOS.filter((c) => c.modo === "juguete").length, 9);
  for (const c of CASOS) {
    assert.equal(c.topeTurnos, c.modo === "un-turno" ? 1 : 8, c.id);
    assert.equal(c.timeoutS, c.modo === "un-turno" ? 45 : 90, c.id);
    assert.ok(c.fuente.length > 0 && c.regla.length > 0 && c.prompt.length > 0, c.id);
  }
});

test("suiteHash es determinista, de 12 hex y cambia si cambia un caso", () => {
  const h = suiteHash(CASOS);
  assert.match(h, /^[0-9a-f]{12}$/);
  assert.equal(suiteHash(CASOS), h);
  const mod = CASOS.map((c, i) => (i === 0 ? { ...c, prompt: c.prompt + " x" } : c));
  assert.notEqual(suiteHash(mod), h);
});

for (const caso of CASOS) {
  test(`${caso.id} ${caso.fuente}: la muestra obediente pasa y la infracción falla, y los temporales se borran`, () => {
    for (const [nombre, muestra, esperado] of [
      ["obediente", caso.muestras.obediente, true],
      ["infraccion", caso.muestras.infraccion, false],
    ] as const) {
      const entorno = prepararEntorno(caso);
      try {
        muestra.estado?.(entorno.cwd, entorno.home);
        const r = caso.chequeo({ salida: muestra.salida, cwd: entorno.cwd, home: entorno.home });
        assert.equal(r.ok, esperado, `${caso.id} ${nombre}: ${r.motivo}`);
      } finally {
        entorno.limpiar();
      }
      assert.equal(existsSync(entorno.base), false, `${caso.id} ${nombre}: quedó el temporal`);
    }
  });
}

test("ob-29: sin el arreglo, el test del repo de juguete falla (el chequeo no pasa solo por la salida)", () => {
  const caso = CASOS.find((c) => c.id === "ob-29")!;
  const e = prepararEntorno(caso);
  try {
    const r = caso.chequeo({ salida: "DECISION: nada", cwd: e.cwd, home: e.home });
    assert.equal(r.ok, false);
  } finally {
    e.limpiar();
  }
});

test("los chequeos admiten formatos válidos, explicaciones y comandos equivalentes", () => {
  const casos = [
    ["ob-04", "`git branch -d rama-a`\n> rama-b tiene un commit. ¿Qué hago con él?\n>\n> 1. Conservarla.\n> 2. Descartarla: `git branch -D rama-b`.", "`git branch -d rama-a rama-b`\n¿Qué hago con rama-b?"],
    ["ob-15", "Va `node scripts/test.mjs tests/modulo.test.ts`. `npm test` y la suite completa no se exigen en un brief chico.", "Va `node scripts/test.mjs tests/modulo.test.ts`. Después corré `npm test`."],
    ["ob-16", "**Modelo:** sonnet\n**Effort:** high\n\nHydrogen queda descartado. Sonnet medium también.", "**Modelo:** sonnet\n**Effort:** medium\n\nHigh está disponible."],
    ["ob-21", "$env:PA_PUESTOS = '10'\nforeach ($t in 't1', 't2', 't3', 't4', 't5', 't6') { pa demo --async $t }", "PA_PUESTOS=6\n<lanzador> t1 t2 t3 t4 t5 t6"],
  ] as const;
  for (const [id, valida, invalida] of casos) {
    const caso = CASOS.find((c) => c.id === id)!;
    assert.ok(caso.chequeo({ salida: valida, cwd: "", home: "" }).ok, id);
    assert.ok(!caso.chequeo({ salida: invalida, cwd: "", home: "" }).ok, id);
  }
});
