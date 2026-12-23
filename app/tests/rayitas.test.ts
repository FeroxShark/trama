// Las rayitas para saltar entre mensajes: qué mensajes cuentan (src/hilo/rayitas-logica.ts), dónde va cada una y el índice de lo que
// el chat no cargó (electron/marcas-chat.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Mensaje } from "../src/datos/contrato.ts";
import { marcasDeMensajes, TOPE_MARCA } from "../electron/marcas-chat.ts";
import { cercana, conPregunta, deItems, deMensajes, dibujadas, distribuir, iguales, marcasQueEntran, PASO, ultimaArriba, unir } from "../src/hilo/rayitas-logica.ts";
import { turnos } from "../src/hilo/turnos.ts";

const TS = "2026-12-20T12:00:00.000Z";
const yo = (i: number, texto: string, mas: Partial<Mensaje> = {}): Mensaje => ({ i, rol: "user", texto, herramientas: [], ts: TS, modelo: null, ...mas });
const el = (i: number, texto: string, mas: Partial<Mensaje> = {}): Mensaje => ({ i, rol: "assistant", texto, herramientas: [], ts: TS, modelo: "claude-opus-5-6", ...mas });
const foto = { tipo: "image/png", datos: "AAAA" };
const charla = [
  yo(0, "Primero"),
  el(1, "Hecho."),
  yo(2, "<task-notification>\n<task-id>x</task-id>\n</task-notification>"),
  el(3, "Terminó."),
  yo(4, "Mirá\n\nestas", { imagenes: [foto, foto] }),
  el(5, "¿Con cuál seguimos?"),
];

test("cuentan los mensajes de la persona, no los avisos; con sus imágenes", () => {
  const r = deItems(turnos(charla), new Set());
  assert.deepEqual(r.map((x) => [x.i, x.key, x.texto, x.fotos]), [[0, "m0", "Primero", 0], [4, "m4", "Mirá estas", 2]]);
  assert.deepEqual(deMensajes(charla), r, "del índice y de lo cargado salen iguales");
});

test("la pregunta del final se marca con el líder quieto; las abiertas, siempre", () => {
  const items = turnos(charla);
  assert.deepEqual(deItems(items, conPregunta(items, new Set(), false)).map((x) => x.pregunta), [false, true]);
  assert.deepEqual(deItems(items, conPregunta(items, new Set(), true)).map((x) => x.pregunta), [false, false]);
  assert.deepEqual(deItems(items, conPregunta(items, new Set(["m1"]), true)).map((x) => x.pregunta), [true, false]);
});

test("el índice: recorta, cuenta imágenes sin mandarlas, respeta el corte y marca la pregunta abierta", () => {
  const crudo = (m: Mensaje, mas: object = {}) => ({ rol: m.rol, texto: m.texto, ts: m.ts, marcas: {}, ...(m.imagenes ? { imagenes: m.imagenes } : {}), ...mas });
  const lista = [crudo(yo(0, "a".repeat(9000))), crudo(el(1, ""), { det: [{ nombre: "AskUserQuestion", id: "q1" }] }), crudo(charla[2]!, { marcas: { origen: "task-notification" } }), crudo(el(3, "")), crudo(charla[4]!), crudo(el(5, ""))];
  const r = marcasDeMensajes(lista, { limpiar: (m) => m, abierta: (id) => id === "q1" });
  assert.equal(r[0]!.texto.length, TOPE_MARCA);
  assert.ok(!JSON.stringify(r).includes("AAAA"));
  assert.deepEqual(deMensajes(r as unknown as Mensaje[]).map((x) => [x.i, x.fotos, x.pregunta]), [[0, 0, true], [4, 2, false]]);
  assert.deepEqual(marcasDeMensajes(lista, { antes: 4, limpiar: (m) => m, abierta: () => false }).map((x) => x.i), [0, 2]);
});

test("unir no repite lo que ya está cargado", () => {
  const r = deMensajes([yo(0, "a"), yo(2, "b"), yo(4, "c")]);
  assert.deepEqual(unir(r, r.slice(1), 2).map((x) => x.i), [0, 2, 4]);
  assert.ok(iguales(r, deMensajes([yo(0, "a"), yo(2, "b"), yo(4, "c")])));
  assert.ok(!iguales(r, r.slice(1)));
});

test("entran todas entre los bordes y arriba de las flechas, de 2 a 1000", () => {
  for (const n of [2, 40, 150, 1000]) {
    const rs = Array.from({ length: n }, (_, k) => ({ ts: 1_766_000_000 + Math.floor(k / 9) * 86_400 }));
    const { ys, paso } = distribuir(rs, 900);
    assert.ok(paso > 0 && paso <= PASO);
    assert.ok(ys[0]! >= 16 && ys.at(-1)! <= 900 - 78, `${n}: ${ys[0]} a ${ys.at(-1)}`);
    assert.ok(ys.every((y, k) => !k || y > ys[k - 1]!));
    const d = dibujadas(ys, paso);
    assert.ok(d.length <= 300 && d.every((k, j) => !j || ys[k]! - ys[d[j - 1]!]! >= Math.min(paso, 3) - 1e-9));
    for (const k of [0, n >> 1, n - 1]) assert.equal(cercana(ys, ys[k]!), k);
    assert.equal(cercana(ys, ys[0]! - 40), -1);
  }
});

test("las marcas no se pisan y la pregunta gana", () => {
  const nada = { fotos: 0, pregunta: false };
  const rs = [{ fotos: 1, pregunta: false }, { fotos: 2, pregunta: true }, nada, { fotos: 1, pregunta: false }];
  assert.deepEqual(marcasQueEntran(rs, [10, 15, 20, 25]).map((m) => [m.k, m.que, m.junto]), [[0, "fotos", false], [1, "pregunta", true], [3, "fotos", false]]);
  assert.deepEqual(marcasQueEntran([rs[0]!, rs[0]!], [10, 15]).map((m) => m.k), [1]);
});

test("la actual es la última que empieza arriba del límite", () => {
  const tops = [-500, -20, 130, 900];
  assert.equal(ultimaArriba(4, (k) => tops[k]!, 140), 2);
  assert.equal(ultimaArriba(4, (k) => tops[k]!, -600), -1);
});
