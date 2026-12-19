// La key de Artificial Analysis en la bienvenida (paso «Modelos automáticos»): (1) lo que quedó escrito sin tocar «Guardar clave» se guarda y prueba
// al tocar «Guardar y seguir» (`resolverClavePendiente`; una key rechazada frena el paso, el campo vacío no); (2) sin key el campo no dice «✕ Sin clave»
// en rojo (`sinAvisoVacio`), y en Ajustes sigue igual. Renderiza el `CampoClave` de verdad, con el estado de React reemplazado por uno que se puede mirar.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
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

Object.assign(globalThis, { window: globalThis, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" } });
const react = createRequire(import.meta.url)("react");
react.useSyncExternalStore = (_s: unknown, leer: () => unknown) => leer();
// Estado de mentira para llamar al componente como función: el valor inicial, y un setter que deja anotado lo que se puso.
const puestos: unknown[] = [];
react.useState = (ini: unknown) => [ini, (v: unknown) => void puestos.push(v)];

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { CampoClave } = await import("../src/paneles/AjustesDsh.tsx");
const { resolverClavePendiente } = await import("../src/paneles/bienvenida-pasos.ts");

const base = { nombre: "ARTIFICIAL_ANALYSIS_API_KEY", que: "Artificial Analysis", hay: false, ocupado: false, alGuardar: async () => true, alBorrar: () => {} };

test("sin key, en Ajustes el campo dice «Sin clave» como error; en la bienvenida (sinAvisoVacio) no sale ni la cruz", () => {
  const ajustes = renderToStaticMarkup(h(CampoClave, base));
  assert.match(ajustes, /data-estado="no"/);
  assert.match(ajustes, /Sin clave|No key/);
  const bienvenida = renderToStaticMarkup(h(CampoClave, { ...base, sinAvisoVacio: true }));
  assert.doesNotMatch(bienvenida, /data-estado="no"/);
  assert.doesNotMatch(bienvenida, /Sin clave|No key/);
  assert.match(bienvenida, /type="password"/, "el campo sigue estando");
});

test("con key guardada, sinAvisoVacio no cambia nada: sigue «Clave guardada»", () => {
  const a = renderToStaticMarkup(h(CampoClave, { ...base, hay: true }));
  const b = renderToStaticMarkup(h(CampoClave, { ...base, hay: true, sinAvisoVacio: true }));
  assert.equal(a, b);
  assert.match(b, /data-estado="ok"/);
});

test("lo que se escribe en el campo llega a alEscribir (y vaciarlo también)", () => {
  const visto: string[] = [];
  const el: any = (CampoClave as any)({ ...base, alEscribir: (v: string) => visto.push(v) });
  const input = JSON.stringify(el, (_k, v) => (typeof v === "function" ? "fn" : v)).includes('"type":"password"');
  assert.ok(input);
  // Busca el <input> en el árbol y simula lo que hace el navegador al escribir.
  const buscar = (n: any): any => (n && typeof n === "object" ? (n.type === "input" ? n : [].concat(n.props?.children ?? []).map(buscar).find(Boolean)) : null);
  const campo = buscar(el);
  campo.props.onChange({ target: { value: "aa_clave" } });
  assert.deepEqual(visto, ["aa_clave"]);
  assert.deepEqual(puestos.at(-1), "aa_clave");
});

const fallo = (tipo: string) => ({ ok: false, tipo, detalle: "" }) as any;

test("«Guardar y seguir» con el campo vacío no guarda ni prueba nada", async () => {
  let llamadas = 0;
  const f = { guardar: async () => (llamadas++, true), probar: async () => (llamadas++, null) };
  assert.equal(await resolverClavePendiente("", f), "vacio");
  assert.equal(await resolverClavePendiente("   ", f), "vacio");
  assert.equal(llamadas, 0);
});

test("una key escrita sin guardar se guarda (sin espacios) y se prueba; si sirve, sigue", async () => {
  const vistos: string[] = [];
  const f = { guardar: async (v: string) => (vistos.push(v), true), probar: async () => ({ ok: true, modelos: 120 }) as any };
  assert.equal(await resolverClavePendiente("  aa_buena  ", f), "seguir");
  assert.deepEqual(vistos, ["aa_buena"]);
});

test("si la key está mal, se queda en el paso; si no se pudo guardar, también", async () => {
  const mala = { guardar: async () => true, probar: async () => fallo("clave") };
  assert.equal(await resolverClavePendiente("aa_mala", mala), "quedarse");
  let probo = false;
  const sinGuardar = { guardar: async () => false, probar: async () => ((probo = true), null) };
  assert.equal(await resolverClavePendiente("aa_x", sinGuardar), "quedarse");
  assert.equal(probo, false, "si no se guardó, no se prueba");
});

test("si no se pudo probar (sin red, límite, PC remota), la key ya quedó guardada y sigue", async () => {
  for (const r of [fallo("red"), fallo("limite"), fallo("forma"), null]) {
    assert.equal(await resolverClavePendiente("aa_x", { guardar: async () => true, probar: async () => r }), "seguir");
  }
});
