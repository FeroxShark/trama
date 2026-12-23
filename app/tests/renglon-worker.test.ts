// Un worker, un renglón: en la computadora escribe estado, nombre, ícono del modelo y tiempo; lo demás queda en el globo, el menú y el lector
// de pantalla. Misión y el celular siguen con sus dos líneas. La medida sobre la app de verdad: scripts/prueba-renglones.mjs.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { Hilo } from "../src/datos/contrato.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("src")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(new RegExp("\\\\", "g"), "/").replace(new RegExp("^(?!\\.)"), "./"), ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (/\.(png|svg|jpg|webp|woff2?)$/.test(url)) return { format: "module", source: "export default '';", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

const noop = () => {};
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: noop,
  removeEventListener: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  location: { search: "", hash: "" },
  document: {
    documentElement: { addEventListener: noop, removeEventListener: noop, toggleAttribute: noop },
    addEventListener: noop,
    removeEventListener: noop,
    getElementsByClassName: () => [],
    hidden: false,
    visibilityState: "visible",
  },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { DetalleWorker, datosWorker, globoWorker } = await import("../src/barra/DetalleWorker.tsx");
const { HILOS_RENGLONES } = await import("../src/datos/fixtures.ts");
cambiarIdioma("es");

const de = (tarea: string) => HILOS_RENGLONES.hilos.find((x) => x.tarea === tarea)!;
const pinta = (x: Hilo, renglon = true) => renderToStaticMarkup(h(DetalleWorker, { h: x, estado: x.estado, renglon }));
/** Lo que se ve: sin lo que es sólo para el lector de pantalla. */
const aLaVista = (html: string) => html.replace(/<span class="sr-only">[^<]*<\/span>/g, "").replace(/<[^>]*>/g, " ");

test("corriendo o terminado bien, el renglón no escribe estado, modelo ni esfuerzo: sólo el ícono del modelo", () => {
  const x = de("Sensor de humedad");
  const html = pinta(x);
  assert.match(html, /class="dw dw-r"/);
  assert.match(html, /data-parte="logo"/);
  assert.match(html, /class="sr-only">Trabajando</);
  assert.match(html, /class="sr-only">Sonnet 5\.5 · high</);
  assert.doesNotMatch(aLaVista(html), /Trabajando|Sonnet|high/);
  assert.match(pinta({ ...x, estado: "listo", duracion_s: 60 }), /class="sr-only">Terminó</);
});

test("en cola, falló o necesita algo: la palabra va en el renglón, y en cola queda el lugar del tiempo", () => {
  for (const [tarea, palabra] of [["Lista de compras", "en cola"], ["Exportar historial a planilla", "No terminó"], ["Elegir edición de la novela", "Le falta info"], ["Resumen del mes", "Murió"]] as const) {
    assert.match(pinta(de(tarea)), new RegExp(`class="dw-estado">${palabra}<`, "i"), tarea);
  }
  assert.match(pinta({ ...de("Sensor de humedad"), estado: "decision" }), /class="dw-estado">Te necesita</);
  const cola = pinta(de("Lista de compras"));
  assert.match(cola, /class="dw-tiempo"><\/span>/);
  assert.doesNotMatch(aLaVista(cola), /tope global/);
});

test("lo que el renglón no escribe está en el globo y arriba del menú del clic derecho", () => {
  const x = de("Lista de compras");
  for (const dicho of [globoWorker(x, x.estado), datosWorker(x, x.estado, "Laptop").join("\n")]) {
    for (const parte of ["Lista de compras", "Sonnet 5.5", "high", "tope global: 5 workers vivos"]) assert.ok(dicho.includes(parte), `${parte} en ${dicho}`);
  }
  assert.match(datosWorker(x, x.estado, "Laptop").at(-1)!, /Laptop/);
  const largo = HILOS_RENGLONES.hilos.find((y) => y.titulo)!;
  assert.equal(datosWorker(largo, largo.estado)[0], largo.titulo);
});

test("sin `renglon` (Misión y el celular) siguen las dos líneas, con el nombre del modelo y el motivo de la cola", () => {
  const html = pinta(de("Lista de compras"), false);
  assert.match(html, /class="dw"/);
  assert.match(html, /class="dw-datos"/);
  assert.match(html, /class="mm-nombre"/);
  assert.match(html, /class="dw-motivo">tope global/);
});
