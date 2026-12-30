// El menú de un proyecto quieto de «Demás proyectos» (src/barra/MenuProyecto.tsx): qué chats lista y en qué orden, cuándo se cierra,
// dónde se abre, y que en el celular tocar la fila siga haciendo lo de siempre.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { Grupo } from "../src/barra/grupos-logica.ts";
import type { EntradaPlana } from "../src/barra/lista-plana-logica.ts";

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
let celular = false;
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: noop,
  removeEventListener: noop,
  matchMedia: (q: string) => ({
    get matches() {
      return celular && q.includes("35rem");
    },
    addEventListener: noop,
    removeEventListener: noop,
  }),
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
const { alTocarProyecto, chatsDelMenu, pintorDias, teclaMenu, TOPE_CHATS, ubicarMenu } = await import("../src/barra/MenuProyecto.tsx");
const { ListaGrupos } = await import("../src/barra/ListaGrupos.tsx");
cambiarIdioma("es");

const DIA = 86400;
const AHORA = Math.floor(Date.now() / 1000);

const chat = (id: string, hace: number, extra: Record<string, unknown> = {}): EntradaPlana => ({
  clave: `lider:${id}`,
  proyecto: "mosaico",
  reciente: AHORA - hace,
  nombre: id,
  rama: { clave: `lider:${id}`, lider: { id, nombre: id, modelo: "claude-opus-5-5", effort: "high", actividad: AHORA - hace, ...extra }, vivas: [], viejas: [] } as unknown as EntradaPlana["rama"],
});
const NADA = { integrar: new Set<string>() };

test("los chats van del más nuevo al más viejo aunque la lista esté ordenada a mano", () => {
  const chats = chatsDelMenu([chat("viejo", 8 * DIA), chat("nuevo", 60), chat("medio", DIA)], NADA);
  assert.deepEqual(chats.map((c) => c.titulo), ["nuevo", "medio", "viejo"]);
});

test("entran seis: los seis más nuevos", () => {
  const frias = Array.from({ length: 9 }, (_, i) => chat(`c${i}`, (9 - i) * DIA));
  const chats = chatsDelMenu(frias, NADA);
  assert.equal(TOPE_CHATS, 6);
  assert.deepEqual(chats.map((c) => c.titulo), ["c8", "c7", "c6", "c5", "c4", "c3"]);
});

test("el chat que espera lo dice", () => {
  assert.equal(chatsDelMenu([chat("a", 60, { pide: true })], NADA)[0]!.senal, "espera");
  assert.equal(chatsDelMenu([chat("a", 60)], NADA)[0]!.senal, null);
});

test("cuánto hace: días con la palabra y, pasado el mes, la fecha", () => {
  assert.equal(pintorDias(AHORA - 6 * DIA)(AHORA).texto, "hace 6 días");
  assert.equal(pintorDias(AHORA - 12 * DIA)(AHORA).texto, "hace 12 días");
  assert.doesNotMatch(pintorDias(AHORA - 40 * DIA)(AHORA).texto, /hace/);
});

test("cierre: Escape, Tab y la flecha que vuelve a la barra; las demás flechas recorren", () => {
  assert.deepEqual(teclaMenu("Escape", "der", 1, 5), { cerrar: true });
  assert.deepEqual(teclaMenu("Tab", "der", 1, 5), { cerrar: true });
  assert.deepEqual(teclaMenu("ArrowLeft", "der", 1, 5), { cerrar: true });
  assert.deepEqual(teclaMenu("ArrowRight", "izq", 1, 5), { cerrar: true });
  assert.equal(teclaMenu("ArrowRight", "der", 1, 5), null);
  assert.deepEqual(teclaMenu("ArrowDown", "der", 4, 5), { ir: 0 });
  assert.deepEqual(teclaMenu("ArrowUp", "der", 0, 5), { ir: 4 });
  assert.deepEqual(teclaMenu("End", "der", 0, 5), { ir: 4 });
  // Enter es del botón con foco: abre el chat.
  assert.equal(teclaMenu("Enter", "der", 1, 5), null);
});

test("se abre al costado de la barra, del lado de adentro, y no se sale de la pantalla", () => {
  const menu = { ancho: 304, alto: 400, cabecera: 56 };
  const ventana = { ancho: 1900, alto: 1000 };
  const izq = ubicarMenu({ left: 16, right: 386, width: 370, top: 0 }, { top: 420 }, menu, ventana);
  assert.deepEqual([izq.lado, izq.left, izq.top, izq.velo.left], ["der", 396, 364, 386]);
  const der = ubicarMenu({ left: 1500, right: 1884, width: 384, top: 0 }, { top: 980 }, menu, ventana);
  assert.deepEqual([der.lado, der.left, der.top, der.velo.right], ["izq", 1186, 592, 400]);
});

test("el menú es sólo para un proyecto quieto y plegado en la computadora", () => {
  const quieto = { vivo: false, angosto: false, pliega: true, abierto: false };
  assert.equal(alTocarProyecto(quieto), "menu");
  assert.equal(alTocarProyecto({ ...quieto, angosto: true }), "plegar");
  assert.equal(alTocarProyecto({ ...quieto, vivo: true }), "plegar");
  assert.equal(alTocarProyecto({ ...quieto, abierto: true }), "plegar");
  assert.equal(alTocarProyecto({ ...quieto, pliega: false }), null);
});

const dibujar = () => {
  const g: Grupo = { proyecto: "mosaico", calientes: [], sueltos: [], frias: [chat("uno", DIA)], otros: 0 };
  return renderToStaticMarkup(
    h(ListaGrupos, {
      vivos: [],
      demas: [g],
      demasAbierto: true,
      alAlternarDemas: noop,
      conFijados: false,
      nombreDe: (p: string) => p,
      abierto: () => false,
      fijo: false,
      alAlternar: noop,
      activa: null,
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
      otros: () => null,
      arrastra: false,
      alNueva: noop,
    }),
  );
};

test("la fila avisa al lector de pantalla que abre un menú; en el celular queda como hoy", () => {
  celular = false;
  assert.match(dibujar(), /aria-expanded="false" aria-haspopup="menu"/);
  celular = true;
  const celu = dibujar();
  assert.doesNotMatch(celu, /aria-haspopup/);
  assert.match(celu, /class="gl-cab"[^>]*aria-expanded="false"/);
  celular = false;
});
