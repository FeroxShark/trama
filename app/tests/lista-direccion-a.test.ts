// La lista de chats en dirección A: sólo lo vivo tiene tarjeta, los workers cuelgan de su línea de árbol adentro de la tarjeta,
// los viejos van en renglones sin caja debajo de «Anteriores N», «Terminó» se distingue en verde calmo y «En cola» va en gris.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { Grupo } from "../src/barra/grupos-logica.ts";
import type { EntradaPlana } from "../src/barra/lista-plana-logica.ts";
import type { Hilo, Lider } from "../src/datos/contrato.ts";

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
    documentElement: { addEventListener: noop, removeEventListener: noop, style: { setProperty: noop, removeProperty: noop }, setAttribute: noop, removeAttribute: noop },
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
const { ListaGrupos } = await import("../src/barra/ListaGrupos.tsx");
const { calientesDe } = await import("../src/barra/calientes-logica.ts");
const { armarArbol, plegarTerminados } = await import("../src/barra/arbol.ts");
const { aRiel } = await import("../src/barra/riel-logica.ts");
cambiarIdioma("es");

const AHORA = Math.floor(Date.now() / 1000);
const MIN = 60;
const DIA = 86400;
const leer = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const lider = (id: string, nombre: string, extra: Partial<Lider> = {}): Lider => ({
  id,
  nombre,
  proyecto: "recetas",
  titulo: "Opus 5.5",
  actividad: AHORA - 120,
  creado: AHORA - 3600,
  cache_ttl_s: 3600,
  cache_vence: AHORA + 40 * MIN,
  origen: "app",
  pid: 1,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: "high",
  ...extra,
});

const worker = (id: string, jefe: string, titulo: string, extra: Partial<Hilo> = {}): Hilo => ({
  id,
  proyecto: "recetas",
  tarea: titulo,
  titulo,
  modelo: "claude-sonnet-5-5",
  effort: "high",
  origen: "jefe",
  jefe: "Buscador",
  jefe_id: jefe,
  sigue_de: null,
  estado: "trabajando",
  en_cola: false,
  inicio: AHORA - 20 * MIN,
  duracion_s: null,
  puesto: "1",
  rama: null,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: null,
  archivado: false,
  leer: false,
  cache_ttl_s: null,
  cache_vence: null,
  cache_frio: null,
  cache_modelo: null,
  ...extra,
});

test("ListaGrupos: muestra tarjeta viva con árbol de workers, «Anteriores N» y «Terminó» con tilde y palabra", () => {
  const lCorre = lider("c1", "Buscador por ingrediente", { ocupado: true });
  const lListo = lider("c2", "Lista del súper", { espera: { motivo: "listo", desde: (AHORA - 5 * MIN) * 1000 } });
  const ws = [
    { h: worker("w1", "c1", "Ordenar ingredientes", { modelo: "gemini-4-neon-xhigh", effort: "xhigh" }), estado: "trabajando" as const },
    { h: worker("w2", "c1", "Fotos de cada receta", { en_cola: true, cola_motivo: "tope global: 5 de 5", modelo: "codex:gpt-6.2-sol", effort: "high" }), estado: "trabajando" as const },
    { h: worker("w3", "c1", "Probar en el celular", { estado: "listo", duracion_s: 10 * MIN, resultado: "Pasó las 12 pruebas." }), estado: "listo" as const },
  ];
  const fria = (id: string, nombre: string, hace: number): EntradaPlana => ({
    clave: `lider:${id}`,
    proyecto: "recetas",
    reciente: AHORA - hace,
    nombre,
    rama: { clave: `lider:${id}`, tipo: "lider", lider: lider(id, nombre, { actividad: AHORA - hace, cache_vence: null }), vivas: [], viejas: [] },
  });
  const g: Grupo = {
    proyecto: "recetas",
    calientes: [
      { lider: lCorre, proyecto: "recetas", estado: "corre", vence: null, workers: ws },
      { lider: lListo, proyecto: "recetas", estado: "listo", vence: null, workers: [] },
    ],
    sueltos: [],
    frias: [fria("v1", "Recetas de la abuela", 28 * 3600), fria("v2", "Compras para imprimir", 3 * DIA)],
    otros: 2,
    noTerminados: 4,
  };
  const html = renderToStaticMarkup(
    h(ListaGrupos, {
      vivos: [g],
      demas: [],
      nombreDe: (p: string) => p,
      abierto: () => true,
      fijo: false,
      alAlternar: noop,
      activa: "lider:c1",
      cursor: null,
      calPlegados: new Set<string>(),
      alPlegarCaliente: noop,
      plegados: () => false,
      alPlegar: noop,
      alAbrirLider: noop,
      alAbrirWorker: noop,
      resueltos: new Set<string>(),
      integrar: new Set<string>(),
      nuevo: () => false,
      acciones: () => null,
      accionesSuelta: () => null,
      otros: () => h("span", { className: "arch-marca" }, "Archivados (2)"),
      arrastra: false,
      alNueva: noop,
    }),
  );
  assert.match(html, /class="cal-wlista" data-arbol=""/);
  assert.match(html, /3 workers · 1 corriendo/);
  assert.match(html, /class="dw dw-a"/);
  assert.match(html, /Espera lugar/);
  assert.match(html, /Pasó las 12 pruebas/);
  assert.match(html, /class="gl-anteriores"/);
  assert.match(html, /class="gl-corte"[^>]*><span>Anteriores<\/span><span class="gl-corte-n">2<\/span>/);
  assert.match(html, /class="gl-resto"/);
  assert.match(html, /class="lch-marca gl-glifo" data-estado="listo"[^>]*>.*lucide-check/);
  assert.match(html, /class="cal-est" data-estado="listo">Terminó</);
});

test("calientesDe conserva los que terminaron hace menos de cinco minutos y deja afuera los de antes, aunque sean de la tanda", () => {
  const l = lider("c1", "Buscador", { ocupado: true });
  const wCorre = worker("w1", "c1", "Corre", { inicio: AHORA - 30 * MIN });
  const wCola = worker("w2", "c1", "Cola", { en_cola: true, inicio: AHORA - 4 * MIN });
  const wHecho = worker("w3", "c1", "Recién terminado", { estado: "listo", inicio: AHORA - 13 * MIN, duracion_s: 10 * MIN });
  const wTanda = worker("w5", "c1", "Terminado hace rato, de la tanda", { estado: "listo", inicio: AHORA - 22 * MIN, duracion_s: 10 * MIN });
  const wViejo = worker("w4", "c1", "De ayer", { estado: "listo", inicio: AHORA - DIA, duracion_s: 5 * MIN });
  const arbol = aRiel(plegarTerminados(armarArbol([wCorre, wCola, wHecho, wTanda, wViejo], { lideres: [l], ahora: AHORA })));
  const cals = calientesDe(arbol.carpetas, AHORA);
  assert.deepEqual(cals[0]!.workers.map((it) => it.h.id).sort(), ["w1", "w2", "w3"]);
});

test("«En cola» va en gris (no en ámbar) y «Terminó» lleva el tono --ok", () => {
  const dw = leer("../src/barra/detalle-worker.css");
  const cal = leer("../src/barra/calientes-islas.css");
  const riel = leer("../src/barra/riel-estilos.css");
  const gl = leer("../src/barra/lista-grupos.css");
  assert.doesNotMatch(dw, /\[data-tipo="cola"\][^}]*var\(--(?:aviso|decision)/);
  assert.doesNotMatch(cal, /\[data-tipo="cola"\][^}]*var\(--(?:aviso|decision)/);
  assert.doesNotMatch(riel, /\[data-tipo="cola"\][^}]*var\(--(?:aviso|decision)/);
  assert.match(cal, /\.cal-est\[data-estado="listo"\] \{[^}]*var\(--ok\)/);
  assert.match(gl, /\.gl-glifo\[data-estado="listo"\] \{[^}]*var\(--ok\)/);
});

test("en el celular con fondo de imagen, lo viejo sin caja no resetea sus textos a gris apagado", () => {
  const fondo = leer("../src/fondo-celular.css");
  const inicio = fondo.indexOf(".cal-isla,");
  assert.ok(inicio > 0);
  const bloque = fondo.slice(fondo.lastIndexOf(":root[data-fondo]", inicio), fondo.indexOf("{", inicio));
  assert.ok(bloque.includes(".cal-isla"));
  assert.ok(!bloque.includes(".lp-lista"), ".lp-lista ya no tiene caja: tiene que heredar --texto-2 sobre el fondo");
  assert.ok(!bloque.includes(".gl-otros"), ".gl-otros plegado ya no tiene caja: tiene que heredar --texto-2 sobre el fondo");
});
