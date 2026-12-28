import { test } from "node:test";
import assert from "node:assert/strict";
import { A_LA_VISTA, cuantos, dichoDeUso, fallados, nudosDe, nuevosDesde, seAnima, vista } from "../src/hilo/hilo-pasos-logica.ts";
import type { Uso } from "../src/hilo/herramientas.ts";
import type { Paso } from "../src/hilo/turnos.ts";

const uso = (i: number, resultado: "ok" | "error" | null = "ok", nombre = "Bash", entrada: Record<string, unknown> = { command: `c${i}` }): Uso => ({
  nombre,
  resumen: `c${i}`,
  det: { nombre, entrada, id: `t${i}`, ...(resultado ? { resultado: { texto: "x", error: resultado === "error" } } : {}) },
});
const turno = (...usos: Uso[]): Paso[] => usos.map((u) => ({ texto: "", usos: [u] }));
const ids = (n: { id: string }[]) => n.map((x) => x.id);

test("mientras corre sólo entra lo que ya terminó", () => {
  const pasos = turno(uso(0), uso(1, null), uso(2));
  assert.deepEqual(ids(nudosDe(pasos, { clave: "k", corre: true })), ["t0", "t2"]);
  assert.deepEqual(ids(nudosDe(pasos, { clave: "k" })), ["t0", "t1", "t2"]);
});

test("en el chat de un worker, un paso seguido por otro mensaje también terminó", () => {
  const pasos = turno(uso(0, null), uso(1, null));
  assert.deepEqual(ids(nudosDe(pasos, { clave: "k", corre: true, porOrden: true })), ["t0"]);
});

test("quedan los últimos 4 y los anteriores se juntan", () => {
  for (const n of [1, A_LA_VISTA, 5, 60]) {
    const v = vista(nudosDe(turno(...Array.from({ length: n }, (_, i) => uso(i))), { clave: "k" }), null);
    assert.equal(v.visibles.length, Math.min(n, A_LA_VISTA));
    assert.equal(cuantos(v.antes), Math.max(0, n - A_LA_VISTA));
  }
});

test("leyendo más arriba no se junta nada: lo nuevo se suma abajo y se cuenta", () => {
  const nudos = nudosDe(turno(...Array.from({ length: 9 }, (_, i) => uso(i))), { clave: "k" });
  const v = vista(nudos, 2);
  assert.equal(v.antes.length, 2);
  assert.equal(v.visibles.length, 7);
  assert.equal(nuevosDesde(nudos, 6), 3);
  assert.equal(nuevosDesde(nudos, null), 0);
});

test("releída más corta que el corte de cuando subió, igual se ven los últimos", () => {
  const nudos = nudosDe(turno(...Array.from({ length: 5 }, (_, i) => uso(i))), { clave: "k" });
  assert.equal(vista(nudos, 7).visibles.length, A_LA_VISTA);
});

test("se anima sólo lo que termina mientras se lo mira, una vez", () => {
  const vistos = new Set(["visto"]);
  assert.equal(seAnima("a", { montado: true, mirando: true, vistos }), true);
  // Al armar el chat (turno viejo, recargado o vuelta a entrar), sin mirar, o ya animado: quieto.
  assert.equal(seAnima("a", { montado: false, mirando: true, vistos }), false);
  assert.equal(seAnima("a", { montado: true, mirando: false, vistos }), false);
  assert.equal(seAnima("visto", { montado: true, mirando: true, vistos }), false);
});

test("llamadas iguales y seguidas son un nudo, y las que fallan se cuentan", () => {
  const igual = uso(0, "error");
  const nudos = nudosDe([{ texto: "miro", usos: [igual, { ...igual }, uso(2)] }], { clave: "k" });
  assert.equal(nudos.length, 2);
  assert.equal(nudos[0]!.texto, "miro");
  assert.equal(nudos[1]!.texto, "");
  assert.equal(cuantos(nudos), 3);
  assert.equal(fallados(nudos), 2);
  assert.equal(nudos[0]!.fallo, true);
});

test("la frase nunca es el comando crudo", () => {
  const crudo = "zz --secreto /tmp/x";
  assert.doesNotMatch(JSON.stringify(dichoDeUso(uso(0, "ok", "Bash", { command: crudo }))), /secreto/);
  assert.doesNotMatch(JSON.stringify(dichoDeUso({ nombre: "Bash", resumen: crudo, det: null })), /secreto/);
  assert.match(JSON.stringify(dichoDeUso({ nombre: "Read", resumen: "src/a.ts", det: null })), /a\.ts/);
});
