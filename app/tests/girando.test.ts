// Anillo girando (`src/ui/Girando.tsx`): pista entera y tenue + arco con `gira-arco`, sin animaciones CSS infinitas,
// anillo completo con movimiento reducido o `activo={false}`, y uso en Calientes, DetalleWorker, PildoraTrabajando y PanelMision.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { Estado, Hilo, Lider } from "../src/datos/contrato.ts";
import type { Caliente, Suelto } from "../src/barra/calientes-logica.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("src")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(new RegExp("\\\\", "g"), "/").replace(new RegExp("^(?!\\.)"), "./"), ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (/\.(png|svg|jpg|webp|woff2?)$/.test(url)) return { format: "module", source: "export default '';", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

const noop = () => {};
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: noop,
  removeEventListener: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  location: { search: "", hash: "" },
  document: {
    documentElement: { addEventListener: noop, removeEventListener: noop, toggleAttribute: noop },
    addEventListener: noop,
    removeEventListener: noop,
    getElementsByClassName: () => [],
    hidden: false,
    visibilityState: "visible",
  },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { Girando } = await import("../src/ui/Girando.tsx");
const { Calientes } = await import("../src/barra/Calientes.tsx");
const { DetalleWorker } = await import("../src/barra/DetalleWorker.tsx");
const { PildoraTrabajando } = await import("../src/hilo/PildoraTrabajando.tsx");
const { IndicadorMision, PanelMision } = await import("../src/paneles/PanelMision.tsx");
cambiarIdioma("es");

const AHORA = 2_000_000_000;

const hilo = (estado: Estado, extra: Partial<Hilo> = {}): Hilo =>
  ({
    id: `w-${estado}`,
    proyecto: "atlas",
    tarea: "Probar anillo",
    estado,
    modelo: "claude-sonnet-5-5",
    effort: "medium",
    origen: "jefe",
    jefe: null,
    jefe_id: "l1",
    sigue_de: null,
    en_cola: false,
    inicio: AHORA - 120,
    duracion_s: estado === "trabajando" ? null : 60,
    puesto: "1",
    rama: null,
    commits: 0,
    decision: null,
    decision_nada: null,
    resultado: null,
    archivado: null,
    leer: false,
    cache_ttl_s: null,
    cache_vence: null,
    cache_frio: null,
    cache_modelo: null,
    ...extra,
  }) as Hilo;

const lider = (extra: Partial<Lider> = {}): Lider =>
  ({
    id: "l1",
    nombre: "Líder",
    proyecto: "atlas",
    titulo: "",
    actividad: AHORA - 60,
    creado: AHORA - 600,
    cache_ttl_s: 3600,
    cache_vence: AHORA + 1800,
    origen: "app",
    pid: 123,
    vivo: true,
    ocupado: false,
    modelo: "claude-opus-5-5",
    effort: "high",
    ...extra,
  }) as Lider;

test("Girando: pista tenue + arco; gira el <svg> entero en el compositor; quieto es anillo completo; CSS respeta movimiento reducido sin keyframes", () => {
  const vivo = renderToStaticMarkup(h(Girando, { size: 14, strokeWidth: 2, className: "extra" }));
  assert.match(vivo, /<svg class="ui-girando extra gira-arco" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">/);
  assert.doesNotMatch(vivo, /<path[^>]*gira-arco/, "gira el <svg> raíz para que Chromium lo componga sin layout SVG");
  assert.match(vivo, /<circle class="ui-girando-pista" cx="12" cy="12" r="9"><\/circle>/);
  assert.match(vivo, /<path class="ui-girando-arco" d="M12 3a9 9 0 0 1 9 9"><\/path>/);

  const quieto = renderToStaticMarkup(h(Girando, { size: 14, activo: false }));
  assert.doesNotMatch(quieto, /gira-arco|ui-girando-pista|<path/);
  assert.match(quieto, /<circle cx="12" cy="12" r="9"><\/circle>/);

  const css = readFileSync(new URL("../src/ui/girando-estilos.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /@keyframes|animation\s*:/);
  assert.match(css, /transform-origin:\s*50% 50%/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.ui-girando-pista\s*\{\s*opacity:\s*1;[\s\S]*\.ui-girando-arco\s*\{\s*display:\s*none;/);

  const tsx = readFileSync(new URL("../src/ui/Girando.tsx", import.meta.url), "utf8");
  assert.match(tsx, /if \(activo\) latir\(\)/);
});

test("Calientes: gira sólo en estado «corre» (y nunca en espera, tibia ni en cola) conservando la palabra", () => {
  const pinta = (items: Caliente[], sueltos: Suelto[] = [], liderAbierto: string | null = null, workerAbierto: string | null = null) =>
    renderToStaticMarkup(
      h(Calientes, {
        items,
        sueltos,
        nombreDe: (p) => p,
        liderAbierto,
        workerAbierto,
        cursor: null,
        plegados: new Set(),
        alPlegar: noop,
        alAbrirLider: noop,
        alAbrirWorker: noop,
      }),
    );

  const corre = pinta([{ lider: lider({ ocupado: true }), proyecto: "atlas", estado: "corre", vence: null, workers: [] }]);
  assert.match(corre, /class="ui-girando gira-arco"/);
  assert.match(corre, />Corriendo</);

  const espera = pinta([{ lider: lider(), proyecto: "atlas", estado: "espera", vence: null, workers: [] }]);
  assert.doesNotMatch(espera, /gira-arco/);

  const tibia = pinta([{ lider: lider(), proyecto: "atlas", estado: "tibia", vence: AHORA + 1800, workers: [] }]);
  assert.doesNotMatch(tibia, /gira-arco/);
  assert.match(tibia, /Tibio.*class="cal-r2".*class="cal-queda"/s);

  const largo = "Revisar todas las operaciones pendientes de cobro";
  const abierto = pinta([{ lider: lider({ nombre: largo }), proyecto: "atlas", estado: "espera", vence: null, workers: [] }], [], "l1");
  assert.match(abierto, /data-lider="l1" aria-current="true"/);
  assert.ok(abierto.includes(`title="${largo}"`));
  assert.match(abierto, /Necesita tu respuesta/);
  assert.doesNotMatch(abierto, /marca-abierto|Abierto/);

  const remoto = hilo("trabajando", { id: "pc:w", maquina: "pc", jefe_maquina: "laptop" });
  const suelto = hilo("trabajando", { id: "ssh", jefe_id: "" });
  const grupo = pinta(
    [{ lider: lider(), proyecto: "atlas", estado: "corre", vence: null, workers: [{ h: remoto, estado: "trabajando" }] }],
    [{ item: { h: suelto, estado: "trabajando" }, proyecto: "atlas", estado: "corre" }],
    null, "pc:w",
  );
  assert.match(grupo, /data-fila="pc:w".*aria-current="true"/s);
  assert.doesNotMatch(grupo, /marca-abierto|Abierto/);
  assert.equal(grupo.match(/class="cal-isla/g)?.length, 1);
  assert.match(grupo, /data-lider="l1".*data-fila="pc:w".*Workers sin líder.*data-fila="ssh"/s);
  assert.equal(grupo.match(/class="wbtn cal-wbtn"/g)?.length, 2);

  const sinLider = pinta([], [{ item: { h: hilo("decision", { id: "solo" }), estado: "decision" }, proyecto: "atlas", estado: "espera" }], null, "solo");
  assert.match(sinLider, /Workers sin líder.*data-activa="".*aria-current="true".*cal-r1.*Te necesita.*dw-datos.*cal-proy.*atlas/s);
  assert.doesNotMatch(sinLider, /marca-abierto|Abierto/);

  const cola = pinta([], [{ item: { h: hilo("trabajando", { en_cola: true }), estado: "trabajando" }, proyecto: "atlas", estado: "corre" }]);
  assert.doesNotMatch(cola, /gira-arco/);
});

test("DetalleWorker: gira sólo con tipo «trab» (corriendo de verdad), no en cola, trabado ni terminado", () => {
  const trab = renderToStaticMarkup(h(DetalleWorker, { h: hilo("trabajando"), estado: "trabajando" }));
  assert.match(trab, /class="ui-girando gira-arco"/);
  assert.match(trab, />Trabajando</);

  for (const [x, est] of [
    [hilo("trabajando", { en_cola: true }), "trabajando"],
    [hilo("colgado"), "colgado"],
    [hilo("decision"), "decision"],
    [hilo("murio"), "murio"],
    [hilo("listo"), "listo"],
  ] as const) {
    assert.doesNotMatch(renderToStaticMarkup(h(DetalleWorker, { h: x, estado: est })), /gira-arco/, `${est} en_cola=${x.en_cola}`);
  }
});

test("PildoraTrabajando: gira con clase cab-ico cuando el líder trabaja", () => {
  const html = renderToStaticMarkup(h(PildoraTrabajando, { l: lider({ origen: "terminal", ocupado: true }) }));
  assert.match(html, /class="ui-girando cab-ico gira-arco"/);
  assert.match(html, /class="ui-girando-arco"/);
  assert.match(html, />Trabajando</);
});

test("PanelMision e IndicadorMision: giran sólo cuando hay trabajo vivo, no si sólo hay en cola o reposo", () => {
  const wVivo = hilo("trabajando", { id: "w1", jefe_id: "l1" });
  const wCola = hilo("trabajando", { id: "w2", jefe_id: "l1", en_cola: true });

  const indVivo = renderToStaticMarkup(h(IndicadorMision, { lider: lider({ ocupado: false }), hilos: [wVivo], slugs: {} }));
  assert.match(indVivo, /class="ui-girando gira-arco"/);
  const indLider = renderToStaticMarkup(h(IndicadorMision, { lider: lider({ ocupado: true }), hilos: [], slugs: {} }));
  assert.match(indLider, /class="ui-girando gira-arco"/);
  const indSoloCola = renderToStaticMarkup(h(IndicadorMision, { lider: lider({ ocupado: false }), hilos: [wCola], slugs: {} }));
  assert.doesNotMatch(indSoloCola, /gira-arco/, "sólo en cola: muestra el número con anillo quieto, no gira");

  const panelCon = (l: Lider, hilos: Hilo[]) =>
    renderToStaticMarkup(h(PanelMision, { lider: l, workers: hilos, hilos, carpeta: "atlas", slugs: {}, alCerrar: noop, alAbrirHilo: noop }));

  const htmlVivo = panelCon(lider({ ocupado: true }), [wVivo]);
  assert.match(htmlVivo, /class="ui-girando ms-franja-icono ico-renglon gira-arco"/, "la franja en trabajando gira");
  assert.match(htmlVivo, /<li class="ms-res-worker" data-s="trabajando">[\s\S]*?ui-girando gira-arco/, "el renglón del worker vivo gira");

  const htmlSoloCola = panelCon(lider({ ocupado: false }), [wCola]);
  const renglonCola = htmlSoloCola.match(/<li class="ms-res-worker"[\s\S]*?<\/li>/)?.[0] ?? "";
  assert.ok(renglonCola.includes('data-s="cola"'), "existe el renglón del worker en cola");
  assert.match(htmlSoloCola, />ninguno corriendo<|>none running</);
  assert.doesNotMatch(renglonCola, /gira-arco/, "en cola no gira");

  const htmlTermino = panelCon(lider({ ocupado: false }), []);
  assert.doesNotMatch(htmlTermino, /gira-arco/, "en terminó / reposo no gira nada");
});
