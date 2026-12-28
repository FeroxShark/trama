// La bandeja de proyectos (tablero #2988, encargo 6): estado en palabras, cuenta de chats y de los que esperan, orden e iniciales.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Carpeta, Item, Rama } from "../src/barra/arbol.ts";
import { fichasBandeja } from "../src/barra/bandeja-proyectos-logica.ts";
import type { Estado, Hilo, Lider } from "../src/datos/contrato.ts";

const AHORA = Math.floor(Date.now() / 1000);
let n = 0;
const hilo = (estado: Estado, p: Partial<Hilo> = {}): Hilo =>
  ({ id: `h${n++}`, proyecto: "atlas", tarea: "Tarea inventada", origen: "jefe", estado, en_cola: false, inicio: AHORA - 600, duracion_s: estado === "trabajando" ? null : 300, rama: null, commits: 0, decision: null, ...p }) as Hilo;
const item = (estado: Estado, p: Partial<Hilo> = {}): Item => ({ h: hilo(estado, p), estado });
const lider = (id: string, p: Partial<Lider> = {}): Lider => ({ id, titulo: `lider ${id}`, actividad: AHORA - 3600, ocupado: false, modelo: "claude-opus-5-5", ...p }) as Lider;
const rama = (l: Lider | null, vivas: Item[] = [], viejas: Item[] = []): Rama => ({ clave: l?.id ?? `s${n++}`, tipo: l ? "lider" : "sueltas", lider: l, vivas, viejas }) as Rama;
const carpeta = (proyecto: string, ramas: Rama[], p: Partial<Carpeta> = {}): Carpeta => ({ proyecto, ramas, espera: [], dormidos: [], cuenta: ramas.length, ...p }) as Carpeta;
const ESPERA: Lider["espera"] = { motivo: "pide", desde: 1 };
const ctx = { ahora: AHORA };
const de = (cs: Carpeta[], extras: string[] = [], activas: Rama[] = []) => fichasBandeja({ carpetas: cs, activas }, ctx, extras);

test("un líder que espera al dueño pone el proyecto en «necesita» y cuenta cuántos esperan", () => {
  const [f] = de([carpeta("atlas", [rama(lider("a", { espera: ESPERA })), rama(lider("b")), rama(lider("c", { espera: ESPERA }))])]);
  assert.equal(f.estado, "necesita");
  assert.equal(f.esperan, 2);
  assert.equal(f.chats, 3);
});

test("un chat que terminó no espera al dueño; uno que preguntó o se cortó, sí", () => {
  const con = (motivo: NonNullable<Lider["espera"]>["motivo"]) => de([carpeta("atlas", [rama(lider("a", { espera: { motivo, desde: 1 } }))])])[0];
  assert.deepEqual((["pide", "pregunta", "corto", "listo"] as const).map((m) => [con(m).estado, con(m).esperan]), [["necesita", 1], ["necesita", 1], ["necesita", 1], ["quieto", 0]]);
});

test("un worker que falló o pide decidir también espera al dueño", () => {
  const c = carpeta("atlas", [rama(lider("a"), [item("murio"), item("decision", { origen: "usuario" })])]);
  const [f] = de([c]);
  assert.equal(f.estado, "necesita");
  assert.equal(f.esperan, 2);
  assert.equal(f.chats, 1, "los workers de un líder no son chats aparte");
});

test("lo resuelto no cuenta; lo que corre es «corriendo»", () => {
  const fallo = item("murio");
  const c = carpeta("atlas", [rama(lider("a"), [fallo, item("trabajando")])]);
  const [f] = fichasBandeja({ carpetas: [c] }, { ...ctx, resueltos: new Set([fallo.h.id]) });
  assert.equal(f.esperan, 0);
  assert.equal(f.estado, "corriendo");
});

test("un líder respondiendo es «corriendo»; con el caché vivo y quieto es «tibio»; si no, «quieto»", () => {
  assert.equal(de([carpeta("a", [rama(lider("x", { ocupado: true }))])])[0].estado, "corriendo");
  assert.equal(de([carpeta("a", [rama(lider("x", { cache_vence: AHORA + 600 }))])])[0].estado, "tibio");
  assert.equal(de([carpeta("a", [rama(lider("x", { cache_vence: AHORA - 5 }))])])[0].estado, "quieto");
  assert.equal(de([carpeta("a", [rama(lider("x", { cache_vence: AHORA + 600, caido: true }))])])[0].estado, "quieto");
  assert.equal(de([carpeta("a", [rama(lider("x", { cache_vence: AHORA + 600, modelo: "codex:gpt-6.2-sol" }))])])[0].estado, "quieto", "fuera de Claude no hay vencimiento que afirmar");
});

test("los líderes calientes que la lista muestra en «Activas» cuentan en su proyecto", () => {
  const l = lider("hot", { ocupado: true, espera: ESPERA });
  const [f] = de([carpeta("atlas", [rama(lider("x"))], { calientes: [l] })], [], [rama(l)]);
  assert.equal(f.chats, 2);
});

test("sin líder, cada hilo suelto es un chat", () => {
  const [f] = de([carpeta("atlas", [rama(null, [item("listo")], [item("listo")])])]);
  assert.equal(f.chats, 2);
});

test("orden: esperan al dueño, corriendo, tibios y quietos; dentro de cada grupo, el más reciente primero", () => {
  const cs = [
    carpeta("quieto-viejo", [rama(lider("q1", { actividad: AHORA - 9000 }))]),
    carpeta("tibio", [rama(lider("t", { cache_vence: AHORA + 900 }))]),
    carpeta("corre-viejo", [rama(lider("c1", { ocupado: true, actividad: AHORA - 800 }))]),
    carpeta("espera", [rama(lider("e", { espera: ESPERA, actividad: AHORA - 5000 }))]),
    carpeta("corre-nuevo", [rama(lider("c2", { ocupado: true, actividad: AHORA - 10 }))]),
    carpeta("quieto-nuevo", [rama(lider("q2", { actividad: AHORA - 100 }))]),
    carpeta("espera-nuevo", [rama(lider("e2", { espera: ESPERA, actividad: AHORA - 20 }))]),
  ];
  assert.deepEqual(
    de(cs).map((f) => f.proyecto),
    ["espera-nuevo", "espera", "corre-nuevo", "corre-viejo", "tibio", "quieto-nuevo", "quieto-viejo"],
  );
});

test("los proyectos sin chats en la barra van al final como quietos, sin repetir", () => {
  const fs = de([carpeta("atlas", [rama(lider("a"))])], ["solo-terminal", "atlas"]);
  assert.deepEqual(fs.map((f) => f.proyecto), ["atlas", "solo-terminal"]);
  assert.equal(fs[1].estado, "quieto");
  assert.equal(fs[1].chats, 0);
});

test("el orden puesto a mano manda en la bandeja, salvo lo que no avanza sin el dueño, que va arriba de todo", () => {
  const cs = [carpeta("atlas", [rama(lider("a"))]), carpeta("boreal", [rama(lider("b", { espera: ESPERA }))]), carpeta("cobre", [rama(lider("c"))]), carpeta("general", [rama(lider("g"))])];
  const sin = fichasBandeja({ carpetas: cs }, ctx).map((f) => f.proyecto);
  assert.equal(sin[0], "boreal", "sin orden a mano, lo que te necesita va primero");
  const con = fichasBandeja({ carpetas: cs }, ctx, [], ["cobre", "atlas"]).map((f) => f.proyecto);
  assert.deepEqual(con, ["boreal", "general", "cobre", "atlas"]);
  const urgen = [...cs, carpeta("delta", [rama(lider("d", { espera: { motivo: "corto", desde: 1 } }))]), carpeta("eco", [rama(lider("e", { espera: { motivo: "listo", desde: 1 } }))])];
  assert.deepEqual(fichasBandeja({ carpetas: urgen }, ctx, [], ["cobre", "delta", "boreal"]).map((f) => f.proyecto).slice(0, 4), ["delta", "boreal", "general", "cobre"], "entre los que urgen, también manda lo puesto a mano");
  const falla = [carpeta("atlas", [rama(lider("a"), [item("murio")])]), carpeta("cobre", [rama(lider("c"))])];
  assert.deepEqual(fichasBandeja({ carpetas: falla }, ctx, [], ["cobre", "atlas"]).map((f) => f.proyecto), ["cobre", "atlas"], "un worker que falló no pasa por arriba del orden a mano");
  assert.deepEqual(fichasBandeja({ carpetas: cs }, ctx, [], []).map((f) => f.proyecto), sin, "una lista vacía deja el orden de siempre");
});

// Cuatro fichas de 36 px en una fila (x: 0-36, 44-80, 88-124, 132-168) y una quinta en la fila de abajo.
const caja = (i: number, fila = 0) => ({ left: i * 44, right: i * 44 + 36, top: fila * 44, bottom: fila * 44 + 36 });
const fila0 = [0, 1, 2, 3].map((i) => caja(i));

