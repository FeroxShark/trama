import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";
import type { CierreVisto } from "../electron/cierre-chats.ts";
import type { Lider, Uso } from "../src/datos/contrato.ts";

// El mismo JSX de la ventana, renderizado a texto sin abrir la aplicación.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = fileURLToPath(new URL(spec, ctx.parentURL));
      for (const archivo of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
        if (existsSync(archivo)) return next(pathToFileURL(archivo).href, ctx);
      }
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

const noop = () => {};
Object.assign(globalThis, {
  window: globalThis,
  location: { search: "?captura=lider-cierre&idioma=es", hash: "" },
  addEventListener: noop,
  removeEventListener: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  document: {
    documentElement: { style: { setProperty: noop, removeProperty: noop }, setAttribute: noop },
    addEventListener: noop,
    removeEventListener: noop,
    getElementsByClassName: () => [],
    visibilityState: "visible",
  },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { LIDERES, LIDER_CELULAR } = await import("../src/datos/fixtures.ts");
const { ChatLider } = await import("../src/hilo/Lider.tsx");
const { Vista } = await import("../src/hilo/Vista.tsx");
const { cierreRigeAlLider, CupoDelChat, sugerenciaConCupo, TarjetaCierre } = await import("../src/hilo/TarjetaCierre.tsx");
const { cierreDeCaptura } = await import("../src/hilo/cierre-vivo.ts");
const { Selector } = await import("../src/hilo/Selector.tsx");
const { estadoCupoModelo } = await import("../src/hilo/cupo-modelos.ts");

const lider = { ...LIDERES.lideres.find((l) => l.origen === "app")!, modelo: "claude-opus-5-5", cuenta: undefined, ocupado: false };
const cierre = cierreDeCaptura(lider.id, "cerrada", 1_800_000_000);
const botonSeguir = /aria-haspopup="dialog"[^>]*>.*Seguir con otro modelo<\/button>/;
const chat = (cambios: Partial<Lider> = {}) => renderToStaticMarkup(h(ChatLider, { l: { ...lider, ...cambios }, alCreado: noop, alNuevo: noop }));
const tarjeta = (cambios: Partial<CierreVisto> = {}) => renderToStaticMarkup(h(TarjetaCierre, { c: { ...cierre, ...cambios }, alSeguir: noop }));

test("el chat ofrece seguir con otro modelo en el cierre vigente y ocioso", () => {
  assert.match(chat(), botonSeguir);
  assert.doesNotMatch(chat({ ocupado: true }), botonSeguir);
});

test("el aviso de cupo aparece antes de la caja de escribir", () => {
  const html = chat();
  assert.match(html, /class="cq isla"/);
  assert.ok(html.indexOf('class="cq') < html.indexOf('class="caja pozo"'));
});

test("el estado distingue cupo agotado de cupo bajo", () => {
  assert.match(tarjeta({ restante: 0, proveedor: "google", vuelve: null }), /Google se quedó sin cupo/);
  assert.match(tarjeta({ restante: 5, proveedor: "google", vuelve: null }), /A Google le queda 5 %/);
});

test("el chat oculta el cierre anterior al cambiar de proveedor o de cuenta", () => {
  assert.match(chat(), /class="cq isla"/);
  assert.doesNotMatch(chat({ modelo: "codex:gpt-6.2-sol" }), /class="cq isla"/);
  assert.doesNotMatch(chat({ modelo: "agy:claude-opus-5-5" }), /class="cq isla"/);
  assert.doesNotMatch(chat({ cuenta: "claude-otra" }), /class="cq isla"/);
  assert.doesNotMatch(chat({ modelo: null }), /class="cq isla"/);
});

test("el uso actual avisa y marca el selector aunque ese chat no haya cerrado", () => {
  const modelo = "gemini-4-neon";
  const opciones = [{ id: modelo, nombre: "Neon", desc: "" }];
  const vuelve = Date.now() / 1000 + 3600;
  const html = renderToStaticMarkup(h(CupoDelChat, {
    lider: { ...lider, modelo }, modelo, opciones, cupos: new Map(), ocupado: false, hayBorrador: false,
    uso: { version: 1, ts: vuelve - 3600, five_hour: null, seven_day: null, suscripciones: [{
      id: "google", nombre: "Google", ts: vuelve - 3600,
      grupos: [{ id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", pct: 100, vuelve }] }],
    }] },
    seguirAbierto: false, abrirSeguir: noop, cerrarSeguir: noop, alSeguir: async () => {}, alElegirModelo: noop, esEnvio: () => true,
    children: (cupos) => h(Selector, { etiqueta: "Modelo", opciones, cupos, valor: modelo, alElegir: noop }),
  }));
  assert.match(html, /Google se quedó sin cupo · vuelve/);
  assert.match(html, /class="pbtn"[^>]*aria-label="Modelo: Neon, Sin cupo/i);
  assert.match(html, /class="cq-prim capsula"/);
  assert.doesNotMatch(html, /Abrir el resumen/);
});

test("el acceso directo sigue el orden del selector y exige cupo conocido y sesión conectada", () => {
  const opciones = ["actual", "agotado", "desconectado", "sin-lectura", "disponible"].map((id) => ({ id, nombre: id, desc: "", sinConectar: id === "desconectado" }));
  const libre = { sin: false, vuelve: null, poco: false, libre: 40 };
  const cupos = new Map([["actual", libre], ["agotado", { ...libre, sin: true, libre: 0 }], ["desconectado", libre], ["disponible", libre]]);
  assert.equal(sugerenciaConCupo(opciones, cupos, "actual")?.id, "disponible");
  cupos.delete("disponible");
  assert.equal(sugerenciaConCupo(opciones, cupos, "actual"), undefined);
});

test("con la semana de Claude casi agotada no se ofrece otro modelo de Claude, aunque el suyo propio esté libre", () => {
  const vuelve = Date.now() / 1000 + 3600;
  const uso = { version: 1, ts: vuelve - 3600, five_hour: { pct: 3, resets_at: vuelve }, seven_day: { pct: 95, resets_at: vuelve }, por_modelo: [{ modelo: "Fable", pct: 7, resets_at: vuelve }],
    suscripciones: [{ id: "chatgpt", nombre: "ChatGPT", ts: vuelve - 3600, ventanas: [{ id: "7d", pct: 0, vuelve }] }] } as unknown as Uso;
  const ids = ["claude-fable-5-2", "claude-opus-5-6", "codex:gpt-6.3-astra"];
  const cupos = new Map(ids.flatMap((id) => { const c = estadoCupoModelo(id, uso); return c ? [[id, c] as const] : []; }));
  assert.equal(cupos.get("claude-fable-5-2")?.libre, 5);
  const opciones = ids.map((id) => ({ id, nombre: id, desc: "" }));
  assert.equal(sugerenciaConCupo(opciones, cupos, "claude-opus-5-6")?.id, "codex:gpt-6.3-astra");
  assert.equal(sugerenciaConCupo(opciones.slice(0, 2), cupos, "claude-opus-5-6"), undefined);
});

test("los cierres de Google y ChatGPT rigen a sus propios modelos", () => {
  assert.equal(cierreRigeAlLider({ proveedor: "google", cuenta: "google" }, { modelo: "agy:claude-opus-5-5" }), true);
  assert.equal(cierreRigeAlLider({ proveedor: "chatgpt", cuenta: "chatgpt" }, { modelo: "codex:gpt-6.2-sol" }), true);
});

test("si el cierre informa una familia, sólo rige a los modelos de esa familia", () => {
  const deOpus = { ...cierre, grupo: "opus" };
  assert.equal(cierreRigeAlLider(deOpus, lider), true);
  assert.equal(cierreRigeAlLider(deOpus, { modelo: "claude-sonnet-5-5" }), false);
});

test("la acción de seguir aparece después de cerrar y desaparece cuando vuelve el cupo", () => {
  for (const fase of ["cerrando", "volvio", "retomado"] as const) {
    assert.doesNotMatch(tarjeta({ fase }), botonSeguir);
    assert.match(tarjeta({ fase }), /Abrir el resumen/);
  }
});

test("el resumen sigue disponible y el interruptor exige hora y que la persona no haya escrito", () => {
  assert.match(tarjeta(), /role="switch"/);
  for (const cambios of [{ vuelve: null }, { duenoEscribio: true }]) {
    const html = tarjeta(cambios);
    assert.match(html, /Abrir el resumen/);
    assert.doesNotMatch(html, /role="switch"/);
  }
});

test("la cabecera de un chat del celular oculta Archivar aunque el turno esté cerrado", () => {
  const cabecera = (l: Lider) => renderToStaticMarkup(h(Vista, {
    h: null,
    estado: null,
    settle: null,
    lider: l,
    settleLider: 0,
    liderNuevo: false,
    alLiderCreado: noop,
    alLiderNuevo: noop,
    alCerrarLider: noop,
    alSettleLider: noop,
    barraAbierta: true,
    alAlternarBarra: noop,
    alCerrar: noop,
    alPasar: async () => {},
    alRetomar: noop,
  })).split("</header>")[0];

  const remota = cabecera(LIDER_CELULAR);
  assert.match(remota, /class="cab-celular"/);
  assert.doesNotMatch(remota, /data-settle-lider/);
  assert.match(cabecera({ ...LIDER_CELULAR, remota: false }), /data-settle-lider/);
});
