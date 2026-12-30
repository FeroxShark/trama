import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";
import type { CierreVisto } from "../electron/cierre-chats.ts";
import type { Lider } from "../src/datos/contrato.ts";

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
const { cierreRigeAlLider, CupoDelChat, claveAviso, TarjetaCierre } = await import("../src/hilo/TarjetaCierre.tsx");
const { cierreDeCaptura } = await import("../src/hilo/cierre-vivo.ts");
const { Selector } = await import("../src/hilo/Selector.tsx");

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

test("el cartel no recomienda un modelo y se puede cerrar; sin cupo del todo es otro aviso", () => {
  const poco = { sin: false, vuelve: 7200, poco: true, libre: 3 };
  const html = renderToStaticMarkup(h(TarjetaCierre, { lectura: poco, proveedor: "claude", alSeguir: () => {}, alCerrar: () => {} }));
  assert.match(html, /aria-label="Cerrar aviso"/);
  assert.match(html, /Seguir con otro modelo/);
  assert.doesNotMatch(html, /Fable|cq-directo/);
  assert.doesNotMatch(renderToStaticMarkup(h(TarjetaCierre, { lectura: poco, proveedor: "claude" })), /Cerrar aviso/);
  // Cerrado con 3 % sigue cerrado con 2 %; al quedar en cero o con la ventana siguiente vuelve a avisar.
  assert.equal(claveAviso("claude", poco), claveAviso("claude", { ...poco, libre: 2, vuelve: 7260 }));
  assert.notEqual(claveAviso("claude", poco), claveAviso("claude", { ...poco, sin: true }));
  assert.notEqual(claveAviso("claude", poco), claveAviso("claude", { ...poco, vuelve: 7200 + 5 * 3600 }));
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

test("la acción de seguir aparece después de cerrar; cuando vuelve el cupo no queda cartel", () => {
  assert.doesNotMatch(tarjeta({ fase: "cerrando" }), botonSeguir);
  assert.match(tarjeta({ fase: "cerrando" }), /Abrir el resumen/);
  for (const fase of ["volvio", "retomado"] as const) assert.equal(tarjeta({ fase }), "");
});

test("mientras el chat puede seguir no hay cartel: poco cupo no alcanza, sin cupo sí", () => {
  const vuelve = Date.now() / 1000 + 3600;
  const conUso = (pct: number) =>
    renderToStaticMarkup(h(CupoDelChat, {
      lider, modelo: lider.modelo, opciones: [], cupos: new Map(), ocupado: false, hayBorrador: false,
      uso: { version: 1, ts: vuelve - 3600, five_hour: { pct, resets_at: vuelve }, seven_day: null },
      seguirAbierto: false, abrirSeguir: noop, cerrarSeguir: noop, alSeguir: async () => {}, alElegirModelo: noop, esEnvio: () => true,
      children: () => null,
    }));
  // Con 6 % libre y el chat guardado (el cierre preventivo) se puede seguir escribiendo.
  assert.equal(conUso(94), "");
  assert.match(conUso(100), /Claude se quedó sin cupo/);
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
