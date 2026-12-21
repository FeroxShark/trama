// src/cuadro.ts con el latido de verdad (src/barra/latido.ts): el texto de un turno va en el cuadro del latido y no pide el suyo. Sin foco
// el latido da 15 pasos por segundo (67 ms) y en batería 10 (100 ms): con la espera en 50 ms, parte de los pedazos dibujaba un cuadro
// aparte (#2440). Con foco (42 ms) siempre entró. El latido corre con `mock.timers`; `performance.now` y `requestAnimationFrame` son falsos.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const f = path.join(path.dirname(fileURLToPath(ctx.parentURL)), `${spec}.ts`);
      if (existsSync(f)) return next(`${spec}.ts`, ctx);
    }
    return next(spec, ctx);
  },
});

mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1_000_000 });
mock.method(performance, "now", () => Date.now() - 1_000_000);

/** De a 1 ms: adentro de un `tick` largo el reloj ya marca el final. */
const pasar = (ms: number) => {
  for (let k = 0; k < ms; k++) mock.timers.tick(1);
};

let foco = true;
let cargando = true;
let cuadros = 0;
const alCambiarCarga: (() => void)[] = [];
const late = { style: {} as Record<string, string>, dataset: {} };
/** Como una colección viva del DOM: el latido la pide una sola vez. */
const laten: unknown[] = [];
Object.assign(globalThis, {
  location: { search: "", hash: "" },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  requestAnimationFrame: (f: () => void) => (cuadros++, setTimeout(f, 16)),
  cancelAnimationFrame: (id: never) => clearTimeout(id),
  document: {
    hidden: false,
    hasFocus: () => foco,
    documentElement: {},
    addEventListener() {},
    getElementsByClassName: (c: string) => (c === "late" ? laten : []),
  },
  window: { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (id: never) => clearTimeout(id) },
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    getBattery: async () => ({
      get charging() {
        return cargando;
      },
      addEventListener: (_: string, f: () => void) => alCambiarCarga.push(f),
    }),
  },
});

const { enElCuadro } = await import("../src/cuadro.ts");
const { latir } = await import("../src/barra/latido.ts");

/** Un turno: `pedazos` de texto, uno cada 50 ms (electron/lider.ts, PARCIAL_MS). Los cuadros propios que pidió y lo que más esperó uno (ms). */
function turno(pedazos: number) {
  cuadros = 0;
  let peor = 0;
  let sinSalir = 0;
  for (let k = 0; k < pedazos; k++) {
    const llego = Date.now();
    sinSalir++;
    enElCuadro(() => {
      sinSalir--;
      peor = Math.max(peor, Date.now() - llego);
    });
    pasar(50);
  }
  pasar(200);
  return { cuadros, peor, sinSalir };
}

for (const [caso, conFoco, enchufado, paso] of [
  ["con foco", true, true, 1000 / 24],
  ["sin foco", false, true, 1000 / 15],
  ["en batería sin foco", false, false, 1000 / 10],
] as const)
  test(`el texto que llega no pide cuadros propios mientras late algo: ${caso}`, async () => {
    foco = conFoco;
    laten.splice(0, 1, late);
    latir();
    await Promise.resolve();
    cargando = enchufado;
    alCambiarCarga.forEach((f) => f());
    pasar(200);
    const r = turno(40);
    assert.equal(r.cuadros, 0, "todos salieron con un paso del latido");
    assert.equal(r.sinSalir, 0, "ninguno quedó esperando");
    assert.ok(r.peor <= Math.ceil(paso) + 1, `como mucho espera un paso (${r.peor} ms de ${paso.toFixed(0)})`);
  });

test("sin nada que lata, el texto sale en el próximo cuadro, como siempre", () => {
  laten.length = 0;
  pasar(200);
  cuadros = 0;
  enElCuadro(() => {});
  assert.equal(cuadros, 1);
});
