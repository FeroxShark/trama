import assert from "node:assert/strict";
import { test } from "node:test";
import { depsModeloDeVerdad, modeloPrivado, puertoLoopback, type DepsModelo } from "../electron/privado-modelo.ts";

/** Dobles del modelo: los locales declarados, la carga y la sonda; `usados` anota cada llamada. */
function dobles(opciones: { declarados?: string[]; url?: string; cargar?: () => Promise<void>; estado?: number | null } = {}) {
  const usados: string[] = [];
  const d: DepsModelo = {
    declarados: () => (opciones.declarados ?? ["local-a", "local-b"]).map((id) => ({ id })),
    async asegurar(id) {
      usados.push(`asegurar:${id}`);
      await opciones.cargar?.();
      return { url: opciones.url ?? "http://127.0.0.1:8080", ctx: 8192 };
    },
    async sondear(url) {
      usados.push(`sondear:${url}`);
      return opciones.estado === undefined ? 404 : opciones.estado;
    },
  };
  return { d, usados };
}

test("sin locales declarados, o con uno que no está declarado, no hay modelo y no se carga nada", async () => {
  const sinNada = dobles({ declarados: [] });
  await assert.rejects(modeloPrivado(null, sinNada.d), { codigo: "modelo" });
  assert.deepEqual(sinNada.usados, []);
  const otro = dobles();
  await assert.rejects(modeloPrivado("no-declarado", otro.d), { codigo: "modelo" });
  assert.deepEqual(otro.usados, []);
});

test("sin local elegido usa el primero declarado; con uno elegido, ese; el esfuerzo es medium", async () => {
  const primero = dobles();
  assert.deepEqual(await modeloPrivado(null, primero.d), {
    url: "http://127.0.0.1:8080", ctx: 8192, modelo: "local-a", effort: "medium",
  });
  const elegido = dobles();
  assert.equal((await modeloPrivado("local-b", elegido.d)).modelo, "local-b");
  assert.deepEqual(elegido.usados, ["asegurar:local-b", "sondear:http://127.0.0.1:8080/slots"]);
});

test("si /slots contesta 200 (expone los prompts) el error es slots", async () => {
  await assert.rejects(modeloPrivado(null, dobles({ estado: 200 }).d), { codigo: "slots" });
});

test("/slots con otro código o sin respuesta no frena el modelo", async () => {
  for (const estado of [404, 401, 500, 503, null]) {
    const r = await modeloPrivado(null, dobles({ estado }).d);
    assert.equal(r.modelo, "local-a", String(estado));
  }
});

test("si la carga falla el error es modelo, sin el texto del fallo", async () => {
  await assert.rejects(modeloPrivado(null, dobles({ cargar: async () => { throw new Error("detalle interno"); } }).d), { codigo: "modelo" });
});

test("una url que no es http://127.0.0.1:<puerto> ni http://localhost:<puerto> es modelo, y no se sondea", async () => {
  for (const url of [
    "http://10.0.0.5:8080", "https://127.0.0.1:8080", "http://127.0.0.1", "http://127.0.0.1:8080/v1",
    "http://usuario@127.0.0.1:8080", "http://example.com:8080", "no es una url",
  ]) {
    const { d, usados } = dobles({ url });
    await assert.rejects(modeloPrivado(null, d), { codigo: "modelo" }, url);
    assert.deepEqual(usados, ["asegurar:local-a"], url);
  }
});

test("puertoLoopback: sólo el loopback con puerto", () => {
  assert.equal(puertoLoopback("http://127.0.0.1:8080"), 8080);
  assert.equal(puertoLoopback("http://localhost:9000/"), 9000);
  assert.equal(puertoLoopback("http://127.0.0.1:65536"), null);
  assert.equal(puertoLoopback("http://127.0.0.1:0"), null);
  assert.equal(puertoLoopback("http://0.0.0.0:8080"), null);
});

test("la sonda pide /slots con tope, mira sólo el código y no lee el cuerpo", async (t) => {
  let leido = 0;
  const pedidos: { url: string; signal?: AbortSignal }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, opciones: { signal?: AbortSignal }) => {
    pedidos.push({ url, signal: opciones.signal });
    // Sin highWaterMark no se lee nada hasta que alguien pida datos: `pull` cuenta cada lectura del cuerpo.
    return new Response(new ReadableStream({ pull() { leido++; } }, { highWaterMark: 0 }), { status: 200 });
  });
  assert.equal(await depsModeloDeVerdad().sondear("http://127.0.0.1:8080/slots"), 200);
  assert.equal(leido, 0);
  assert.ok(pedidos[0]!.signal instanceof AbortSignal);
  assert.equal(pedidos[0]!.url, "http://127.0.0.1:8080/slots");
});

test("la sonda con error de red devuelve null (sigue, no tira)", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("red caída"); });
  assert.equal(await depsModeloDeVerdad().sondear("http://127.0.0.1:8080/slots"), null);
});
