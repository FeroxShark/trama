// Elegir y comparar modelos (Ajustes > Modelos): las líneas por esfuerzo, lo que no tiene dato, la frase, elegir uno, varios, sacarlos,
// las formas de trabajo y lo que llega desde el celular.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Borrador } from "../src/paneles/modelos-borrador.ts";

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
Object.assign(globalThis, { location: new URL("http://localhost/"), window: { addEventListener() {}, removeEventListener() {} } });

const C = await import("../electron/comparar-modelos.ts");
const { puntosDe } = await import("../electron/curva-modelos.ts");
const { validarPriors } = await import("../electron/costo-planes-texto.ts");
const M = await import("../electron/modelos-celular.ts");
const { leerConfig } = await import("../electron/modelos-tipos.ts");
const O = await import("../src/paneles/orq/contrato.ts");
const L = await import("../src/paneles/orq/equipo-logica.ts");
const { VISTA_CURVA } = await import("../src/datos/fixtures-curva.ts");

const vista = VISTA_CURVA(0);
const puntos = puntosDe(vista.aa!.modelos, vista.planes.datos, { claude: "Claude Max 5x", google: "Google AI Pro" });
const modelo = (base: string, proveedor: string) => ({ base, proveedor, variantes: ["low", "medium", "high"].map((effort) => ({ effort, eleccion: { modelo: base, effort } })) });
const linea = (base: string, proveedor = "anthropic") => C.lineaDe(modelo(base, proveedor), puntos, vista.planes.datos);
const base = (extra: Partial<Borrador> = {}): Borrador => ({ reparto: "auto", workers: {}, locales: [], orquestacion: { activo: false, revisionPrevia: true, presetContexto: "equilibrado" }, ...extra }) as unknown as Borrador;

test("el precio del plan que da Priors se guarda y da las tareas por semana", () => {
  const d = validarPriors({ generatedAt: "x", labs: [{ id: "anthropic", plans: [{ plan: "Claude Max 5x" }] }], models: [{ id: "m", lab: "anthropic", plans: { "Claude Max 5x": { ratio: 0.01, feeUsd: 100 } } }] });
  assert.equal(d!.modelos[0]!.planes["Claude Max 5x"]!.precio, 100);
  const p = linea("claude-opus-5-6").puntos.find((x) => x.effort === "high")!;
  assert.ok(Math.abs(p.porSemana! - (100 * 7) / 30 / p.costo!) < 1e-6);
});

test("sin dato del plan no hay gasto ni punto: otro plan, un local o un Claude por Google", () => {
  for (const l of [linea("claude-opus-5-6", "ollama"), linea("agy:claude-opus-5-5", "google"), linea("claude-inventado-1")]) {
    assert.equal(l.puntos.some(C.dibujable), false, l.base);
  }
  assert.equal(C.lineaDe(modelo("claude-opus-5-6", "anthropic"), puntosDe(vista.aa!.modelos, vista.planes.datos, {}), vista.planes.datos).puntos.some(C.dibujable), false);
});

test("sin el precio del plan se mide en veces y no se comparan planes distintos", () => {
  const sin = (l: ReturnType<typeof linea>) => ({ ...l, puntos: l.puntos.map((p) => ({ ...p, porSemana: null })) });
  const [a, g] = [sin(linea("claude-opus-5-6")), sin(linea("gemini-4-neon", "google"))];
  assert.equal(C.medidaDe([a, g]), "relativo");
  assert.equal(C.veredicto({ p: a.puntos[0]!, plan: a.plan }, { p: g.puntos[0]!, plan: g.plan }, "relativo")!.veces, null);
});

test("la frase dice cuál tiene más calidad y cuántas veces más gasta", () => {
  const [o, s] = [linea("claude-opus-5-6"), linea("claude-sonnet-5-6")];
  const v = C.veredicto({ p: s.puntos[1]!, plan: s.plan }, { p: o.puntos[0]!, plan: o.plan }, "semana")!;
  assert.equal(v.x, 1);
  assert.equal(v.mas, 10);
  assert.ok(v.veces! > 1 && v.mismoPlan);
});

test("elegir uno, sumar varios y sacarlos", () => {
  let b = O.fijarModeloTarea(base(), "debug", { modelo: "claude-opus-5-6", effort: "low" });
  b = O.alternarModeloTarea(b, "debug", { modelo: "claude-sonnet-5-6" });
  assert.deepEqual(O.opcionesDeTarea(b, "debug"), [{ modelo: "claude-opus-5-6", effort: "low" }, { modelo: "claude-sonnet-5-6" }]);
  b = O.alternarModeloTarea(b, "debug", { modelo: "claude-opus-5-6", effort: "low" });
  assert.deepEqual(b.workers.debug, { modelo: "claude-sonnet-5-6", fijo: true });
  assert.equal(O.alternarModeloTarea(b, "debug", { modelo: "claude-sonnet-5-6" }).workers.debug, undefined);
});

test("cambiar de forma cambia cuántos y el perfil sin pisar lo elegido a mano", () => {
  const b = O.fijarModeloTarea(base(), "debug", { modelo: "claude-opus-5-6", effort: "low" });
  const lleno = L.ponerForma(b, "equipo");
  assert.equal(lleno.perfil, "rendimiento");
  assert.equal(O.orqVista(lleno).ayudantes, 5);
  assert.deepEqual(lleno.workers, b.workers);
  assert.equal(L.ponerForma(lleno, "equilibrado").perfil, undefined);
  assert.equal(L.ponerForma(base({ perfil: "ahorro" }), "equipo").perfil, "ahorro");
});

test("desde el celular: perfil y varios modelos están en la lista cerrada y un dato roto no entra", () => {
  const hoy = leerConfig({});
  const op = (opciones: unknown[]) => ({ modelo: "claude-opus-5-6", fijo: true, opciones });
  const dos = [{ modelo: "claude-opus-5-6" }, { modelo: "claude-sonnet-5-6", effort: "low" }];
  assert.ok(M.valorValido("worker:debug", op(dos), hoy));
  for (const mal of [[dos[0]], [dos[0], dos[0]], [dos[0], { modelo: "x y" }], [dos[0], null]]) assert.equal(M.valorValido("worker:debug", op(mal as unknown[]), hoy), false);
  assert.equal(M.valorValido("lider", op(dos), hoy), false);
  const o = M.ponerCampo({ raro: 1 }, "worker:debug", op(dos));
  assert.deepEqual(o, { raro: 1, workers: { debug: op(dos) } });
  assert.deepEqual(M.ponerCampo(o, "worker:debug", { modelo: "claude-opus-5-6", fijo: true }).workers, { debug: { modelo: "claude-opus-5-6", fijo: true } });
  assert.ok(M.valorValido("perfil", "rendimiento", hoy) && !M.valorValido("perfil", "a-fondo", hoy));
  assert.deepEqual(M.ponerCampo({ perfil: "rendimiento" }, "perfil", "equilibrado"), {});
});
