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
const vent = (u: number, vuelve7 = 96) => [{ id: "5h", usado: 0.1, vuelve: en(3) }, { id: "7d", usado: u, vuelve: en(vuelve7) }];
const cuposCon = (claude: object[]) =>
  arch(
    JSON.stringify({
      version: 1,
      leido: AHORA,
      suscripciones: [
        { id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: claude },
        { id: "google", nombre: "Google AI Pro", grupos: [{ id: "gemini", nombre: "Gemini", ventanas: vent(0.1) }] },
      ],
    }),
  );
const CUPOS = cuposCon(vent(0.45));
// la semana de Claude va por debajo del ritmo y vuelve mañana: sin medición, Sonnet le gana a Hydrogen por el cupo que se perdería
const CUPOS_CLAUDE_SOBRA = cuposCon(vent(0.2, 24));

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
function reparto(tipo: string, med: string, modelos: object = {}, cupos = CUPOS): Sal {
  const r = spawnSync(path.join(BIN, "reparto"), ["--tipo", tipo, "--json"], {
    encoding: "utf8",
    env: {
      ...process.env, TZ: "UTC", TRAMA_REPARTO: "ts", REPARTO_CUPOS_FIJOS: cupos, REPARTO_AGY: "1", REPARTO_AHORA: AHORA,
      REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}', REPARTO_OPENCODE_FIJO: "[]",
      REPARTO_STATE: path.join(tmp, `estado${n++}`), REPARTO_CARGA_FIJA: "{}", REPARTO_MEDICION: med,
      REPARTO_AA: "0", REPARTO_AA_FOTO: "0", // la calidad de siempre, sin la foto de Artificial Analysis del repo
      TRAMA_MODELOS: arch(JSON.stringify({ version: 1, ...modelos })),
    },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout) as Sal;
}
const cand = (s: Sal, modelo: string) => s.candidatos.find((c) => c.modelo === modelo)!;

test("opus high con 15 % en 13 corridas no sale elegido en codigo-multi; en debug queda fuera por lo medido", () => {
  const med = medicion([["claude-opus-5-6", "high", "codigo-multi", 13, 2], ["claude-opus-5-6", "high", "debug", 13, 2]]);
  assert.notEqual(reparto("codigo-multi", med).modelo, "claude-opus-5-6");
  // debug no tiene la regla a mano de Opus: lo saca la regla general
  const soloOpus = { excluir: ["neon", "helium", "argon", "hydrogen", "sonnet", "fable"] };
  assert.equal(reparto("debug", SIN, soloOpus).modelo, "claude-opus-5-6");
  const d = reparto("debug", med, soloOpus);
  assert.notEqual(d.modelo, "claude-opus-5-6");
  assert.match(cand(d, "claude-opus-5-6").descartado_por ?? "", /rinde poco en debug: .*15 % de 13 corridas/);
});

test("hydrogen con 69 % le gana a sonnet con 42 % en frontend", () => {
  const med = medicion([["gemini-4-hydrogen", "high", "frontend", 13, 9], ["claude-sonnet-5-6", "high", "frontend", 50, 21]]);
  const sinNeon = { excluir: ["neon", "helium", "fable"] };
  assert.equal(reparto("frontend", SIN, sinNeon, CUPOS_CLAUDE_SOBRA).modelo, "claude-sonnet-5-6");
  const r = reparto("frontend", med, sinNeon, CUPOS_CLAUDE_SOBRA);
  assert.equal(r.modelo, "gemini-4-hydrogen-high");
  assert.deepEqual(cand(r, "gemini-4-hydrogen-high").medido, { n: 13, ok_pct: 69, pts: 5.7 });
  assert.match(r.motivo, /no compiten: Claude Sonnet 5\.6 \(42 %\)/);
  // con Neon (preferido de frontend, sin medir) y perfil ahorro: lo medido que rinde bien entra a su banda y Hydrogen es más barato
  assert.equal(reparto("frontend", SIN, { perfil: "ahorro" }).modelo, "gemini-4-neon-high");
  assert.equal(reparto("frontend", med, { perfil: "ahorro" }).modelo, "gemini-4-hydrogen-high");
});

test("con menos de 10 corridas nada cambia", () => {
  // con ok% de 50 o más: el historial por modelo de siempre (5 corridas, menos de 50 % resta) no entra y se ve sólo la regla nueva
  const med = medicion([["gemini-4-hydrogen", "high", "frontend", 5, 4], ["claude-sonnet-5-6", "high", "frontend", 9, 5], ["claude-opus-5-6", "high", "debug", 9, 5]]);
  for (const [tipo, x, c] of [["frontend", { excluir: ["neon", "helium", "fable"] }, CUPOS_CLAUDE_SOBRA], ["frontend", {}, CUPOS], ["debug", { excluir: ["neon", "helium", "argon", "hydrogen", "sonnet", "fable"] }, CUPOS]] as const) {
    const a = reparto(tipo, SIN, x, c);
    const b = reparto(tipo, med, x, c);
    assert.equal(b.modelo, a.modelo, tipo);
    assert.ok(b.candidatos.every((c) => c.medido === undefined && !/rinde poco/.test(c.descartado_por ?? "")), tipo);
  }
});

test("con el mismo ok% medido, lo que no gasta cupo de Claude gana el empate", () => {
  const x = { excluir: ["neon", "helium", "hydrogen", "sonnet", "fable"] };
  // con el piso de debug en 48 Argon también alcanza; con la semana de Claude sobrando y que vuelve mañana, por puntaje ganaría Opus
  assert.equal(reparto("debug", SIN, x, CUPOS_CLAUDE_SOBRA).modelo, "claude-opus-5-6");
  const r = reparto("debug", medicion([["claude-opus-5-6", "high", "debug", 20, 12], ["gemini-4-argon", "high", "debug", 20, 12]]), x, CUPOS_CLAUDE_SOBRA);
  assert.equal(r.modelo, "gemini-4-argon-high");
  assert.match(r.motivo, /no gasta cupo de Claude/);
});

test("un modelo apagado en modelos.json nunca sale, aunque rinda mejor y lo demás quede fuera", () => {
  const med = medicion([
    ["gemini-4-hydrogen", "high", "frontend", 20, 20],
    ...(["claude-sonnet-5-6", "agy:claude-sonnet-5-5", "gemini-4-neon", "gemini-4-argon", "claude-fable-5-2"].map((m) => [m, "high", "frontend", 20, 0]) as Fila[]),
  ]);
  const r = reparto("frontend", med, { excluir: ["hydrogen", "helium"] });
  assert.notEqual(r.modelo, "gemini-4-hydrogen-high");
  assert.match(cand(r, "gemini-4-hydrogen-high").descartado_por ?? "", /excluido en modelos\.json/);
  // nada más tiene cupo: lo que rinde poco vuelve a entrar, y el motivo lo dice
  assert.ok(r.modelo, r.motivo);
  assert.match(r.motivo, /Ningún otro modelo tiene cupo/);
});

test("en diseño el modelo más caro no sale solo; con preferido de la persona sí, y vuelve si no queda otro con cupo", () => {
  // Claude solo, y lo medido empuja al más caro: sin la regla saldría elegido
  const soloClaude = { excluir: ["neon", "helium", "argon", "hydrogen", "agy:*", "haiku"], peso_costo: 0 };
  const med = medicion([["claude-fable-5-2", "high", "diseno", 12, 12], ["claude-fable-5-2", "high", "debug", 12, 12]]);
  const r = reparto("diseno", med, soloClaude);
  assert.notEqual(r.modelo, "claude-fable-5-2", r.motivo);
  assert.match(cand(r, "claude-fable-5-2").descartado_por ?? "", /^el más caro para diseno: .* cuesta 7\.1 veces lo que Claude Sonnet 5\.6/);
  // en los otros tipos esa regla no corre, pero uno más caro y de menos calidad que otro con el mismo cupo tampoco sale (2026-12-24)
  const mejor = { ...soloClaude, calidad: { fable: 100 } };
  assert.match(cand(reparto("debug", med, soloClaude), "claude-fable-5-2").descartado_por ?? "", /es igual o mejor y no cuesta más/);
  const dbg = reparto("debug", med, mejor);
  assert.equal(dbg.modelo, "claude-fable-5-2", dbg.motivo + JSON.stringify(dbg.candidatos.map((c) => [c.modelo, (c as { calidad?: number }).calidad, c.descartado_por])) + "si es el mejor, los otros tipos como siempre");
  // sale del costo, no del nombre: con otros costos en modelos.json el que queda afuera es otro
  const alReves = reparto("diseno", med, { ...soloClaude, costo: { fable: 0.3, opus: 3, sonnet: 0.35 } });
  assert.equal(alReves.modelo, "claude-fable-5-2", alReves.motivo);
  assert.match(cand(alReves, "claude-opus-5-6").descartado_por ?? "", /^el más caro para diseno/);
  // lo que la persona puso de preferido se respeta
  assert.equal(reparto("diseno", med, { ...soloClaude, preferido_por_tipo: { diseno: "fable" } }).modelo, "claude-fable-5-2");
  // costos parecidos: nadie queda afuera
  assert.ok(reparto("diseno", med, { ...soloClaude, costo: { fable: 0.5, opus: 0.5, sonnet: 0.35 } }).candidatos.every((c) => !/^el más caro/.test(c.descartado_por ?? "")));
  // lo demás queda fuera: vuelve, y el motivo lo dice
  const vuelve = reparto("diseno", medicion([["claude-opus-5-6", "high", "diseno", 12, 0], ["claude-sonnet-5-6", "high", "diseno", 12, 0]]), mejor);
  assert.equal(vuelve.modelo, "claude-fable-5-2", vuelve.motivo);
  assert.match(vuelve.motivo, /Ningún otro modelo tiene cupo: entra .* aunque es el más caro para diseno/);
  // un solo modelo: no hay con qué comparar
  assert.equal(reparto("diseno", SIN, { excluir: [...soloClaude.excluir, "sonnet", "opus"] }).modelo, "claude-fable-5-2");
});
