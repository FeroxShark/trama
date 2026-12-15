// Ventana translúcida (electron/vidrio.ts): quién decide, qué opciones lleva la ventana y que la página ponga el atributo antes de pintar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { hayHyprland, opcionesVidrio, soportaVidrio, ventanaTranslucida, vidrioPorDefecto } from "../electron/vidrio.ts";

const raiz = path.join(import.meta.dirname, "..");
const leer = (...r: string[]) => readFileSync(path.join(raiz, ...r), "utf8");
const HYPR = { HYPRLAND_INSTANCE_SIGNATURE: "abc123" };

test("por defecto: translúcida sólo en Linux con Hyprland", () => {
  assert.equal(ventanaTranslucida({ plataforma: "linux", env: HYPR }), true);
  assert.equal(ventanaTranslucida({ plataforma: "linux", env: {} }), false);
  assert.equal(ventanaTranslucida({ plataforma: "linux", env: { HYPRLAND_INSTANCE_SIGNATURE: "" } }), false);
  assert.equal(vidrioPorDefecto("linux", HYPR), true);
  assert.equal(hayHyprland({}), false);
});

test("lo elegido manda sobre la sesión (en las dos direcciones)", () => {
  assert.equal(ventanaTranslucida({ plataforma: "linux", env: HYPR, ajuste: false }), false);
  assert.equal(ventanaTranslucida({ plataforma: "linux", env: {}, ajuste: true }), true);
  assert.equal(ventanaTranslucida({ plataforma: "linux", env: HYPR, ajuste: null }), true);
});

test("sin soporte (Windows, macOS) nunca es translúcida, elija lo que elija", () => {
  for (const plataforma of ["win32", "darwin"] as const) {
    assert.equal(soportaVidrio(plataforma), false);
    assert.equal(ventanaTranslucida({ plataforma, env: HYPR, ajuste: true }), false);
    assert.equal(ventanaTranslucida({ plataforma, env: HYPR }), false);
  }
});

test("las opciones: opaca como siempre, o transparente con fondo #00000000", () => {
  assert.deepEqual(opcionesVidrio(false, "#0a0a0a"), { backgroundColor: "#0a0a0a" });
  assert.deepEqual(opcionesVidrio(true, "#0a0a0a"), { transparent: true, backgroundColor: "#00000000" });
});

test("main.ts crea la ventana con esas opciones, sólo en pantalla real, y pasa lo real a la página", () => {
  const main = leer("electron", "main.ts");
  assert.match(main, /\.\.\.opcionesVidrio\(vidrioReal, "#0a0a0a"\)/);
  assert.doesNotMatch(main, /backgroundColor: "#0a0a0a"/);
  assert.match(main, /vidrioReal = !png && !pantalla && !prueba && ventanaTranslucida\(/);
  assert.match(main, /if \(vidrioReal\) q\.vidrio = "si"/);
});

test("index.html pone data-vidrio antes del primer pintado, sólo si la ventana es transparente", () => {
  const html = leer("index.html");
  assert.match(html, /if \(q\.get\("vidrio"\) === "si"\) \{\s*root\.setAttribute\("data-vidrio", "si"\)/);
  assert.match(html, /html\[data-vidrio="si"\]\[data-tema\]/);
});

test("el canal del ajuste está en el contrato, el preload y la carcasa nativa", () => {
  assert.match(leer("electron", "preload.cts"), /preferencias:vidrio/);
  assert.match(leer("electron", "canales", "contrato.ts"), /preferencias:vidrio/);
  assert.match(leer("..", "windows", "src", "canales.json"), /preferencias:vidrio/);
});

test("captura.sh acepta VIDRIO y lo pasa como HILOS_VIDRIO", () => {
  const sh = leer("scripts", "captura.sh");
  assert.match(sh, /VIDRIO=\/ruta\/img/);
  assert.match(sh, /HILOS_VIDRIO=/);
});
