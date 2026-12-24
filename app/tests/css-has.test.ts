import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postcss, { type Rule } from "postcss";

// Una regla con `:has(…)` cuyo último tramo no nombra nada (`> *`, `~ *`, `> :last-child`, `> :not(…)`) hace que Chromium
// recalcule TODA la ventana cada vez que se agrega algo adentro de un elemento que algún `:has` mira: junta en una sola lista
// lo que tocan todas las reglas con `:has`, y alcanza con una regla así para que la lista sea «todo» (unos 10 ms por párrafo
// nuevo del chat, #2440). El último tramo tiene que decir qué es: una clase, un atributo, un id o una etiqueta.

/** Parte un selector en `corte` sólo afuera de paréntesis, corchetes y comillas. */
function partir(sel: string, corte: RegExp): string[] {
  const partes = [""];
  let nivel = 0;
  let comilla = "";
  for (const c of sel) {
    if (comilla) comilla = c === comilla ? "" : comilla;
    else if (c === '"' || c === "'") comilla = c;
    else if (c === "(" || c === "[") nivel++;
    else if (c === ")" || c === "]") nivel--;
    else if (!nivel && corte.test(c)) {
      partes.push("");
      continue;
    }
    partes[partes.length - 1] += c;
  }
  return partes.map((p) => p.trim()).filter(Boolean);
}

/** ¿El último tramo del selector tiene clase, atributo o id? La etiqueta sola no alcanza; `:not()`, `:has()` y los pseudo no cuentan. */
function nombraAlgo(selector: string): boolean {
  let tramo = partir(selector, /[\s>+~]/).pop() ?? "";
  // De adentro hacia afuera, se sacan los paréntesis; `:is()` y `:where()` valen si TODAS sus opciones nombran algo.
  let dentroDeIs = false;
  for (;;) {
    const m = /(::?[\w-]+)\(/.exec(tramo);
    if (!m) break;
    let fin = m.index + m[0].length;
    for (let nivel = 1; fin < tramo.length && nivel; fin++) nivel += tramo[fin] === "(" ? 1 : tramo[fin] === ")" ? -1 : 0;
    if ((m[1] === ":is" || m[1] === ":where") && partir(tramo.slice(m.index + m[0].length, fin - 1), /,/).every(nombraAlgo)) dentroDeIs = true;
    tramo = tramo.slice(0, m.index) + tramo.slice(fin);
  }
  return dentroDeIs || /\.|#|\[/.test(tramo);
}

/** `li:has(…)` o `:is(p, li):not(:has(…))`, sin otro `:has` antes: se recalcula el mismo elemento que mira, así que la etiqueta no arrastra a las demás. */
function miraLoSuyo(selector: string): boolean {
  const tramos = partir(selector, /[\s>+~]/);
  const ultimo = tramos.pop() ?? "";
  return /^([a-zA-Z]|:is\()/.test(ultimo) && ultimo.includes(":has(") && !tramos.some((t) => t.includes(":has("));
}

// Reglas del celular que todavía terminan en etiqueta (sólo pesan con pantalla angosta). No sumar otras.
const PENDIENTES = [".app .hilo:has(> .migas-chat) .conv > .trabajo > summary", ".app .hilo > .migas:has(.cab-lider) .ruta b"];

/** Los selectores completos de una regla, con el anidado de CSS resuelto. */
function selectores(r: Rule): string[] {
  const propios = partir(r.selector, /,/);
  let p = r.parent;
  while (p && p.type !== "rule") p = p.parent as typeof p;
  if (!p) return propios;
  return selectores(p as Rule).flatMap((arriba) => propios.map((s) => (s.includes("&") ? s.replaceAll("&", arriba) : `${arriba} ${s}`)));
}

function prohibidos(css: string): string[] {
  const malos: string[] = [];
  postcss.parse(css).walkRules((r) => {
    for (const s of selectores(r)) if (s.includes(":has(") && !nombraAlgo(s) && !miraLoSuyo(s) && !PENDIENTES.includes(s)) malos.push(`${r.source?.start?.line}: ${s}`);
  });
  return malos;
}

test("el detector distingue un final genérico de uno con nombre", () => {
  const malas = [".a:has(.b) > *", ".a:has(.b) > .t ~ *", ".a:has(.b) .t > :last-child", ".a:has(.b) > :not(h4, .c)", ".a:has(.b) .c > :not(.d, :has(.d))", ".a:has(.b) > :is(.c, :first-child)", ".a:has(.b) > ::before", ".a:has(.b) { & > * { color: red } }", ".a:has(.b) span", ".a:has(> .b) > button", ".a:has(.b) :is(p, li)", ".a:has(.b) :is(.c, button)", ".a:has(.b) :is(.c, .d > div)", ".a:has(.b) p:not(:has(.c))", ".a:has(.b) > li:has(.c)"];
  for (const s of malas) assert.equal(prohibidos(s.includes("{") ? s : `${s} {}`).length, 1, s);
  const buenas = [".a:has(.b) > .c", ".a:has(> *) :where(.p)", "li:has(> .b)", ".t b:has(> .b)", ".t :is(p, li):not(:has(.b))", ".a:has(.b):is(:hover, :focus-within)", ".a:has(.b) > button:is(.c, .e):not(.d)", ".a:has(.b) ~ [data-x]::before", ".a > *"];
  for (const s of buenas) assert.deepEqual(prohibidos(`${s} {}`), [], s);
});

test("ninguna regla con :has termina en algo sin nombre", () => {
  const src = path.resolve(import.meta.dirname, "..", "src");
  const hojas = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".css"));
  assert.ok(hojas.length > 20, "no encontró las hojas de estilo");
  const malos = hojas.flatMap((f) => prohibidos(readFileSync(path.join(src, f), "utf8")).map((m) => `src/${f}:${m}`));
  assert.deepEqual(malos, []);
});
