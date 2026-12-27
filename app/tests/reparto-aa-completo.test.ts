// AA completo (v5.1), precedencia API > suplemento, Gemini Helium y familias desconocidas en agy/Codex/Claude (y tooltip en inglés).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { partirGemini } from "../electron/modelos-config.ts";
import { ubicacionDe } from "../src/hilo/cupo-modelos.ts";
import { es } from "../src/i18n/es.ts";
import { en } from "../src/i18n/en.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const RAIZ = path.join(import.meta.dirname, "..", "..");
const REPARTO_TS = path.join(RAIZ, "app", "electron", "cli", "reparto.ts");
const tmp = carpetaTemporal("reparto-aa-comp-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const arch = (j: object) => {
  const f = path.join(tmp, `a${n++}.json`);
  writeFileSync(f, JSON.stringify(j));
  return f;
};

const AHORA = "2026-12-18T12:00:00Z";
const cuposBase = arch({
  version: 1,
  leido: AHORA,
  suscripciones: [
    { id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: [{ id: "5h", usado: 0.1, vuelve: "2026-12-18T15:00:00Z" }, { id: "7d", usado: 0.2, vuelve: "2026-12-22T12:00:00Z" }] },
    {
      id: "google",
      nombre: "Google AI Pro",
      grupos: [
        { id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", usado: 0.1, vuelve: "2026-12-18T15:00:00Z" }, { id: "7d", usado: 0.2, vuelve: "2026-12-22T12:00:00Z" }] },
        { id: "claude-gpt", nombre: "Claude y GPT por Google", ventanas: [{ id: "5h", usado: 0.1, vuelve: "2026-12-18T15:00:00Z" }, { id: "7d", usado: 0.2, vuelve: "2026-12-22T12:00:00Z" }] },
        { id: "gemini-4-argon", nombre: "Gemini 4 Argon", ventanas: [{ id: "7d", usado: 0.2, vuelve: "2026-12-22T12:00:00Z" }] },
      ],
    },
  ],
});

function correr(args: string[], extra: Record<string, string | undefined> = {}) {
  const base: Record<string, string | undefined> = { ...process.env };
  for (const k of ["REPARTO_AA", "REPARTO_AA_FOTO", "REPARTO_AA_SUPLEMENTO", "REPARTO_AGY_MODELOS_FIJO", "CLAUDE_CONFIG_DIR"]) delete base[k];
  const r = spawnSync(process.execPath, [REPARTO_TS, ...args], {
    encoding: "utf8",
    env: {
      ...base,
      TZ: "UTC",
      REPARTO_CUPOS_FIJOS: cuposBase,
      REPARTO_AHORA: AHORA,
      REPARTO_AGY: "1",
      REPARTO_CODEX: "0",
      REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}',
      REPARTO_OPENCODE_FIJO: "[]",
      REPARTO_STATE: path.join(tmp, `estado${n++}`),
      REPARTO_CARGA_FIJA: "{}",
      REPARTO_MEDICION: path.join(tmp, "sin-med.tsv"),
      TRAMA_MODELOS: arch({ version: 1 }),
      ...extra,
    },
  });
  // --tipo sale 1 cuando ningún candidato sirve: igual imprime el JSON con los descartados
  assert.ok(r.status === 0 || (r.status === 1 && args[0] === "--tipo"), r.stderr);
  return JSON.parse(r.stdout);
}

type Fila = {
  id: string;
  nombre: string;
  familia: string;
  grupo: string;
  origen: string;
  estimada: boolean;
  permitido: boolean;
  calidad: number;
  calidad_por_effort: Record<string, number>;
  fuente_por_effort?: Record<string, string>;
  costo_por_effort?: Record<string, number>;
};

test("reparto --tabla --json: Helium con AA v5.1 (low 25, medium 40, high 50, xhigh 55), Haiku xhigh 31 y precedencia API > suplemento", () => {
  const tab = correr(["--tabla", "--json"]).modelos as Fila[];
  const por = Object.fromEntries(tab.map((m) => [m.id, m]));
  const he = por["gemini-helium-high"]!;
  assert.ok(he, "Helium tiene que aparecer en --tabla");
  assert.equal(he.origen, "artificial-analysis");
  assert.equal(he.grupo, "gemini");
  assert.deepEqual(he.calidad_por_effort, { low: 25, medium: 40, high: 50, xhigh: 55 });
  assert.deepEqual(he.costo_por_effort, { low: 0.21, medium: 0.91, high: 2.28, xhigh: 3.8 });
  assert.deepEqual(he.fuente_por_effort, { low: "api", medium: "api", high: "api", xhigh: "api" });
  const haiku = por["claude-haiku-5-5"]!;
  assert.equal(haiku.calidad_por_effort.xhigh, 31, "API v5.1 (31) gana sobre suplemento (41.25)");
  assert.equal(haiku.fuente_por_effort?.xhigh, "api");
  const opus = por["claude-opus-5-6"]!;
  assert.equal(opus.calidad_por_effort.high, 61, "API v5.1 (61, medido) gana sobre lo heredado de Opus 5.5 (48)");
  assert.equal(opus.fuente_por_effort?.high, "api");
  // Un hueco del suplemento (Argon no está en AA v5.1) se marca aproximado (`suplemento~`) y no mezcla su costo de corrida entera.
  const argon = por["gemini-4-argon-high"]!;
  assert.equal(argon.fuente_por_effort?.high, "suplemento~");
  assert.equal(argon.costo_por_effort, undefined);
  // Lo fijado por el dueño en modelos.json sigue ganando sobre AA.
  const usr = correr(["--tabla", "--json"], { TRAMA_MODELOS: arch({ version: 1, calidad_unidades: "aa", calidad: { helium: 77 } }) }).modelos as Fila[];
  const heUsr = usr.find((m) => m.id === "gemini-helium-high")!;
  assert.deepEqual([heUsr.origen, heUsr.calidad], ["usuario", 77]);
  assert.deepEqual(partirGemini("gemini-helium-xhigh"), { modelo: "gemini-helium", effort: "xhigh" });
  assert.deepEqual(ubicacionDe("gemini-helium-high"), { suscripcion: "google", grupo: "gemini" });
});

test("familia desconocida en agy (gemini-prueba-high): entra sola sin código propio, usa AA si existe, y sin AA queda estimada fuera de código", () => {
  const agyLista = ["gemini-4-neon-high", "gemini-prueba-high"].join("\n");
  // Sin dato de AA: visible y marcada estimada, y reparto no la elige sola para código.
  const tab = correr(["--tabla", "--json"], { REPARTO_AGY_MODELOS_FIJO: agyLista }).modelos as Fila[];
  const pr = tab.find((m) => m.id === "gemini-prueba-high");
  assert.ok(pr, "gemini-prueba-high aparece sola en --tabla");
  assert.deepEqual([pr.nombre, pr.familia, pr.grupo, pr.estimada, pr.origen], ["Gemini Prueba", "prueba", "gemini", true, "estimada"]);
  const elig = correr(["--tipo", "codigo-multi", "--json"], {
    REPARTO_AGY_MODELOS_FIJO: "gemini-prueba-high",
    TRAMA_MODELOS: arch({ version: 1, excluir: ["claude-*"] }),
  }) as { modelo: string; candidatos: { modelo: string; descartado_por: string | null }[] };
  const cPr = elig.candidatos.find((c) => c.modelo === "gemini-prueba-high");
  assert.match(cPr?.descartado_por ?? "", /sin dato de Artificial Analysis|estimada/i);
  // Respeta excluir de modelos.json.
  const excl = correr(["--tabla", "--json"], {
    REPARTO_AGY_MODELOS_FIJO: agyLista,
    TRAMA_MODELOS: arch({ version: 1, excluir: ["gemini-prueba"] }),
  }).modelos as Fila[];
  assert.equal(excl.find((m) => m.id === "gemini-prueba-high")?.permitido, false);
  // Con dato de AA: entra con su calidad y costo por tarea sin tocar código.
  const aaConPrueba = arch({
    version: 2,
    indice: 5.1,
    fetched: AHORA,
    modelos: [{ name: "Gemini Prueba (High)", slug: "gemini-prueba-high", creator: "Google", intelligence: 53, coding: null, agentic: null, cost: 1.5 }],
  });
  const tabAA = correr(["--tabla", "--json"], { REPARTO_AGY_MODELOS_FIJO: agyLista, REPARTO_AA: aaConPrueba, REPARTO_AA_SUPLEMENTO: "0" }).modelos as Fila[];
  const prAA = tabAA.find((m) => m.id === "gemini-prueba-high")!;
  assert.deepEqual([prAA.origen, prAA.estimada, prAA.calidad], ["artificial-analysis", false, 53]);
  assert.deepEqual(prAA.costo_por_effort, { high: 1.5 });
});

test("familia desconocida en catálogo de Claude entra sola y respeta excluir", () => {
  const dir = path.join(tmp, "claude-cat");
  mkdirSync(path.join(dir, "cache", "model-catalog"), { recursive: true });
  writeFileSync(
    path.join(dir, "cache", "model-catalog", "x-cc.json"),
    JSON.stringify({ catalog: { config: { models: [{ id: "claude-nova-6-0", name: "Nova 6.0", section: "main", runtime: { family: "nova", effort_levels: ["low", "medium", "high"] } }] } } }),
  );
  const tab = correr(["--tabla", "--json"], { CLAUDE_CONFIG_DIR: dir }).modelos as Fila[];
  const nova = tab.find((m) => m.id === "claude-nova-6-0");
  assert.ok(nova, "claude-nova-6-0 entra sola en --tabla");
  assert.deepEqual([nova.nombre, nova.familia, nova.estimada, nova.origen], ["Claude Nova 6.0", "nova", true, "estimada"]);
});

test("tooltip del selector en inglés traduce «por Google» a «via Google»", () => {
  assert.equal(es["selector.porGoogle"], "por Google");
  assert.equal(en["selector.porGoogle"], "via Google");
  const src = readFileSync(path.join(RAIZ, "app", "src", "hilo", "Selector.tsx"), "utf8");
  assert.match(src, /selector\.porGoogle/);
});
