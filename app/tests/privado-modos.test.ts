import assert from "node:assert/strict";
import { test } from "node:test";
import * as hilo from "../src/hilo/modos.ts";
import { diferencia } from "../src/privado/diferencia.ts";
import * as privado from "../src/privado/modos.ts";

test("los modos de Privado siguen iguales a los del chat normal", () => {
  assert.deepEqual(privado.MODOS, hilo.MODOS);
  assert.deepEqual(privado.ASPECTO, hilo.ASPECTO);
  assert.equal(privado.MODO_DEFAULT, hilo.MODO_DEFAULT);
  for (const m of privado.MODOS) assert.equal(privado.siguienteModo(m), hilo.siguienteModo(m));
});

test("diferencia: deja lo común como contexto y marca lo que sale y lo que entra con signo", () => {
  assert.deepEqual(diferencia("a\nb\nc", "a\nB\nB2\nc").map((r) => r.signo + r.texto), [" a", "−b", "+B", "+B2", " c"]);
  assert.deepEqual(diferencia("", "x").map((r) => r.signo + r.texto), ["+x"]);
  assert.deepEqual(diferencia("a\na", "a").map((r) => r.signo + r.texto), [" a", "−a"]);
});
