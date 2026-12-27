// Reparto (electron/cli/reparto.ts), 2026-12-24: nunca elige solo un modelo igual o peor Y más caro que otro con el mismo cupo.
// Pasaba: con el modo «gastar», frontend y codigo-multi daban Fable (calidad 59, costo x2,5) habiendo Opus (62, x1), porque la regla
// «Opus no arranca de cero» lo sacaba y el modo subía al siguiente. Cupos, hora, calidades, costos y mediciones fijos.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const BIN = path.join(import.meta.dirname, "..", "..", "motor", "bin");
const tmp = carpetaTemporal("reparto-dominados-");
after(() => rmSync(tmp, { recursive: true, force: true }));

const AHORA = "2026-10-26T12:00:00Z";
const en = (h: number) => new Date(Date.parse(AHORA) + h * 3600_000).toISOString().replace(".000", "");
let n = 0;
const arch = (j: object | string) => {
  const f = path.join(tmp, `a${n++}`);
  writeFileSync(f, typeof j === "string" ? j : JSON.stringify(j));
  return f;
};
const OPUS = "claude-opus-5-6";
const FABLE = "claude-fable-5-2";
const SONNET = "claude-sonnet-5-6";
const HAIKU = "claude-haiku-5-5";
const EMBER = "opencode:opencode/muse-ember-1.1-free";
const COSTO: Record<string, number> = { opus: 1, fable: 2.5, sonnet: 0.35, haiku: 0.12, neon: 0.35, helium: 0.3, hydrogen: 0.3, argon: 0.6 };
const CONFIG = {
  version: 1,
  perfil: "rendimiento",
  calidad_unidades: "aa",
  tipos_poco_importantes: ["lectura", "mecanico", "codigo-acotado"],
  minimo_por_tipo: { "codigo-acotado": "haiku", frontend: "sonnet", "codigo-multi": "sonnet" },
  costo: COSTO,
  excluir: ["agy:*"],
  efforts_permitidos: { sonnet: ["high"] },
  calidad: { [EMBER]: 30.7 },
  calidad_effort: {
    haiku: { low: 18, medium: 22, high: 26, xhigh: 31 },
    sonnet: { low: 46, medium: 49, high: 54, xhigh: 57 },
    opus: { low: 56, medium: 59, high: 61, xhigh: 62 },
    fable: { low: 52, medium: 55, high: 58, xhigh: 59 },
    neon: { low: 39, medium: 51, high: 57, xhigh: 59 },
  },
};
const cupos = (claude = 0.4, gemini = 1, modelos?: object[]) =>
  arch({
    version: 1,
    leido: AHORA,
    suscripciones: [
      { id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: [{ id: "5h", usado: 0.1, vuelve: en(4) }, { id: "7d", usado: claude, vuelve: en(75) }], ...(modelos ? { modelos } : {}) },
      { id: "google", nombre: "Google AI Pro", grupos: [{ id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", usado: 0.1, vuelve: en(3) }, { id: "7d", usado: gemini, vuelve: en(60) }] }] },
    ],
  });
/** medicion.tsv de escrituras integradas: [modelo, effort, tipo, corridas, sin retrabajo]. */
const medicion = (filas: [string, string, string, number, number][]) => {
  let t = "fecha\tid\tproyecto\tmodelo\teffort\tleer\tis_error\ttipo\tbien\tintegrada\tretrabajo\n";
  let i = 0;
  for (const [m, e, tipo, total, ok] of filas) for (let k = 0; k < total; k++) t += `2026-10-20T10:00:00+00:00\tr${i++}\tp\t${m}\t${e}\t0\tfalse\t${tipo}\t\t1\t${k < ok ? 0 : 1}\n`;
  return arch(t);
};
type Modo = "normal" | "gastar" | "ahorrar";
type Cand = { modelo: string; effort: string | null; nombre: string; calidad: number; puntaje: number; cupo_libre: number | null; grupo: string; estimada: boolean; descartado_por: string | null };
type Sal = { modelo: string; effort: string | null; motivo: string; candidatos: Cand[] };
type Opciones = { modelos?: object; cupos?: string; medicion?: string; gratis?: string[] };
function elegir(tipo: string, modo: Modo, o: Opciones = {}): Sal {
  const estado = path.join(tmp, `estado${n++}`);
  mkdirSync(estado);
  if (modo !== "normal") writeFileSync(path.join(estado, "plan.json"), JSON.stringify({ version: 1, actualizado: AHORA, ausente: [], hoy: { fecha: "2026-10-26", modo } }));
  const r = spawnSync(path.join(BIN, "reparto"), ["--tipo", tipo, "--json"], {
    encoding: "utf8",
    env: {
      ...process.env, TZ: "UTC", TRAMA_REPARTO: "ts", REPARTO_CUPOS_FIJOS: o.cupos ?? cupos(), REPARTO_AHORA: AHORA, REPARTO_AGY: "1", REPARTO_CODEX: "0",
      REPARTO_DSH_FIJO: `{"ollama":[],"opencode":${o.gratis ? "true" : "false"},"deepseek":false}`, REPARTO_OPENCODE_FIJO: JSON.stringify(o.gratis ?? []), REPARTO_STATE: estado, PA_STATE: estado,
      REPARTO_CARGA_FIJA: "{}", REPARTO_ASIGNACION_S: "0", REPARTO_MEDICION: o.medicion ?? arch(""), REPARTO_AA: "0", REPARTO_AA_FOTO: "0", TRAMA_MODELOS: arch({ ...CONFIG, ...o.modelos }),
    },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout) as Sal;
}
const cand = (s: Sal, m: string) => s.candidatos.find((c) => c.modelo === m)!;
const familia = (m: string) => Object.keys(COSTO).find((f) => m.includes(f));
const ver = (s: Sal) => `${s.modelo} ${s.effort}: ${s.motivo}\n${s.candidatos.map((c) => `${c.modelo} ${c.calidad} ${c.descartado_por}`).join("\n")}`;
/** Quién domina al elegido: mismo grupo de cupo, sin apagar y con cupo (vivo o sacado por una política nuestra), igual o mejor y no más caro. */
function dominan(s: Sal): Cand[] {
  const g = cand(s, s.modelo);
  const cg = COSTO[familia(g.modelo) ?? ""];
  if (cg === undefined) return []; // lo gratis no puede ser más caro
  return s.candidatos.filter((c) => {
    const cc = COSTO[familia(c.modelo) ?? ""];
    if (c === g || c.grupo !== g.grupo || cc === undefined || (c.descartado_por && !/^Opus no arranca|^rinde poco|^el más caro/.test(c.descartado_por))) return false;
    return c.calidad >= g.calidad && cc <= cg && (c.calidad > g.calidad || cc < cg);
  });
}

const TIPOS = ["codigo-acotado", "codigo-multi", "frontend", "debug", "diseno", "lectura", "mecanico"];
const POCO_OPUS = medicion([[OPUS, "high", "codigo-multi", 31, 3], [OPUS, "high", "frontend", 15, 0], [OPUS, "high", "debug", 12, 1]]);
for (const modo of ["normal", "gastar", "ahorrar"] as const)
  test(`el elegido nunca es igual o peor y más caro que otro con el mismo cupo: modo ${modo}, todos los tipos`, () => {
    for (const tipo of TIPOS)
      for (const med of [undefined, POCO_OPUS]) {
        const s = elegir(tipo, modo, { medicion: med, gratis: ["muse-ember-1.1-free"] });
        assert.deepEqual(dominan(s).map((c) => c.modelo), [], `${tipo}\n${ver(s)}`);
        assert.notEqual(s.modelo, FABLE, `${tipo}\n${ver(s)}`);
      }
  });

test("gastar: Opus arranca frontend y codigo-multi, también si lo medido es flojo; en normal y ahorro sigue afuera, con lo medido de ese modelo", () => {
  for (const tipo of ["frontend", "codigo-multi"]) {
    assert.equal(elegir(tipo, "gastar").modelo, OPUS, tipo);
    const flojo = elegir(tipo, "gastar", { medicion: POCO_OPUS });
    assert.equal(flojo.modelo, OPUS, ver(flojo));
    assert.match(cand(flojo, FABLE).descartado_por ?? "", /^Claude Opus 5\.6 es igual o mejor y no cuesta más con el mismo cupo: calidad 6\d contra 59, costo x1 contra x2\.5/);
    for (const modo of ["normal", "ahorrar"] as const) assert.match(cand(elegir(tipo, modo), OPUS).descartado_por ?? "", /^Opus no arranca /, `${tipo} ${modo}`);
  }
  const r = cand(elegir("frontend", "normal", { medicion: POCO_OPUS }), OPUS).descartado_por ?? "";
  assert.match(r, /Claude Opus 5\.6 high: 0 % sin retrabajo en 15 corridas/);
  assert.doesNotMatch(cand(elegir("frontend", "normal"), OPUS).descartado_por ?? "", /US\$|%/, "sin corridas no inventa números");
});

test("si a Opus lo apagó la persona o no tiene cupo, no tapa a Fable", () => {
  const soloFable = { excluir: ["agy:*", "opus", "sonnet"] };
  for (const modo of ["normal", "gastar"] as const) {
    const s = elegir("frontend", modo, { modelos: soloFable });
    assert.equal(s.modelo, FABLE, ver(s));
    assert.doesNotMatch(s.motivo, /es igual o mejor/);
  }
  assert.equal(cand(elegir("frontend", "gastar", { modelos: { excluir: ["agy:*", "opus"] } }), FABLE).descartado_por, null);
  assert.equal(cand(elegir("frontend", "gastar", { modelos: { efforts_permitidos: { sonnet: ["high"], opus: [] } } }), FABLE).descartado_por, null);
  // el límite semanal propio de Opus, lleno: el resto de Claude sigue con cupo
  const lleno = elegir("frontend", "gastar", { cupos: cupos(0.4, 1, [{ id: "opus", nombre: "Opus", ventanas: [{ id: "7d", usado: 1, vuelve: en(75) }] }]) });
  assert.match(cand(lleno, OPUS).descartado_por ?? "", /límite semanal de Opus agotado/);
  assert.equal(cand(lleno, FABLE).descartado_por, null, ver(lleno));
});

test("el que está tapado vuelve sólo si no queda ningún otro, y el motivo lo dice", () => {
  const s = elegir("frontend", "normal", { modelos: { excluir: ["agy:*", "sonnet"] } });
  assert.equal(s.modelo, FABLE, ver(s));
  assert.match(s.motivo, /No queda ningún otro con cupo que se pueda usar para frontend: entra Claude Fable 5\.2 aunque Claude Opus 5\.6 es igual o mejor y no cuesta más/);
});

test("la regla sale de la calidad y el costo, no del nombre; y lo que la persona puso de preferido se queda", () => {
  const s = elegir("debug", "gastar", { modelos: { costo: { ...COSTO, opus: 3, fable: 0.3 }, calidad_effort: { ...CONFIG.calidad_effort, fable: { high: 63, xhigh: 64 } } } });
  assert.equal(s.modelo, FABLE, ver(s));
  assert.match(cand(s, OPUS).descartado_por ?? "", /^Claude Fable 5\.2 es igual o mejor/);
  const pref = elegir("frontend", "normal", { modelos: { preferido_por_tipo: { frontend: "fable" } } });
  assert.equal(cand(pref, FABLE).descartado_por, null, ver(pref));
});

test("gastar: un gratis de menor calidad no le saca el lugar a una suscripción con cupo; si empata o supera, puede", () => {
  const gratis = ["muse-ember-1.1-free"];
  // Haiku caro y sin los otros Claude: por puntaje ganaría el gratis
  const caro = { costo: { ...COSTO, haiku: 0.9 }, excluir: ["agy:*", "sonnet", "opus", "fable", "argon"] };
  const s = elegir("codigo-acotado", "gastar", { gratis, modelos: caro });
  assert.equal(s.modelo, HAIKU, ver(s));
  assert.ok(cand(s, EMBER).puntaje > cand(s, HAIKU).puntaje, "por puntaje ganaba el gratis");
  for (const q of [31, 33]) {
    const e = elegir("codigo-acotado", "gastar", { gratis, modelos: { ...caro, calidad: { [EMBER]: q } } });
    assert.equal(e.modelo, EMBER, `calidad ${q}\n${ver(e)}`);
  }
  // con las suscripciones llenas, los gratis entran como siempre
  assert.equal(elegir("codigo-acotado", "gastar", { gratis, modelos: caro, cupos: cupos(1, 1) }).modelo, EMBER);
});

test("a igual costo manda lo medido: uno probado que rinde bien no queda tapado por otro sin probar", () => {
  const m = { calidad_effort: { ...CONFIG.calidad_effort, helium: { high: 57, xhigh: 58 }, hydrogen: { high: 55, xhigh: 56 } } };
  const hydrogen = "gemini-4-hydrogen-high";
  assert.match(cand(elegir("debug", "normal", { modelos: m, cupos: cupos(0.4, 0.2) }), hydrogen).descartado_por ?? "", /Helium.* es igual o mejor/);
  const med = medicion([["gemini-4-hydrogen", "high", "debug", 13, 9]]);
  assert.equal(cand(elegir("debug", "normal", { modelos: m, cupos: cupos(0.4, 0.2), medicion: med }), hydrogen).descartado_por, null);
});
