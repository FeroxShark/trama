"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const v = require("../src/vidrio");
const { rutasNativas } = require("../src/nativo");

const leer = (...r) => readFileSync(path.join(__dirname, "..", "src", ...r), "utf8");
const win = { plataforma: "win32", compilacion: 22621, efectos: true };

test("desde 22621: translúcida por defecto, y el ajuste manda", () => {
  assert.equal(v.estadoVidrio(win), "si");
  assert.equal(v.estadoVidrio({ ...win, ajuste: true }), "si");
  assert.equal(v.estadoVidrio({ ...win, ajuste: false }), "no");
});

test("Windows 10, Windows 11 21H2, efectos apagados u otro sistema: opaca y sin ajuste", () => {
  for (const x of [{ ...win, compilacion: 19045 }, { ...win, compilacion: 22000 }, { ...win, efectos: false }, { ...win, plataforma: "linux" }]) {
    assert.equal(v.estadoVidrio({ ...x, ajuste: true }), "sin");
  }
  assert.equal(v.compilacionDe("10.0.22631"), 22631);
  assert.equal(v.compilacionDe("raro"), 0);
});

test("las opciones: acrílico con fondo vacío y sin transparent; opaca como siempre", () => {
  assert.deepEqual(v.opcionesVidrio(true, "#0a0a0a"), { backgroundMaterial: "acrylic", backgroundColor: "#00000000" });
  assert.deepEqual(v.opcionesVidrio(false, "#0a0a0a"), { backgroundColor: "#0a0a0a" });
});

test("el material sigue al tema de Trama y no al de Windows", () => {
  assert.equal(v.modoGuardado({}), "dark");
  assert.equal(v.modoGuardado({ tema: "claro" }), "light");
  assert.equal(v.modoGuardado({ tema: "nord" }), "dark");
  assert.equal(v.modoGuardado({ tema: "sistema" }), "system");
  assert.equal(v.modoGuardado({ tema: "mio", mio: { fondo: "#fafafa" } }), "light");
  assert.equal(v.modoPintado({ simbolo: "#f4f5f7" }), "dark");
  assert.equal(v.modoPintado({ simbolo: "#0e1118" }), "light");
  assert.equal(v.modoPintado({ simbolo: "#0e1118", sigueSistema: true }), "system");
  assert.equal(v.modoPintado(undefined), "dark");
});

test("lee el ajuste de preferencias.json del motor; sin archivo o roto, nada elegido", () => {
  assert.equal(rutasNativas({ LOCALAPPDATA: "C:\\L" }).preferencias, "C:\\L\\trama\\estado\\hilos\\preferencias.json");
  assert.equal(rutasNativas({ LOCALAPPDATA: "C:\\L", HILOS_STATE: "C:\\E" }).preferencias, "C:\\E\\preferencias.json");
  assert.equal(v.leerPreferencias("x", () => '{"version":1,"vidrio":false}').vidrio, false);
  assert.equal(v.leerPreferencias("x", () => '{"vidrio":"si"}').vidrio, undefined);
  assert.deepEqual(v.leerPreferencias("x", () => "{roto"), {});
});

test("la carcasa crea la ventana con la regla y se la cuenta a la página por el preload", () => {
  const main = leer("main.js");
  assert.match(main, /\.\.\.vidrio\.opcionesVidrio\(acrilico, COLOR_FONDO\)/);
  assert.match(main, /additionalArguments: \[`--trama-vidrio=\$\{estado\}`\]/);
  assert.doesNotMatch(main, /transparent: true/);
  assert.match(leer("preload.js"), /--trama-vidrio=si/);
});

test("el asistente de instalación sigue opaco aunque comparta la ventana", () => {
  assert.match(leer("ui", "asistente.css"), /body \{[^}]*background: var\(--sup-0\);/);
  assert.match(leer("ui", "asistente.css"), /--sup-0: #0a0a0a;/);
});
