import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { leToca, saltoEnPista, type Capa, type Rueda } from "../src/hilo/rueda-logica.ts";
import { seguidor, seguir } from "../src/hilo/seguir.ts";

const rueda = (r: Partial<Rueda> = {}): Rueda => ({ dx: 0, dy: -100, ctrl: false, shift: false, yaUsada: false, ...r });
const capa = (c: Partial<Capa> = {}): Capa => ({ scrollTop: 50, scrollHeight: 300, clientHeight: 100, desplaza: true, ...c });

test("sobre algo sin desplazamiento propio, la rueda es del chat", () => {
  assert.equal(leToca(rueda(), []), "chat");
  assert.equal(leToca(rueda(), [capa({ desplaza: false })]), "chat");
});

test("lo que todavía puede moverse para ese lado se queda la rueda; en su tope, pasa al chat", () => {
  assert.equal(leToca(rueda(), [capa()]), "propio");
  assert.equal(leToca(rueda({ dy: 100 }), [capa()]), "propio");
  assert.equal(leToca(rueda(), [capa({ scrollTop: 0 })]), "chat");
  assert.equal(leToca(rueda({ dy: 100 }), [capa({ scrollTop: 200 })]), "chat");
  assert.equal(leToca(rueda(), [capa({ scrollTop: 0 }), capa()]), "propio");
});

test("Ctrl (zoom), de costado, Shift y la ya usada (esfuerzo) no se tocan", () => {
  for (const r of [{ ctrl: true }, { shift: true }, { yaUsada: true }, { dx: 120, dy: 10 }, { dy: 0 }]) assert.equal(leToca(rueda(r), []), "nada", JSON.stringify(r));
});

test("clic en la pista salta ahí; sobre el agarre no; el agarre nunca mide menos de 40", () => {
  const z = { scrollTop: 0, scrollHeight: 1_000_000, clientHeight: 800 };
  assert.equal(saltoEnPista(20, z), null);
  assert.equal(saltoEnPista(44, z), null);
  assert.notEqual(saltoEnPista(46, z), null);
  assert.equal(saltoEnPista(800, z), z.scrollHeight - z.clientHeight);
  assert.equal(saltoEnPista(400, z), (z.scrollHeight - z.clientHeight) / 2);
  assert.equal(saltoEnPista(100, { scrollTop: 0, scrollHeight: 800, clientHeight: 800 }), null);
});

test("con la barra agarrada, lo que llega no mueve el chat", () => {
  const z = { scrollTop: 900, scrollHeight: 1100, clientHeight: 100 };
  const s = { ...seguidor(), pegado: false, top: 900, alto: 1000, agarrado: true };
  seguir(z, s);
  assert.equal(z.scrollTop, 900);
});

test("el oyente no pasivo de la rueda vive sólo en .caja-zona, nunca en el panel del chat", () => {
  const ruedaTs = readFileSync(path.resolve(import.meta.dirname, "../src/hilo/rueda-chat.ts"), "utf8");
  assert.doesNotMatch(ruedaTs, /\bpanel\.addEventListener\(\s*["']wheel["']/, "panel no debe llevar oyente wheel");
  assert.doesNotMatch(ruedaTs, /\bz\.addEventListener\(\s*["']wheel["']/, ".conv-zona no debe llevar oyente wheel no pasivo");
  assert.match(ruedaTs, /caja\?\.addEventListener\(\s*["']wheel["']\s*,\s*rueda\s*,\s*\{\s*passive:\s*false\s*\}/);
  const barraCss = readFileSync(path.resolve(import.meta.dirname, "../src/hilo/barra-chat.css"), "utf8");
  assert.match(barraCss, /\.caja-zona::before/);
  assert.match(barraCss, /\.caja-zona::after/);
});
