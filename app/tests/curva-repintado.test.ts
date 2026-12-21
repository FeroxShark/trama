// Repintado de «Qué modelo conviene»: con `reparto:tablaNueva` se vuelve a leer y un modelo de una empresa nueva aparece en el SVG sin
// reiniciar; y los rótulos del gráfico no se pisan ni se salen, angosto o ancho.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !/\.(tsx?|json|css)$/.test(spec) && ctx.parentURL?.startsWith("file:")) {
      const base = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), path.join(base, "index.tsx")]) if (existsSync(f)) return next(pathToFileURL(f).href, ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { seguirCurva } = await import("../src/paneles/curva-carga.ts");
const { seSolapan } = await import("../src/paneles/curva-geometria.ts");
const { GraficoCurva } = await import("../src/paneles/GraficoCurva.tsx");
const { fronteraDe, puntosDe } = await import("../electron/curva-modelos.ts");
const { VISTA_CURVA } = await import("../src/datos/fixtures-curva.ts");
import type { VistaCurva } from "../electron/curva-modelos.ts";

const PLANES = { claude: "Claude Max 5x", google: "Google AI Pro", openai: "ChatGPT Plus" };
const pintar = (v: VistaCurva, ancho: number) => {
  const puntos = puntosDe(v.aa!.modelos, v.planes.datos, PLANES);
  return renderToStaticMarkup(createElement(GraficoCurva, { puntos, frontera: fronteraDe(puntos), ancho }));
};

test("con reparto:tablaNueva se vuelve a leer y un modelo inventado de una empresa nueva aparece sin reiniciar", async () => {
  let actual = VISTA_CURVA(Date.now());
  let avisar = () => {};
  let soltado = false;
  const vistas: (VistaCurva | null)[] = [];
  const dejar = seguirCurva({ curva: async () => actual, alTablaNueva: (fn) => ((avisar = fn), () => void (soltado = true)) }, (v) => vistas.push(v));
  await Promise.resolve();
  assert.ok(!pintar(vistas.at(-1)!, 700).includes("zeta-9"));
  actual = { ...actual, aa: { ...actual.aa!, modelos: [...actual.aa!.modelos, { slug: "zeta-9", name: "Zeta 9", creator: "Zeta Labs", intelligence: 70, coding: null, agentic: null, cost: 0.5 }] } };
  avisar();
  await Promise.resolve();
  const svg = pintar(vistas.at(-1)!, 700);
  assert.match(svg, /data-id="zeta-9" data-grupo="otras"/);
  assert.match(svg, /Zeta 9, Zeta Labs\./);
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

test("los rótulos no se pisan ni se salen del gráfico, angosto o ancho", () => {
  for (const ancho of [300, 420, 560, 700, 900, 1200]) {
    const svg = pintar(VISTA_CURVA(0), ancho);
    // Las mismas medidas estimadas que usa el gráfico sin canvas (12 px).
    const cajas = [...svg.matchAll(/<text data-rotulo="[^"]+" x="([\d.-]+)" y="([\d.-]+)"[^>]*>(.*?)<\/text>/g)].map(([, x, y, dentro]) => {
      const w = [...dentro!.matchAll(/<tspan class="curva-rot-(m|e)">([^<]*)<\/tspan>/g)].reduce((a, [, c, s]) => a + s!.length * 12 * (c === "m" ? 0.62 : 0.56), 0) + 2;
      return { x: Number(x) - 1, y: Number(y) - 7.5, w, h: 15 };
    });
    assert.ok(cajas.length >= 4, `${ancho}: ${cajas.length} rótulos`);
    cajas.forEach((a, i) => {
      assert.ok(a.x >= 0 && a.x + a.w <= ancho + 1 && a.y >= -1, `${ancho}: rótulo afuera`);
      for (const b of cajas.slice(i + 1)) assert.ok(!seSolapan(a, b, 0), `${ancho}: rótulos encimados`);
    });
  }
});
