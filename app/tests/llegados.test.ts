import { test } from "node:test";
import assert from "node:assert/strict";
import type { EventoPa, Hilo } from "../src/datos/contrato.ts";
import { GRACIA_LLEGADO_S, LLEGADO_S, llegadoDeEvento, reconciliarLlegados, unirHilos } from "../src/barra/llegados-logica.ts";

const AHORA = 2_000_000_000;

const ev = (id: string, ts: number, proyecto = "servicios"): EventoPa => ({ tipo: "inicio", id, proyecto, ts });

/** Lo que hace la barra con cada evento `inicio`: un mismo id anunciado otra vez no suma fila. */
const anunciar = (m: Map<string, Hilo>, e: EventoPa) => (m.has(e.id) ? m : new Map(m).set(e.id, llegadoDeEvento(e)));

/** Una fila de la lista de `pa`: ya tiene tarea y rama. */
const deLista = (id: string, tarea = "tarea de la lista", ts = AHORA - 300): Hilo => ({
  ...llegadoDeEvento(ev(id, ts)),
  tarea,
  rama: `pa/${id}`,
  arrancando: false,
});

test("un arranque anunciado varias veces queda en una sola fila", () => {
  let m = new Map<string, Hilo>();
  for (const e of [ev("20261208-055515-3177409", AHORA - 5), ev("20261208-055515-3177409", AHORA - 5), ev("20261208-055515-3177409", AHORA - 4)]) m = anunciar(m, e) as Map<string, Hilo>;
  assert.equal(m.size, 1);
  assert.equal(unirHilos([], m, AHORA).length, 1);
});

test("lista y evento del mismo id: una sola fila, manda la lista", () => {
  const m = new Map([["X", llegadoDeEvento(ev("X", AHORA - 5))]]);
  const filas = unirHilos([deLista("X", "la de la lista")], m, AHORA);
  assert.equal(filas.length, 1);
  assert.equal(filas[0]!.tarea, "la de la lista");
  assert.equal(filas[0]!.arrancando, false);
});

test("una lista que repite un id no duplica la fila", () => {
  const filas = unirHilos([deLista("Y", "primera"), deLista("Y", "segunda")], new Map(), AHORA);
  assert.equal(filas.length, 1);
  assert.equal(filas[0]!.tarea, "primera");
});

test("un arranque que la lista no nombra, pasada su gracia, se reconcilia y sale", () => {
  const m = new Map([["fantasma", llegadoDeEvento(ev("fantasma", AHORA - GRACIA_LLEGADO_S - 10))]]);
  const r = reconciliarLlegados(m, new Set(["otro"]), AHORA);
  assert.equal(r.size, 0, "sin worker vivo: la fila se borra");
  assert.equal(unirHilos([], r, AHORA).length, 0);
});

test("dentro de la gracia un arranque no confirmado todavía se queda", () => {
  const m = new Map([["nuevo", llegadoDeEvento(ev("nuevo", AHORA - 5))]]);
  const r = reconciliarLlegados(m, new Set(), AHORA);
  assert.equal(r, m, "sin cambios: el mismo mapa");
  assert.equal(unirHilos([], r, AHORA).length, 1);
});

test("lo que la lista nombra deja de ser del evento", () => {
  const m = new Map([["X", llegadoDeEvento(ev("X", AHORA - 5))]]);
  assert.equal(reconciliarLlegados(m, new Set(["X"]), AHORA).size, 0);
});

test("un arranque viejo que nadie confirmó no se pinta aunque no se reconcilió", () => {
  const m = new Map([["viejo", llegadoDeEvento(ev("viejo", AHORA - LLEGADO_S - 1))]]);
  assert.equal(unirHilos([], m, AHORA).length, 0);
});

test("N running coincide con los workers vivos: los fantasmas no cuentan", () => {
  // Una lista con un worker vivo y 16 arranques de eventos que la lista nunca nombró (como en la laptop).
  const vivo = deLista("20261208-055515-3177409", "tail swish", AHORA - 60);
  let m = new Map<string, Hilo>();
  for (let i = 0; i < 16; i++) m = anunciar(m, ev(`fantasma-${i}`, AHORA - 70)) as Map<string, Hilo>;
  // Antes de la gracia de la lista que los revisa, cuentan; después, no.
  assert.equal(unirHilos([vivo], m, AHORA).filter((h) => h.estado === "trabajando").length, 17);
  const luego = reconciliarLlegados(m, new Set([vivo.id]), AHORA);
  const filas = unirHilos([vivo], luego, AHORA);
  assert.equal(filas.filter((h) => h.estado === "trabajando").length, 1);
  assert.equal(filas.length, 1);
});
