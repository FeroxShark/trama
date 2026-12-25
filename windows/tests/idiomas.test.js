"use strict";
// Los textos de la carcasa en español y en inglés (src/ui/textos.js) y qué idioma se elige (src/idioma.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { TEXTOS, traductor } = require("../src/ui/textos");
const { elegirIdioma, idiomaGuardado } = require("../src/idioma");
const { ENTRADAS_NATIVO } = require("../src/manifiesto-nativo");
const { PASOS_NATIVO } = require("../src/pasos-nativo");

const leer = (r) => fs.readFileSync(path.join(__dirname, "..", "src", r), "utf8");
const variables = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("los dos idiomas tienen las mismas claves y las mismas variables, y ninguna vacía", () => {
  assert.deepEqual(Object.keys(TEXTOS.en).sort(), Object.keys(TEXTOS.es).sort());
  for (const [k, v] of Object.entries(TEXTOS.es)) {
    assert.ok(v.trim() && TEXTOS.en[k].trim(), k);
    assert.deepEqual(variables(TEXTOS.en[k]), variables(v), k);
  }
});

test("en inglés no quedó español", () => {
  for (const [k, v] of Object.entries(TEXTOS.en)) assert.doesNotMatch(v, /[áéíóúñ¿¡«»]|\b(el|los|las|una|que|para|tus?)\b/i, k);
});

test("WSL sólo se nombra donde ya estaba: para decir que no hace falta", () => {
  for (const d of Object.values(TEXTOS)) assert.deepEqual(Object.keys(d).filter((k) => /wsl|ubuntu/i.test(d[k])), ["instalar.n"]);
});

test("cada clave que se pide existe y cada clave se usa", () => {
  const fuentes = ["ui/asistente.js", "main.js", "nativo.js", "pasos-nativo.js", "pasos-comun.js"].map(leer).join("\n");
  // Las que se arman con una variable: el título y el texto de cada pantalla de trabajo, cada paso y lo que lista el desinstalador.
  const armadas = [
    ...["abriendo", "instalar", "instalarAct", "sistema", "motor"].flatMap((p) => [`${p}.t`, `${p}.d`]),
    ...PASOS_NATIVO.map((p) => `paso.${p.id}`),
    ...ENTRADAS_NATIVO.filter((e) => e.tipo !== "gestionado" && (e.quitar !== "nunca" || e.tipo === "compartido")).map((e) => `que.${e.id}`),
  ];
  for (const k of armadas) assert.ok(k in TEXTOS.es, `falta ${k}`);
  const sinUso = Object.keys(TEXTOS.es).filter((k) => !armadas.includes(k) && !fuentes.includes(`"${k}"`));
  assert.deepEqual(sinUso, []);
  const pedidas = [...fuentes.matchAll(/\bt\("([\w.]+)"/g)].map((m) => m[1]);
  assert.deepEqual(pedidas.filter((k) => !(k in TEXTOS.es)), []);
});

test("lo que lista el desinstalador en español dice lo mismo que el manifiesto", () => {
  for (const e of ENTRADAS_NATIVO) if (`que.${e.id}` in TEXTOS.es) assert.equal(TEXTOS.es[`que.${e.id}`], e.que);
});

test("traductor: reemplaza las variables tal cual, y una clave que no existe es un error", () => {
  assert.equal(traductor("en")("contador", { n: 2, total: 5 }), "Step 2 of 5");
  assert.equal(traductor("es")("falla.faltaRuta", { ruta: "C:\\$&\\{n}" }), "falta C:\\$&\\{n}");
  assert.equal(traductor("fr")("login.continuar"), "Continue");
  assert.throws(() => traductor("es")("no.existe"), /no\.existe/);
});

test("el idioma: gana el elegido en Trama; si no, español para «es…» e inglés para el resto", () => {
  for (const s of ["es", "es-AR", "es-419", "ES_es"]) assert.equal(elegirIdioma({ guardado: null, sistema: s }), "es", s);
  for (const s of ["en-US", "pt-BR", "est", "", undefined]) assert.equal(elegirIdioma({ guardado: null, sistema: s }), "en", String(s));
  assert.equal(elegirIdioma({ guardado: "en", sistema: "es-AR" }), "en");
  assert.equal(elegirIdioma({ guardado: "es", sistema: "en-US" }), "es");
});

test("idiomaGuardado: lo lee de preferencias.json; sin archivo, roto o con otro valor, null", () => {
  assert.equal(idiomaGuardado("x", () => '{"idioma":"es"}'), "es");
  for (const t of ["{}", "null", "{roto", '{"idioma":"fr"}']) assert.equal(idiomaGuardado("x", () => t), null, t);
  assert.equal(idiomaGuardado("/no/existe"), null);
});
