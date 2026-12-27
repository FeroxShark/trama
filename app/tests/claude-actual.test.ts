// «El Claude actual» (claude-actual.ts): los alias van a 5.6, un 5.5 sigue siendo 5.5, lo más nuevo sale del catálogo de la cuenta, y en
// reparto un modelo que Artificial Analysis todavía no mide hereda calidad y costo del anterior de su familia, marcado como estimado.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { claudeActual } from "../electron/claude-actual.ts";
import { anterioresClaude, nombreClaudeDeId } from "../electron/claude-familias.ts";
import { canonico } from "../electron/cli/pa/modelo-canonico.ts";
import { asesorDe, familiaAdvisor } from "../electron/advisor.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const RAIZ = path.join(import.meta.dirname, "..", "..");
const tmp = carpetaTemporal("claude-actual-");
after(() => rmSync(tmp, { recursive: true, force: true }));

/** Una carpeta de configuración de Claude con un catálogo de esos ids en `main`. */
function catalogo(nombre: string, ids: string[]): string {
  const dir = path.join(tmp, nombre);
  mkdirSync(path.join(dir, "cache", "model-catalog"), { recursive: true });
  const models = ids.map((id) => ({ id, section: "main", runtime: { family: id.split("-")[1], effort_levels: ["low", "medium", "high"] } }));
  writeFileSync(path.join(dir, "cache", "model-catalog", "a-b-cc.json"), JSON.stringify({ catalog: { config: { models } } }));
  return dir;
}

test("los alias van a 5.6 y un registro de 5.5 sigue siendo 5.5", () => {
  assert.equal(canonico("opus").modelo, "claude-opus-5-6");
  assert.equal(canonico("sonnet", "high").modelo, "claude-sonnet-5-6");
  assert.equal(canonico("haiku").modelo, "claude-haiku-5-5");
  assert.equal(canonico("claude-sonnet-5-5").modelo, "claude-sonnet-5-5");
  // un alias anotado antes del cambio fue una corrida de 5.5
  assert.equal(canonico("sonnet", "high", "2026-12-03T21:23:56-03:00").modelo, "claude-sonnet-5-5");
  assert.equal(canonico("sonnet", "high", "2026-12-22T10:00:00-03:00").modelo, "claude-sonnet-5-6");
});

test("el actual sale del catálogo de la cuenta; sin 5.6 o sin catálogo, la tabla fija", () => {
  const nuevo = catalogo("nuevo", ["claude-opus-5-6", "claude-opus-6", "claude-sonnet-5-10", "claude-sonnet-5-9"]);
  const viejo = catalogo("viejo", ["claude-opus-5-5", "claude-sonnet-5-5"]);
  const de = (f: "opus" | "sonnet", dir: string) => claudeActual(f, { CLAUDE_CONFIG_DIR: dir }, tmp);
  assert.equal(de("opus", nuevo), "claude-opus-6");
  assert.equal(de("sonnet", nuevo), "claude-sonnet-5-10");
  assert.equal(de("opus", viejo), "claude-opus-5-6");
  assert.equal(de("sonnet", path.join(tmp, "no-hay")), "claude-sonnet-5-6");
  assert.equal(anterioresClaude("claude-opus-5-6")[0], "claude-opus-5-5");
  assert.equal(nombreClaudeDeId("claude-opus-5-6"), "Claude Opus 5.6");
});

test("el advisor sigue igual con un líder 5.6", () => {
  assert.equal(familiaAdvisor("claude-opus-5-6[1m]"), "opus");
  assert.equal(asesorDe("claude-sonnet-5-6", { sonnet: "opus" }), "opus");
  assert.equal(asesorDe("claude-opus-5-6", { opus: "fable" }), "fable");
});

/** La foto del repo sin los 5.6: así era antes de que Artificial Analysis los midiera (la de hoy ya los trae). */
const FOTO_SIN_56 = path.join(tmp, "foto-sin-56.json");
{
  const foto = JSON.parse(readFileSync(path.join(RAIZ, "motor", "datos", "aa-foto.json"), "utf8")) as { modelos: { slug: string }[] };
  writeFileSync(FOTO_SIN_56, JSON.stringify({ ...foto, modelos: foto.modelos.filter((m) => !/^claude-(opus|sonnet)-5-6/.test(m.slug)) }));
}

function reparto(args: string[], env: Record<string, string> = {}): any {
  const cupos = path.join(tmp, "cupos.json");
  writeFileSync(cupos, JSON.stringify({ leido: "2026-12-21T12:00:00Z", suscripciones: [{ id: "claude", nombre: "Claude", ventanas: [] }] }));
  const r = spawnSync(process.execPath, [path.join(RAIZ, "app", "dist-electron", "cli", "reparto.js"), ...args, "--json"], {
    encoding: "utf8",
    env: {
      ...process.env, HOME: tmp, PA_STATE: path.join(tmp, "estado"), REPARTO_STATE: path.join(tmp, "estado"), TRAMA_MODELOS: path.join(tmp, "no.json"),
      REPARTO_CUPOS_FIJOS: cupos, REPARTO_AA: path.join(tmp, "no-aa.json"), REPARTO_AA_FOTO: FOTO_SIN_56,
      REPARTO_AGY: "0", REPARTO_CODEX: "0", REPARTO_DSH: "0", REPARTO_OPENCODE: "0", ...env,
    },
  });
  assert.ok(r.stdout, r.stderr);
  return JSON.parse(r.stdout);
}

const soloOpus = () => {
  const f = path.join(tmp, "solo-opus.json");
  writeFileSync(f, JSON.stringify({ version: 1, excluir: ["fable", "sonnet", "haiku"] }));
  return f;
};

test("reparto: 5.6 sin dato de AA hereda del 5.5, se muestra estimado y se elige", () => {
  const filas = reparto(["--tabla"]).modelos as any[];
  for (const [id, anterior] of [["claude-opus-5-6", "claude-opus-5-5"], ["claude-sonnet-5-6", "claude-sonnet-5-5"]] as const) {
    const f = filas.find((x) => x.id === id);
    assert.equal(f.hereda_de, anterior);
    assert.equal(f.estimada, true);
    assert.equal(f.origen, "artificial-analysis");
    assert.ok(Object.keys(f.costo_por_effort ?? {}).length, "sin costo heredado");
    assert.ok(!filas.some((x) => x.id === anterior), `${anterior} no tiene que competir`);
  }
  const resumen = (reparto(["--resumen"]).modelos as any[]).find((x) => x.id === "claude-sonnet-5-6");
  assert.ok(Object.values(resumen.intel as Record<string, { estimada: boolean }>).every((x) => x.estimada), "el resumen del líder marca con ~ lo heredado");
  const debug = reparto(["--tipo", "debug"], { TRAMA_MODELOS: soloOpus() });
  assert.equal(debug.modelo, "claude-opus-5-6");
  assert.match(debug.motivo, /todavía no lo mide: calidad y costo estimados, los de Claude Opus 5\.5/);
  const r = reparto(["--tipo", "codigo-acotado"]);
  const sonnet = (r.candidatos as any[]).find((c) => c.modelo === "claude-sonnet-5-6");
  assert.equal(sonnet.descartado_por, null);
});

test("reparto: lo heredado se estima igual que el anterior, y vale para cualquier familia (Fable 5.2 ← 5.1)", () => {
  const env = { REPARTO_AA: path.join(import.meta.dirname, "fixtures", "aa-real-2026-10-27.json"), REPARTO_AA_FOTO: "0", REPARTO_AA_SUPLEMENTO: "0" };
  const filas = reparto(["--aa-diag"], env).modelos as any[];
  const sonnet = filas.find((x) => x.id === "claude-sonnet-5-6");
  // las cifras del 5.5 con la pendiente de su generación: las mismas que da el python congelado para el 5.5
  assert.deepEqual([sonnet.efforts.low.usado, sonnet.efforts.high.usado, sonnet.efforts.xhigh.usado], [35.8, 46.8, 51]);
  const fable = filas.find((x) => x.id === "claude-fable-5-2");
  assert.deepEqual([fable.hereda_de, fable.aa.slug], ["claude-fable-5-1", "claude-fable-5-1"]);
});

test("reparto: con 5.6 en AA usa lo suyo", () => {
  const aa = path.join(tmp, "aa.json");
  const m = (v: string, i: number) => ({ name: `Claude Sonnet ${v} (high)`, slug: `claude-sonnet-${v.replace(".", "-")}-high`, intelligence: i });
  writeFileSync(aa, JSON.stringify({ fetched: "2026-12-21", modelos: [m("5.5", 40), m("5.6", 55)] }));
  const f = (reparto(["--tabla"], { REPARTO_AA: aa, REPARTO_AA_FOTO: "0", REPARTO_AA_SUPLEMENTO: "0" }).modelos as any[]).find((x) => x.id === "claude-sonnet-5-6");
  assert.equal(f.calidad, 55);
  assert.equal(f.hereda_de, undefined);
});

test("reparto: un 5.5 pedido a mano sigue teniendo su camino por agy y vuelta", () => {
  const otro = reparto(["--otro-camino", "agy:claude-sonnet-5-5-high"], {
    REPARTO_AGY_MODELOS_FIJO: "claude-sonnet-5-5-high\tClaude Sonnet 5.5 (High)\n",
  });
  assert.equal(otro.modelo, "claude-sonnet-5-5", otro.motivo);
});
