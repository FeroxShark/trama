// El bloque «Calientes» (src/barra/calientes-logica.ts): qué chats entran, en qué orden, que ninguno se repite en la lista de abajo y que
// los workers de cada isla son los de su líder. Datos inventados; sin reloj de verdad.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calientesDe, estadoCaliente, quedan, sinCalientes, sinSueltos, sueltosCalientes, workersRecorribles } from "../src/barra/calientes-logica.ts";
import { armarArbol, filasVisibles } from "../src/barra/arbol.ts";
import { aRiel, filtrarArbol } from "../src/barra/riel-logica.ts";
import { filtrarResumen } from "../src/barra/riel-lista-logica.ts";
import type { Hilo, Lider } from "../src/datos/contrato.ts";

const AHORA = 2_000_000_000;
const MIN = 60;

const L = (id: string, p: Partial<Lider> = {}): Lider => ({
  id,
  nombre: `chat-${id}`,
  proyecto: "atlas",
  titulo: "Opus 5.5",
  actividad: AHORA - 12 * MIN,
  creado: AHORA - 5 * 3600,
  cache_ttl_s: 3600,
  cache_vence: null,
  origen: "app",
  pid: 1,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: null,
  ...p,
});

const W = (id: string, jefe: Lider, estado: Hilo["estado"], inicio = AHORA - MIN): Hilo => ({
  id,
  jefe: jefe.nombre,
  jefe_id: jefe.id,
  proyecto: jefe.proyecto,
  tarea: id,
  estado,
  inicio,
  modelo: "claude-opus-5-5",
  effort: "medium",
  origen: "jefe",
  sigue_de: null,
  en_cola: false,
  duracion_s: null,
  puesto: null,
  rama: null,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: null,
  archivado: false,
  leer: false,
  cache_ttl_s: null,
  cache_vence: null,
  cache_frio: null,
  cache_modelo: null,
});

const arbolDe = (lideres: Lider[], hilos: Hilo[] = []) => aRiel(armarArbol(hilos, { lideres, ahora: AHORA }));
const ids = (a: ReturnType<typeof calientesDe>) => a.map((c) => c.lider.id);

test("entra quien espera, quien corre y quien tiene el caché tibio; el resto no", () => {
  const lideres = [
    L("espera", { espera: { motivo: "listo", desde: AHORA - 60 } }),
    L("corre", { ocupado: true }),
    L("tibia", { cache_vence: AHORA + 30 * MIN }),
    L("fria", { cache_vence: AHORA - 1 }),
    L("sinDato", { cache_vence: null }),
  ];
  const out = calientesDe(arbolDe(lideres).carpetas, AHORA);
  assert.deepEqual(new Set(ids(out)), new Set(["espera", "corre", "tibia"]));
  assert.deepEqual(Object.fromEntries(out.map((c) => [c.lider.id, c.estado])), { espera: "espera", corre: "corre", tibia: "tibia" });
});

test("orden: los que esperan, después los que corren, después los tibios con el que se enfría antes primero", () => {
  const lideres = [
    L("t2", { cache_vence: AHORA + 55 * MIN }),
    L("c1", { ocupado: true, actividad: AHORA - 5 * MIN }),
    L("t1", { cache_vence: AHORA + 12 * MIN }),
    L("e1", { espera: { motivo: "pide", desde: AHORA - 3 * MIN } }),
    L("e0", { espera: { motivo: "listo", desde: AHORA - 9 * MIN } }),
    L("c2", { ocupado: true, actividad: AHORA - MIN }),
  ];
  assert.deepEqual(ids(calientesDe(arbolDe(lideres).carpetas, AHORA)), ["e0", "e1", "c2", "c1", "t1", "t2"]);
});

test("empate: orden estable por id", () => {
  const lideres = [L("b", { cache_vence: AHORA + 5 * MIN }), L("a", { cache_vence: AHORA + 5 * MIN })];
  assert.deepEqual(ids(calientesDe(arbolDe(lideres).carpetas, AHORA)), ["a", "b"]);
});

test("estadoCaliente: te espera gana a corre y corre gana a tibia; sin proceso o ocupado no espera", () => {
  const tibia = { cache_vence: AHORA + 10 * MIN };
  assert.equal(estadoCaliente(L("a", { ...tibia, espera: { motivo: "listo", desde: 1 } }), 2, AHORA), "espera");
  assert.equal(estadoCaliente(L("a", { ...tibia, espera: { motivo: "pide", desde: 1 }, ocupado: true }), 0, AHORA), "corre");
  assert.equal(estadoCaliente(L("a", { ...tibia, subagentes: 1 }), 0, AHORA), "corre");
  assert.equal(estadoCaliente(L("a", tibia), 1, AHORA), "corre");
  assert.equal(estadoCaliente(L("a", tibia), 0, AHORA), "tibia");
  assert.equal(estadoCaliente(L("a", { ...tibia, caido: "cerro", vivo: false }), 0, AHORA), null);
  assert.equal(estadoCaliente(L("a", { ...tibia, caido: "murio", vivo: false, ocupado: true }), 0, AHORA), null);
});

test("motores sin vencimiento informado cuentan sólo si esperan o corren", () => {
  const tibio = { cache_vence: AHORA + 10 * MIN };
  for (const modelo of ["codex:gpt-6.2-sol", "opencode:opencode/deepseek-v4.1-flash-free", "agy:gemini-3.5-pro"]) {
    assert.equal(estadoCaliente(L("x", { ...tibio, modelo }), 0, AHORA), null, modelo);
    assert.equal(estadoCaliente(L("x", { modelo, ocupado: true }), 0, AHORA), "corre", modelo);
    assert.equal(estadoCaliente(L("x", { modelo, espera: { motivo: "listo", desde: 1 } }), 0, AHORA), "espera", modelo);
  }
});

test("un caché que vence justo ahora ya no es tibio", () => {
  assert.equal(estadoCaliente(L("a", { cache_vence: AHORA }), 0, AHORA), null);
});

test("sin chats calientes no hay nada: el bloque no se dibuja", () => {
  assert.deepEqual(calientesDe(arbolDe([]).carpetas, AHORA), []);
  assert.deepEqual(calientesDe(arbolDe([L("f", { cache_vence: AHORA - MIN })]).carpetas, AHORA), []);
});

test("cada isla trae los workers de su líder, y sólo de él", () => {
  const a = L("a", { cache_vence: AHORA + 20 * MIN });
  const b = L("b", { cache_vence: AHORA + 40 * MIN });
  const hilos = [W("a1", a, "trabajando", AHORA - 2 * MIN), W("a2", a, "trabajando"), W("a3", a, "listo", AHORA - 90 * MIN), W("b1", b, "trabajando")];
  const out = calientesDe(arbolDe([a, b], hilos).carpetas, AHORA);
  const de = (id: string) => out.find((c) => c.lider.id === id)!;
  // Con workers corriendo, el chat corre; el terminado hace rato queda plegado y no entra al bloque.
  assert.equal(de("a").estado, "corre");
  assert.deepEqual(de("a").workers.map(({ h }) => h.id).sort(), ["a1", "a2"]);
  assert.deepEqual(de("b").workers.map(({ h }) => h.id), ["b1"]);
});

test("ningún chat se repite abajo: la lista no trae los que están en Calientes", () => {
  const a = L("a", { cache_vence: AHORA + 20 * MIN });
  const frio = L("frio");
  const espera = L("espera", { espera: { motivo: "listo", desde: AHORA - MIN }, proyecto: "cauce" });
  const hilos = [W("a1", a, "trabajando"), W("f1", frio, "listo", AHORA - 3 * 3600)];
  const arbol = arbolDe([a, frio, espera], hilos);
  const cal = calientesDe(arbol.carpetas, AHORA);
  assert.deepEqual(new Set(ids(cal)), new Set(["a", "espera"]));
  const abajo = sinCalientes(arbol, cal);
  const quedan = abajo.carpetas.flatMap((c) => [...c.ramas, ...c.espera, ...c.dormidos]).flatMap((r) => (r.lider ? [r.lider.id] : []));
  assert.deepEqual(quedan, ["frio"]);
  // Sus workers tampoco se repiten abajo (van dentro de la isla).
  assert.deepEqual(filasVisibles(abajo, () => true, false).map(({ h }) => h.id), ["f1"]);
  // El árbol de entrada no se toca.
  assert.equal(arbol.carpetas.flatMap((c) => c.ramas).some((r) => r.lider?.id === "a"), true);
  assert.equal(sinCalientes(arbol, []), arbol);
});

test("respeta el filtro de proyecto de la bandeja y los contadores de estado", () => {
  const a = L("a", { proyecto: "atlas", cache_vence: AHORA + 20 * MIN });
  const c = L("c", { proyecto: "cauce", cache_vence: AHORA + 30 * MIN });
  // Un worker viejo en cada uno fija su carpeta (un chat sin workers cae en la del home).
  const arbol = arbolDe([a, c], [W("a0", a, "listo", AHORA - 3 * 3600), W("c0", c, "listo", AHORA - 3 * 3600)]);
  assert.deepEqual(ids(calientesDe(filtrarArbol(arbol, "cauce").carpetas, AHORA)), ["c"]);
  assert.deepEqual(ids(calientesDe(filtrarArbol(arbol, null).carpetas, AHORA)).sort(), ["a", "c"]);
  // Filtrando por «te necesita» sólo quedan los que esperan.
  const e = L("e", { proyecto: "atlas", espera: { motivo: "listo", desde: AHORA - MIN } });
  const solo = filtrarResumen(arbolDe([a, e], [W("a0", a, "listo", AHORA - 3 * 3600)]), "necesita", { resueltos: new Set(), integrar: new Set() });
  assert.deepEqual(ids(calientesDe(solo.carpetas, AHORA)), ["e"]);
});

test("el teclado recorre los workers de las islas desplegadas, en el orden en que se ven", () => {
  const a = L("a", { actividad: AHORA - 5 * MIN, ocupado: true });
  const b = L("b", { actividad: AHORA - MIN, ocupado: true });
  const hilos = [W("a1", a, "trabajando"), W("b1", b, "trabajando"), W("b2", b, "trabajando", AHORA - 2 * MIN)];
  const cal = calientesDe(arbolDe([a, b], hilos).carpetas, AHORA);
  assert.deepEqual(ids(cal), ["b", "a"]);
  assert.deepEqual(workersRecorribles(cal, new Set()).map(({ h }) => h.id), ["b1", "b2", "a1"]);
  assert.deepEqual(workersRecorribles(cal, new Set(["b"])).map(({ h }) => h.id), ["a1"]);
});

// Un chat sin líder (lo lanzó el dueño a mano): `origen: "app"` y sin jefe.
const S = (id: string, estado: Hilo["estado"], proyecto = "atlas", inicio = AHORA - MIN): Hilo => ({ ...W(id, L("x"), estado, inicio), jefe: "", jefe_id: null, origen: "app", proyecto });

test("los chats sueltos suben a Calientes: los de «decidir» (el que espera hace más, primero) y después los que corren (el último en arrancar, primero)", () => {
  const hilos = [
    S("s2", "decision", "cauce", AHORA - 5 * MIN),
    S("s1", "decision", "atlas", AHORA - 20 * MIN),
    S("c1", "trabajando", "atlas", AHORA - 9 * MIN),
    S("c2", "trabajando", "cauce", AHORA - 2 * MIN),
    { ...S("cola", "trabajando"), en_cola: true },
    S("ok", "listo", "atlas", AHORA - 3 * 3600),
  ];
  const arbol = arbolDe([], hilos);
  const sueltos = sueltosCalientes(arbol.carpetas);
  assert.deepEqual(sueltos.map((x) => [x.item.h.id, x.proyecto, x.estado]), [["s1", "atlas", "espera"], ["s2", "cauce", "espera"], ["c2", "cauce", "corre"], ["c1", "atlas", "corre"]]);
  // Lo ya contestado o visto (`resueltos`) no cuenta, como en la píldora «Te necesita».
  assert.deepEqual(sueltosCalientes(arbol.carpetas, new Set(["s1"])).map((x) => x.item.h.id), ["s2", "c2", "c1"]);
  // Y no se repiten abajo: el que corre ya no está en «Anteriores»; el que espera turno y el terminado sí.
  const abajo = sinSueltos(arbol, sueltos);
  const quedan = filasVisibles(abajo, () => true, false).map(({ h }) => h.id);
  assert.deepEqual(quedan.sort(), ["cola", "ok"]);
  assert.equal(sinSueltos(arbol, []), arbol);
  // El teclado los recorre después de los workers de las islas.
  assert.deepEqual(workersRecorribles([], new Set(), sueltos).map(({ h }) => h.id), ["s1", "s2", "c2", "c1"]);
});

test("un worker que decide bajo un líder no es un chat suelto", () => {
  const a = L("a");
  const arbol = arbolDe([a], [W("a1", a, "decision")]);
  assert.deepEqual(sueltosCalientes(arbol.carpetas), []);
});

test("quedan: horas y minutos enteros", () => {
  assert.deepEqual(quedan(55 * MIN + 59), { h: 0, m: 55 });
  assert.deepEqual(quedan(65 * MIN), { h: 1, m: 5 });
  assert.deepEqual(quedan(30), { h: 0, m: 0 });
  assert.deepEqual(quedan(-5), { h: 0, m: 0 });
});
