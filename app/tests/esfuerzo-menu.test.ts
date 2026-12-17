// El menú corto del esfuerzo (src/hilo/esfuerzo-menu.ts): qué niveles ofrece, cuál marca y adónde va el foco.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filaInicial, filasEsfuerzo, hayEsfuerzo, moverFoco } from "../src/hilo/esfuerzo-menu.ts";

const leer = (r: string) => readFileSync(new URL(`../src/${r}`, import.meta.url), "utf8");
const niveles = ["low", "medium", "high", "xhigh"].map((id) => ({ id, nombre: id, desc: `para ${id}` }));

test("ofrece sólo los niveles que el modelo permite, el más alto arriba, con las barritas de cada uno", () => {
  const f = filasEsfuerzo(niveles, "high");
  assert.deepEqual(f.map((x) => x.id), ["xhigh", "high", "medium", "low"]);
  assert.deepEqual(f.map((x) => x.llenas), [4, 3, 2, 1]);
  assert.equal(filasEsfuerzo([{ id: "low", nombre: "low" }, { id: "max", nombre: "max" }], "low").length, 2, "un modelo con dos niveles, dos filas");
  assert.equal(f[0].desc, "para xhigh");
  assert.equal(filasEsfuerzo([{ id: "raro", nombre: "raro" }], "raro")[0].desc, "", "sin descripción, vacía");
});

test("el nivel puesto es el único marcado; uno fuera de la lista no marca ninguno", () => {
  const f = filasEsfuerzo(niveles, "medium");
  assert.deepEqual(f.filter((x) => x.actual).map((x) => x.id), ["medium"]);
  assert.equal(filasEsfuerzo(niveles, "nada").some((x) => x.actual), false);
  assert.equal(filaInicial(f), 2, "el foco arranca en el actual");
  assert.equal(filaInicial(filasEsfuerzo(niveles, "nada")), 3, "sin actual, en el de abajo");
});

test("sin niveles no hay cápsula", () => {
  assert.equal(hayEsfuerzo([]), false);
  assert.equal(hayEsfuerzo(niveles), true);
  assert.equal(filasEsfuerzo([], "high").length, 0);
  const v = leer("hilo/Esfuerzo.tsx");
  assert.match(v, /hayEsfuerzo\(niveles\)/, "el componente no dibuja nada sin niveles");
});

test("flechas, Inicio y Fin mueven el foco sin dar la vuelta; Enter y Escape no lo mueven", () => {
  assert.equal(moverFoco(4, 1, "ArrowDown"), 2);
  assert.equal(moverFoco(4, 1, "ArrowUp"), 0);
  assert.equal(moverFoco(4, 0, "ArrowUp"), 0, "arriba del todo se queda");
  assert.equal(moverFoco(4, 3, "ArrowDown"), 3, "abajo del todo se queda");
  assert.equal(moverFoco(4, 2, "Home"), 0);
  assert.equal(moverFoco(4, 1, "End"), 3);
  assert.equal(moverFoco(4, 1, "Enter"), null);
  assert.equal(moverFoco(4, 1, "Escape"), null);
  assert.equal(moverFoco(0, 0, "ArrowDown"), null);
});

test("el menú se opera con el teclado: Enter elige, Escape cierra y devuelve el foco", () => {
  const v = leer("hilo/Esfuerzo.tsx");
  assert.match(v, /moverFoco\(/);
  assert.match(v, /role="option"/);
  assert.match(v, /aria-selected=\{f\.actual\}/);
  assert.match(v, /e\.key === "Escape"/);
});

test("Tab del menú no recorre las filas de nivel (role option): las flechas sí", () => {
  const comp = leer("hilo/Esfuerzo.tsx");
  assert.match(comp, /button:not\(:disabled\):not\(\[role="option"\]\)/);
  assert.match(comp, /k < 0 \? f\[e\.shiftKey \? f\.length - 1 : 0\]/, "desde una fila Tab va al primer control y Mayús+Tab al último");
});
