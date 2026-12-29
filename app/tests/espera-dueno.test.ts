// Lo que espera a la persona en un chat (electron/espera-dueno.ts): la misma cuenta para Misión, «Cómo va», la mano y la nota.
import assert from "node:assert/strict";
import { test } from "node:test";
import { desdeMision, preguntasDelDueno, sinRepetir } from "../electron/espera-dueno.ts";
import { crearEspera } from "../electron/espera.ts";
import { preguntasSinContestar } from "../electron/tablero.ts";
import { loTuyo } from "../src/hilo/estado-chat-logica.ts";
import { preguntasDeMision } from "../src/paneles/mision-logica.ts";

const item = (id: number, m: Record<string, unknown> = {}) => ({ id, tipo: "pregunta", clave: "", proyecto: "trama", creado: "2026-12-29T06:00:00-03:00", titulo: `¿Pregunta ${id}?`, ...m });
const vista = (espera: unknown[], otras: Record<string, unknown[]> = {}) => ({ columnas: { "espera-dueno": espera, ...otras } });
const chat = { corridas: [{ id: "20261229-1", proyecto: "diseno" }, { id: "20261229-2", proyecto: "trama" }], pendientes: [], slugs: {}, desde: Date.parse("2026-12-23T08:00:00-03:00") / 1000 };
const suyas = (v: unknown, o: Partial<Parameters<typeof preguntasDelDueno>[1]> = {}) => preguntasDelDueno(preguntasSinContestar(v), { ...chat, ...o }).suyas.map((i) => i.id);

test("contestada, cerrada, tirada o en curso no esperan; la sin contestar sigue", () => {
  const v = vista([item(1, { respuesta: { texto: "la A" } }), item(2)], { hecho: [item(3)], tirado: [item(4)], "en-curso": [item(5)] });
  assert.deepEqual(suyas(v), [2]);
});

test("la de una corrida del chat cuenta aunque haya caído en otro proyecto", () => {
  const v = vista([item(1, { proyecto: "diseno", clave: "pa:20261229-1:1" }), item(2, { proyecto: "diseno", clave: "pa:20261229-9:1" })]);
  assert.deepEqual(suyas(v), [1]);
});

test("la de una corrida de otro chat del mismo proyecto no es suya, pero queda entre las otras", () => {
  const v = vista([item(1, { clave: "pa:20261229-9:1" })]);
  const r = preguntasDelDueno(preguntasSinContestar(v), chat);
  assert.deepEqual([r.suyas.length, r.otras.length], [0, 1]);
  assert.deepEqual(suyas(v, { workers: ["20261229-9"] }), [1], "salvo que su aviso haya llegado a este chat");
});

test("sin corrida: cuenta si nació durante la misión, o si el chat la tiene anotada", () => {
  const v = vista([item(1), item(2, { creado: "2026-12-01T00:00:00-03:00" }), item(3, { creado: "2026-12-01T00:00:00-03:00", proyecto: "casa" }), item(4, { creado: "2026-12-01T00:00:00-03:00", proyecto: "casa" })]);
  assert.deepEqual(suyas(v, { pendientes: [{ hecho: false, tablero: 3 }, { hecho: true, tablero: 2 }], ids: [4] }), [1, 3, 4]);
});

test("por corrida y por la bitácora a la vez es una sola", () => {
  const v = vista([item(1, { clave: "pa:20261229-1:1" })]);
  assert.deepEqual(suyas(v, { pendientes: [{ hecho: false, tablero: 1 }], ids: [1], workers: ["20261229-1"] }), [1]);
});

test("la misma pregunta en dos items, o en el chat y en el tablero, cuenta una vez", () => {
  const l = [{ t: "¿Cuál va?" }, { t: "cual va" }, { t: "¿Cuál va? " }, { t: "¿Otra?" }];
  assert.deepEqual(sinRepetir(l, (x) => x.t).map((x) => x.t), ["¿Cuál va?", "cual va", "¿Otra?"], "sin acento no es el mismo texto: ante la duda, las dos");
  assert.deepEqual(sinRepetir(l, (x) => x.t, ["¿cuál va?"]).map((x) => x.t), ["cual va", "¿Otra?"]);
});

test("sin objetivo anotado la misión son las últimas 12 h", () => {
  assert.equal(desdeMision(null, 100_000), 100_000 - 12 * 3600);
  assert.equal(desdeMision(5, 100_000), 5);
});

test("Misión y «Cómo va» dan las mismas preguntas", () => {
  const i = (id: number, m: Record<string, unknown> = {}) => ({ ...item(id, m), tipo: "pregunta" as const, columna: "espera-dueno", tituloSimple: "", renglones: [], maquina: undefined, respuesta: null });
  const tablero = { columnas: { "espera-dueno": [i(1, { proyecto: "diseno", clave: "pa:20261229-1:1" }), i(2), i(3, { clave: "pa:20261229-9:1" }), i(4, { titulo: "¿Pregunta 2?" })] } } as never;
  const sesion = { objetivo: "", objetivoEn: chat.desde, pendientes: [], integrado: [], hecho: [] };
  const corridas = chat.corridas.map((h) => ({ ...h, inicio: 0 })) as never;
  const mision = preguntasDeMision(tablero, { sesion, corridas, slugs: {}, desde: chat.desde }).suyas.map((x) => x.id);
  const comoVa = loTuyo({ pide: [], tablero, refs: [], corridas, sesion, slugs: {}, ahora: chat.desde }).map((x) => x.item);
  assert.deepEqual([...comoVa].sort(), [...mision].sort());
  assert.equal(mision.length, 2);
});

test("la mano sigue al tablero: se apaga al contestar y vuelve con una pregunta nueva", async () => {
  let abierta = true;
  const espera = crearEspera(() => 1, { clasificar: async () => ({ motivo: abierta ? "pide" : "listo" }) });
  const mirar = async () => {
    const l = [{ id: "a", vivo: true, ocupado: false }] as { id: string; vivo: boolean; ocupado: boolean; espera?: { motivo: string } }[];
    await new Promise((r) => setImmediate(r));
    espera.aplicar(l as never);
    return l[0]!.espera?.motivo;
  };
  espera.aplicar([{ id: "a", vivo: true, ocupado: true }]);
  espera.aplicar([{ id: "a", vivo: true, ocupado: false }]);
  assert.equal(await mirar(), "pide");
  abierta = false;
  espera.revisar();
  assert.equal(await mirar(), "listo");
  abierta = true;
  espera.revisar();
  assert.equal(await mirar(), "pide");
});
