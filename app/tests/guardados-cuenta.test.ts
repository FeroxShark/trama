// Ida y vuelta de `lideres.json`: lo que se guarda de un chat se lee entero después de reiniciar. Caso real: la cuenta de cada chat no se
// leía, y al actualizar Trama los chats pasaban todos a la de siempre (en una máquina, a una vencida).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { escribirGuardados, leerGuardados, type Guardado } from "../electron/lider-arma.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Un valor de cada campo. `Required` pide en el tipo lo que se lee abajo del texto: el campo nuevo que falte acá hace fallar el test.
const completo: Required<Guardado> = {
  sid: uuid(1),
  nombre: "trama-1",
  modelo: "claude-opus-5-5",
  effort: "high",
  creado: 100,
  ultimo: 200,
  cache_ttl_s: 300,
  modo: "plan",
  modoPrevio: "bypassPermissions",
  rol: "analista",
  cwd: path.resolve("proyecto"),
  cuenta: "trabajo",
  cuentaFija: false,
  ultracode: true,
  fast: true,
  ausencia: { desde: 100, hasta: 200, puede: [], dias: ["2026-01-02"] },
  permisoAuto: true,
  skillsNombre: ["una"],
  otraCuenta: "claude",
  cuentaAnterior: "claude",
  retomado: 1,
  murio: 2,
  motivo: "se cayó",
  dormido: 3,
  corriendo: 4,
  rama: { de: uuid(2), hasta: uuid(3) },
  origen: { sid: uuid(4), titulo: "de antes", limpio: true },
  sigueEn: { sid: uuid(5), ts: 5 },
  limpioNo: 0,
  dejo: 6,
  compactado: 7,
  cambios: [{ ts: 8, de: "a", a: "b" }],
  cortes: [{ ts: 9, uuid: uuid(6) }],
  heredado: { de: uuid(7), hasta: uuid(8) },
};

/** Los campos de `Guardado` como están escritos en el tipo (los tests corren sin chequear tipos). */
function camposDelTipo(): string[] {
  const fuente = readFileSync(new URL("../electron/lider-arma.ts", import.meta.url), "utf8");
  const tipo = /export type Guardado = \{\r?\n([\s\S]*?)\r?\n\};/.exec(fuente)![1]!;
  return [...tipo.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]!);
}

test("todo campo de Guardado vuelve igual después de guardar y leer", () => {
  assert.deepEqual(Object.keys(completo).sort(), camposDelTipo().sort(), "un campo nuevo va también en el ejemplo de este test");
  assert.deepEqual(leerGuardados(escribirGuardados([completo])), [completo]);
});

test("al chat sin cuenta no se le inventa ninguna, y lo que no tiene forma se descarta", () => {
  const { sid, nombre, modelo, effort } = completo;
  const pelado = { sid, nombre, modelo, effort };
  const leer = (extra: object) => leerGuardados(JSON.stringify({ version: 1, lideres: [{ ...pelado, ...extra }] }))[0]!;
  const nada = ["cuenta", "cuentaFija", "cuentaAnterior", "otraCuenta"];
  for (const extra of [{}, { cuenta: "../x", cuentaFija: "si", cuentaAnterior: 3, otraCuenta: "" }, { cuenta: "claude" }])
    assert.deepEqual(nada.filter((k) => k in leer(extra)), []);
});
