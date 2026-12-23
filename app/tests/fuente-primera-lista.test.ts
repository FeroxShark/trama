// La primera lista de hilos por la red (src/datos/fuente.ts): mientras viene en camino, una diferencia la espera en vez de bajar
// otra entera; pero si ese pedido quedó colgado (el celular cambió de red), la lista aparece igual.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
});

type Envio = { n: number; datos?: unknown; dif?: unknown };
const lista = (n: number, ...ids: string[]): Envio => ({ n, datos: { version: 1, hilos: ids.map((id) => ({ id, proyecto: "atlas", tarea: `T ${id}`, estado: "listo" })) } });
const dif = (n: number): Envio => ({ n, dif: { base: n - 1, total: 1, agregados: [], cambiados: [], quitados: [] } });
let oyente: (l: Envio) => void = () => {};
/** Los `hilos:leer` que salieron: cada uno se contesta a mano (o nunca). */
let lecturas: ((l: Envio) => void)[] = [];
let completas = 0;
Object.assign(globalThis, {
  location: { search: "?fixtures=0" },
  window: {
    hilos: {
      hilos: {
        leer: () => new Promise<Envio>((ok) => lecturas.push(ok)),
        completa: async () => (completas++, lista(7, "a", "b")),
        guardados: async () => null,
        alCambiar: (fn: (l: Envio) => void) => ((oyente = fn), () => {}),
        alEvento: () => () => {},
      },
    },
  },
});
/** Deja correr las promesas pendientes (los relojes están a mano). */
const asentar = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
let copia = 0;
/** La fuente recién abierta: sin ninguna lista. */
async function abrir() {
  lecturas = [];
  completas = 0;
  const { fuente } = (await import(`../src/datos/fuente.ts?copia=${++copia}`)) as typeof import("../src/datos/fuente.ts");
  let avisos = 0;
  fuente.alCambiarHilos(() => avisos++);
  return { fuente, avisos: () => avisos };
}
const ids = (r: { hilos: { id: string }[] }) => r.hilos.map((h) => h.id);

test("primera lista: el pedido no contesta nunca; a los 3 s de un aviso se pide aparte y aparece", async (t) => {
  const { fuente, avisos } = await abrir();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  void fuente.hilos();
  oyente(dif(7));
  t.mock.timers.tick(2999);
  await asentar();
  assert.equal(completas, 0, "todavía la espera");
  t.mock.timers.tick(1);
  await asentar();
  assert.equal(completas, 1);
  assert.equal(avisos(), 1, "avisa que hay lista");
  assert.deepEqual(ids(await fuente.hilos()), ["a", "b"]);
  // La colgada contesta tarde, con algo más viejo: no pisa nada.
  lecturas[0](lista(6, "vieja"));
  await asentar();
  assert.deepEqual(ids(await fuente.hilos()), ["a", "b"]);
});

test("primera lista: un reintento hace su propio pedido, no se cuelga del que no contesta", async () => {
  const { fuente } = await abrir();
  void fuente.hilos();
  const otra = fuente.hilos();
  assert.equal(lecturas.length, 2);
  lecturas[1](lista(3, "a"));
  assert.deepEqual(ids(await otra), ["a"]);
});

test("primera lista: si llega a tiempo, el aviso de esa misma lectura no baja otra entera", async (t) => {
  const { fuente, avisos } = await abrir();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const primera = fuente.hilos();
  oyente(dif(7));
  t.mock.timers.tick(1000);
  lecturas[0](lista(7, "a"));
  assert.deepEqual(ids(await primera), ["a"]);
  t.mock.timers.tick(10_000);
  await asentar();
  assert.deepEqual([completas, avisos()], [0, 0]);
});
