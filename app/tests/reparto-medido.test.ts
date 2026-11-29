// Lo medido por (tipo, modelo, effort) pesa en `reparto --tipo` (electron/cli/reparto.ts: `pesarMedido`, `elegir`): con 10 corridas con
// dato o más el ok% suma o resta puntaje, menos de 25 % queda fuera de ese tipo (vuelve si no queda otro con cupo), uno que rinde 15 puntos
// menos que el mejor medido no compite, y lo que no gasta cupo de Claude gana el empate. Con menos de 10, como siempre. Lo apagado en
// modelos.json nunca sale. Cupos, hora, modelos y medicion.tsv fijos por entorno: no mira nada real. Sólo el TS (el python está congelado).
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const BIN = path.join(import.meta.dirname, "..", "..", "motor", "bin");
const tmp = mkdtempSync(path.join(os.tmpdir(), "reparto-medido-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

const AHORA = "2026-10-26T12:00:00Z";
const en = (h: number) => new Date(Date.parse(AHORA) + h * 3600_000).toISOString().replace(".000", "");
let n = 0;
const arch = (txt: string) => {
  const f = path.join(tmp, `a${n++}`);
  writeFileSync(f, txt);
  return f;
};
const vent = (u: number) => [{ id: "5h", usado: 0.1, vuelve: en(3) }, { id: "7d", usado: u, vuelve: en(96) }];
const cupos = arch(
  JSON.stringify({
    version: 1,
    leido: AHORA,
    suscripciones: [
      { id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: vent(0.45) },
      { id: "google", nombre: "Google AI Pro", grupos: [{ id: "gemini", nombre: "Gemini", ventanas: vent(0.1) }] },
    ],
  }),
);

/** medicion.tsv de escrituras integradas: por fila [modelo, effort, tipo, corridas, ok]. */
type Fila = [string, string, string, number, number];
const medicion = (filas: Fila[]) => {
  let t = "fecha\tid\tproyecto\tmodelo\teffort\tleer\tis_error\ttipo\tbien\tintegrada\tretrabajo\n";
  let i = 0;
  for (const [modelo, effort, tipo, total, ok] of filas)
    for (let k = 0; k < total; k++) t += `2026-10-20T10:00:00+00:00\tr${i++}\tp\t${modelo}\t${effort}\t0\tfalse\t${tipo}\t\t1\t${k < ok ? 0 : 1}\n`;
  return arch(t);
};
const SIN = medicion([]);

type Cand = { modelo: string; effort: string | null; descartado_por: string | null; medido?: { n: number; ok_pct: number } };
type Sal = { modelo: string; motivo: string; candidatos: Cand[] };
function reparto(tipo: string, med: string, modelos: object = {}): Sal {
  const r = spawnSync(path.join(BIN, "reparto"), ["--tipo", tipo, "--json"], {
    encoding: "utf8",
    env: {
      ...process.env, TZ: "UTC", TRAMA_REPARTO: "ts", REPARTO_CUPOS_FIJOS: cupos, REPARTO_AGY: "1", REPARTO_AHORA: AHORA,
      REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}', REPARTO_OPENCODE_FIJO: "[]",
      REPARTO_STATE: path.join(tmp, `estado${n++}`), REPARTO_CARGA_FIJA: "{}", REPARTO_MEDICION: med,
      TRAMA_MODELOS: arch(JSON.stringify({ version: 1, ...modelos })),
    },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout) as Sal;
}
const cand = (s: Sal, modelo: string) => s.candidatos.find((c) => c.modelo === modelo)!;

test("opus high con 15 % en 13 corridas no sale elegido en codigo-multi; en debug queda fuera por lo medido", () => {
  const med = medicion([["claude-opus-5-5", "high", "codigo-multi", 13, 2], ["claude-opus-5-5", "high", "debug", 13, 2]]);
  assert.notEqual(reparto("codigo-multi", med).modelo, "claude-opus-5-5");
  // debug no tiene la regla a mano de Opus: lo saca la regla general
  const sinNeon = { excluir: ["neon", "argon"] };
  assert.equal(reparto("debug", SIN, sinNeon).modelo, "claude-opus-5-5");
  const d = reparto("debug", med, sinNeon);
  assert.notEqual(d.modelo, "claude-opus-5-5");
  assert.match(cand(d, "claude-opus-5-5").descartado_por ?? "", /rinde poco en debug: .*15 % de 13 corridas/);
});

test("hydrogen con 69 % le gana a sonnet con 42 % en frontend", () => {
  const med = medicion([["gemini-4-hydrogen", "high", "frontend", 13, 9], ["claude-sonnet-5-5", "high", "frontend", 50, 21]]);
  const r = reparto("frontend", med);
  assert.equal(r.modelo, "gemini-4-hydrogen-high");
  assert.deepEqual(cand(r, "gemini-4-hydrogen-high").medido, { n: 13, ok_pct: 69, pts: 5.7 });
  assert.match(r.motivo, /no compiten: Claude Sonnet 5\.5 \(42 %\)/);
  // también contra la banda de Neon en ahorro (Hydrogen es más barato y rinde medido)
  assert.equal(reparto("frontend", med, { perfil: "ahorro" }).modelo, "gemini-4-hydrogen-high");
});

test("con menos de 10 corridas nada cambia", () => {
  const med = medicion([["gemini-4-hydrogen", "high", "frontend", 5, 4], ["claude-sonnet-5-5", "high", "frontend", 5, 2], ["claude-opus-5-5", "high", "debug", 5, 0]]);
  for (const [tipo, x] of [["frontend", {}], ["debug", { excluir: ["neon", "argon"] }]] as const) {
    const a = reparto(tipo, SIN, x);
    const b = reparto(tipo, med, x);
    assert.equal(b.modelo, a.modelo, tipo);
    assert.ok(b.candidatos.every((c) => c.medido === undefined && !/rinde poco/.test(c.descartado_por ?? "")), tipo);
  }
});

test("con el mismo ok% medido, lo que no gasta cupo de Claude gana el empate", () => {
  const sinNeon = { excluir: ["neon"] };
  assert.equal(reparto("debug", SIN, sinNeon).modelo, "claude-opus-5-5"); // por puntaje ganaría Opus
  const r = reparto("debug", medicion([["claude-opus-5-5", "high", "debug", 20, 12], ["gemini-4-argon", "high", "debug", 20, 12]]), sinNeon);
  assert.equal(r.modelo, "gemini-4-argon-high");
  assert.match(r.motivo, /no gasta cupo de Claude/);
});

test("un modelo apagado en modelos.json nunca sale, aunque rinda mejor y lo demás quede fuera", () => {
  const med = medicion([
    ["gemini-4-hydrogen", "high", "frontend", 20, 20],
    ...(["claude-sonnet-5-5", "gemini-4-neon", "gemini-4-argon", "claude-fable-5-2"].map((m) => [m, "high", "frontend", 20, 0]) as Fila[]),
  ]);
  const r = reparto("frontend", med, { excluir: ["hydrogen"] });
  assert.notEqual(r.modelo, "gemini-4-hydrogen-high");
  assert.match(cand(r, "gemini-4-hydrogen-high").descartado_por ?? "", /excluido en modelos\.json/);
  // nada más tiene cupo: lo que rinde poco vuelve a entrar, y el motivo lo dice
  assert.ok(r.modelo, r.motivo);
  assert.match(r.motivo, /Ningún otro modelo tiene cupo/);
});
