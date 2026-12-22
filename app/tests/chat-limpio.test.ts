// «Seguir en un chat limpio»: que no se pierda ningún worker ni pendiente (electron/chat-limpio.ts, jefe-vigente.ts, avisos-pendientes.ts, cola.ts).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { crearAvisosPendientes, type FilaHilo } from "../electron/avisos-pendientes.ts";
import type { AvisoWorker } from "../electron/avisos-worker.ts";
import { leerLimpio, nombresLimpio, ofrecerLimpio, textoLimpio } from "../electron/chat-limpio.ts";
import { crearCola } from "../electron/cola.ts";
import { anotarSigue, jefeVigente, leerSigue, quitarSigue, tsDeCorrida } from "../electron/jefe-vigente.ts";

const VIEJO = "11111111-1111-4111-8111-111111111111";
const NUEVO = "22222222-2222-4222-8222-222222222222";
const ANTES = "20260110-100000-1";
const DESPUES = "20260110-120000-2";
const CORTE = tsDeCorrida("20260110-110000-0")!;
const datos = { objetivo: "Armar el catálogo", pedidos: Array.from({ length: 60 }, (_, i) => `Pedido ${i} ${"x".repeat(400)}`), decisiones: [], archivos: [], verificaciones: [], commits: 0, hechos: [], pendientes: ["Probar el pago"], estado: "y".repeat(9000), ultimaAccion: "", sigue: [], planes: [], preguntas: ["¿Color? → azul"] };

test("cuándo se ofrece", () => {
  assert.equal(ofrecerLimpio({ compactaciones: 2, dejo: 120_000 }), false);
  assert.equal(ofrecerLimpio({ compactaciones: 3, dejo: 60_000 }), false);
  assert.equal(ofrecerLimpio({ compactaciones: 3, dejo: 90_000 }), true);
  assert.equal(ofrecerLimpio({ compactaciones: 9 }), true);
  assert.equal(ofrecerLimpio({}), false);
});

test("el mensaje lleva todos los workers, pendientes y preguntas aunque lo demás no entre", () => {
  const workers = Array.from({ length: 12 }, (_, i) => ({ id: `20260110-1000${10 + i}-${i}`, proyecto: "tienda", titulo: `Tarea ${i}`, estado: "trabajando" }));
  const pend = Array.from({ length: 30 }, (_, i) => `- [ ] p${i + 1} · 01-10 10:00 · Pendiente número ${i + 1} (#${i + 1})`);
  const bitacora = ["# Sesión de tienda · " + VIEJO, "## En curso", `- tienda · ${workers[0]!.id} · Tarea 0 · hace 3m`, "## Pendiente (30 abiertos)", ...pend, "- [x] p99 · cerrado", "## No perder", "- La clave va en el llavero", ""].join("\n");
  const t = textoLimpio({ sid: VIEJO, titulo: 'Tienda "nueva"', dueno: "Ana", datos, bitacora, nota: "z".repeat(9000), workers, preguntas: ["¿Publico hoy?"] });
  for (const w of workers) assert.equal(t.split(w.id).length, 2, w.id);
  for (const p of pend) assert.ok(t.includes(p), p);
  for (const x of ["Probar el pago", "¿Publico hoy?", "La clave va en el llavero", "¿Color? → azul"]) assert.ok(t.includes(x), x);
  assert.ok(!t.includes("p99"));
  assert.ok(t.length < 20_000);
  const v = leerLimpio(t)!;
  assert.equal(v.de, VIEJO);
  assert.equal(v.titulo, "Tienda 'nueva'");
  assert.ok(v.cuerpo.startsWith("## Workers"));
  assert.equal(leerLimpio("hola"), null);
});

test("lo lanzado antes pasa al nuevo, también en cadena; lo que el viejo lance después es suyo", () => {
  const estado = mkdtempSync(path.join(os.tmpdir(), "limpio-"));
  assert.equal(jefeVigente(leerSigue(estado), VIEJO, ANTES), VIEJO);
  anotarSigue(estado, { de: VIEJO, a: NUEVO, ts: CORTE });
  assert.equal(jefeVigente(leerSigue(estado), VIEJO, ANTES), NUEVO);
  assert.equal(jefeVigente(leerSigue(estado), VIEJO, `servidor:${ANTES}`), NUEVO);
  assert.equal(jefeVigente(leerSigue(estado), VIEJO, DESPUES), VIEJO);
  anotarSigue(estado, { de: NUEVO, a: "tercero", ts: CORTE + 7200 });
  assert.equal(jefeVigente(leerSigue(estado), VIEJO, ANTES), "tercero");
  quitarSigue(estado, "tercero");
  assert.equal(jefeVigente(leerSigue(estado), VIEJO, ANTES), NUEVO);
});

test("los avisos: lo anotado para el viejo y lo que termine después le llegan al nuevo", () => {
  const encolados: string[] = [];
  let sigue = false;
  const filas: FilaHilo[] = [];
  const a = crearAvisosPendientes({
    guardar: () => {},
    proceso: () => ({ modelo: "claude-opus-5-6", effort: "high" }),
    puedeEnTurno: () => true,
    encolar: (sid, x) => void encolados.push(`${sid}|${x.avisos.join(",")}`),
    filas: () => filas,
    vigente: (jefe) => (sigue && jefe === VIEJO ? NUEVO : jefe),
    ahora: () => 1_000,
  });
  const fin = (id: string): AvisoWorker => ({ tipo: "fin", clave: `${id}:fin`, id, proyecto: "tienda", tarea: "T", modelo: "", jefe_id: VIEJO, jefe: null, motivo: "", ts: 1_000 });
  a.registrar(fin("w1"));
  sigue = true;
  a.mover(VIEJO, NUEVO);
  // Terminó justo en el cambio: el aviso todavía nombra al viejo.
  a.registrar(fin("w2"));
  a.liberar(fin("w1"));
  a.liberar(fin("w2"));
  a.entregar();
  assert.deepEqual(encolados, [`${NUEVO}|w1:fin,w2:fin`]);
});

test("lo que esperaba en la cola del viejo sale en el nuevo, con sus avisos", async () => {
  const c = crearCola({ disponible: async () => "ocupado", traer: async () => ({ ok: true }), mandar: async () => {}, total: async () => 0, textoError: () => "", guardar: async () => {}, avisar: () => {} });
  c.encolar(VIEJO, { texto: "seguí", modelo: "m", effort: "e", avisos: ["w1:fin"] });
  c.mover(VIEJO, NUEVO);
  assert.equal(c.lista(VIEJO).length, 0);
  assert.deepEqual(c.lista(NUEVO).map((e) => [e.texto, e.avisos]), [["seguí", ["w1:fin"]]]);
  c.vaciar(NUEVO);
});

test("los dos chats nunca se llaman igual, y el nombre se lo queda el nuevo", () => {
  assert.deepEqual(nombresLimpio("Catálogo", [], "es"), { nuevo: "Catálogo", viejo: "Catálogo (anterior)" });
  assert.deepEqual(nombresLimpio("Catálogo", ["Catálogo (anterior)"], "es"), { nuevo: "Catálogo", viejo: "Catálogo (anterior 2)" });
  assert.deepEqual(nombresLimpio("Catalog", [], "en"), { nuevo: "Catalog", viejo: "Catalog (previous)" });
  // Seguir otra vez desde el de antes: «Catálogo» es de otro.
  assert.deepEqual(nombresLimpio("Catálogo (anterior)", ["Catálogo"], "es"), { nuevo: "Catálogo (2)", viejo: "Catálogo (anterior)" });
  const largo = nombresLimpio("x".repeat(400), [], "es");
  assert.ok(largo.viejo.length <= 200 && largo.viejo.endsWith("(anterior)") && largo.viejo.startsWith(largo.nuevo));
});
