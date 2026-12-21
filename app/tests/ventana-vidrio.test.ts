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
  assert.equal(estadoVidrio(q).acrilico, false);
  assert.equal(estadoVidrio(q, { real: true, soportado: true }, "win32").real, true);
  assert.equal(estadoVidrio(q, { real: true, soportado: true }, "win32").acrilico, true);
  assert.equal(estadoVidrio(q, { real: false, soportado: true }, "win32").soportado, true);
  assert.equal(estadoVidrio(q, { real: false, soportado: true }, "win32").acrilico, false);
  // Efectos apagados: la carcasa dice que no se puede y el interruptor no aparece.
  assert.equal(estadoVidrio(q, { real: false, soportado: false }, "win32").soportado, false);
  assert.equal(estadoVidrio(new URLSearchParams("vidrio=si")).real, true);
  // En Linux con vidrio activo nunca entra el perfil de acrílico de Windows.
  assert.equal(estadoVidrio(new URLSearchParams("vidrio=si")).acrilico, false);
  assert.equal(estadoVidrio(new URLSearchParams("vidrio=si&plataforma=win32")).acrilico, true);
  assert.equal(estadoVidrio(null).real, false);
  assert.equal(estadoVidrio(null).acrilico, false);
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

/** Extrae las declaraciones `--x: valor;` de un bloque exacto de CSS. */
function declaracionesBloque(css: string, selector: string): Record<string, string> {
  const i = css.indexOf(selector + " {");
  assert.ok(i >= 0, `falta ${selector}`);
  const cuerpo = css.slice(i + selector.length + 2, css.indexOf("\n}", i));
  return Object.fromEntries([...cuerpo.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].replace(/\s+/g, " ").trim()]));
}

/** Porcentaje de opacidad en `color-mix(in srgb, var(--x) N%, transparent)`. */
function porcentajeMix(valor: string): number {
  const m = valor.match(/color-mix\(in srgb,\s*var\(--[\w-]+\)\s+(\d+)%,\s*transparent\)/);
  assert.ok(m, `tinte inválido: ${valor}`);
  return Number(m[1]);
}

test("Windows 11 (acrílico): marca aparte antes del primer pintado, tintes más livianos y huecos apenas oscurecidos en una sola capa, sin tocar Linux", () => {
  const html = leer("index.html");
  assert.match(
    html,
    /if \(q\.get\("vidrio"\) === "si" \|\| \(window\.carcasa && window\.carcasa\.vidrio && window\.carcasa\.vidrio\.real\)\) \{[\s\S]*?if \(\(window\.carcasa && window\.carcasa\.plataforma === "win32"\) \|\| q\.get\("plataforma"\) === "win32"\) \{\s*root\.setAttribute\("data-vidrio-material", "acrilico"\);/,
  );

  const tokens = leer("src", "tokens.css");
  const linux = declaracionesBloque(tokens, ':root[data-vidrio="si"]');
  const linuxClaro = declaracionesBloque(tokens, ':root[data-vidrio="si"][data-tema="claro"]');
  const win = declaracionesBloque(tokens, ':root[data-vidrio="si"][data-vidrio-material="acrilico"]');
  const winClaro = declaracionesBloque(tokens, ':root[data-vidrio="si"][data-vidrio-material="acrilico"][data-tema="claro"]');

  // Linux conserva sus tintes de siempre.
  assert.equal(porcentajeMix(linux["--tinte-panel"]), 68);
  assert.equal(porcentajeMix(linux["--tinte-panel-centro"]), 88);
  assert.equal(linux["--lienzo"], "transparent");
  assert.equal(porcentajeMix(linuxClaro["--tinte-panel"]), 81);
  assert.equal(porcentajeMix(linuxClaro["--tinte-panel-centro"]), 83);

  // Windows no pisa `--lienzo` (para que `#root`, `.app` y `.acople` no apilen el oscurecimiento tres veces) y usa `--lienzo-acrilico` en `html`.
  assert.equal(win["--lienzo"], undefined);
  assert.equal(winClaro["--lienzo"], undefined);
  const pasoHueco = porcentajeMix(win["--lienzo-acrilico"]);
  const pasoHuecoClaro = porcentajeMix(winClaro["--lienzo-acrilico"]);
  assert.ok(pasoHueco > 0 && pasoHueco <= 45, `hueco oscuro de Windows fuera de rango: ${pasoHueco}%`);
  assert.ok(pasoHuecoClaro > 0 && pasoHuecoClaro <= 35, `hueco claro de Windows fuera de rango: ${pasoHuecoClaro}%`);
  assert.match(win["--lienzo-acrilico"], /var\(--fondo\)/);
  assert.match(winClaro["--lienzo-acrilico"], /var\(--fondo\)/);

  // Los paneles en Windows son más transparentes que en Linux (incluso sumando el velo suave de `html`), así no duplican el acrílico del sistema.
  const efectivo = (hueco: number, panel: number) => 100 - ((100 - hueco) * (100 - panel)) / 100;
  assert.ok(efectivo(pasoHueco, porcentajeMix(win["--tinte-panel"])) < porcentajeMix(linux["--tinte-panel"]));
  assert.ok(efectivo(pasoHueco, porcentajeMix(win["--tinte-panel-centro"])) < porcentajeMix(linux["--tinte-panel-centro"]));
  assert.ok(efectivo(pasoHuecoClaro, porcentajeMix(winClaro["--tinte-panel"])) < porcentajeMix(linuxClaro["--tinte-panel"]));
  assert.ok(efectivo(pasoHuecoClaro, porcentajeMix(winClaro["--tinte-panel-centro"])) < porcentajeMix(linuxClaro["--tinte-panel-centro"]));
  // El chat sigue teniendo más cuerpo que las columnas laterales para leer cómodo.
  assert.ok(porcentajeMix(win["--tinte-panel-centro"]) > porcentajeMix(win["--tinte-panel"]));
  assert.ok(porcentajeMix(winClaro["--tinte-panel-centro"]) > porcentajeMix(winClaro["--tinte-panel"]));

  // `index.css` aplica `--lienzo-acrilico` sólo en `html` (vence a `index.html` por especificidad, sin tocar `body`, `#root`, `.app` ni `.acople`).
  const indexCss = leer("src", "index.css");
  assert.match(indexCss, /html\[data-vidrio="si"\]\[data-vidrio-material="acrilico"\]\[data-tema\]\s*\{\s*background:\s*var\(--lienzo-acrilico\);/);
});
