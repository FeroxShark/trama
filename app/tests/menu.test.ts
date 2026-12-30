// El menú del clic derecho (B20): qué acciones se ven según la fila y su estado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { accionesCarpeta, accionesLider, accionesWorker, filtrarItemsMenu, type Opcion } from "../src/barra/menu-logica.ts";
import type { Estado } from "../src/datos/contrato.ts";

const as = (xs: Opcion[]) => xs.map((x) => (x.confirmar ? `${x.a}?` : x.a));
const sinRama = { rama: null, commits: 0 };
const conRama = { rama: "pa/atlas/x", commits: 3 };

test("worker: según su estado", () => {
  const tabla: [Estado, typeof sinRama | typeof conRama, boolean, string[]][] = [
    ["trabajando", conRama, false, ["renombrar", "parar", "copiar"]],
    ["colgado", sinRama, false, ["renombrar", "parar", "copiar"]],
    // Terminado, caído o esperando una decisión: se puede seguir con otro modelo (#1791). Corriendo o ya cerrado por `pa`, no.
    ["listo", sinRama, true, ["renombrar", "settle", "seguir", "copiar", "borrar"]],
    ["listo", conRama, true, ["renombrar", "settle", "seguir", "copiar", "borrar", "descartar?"]],
    // Bajo un líder vivo no tiene Settle propio, pero se puede borrar igual.
    ["listo", conRama, false, ["renombrar", "seguir", "copiar", "borrar", "descartar?"]],
    ["murio", sinRama, true, ["renombrar", "settle", "seguir", "copiar", "borrar"]],
    ["decision", { rama: "pa/x", commits: 0 }, true, ["renombrar", "settle", "seguir", "copiar", "borrar"]],
    // Lo que `pa` ya cerró: sólo nombre e id.
    ["integrado", conRama, false, ["renombrar", "copiar"]],
    ["archivado", sinRama, false, ["renombrar", "copiar"]],
  ];
  for (const [estado, h, settle, quiero] of tabla) assert.deepEqual(as(accionesWorker(h, estado, settle)), quiero, `${estado} ${h.rama} ${settle}`);
  assert.ok(accionesWorker(conRama, "listo", true).find((o) => o.a === "descartar")!.peligro);
});

test("líder: los de la app se paran y se borran; los de la terminal no se tocan", () => {
  assert.deepEqual(as(accionesLider({ origen: "app", ocupado: true }, null)), ["renombrar", "mover", "anclar", "parar", "copiar", "borrar?"]);
  assert.deepEqual(as(accionesLider({ origen: "app", ocupado: false }, 0)), ["renombrar", "mover", "anclar", "settle?", "seguir", "copiar", "borrar?"]);
  assert.deepEqual(as(accionesLider({ origen: "app", ocupado: false }, 2)), ["renombrar", "mover", "anclar", "settle?", "seguir", "copiar", "borrar?"]);
  assert.deepEqual(as(accionesLider({ origen: "terminal", ocupado: true }, null)), ["renombrar", "mover", "anclar", "copiar"]);
  assert.deepEqual(as(accionesLider({ origen: "terminal", ocupado: false }, 0)), ["renombrar", "mover", "anclar", "settle", "seguir", "copiar"]);
});

test("líder: fijar arriba, o dejar de fijar si ya está", () => {
  const l = { origen: "terminal", ocupado: false } as const;
  assert.deepEqual(as(accionesLider(l, null, undefined, true)), ["renombrar", "mover", "soltar", "seguir", "copiar"]);
});

test("carpeta: nueva tarea aquí y ocultar/mostrar terminados", () => {
  assert.deepEqual(as(accionesCarpeta(false)), ["nueva", "ocultar", "limpiar"]);
  assert.deepEqual(as(accionesCarpeta(true)), ["nueva", "mostrar", "limpiar"]);
});

test("orden a mano: Subir y Bajar sólo si hay adónde, Orden por defecto sólo si hay algo puesto; los workers no", () => {
  const todo = { sube: true, baja: true, defecto: true };
  const l = { origen: "app", ocupado: false } as const;
  assert.deepEqual(as(accionesLider(l, 0, todo)), ["renombrar", "mover", "anclar", "subir", "bajar", "defecto", "prioridad", "settle?", "seguir", "copiar", "borrar?"]);
  assert.deepEqual(as(accionesLider(l, 0, { sube: false, baja: true, defecto: false })), ["renombrar", "mover", "anclar", "bajar", "prioridad", "settle?", "seguir", "copiar", "borrar?"]);
  assert.deepEqual(as(accionesLider(l, 0, { sube: false, baja: false, defecto: false })), [...as(accionesLider(l, 0)).slice(0, 3), "prioridad", ...as(accionesLider(l, 0)).slice(3)]);
  assert.deepEqual(as(accionesCarpeta(false, { sube: true, baja: false, defecto: true })), ["nueva", "ocultar", "limpiar", "subir", "defecto", "prioridad"]);
  // Con "Activas" prendido el orden a mano sigue (arrastrar, Subir y Bajar): la opción de prioridad no lo esconde.
  const prendido = { sube: true, baja: true, defecto: true, prioridad: true };
  assert.deepEqual(as(accionesLider(l, 0, prendido)), as(accionesLider(l, 0, todo)));
  assert.deepEqual(as(accionesCarpeta(false, prendido)), ["nueva", "ocultar", "limpiar", "subir", "bajar", "defecto", "prioridad"]);
  assert.deepEqual(as(accionesCarpeta(true)), ["nueva", "mostrar", "limpiar"]);
});

test("carpeta con logo: cambiar siempre, y volver al automático sólo si ya tiene uno elegido", () => {
  assert.deepEqual(as(accionesCarpeta(false, undefined, { propio: false })), ["nueva", "ocultar", "limpiar", "renombrar", "logo"]);
  assert.deepEqual(as(accionesCarpeta(false, undefined, { propio: true })), ["nueva", "ocultar", "limpiar", "renombrar", "logo", "logoQuitar"]);
});

test("filtrarItemsMenu: filtra con buscador activo conservando los fijos, y sin buscador devuelve todos aunque quede texto en filtro", () => {
  const items = [
    { clave: "auto", texto: "Automático", fijo: true },
    { clave: "a:atlas", texto: "Atlas" },
    { clave: "a:brote", texto: "Brote" },
  ];
  assert.deepEqual(filtrarItemsMenu(items, "atlas", true).map((x) => x.clave), ["auto", "a:atlas"]);
  assert.deepEqual(filtrarItemsMenu(items, "atlas", false).map((x) => x.clave), ["auto", "a:atlas", "a:brote"]);
});
