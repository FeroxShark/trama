// La isla «Anteriores» (src/barra/lista-plana-logica.ts): los chats que no están en Calientes, planos, en el orden de «Recientes / A-Z»;
// ninguno de Calientes repetido; respeta el filtro de estado; y el teclado los recorre en el orden en que se dibujan. Datos inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { claveGrupo, entradasPlanas, filasVisiblesPlanas, gruposPlanos } from "../src/barra/lista-plana-logica.ts";
import { calientesDe, sinCalientes, sinSueltos, sueltosCalientes, workersRecorribles } from "../src/barra/calientes-logica.ts";
import { armarArbol, plegarTerminados } from "../src/barra/arbol.ts";
import { modoOrden, ordenDe } from "../src/barra/orden.ts";
import { limpiarOrden } from "../electron/nombres.ts";
import { aRiel } from "../src/barra/riel-logica.ts";
import { filtrarResumen } from "../src/barra/riel-lista-logica.ts";
import type { Hilo, Lider } from "../src/datos/contrato.ts";
import type { Recientes } from "../src/barra/recientes.ts";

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

const W = (id: string, jefe: Lider | null, estado: Hilo["estado"], inicio = AHORA - MIN): Hilo => ({
  id,
  jefe: jefe?.nombre ?? "",
  jefe_id: jefe?.id ?? null,
  proyecto: jefe?.proyecto ?? "atlas",
  tarea: id,
  estado,
  inicio,
  modelo: "claude-opus-5-5",
  effort: "medium",
  origen: jefe ? "jefe" : "app",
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

const arbolDe = (lideres: Lider[], hilos: Hilo[] = []) => aRiel(plegarTerminados(armarArbol(hilos, { lideres, ahora: AHORA })));
const claves = (e: ReturnType<typeof entradasPlanas>) => e.map((x) => x.rama.lider?.id ?? x.clave);

// Chats fríos de tres proyectos (un worker viejo en cada uno fija la carpeta).
const frios = () => {
  const a = L("a", { nombre: "zeta", proyecto: "atlas", actividad: AHORA - 3 * 3600 });
  const b = L("b", { nombre: "Árbol", proyecto: "cauce", actividad: AHORA - 1 * 3600 });
  const c = L("c", { nombre: "brote", proyecto: "brote", actividad: AHORA - 2 * 3600 });
  return { lideres: [a, b, c], hilos: [W("a0", a, "listo", AHORA - 4 * 3600), W("b0", b, "listo", AHORA - 4 * 3600), W("c0", c, "listo", AHORA - 4 * 3600)] };
};

test("«Recientes»: planos, de todos los proyectos, lo último que se usó primero y sin cabeceras", () => {
  const { lideres, hilos } = frios();
  const e = entradasPlanas(arbolDe(lideres, hilos).carpetas);
  assert.deepEqual(claves(e), ["b", "c", "a"]);
  assert.deepEqual(e.map((x) => x.proyecto), ["cauce", "brote", "atlas"]);
});

test("«Recientes» usa la foto congelada de actividad cuando la hay", () => {
  const { lideres, hilos } = frios();
  const recientes: Recientes = { lideres: new Map([["a", AHORA - 60]]), carpetas: new Map() };
  assert.deepEqual(claves(entradasPlanas(arbolDe(lideres, hilos).carpetas, undefined, recientes)), ["a", "b", "c"]);
});

test("«A-Z»: por nombre, sin mayúsculas ni tildes", () => {
  const { lideres, hilos } = frios();
  const e = entradasPlanas(arbolDe(lideres, hilos).carpetas, { carpetas: [], lideres: {}, modo: "az" });
  assert.deepEqual(claves(e), ["b", "c", "a"]); // Árbol, brote, zeta
  const e2 = entradasPlanas(arbolDe([L("x", { nombre: "beta" }), L("y", { nombre: "Alfa" })], [W("x0", L("x", { nombre: "beta" }), "listo", AHORA - 4 * 3600), W("y0", L("y", { nombre: "Alfa" }), "listo", AHORA - 4 * 3600)]).carpetas, { carpetas: [], lideres: {}, modo: "az" });
  assert.deepEqual(claves(e2), ["y", "x"]);
});

test("el orden empata por clave: no salta entre pasadas", () => {
  const x = L("x", { actividad: AHORA - 3600 });
  const y = L("y", { actividad: AHORA - 3600 });
  const ids = () => claves(entradasPlanas(arbolDe([y, x], [W("x0", x, "listo", AHORA - 5 * 3600), W("y0", y, "listo", AHORA - 5 * 3600)]).carpetas));
  assert.deepEqual(ids(), ids());
  assert.equal(new Set(ids()).size, 2);
});

test("ningún chat de Calientes se repite en la isla, ni sus sueltos", () => {
  const { lideres, hilos } = frios();
  const caliente = L("k", { ocupado: true, proyecto: "atlas" });
  const espera = L("e", { proyecto: "cauce", espera: { motivo: "listo", desde: AHORA - MIN } });
  const suelto = W("s", null, "decision", AHORA - 10 * MIN);
  const arbol = arbolDe([...lideres, caliente, espera], [...hilos, W("k1", caliente, "trabajando"), suelto]);
  const cal = calientesDe(arbol.carpetas, AHORA);
  const sueltos = sueltosCalientes(arbol.carpetas);
  assert.deepEqual(new Set(cal.map((c) => c.lider.id)), new Set(["k", "e"]));
  assert.deepEqual(sueltos.map((x) => x.item.h.id), ["s"]);
  const abajo = entradasPlanas(sinSueltos(sinCalientes(arbol, cal), sueltos).carpetas);
  const dibujados = abajo.flatMap((x) => [x.rama.lider?.id, ...x.rama.vivas.map((it) => it.h.id)]).filter(Boolean);
  assert.deepEqual(new Set(dibujados), new Set(["a", "b", "c"]));
  for (const id of ["k", "e", "k1", "s"]) assert.equal(dibujados.includes(id), false, id);
});

test("respeta el filtro de estado: con «te necesita» sólo quedan los que esperan", () => {
  const { lideres, hilos } = frios();
  const e = L("e", { proyecto: "atlas", espera: { motivo: "listo", desde: AHORA - MIN } });
  const arbol = arbolDe([...lideres, e], [...hilos, W("e0", e, "listo", AHORA - 4 * 3600)]);
  const solo = filtrarResumen(arbol, "necesita", { resueltos: new Set(), integrar: new Set() });
  assert.deepEqual(claves(entradasPlanas(solo.carpetas)), ["e"]);
  assert.equal(entradasPlanas(arbol.carpetas).length, 4);
});

test("un chat sin líder entra como una sola entrada, con su proyecto", () => {
  const { lideres, hilos } = frios();
  const suelto = W("s", null, "trabajando", AHORA - 30 * MIN);
  const e = entradasPlanas(arbolDe(lideres, [...hilos, suelto]).carpetas);
  const s = e.find((x) => !x.rama.lider)!;
  assert.deepEqual([s.proyecto, s.rama.vivas.map((it) => it.h.id)], ["atlas", ["s"]]);
  // Sin nada a la vista (sólo terminados) no hay entrada.
  assert.equal(entradasPlanas([{ proyecto: "p", ramas: [{ clave: "sueltas:p", tipo: "sueltas", lider: null, vivas: [], viejas: [] }], espera: [], dormidos: [], cuenta: 0 }]).length, 0);
});

test("el teclado recorre Calientes (islas y sueltos) y después la isla, en el orden en que se dibuja", () => {
  const a = L("a", { actividad: AHORA - 3 * 3600 });
  const b = L("b", { actividad: AHORA - 1 * 3600 });
  const k = L("k", { ocupado: true });
  const hilos = [W("a1", a, "falta-info"), W("b1", b, "falta-info"), W("k1", k, "trabajando"), W("s", null, "decision", AHORA - 9 * MIN)];
  const arbol = arbolDe([a, b, k], hilos);
  const cal = calientesDe(arbol.carpetas, AHORA);
  const sueltos = sueltosCalientes(arbol.carpetas);
  const abajo = sinSueltos(sinCalientes(arbol, cal), sueltos);
  const entradas = entradasPlanas(abajo.carpetas);
  assert.deepEqual(claves(entradas), ["b", "a"]);
  const orden = [...workersRecorribles(cal, new Set(), sueltos), ...filasVisiblesPlanas(entradas, [], false)].map(({ h }) => h.id);
  // El suelto que te necesita sube arriba de todo (orden por urgencia).
  assert.deepEqual(orden, ["s", "k1", "b1", "a1"]);
  // Los workers plegados en su línea resumen no se recorren.
  assert.deepEqual(filasVisiblesPlanas(entradas, [], false, (r) => r.lider?.id === "b").map(({ h }) => h.id), ["a1"]);
  // Los cerrados van al final sólo si están abiertos.
  const cerrado = { h: W("z", null, "entregado"), estado: "entregado" as const };
  assert.deepEqual(filasVisiblesPlanas(entradas, [cerrado], true).map(({ h }) => h.id), ["b1", "a1", "z"]);
  assert.deepEqual(filasVisiblesPlanas(entradas, [cerrado], false).map(({ h }) => h.id), ["b1", "a1"]);
});

test("cada chat suelto es una entrada (un renglón), y el que corre sube a Calientes y no está abajo", () => {
  const { lideres, hilos } = frios();
  const corre = W("corre", null, "trabajando", AHORA - 5 * MIN);
  const cola = { ...W("cola", null, "trabajando", AHORA - 4 * MIN), en_cola: true };
  const otro = W("otro", null, "colgado", AHORA - 30 * MIN);
  const arbol = arbolDe(lideres, [...hilos, corre, cola, otro]);
  // Sin subir nada: cada worker suelto es su propia entrada, con su proyecto.
  const todos = entradasPlanas(arbol.carpetas).filter((x) => !x.rama.lider);
  assert.deepEqual(todos.map((x) => x.rama.vivas.map((it) => it.h.id)).sort(), [["cola"], ["corre"], ["otro"]]);
  assert.equal(todos.every((x) => x.rama.vivas.length === 1), true);
  // El que corre sube; abajo quedan el que espera turno y el trabado.
  const sueltos = sueltosCalientes(arbol.carpetas);
  assert.deepEqual(sueltos.map((x) => [x.item.h.id, x.estado]), [["corre", "corre"]]);
  const abajo = entradasPlanas(sinSueltos(arbol, sueltos).carpetas).filter((x) => !x.rama.lider);
  assert.deepEqual(abajo.map((x) => x.rama.vivas[0].h.id).sort(), ["cola", "otro"]);
  // El teclado: Calientes (el suelto que corre), después «Anteriores» sin los workers plegados de un líder.
  const entradas = entradasPlanas(sinSueltos(arbol, sueltos).carpetas);
  const orden = [...workersRecorribles([], new Set(), sueltos), ...filasVisiblesPlanas(entradas, [], false, (r) => !!r.lider)].map(({ h }) => h.id);
  assert.equal(orden[0], "corre");
  assert.deepEqual(orden.slice(1).sort(), ["cola", "otro"]);
});

const PROYECTO = { carpetas: [], lideres: {}, modo: "proyecto" as const };

// Dos proyectos intercalados en el tiempo: el más reciente de todos es de «cauce», el segundo de «atlas».
const mezclados = () => {
  const lideres = [
    L("a1", { proyecto: "atlas", actividad: AHORA - 2 * 3600 }),
    L("a2", { proyecto: "atlas", actividad: AHORA - 5 * 3600 }),
    L("c1", { proyecto: "cauce", actividad: AHORA - 1 * 3600 }),
    L("c2", { proyecto: "cauce", actividad: AHORA - 4 * 3600 }),
    L("b1", { proyecto: "brote", actividad: AHORA - 3 * 3600 }),
  ];
  return arbolDe(lideres, lideres.map((l) => W(`${l.id}-w`, l, "falta-info", AHORA - 6 * 3600))).carpetas;
};

test("«Por proyecto»: los proyectos por su chat más reciente y adentro por recencia", () => {
  const g = gruposPlanos(entradasPlanas(mezclados(), PROYECTO));
  assert.deepEqual(g.map((x) => [x.proyecto, claves(x.entradas)]), [["cauce", ["c1", "c2"]], ["atlas", ["a1", "a2"]], ["brote", ["b1"]]]);
  assert.deepEqual(gruposPlanos([]), []);
});

test("«Por proyecto»: el teclado sigue el orden dibujado y un grupo plegado no entra", () => {
  const e = entradasPlanas(mezclados(), PROYECTO);
  const ids = (plegado: (p: string) => boolean) => filasVisiblesPlanas(e, [], false, () => false, plegado).map(({ h }) => h.id);
  assert.deepEqual(ids(() => false), ["c1-w", "c2-w", "a1-w", "a2-w", "b1-w"]);
  assert.deepEqual(ids((p) => p === "atlas"), ["c1-w", "c2-w", "b1-w"]);
  assert.deepEqual(ids(() => true), []);
  // Sin agrupar (los otros modos) sigue el orden plano.
  assert.deepEqual(filasVisiblesPlanas(e, [], false).map(({ h }) => h.id), ["c1-w", "a1-w", "b1-w", "c2-w", "a2-w"]);
  assert.notEqual(claveGrupo("atlas"), "atlas"); // no pisa el pliegue del proyecto
});

test("el modo «proyecto» se guarda y se lee; uno desconocido cae en «Recientes»", () => {
  const leido = ordenDe(JSON.parse(JSON.stringify(limpiarOrden(PROYECTO))));
  assert.equal(leido.modo, "proyecto");
  assert.equal(modoOrden(leido), "proyecto");
  for (const raro of [limpiarOrden({ modo: "tamaño" }), ordenDe({ modo: "tamaño" })]) assert.equal(modoOrden(raro), "recientes");
});
