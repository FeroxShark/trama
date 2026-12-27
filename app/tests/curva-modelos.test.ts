// «Qué modelo conviene» (electron/curva-modelos.ts): la frontera, los empates, sin plan, el plan elegido, el slug repetido,
// `preliminary`, una empresa nueva y «Mis modelos». Puro: sin React ni puente. La geometría de los rótulos, en curva-repintado.test.ts.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ModeloAA } from "../electron/artificial-analysis.ts";
import type { DatosPriors, RatioPlan } from "../electron/costo-planes-texto.ts";
import { DATOS_VIEJOS_MS, estadoDatos, fronteraDe, partirNombre, puntosDe, soloPermitidos, superadoPor, type PuntoCurva } from "../electron/curva-modelos.ts";
import { validarPriors } from "../electron/costo-planes-texto.ts";
import { datosPlanes } from "../electron/costo-planes.ts";
import { MODELOS_AA_CURVA, PLANES_CURVA } from "../src/datos/fixtures-curva.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("curva-");
after(() => rmSync(tmp, { recursive: true, force: true }));

const PLANES = { claude: "Claude Max 5x", google: "Google AI Pro", openai: "ChatGPT Plus" };
const aa = (slug: string, intelligence: number | null, cost?: number, creator = "Anthropic", name = slug): ModeloAA => ({ slug, name, creator, intelligence, coding: null, agentic: null, ...(cost === undefined ? {} : { cost }) });
const r = (ratio: number): RatioPlan => ({ ratio, confianza: "medium" });
const datos = (modelos: DatosPriors["modelos"]): DatosPriors => ({ fecha: "2026-12-21", labs: [{ id: "anthropic", nombre: "Anthropic", planes: [] }, { id: "moonshot", nombre: "Moonshot", planes: [] }], modelos });
const nombres = (l: PuntoCurva[]) => l.map((p) => p.id);

test("con los datos actuales la frontera de todas las empresas incluye Opus 5.6 low, high, xhigh y max y Sonnet 5.6 low y medium", () => {
  const f = nombres(fronteraDe(puntosDe(MODELOS_AA_CURVA, PLANES_CURVA, PLANES)));
  for (const s of ["claude-opus-5-6-low", "claude-opus-5-6-high", "claude-opus-5-6-xhigh", "claude-opus-5-6", "claude-sonnet-5-6-low", "claude-sonnet-5-6-medium"]) assert.ok(f.includes(s), `falta ${s} en ${f.join(" ")}`);
  assert.ok(!f.includes("claude-opus-5-6-medium"), "medium rinde igual que low y cuesta más");
});

test("frontera: entra el que supera a todos los más baratos; a igual costo gana el más inteligente", () => {
  const d = datos([{ id: "m", lab: "anthropic", aa: ["a", "b", "c", "d", "e"], planes: { "Claude Max 5x": r(1) } }]);
  const p = puntosDe([aa("a", 10, 1), aa("b", 30, 2), aa("c", 20, 2), aa("d", 30, 3), aa("e", 40, 4)], d, PLANES);
  assert.deepEqual(nombres(fronteraDe(p)), ["a", "b", "e"]);
  const f = fronteraDe(p);
  assert.equal(superadoPor(p.find((x) => x.id === "c")!, f)?.id, "b");
  assert.equal(superadoPor(p.find((x) => x.id === "d")!, f)?.id, "b");
  assert.equal(superadoPor(f[0]!, f), null);
});

test("sin plan: precio de API, hueco y fuera de la frontera; lo que Priors no conoce entra igual", () => {
  const d = datos([{ id: "m", lab: "anthropic", aa: ["a"], planes: { "Claude Max 5x": r(0.01) } }]);
  const p = puntosDe([aa("a", 10, 1), aa("z", 90, 0.001, "Anthropic")], d, PLANES);
  assert.deepEqual(p.map((x) => [x.id, x.base, x.plan, x.costo, x.grupo]), [["z", "api", null, 0.001, "anthropic"], ["a", "plan", "Claude Max 5x", 0.01, "anthropic"]]);
  assert.deepEqual(nombres(fronteraDe(p)), ["a"]);
  // Sin plan elegido ni detectado, o sin datos de Priors: todo a precio de API.
  assert.ok(puntosDe([aa("a", 10, 1)], d, {}).every((x) => x.base === "api" && x.costo === 1));
  assert.ok(puntosDe([aa("a", 10, 1)], null, PLANES).every((x) => x.base === "api"));
});

test("el plan de la persona manda en Claude, Google y ChatGPT; en las demás, el ratio más bajo sin legacy, Student ni existing subscribers", () => {
  const d = datos([
    { id: "c", lab: "anthropic", aa: ["c"], planes: { "Claude Pro": r(0.5), "Claude Max 5x": r(0.1) } },
    { id: "k", lab: "moonshot", aa: ["k"], planes: { "Kimi, legacy": r(0.01), "Kimi Student": r(0.02), "Kimi (existing subscribers)": r(0.03), "Kimi Pro": r(0.3), "Kimi Max": r(0.2) } },
  ]);
  const modelos = [aa("c", 10, 1), aa("k", 10, 1, "Kimi")];
  const con = (claude: string) => Object.fromEntries(puntosDe(modelos, d, { claude }).map((x) => [x.id, [x.plan, x.costo]]));
  assert.deepEqual(con("Claude Max 5x"), { c: ["Claude Max 5x", 0.1], k: ["Kimi Max", 0.2] });
  assert.deepEqual(con("Claude Pro").c, ["Claude Pro", 0.5]);
});

test("un slug cuenta una sola vez; sin costo o sin inteligencia no entra", () => {
  const p = puntosDe([aa("a", 10, 1), aa("a", 99, 1), aa("b", null, 1), aa("c", 10), aa("d", 10, 0)], null, {});
  assert.deepEqual(p.map((x) => [x.id, x.inteligencia]), [["a", 10]]);
});

test("preliminary: se conserva (también el del plan de referencia) y la caché de antes, sin el campo, sigue valiendo", async () => {
  const d = validarPriors({
    generatedAt: "x",
    labs: [{ id: "anthropic", name: "Anthropic", plans: [{ plan: "Claude Max 5x" }] }],
    models: [
      { id: "a", lab: "anthropic", aa: ["a"], plans: { "Claude Max 5x": { ratio: 0.1, confidence: "medium", preliminary: { label: "Estimated" } } } },
      { id: "b", lab: "anthropic", aa: ["b"], plan: "Claude Max 5x", ratio: 0.1, preliminary: { label: "Estimated" } },
      { id: "c", lab: "anthropic", aa: ["c"], plans: { "Claude Max 5x": { ratio: 0.1, confidence: "medium" } } },
    ],
  })!;
  const marcas = (x: DatosPriors) => puntosDe([aa("a", 1, 1), aa("b", 2, 1), aa("c", 3, 1)], x, PLANES).map((p) => [p.id, p.preliminar]).sort();
  assert.deepEqual(marcas(d), [["a", true], ["b", true], ["c", false]]);
  const leer = async (modelos: unknown) => {
    const ruta = path.join(tmp, "costo-planes.json");
    writeFileSync(ruta, JSON.stringify({ version: 1, bajado: 1, datos: { ...d, modelos } }));
    return (await datosPlanes({ ruta, sinRed: true }))!;
  };
  assert.deepEqual(marcas(await leer(d.modelos)), marcas(d), "ida y vuelta por la caché");
  const vieja = d.modelos.map((m) => ({ ...m, planes: { "Claude Max 5x": { ratio: 0.1, confianza: m.id === "a" ? "preliminary" : "medium" } } }));
  assert.deepEqual(marcas(await leer(vieja)), [["a", true], ["b", false], ["c", false]]);
});

test("una empresa y un modelo nuevos aparecen sin tocar código", () => {
  const p = puntosDe([...MODELOS_AA_CURVA, aa("zeta-1-high", 99, 0.0001, "Zeta Labs", "Zeta 1 (High)")], PLANES_CURVA, PLANES);
  const z = p.find((x) => x.id === "zeta-1-high")!;
  assert.deepEqual([z.empresa, z.grupo, z.modelo, z.effort, z.base], ["Zeta Labs", "otras", "Zeta 1", "high", "api"]);
});

test("nombres: el esfuerzo sale del paréntesis; otro paréntesis queda en el nombre", () => {
  assert.deepEqual(partirNombre("Claude Opus 5.6 (Low, Default Fallback)"), { modelo: "Opus 5.6", effort: "low" });
  assert.deepEqual(partirNombre("GPT-6 Luna (Non-reasoning)"), { modelo: "GPT-6 Luna", effort: "non-reasoning" });
  assert.deepEqual(partirNombre("Step 5 (Preview)"), { modelo: "Step 5 (Preview)", effort: "" });
});

test("«Mis modelos»: sólo los permitidos y con su esfuerzo (ids de Trama con prefijo y puntos)", () => {
  const todos = puntosDe(MODELOS_AA_CURVA, PLANES_CURVA, PLANES);
  const mios = nombres(soloPermitidos(todos, [
    { id: "claude-opus-5-6", efforts: ["low", "max"] },
    { id: "codex:gpt-6.2-sol-high", efforts: ["high"] },
    { id: "agy:gemini-helium-high", efforts: ["high"] },
  ], PLANES_CURVA)).sort();
  assert.deepEqual(mios.filter((s) => s.startsWith("claude")), ["claude-opus-5-6", "claude-opus-5-6-low"]);
  assert.ok(mios.includes("gpt-6-2-sol-high"), mios.join(" "));
  assert.deepEqual(mios.filter((s) => s.startsWith("gemini")), ["gemini-helium-high"]);
});

test("datos viejos: sólo la caché que hace rato no se actualiza; la foto se dice aparte", () => {
  const ahora = Date.parse("2026-12-21T12:00:00Z");
  const de = (ms: number, foto = false) => estadoDatos({ modelos: [], fecha: new Date(ahora - ms).toISOString(), foto }, ahora);
  assert.deepEqual([de(3_600_000), de(DATOS_VIEJOS_MS + 1), de(DATOS_VIEJOS_MS + 1, true)], ["al-dia", "viejos", "foto"]);
});
