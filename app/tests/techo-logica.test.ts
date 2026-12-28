// El techo de la caja (src/hilo/techo-logica.ts): cada cosa que corre se cuenta una vez, y la línea cerrada dice lo más importante.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Hilo } from "../src/datos/contrato.ts";
import type { Paralela } from "../src/hilo/actividad-logica.ts";
import type { TareaFondo } from "../src/hilo/fondo-logica.ts";
import { tandaDeWorkers } from "../src/hilo/estado-chat-logica.ts";
import { armarTecho, esperaDeWorker, lineaTecho, unaSola, type PasoTecho } from "../src/hilo/techo-logica.ts";

const AHORA = 1_800_000_000;
const hilo = (n: number, p: Partial<Hilo> = {}): Hilo => ({ id: `20261224-21000${n}-${n}`, proyecto: "atlas", tarea: `Parte ${n} de mapas`, estado: "trabajando", en_cola: false, inicio: AHORA - n * 60, duracion_s: null, sigue_de: null, ...p }) as Hilo;
const tarea = (id: string, comando: string | null, que = comando ?? id): TareaFondo => ({ id, que, comando, desde: (AHORA - 540) * 1000, salida: `/tmp/${id}.output` });
const bash = (comando: string): PasoTecho => ({ herramienta: "Bash", comando });
const armar = (o: { paso?: PasoTecho | null; paralelas?: Paralela[]; corridas?: Hilo[]; fondo?: TareaFondo[] }) => {
  const corridas = o.corridas ?? [];
  return armarTecho({ paso: o.paso ?? null, paralelas: o.paralelas, corridas, tanda: tandaDeWorkers(corridas, AHORA), fondo: o.fondo ?? [] });
};
const cuenta = (t: ReturnType<typeof armar>) => [t.ahora, t.workers.length, t.fondo.length];

test("un comando que sólo espera: con id, varios, a todos, por proyecto y con lo que lo acompaña", () => {
  const e = (ids: string[], proyecto: string | null = null, todos = false) => ({ ids, proyecto, todos });
  assert.deepEqual(esperaDeWorker("pa --esperar trama --id 20261224-1-1"), e(["20261224-1-1"]));
  assert.deepEqual(esperaDeWorker("cd ~/x && timeout 540 ~/.local/bin/pa --esperar 'trama' --timeout 500 --id=A-1 2>&1 | tail -40"), e(["A-1"]));
  assert.deepEqual(esperaDeWorker("pa --esperar trama --id A; echo ---; pa --esperar trama --id B && pa --hilo B"), e(["A", "B"]));
  assert.deepEqual(esperaDeWorker("pa --esperar-todos --timeout 900"), e([], null, true));
  assert.deepEqual(esperaDeWorker("pa --esperar trama"), e([], "trama"));
  assert.deepEqual(esperaDeWorker('for i in A B; do pa --esperar trama --id "$i"; done'), e([], null, true));
});

test("si además hace otra cosa, no es sólo una espera", () => {
  for (const c of ["pa --esperar trama --id A && npm test", "pa --integrar trama --id A", "npm test", "echo 'pa --esperar trama --id A' > x.sh; bash x.sh", 'pa trama "lo de --esperar"', null, 7]) assert.equal(esperaDeWorker(c), null, String(c));
});

test("una espera de pa y su worker cuentan uno, y le presta su salida", () => {
  const w = hilo(1);
  const t = armar({ corridas: [w], fondo: [tarea("b1", `pa --esperar atlas --id ${w.id}`, "Esperar la parte 1")] });
  assert.deepEqual(cuenta(t), [false, 1, 0]);
  assert.equal(t.workers[0]!.nombre, "Parte 1 de mapas");
  assert.equal(t.workers[0]!.tarea?.id, "b1");
  assert.deepEqual(lineaTecho(t), { principal: "workers", masWorkers: 0, masFondo: 0 });
  assert.equal(unaSola(t), true);
});

test("el paso de ahora que espera al worker tampoco lo repite (el caso que se veía tres veces)", () => {
  const w = hilo(1);
  const espera = `pa --esperar atlas --id ${w.id}`;
  assert.deepEqual(cuenta(armar({ paso: bash(espera), corridas: [w], fondo: [tarea("b1", espera)] })), [false, 1, 0]);
  const e = esperaDeWorker(espera)!;
  const paralelas: Paralela[] = [{ nombre: "Read", icono: "leer", estado: "listo", detalle: "a.ts" }, { nombre: "Bash", icono: "esperar", estado: "corriendo", detalle: espera, espera: e }];
  assert.deepEqual(cuenta(armar({ paso: bash(espera), paralelas, corridas: [w] })), [false, 1, 0]);
  // Otra de las juntas sigue haciendo algo propio: eso sí es «Ahora», sin la espera.
  const con = armar({ paso: bash(espera), paralelas: [{ ...paralelas[0]!, estado: "corriendo" }, paralelas[1]!], corridas: [w] });
  assert.deepEqual(cuenta(con), [true, 1, 0]);
  assert.deepEqual(con.paralelas.map((p) => p.nombre), ["Read"]);
});

test("--esperar-todos y --esperar <proyecto> son los workers que ya están", () => {
  const corridas = [hilo(1), hilo(2), hilo(3, { proyecto: "otro" })];
  assert.deepEqual(cuenta(armar({ corridas, fondo: [tarea("b1", "pa --esperar-todos"), tarea("b2", "pa --esperar atlas")] })), [false, 3, 0]);
});

test("un worker que pa todavía no listó entra una sola vez, con el nombre de la espera; uno que ya terminó, ninguna", () => {
  const t = armar({ fondo: [tarea("b1", "pa --esperar atlas --id Z-9", "Esperar la parte 9"), tarea("b2", "pa --esperar atlas --id Z-9")] });
  assert.deepEqual(cuenta(t), [false, 1, 0]);
  assert.deepEqual([t.workers[0]!.nombre, t.workers[0]!.conocido], ["Esperar la parte 9", false]);
  const fin = hilo(1, { estado: "entregado", duracion_s: 10 });
  assert.deepEqual(cuenta(armar({ corridas: [fin], fondo: [tarea("b1", `pa --esperar atlas --id ${fin.id}`)] })), [false, 0, 0]);
});

test("un worker de otra máquina, con su prefijo, es el mismo que nombra la espera", () => {
  const w = hilo(1, { id: "servidor:20261224-1-1", maquina: "servidor" });
  assert.deepEqual(cuenta(armar({ corridas: [w], fondo: [tarea("b1", "pa --esperar atlas --id 20261224-1-1")] })), [false, 1, 0]);
});

test("las tres clases a la vez: manda lo que hace el líder y lo demás se cuenta", () => {
  const corridas = [hilo(1), hilo(2, { en_cola: true })];
  const t = armar({ paso: bash("npm test"), corridas, fondo: [tarea("b1", "npx vite build"), tarea("b2", `pa --esperar atlas --id ${corridas[0]!.id}`)] });
  assert.deepEqual(cuenta(t), [true, 2, 1]);
  assert.deepEqual(lineaTecho(t), { principal: "ahora", masWorkers: 2, masFondo: 1 });
  assert.equal(unaSola(t), false);
  // El líder terminó su turno: lo importante pasa a ser a quién espera.
  assert.deepEqual(lineaTecho({ ...t, ahora: false }), { principal: "workers", masWorkers: 0, masFondo: 1 });
  assert.deepEqual(lineaTecho({ ahora: false, workers: [], fondo: t.fondo }), { principal: "fondo", masWorkers: 0, masFondo: 0 });
});

test("sin nada corriendo no hay línea, aunque haya workers terminados o un mensaje en espera (la cola no entra en esta cuenta)", () => {
  assert.equal(lineaTecho(armar({})), null);
  const t = armar({ corridas: [hilo(1, { estado: "entregado", duracion_s: 10 })] });
  assert.equal(lineaTecho(t), null);
});

test("leer la salida de una tarea de fondo es esa tarea, no otra cosa", () => {
  assert.deepEqual(cuenta(armar({ paso: { herramienta: "TaskOutput", comando: null }, fondo: [tarea("b1", "npm test")] })), [false, 0, 1]);
});

test("con la escena arriba, la línea no repite lo que hace el líder", () => {
  const paso = bash("npm test");
  const f = tarea("b1", "npm run build");
  assert.equal(lineaTecho(armar({ paso }), true), null);
  assert.deepEqual(lineaTecho(armar({ paso, corridas: [hilo(1), hilo(2)], fondo: [f] }), true), { principal: "workers", masWorkers: 0, masFondo: 1 });
  assert.deepEqual(lineaTecho(armar({ paso, fondo: [f] }), true), { principal: "fondo", masWorkers: 0, masFondo: 0 });
  assert.equal(lineaTecho(armar({ paso, corridas: [hilo(1)] }))?.principal, "ahora");
});
