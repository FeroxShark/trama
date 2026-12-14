// La columna única: con Chats solo a la izquierda, `Acople` dibuja el riel como marco suyo; si no, lo deja aparte.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { Acople as Acomodo } from "../src/barra/acople-logica.ts";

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
  document: { documentElement: { addEventListener: noop, removeEventListener: noop }, addEventListener: noop, removeEventListener: noop, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { acopleDeFabrica, mover, alternarPlegado } = await import("../src/barra/acople-logica.ts");
const { Acople } = await import("../src/barra/Acople.tsx");
const { Riel } = await import("../src/barra/Riel.tsx");
cambiarIdioma("es");

const ficha = { proyecto: "atlas", estado: "quieto" as const, detalle: "", corriendo: 0, desde: 0, apagado: false, cumple: { necesita: false, corriendo: false, integrar: false } };

function dibujar(acople: Acomodo, plegado = false): string {
  const panel = (titulo: string, contenido: string) => ({ titulo, icono: null, contenido });
  return renderToStaticMarkup(
    h(Acople, {
      paneles: { chats: panel("Chats", "ARBOL-DE-CHATS"), mision: panel("Misión", "MISION") },
      vivos: ["chats", "mision"],
      centro: "CENTRO",
      control: { acople, mover: noop, cerrar: noop, abrir: noop, plegar: noop, redimensionar: noop, repartir: noop, restablecer: noop, restablecerZona: noop, restablecerPartes: noop },
      riel: {
        plegado,
        anchoClasico: 224,
        dibujar: (estado, marco) =>
          h(Riel, {
            fichas: [ficha], filtro: null, viendo: null, alFiltrar: noop, alOcultar: noop, alMenu: noop, alModo: noop,
            modo: estado === "plegado" ? "angosto" : "ancho",
            cuentas: { necesita: 0, corriendo: 0, integrar: 0 }, ver: null, alVer: noop, alTodos: noop,
            cupos: h("div", { className: "uso-de-prueba" }), pie: null,
            ...marco,
          }),
      },
    }),
  );
}
const cuantos = (html: string, algo: string) => html.split(algo).length - 1;

test("en el marco: un solo árbol, un solo Uso, ninguna ficha y los controles de Chats en la cabecera", () => {
  const html = dibujar(acopleDeFabrica());
  assert.equal(cuantos(html, "ARBOL-DE-CHATS"), 1);
  assert.equal(cuantos(html, "uso-de-prueba"), 1);
  assert.doesNotMatch(html, /riel-p"|riel-todos/);
  assert.match(html, /class="riel-cab">.*class="acople-marco-controles">.*acople-agarradera.*aria-label="Más acciones de Chats"/);
  // Plegar el panel va en el menú «⋯», no suelto en la cabecera.
  assert.doesNotMatch(html, /aria-label="Plegar Chats"/);
  assert.ok(html.indexOf('data-panel="chats"') < html.indexOf("riel-cab"), "el riel va adentro del panel");
});

test("al mover o plegar Chats vuelve el riel clásico, aparte y con fichas", () => {
  for (const a of [mover(acopleDeFabrica(), "chats", "der"), alternarPlegado(acopleDeFabrica(), "chats")]) {
    const html = dibujar(a);
    assert.match(html, /^<div class="riel"/);
    assert.doesNotMatch(html, /data-marco|acople-marco-controles/);
    assert.equal(cuantos(html, 'class="riel-p"'), 1);
    assert.equal(cuantos(html, "uso-de-prueba"), 1);
    assert.ok(cuantos(html, "ARBOL-DE-CHATS") <= 1);
  }
});

test("plegada con Ctrl+B quedan los monogramas y no se dibuja Chats", () => {
  const html = dibujar(acopleDeFabrica(), true);
  assert.match(html, /^<div class="riel" data-modo="angosto"/);
  assert.equal(cuantos(html, "ARBOL-DE-CHATS"), 0);
  assert.doesNotMatch(html, /data-panel="chats"/);
});
