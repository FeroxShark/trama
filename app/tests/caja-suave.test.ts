// La caja que crece se desliza desde donde estaba (src/hilo/caja-suave.ts): con la caja abajo, todo lo que creció; al medio, la mitad.
// Acá va la cuenta, con un bloque de mentira; dónde se dibuja en cada cuadro lo mira scripts/prueba-caja-crece.mjs.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const react = createRequire(import.meta.url)("react");
react.useEffect = (fn: () => unknown) => void fn();
let quieto = false;
let avisar = () => {};
Object.assign(globalThis, {
  matchMedia: () => ({ matches: quieto }),
  ResizeObserver: class {
    constructor(fn: () => void) {
      avisar = fn;
    }
    observe() {}
    disconnect() {}
  },
});
const { useCajaSuave } = await import("../src/hilo/caja-suave.ts");

function armar(medio: boolean) {
  const caja = { offsetHeight: 100 };
  const estado = { medio };
  const desde: string[] = [];
  const zona = { get nextElementSibling() { return estado.medio ? { matches: (s: string) => s === ".caja-bajo" } : null; } };
  const bloque = { querySelector: () => caja, closest: () => zona, animate: (k: { transform: string }[]) => void desde.push(k[0].transform) };
  useCajaSuave({ current: bloque as unknown as HTMLElement }, "a");
  return { estado, desde, crecer: (px: number) => ((caja.offsetHeight += px), avisar()) };
}

test("abajo se desliza todo lo que creció; al medio, la mitad", () => {
  for (const [medio, sube, baja] of [[false, 62, -62], [true, 31, -31]] as const) {
    const c = armar(medio);
    c.crecer(62);
    c.crecer(-62);
    assert.deepEqual(c.desde, [`translateY(${sube}px)`, `translateY(${baja}px)`]);
  }
});

test("al bajar del medio con el primer mensaje no se suma otro viaje, y después sigue como abajo", () => {
  const c = armar(true);
  c.estado.medio = false;
  c.crecer(-62);
  assert.deepEqual(c.desde, []);
  c.crecer(62);
  assert.deepEqual(c.desde, ["translateY(62px)"]);
});

test("con movimiento reducido no se anima", () => {
  quieto = true;
  const c = armar(true);
  c.crecer(62);
  quieto = false;
  assert.deepEqual(c.desde, []);
});
