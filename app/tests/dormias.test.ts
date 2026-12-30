import { test } from "node:test";
import assert from "node:assert/strict";
import { AUSENCIA_LARGA_S, tocar } from "../electron/presencia-logica.ts";
import { comoQuedo, fueDeNoche, guardadoValido, siguiente, trabajaron, vigente, type ChatMin } from "../src/hilo/dormias/logica.ts";

const HORA = 3600;
const chat = (id: string, extra: Partial<ChatMin> = {}): ChatMin => ({ id, nombre: id, modelo: null, actividad: 0, ocupado: false, ...extra });
/** Epoch s de una hora local: la noche se mide con el reloj del aparato. */
const local = (dia: number, hora: number) => new Date(2030, 0, dia, hora).getTime() / 1000;

test("una ausencia se cuenta desde las 4 horas y una sola vez, venga del aparato que venga", () => {
  assert.equal(tocar(null, 1000).desde, null, "la primera vez no hay de dónde volver");
  assert.equal(tocar(1000, 1000 + AUSENCIA_LARGA_S - 1).desde, null);
  const vuelta = tocar(1000, 1000 + AUSENCIA_LARGA_S);
  assert.equal(vuelta.desde, 1000);
  assert.equal(tocar(vuelta.ultimo, vuelta.ultimo + 60).desde, null, "el segundo aparato ya no la ve");
  assert.equal(tocar(5000, 4000).ultimo, 5000, "un reloj atrasado no retrocede la marca");
});

test("sólo cuentan los chats que trabajaron, ellos o sus ayudantes; primero los que esperan", () => {
  const chats = [
    chat("quieto", { actividad: 50 }),
    chat("termino", { actividad: 300 }),
    chat("pregunta", { actividad: 200, espera: { motivo: "pregunta" } }),
    chat("ayudante", { actividad: 10 }),
    chat("termino", { actividad: 300 }),
  ];
  const corridas = [{ jefe_id: "ayudante", inicio: 90, duracion_s: 100 }, { jefe_id: null, inicio: 500, duracion_s: 5 }];
  assert.deepEqual(trabajaron(chats, corridas, 100).map((f) => [f.sid, f.quedo]), [["pregunta", "pregunta"], ["termino", "termino"], ["ayudante", "termino"]]);
  assert.deepEqual(trabajaron(chats, corridas, 1000), []);
});

test("cómo quedó cada chat", () => {
  assert.equal(comoQuedo(chat("a", { pide: true })), "espera");
  assert.equal(comoQuedo(chat("a", { espera: { motivo: "corto" } })), "corto");
  assert.equal(comoQuedo(chat("a", { caido: "murio" })), "corto");
  assert.equal(comoQuedo(chat("a", { caido: "cerro" })), "termino");
  assert.equal(comoQuedo(chat("a", { ocupado: true })), "sigue");
  assert.equal(comoQuedo(chat("a", { sigueSolo: { que: "fondo" } })), "solo");
  assert.equal(comoQuedo(chat("a", { espera: { motivo: "listo" } })), "termino");
});

test("fue de noche con tres horas de noche y menos de un día afuera", () => {
  assert.equal(fueDeNoche(local(1, 23), local(2, 8)), true);
  assert.equal(fueDeNoche(local(2, 2), local(2, 9)), true, "irse de madrugada también");
  assert.equal(fueDeNoche(local(2, 9), local(2, 18)), false, "un día de trabajo");
  assert.equal(fueDeNoche(local(2, 18), local(2, 23)), false);
  assert.equal(fueDeNoche(local(1, 22), local(4, 9)), false, "varios días");
});

test("la pila avanza, vuelve por las que faltan y se vacía", () => {
  const orden = ["a", "b", "c"];
  const todas = new Set(orden);
  assert.equal(vigente(orden, todas, new Set(), null), "a");
  assert.equal(siguiente(orden, todas, new Set(["a"]), "a"), "b", "«Seguir» pasa a la que viene");
  assert.equal(vigente(orden, new Set(["a", "c"]), new Set(["a"]), "b"), "c", "contestada: entra la siguiente");
  assert.equal(vigente(orden, new Set(["a"]), new Set(["a"]), "c"), "a", "quedó una pasada de largo");
  assert.equal(vigente(orden, new Set(), new Set(), "c"), null);
});

test("la pastilla dura el día en que se volvió", () => {
  const g = { desde: local(1, 23), hasta: local(2, 8), preguntas: [{ sid: "a", clave: "x" }] };
  assert.deepEqual(guardadoValido(g, local(2, 22)), g);
  assert.equal(guardadoValido(g, local(3, 1)), null);
  assert.equal(guardadoValido({ ...g, preguntas: [] }, local(2, 9)), null);
  assert.equal(guardadoValido("roto", local(2, 9)), null);
});
