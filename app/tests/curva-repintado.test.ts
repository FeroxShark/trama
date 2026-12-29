// Carga del gráfico de modelos: con `reparto:tablaNueva` se vuelve a leer y un modelo de una empresa nueva aparece sin reiniciar.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !/\.(tsx?|json|css)$/.test(spec) && ctx.parentURL?.startsWith("file:")) {
      const f = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec) + ".ts";
      if (existsSync(f)) return next(pathToFileURL(f).href, ctx);
    }
    return next(spec, ctx);
  },
});

const { seguirCurva } = await import("../src/paneles/curva-carga.ts");
const { puntosDe } = await import("../electron/curva-modelos.ts");
const { VISTA_CURVA } = await import("../src/datos/fixtures-curva.ts");
import type { VistaCurva } from "../electron/curva-modelos.ts";

const PLANES = { claude: "Claude Max 5x", google: "Google AI Pro", openai: "ChatGPT Plus" };
const ids = (v: VistaCurva) => puntosDe(v.aa!.modelos, v.planes.datos, PLANES).map((p) => `${p.id} ${p.grupo}`);

test("con reparto:tablaNueva se vuelve a leer y un modelo inventado de una empresa nueva aparece sin reiniciar", async () => {
  let actual = VISTA_CURVA(Date.now());
  let avisar = () => {};
  let soltado = false;
  const vistas: (VistaCurva | null)[] = [];
  const dejar = seguirCurva({ curva: async () => actual, alTablaNueva: (fn) => ((avisar = fn), () => void (soltado = true)) }, (v) => vistas.push(v));
  await Promise.resolve();
  assert.ok(!ids(vistas.at(-1)!).includes("zeta-9 otras"));
  actual = { ...actual, aa: { ...actual.aa!, modelos: [...actual.aa!.modelos, { slug: "zeta-9", name: "Zeta 9", creator: "Zeta Labs", intelligence: 70, coding: null, agentic: null, cost: 0.5 }] } };
  avisar();
  await Promise.resolve();
  assert.ok(ids(vistas.at(-1)!).includes("zeta-9 otras"));
  dejar();
  assert.ok(soltado);
});

test("un fallo al releer deja lo que se veía; sin nada, null", async () => {
  let falla = false;
  let avisar = () => {};
  const vistas: (VistaCurva | null)[] = [];
  seguirCurva({ curva: async () => (falla ? Promise.reject(new Error("x")) : VISTA_CURVA(0)), alTablaNueva: (fn) => ((avisar = fn), () => {}) }, (v) => vistas.push(v));
  await new Promise((r) => setImmediate(r));
  falla = true;
  avisar();
  await new Promise((r) => setImmediate(r));
  assert.equal(vistas.length, 1);
  seguirCurva({ curva: () => Promise.reject(new Error("x")), alTablaNueva: () => () => {} }, (v) => vistas.push(v));
  await new Promise((r) => setImmediate(r));
  assert.equal(vistas.at(-1), null);
});

