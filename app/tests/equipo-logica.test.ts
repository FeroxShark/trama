// El dibujo del equipo (Ajustes > Modelos): qué modelo muestra cada tarjeta y por qué, el elegidor, «Probar sin gastar» y
// lo que se manda al guardar las reglas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Borrador, Modelo } from "../src/paneles/modelos-borrador.ts";

// En src/ los imports no llevan extensión (los resuelve Vite): acá se los lleva al .ts.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !/\.\w+$/.test(spec) && ctx.parentURL?.startsWith("file:")) {
      const sin = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      if (!existsSync(sin + ".ts") && existsSync(path.join(sin, "index.ts"))) return next(spec + "/index.ts", ctx);
      const ts = sin + ".ts";
      if (existsSync(ts)) return next(spec + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

// `contrato` lee el modo de la ventana al cargarse.
Object.assign(globalThis, { location: new URL("http://localhost/"), window: { addEventListener() {}, removeEventListener() {} } });

const L = await import("../src/paneles/orq/equipo-logica.ts");
const C = await import("../src/paneles/orq/contrato.ts");

const base = (extra: Partial<Borrador> = {}): Borrador => ({ reparto: "auto", workers: {}, locales: [], orquestacion: { activo: false, revisionPrevia: true, presetContexto: "equilibrado" }, ...extra }) as unknown as Borrador;
const hoy = { ef: { lider: null, workers: {}, reparto: { diseno: { modelo: "gemini-4-argon-high", effort: null, motor: "agy", motivo: "cupo" } } }, soloGemini: false, sinCambios: true };

test("en automático una elección vieja (sin marca) duerme: lo elige Trama", () => {
  const b = base({ workers: { diseno: { modelo: "claude-opus-5-5", effort: "high" } } });
  assert.equal(L.elegidaPorVos(b, "diseno"), false);
  assert.equal(L.modeloDeTarea(b, "diseno", hoy).eleccion.modelo, "gemini-4-argon-high");
  assert.equal(L.modeloDeTarea(b, "diseno", hoy).origen, "trama");
});

test("elegir un modelo lo fija sin apagar Automático y «Que elija Trama» borra la entrada", () => {
  const b = C.fijarModeloTarea(base(), "diseno", { modelo: "claude-opus-5-5", effort: "high" });
  assert.equal(b.reparto, "auto");
  assert.equal(L.modeloDeTarea(b, "diseno", hoy).origen, "vos");
  assert.equal(L.hoyUsaria(b, "diseno", hoy).eleccion.modelo, "gemini-4-argon-high");
  assert.equal(C.soltarModeloTarea(b, "diseno").workers.diseno, undefined);
});

test("en fijo una tarea sin modelo propio dice que usa el de «Todo lo demás»", () => {
  const b = base({ reparto: "fijo", workers: { default: { modelo: "claude-sonnet-5-5", effort: "high" } } });
  const x = L.modeloDeTarea(b, "lectura", { ...hoy, ef: null });
  assert.equal(x.origen, "demas");
  assert.equal(x.eleccion.modelo, "claude-sonnet-5-5");
});

test("las cuatro principales se ven siempre y una elegida nunca queda escondida", () => {
  assert.deepEqual(L.tareasVisibles(base(), []), [...L.TAREAS_PRINCIPALES]);
  const b = C.fijarModeloTarea(base(), "frontend", { modelo: "claude-opus-5-5" });
  assert.ok(L.tareasVisibles(b, []).includes("frontend"));
  assert.deepEqual([...L.TAREAS_PRINCIPALES, ...L.OTRAS_TAREAS].sort(), [...L.TIPOS].sort(), "ningún tipo real se pierde");
});

test("el elegidor junta las variantes de esfuerzo en un renglón", () => {
  const m = (id: string): Modelo => ({ id, nombre: id, proveedor: "google", desc: null });
  const f = L.agrupar([m("gemini-4-neon-low"), m("gemini-4-neon-high"), m("claude-opus-5-5")]);
  assert.deepEqual(f.map((x) => x.base), ["gemini-4-neon", "claude-opus-5-5"]);
  assert.equal(L.idDeFamilia(f[0]!, "low"), "gemini-4-neon-low");
  assert.equal(L.idDeFamilia(f[0]!, "max"), "gemini-4-neon-high");
  assert.equal(L.soloNombre("Claude Opus 5.5 (por Google) · high"), "Claude Opus 5.5");
});

test("«Probar sin gastar» sigue el estilo y cuándo reparte", () => {
  const boton = L.EJEMPLOS[1]!.partes;
  assert.equal(L.ensayo({ modo: "trama", estilo: "solo", cuando: "pedido" }, boton), "chat");
  assert.equal(L.ensayo({ modo: "trama", estilo: "equilibrado", cuando: "grande" }, boton), "chat");
  assert.equal(L.ensayo({ modo: "trama", estilo: "equipo", cuando: "siempre" }, boton), "reparte");
  assert.equal(L.ensayo({ modo: "propia", estilo: "equipo", cuando: "siempre" }, boton), "propia");
});

test("de las reglas se manda sólo lo cambiado; los avances se prenden en modelos.json", () => {
  const fab = { id: "cache", texto: "a", textoFabrica: "a", activa: true, mia: false };
  const av = { id: "avances", texto: "v", textoFabrica: "v", activa: true, mia: false };
  assert.equal(L.cambioDeReglas([fab, av], [fab, { ...av, activa: false }]), null);
  assert.deepEqual(L.cambioDeReglas([{ ...fab, texto: "b" }], [fab]), { fabrica: { cache: { texto: null } } });
  const mia = { id: "mia-1", titulo: "t", texto: "x", activa: true, mia: true };
  assert.deepEqual(L.cambioDeReglas([fab], [fab, mia]), { mias: [{ id: "mia-1", titulo: "t", texto: "x", activa: true }] });
});
