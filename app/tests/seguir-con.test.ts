// «Seguir con otro modelo» (#1791, parte 3), la lógica de la interfaz (src/hilo/seguir-con.ts): cuándo se ofrece (el menú de un hilo y los
// avisos de límite), qué modelos están disponibles y por qué no los demás, qué dice cada caja y cómo se mueven las flechas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { AvisoVisto } from "../src/hilo/avisos.ts";
import type { EstadoCupo } from "../src/hilo/cupo-modelos.ts";
import type { Uso } from "../src/datos/contrato.ts";
import { estadosCupoModelos, renuevaModelo, sinPlanModelo } from "../src/hilo/cupo-modelos.ts";
import { claveResaltada, cuantosSeguir, listaSeguir, motivoDe, moverSeguir, ofreceSeguir, primeroQueVuelve, resaltadaInicial, rotulosSeguir, seguibleLider, seguibleWorker, type DatosSeguir, type Flecha, type ListaSeguir, type OpcionSeguir } from "../src/hilo/seguir-con.ts";

const op = (id: string, grupo: string, extra: Partial<OpcionSeguir> = {}): OpcionSeguir => ({ id, nombre: id.toUpperCase(), grupo, empresa: grupo, ...extra });
const OPCIONES = [op("a1", "Anthropic"), op("a2", "Anthropic"), op("a3", "Anthropic"), op("g1", "Google"), op("g2", "Google"), op("o1", "OpenCode", { col: "oc", colNombre: "OpenCode · gratis" })];
const sin: EstadoCupo = { sin: true, vuelve: 1_900_000_000, poco: false, libre: 0 };
const poco: EstadoCupo = { sin: false, vuelve: null, poco: true, libre: 9 };
const libre: EstadoCupo = { sin: false, vuelve: null, poco: false, libre: 74 };
const cupos = (o: Record<string, EstadoCupo>) => new Map(Object.entries(o));

test("se ofrece en un worker que ya terminó, murió o espera una decisión; no en uno que corre ni en lo que pa ya cerró", () => {
  for (const e of ["listo", "decision", "murio"] as const) assert.equal(seguibleWorker(e), true, e);
  for (const e of ["trabajando", "colgado", "entregado", "archivado", "integrado", "descartado", "revertido"] as const) assert.equal(seguibleWorker(e), false, e);
});

test("se ofrece en un líder que no está respondiendo", () => {
  assert.equal(seguibleLider({ ocupado: false }), true);
  assert.equal(seguibleLider({ ocupado: true }), false);
});

test("avisos: el límite rechazado, el 429 y el «sin cupo» de OpenCode ofrecen seguir; el resto no", () => {
  const limite = (rechazado: boolean) => ({ clase: "limite", ventana: "five_hour", uso: 1, hasta: 1_900_000_000, rechazado }) as AvisoVisto;
  assert.equal(ofreceSeguir(limite(true)), true);
  assert.equal(ofreceSeguir(limite(false)), false, "cerca del límite todavía no corta");
  assert.equal(ofreceSeguir({ clase: "error", texto: "rate limit", codigo: "rate_limit" } as AvisoVisto), true);
  assert.equal(ofreceSeguir({ clase: "error", texto: "\u0001i18n:main.opencodeSinCupo\u0001", codigo: null } as AvisoVisto), true);
  assert.equal(ofreceSeguir({ clase: "error", texto: "algo raro", codigo: null } as AvisoVisto), false);
  assert.equal(ofreceSeguir({ clase: "reintento", intento: 1, max: 10, espera_ms: 1000, estado: 529, error: null } as AvisoVisto), false);
  assert.equal(ofreceSeguir({ clase: "compacto", auto: true, antes: 1 } as AvisoVisto), false);
});

const datos = (c: Record<string, EstadoCupo>, extra: Partial<DatosSeguir> = {}): DatosSeguir => ({ cupos: cupos(c), actual: null, ...extra });
const ids = (l: ListaSeguir) => [...l.filas, ...l.anteriores].map((f) => f.opcion.id);
const motivos = (l: ListaSeguir) => Object.fromEntries([...l.filas, ...l.anteriores].map((f) => [f.opcion.id, f.motivo]));

test("disponible: con cupo medido de sobra; sin cupo, con poco, sin dato, sin sesión, sin plan y el de ahora no lo están", () => {
  const d = datos({ a1: libre, a2: sin, a3: poco, g2: libre, o1: libre }, { actual: "a1", sinSesion: new Set(["g2"]), sinPlan: new Set(["o1"]) });
  assert.deepEqual(motivos(listaSeguir(OPCIONES, d, "todos")), { a1: "aca", a2: "sinCupo", a3: "pocoCupo", g1: "sinDato", g2: "sinSesion", o1: "sinPlan" });
  assert.deepEqual(ids(listaSeguir(OPCIONES, d, "disponibles")), []);
  assert.deepEqual(ids(listaSeguir(OPCIONES, datos({ a1: libre, a2: sin, g1: libre }), "disponibles")), ["a1", "g1"]);
  assert.equal(motivoDe(op("x", "OpenAI", { sinConectar: true }), datos({ x: libre })), "sinSesion", "su proveedor no está conectado");
  assert.equal(motivoDe(op("x", "OpenCode"), datos({ x: { ...libre, libre: null } })), "sinDato", "medido, pero sin decir cuánto");
});

const AHORA = 1_000_000;
const H = 3600;
const uso = (o: { semana?: number; fable?: number; argon?: number | null; plan?: string; codex?: number } = {}): Uso => ({
  version: 1, ts: AHORA, five_hour: { pct: 10, resets_at: AHORA + H }, seven_day: { pct: o.semana ?? 20, resets_at: AHORA + 50 * H },
  por_modelo: [{ modelo: "Fable", pct: o.fable ?? 7, resets_at: AHORA + 50 * H }],
  suscripciones: [
    { id: "google", nombre: "Google AI Pro", ts: AHORA, grupos: [
      { id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", pct: 26, vuelve: AHORA + H }] },
      { id: "gemini-4-argon", nombre: "Argon", ventanas: [{ id: "7d", pct: o.argon === undefined ? 30 : o.argon, vuelve: AHORA + 90 * H }] },
    ] },
    // Como lo manda `reparto`: las ventanas de ChatGPT van en su grupo, y las de Grok sin dato.
    { id: "openai", nombre: "ChatGPT", ts: AHORA, ...(o.plan ? { plan: o.plan } : {}), grupos: [{ id: "codex", nombre: "Codex", ventanas: [{ id: "5h", pct: null, vuelve: null }, { id: "7d", pct: o.codex ?? 0, vuelve: AHORA + 99 * H }] }] },
    { id: "grok", nombre: "Grok", ts: AHORA, grupos: [{ id: "grok", nombre: "Grok", ventanas: [{ id: "5h", pct: null, vuelve: null }] }] },
  ],
});
const REALES = [op("claude-opus-5-6", "Anthropic"), op("claude-fable-5-2", "Anthropic"), op("gemini-4-neon", "Google"), op("gemini-4-argon", "Google"), op("codex:gpt-6.3-astra", "OpenAI"), op("grok:grok-4.6", "Grok")];
const deUso = (u: Uso, actual: string | null = null, cuenta?: string): DatosSeguir => {
  const todos = REALES.map((o) => o.id);
  return { cupos: estadosCupoModelos(todos, u, AHORA, cuenta), actual, sinPlan: new Set(todos.filter((m) => sinPlanModelo(m, u))) };
};

test("la suscripción que se está acabando no ofrece otro de los suyos, aunque su límite propio esté libre", () => {
  const l = listaSeguir(REALES, deUso(uso({ semana: 97, plan: "free" }), "claude-opus-5-6"), "todos");
  assert.deepEqual(motivos(l), { "claude-opus-5-6": "aca", "claude-fable-5-2": "pocoCupo", "gemini-4-neon": null, "gemini-4-argon": null, "codex:gpt-6.3-astra": "sinPlan", "grok:grok-4.6": "sinDato" });
  assert.deepEqual(ids(listaSeguir(REALES, deUso(uso({ semana: 97, plan: "free" }), "claude-opus-5-6"), "disponibles")), ["gemini-4-neon", "gemini-4-argon"]);
  // Argon tiene su propia semana: que se acabe no arrastra a los demás Gemini.
  assert.equal(motivos(listaSeguir(REALES, deUso(uso({ argon: 100 }), "gemini-4-argon"), "todos"))["gemini-4-neon"], null);
});

test("ChatGPT gratis queda sin plan; con plan pago cuenta por su cupo, y sin saber el plan también", () => {
  const de = (u: Uso) => motivos(listaSeguir(REALES, deUso(u), "todos"))["codex:gpt-6.3-astra"];
  assert.equal(de(uso({ plan: "free" })), "sinPlan");
  assert.equal(de(uso({ plan: "plus" })), null);
  assert.equal(de(uso()), null);
  assert.equal(de(uso({ plan: "plus", codex: 100 })), "sinCupo");
  assert.equal(sinPlanModelo("claude-opus-5-6", uso({ plan: "free" })), false);
});

test("un chat de otra cuenta de Claude mira el cupo de esa cuenta", () => {
  const u = uso();
  (u as { suscripciones: unknown[] }).suscripciones.push({ id: "trabajo", proveedor: "claude", cuenta: "trabajo", nombre: "Trabajo", ts: AHORA, ventanas: [{ id: "7d", pct: 100, vuelve: AHORA + 5 * H }] });
  assert.equal(motivos(listaSeguir(REALES, deUso(u), "todos"))["claude-fable-5-2"], null);
  assert.equal(motivos(listaSeguir(REALES, deUso(u, null, "trabajo"), "todos"))["claude-fable-5-2"], "sinCupo");
});

test("Todos pone primero lo disponible y el resto detrás, cada parte en el orden del catálogo; ni deshabilitados ni rellenos", () => {
  const l = listaSeguir([...OPCIONES, op("x1", "Anthropic", { deshabilitada: true }), op("x2", "Local", { relleno: true })], datos({ a1: sin, a2: libre, a3: poco, g2: libre }, { actual: "o1" }), "todos");
  assert.deepEqual(ids(l), ["a2", "g2", "a1", "a3", "g1", "o1"]);
  assert.equal(cuantosSeguir(l), 6);
});

test("las generaciones anteriores van aparte", () => {
  const l = listaSeguir([op("nuevo", "A"), op("agotado", "A", { plegado: true }), op("vieja", "A", { plegado: true })], datos({ nuevo: libre, agotado: sin, vieja: libre }), "todos");
  assert.deepEqual(l.filas.map((f) => f.opcion.id), ["nuevo"]);
  assert.deepEqual(l.anteriores.map((f) => f.opcion.id), ["vieja", "agotado"]);
});

test("la búsqueda mira el modelo y la empresa, sin mayúsculas ni tildes", () => {
  const con = datos({ a1: libre, g1: sin });
  assert.deepEqual(ids(listaSeguir(OPCIONES, con, "todos", "G1")), ["g1"]);
  assert.deepEqual(ids(listaSeguir(OPCIONES, con, "todos", "anthrópic")), ["a1", "a2", "a3"]);
  assert.deepEqual(ids(listaSeguir(OPCIONES, con, "disponibles", "g1")), [], "está, pero sólo en Todos");
  assert.deepEqual(ids(listaSeguir(OPCIONES, con, "todos", "zzz")), []);
});

test("cada caja dice el modelo y la empresa, sin lo que el menú le suma atrás, salvo que dos queden iguales", () => {
  const r = rotulosSeguir([
    op("g", "Google", { nombre: "Gemini 4 Neon · por Google", empresa: "Google" }),
    op("v", "Anteriores", { nombre: "Opus 5.5", empresa: "Anthropic", colNombre: "Anthropic" }),
    op("f", "OpenCode", { nombre: "GLM 5.3 · Gratis", empresa: "OpenCode" }),
    op("p", "OpenCode", { nombre: "GLM 5.3 · Plan Go", empresa: "OpenCode" }),
  ]);
  assert.deepEqual([...r.values()], [
    { nombre: "Gemini 4 Neon", empresa: "Google" }, { nombre: "Opus 5.5", empresa: "Anthropic" },
    { nombre: "GLM 5.3 · Gratis", empresa: "OpenCode" }, { nombre: "GLM 5.3 · Plan Go", empresa: "OpenCode" },
  ]);
});

test("al abrir no hay nada marcado, y Enter no elige hasta que se baja con la flecha", () => {
  assert.equal(resaltadaInicial(), -1);
  const ventana = readFileSync(path.join(import.meta.dirname, "..", "src", "hilo", "SeguirCon.tsx"), "utf8");
  assert.match(ventana, /const resaltada = seleccion\?\.clave === clave \? seleccion\.indice : resaltadaInicial\(\)/);
  assert.match(ventana, /e\.key === "Enter" && resaltada >= 0/);
  assert.doesNotMatch(ventana, /onMouse(Enter|Move|Over)/, "pasar el puntero por arriba no marca nada");
});

test("las cuatro flechas se mueven por la grilla", () => {
  // Siete cajas de a tres:  0 1 2 / 3 4 5 / 6
  const ir = (i: number, t: Flecha) => moverSeguir([7], 3, i, t);
  assert.equal(ir(-1, "ArrowDown"), 0);
  for (const t of ["ArrowUp", "ArrowLeft", "ArrowRight"] as const) assert.equal(ir(-1, t), -1, t);
  assert.deepEqual([ir(1, "ArrowDown"), ir(4, "ArrowUp"), ir(4, "ArrowLeft"), ir(4, "ArrowRight")], [4, 1, 3, 5]);
  assert.equal(ir(5, "ArrowDown"), 6, "el último renglón es más corto: va a su última caja");
  assert.equal(ir(6, "ArrowDown"), 6);
  assert.equal(ir(6, "ArrowRight"), 6);
  assert.equal(ir(0, "ArrowLeft"), 0);
  assert.equal(ir(2, "ArrowUp"), -1, "desde el primer renglón se vuelve al buscador");
  assert.equal(moverSeguir([0], 3, -1, "ArrowDown"), -1, "sin cajas no hay a dónde ir");
});

test("las flechas pasan de la grilla a la de las anteriores en la misma columna", () => {
  // 0 1 / 2   y abajo   3 4 / 5
  const ir = (i: number, t: Flecha) => moverSeguir([3, 3], 2, i, t);
  assert.equal(ir(2, "ArrowDown"), 3);
  assert.equal(ir(4, "ArrowUp"), 2);
  assert.equal(ir(1, "ArrowDown"), 2);
  assert.equal(ir(2, "ArrowRight"), 3);
  assert.equal(ir(4, "ArrowDown"), 5);
});

test("sin ninguno disponible se dice cuál vuelve primero, y a la misma hora se prefiere uno que no sea el de ahora", () => {
  const vuelve = (cuando: number): EstadoCupo => ({ ...sin, vuelve: cuando });
  const l = listaSeguir(OPCIONES, datos({ a1: vuelve(500), a2: vuelve(500), a3: poco, g1: vuelve(900), g2: vuelve(100) }, { actual: "a1", sinSesion: new Set(["g2"]) }), "todos");
  assert.deepEqual([primeroQueVuelve(l, new Map())?.opcion.id, primeroQueVuelve(l, new Map())?.cuando], ["a2", 500], "g2 vuelve antes, pero no tiene sesión");
  assert.equal(primeroQueVuelve(l, new Map([["a3", 300]]))?.opcion.id, "a3", "uno con poco cupo cuenta por cuándo se renueva");
  assert.equal(primeroQueVuelve(listaSeguir(OPCIONES, datos({}), "todos"), new Map()), null);
  assert.equal(renuevaModelo("claude-fable-5-2", uso({ semana: 97 }), AHORA), AHORA + 50 * H);
  assert.equal(renuevaModelo("claude-fable-5-2", uso(), AHORA), null, "tiene de sobra");
});

test("la marcada sobrevive al repintado si la búsqueda y los ids siguen iguales", () => {
  const { filas } = listaSeguir(OPCIONES, datos({ a1: libre }), "todos");
  const { filas: repintadas } = listaSeguir(OPCIONES.map((o) => ({ ...o })), datos({ a1: { ...libre, libre: 50 } }), "todos");
  const clave = claveResaltada(filas, "");
  assert.notEqual(repintadas[1], filas[1]);
  assert.equal(claveResaltada(repintadas, ""), clave);
  assert.notEqual(claveResaltada(repintadas, "modelo"), clave, "otra búsqueda aunque dé las mismas cajas");
  assert.notEqual(claveResaltada(repintadas.slice(1), ""), clave, "cambió la lista");
  assert.notEqual(claveResaltada([...repintadas].reverse(), ""), clave, "cambió el orden");
});
