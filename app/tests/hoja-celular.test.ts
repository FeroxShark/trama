// La hoja del celular (src/hilo/hoja-celular-logica.ts): cómo se mueve, cuándo vale un toque, qué pedido se ve y cómo se cuenta un permiso.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bajaAlSoltar, conDedo, cuadro, enPlano, ESPERA_TOQUE_MS, hayGrabacion, llamadaDe, marcarGrabando, otrosEsperan, pedidoVigente, permisoClaro, toqueVale } from "../src/hilo/hoja-celular-logica.ts";

test("el resorte llega y se queda, y cortado a mitad sigue desde donde estaba", () => {
  let p = { y: 600, v: 0 };
  for (let i = 0; i < 10; i++) p = cuadro(p, 0, 1 / 60);
  assert.ok(p.y > 0 && p.y < 600);
  const vuelta = cuadro(p, 600, 1 / 60);
  assert.ok(Math.abs(vuelta.y - p.y) < 60, "darla vuelta no salta");
  for (let i = 0; i < 120; i++) p = cuadro(p, 0, 1 / 60);
  assert.deepEqual(p, { y: 0, v: 0 });
});

test("sigue al dedo 1 a 1 hacia abajo y se resiste hacia arriba", () => {
  assert.equal(conDedo(120), 120);
  assert.ok(conDedo(-300) > -15 && conDedo(-300) < 0);
});

test("al soltar: baja lejos o de un tirón; un tirón hacia arriba la deja abierta", () => {
  assert.equal(bajaAlSoltar(20, 0, 500), false);
  assert.equal(bajaAlSoltar(20, 900, 500), true);
  assert.equal(bajaAlSoltar(200, 0, 500), true);
  assert.equal(bajaAlSoltar(200, -600, 500), false);
});

test("lo recién aparecido no toma el toque que venía de antes ni el del instante en que aparece", () => {
  assert.equal(toqueVale(990, 1000), false);
  assert.equal(toqueVale(1000 + ESPERA_TOQUE_MS - 1, 1000), false);
  assert.equal(toqueVale(1000 + ESPERA_TOQUE_MS, 1000), true);
});

test("si llega otro pedido, el que se mira no cambia; si se fue, el primero", () => {
  assert.equal(pedidoVigente(["b", "a"], "a"), "a");
  assert.equal(pedidoVigente(["b", "c"], "a"), "b");
  assert.equal(pedidoVigente([], "a"), null);
});

test("el número de la flecha cuenta los otros chats con algo sin contestar", () => {
  const ls = [{ id: "yo", pide: true }, { id: "a", pide: true }, { id: "b", espera: { motivo: "pide" as const, desde: 1 } }, { id: "c", espera: { motivo: "listo" as const, desde: 1 } }, { id: "d" }, { id: "e", espera: { motivo: "corto" as const, desde: 1 } }] as Parameters<typeof otrosEsperan>[0];
  assert.equal(otrosEsperan(ls, "yo"), 3);
});

const comando = "set -e\nnpm test\nnpm run build";
const det = { nombre: "Bash", entrada: { command: comando, description: "Prueba y arma la app" }, id: "t1" };

test("un permiso con descripción: la dice, y el comando entero queda a un toque", () => {
  const c = permisoClaro({ herramienta: "Bash", detalle: "Prueba y arma la app" }, llamadaDe("t1", [{ det: [det] }, {}]));
  assert.deepEqual(c, { titulo: "permiso.quiere.comando", para: "Prueba y arma la app", corre: comando, cortado: false, aLaVista: false });
});

test("con el motivo de un hook, el comando a la vista y nunca cómo lo describe el modelo", () => {
  const c = permisoClaro({ herramienta: "Bash", detalle: "set -e npm test", motivo: "Cambia los ajustes" }, det);
  assert.equal(c.para, "");
  assert.equal(c.corre, comando);
  assert.equal(c.aLaVista, true);
});

test("sin descripción se ve lo que corre; sin la llamada no se hace pasar la descripción por el comando", () => {
  assert.equal(permisoClaro({ herramienta: "Bash", detalle: "ls" }, { entrada: { command: "ls" } }).aLaVista, true);
  assert.equal(permisoClaro({ herramienta: "Bash", detalle: "Lista la carpeta" }, null).corre, null);
  assert.equal(permisoClaro({ herramienta: "mcp__x__y", detalle: null }, null).titulo, "permiso.titulo");
});

test("la píldora dice la pregunta sin las marcas de markdown", () => {
  assert.equal(enPlano("¿Borro **todo** en `dist` o sólo\n[lo viejo](http://x.y)?"), "¿Borro todo en dist o sólo lo viejo?");
});

test("con el micrófono abierto se sabe hasta que se suelta", () => {
  assert.equal(hayGrabacion(), false);
  const soltar = marcarGrabando();
  assert.equal(hayGrabacion(), true);
  soltar();
  assert.equal(hayGrabacion(), false);
});
