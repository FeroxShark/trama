// La tira «Calientes» (src/barra/calientes-logica.ts): qué líderes entran, en qué orden, y que la vuelta a mirar sale del
// vencimiento real (`proximoVencimiento`), no de un intervalo. Datos inventados; sin reloj de verdad.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calientesDe, workersDeCaliente } from "../src/barra/calientes-logica.ts";
import { proximoVencimiento } from "../src/barra/activas.ts";
import { armarArbol, estadoVisto, plegarTerminados, seOculta } from "../src/barra/arbol.ts";
import { aRiel } from "../src/barra/riel-logica.ts";
import type { Hilo, Lider } from "../src/datos/contrato.ts";

const AHORA = 2_000_000_000;
const MIN = 60;

const L = (id: string, p: Partial<Lider> = {}): Lider => ({
  id,
  nombre: `ana-${id}`,
  proyecto: "atlas",
  titulo: "Opus 5.5",
  actividad: AHORA - 12 * MIN,
  creado: AHORA - 5 * 3600,
  cache_ttl_s: 3600,
  cache_vence: AHORA + 30 * MIN,
  origen: "app",
  pid: 1,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: null,
  ...p,
});

/** Cada líder en su carpeta, como la lista lo muestra. */
const en = (...pares: [string, string][]) => new Map(pares);

test("entran los calientes, el que se enfría primero va arriba", () => {
  const lideres = [L("k4", { cache_vence: AHORA + 54 * MIN }), L("a3", { cache_vence: AHORA + 43 * MIN }), L("c7", { cache_vence: AHORA + 8 * MIN }), L("e9", { cache_vence: AHORA + 21 * MIN, modelo: "claude-sonnet-5-5" })];
  const carpetas = en(["k4", "general"], ["a3", "atlas"], ["c7", "atlas"], ["e9", "cauce"]);
  const out = calientesDe(lideres, carpetas, AHORA);
  assert.deepEqual(out.map((c) => c.lider.id), ["c7", "e9", "a3", "k4"]);
  assert.deepEqual(out.map((c) => c.proyecto), ["atlas", "cauce", "atlas", "general"]);
});

test("empate de vencimiento: orden estable por id", () => {
  const lideres = [L("b", { cache_vence: AHORA + MIN * 5 }), L("a", { cache_vence: AHORA + MIN * 5 })];
  const out = calientesDe(lideres, en(["a", "atlas"], ["b", "atlas"]), AHORA);
  assert.deepEqual(out.map((c) => c.lider.id), ["a", "b"]);
});

test("filtra: caído, frío por reloj, motor sin caché de Claude, sin caché informado, con subagentes y sin carpeta", () => {
  const lideres = [
    L("ok", { cache_vence: AHORA + 10 * MIN }),
    L("caido", { caido: "cerro", vivo: false, cache_vence: AHORA + 10 * MIN }),
    L("murio", { caido: "murio", vivo: false, cache_vence: AHORA + 10 * MIN }),
    L("frio", { cache_vence: AHORA - 1 }),
    L("justo", { cache_vence: AHORA }),
    L("codex", { modelo: "codex:gpt-6.2-sol", cache_vence: AHORA + 10 * MIN }),
    L("opencode", { modelo: "opencode:opencode/deepseek-v4.1-flash-free", cache_vence: AHORA + 10 * MIN }),
    L("sinvence", { cache_vence: null }),
    L("sub", { cache_vence: AHORA + 10 * MIN, subagentes: 2 }),
    L("suelto", { cache_vence: AHORA + 10 * MIN }),
  ];
  const carpetas = en(["ok", "atlas"], ["caido", "atlas"], ["murio", "atlas"], ["frio", "atlas"], ["justo", "atlas"], ["codex", "atlas"], ["opencode", "atlas"], ["sinvence", "atlas"], ["sub", "atlas"]);
  assert.deepEqual(calientesDe(lideres, carpetas, AHORA).map((c) => c.lider.id), ["ok"]);
});

test("sin calientes no hay nada: la tira no se dibuja", () => {
  assert.deepEqual(calientesDe([], en(), AHORA), []);
  assert.deepEqual(calientesDe([L("f", { cache_vence: AHORA - MIN })], en(["f", "atlas"]), AHORA), []);
});

test("te espera: sólo si espera y no responde", () => {
  const lideres = [L("a", { espera: { motivo: "listo", desde: 3 } }), L("b", { espera: { motivo: "pide", desde: 3 }, ocupado: true }), L("c")];
  const out = calientesDe(lideres, en(["a", "atlas"], ["b", "atlas"], ["c", "atlas"]), AHORA);
  assert.deepEqual(out.map((c) => [c.lider.id, c.espera]), [
    ["a", true],
    ["b", false],
    ["c", false],
  ]);
});

test("volver a mirar: el primero que vence marca la próxima vez (no un intervalo)", () => {
  const lideres = [L("k4", { cache_vence: AHORA + 54 * MIN }), L("c7", { cache_vence: AHORA + 8 * MIN }), L("frio", { cache_vence: AHORA - 1 })];
  const out = calientesDe(lideres, en(["k4", "general"], ["c7", "atlas"], ["frio", "atlas"]), AHORA);
  assert.equal(proximoVencimiento(lideres, AHORA), out[0]!.vence);
  assert.equal(proximoVencimiento([], AHORA), null);
});

const worker = (id: string, jefe: Lider, estado: Hilo["estado"], inicio = AHORA - MIN): Hilo => ({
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

test("cada líder caliente trae sólo sus workers visibles", () => {
  const lider = L("a");
  const otro = L("b");
  const activo = worker("activo", lider, "trabajando");
  const oculto = worker("oculto", lider, "listo");
  const ajeno = worker("ajeno", otro, "trabajando");
  assert.ok(seOculta({ h: oculto, estado: estadoVisto(oculto) }, true, AHORA));

  const arbol = aRiel(plegarTerminados(armarArbol([ajeno, oculto, activo], { lideres: [otro, lider], ahora: AHORA })));
  assert.deepEqual(workersDeCaliente(lider, arbol.carpetas, false).map(({ h }) => h.id), [activo.id]);
  assert.deepEqual(workersDeCaliente(otro, arbol.carpetas, false).map(({ h }) => h.id), [ajeno.id]);
});

test("los workers de la tira conservan el orden del árbol y muestran los terminados al buscar", () => {
  const lider = L("a");
  const anterior = worker("anterior", lider, "trabajando", AHORA - 2 * MIN);
  const reciente = worker("reciente", lider, "trabajando");
  const terminado = worker("terminado", lider, "listo", AHORA - 3 * MIN);
  const arbol = aRiel(plegarTerminados(armarArbol([anterior, terminado, reciente], { lideres: [lider], busqueda: lider.nombre, ahora: AHORA })));
  assert.deepEqual(workersDeCaliente(lider, arbol.carpetas, true).map(({ h }) => h.id), [reciente.id, anterior.id, terminado.id]);
});
