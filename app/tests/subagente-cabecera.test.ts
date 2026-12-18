import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";

// El mismo JSX de la ventana, renderizado a texto sin abrir la aplicación.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = fileURLToPath(new URL(spec, ctx.parentURL));
      for (const archivo of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
        if (existsSync(archivo)) return next(pathToFileURL(archivo).href, ctx);
      }
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

const noop = () => {};
let angosto = true;
Object.assign(globalThis, {
  window: globalThis,
  location: { search: "?captura=subagente-vista&idioma=es", hash: "" },
  addEventListener: noop,
  removeEventListener: noop,
  matchMedia: (q: string) => ({ get matches() { return q === "(max-width: 35rem)" && angosto; }, addEventListener: noop, removeEventListener: noop }),
  document: {
    documentElement: { style: { setProperty: noop, removeProperty: noop }, setAttribute: noop },
    addEventListener: noop,
    removeEventListener: noop,
    getElementsByClassName: () => [],
    visibilityState: "visible",
  },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { fuente } = await import("../src/datos/fuente.ts");
const { Vista } = await import("../src/hilo/Vista.tsx");
const { LIDERES } = await import("../src/datos/fixtures.ts");
const u = (await fuente.subagentes())["s-fix-a3"][1];
const lider = LIDERES.lideres.find((l) => l.id === u.sid)!;

const cabecera = (conLider: boolean) => renderToStaticMarkup(h(Vista, {
  h: null,
  estado: null,
  settle: null,
  lider: null,
  sub: { clave: `sub:${u.sid}:${u.id}`, u, lider: conLider ? lider : null },
  settleLider: null,
  liderNuevo: false,
  alLiderCreado: noop,
  alLiderNuevo: noop,
  alCerrarLider: noop,
  alSettleLider: noop,
  barraAbierta: false,
  alAlternarBarra: noop,
  alCerrar: noop,
  alPasar: async () => {},
  alRetomar: noop,
})).split("</header>")[0];

test("en angosto el estado de un subagente se mantiene en el título aunque desaparezca su líder", () => {
  for (const conLider of [true, false]) {
    const html = cabecera(conLider);
    assert.match(html, /class="ruta-sub"><span class="estado c-[^"]+">/);
    assert.equal((html.match(/class="estado c-/g) ?? []).length, 1);
  }
});

test("en escritorio el estado sigue apareciendo una sola vez fuera del título", () => {
  angosto = false;
  for (const conLider of [true, false]) {
    const html = cabecera(conLider);
    assert.doesNotMatch(html, /class="ruta-sub"><span class="estado/);
    assert.equal((html.match(/class="estado c-/g) ?? []).length, 1);
  }
});
