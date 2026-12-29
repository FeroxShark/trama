// Sondeo de `worker:vivo` (src/hilo/useWorkerVivo.ts): volver a la pestaña con un pedido en vuelo no duplica el bucle ni deja timers al desmontar.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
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

type Oyente = () => void;
const oyentesDoc = new Map<string, Set<Oyente>>();
const documento = {
  nodeType: 9,
  nodeName: "#document",
  hidden: false,
  visibilityState: "visible",
  activeElement: null,
  defaultView: globalThis,
  documentElement: {},
  addEventListener(tipo: string, fn: Oyente) {
    let s = oyentesDoc.get(tipo);
    if (!s) oyentesDoc.set(tipo, (s = new Set()));
    s.add(fn);
  },
  removeEventListener(tipo: string, fn: Oyente) {
    oyentesDoc.get(tipo)?.delete(fn);
  },
  emitir(tipo: string) {
    for (const fn of [...(oyentesDoc.get(tipo) ?? [])]) fn();
  },
};
const contenedor = () => ({
  nodeType: 1,
  nodeName: "DIV",
  tagName: "DIV",
  namespaceURI: "http://www.w3.org/1999/xhtml",
  ownerDocument: documento,
  addEventListener() {},
  removeEventListener() {},
  textContent: "",
});

const pendientes: { resolver: (v: unknown) => void }[] = [];
let llamadas = 0;
const hilos = {
  workerVivo: () => {
    llamadas++;
    return new Promise((resolver) => pendientes.push({ resolver }));
  },
};

Object.assign(globalThis, {
  window: globalThis,
  document: documento,
  HTMLIFrameElement: class {},
  location: { search: "?fixtures=0", hash: "" },
  hilos,
  addEventListener() {},
  removeEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: () => 0,
  cancelAnimationFrame() {},
});

const { createRoot } = await import("react-dom/client");
const { flushSync } = await import("react-dom");
const { createElement: h, useRef } = await import("react");
const { CADA_VIVO_MS, useWorkerVivo } = await import("../src/hilo/useWorkerVivo.ts");

const micro = async () => {
  for (let i = 0; i < 6; i++) await new Promise((ok) => setImmediate(ok));
};

test("volver la visibilidad con un pedido en vuelo no abre un segundo bucle ni deja pedidos tras desmontar", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  pendientes.length = 0;
  llamadas = 0;

  function Prueba() {
    const ref = useRef<Element | null>(null);
    useWorkerVivo(["w1"], null, true, ref);
    return null;
  }

  const root = createRoot(contenedor() as unknown as Element);
  flushSync(() => root.render(h(Prueba)));
  await micro();
  assert.equal(llamadas, 1, "arranca con un pedido");

  // Mientras el primer pedido todavía viaja, la pestaña vuelve a quedar visible.
  documento.hidden = true;
  documento.emitir("visibilitychange");
  documento.hidden = false;
  documento.emitir("visibilitychange");
  await micro();
  assert.equal(llamadas, 1, "no tiene que lanzar un segundo pedido en paralelo");

  // Resuelve el pedido pendiente y avanza un ciclo: sólo un bucle sigue sondeo.
  for (const p of pendientes.splice(0)) p.resolver({ id: "w1", t: 1, sello: "s1", paso: null });
  await micro();
  t.mock.timers.tick(CADA_VIVO_MS);
  await micro();
  assert.equal(llamadas, 2, "un solo pedido en el siguiente ciclo");

  // Al desmontar, no queda ningún timer ni pedido posterior.
  for (const p of pendientes.splice(0)) p.resolver({ id: "w1", t: 2, sello: "s2", paso: null });
  await micro();
  flushSync(() => root.unmount());
  t.mock.timers.tick(CADA_VIVO_MS * 3);
  await micro();
  assert.equal(llamadas, 2, "al desmontar no vuelve a consultar");
  assert.equal(oyentesDoc.get("visibilitychange")?.size ?? 0, 0);
});

test("esconder y volver con el reloj andando no deja muerto el seguimiento, y sigue con un solo bucle", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  pendientes.length = 0;
  llamadas = 0;
  const contestar = async () => {
    for (const p of pendientes.splice(0)) p.resolver({ id: "w1", t: 1, sello: "s1", paso: null });
    await micro();
  };
  const visible = (si: boolean) => {
    documento.hidden = !si;
    documento.emitir("visibilitychange");
  };
  function Prueba() {
    const ref = useRef<Element | null>(null);
    useWorkerVivo(["w1"], null, true, ref);
    return null;
  }
  const root = createRoot(contenedor() as unknown as Element);
  flushSync(() => root.render(h(Prueba)));
  await micro();
  await contestar();
  assert.equal(llamadas, 1);

  // El reloj vence con la ventana escondida.
  visible(false);
  t.mock.timers.tick(CADA_VIVO_MS * 3);
  await micro();
  assert.equal(llamadas, 1, "escondida no pregunta");
  visible(true);
  await micro();
  assert.equal(llamadas, 2, "al volver sigue");
  await contestar();

  // Ida y vuelta antes de que venza: tampoco se duplica.
  visible(false);
  visible(true);
  await micro();
  await contestar();
  const antes = llamadas;
  t.mock.timers.tick(CADA_VIVO_MS);
  await micro();
  assert.equal(llamadas, antes + 1, "un solo bucle");
  await contestar();
  flushSync(() => root.unmount());
  t.mock.timers.tick(CADA_VIVO_MS * 3);
  await micro();
  assert.equal(llamadas, antes + 1);
});
