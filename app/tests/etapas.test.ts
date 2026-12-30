import assert from "node:assert/strict";
import { test } from "node:test";
import type { PasoVivo } from "../electron/worker-vivo-tipos.ts";
import type { Hilo } from "../src/datos/contrato.ts";
import { aLaVista, asentar, caben, cuentaPorLugar, DURA_MS, enMarcha, equipoDe, etapaDePaso, lugarFijo, queDecir, REVISION_VENCE_S, soloDelLider, urge } from "../src/hilo/etapas/etapas-logica.ts";
import type { Trabajando, WorkerTrabajo } from "../src/hilo/trabajando-tipos.ts";

const AHORA = 2_000_000_000;
const h = (n: number, p: Partial<Hilo> = {}) =>
  ({ id: `20261229-10000${n}-1`, proyecto: "atlas", tarea: `Tarea ${n}`, modelo: "claude-sonnet-5-6", estado: "trabajando", en_cola: false, inicio: AHORA - 600 + n, duracion_s: null, sigue_de: null, resultado: null, ...p }) as Hilo;
const paso = (nombre: string, entrada: Record<string, string> = {}): PasoVivo => ({ id: "p", nombre, detalle: entrada.command ?? entrada.file_path ?? entrada.pattern ?? null, entrada, resultado: null, evento: null });

test("la etapa sale de la herramienta; lo que no dice nada no inventa una", () => {
  assert.equal(etapaDePaso(paso("Read", { file_path: "/srv/a.ts" })), "busca");
  assert.equal(etapaDePaso(paso("Grep", { pattern: "mapa" })), "busca");
  assert.equal(etapaDePaso(paso("Edit", { file_path: "/srv/a.ts" })), "escribe");
  assert.equal(etapaDePaso(paso("Write", { file_path: "/srv/a.md" })), "escribe");
  assert.equal(etapaDePaso(paso("Bash", { command: "npm test" })), "prueba");
  assert.equal(etapaDePaso(paso("Bash", { command: "cd app && node --test tests/a.test.ts" })), "prueba");
  assert.equal(etapaDePaso(paso("Bash", { command: "rg -n mapa src" })), "busca");
  assert.equal(etapaDePaso(paso("Bash", { command: "npm install" })), null);
  assert.equal(etapaDePaso(paso("Agent", { description: "mirar" })), null);
  assert.equal(etapaDePaso(null), null);
});

test("sólo lo terminado figura como Listo; lo demás se dice aparte", () => {
  const fin = { estado: "entregado" as const, duracion_s: 100 };
  assert.equal(lugarFijo(h(1), AHORA), null);
  assert.equal(lugarFijo(h(1, fin), AHORA), "listo");
  assert.equal(lugarFijo(h(1, { en_cola: true }), AHORA), "cola");
  assert.equal(lugarFijo(h(1, { estado: "falta-info" }), AHORA), "pregunta");
  assert.equal(lugarFijo(h(1, { estado: "decision", duracion_s: 100 }), AHORA), "pregunta");
  assert.equal(lugarFijo(h(1, { estado: "murio" }), AHORA), "fallo");
  assert.equal(lugarFijo(h(1, { estado: "murio", frenado_en: AHORA }), AHORA), "frenado");
  assert.equal(lugarFijo(h(1, { ...fin, a_medias: "contexto" }), AHORA), "frenado");
  assert.equal(lugarFijo(h(1, { ...fin, fallo: true }), AHORA), "fallo");
});

test("Revisa: otro modelo lo está mirando, o el ayudante es una revisión", () => {
  const revisado = h(1, { estado: "entregado", inicio: AHORA - 300, duracion_s: 200, revision: "pendiente" });
  assert.equal(lugarFijo(revisado, AHORA), "revisa");
  assert.equal(enMarcha(revisado, AHORA), true);
  assert.equal(lugarFijo(revisado, AHORA + REVISION_VENCE_S), "listo", "una revisión colgada no queda para siempre");
  assert.equal(lugarFijo({ ...revisado, revision: "bien" }, AHORA), "listo");
  assert.equal(lugarFijo(h(2, { tarea: "REVISIÓN de la corrida 20261229-100001-1 (sólo lectura)" }), AHORA), "revisa");
});

test("el equipo: los de la tanda en su orden, sin el que siguió en otra corrida", () => {
  const viejo = h(0, { estado: "entregado", inicio: AHORA - 9000, duracion_s: 100 });
  const listo = h(2, { estado: "entregado", duracion_s: 300 });
  const corre = h(1);
  const retomado = h(3, { estado: "entregado", duracion_s: 10 });
  const retoma = h(4, { sigue_de: retomado.id });
  const de = (l: Hilo[], vistos = new Set<string>()) => equipoDe(l, vistos, AHORA).map((x) => x.id);
  assert.deepEqual(de([listo, viejo, retoma, corre, retomado]), [corre.id, listo.id, retoma.id]);
  assert.deepEqual(de([viejo]), []);
  assert.deepEqual(de([viejo], new Set([viejo.id])), [viejo.id], "el que ya estaba a la vista se queda hasta que se va la franja");
});

test("un cambio de etapa tiene que durar para mudar al ayudante", () => {
  let p = asentar(undefined, null, 0);
  assert.equal(p.etapa, "piensa");
  p = asentar(p, "busca", 10);
  assert.equal(p.etapa, "busca", "la primera que se le conoce vale en el acto");
  p = asentar(p, "prueba", 1000);
  assert.equal(p.etapa, "busca");
  p = asentar(p, "busca", 2000);
  assert.equal(p.pide, null, "un comando suelto no lo mueve");
  p = asentar(p, "escribe", 3000);
  p = asentar(p, null, 3500);
  assert.equal(p.etapa, "busca");
  p = asentar(p, "escribe", 3000 + DURA_MS);
  assert.equal(p.etapa, "escribe");
});

test("con más de los que entran, los primeros y «+N»; las cuentas van en el orden del camino", () => {
  assert.deepEqual(caben([1, 2, 3], 3), { ver: [1, 2, 3], resto: [] });
  assert.deepEqual(caben([1, 2, 3, 4, 5], 3), { ver: [1, 2], resto: [3, 4, 5] });
  assert.deepEqual(cuentaPorLugar(["fallo", "escribe", "busca", "escribe"]), [
    { lugar: "busca", n: 1 },
    { lugar: "escribe", n: 2 },
    { lugar: "fallo", n: 1 },
  ]);
});

test("abajo queda sólo lo del líder", () => {
  const w = (id: string, p: Partial<WorkerTrabajo> = {}): WorkerTrabajo => ({ id, nombre: id, modelo: null, paso: null, volvio: false, fallo: false, ...p });
  const d = (p: Partial<Trabajando>) => ({ clave: "c", estado: "sigue", que: "a", workers: [w("1"), w("2"), w("3", { volvio: true })], ...p }) as Trabajando;
  const solo = soloDelLider(d({ pendientes: 2 }));
  assert.deepEqual([solo.equipoArriba, solo.workers.length, solo.que], [true, 0, null]);
  const fondo = soloDelLider(d({ pendientes: 3, fondoSalida: { salida: "/tmp/x", comando: null, que: "compila" } }));
  assert.deepEqual([fondo.equipoArriba, fondo.pendientes, fondo.que], [undefined, 1, "compila"], "la tarea de fondo del líder sigue abajo");
  assert.equal(soloDelLider(d({ estado: "delegando" })).equipoArriba, true);
  const lee = soloDelLider(d({ estado: "leyendo" }));
  assert.deepEqual([lee.equipoArriba, lee.workers.length], [undefined, 0]);
});

test("cabecera: con más de seis, «+N», y el que pide algo nunca queda escondido", () => {
  const n = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  assert.deepEqual(aLaVista(n, 6, () => false), { ver: [1, 2, 3, 4, 5, 6], resto: [7, 8, 9] });
  assert.deepEqual(aLaVista(n, 6, (x) => x === 9), { ver: [1, 2, 3, 4, 5, 9], resto: [6, 7, 8] });
  assert.deepEqual(aLaVista(n, 2, (x) => x === 2 || x === 8), { ver: [2, 8], resto: [1, 3, 4, 5, 6, 7, 9] });
  assert.deepEqual(aLaVista([1, 2], 2, () => true), { ver: [1, 2], resto: [] });
  assert.deepEqual(["pregunta", "fallo", "cola", "escribe"].map((l) => urge(l as never)), [true, true, false, false]);
});

test("cabecera: de quién habla el renglón", () => {
  const nada = { senalado: null, urgente: null, listos: 0, total: 3, termino: null, llego: null };
  assert.equal(queDecir(nada), null, "sin nada que contar no hay renglón");
  assert.deepEqual(queDecir({ ...nada, llego: "c" }), { id: "c" });
  assert.deepEqual(queDecir({ ...nada, llego: "c", termino: "b" }), { id: "b" });
  assert.deepEqual(queDecir({ ...nada, termino: "b", listos: 3 }), { todos: 3 });
  assert.deepEqual(queDecir({ ...nada, termino: "a", listos: 1, total: 1 }), { id: "a" }, "con uno solo se lo nombra");
  assert.deepEqual(queDecir({ ...nada, listos: 3, urgente: "a" }), { id: "a" });
  assert.deepEqual(queDecir({ ...nada, urgente: "a", senalado: "d" }), { id: "d" }, "el señalado manda");
});
