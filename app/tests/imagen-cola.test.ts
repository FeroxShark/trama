// La cola de imágenes del celular: dos a la vez, lo visible primero, las animaciones al final y sin lo que salió de pantalla.
import assert from "node:assert/strict";
import { test } from "node:test";
import { crearColaImagenes, TURNO } from "../src/hilo/cola-imagenes.ts";

/** Los pedidos quedan abiertos hasta que el test los contesta. */
function host() {
  const pedidos: string[] = [];
  const contestar = new Map<string, () => void>();
  const de = (nombre: string) => () => {
    pedidos.push(nombre);
    return new Promise<string>((ok) => contestar.set(nombre, () => ok(nombre)));
  };
  return { pedidos, de, contestar: async (nombre: string) => (contestar.get(nombre)!(), await vuelta()) };
}
const vuelta = () => new Promise((r) => setImmediate(r));

test("dos a la vez; lo visible antes que lo cercano, y las animaciones al final", async () => {
  const h = host();
  const cola = crearColaImagenes(2);
  const turnos: Record<string, number> = { mov: TURNO.animacion, cerca: TURNO.cerca, a: 0, b: 0, c: 0 };
  for (const n of Object.keys(turnos)) void cola.pedir(n, h.de(n), { turno: () => turnos[n]! });
  await vuelta();
  assert.deepEqual(h.pedidos, ["a", "b"]);
  await h.contestar("a");
  assert.deepEqual(h.pedidos, ["a", "b", "c"]);
  await h.contestar("b");
  await h.contestar("c");
  assert.deepEqual(h.pedidos, ["a", "b", "c", "cerca", "mov"]);
});

test("el turno se mira al elegir: lo que entró en pantalla mientras esperaba pasa adelante", async () => {
  const h = host();
  const cola = crearColaImagenes(1);
  let enPantalla = false;
  void cola.pedir("a", h.de("a"));
  void cola.pedir("b", h.de("b"), { turno: () => TURNO.cerca });
  void cola.pedir("c", h.de("c"), { turno: () => (enPantalla ? TURNO.visible : TURNO.animacion) });
  await vuelta();
  enPantalla = true;
  await h.contestar("a");
  assert.deepEqual(h.pedidos, ["a", "c"]);
});

test("lo que salió de pantalla sin empezar no se pide; lo empezado sigue", async () => {
  const h = host();
  const cola = crearColaImagenes(1);
  const a = new AbortController();
  const b = new AbortController();
  const primera = cola.pedir("a", h.de("a"), { señal: a.signal });
  const segunda = cola.pedir("b", h.de("b"), { señal: b.signal });
  await vuelta();
  a.abort();
  b.abort();
  assert.equal(await segunda, undefined);
  assert.equal(cola.esperando(), 0);
  await h.contestar("a");
  assert.equal(await primera, "a");
  assert.deepEqual(h.pedidos, ["a"]);
});

test("la misma imagen pedida dos veces viaja una, y sigue en la cola mientras alguien la espere", async () => {
  const h = host();
  const cola = crearColaImagenes(1);
  void cola.pedir("a", h.de("a"));
  const x = new AbortController();
  const una = cola.pedir("b", h.de("b"), { señal: x.signal });
  const otra = cola.pedir("b", h.de("b"));
  x.abort();
  await vuelta();
  await h.contestar("a");
  await h.contestar("b");
  assert.equal(await una, "b");
  assert.equal(await otra, "b");
  assert.deepEqual(h.pedidos, ["a", "b"]);
});

test("un pedido colgado deja su lugar; uno que falla también", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = host();
  const cola = crearColaImagenes(1, 1000);
  const falla = cola.pedir("a", () => Promise.reject(new Error("sin red")));
  void cola.pedir("colgada", h.de("colgada"));
  void cola.pedir("c", h.de("c"));
  await assert.rejects(falla, /sin red/);
  await vuelta();
  assert.deepEqual(h.pedidos, ["colgada"]);
  t.mock.timers.tick(1000);
  await vuelta();
  assert.deepEqual(h.pedidos, ["colgada", "c"]);
});
