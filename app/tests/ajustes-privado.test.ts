// Ajustes > Privado (src/paneles/ajustes-privado.ts): la validación de los minutos y de la frase nueva, las opciones del modelo
// local, y que cada clave aj.privado.* (y aj.cat.privado) exista en es y en en, con las mismas variables. Puro: sin React ni puente.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { errorFraseNueva, FRASE_MAX, FRASE_MIN, frasesDistintas, idDeLocal, localDe, minutosValidos, opcionesLocal, puedeCambiarFrase } from "../src/paneles/ajustes-privado.ts";

test("minutosValidos: un entero de 1 a 120 (los espacios alrededor no cuentan)", () => {
  assert.equal(minutosValidos("15"), 15);
  assert.equal(minutosValidos(" 7 "), 7);
  assert.equal(minutosValidos("1"), 1);
  assert.equal(minutosValidos("120"), 120);
  for (const malo of ["0", "121", "-1", "12.5", "1e2", "", "   ", "abc", "1000"]) assert.equal(minutosValidos(malo), null, `«${malo}» debería no valer`);
});

test("errorFraseNueva: entre 12 y 1024 caracteres, en una sola línea", () => {
  assert.equal(errorFraseNueva("x".repeat(FRASE_MIN - 1)), "corta");
  assert.equal(errorFraseNueva("x".repeat(FRASE_MIN)), null);
  assert.equal(errorFraseNueva("x".repeat(FRASE_MAX)), null);
  assert.equal(errorFraseNueva("x".repeat(FRASE_MAX + 1)), "larga");
  assert.equal(errorFraseNueva("uno dos tres\ncuatro cinco"), "salto");
  assert.equal(errorFraseNueva("uno dos tres\u2028cuatro"), "salto");
});

test("frasesDistintas: sólo dice algo cuando la repetida ya tiene texto y no coincide", () => {
  assert.equal(frasesDistintas("abcdefghijkl", ""), false);
  assert.equal(frasesDistintas("abcdefghijkl", "abcdefghijkl"), false);
  assert.equal(frasesDistintas("abcdefghijkl", "abcdefghijkm"), true);
});

test("puedeCambiarFrase: hay carpeta, está bloqueada, la actual no está vacía, la nueva vale y la repetida coincide", () => {
  const base = { existe: true, abierta: false, vieja: "frase vieja larga", nueva: "frase nueva larga", repetida: "frase nueva larga" };
  assert.equal(puedeCambiarFrase(base), true);
  assert.equal(puedeCambiarFrase({ ...base, existe: false }), false, "sin carpeta");
  assert.equal(puedeCambiarFrase({ ...base, abierta: true }), false, "con la bóveda abierta");
  assert.equal(puedeCambiarFrase({ ...base, vieja: "" }), false, "sin frase actual");
  assert.equal(puedeCambiarFrase({ ...base, nueva: "corta", repetida: "corta" }), false, "nueva corta");
  assert.equal(puedeCambiarFrase({ ...base, repetida: "frase nueva larg" }), false, "repetida distinta");
});

test("opcionesLocal: «El primero disponible» y los locales; uno guardado que ya no está queda deshabilitado", () => {
  const etiquetas = { primero: "El primero disponible", noEsta: "No está entre los locales" };
  const locales = [{ id: "llama3", nombre: "Llama 3" }, { id: "ollama:qwen4", nombre: "Qwen 4" }];
  const sinElegir = opcionesLocal(locales, null, etiquetas);
  assert.deepEqual(
    sinElegir.map((o) => o.id),
    ["", "llama3", "ollama:qwen4"],
  );
  assert.equal(sinElegir[0].nombre, "El primero disponible");
  const quitado = opcionesLocal(locales, "ollama:viejo", etiquetas);
  assert.deepEqual(
    quitado.map((o) => o.id),
    ["", "llama3", "ollama:qwen4", "ollama:viejo"],
  );
  assert.deepEqual(quitado[3], {
    id: "ollama:viejo", nombre: "ollama:viejo", desc: "No está entre los locales", deshabilitada: true,
  });
});

test("localDe e idDeLocal: «el primero disponible» es null en Trama y vacío en el selector", () => {
  assert.equal(localDe(""), null);
  assert.equal(localDe("ollama:llama3"), "ollama:llama3");
  assert.equal(idDeLocal(null), "");
  assert.equal(idDeLocal("ollama:llama3"), "ollama:llama3");
});

test("cada clave aj.privado.* y aj.cat.privado está en es y en en, con las mismas variables", () => {
  const leer = (f: string) => readFileSync(path.join(import.meta.dirname, "..", "src", "i18n", f), "utf8");
  const mapa = (src: string) => new Map([...src.matchAll(/^\s*"(aj\.(?:privado|cat\.privado)[^"]*)": "((?:[^"\\]|\\.)*)"/gm)].map((m) => [m[1], m[2]] as const));
  const es = mapa(leer("es.ts"));
  const en = mapa(leer("en.ts"));
  assert.ok(es.size >= 40, `pocas claves en es: ${es.size}`);
  assert.deepEqual([...en.keys()].sort(), [...es.keys()].sort());
  const variables = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)]
      .map((m) => m[1])
      .sort()
      .join(",");
  for (const [k, v] of es) assert.equal(variables(en.get(k) ?? ""), variables(v), `variables distintas en ${k}`);
});
