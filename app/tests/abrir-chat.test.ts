// Abrir un chat (src/hilo/abrir-chat/abrir-chat.ts): sin capas ni copias encima. En el celular, el único movimiento es el deslizado de la
// lista y el chat, a la par y de menos de 220 ms. Cómo se ve de verdad lo mira scripts/prueba-abrir-chat.mjs.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const src = path.resolve(import.meta.dirname, "..", "src");
const css = readFileSync(path.join(src, "index.css"), "utf8");
/** Lo que dice la primera regla con ese selector, adentro del bloque del celular. */
const regla = (selector: string) => {
  const desde = css.indexOf(`\n  ${selector} {`);
  assert.ok(desde > 0, `no está la regla ${selector}`);
  return css.slice(desde, css.indexOf("}", desde));
};

test("en el celular el chat entra deslizándose: sólo transform y nunca más de 220 ms", () => {
  const entra = regla(".app > :is(.hilo, .ctx-boton)");
  assert.match(entra, /transition: transform 0\.(\d+)s/);
  assert.ok(Number(/transform (0\.\d+)s/.exec(entra)![1]) <= 0.22, entra);
  assert.doesNotMatch(entra, /clip-path|opacity/);
  assert.match(regla(".app:not([data-oculta]) > .hilo"), /transform: translateX\(100%\)/);
});

test("nada arma una capa ni copias del título o del logo para abrir un chat", () => {
  const con = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(tsx?|css)$/.test(f))
    .filter((f) => /abrir-capa|abrir-titulo|abrir-logo|data-abre|--t-abrir/.test(readFileSync(path.join(src, f), "utf8")));
  assert.deepEqual(con, []);
});
