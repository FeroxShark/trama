// Ventana translúcida (electron/vidrio.ts): quién decide, qué opciones lleva la ventana y que la página ponga el atributo antes de pintar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { COMPILACION_ACRILICO, compilacionDe, hayHyprland, opcionesVidrio, soportaVidrio, ventanaTranslucida, vidrioPorDefecto } from "../electron/vidrio.ts";
import { estadoVidrio } from "../src/vidrio.ts";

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

test("sin soporte (macOS, Windows viejo) nunca es translúcida, elija lo que elija", () => {
  for (const [plataforma, compilacion] of [["darwin", 22631], ["win32", 19045], ["win32", 22000], ["win32", undefined]] as const) {
    assert.equal(soportaVidrio(plataforma, compilacion), false);
    assert.equal(ventanaTranslucida({ plataforma, compilacion, env: HYPR, ajuste: true }), false);
    assert.equal(ventanaTranslucida({ plataforma, compilacion, env: HYPR }), false);
  }
});

test("Windows 11 22H2: translúcida por defecto, el ajuste manda y sin efectos del sistema es opaca", () => {
  const win = { plataforma: "win32" as const, env: {}, compilacion: 22621 };
  assert.equal(ventanaTranslucida(win), true);
  assert.equal(ventanaTranslucida({ ...win, ajuste: true }), true);
  assert.equal(ventanaTranslucida({ ...win, ajuste: false }), false);
  assert.equal(ventanaTranslucida({ ...win, ajuste: true, efectos: false }), false);
  assert.equal(compilacionDe("10.0.22621"), 22621);
});

test("la regla de la carcasa (windows/src/vidrio.js) coincide con ésta", () => {
  const carcasa = createRequire(import.meta.url)("../../windows/src/vidrio.js");
  assert.equal(carcasa.COMPILACION_MINIMA, COMPILACION_ACRILICO);
  for (const plataforma of ["win32", "linux", "darwin"] as const) {
    for (const compilacion of [19045, 22000, 22621, 26100]) {
      for (const efectos of [true, false]) {
        for (const ajuste of [undefined, true, false]) {
          const aca = ventanaTranslucida({ plataforma, compilacion, efectos, ajuste, env: {} });
          // La carcasa sólo corre en Windows: fuera de ahí no decide nada (en Linux manda esta función).
          assert.equal(carcasa.estadoVidrio({ plataforma, compilacion, efectos, ajuste }) === "si", plataforma === "win32" && aca, `${plataforma} ${compilacion} ${efectos} ${ajuste}`);
        }
      }
    }
  }
});

test("la página: translúcida sólo si la ventana lo es; un navegador o el celular contra un Windows siguen opacos", () => {
  // Lo que sirve el motor de Windows por red: el ajuste viaja, `vidrio=si` no, y no hay carcasa.
  const q = new URLSearchParams("plataforma=win32&vidrioaj=si");
  assert.equal(estadoVidrio(q).real, false);
  assert.equal(estadoVidrio(q, { real: true, soportado: true }).real, true);
  assert.equal(estadoVidrio(q, { real: false, soportado: true }).soportado, true);
  // Efectos apagados: la carcasa dice que no se puede y el interruptor no aparece.
  assert.equal(estadoVidrio(q, { real: false, soportado: false }).soportado, false);
  assert.equal(estadoVidrio(new URLSearchParams("vidrio=si")).real, true);
  assert.equal(estadoVidrio(null).real, false);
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
  assert.match(html, /if \(q\.get\("vidrio"\) === "si" \|\| \(window\.carcasa && window\.carcasa\.vidrio && window\.carcasa\.vidrio\.real\)\) \{\s*root\.setAttribute\("data-vidrio", "si"\)/);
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
