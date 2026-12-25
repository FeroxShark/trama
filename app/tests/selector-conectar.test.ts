// El selector del líder muestra a TODOS los proveedores; el que no está conectado se ve «Sin conectar» y elegirlo no cambia el modelo:
// ofrece «Conectar», que abre Ajustes en su fila. Sin DOM: las opciones son las de verdad (`opciones.tsx`, alimentadas por lo que
// contesta el main y valida `configValida`), y el toque es la decisión `alTocar` que usa `Selector.tsx`.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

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
  location: { search: "?fixtures=0", hash: "" },
  hilos: {},
  document: { documentElement: { addEventListener: noop, removeEventListener: noop }, addEventListener: noop, removeEventListener: noop, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" },
});

const { MODELOS, aplicarModelos } = await import("../src/hilo/opciones.tsx");
const { alPedirAjustes, pendienteDeMostrar, ITEMS } = await import("../src/paneles/ajustes-nav.ts");
const { DESTINO_CONECTAR, alTocar } = await import("../src/hilo/conectar.ts");
const { configValida } = await import("../src/datos/modelos-config.ts");
const { EMPRESAS } = await import("../src/hilo/modelos.ts");

type Empresa = keyof typeof EMPRESAS;
const todos: Record<string, boolean> = { anthropic: true, google: true, openai: true, opencode: true, dsh: true, local: true };
// Lo que contesta el main, pasado por la validación de la ventana (como en la app).
const aplicar = (conexion: Record<string, boolean> | undefined) => aplicarModelos(configValida({ version: 1, gemini: false, locales: [], llama: [], lider: null, ...(conexion ? { conexion } : {}) }));
const col = (c: string) => MODELOS.filter((m) => m.col === c);

beforeEach(() => aplicar(undefined));

test("OpenAI sin sesión aparece con sus seis modelos, atenuado y con «Sin conectar»", () => {
  aplicar({ ...todos, openai: false });
  const ops = col("openai");
  assert.deepEqual(ops.map((m) => m.id), ["codex:gpt-6.3-astra", "codex:gpt-6.2-sol", "codex:gpt-6.1-sol", "codex:gpt-6-sol", "codex:gpt-6-luna", "codex:gpt-6-astra"]);
  assert.ok(ops.every((m) => m.sinConectar === true && typeof m.conectar === "function"));
  assert.ok(col("anthropic").length > 0 && col("anthropic").every((m) => !m.sinConectar), "Anthropic conectado sigue normal");
});

test("elegir un modelo sin conectar pide «Conectar» y no cambia el modelo; «Conectar» abre Ajustes en Plan y cupos > ChatGPT", () => {
  aplicar({ ...todos, openai: false });
  const m = col("openai")[0]!;
  assert.equal(alTocar(m, false), "conectar");
  assert.equal(alTocar(m, true), "conectar", "ni siquiera pide confirmar el cambio de motor");
  let abrio = 0;
  const quitar = alPedirAjustes(() => abrio++);
  m.conectar!();
  quitar();
  assert.equal(abrio, 1);
  assert.equal(pendienteDeMostrar()?.opc, "cu.chatgpt");
});

test("con sesión de ChatGPT se elige normal", () => {
  aplicar(todos);
  const ops = col("openai");
  assert.equal(ops.length, 6);
  assert.ok(ops.every((m) => !m.sinConectar && !m.conectar));
  assert.equal(alTocar(ops[0]!, false), "elegir");
  assert.equal(alTocar(ops[0]!, true), "confirmar", "otro motor: confirma como siempre");
});

test("todos los proveedores están siempre; los que no están listos van «Sin conectar», también Gemini sin sesión de agy", () => {
  aplicar({ anthropic: true, google: false, openai: false, opencode: false, dsh: false, local: false });
  for (const c of ["anthropic", "google", "openai", "opencode", "dsh", "local"]) assert.ok(col(c).length > 0, `${c} está en la tabla`);
  for (const c of ["google", "openai", "opencode", "dsh", "local"]) assert.ok(col(c).every((m) => m.sinConectar === true), `${c} sin conectar`);
  assert.ok(col("anthropic").every((m) => !m.sinConectar));
});

test("sin la clave `conexion` (un main viejo) la tabla es la de antes: sin OpenAI ni filas de relleno", () => {
  aplicar(undefined);
  assert.equal(col("openai").length, 0);
  assert.ok(MODELOS.every((m) => !m.sinConectar));
});

test("la ventana valida `conexion`: sólo empresas conocidas y booleanos", () => {
  const c = configValida({ version: 1, gemini: false, locales: [], llama: [], lider: null, conexion: { openai: false, anthropic: true, rara: false, google: "sí" } });
  assert.deepEqual(c?.conexion, { openai: false, anthropic: true });
  assert.equal(configValida({ version: 1, gemini: false, locales: [], llama: [], lider: null })?.conexion, undefined);
});

test("cada destino de «Conectar» es una fila que existe en Ajustes", () => {
  for (const e of Object.keys(EMPRESAS) as Empresa[]) {
    const d = DESTINO_CONECTAR[e];
    assert.ok(ITEMS.some((i) => i.cat === d.cat && i.nombre === d.opc), `${e}: ${d.cat}/${d.opc}`);
  }
});

// ---- con qué modelo arranca un chat nuevo

const opciones = (await import("../src/hilo/opciones.tsx")) as unknown as { MODELO_DEFAULT: string; INICIO_MODELO?: string };
const { empezarSinSaber, dejarDeEsperar } = (await import("../src/hilo/opciones.tsx")) as unknown as { empezarSinSaber: () => void; dejarDeEsperar: () => void };
const nada: Record<string, boolean> = { anthropic: false, google: false, openai: false, opencode: false, dsh: false, local: false };
const conLider = (conexion: Record<string, boolean>, lider: { modelo: string; effort?: string } | null, extra = {}) => aplicarModelos(configValida({ version: 1, gemini: false, locales: [], llama: [], lider, conexion, ...extra }));
const conMarca = () => MODELOS.filter((m) => m.rec).map((m) => m.id);

test("chat nuevo sin modelo elegido: con Claude conectado, Opus; con sólo ChatGPT o sólo Gemini, el recomendado de ése", () => {
  aplicar(todos);
  assert.equal(opciones.MODELO_DEFAULT, "claude-opus-5-6");
  aplicar({ ...nada, openai: true });
  assert.equal(opciones.MODELO_DEFAULT, "codex:gpt-6.3-astra");
  assert.deepEqual(conMarca(), ["codex:gpt-6.3-astra"], "la marca «por defecto» va con él");
  aplicar({ ...nada, google: true });
  assert.equal(opciones.MODELO_DEFAULT, "gemini-4-neon");
  aplicar({ ...nada, google: true, openai: true });
  assert.equal(opciones.MODELO_DEFAULT, "gemini-4-neon", "el primero en el orden del menú");
  assert.equal(opciones.INICIO_MODELO, "listo");
  aplicar(todos);
  assert.equal(opciones.MODELO_DEFAULT, "claude-opus-5-6", "al conectar Claude vuelve Opus");
});

test("con sólo Gemini, el recomendado no depende del orden en que lo lista agy, ni de que ofrezca Neon", () => {
  const agy = (ids: string[]) => ({ gemini: true, agyModelos: ids.map((id) => ({ id, nombre: id })) });
  conLider({ ...nada, google: true }, null, agy(["agy:gpt-oss-120b-medium", "gemini-4-argon-high", "gemini-4-neon-high"]));
  assert.equal(opciones.MODELO_DEFAULT, "gemini-4-neon");
  conLider({ ...nada, google: true }, null, agy(["agy:gpt-oss-120b-medium", "gemini-4-argon-high"]));
  assert.equal(opciones.MODELO_DEFAULT, "gemini-4-argon");
});

test("lo elegido a mano en Ajustes se respeta aunque no esté conectado", () => {
  conLider({ ...nada, openai: true }, { modelo: "claude-sonnet-5-6" });
  assert.equal(opciones.MODELO_DEFAULT, "claude-sonnet-5-6");
  assert.equal(opciones.INICIO_MODELO, "listo");
});

test("sin ningún proveedor conectado se pide conectar; el relleno de «Local» no cuenta como modelo", () => {
  aplicar(nada);
  assert.equal(opciones.INICIO_MODELO, "conectar");
  aplicar({ ...nada, local: true });
  assert.equal(opciones.INICIO_MODELO, "conectar");
  aplicar(undefined);
  assert.equal(opciones.INICIO_MODELO, "listo", "un main viejo no dice qué está conectado: como siempre");
});

test("mientras no se sabe qué está conectado no se muestra un modelo que después cambia", () => {
  empezarSinSaber();
  assert.equal(opciones.INICIO_MODELO, "mirando");
  aplicar({ ...nada, openai: true });
  assert.equal(opciones.INICIO_MODELO, "listo");
  assert.equal(opciones.MODELO_DEFAULT, "codex:gpt-6.3-astra");
  dejarDeEsperar();
  assert.equal(opciones.MODELO_DEFAULT, "codex:gpt-6.3-astra", "lo ya sabido no se pierde");
  empezarSinSaber();
  dejarDeEsperar();
  assert.equal(opciones.INICIO_MODELO, "listo", "si el motor no contestó, como siempre");
});

test("Grok en el selector del chat: conectado, los modelos de la cuenta con sus niveles; sin conectar, uno que lleva a Plan y cupos; sin el dato, ninguno", async () => {
  const M = await import("../src/hilo/modelos.ts");
  const poner = (extra: object) => M.ponerConfig(configValida({ version: 1, gemini: false, locales: [], llama: [], lider: null, ...extra }));
  const deGrok = () => M.TABLA.filter((m) => m.empresa === "grok");
  poner({ conexion: { anthropic: true, grok: true }, grokModelos: [{ slug: "grok-4.6", nombre: "Grok 4.6", efforts: ["low", "high", "raro"] }, { slug: "claude-opus-5-5", nombre: "x", efforts: ["high"] }] });
  assert.deepEqual(deGrok().map((m) => [m.id, m.efforts, m.sinConectar]), [["grok:grok-4.6", ["low", "high"], undefined]]);
  assert.equal(M.defDe("grok:grok-4.6-high")?.id, "grok:grok-4.6");
  assert.equal(M.familiaDe("grok:grok-4.6"), "grok");
  assert.equal(M.sinWorkers("grok:grok-4.6"), false);
  poner({ conexion: { anthropic: true, grok: false } });
  assert.deepEqual(deGrok().map((m) => m.sinConectar), [true]);
  assert.deepEqual(DESTINO_CONECTAR.grok, { cat: "cupos", opc: "cu.grok" });
  // El líder por defecto con el nivel pegado, como lo guarda Ajustes.
  assert.deepEqual(poner({ conexion: { grok: true }, lider: { modelo: "grok:grok-4.6-low" } }), { modelo: "grok:grok-4.6", effort: "low" });
  poner({ conexion: { anthropic: true } });
  assert.equal(deGrok().length, 0);
  M.ponerConfig(null);
});
