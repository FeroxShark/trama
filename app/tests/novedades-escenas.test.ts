// Las escenas de «Qué cambió»: ids únicos, versiones válidas y en orden, textos en los dos idiomas, poco peso y nada que se mueva
// fuera de la que se está viendo.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("src")) {
      const de = path.dirname(fileURLToPath(ctx.parentURL));
      const base = path.join(de, spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(de, f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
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

// El idioma sin suscripción: alcanza para dibujar una vez.
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { ESCENAS } = await import("../src/novedades/escenas/index.ts");
const { queMostrar } = await import("../src/novedades/logica.ts");
const { en } = await import("../src/i18n/en.ts");
const { es } = await import("../src/i18n/es.ts");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

const carpeta = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/novedades/escenas");
const numeros = (v: string) => v.split(".").map(Number);
const comparar = (a: string, b: string) => numeros(a).reduce((r, n, i) => r || n - numeros(b)[i], 0);

test("los ids son únicos", () => {
  const ids = ESCENAS.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("quien viene de la 0.4.11 o de la 0.4.17 ve las cinco de la 0.4.18, en orden", () => {
  const cinco = ["logo", "ayudante", "modelos", "rayitas", "modos"];
  for (const vista of ["0.4.11", "0.4.17"]) assert.deepEqual(queMostrar(ESCENAS, [], vista, "0.4.18").escenas.map((e) => e.id), cinco, vista);
});

test("las versiones son X.Y.Z y van de la más nueva a la más vieja", () => {
  for (const e of ESCENAS) assert.match(e.version, /^\d+\.\d+\.\d+$/, e.id);
  ESCENAS.slice(1).forEach((e, i) => assert.ok(comparar(ESCENAS[i].version, e.version) >= 0, `${e.id} es más nueva que la anterior`));
});

test("cada clave está en los dos idiomas", () => {
  for (const e of ESCENAS) for (const k of [e.frase, e.ayuda]) assert.ok(en[k] && es[k], k);
  const usadas = readdirSync(carpeta).flatMap((f) => readFileSync(path.join(carpeta, f), "utf8").match(/qc\.e\.[\w.]+/g) ?? []);
  assert.ok(usadas.length > 0);
  for (const k of usadas) assert.ok(k in en && k in es, k);
});

test("las escenas pesan menos de 60 KB en total", () => {
  const peso = readdirSync(carpeta).reduce((n, f) => n + statSync(path.join(carpeta, f)).size, 0);
  assert.ok(peso < 60_000, `${peso} bytes`);
});

test("cada dibujo es decorativo y sólo corre si es el que se ve", () => {
  for (const { id, Dibujo } of ESCENAS) {
    const cuadro = (activa: boolean, quieto: boolean) => {
      const html = renderToStaticMarkup(createElement(Dibujo, { activa, quieto }));
      assert.match(html, /^<div [^>]*aria-hidden="true"/, id);
      return /data-cuadro="(\w+)"/.exec(html)?.[1];
    };
    assert.equal(cuadro(true, false), "corre", id);
    assert.equal(cuadro(false, false), "inicio", id);
    assert.equal(cuadro(true, true), "final", id);
    assert.equal(cuadro(false, true), "final", id);
  }
});

test("las animaciones sólo mueven transform y opacity, sin requestAnimationFrame", () => {
  const css = readdirSync(carpeta).filter((f) => f.endsWith(".css")).map((f) => readFileSync(path.join(carpeta, f), "utf8")).join("\n");
  const bloques = [...css.matchAll(/@keyframes [\w-]+ \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
  assert.equal(bloques.length, css.match(/@keyframes/g)?.length);
  for (const [todo, cuerpo] of bloques)
    for (const [, prop] of cuerpo.matchAll(/([a-z-]+)\s*:/g)) assert.ok(["transform", "opacity", "animation-timing-function"].includes(prop), todo);
  for (const f of readdirSync(carpeta)) assert.ok(!readFileSync(path.join(carpeta, f), "utf8").includes("requestAnimationFrame"), f);
});
