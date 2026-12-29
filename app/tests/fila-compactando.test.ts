// La fila de un chat (el líder) en la lista dice «compactando» mientras compacta, como la de un trabajo (src/barra/Fila.tsx). Es la
// misma fila en la computadora y en el celular. La marca va puesta a mano: quién la deja lo prueban compactando.test.ts (el hook
// de Claude) y lider-gemini.test.ts (un chat de la app sin hooks). Sin DOM: se renderiza a texto con react-dom/server.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

/** Quién compacta en esta prueba: id → desde cuándo (epoch s). */
const marcas: Record<string, number> = {};
Object.assign(globalThis, { marcasDePrueba: marcas });
const falsa = "data:text/javascript,export const useCompactando = (id) => (id ? globalThis.marcasDePrueba[id] ?? null : null);";

registerHooks({
  resolve(spec, ctx, next) {
    if (ctx.parentURL?.includes("/src/") && spec.endsWith("/hilo/compactando")) return { url: falsa, shortCircuit: true };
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

Object.assign(globalThis, { window: globalThis, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: {}, body: { classList: { contains: () => false } }, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" } });
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { FilaLider } = await import("../src/barra/Fila.tsx");
const { Estado } = await import("../src/barra/Calientes.tsx");
const { RenglonLider } = await import("../src/barra/ListaPlana.tsx");

const lider = { id: "l-prueba", nombre: "Chat de prueba", proyecto: "atlas", titulo: "Opus 5.5", modelo: "claude-opus-5-5", actividad: 1, creado: 1, cache_ttl_s: null, cache_vence: null, origen: "app", pid: 1, vivo: true, ocupado: true };
const pinta = (l: object = lider) =>
  renderToStaticMarkup(h(FilaLider, { l: l as never, activa: false, settle: null, vivos: 0, sinAcciones: true, alAbrir: () => {}, alCerrar: () => {}, alSettle: () => {} }));
const PALABRA = /<span class="pal">compactando<\/span>/;

test("el chat que compacta lo dice con su palabra en la lista, y al terminar la saca", () => {
  cambiarIdioma("es");
  assert.doesNotMatch(pinta(), PALABRA);
  marcas[lider.id] = Math.floor(Date.now() / 1000) - 38;
  assert.match(pinta(), PALABRA);
  assert.match(pinta({ ...lider, origen: "terminal", ocupado: false }), PALABRA, "uno de terminal quieto (/compact a mano), igual");
  cambiarIdioma("en");
  assert.match(pinta(), /<span class="pal">compacting<\/span>/);
  cambiarIdioma("es");
  delete marcas[lider.id];
  assert.doesNotMatch(pinta(), PALABRA);
});

test("la tarjeta del chat en el celular (Calientes) también lo dice, salvo que necesite algo, se haya cortado o haya terminado", () => {
  cambiarIdioma("es");
  const tarjeta = (estado: string) => renderToStaticMarkup(h(Estado, { sid: lider.id, estado: estado as never, pintor: null }));
  assert.doesNotMatch(tarjeta("corre"), /Compactando/);
  marcas[lider.id] = Math.floor(Date.now() / 1000);
  assert.match(tarjeta("corre"), /Compactando/);
  for (const e of ["espera", "corto", "listo"]) assert.doesNotMatch(tarjeta(e), /Compactando/, e);
  assert.match(tarjeta("sigue"), /Compactando/);
  delete marcas[lider.id];
});

test("el renglón de un chat quieto también lo dice; uno cerrado, no", () => {
  cambiarIdioma("es");
  const renglon = (l: object) => renderToStaticMarkup(h(RenglonLider, { l: l as never, integrar: false, nombre: "atlas", elegido: false, alAbrir: () => {}, acciones: null }));
  assert.doesNotMatch(renglon(lider), /Compactando/);
  marcas[lider.id] = Math.floor(Date.now() / 1000);
  assert.match(renglon(lider), /data-compactando.*Compactando/);
  assert.doesNotMatch(renglon({ ...lider, caido: "cerrado" }), /Compactando/);
  delete marcas[lider.id];
});
