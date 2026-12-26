// Las partes de la interfaz que se bajan al abrirse (src/perezoso.ts): reintento, una sola recarga y el cartel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { SinConexion, traer, type Entorno } from "../src/perezoso.ts";

const corte = () => new TypeError("Failed to fetch dynamically imported module: https://pc/assets/Vista-x.js");

/** Un navegador de mentira: lo guardado sobrevive a la «recarga», que sólo se cuenta. */
function navegador(o: Partial<Entorno> = {}) {
  const guardado = new Map<string, string>();
  const n = { esperas: [] as number[], recargas: 0, guardado };
  const e: Entorno = {
    ventana: false,
    dormir: async (ms) => void n.esperas.push(ms),
    almacen: { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => void guardado.set(k, v), removeItem: (k) => void guardado.delete(k) },
    recargar: () => void n.recargas++,
    contesta: async () => true,
    ...o,
  };
  return { n, e };
}

/** Falla las primeras `veces`. */
function parte(veces: number, error: () => Error = corte) {
  const p = { pedidos: 0, cargar: async () => (++p.pedidos <= veces ? Promise.reject(error()) : "lista") };
  return p;
}

/** La promesa que queda esperando a que la página se vaya: no resuelve ni rechaza. */
const colgada = (p: Promise<unknown>) => Promise.race([p.then(() => false, () => false), new Promise<boolean>((ok) => setImmediate(() => ok(true)))]);

test("un corte se reintenta solo, sin recargar", async () => {
  const { n, e } = navegador();
  const p = parte(2);
  assert.equal(await traer("Vista", p.cargar, e), "lista");
  assert.equal(p.pedidos, 3);
  assert.equal(n.esperas.length, 2);
  assert.equal(n.recargas, 0);
});

test("si sigue sin bajar recarga una sola vez; después tira SinConexion, sin bucle", async () => {
  const { n, e } = navegador();
  assert.ok(await colgada(traer("Vista", parte(99).cargar, e)));
  assert.equal(n.recargas, 1);
  // La página nueva: otra parte sí baja, y eso no vuelve a habilitar la recarga de la que falla.
  assert.equal(await traer("Panel", parte(0).cargar, e), "lista");
  await assert.rejects(traer("Vista", parte(99).cargar, e), SinConexion);
  assert.equal(n.recargas, 1);
  // Cuando por fin baja, la marca se limpia.
  assert.equal(await traer("Vista", parte(0).cargar, e), "lista");
  assert.equal(n.guardado.size, 0);
});

test("con la PC sin contestar no recarga (quedaría la página de error del navegador) ni gasta la recarga", async () => {
  const { n, e } = navegador({ contesta: async () => false });
  await assert.rejects(traer("Vista", parte(99).cargar, e), SinConexion);
  assert.equal(n.recargas, 0);
  assert.equal(n.guardado.size, 0);
});

test("sin dónde anotar la recarga, no recarga nunca", async () => {
  for (const almacen of [null, { getItem: () => null, setItem: () => { throw new Error("lleno"); }, removeItem: () => {} }]) {
    const { n, e } = navegador({ almacen });
    await assert.rejects(traer("Vista", parte(99).cargar, e), SinConexion);
    assert.equal(n.recargas, 0);
  }
});

test("un CSS que no bajó va derecho a recargar: reintentar el import lo daría por puesto", async () => {
  const { n, e } = navegador();
  const p = parte(99, () => new Error("Unable to preload CSS for /assets/Vista-x.css"));
  assert.ok(await colgada(traer("Vista", p.cargar, e)));
  assert.equal(p.pedidos, 1);
  assert.equal(n.recargas, 1);
});

test("un error del código de la parte sale tal cual, y en la ventana de escritorio no cambia nada", async () => {
  const { n, e } = navegador();
  const p = parte(99, () => new ReferenceError("x is not defined"));
  await assert.rejects(traer("Vista", p.cargar, e), ReferenceError);
  assert.equal(p.pedidos, 1);
  const v = navegador({ ventana: true });
  const q = parte(99);
  await assert.rejects(traer("Vista", q.cargar, v.e), TypeError);
  assert.equal(q.pedidos, 1);
  assert.equal(n.recargas + v.n.recargas, 0);
});

test("todo `lazy` de la interfaz pasa por `traer`", () => {
  const src = path.join(import.meta.dirname, "..", "src");
  const sueltos = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f))
    .flatMap((f) => readFileSync(path.join(src, f), "utf8").split("\n").filter((l) => /\blazy\(/.test(l) && !/\blazy\(\(\) => traer\(/.test(l)).map((l) => `${f}: ${l.trim()}`));
  assert.deepEqual(sueltos, []);
});
