import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/hilo/tarjeta-frase.css", import.meta.url), "utf8");
const regla = (sel: string) => css.match(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\>]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

test("tarjeta de actividad desplegada: un solo scroll (la lista o el cuerpo, nunca uno dentro del otro)", () => {
  assert.match(regla(".caja-zona > .tv[data-abierto] .tv-cuerpo"), /overflow:\s*hidden/, "con lista de progreso el cuerpo no scrollea");
  assert.match(regla(".caja-zona > .tv[data-abierto] .tv-cuerpo:not(:has(.tv-lt))"), /overflow-y:\s*auto/);
  assert.match(regla(".caja-zona > .tv .tv-cuerpo > .tv-lt"), /overflow-y:\s*auto/);
  assert.match(regla(".caja-zona > .tv .tv-cuerpo .tv-pasos"), /overflow:\s*visible/, "los pasos no suman otra barra");
});

test("tarjeta desplegada: el degradado sigue al scroll y la superficie es casi sólida para el fondo nítido", () => {
  assert.match(css, /animation-timeline:\s*scroll\(self\)/);
  assert.match(regla(".caja-zona > .tv[data-abierto] > div:first-child"), /color-mix\(in srgb, var\(--cristal\) 84%, transparent\)/);
});
