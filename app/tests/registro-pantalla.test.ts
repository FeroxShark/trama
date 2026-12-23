// La pantalla «Registro»: las cuentas puras (src/paneles/registro-vista.ts) y lo que dibuja (src/paneles/Registro.tsx) al abrirse,
// con el ejemplo del contrato (tests/datos/registro-ejemplo.json).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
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
const ejemplo = JSON.parse(readFileSync(path.join(import.meta.dirname, "datos", "registro-ejemplo.json"), "utf8"));
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: noop,
  removeEventListener: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  location: { search: "", hash: "" },
  document: { documentElement: { addEventListener: noop, removeEventListener: noop }, addEventListener: noop, removeEventListener: noop, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const v = await import("../src/paneles/registro-vista.ts");
const P = ejemplo.registro.proyectos;

test("comparación con la semana anterior", () => {
  assert.deepEqual(v.comparacion(1324, 898), { como: "mas", pct: 47 });
  assert.deepEqual(v.comparacion(50, 100), { como: "menos", pct: 50 });
  assert.deepEqual(v.comparacion(1001, 1000), { como: "igual", pct: 0 });
  assert.deepEqual(v.comparacion(5, 0), { como: "sinAntes" });
});

test("parte del uso: lo mínimo no se muestra como cero", () => {
  assert.equal(v.parteUso(0.395), 40);
  assert.equal(v.parteUso(0.001), "<1");
  assert.equal(v.parteUso(0), 0);
});

test("una sola escala para todas las filas, según los días dibujados", () => {
  assert.equal(v.tope(P, 30), 218);
  assert.equal(v.alto(109, 218), 50);
  assert.equal(v.alto(0, 218), 0);
  assert.equal(v.alto(3, 0), 0);
  assert.equal(v.diasDe(P[0].dias, 7).length, 7);
});

test("la última columna es hoy, aun cruzando de mes", () => {
  assert.deepEqual([v.diaDeColumna("2026-12-03", 6, 7).getDate(), v.diaDeColumna("2026-12-03", 0, 7).getDate()], [3, 27]);
});

test("quietos: sin cambios en 7 días, el más viejo primero y sin los retirados", () => {
  const q = (slug: string, diasSinTocar: number, estadoRegistry = "activo") => ({ ...P[0], slug, total7: 0, diasSinTocar, estadoRegistry });
  const r = v.repartir([P[0], q("a", 20), q("b", 200), q("c", 300, "retirado")]);
  assert.deepEqual(r.filas.map((p) => p.slug), [P[0].slug]);
  assert.deepEqual(r.quietos.map((p) => p.slug), ["b", "a"]);
});

test("con una fila abierta un refresco no reordena, y la abierta no se pliega", () => {
  const f = (s: string) => ({ slug: s });
  assert.deepEqual(v.ordenEstable([f("b"), f("n"), f("a")], ["a", "b"], "a").map((x) => x.slug), ["a", "b", "n"]);
  assert.deepEqual(v.ordenEstable([f("b"), f("a")], ["a", "b"], null).map((x) => x.slug), ["b", "a"]);
  const muchas = Array.from({ length: 12 }, (_, i) => f(String(i)));
  const r = v.aLaVista(muchas, false, "11");
  assert.ok(r.vistas.some((x) => x.slug === "11"));
  assert.equal(r.vistas.length + r.resto.length, 12);
});

test("los commits de una corrida con frase van en un renglón; «sin tipo» se muestra como tal", () => {
  const c = (hash: string, frase: string | null) => ({ hash, ts: 1, asunto: `asunto ${hash}`, tipo: null, frase, chat: null, corrida: "x" });
  assert.deepEqual(v.renglones([c("1", "Frase"), c("2", "Frase"), c("3", null)]).map((r) => [r.texto, r.mas]), [["Frase", 1], ["asunto 3", 0]]);
  assert.deepEqual(v.reparto(ejemplo.registro.total.tipos7).map((x) => x.tipo), ["sistema", "textos", "sinTipo"]);
});

test("la pantalla dibuja el total, una fila cerrada por proyecto con su estado en palabras y lo de afuera", async () => {
  Object.assign(globalThis, { __registroPrueba: { registro: ejemplo.registro, cambios: { trama: ejemplo.cambios } } });
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement: h } = await import("react");
  const { cambiarIdioma } = await import("../src/i18n/index.ts");
  cambiarIdioma("es");
  const { Registro } = await import("../src/paneles/Registro.tsx");
  const chats = { titulo: () => null, abrir: async () => null };
  // Sin datos todavía: el hueco de carga, sin cifras inventadas.
  const vacio = renderToStaticMarkup(h(Registro, { chats }));
  assert.match(vacio, /aria-busy="true"/);
  assert.doesNotMatch(vacio, /rg-fila/);

  const html = renderToStaticMarkup(h(Registro, { chats, inicial: ejemplo.registro }));
  assert.match(html, /1\.324 cambios<\/b> en 7 días, 47 % más que la semana anterior/);
  assert.equal(html.match(/class="rg-fila"/g)?.length, 3);
  assert.equal(html.match(/aria-expanded="false"/g)?.length, 3);
  assert.match(html, /aria-label="trama, Caliente, 510 cambios en 7 días, 1\.356 cambios en 30 días, 40 % del uso"/);
  assert.match(html, /class="rg-nuevo">nuevo</);
  assert.match(html, /la más alta son 218 cambios en un día/);
  assert.match(html, /Fuera de tus proyectos/);
  assert.match(html, /11 sacados/);
  assert.match(html, /Sin historial de git: ejemplo-sin-git/);
  // Sin `pacman.log` la fila de programas no está y se dice por qué.
  const sin = renderToStaticMarkup(h(Registro, { chats, inicial: { ...ejemplo.registro, fuera: { ...ejemplo.registro.fuera, paquetes: null } } }));
  assert.doesNotMatch(sin, /11 sacados/);
  assert.match(sin, /no anota qué programas se instalan/);
});

test("llegar desde el chat: el proyecto se halla por slug o nombre, y es fila aunque no tenga nada esta semana", async () => {
  const pedido = await import("../src/paneles/registro-pedido.ts");
  const lista = [{ slug: "panel-casa", nombre: "Panel Casa" }];
  assert.equal(pedido.hallarPedido(lista, "PANEL-CASA"), lista[0]);
  assert.equal(pedido.hallarPedido(lista, "panel casa"), lista[0]);
  assert.equal(pedido.hallarPedido(lista, "otro"), undefined);
  let avisos = 0;
  const soltar = pedido.alPedirRegistro(() => avisos++);
  pedido.verEnRegistro("panel-casa");
  assert.deepEqual([avisos, pedido.proyectoPedido()], [1, "panel-casa"]);
  pedido.pedidoAtendido();
  soltar();
  pedido.verEnRegistro("x");
  pedido.pedidoAtendido();
  assert.deepEqual([avisos, pedido.proyectoPedido()], [1, null]);

  const quieto = { ...P[0], slug: "quieto", total7: 0, diasSinTocar: 30 };
  const r = v.repartir([P[0], quieto], "quieto");
  assert.deepEqual(r.filas.map((p) => p.slug), [P[0].slug, "quieto"]);
  assert.deepEqual(r.quietos, []);
});

test("la fila abierta: reparto por tipo, cuatro renglones, «ver más», el enlace al chat y sin cambios", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement: h } = await import("react");
  const { cambiarIdioma } = await import("../src/i18n/index.ts");
  cambiarIdioma("es");
  const { Detalle } = await import("../src/paneles/Registro.tsx");
  const chat = { id: "s1", nombre: "uno" };
  const c = (i: number) => ({ hash: `h${i}`, ts: 1_798_000_000_000, asunto: `asunto ${i}`, tipo: i ? null : ("arreglo" as const), frase: null, chat: i ? null : chat, corrida: null });
  const chats = { titulo: (id: string) => (id === "s1" ? "Trama 0.3.89" : null), abrir: async () => null };
  const dibujar = (cambios: ReturnType<typeof c>[], p = P[0]) =>
    renderToStaticMarkup(h(Detalle, { id: "d", p, generado: 1, chats, inicial: { proyecto: p.nombre, cambios } }));

  const html = dibujar([0, 1, 2, 3, 4, 5].map(c));
  assert.match(html, /Esta semana:/);
  assert.equal(html.match(/class="rg-cambio"/g)?.length, 4);
  assert.match(html, /aria-expanded="false">Ver 2 más</);
  assert.match(html, /aria-label="Abrir el chat Trama 0\.3\.89"/);
  assert.equal(html.match(/rg-chat"/g)?.length, 1);
  // El tipo va con su palabra, también el que no se sabe.
  assert.match(html, /data-tipo="arreglo">Arreglo</);
  assert.match(html, /data-tipo="sinTipo">Sin tipo</);

  const nada = dibujar([], { ...P[0], tipos7: { nuevo: 0, arreglo: 0, aspecto: 0, seguridad: 0, sistema: 0, textos: 0, sinTipo: 0 } });
  assert.match(nada, /No hay cambios para mostrar/);
  assert.match(nada, /<ul class="rg-tipos"[^>]*hidden/);
});
