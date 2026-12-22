// Una fila de «Esperan sudo» (ColaSudo.tsx) y la tarjeta del chat (TarjetaSudo.tsx), pintadas como las ve la persona: «Ya lo leí» antes de
// aprobar en todas, a qué host va y en qué carpeta corre, y los caracteres que no se ven escapados y sin forma de aprobarlos.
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
  // Node no lee .tsx (se lo pasa por esbuild, con el JSX automático) ni .css (no hace falta en el render).
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

// Lo mínimo de navegador que tocan los módulos al cargarse (como en aviso-filas.test.ts).
Object.assign(globalThis, { window: globalThis, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" } });
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { FilaCola } = await import("../src/hilo/ColaSudo.tsx");
const { TarjetaSudo } = await import("../src/hilo/TarjetaSudo.tsx");
const { fixtureSudo, esperaDeMuestra } = await import("../src/hilo/sudo-logica.ts");
cambiarIdioma("es");

const [pedido] = fixtureSudo("ana", null, Date.now());
const [delTablero] = esperaDeMuestra(Date.now(), null).tablero;
const INVERTIDO = "systemctl restart caddy \u202Egnp.oediv\u202C";
const fila = (f: object) => renderToStaticMarkup(h(FilaCola, { f: f as never, paso: undefined, hosts: { servidor: "casa-servidor" }, firma: "", frenada: false, alAprobar: () => {}, alRechazar: () => {} }));

test("el pedido de un líder y el del tablero piden «Ya lo leí» antes de mostrar «Aprobar», y dicen el host y la carpeta", () => {
  const filas = [fila({ id: "a", pedido: { ...pedido!, maquina: "servidor" } }), fila({ id: "b", tablero: delTablero })];
  for (const html of filas) {
    assert.match(html, />Ya lo leí</);
    assert.doesNotMatch(html, />Aprobar</);
    assert.match(html, />Máquina: servidor \(casa-servidor\)</);
    assert.match(html, />Carpeta: ~</);
    assert.match(html, /aria-disabled="true"[^>]*>(?:(?!<\/button>).)*Ya lo leí/, "recién pintada, espera un instante");
  }
});

test("un comando con caracteres que no se ven sale escapado y sólo se puede rechazar: ni aprobar ni copiar", () => {
  const filas = [
    [fila({ id: "a", pedido: { ...pedido!, comando: INVERTIDO } }), "Rechazar"],
    [fila({ id: "b", tablero: { ...delTablero!, comando: INVERTIDO, maquinas: [], porque: "invisibles" } }), "No correr"],
  ] as const;
  for (const [html, no] of filas) {
    assert.ok(html.includes("systemctl restart caddy \\u202Egnp.oediv\\u202C"), html);
    assert.ok(!html.includes("\u202E"));
    assert.doesNotMatch(html, />(Ya lo leí|Aprobar|Copiar)</);
    assert.match(html, new RegExp(`>${no}<`));
    assert.match(html, /caracteres que no se ven/);
  }
  const tarjeta = renderToStaticMarkup(h(TarjetaSudo, { pedido: { ...pedido!, comando: INVERTIDO }, puente: {} as never }));
  assert.ok(tarjeta.includes("\\u202Egnp.oediv\\u202C") && !tarjeta.includes("\u202E"));
  assert.match(tarjeta, /caracteres que no se ven/);
  assert.match(tarjeta, /type="password"[^>]*disabled=""/);
});

test("un texto que no entra entero lo dice, y el comando sólo se copia", () => {
  const html = fila({ id: "b", tablero: { ...delTablero!, prueba: "`sudo id` y sigue", cortado: true, comando: "sudo id", maquinas: [], porque: "cortado" } });
  assert.match(html, /y sigue…/);
  assert.match(html, /acá no entra: leelo entero en el tablero/);
  assert.match(html, />Copiar</);
  assert.doesNotMatch(html, />(Ya lo leí|Aprobar)</);
});

test("el campo de la contraseña no se edita con la cola andando", () => {
  const src = readFileSync(path.join(import.meta.dirname, "..", "src", "hilo", "ColaSudo.tsx"), "utf8");
  assert.match(src, /ref=\{ponerCampo\}(?:(?!\/>)[\s\S])*readOnly=\{corriendo\}/);
});
