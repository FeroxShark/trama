// Qué worker se ve en la escena (src/hilo/worker-vivo-logica.ts) y las piezas que salen de su paso (escenaDeWorker).
import { test } from "node:test";
import assert from "node:assert/strict";
import { elegirVivo, MINIMO_VIVO_MS } from "../src/hilo/worker-vivo-logica.ts";
import { armarTrabajando, escenaDeWorker, sinTrabajo } from "../src/hilo/trabajando.ts";
import type { PasoVivo, VistaWorkerVivo } from "../electron/worker-vivo-tipos.ts";

const paso = (id: string, p: Partial<PasoVivo> = {}): PasoVivo => ({ id, nombre: "Bash", detalle: "npm test", entrada: { command: "npm test" }, resultado: null, evento: null, ...p });
const vista = (id: string, t: number, p = id + t, sello = "a"): VistaWorkerVivo => ({ id, t, sello, paso: paso(p) });

test("elegir: arranca por el más nuevo y no cambia de worker ni de paso antes del mínimo", () => {
  const a = elegirVivo(null, [vista("a", 10), vista("b", 5)], 0)!;
  assert.equal(a.vista.id, "a");
  assert.equal(elegirVivo(a, [vista("a", 10), vista("b", 20)], MINIMO_VIVO_MS - 1)!.vista.id, "a");
  assert.equal(elegirVivo(a, [vista("a", 30), vista("b", 5)], 100)!.vista.t, 10);
  const b = elegirVivo(a, [vista("a", 10), vista("b", 20)], MINIMO_VIVO_MS)!;
  assert.equal(b.vista.id, "b");
  // Sin nada nuevo del otro, se queda.
  assert.equal(elegirVivo(b, [vista("a", 10), vista("b", 20)], MINIMO_VIVO_MS * 3)!.vista.id, "b");
});

test("elegir: el resultado del mismo paso entra en el acto; si el worker se fue, pasa al que queda", () => {
  const a = elegirVivo(null, [vista("a", 10, "p", "corre")], 0)!;
  const listo = elegirVivo(a, [vista("a", 10, "p", "ok")], 10)!;
  assert.equal(listo.vista.sello, "ok");
  assert.equal(listo.desde, 0);
  assert.equal(elegirVivo(listo, [vista("b", 1)], 20)!.vista.id, "b");
  assert.equal(elegirVivo(listo, [], 20), null);
});

test("escenaDeWorker: las mismas piezas que el líder para escribir, leer, correr y mirar", () => {
  const escribe = escenaDeWorker(paso("e", { nombre: "Edit", detalle: "/x/a.ts", entrada: { file_path: "/x/a.ts" }, evento: { tipo: "escribe", id: "e", herramienta: "Edit", archivo: "/x/a.ts", viejo: ["uno"], nuevo: ["dos"], entero: true } }));
  assert.equal(escribe.estado, "escribiendo");
  assert.deepEqual(escribe.renglones.map((r) => r.k), ["menos", "mas"]);
  const lee = escenaDeWorker(paso("r", { nombre: "Read", detalle: "/x/b.ts", entrada: { file_path: "/x/b.ts" }, resultado: { texto: "1\tuno", error: false } }));
  assert.equal(lee.estado, "leyendo");
  assert.equal(lee.renglones.length, 1);
  const corre = escenaDeWorker(paso("c", { resultado: { texto: "", error: false }, evento: { tipo: "salida", id: "c", lineas: ["12 pasan"], error: false } }));
  assert.equal(corre.estado, "corriendo");
  assert.equal(corre.renglones[0]!.texto, "12 pasan");
  const mira = escenaDeWorker(paso("m", { nombre: "Read", detalle: "/x/foto.png", entrada: { file_path: "/x/foto.png" } }));
  assert.equal(mira.estado, "mirando");
  assert.equal(mira.imagen, "/x/foto.png");
  assert.equal(escenaDeWorker(null).estado, "pensando");
});

test("en «sigue» sin workers se pide la salida de la tarea de fondo; con workers, no", () => {
  const base = { ahora: 0, desde: null, fin: 1, hace: null, memoria: sinTrabajo, pasos: [], pedido: null, corridas: [], fondo: [{ id: "b1", que: "Compilar", comando: "npm run build", desde: 0, salida: "/tmp/claude-1/p/s/tasks/b1.output" }] };
  const sinW = armarTrabajando({ ...base, techo: { workers: [], cerrados: [] } })!;
  assert.equal(sinW.fondoSalida?.comando, "npm run build");
  const conW = armarTrabajando({ ...base, techo: { workers: [{ id: "w", numero: "1", nombre: "x", estado: "corre" }] as never, cerrados: [] } })!;
  assert.equal(conW.fondoSalida, undefined);
});
