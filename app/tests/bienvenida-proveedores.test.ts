// El paso «Tus proveedores» de la bienvenida y «cómo conectar» de Plan y cupos, pintados sin ventana: sin el programa instalado se dice
// y se enlaza dónde bajarlo, y una cuenta de ChatGPT con sesión se ve conectada.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !/\.(tsx?|m?js|json|css|svg|png|webp)$/.test(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    // Pintar en el servidor no admite un useSyncExternalStore sin foto de servidor: el idioma ya se fija antes de pintar.
    if (url.endsWith("/src/i18n/react.ts")) return { format: "module", source: "export const useIdioma = () => {};", shortCircuit: true };
    if (/\.(svg|png|webp)$/.test(url)) return { format: "module", source: 'export default "";', shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

const nada = () => {};
const consulta = () => ({ matches: false, addEventListener: nada, removeEventListener: nada });
Object.assign(globalThis, {
  location: { search: "?fixtures=0", hash: "" },
  window: { hilos: {}, addEventListener: nada, removeEventListener: nada, matchMedia: consulta },
  matchMedia: consulta,
  document: { getElementsByClassName: () => [], querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener: nada, removeEventListener: nada, visibilityState: "visible", documentElement: { dataset: {}, style: {} } },
});

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h, Fragment } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { PasoProveedores } = await import("../src/paneles/Bienvenida.tsx");
const { comoEntrar } = await import("../src/paneles/AjustesCupos.tsx");
const { INSTALAR } = await import("../src/paneles/ComoInstalar.tsx");

const cuenta = (x: Partial<{ instalado: boolean; logueado: boolean }> = {}) => ({ instalado: false, logueado: false, cuenta: null, error: null, ...x });
const pintar = (cuentas: unknown) =>
  renderToStaticMarkup(h(PasoProveedores, { ctx: { d: { cuentas }, nav: { sig() {}, ant() {}, saltar() {}, n: 1, total: 8 }, refrescarCuentas() {} } } as never));

test("Claude y Google sin instalar: lo dicen y enlazan la instalación oficial", () => {
  for (const [idioma, frase] of [["es", "Para usarlo hay que instalar Claude Code."], ["en", "To use it you need to install Claude Code."]] as const) {
    cambiarIdioma(idioma);
    const html = pintar({ version: 1, claude: cuenta(), agy: cuenta(), codex: cuenta(), grok: cuenta() });
    assert.ok(html.includes(frase), html);
    for (const x of Object.values(INSTALAR)) assert.ok(html.includes(`href="${x.url}"`), x.url);
  }
});

test("con todo instalado no hay enlaces de instalación", () => {
  cambiarIdioma("es");
  const si = cuenta({ instalado: true });
  assert.ok(!pintar({ version: 1, claude: si, agy: si, codex: si }).includes("href="));
});

test("ChatGPT con sesión se ve conectado; sin respuesta, sin dato", () => {
  cambiarIdioma("es");
  const no = cuenta({ instalado: true });
  const fila = (html: string) => html.slice(html.indexOf("ChatGPT"), html.indexOf("Modelos locales"));
  assert.match(fila(pintar({ version: 1, claude: no, agy: no, codex: cuenta({ instalado: true, logueado: true }) })), />Conectado</);
  assert.match(fila(pintar({ version: 1, claude: no, agy: no })), />Sin dato</);
});

test("Plan y cupos: sin el programa no manda a correrlo, manda a instalarlo", () => {
  cambiarIdioma("es");
  for (const id of ["claude", "google"] as const) {
    const sin = renderToStaticMarkup(h(Fragment, null, comoEntrar(id, cuenta())));
    assert.ok(sin.includes(`href="${INSTALAR[id].url}"`), sin);
    assert.doesNotMatch(sin, /Abrí una terminal/);
    assert.match(renderToStaticMarkup(h(Fragment, null, comoEntrar(id, cuenta({ instalado: true })))), /Abrí una terminal/);
  }
});
