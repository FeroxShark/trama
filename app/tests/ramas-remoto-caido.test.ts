// Ramas de un worker remoto cuya máquina no está conectada: sin acciones, con el aviso «<máquina> sin conexión».
import { test } from "node:test";
import assert from "node:assert/strict";
import { avisoMaquina } from "../src/paneles/ramas-vista.ts";
import type { Maquinas } from "../src/datos/fuente.ts";

const m = (estado: "conectada" | "sinConexion" | "soloLectura" | "conectando"): Maquinas => ({
  esta: { id: "pc", nombre: "PC" },
  otras: [{ id: "lap", nombre: "Laptop", estado }],
});
const remoto = { maquina: "lap", jefe_maquina: "lap" };

test("un worker de una máquina sin conexión no tiene acciones y dice cuál", () => {
  assert.deepEqual(avisoMaquina(remoto, m("sinConexion")), { maquina: "Laptop", soloLectura: false });
});

test("una máquina conectando tampoco recibe acciones", () => {
  assert.deepEqual(avisoMaquina(remoto, m("conectando")), { maquina: "Laptop", soloLectura: false });
});

test("otra versión de trama: se ve pero no se actúa (aviso de sólo lectura)", () => {
  assert.deepEqual(avisoMaquina(remoto, m("soloLectura")), { maquina: "Laptop", soloLectura: true });
});

test("con la máquina conectada las acciones vuelven", () => {
  assert.equal(avisoMaquina(remoto, m("conectada")), null);
});

test("las ramas de esta máquina (o sin encargo remoto) no se bloquean", () => {
  assert.equal(avisoMaquina({}, m("sinConexion")), null);
  assert.equal(avisoMaquina({ maquina: undefined, jefe_maquina: undefined }, m("sinConexion")), null);
  assert.equal(avisoMaquina({ maquina: "pc", jefe_maquina: "pc" }, m("sinConexion")), null);
});
