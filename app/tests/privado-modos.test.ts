import assert from "node:assert/strict";
import { test } from "node:test";
import { effortLocal } from "../electron/lider-arma.ts";
import * as hilo from "../src/hilo/modos.ts";
import { diferencia } from "../src/privado/diferencia.ts";
import { effortCercano } from "../src/privado/esfuerzo.ts";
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

test("el effort que muestra el selector es el mismo que usa el main", () => {
  const escala = ["minimal", "low", "medium", "high", "xhigh", "max"];
  assert.equal(effortCercano("medium", ["low", "high", "xhigh"]), "high");
  assert.equal(effortCercano("max", ["low", "high"]), "high");
  // Todas las combinaciones de niveles del servidor, en cualquier orden.
  for (let mascara = 0; mascara < 1 << escala.length; mascara++) {
    const niveles = escala.filter((_, i) => mascara & (1 << i));
    for (const e of escala) {
      assert.equal(effortCercano(e, niveles), effortLocal(e, niveles), `${e} en ${niveles}`);
      assert.equal(effortCercano(e, [...niveles].reverse()), effortLocal(e, niveles), `${e} en ${niveles} al revés`);
    }
  }
});
