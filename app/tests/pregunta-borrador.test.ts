// La respuesta a medio escribir en el campo de una pregunta sobrevive a cambiar de chat y a recargar (src/hilo/pregunta-borrador.ts).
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
const sinSoltar = () => () => {};
Object.assign(globalThis, {
  window: globalThis,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  location: { search: "?fixtures=0", hash: "" },
  addEventListener() {},
  removeEventListener() {},
  document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" },
  hilos: { hilos: { leer: async () => ({ n: 1, datos: { hilos: [] } }), guardados: async () => null, alCambiar: sinSoltar, alEvento: sinSoltar }, preferencias: { leer: async () => ({}) }, lider: {} },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_s: unknown, leer: () => unknown) => leer();
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { TarjetaPregunta } = await import("../src/hilo/Preguntas.tsx");
const { fotoGuardable, restaurarCaja } = await import("../src/hilo/envios-borrador.ts");
const { ponerBorrador, soltarBorrador } = await import("../src/hilo/borradores.ts");

const K = "lider:a";
const t = { clave: "p1#0", origen: "modelo" as const, pedido: "p1", q: 0, pregunta: "¿Qué color?", contexto: "", opciones: [], varias: false };
/** Monta la tarjeta de cero (como al volver al chat) y dice qué hay en su campo. */
const campo = (borradorDe: string | undefined, mas = {}) =>
  /<textarea[^>]*>([^<]*)<\/textarea>/.exec(renderToStaticMarkup(h(TarjetaPregunta, { t, n: 1, total: 1, plegada: false, alPlegar() {}, elegidas: [], ocupada: false, alElegir() {}, campo: { escribir() {} }, borradorDe, ...mas } as never)))?.[1];

test("desmontar y montar la pregunta, o recargar, conserva la respuesta a medio escribir; contestarla la borra", async () => {
  const { borrarRespuesta, ponerRespuesta } = await import("../src/hilo/pregunta-borrador.ts");
  ponerBorrador(K, { texto: "la caja del chat" });
  ponerRespuesta(K, "p1#0", "un verde medio");
  assert.equal(campo(K), "un verde medio");
  assert.equal(campo(K, { t: { ...t, clave: "p1#1", q: 1 } }), "", "la otra pregunta no la hereda");
  // Recarga: sólo queda lo guardado.
  const g = structuredClone(fotoGuardable()[K]);
  soltarBorrador(K);
  assert.equal(campo(K), "");
  restaurarCaja(K, g.texto, g.extra);
  assert.equal(campo(K), "un verde medio");
  assert.equal(g.texto, "la caja del chat", "no se mezcla con la caja");
  ponerRespuesta(K, "p1#1", "otra");
  borrarRespuesta(K, (c) => c.startsWith("p1#"));
  assert.equal(campo(K), "");
  assert.equal(fotoGuardable()[K].extra, undefined);
});

test("de preguntas que ya no están no se junta basura: quedan las últimas 20", async () => {
  const { leerRespuesta, ponerRespuesta } = await import("../src/hilo/pregunta-borrador.ts");
  for (let i = 0; i < 25; i++) ponerRespuesta(K, `x${i}`, `r${i}`);
  assert.equal(leerRespuesta(K, "x4"), "");
  assert.equal(leerRespuesta(K, "x5"), "r5");
  assert.equal(leerRespuesta(K, "x24"), "r24");
});
