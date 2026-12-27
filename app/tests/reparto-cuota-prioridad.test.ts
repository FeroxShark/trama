// Priorización por cupo y correcciones en `reparto` (electron/cli/reparto.ts y reparto-costo.ts):
// 1. La holgura de la semanal manda; la ventana de 5 h no pesa (2026-12-13: es velocidad; llena, hace esperar su reinicio, ver
//    reparto-5h-semanal.test.ts).
// 2. Una semana recién reiniciada (168 h, 99 % libre) no pierde en urgencia contra otra a mitad de semana con menos cuota.
// 3. ChatGPT / Codex aparece en `--plan ver`, `pa --plan ver`, `--tipo --json` (`ritmo`), `avisosDeUso` y `--explicar`.
// 4. `textoPlan` y `--explicar` aclaran `reserva_lider` cuando `usado_w !== usado`.
// 5. `costo_usd = 0` en medicion.tsv no vuelve `costo_real = 0` a un modelo pago; `malHistorial` nunca sube `utilDe`; `--resumen` ya no dice que `pa` no lanza Codex.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { leerMedicion, muestra, PESOS, pesoDe } from "../electron/cli/reparto-costo.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const BIN = path.join(import.meta.dirname, "..", "..", "motor", "bin");
const tmp = carpetaTemporal("reparto-cuota-prio-");
after(() => rmSync(tmp, { recursive: true, force: true }));

const AHORA = "2026-10-26T12:00:00Z";
const en = (h: number) => new Date(Date.parse(AHORA) + h * 3600_000).toISOString().replace(".000", "");
let n = 0;
const arch = (j: object | string, ext = "json") => {
  const f = path.join(tmp, `a${n++}.${ext}`);
  writeFileSync(f, typeof j === "string" ? j : JSON.stringify(j));
  return f;
};

type VentCfg = { u5: number; u7: number; h5?: number; h7?: number };
const vents = ({ u5, u7, h5 = 3, h7 = 72 }: VentCfg) => [
  { id: "5h", usado: u5, vuelve: en(h5) },
  { id: "7d", usado: u7, vuelve: en(h7) },
];

type CuposOpciones = { claude?: VentCfg; codex?: VentCfg; gemini?: VentCfg };
function cupos(o: CuposOpciones): string {
  const subs: object[] = [];
  if (o.claude) subs.push({ id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: vents(o.claude) });
  if (o.gemini) {
    subs.push({
      id: "google",
      nombre: "Google AI Pro",
      grupos: [{ id: "gemini", nombre: "Gemini", ventanas: vents(o.gemini) }],
    });
  }
  if (o.codex) {
    subs.push({
      id: "openai",
      nombre: "ChatGPT",
      grupos: [{ id: "codex", nombre: "Codex", ventanas: vents(o.codex) }],
    });
  }
  return arch({ version: 1, leido: AHORA, suscripciones: subs });
}

const SIN_MEDICION = arch("", "tsv");
function correr(args: string[], fijos: string, modelos: object = {}, extra: Record<string, string> = {}) {
  const r = spawnSync(path.join(BIN, "reparto"), args, {
    encoding: "utf8",
    env: {
      ...process.env,
      TZ: "UTC",
      TRAMA_REPARTO: "ts",
      REPARTO_CUPOS_FIJOS: fijos,
      REPARTO_AGY: extra.REPARTO_AGY ?? "1",
      REPARTO_CODEX: extra.REPARTO_CODEX ?? "1",
      REPARTO_CLAUDE: "1",
      REPARTO_AHORA: AHORA,
      REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}',
      REPARTO_OPENCODE_FIJO: "[]",
      REPARTO_STATE: path.join(tmp, `estado${n++}`),
      PA_STATE: path.join(tmp, `pa${n++}`),
      REPARTO_CARGA_FIJA: extra.REPARTO_CARGA_FIJA ?? "{}",
      REPARTO_MEDICION: extra.REPARTO_MEDICION ?? SIN_MEDICION,
      TRAMA_MODELOS: arch({ version: 1, ...modelos }),
      ...extra,
    },
  });
  assert.equal(r.status, 0, `${args.join(" ")}\n${r.stderr}\n${r.stdout}`);
  return r;
}

type Cand = { modelo: string; puntaje: number | null; descartado_por: string | null; costo_real?: number; usd_por_exito?: number };
type Ritmo = { suscripcion: string; proveedor: string; nombre: string; grupo: string | null; ventana: string; usado: number; usado_w: number; reserva_lider: number | null };
type Sal = { modelo: string; motivo: string; avisos: string[]; candidatos: Cand[]; ritmo: Ritmo[] };
const elegir = (tipo: string, fijos: string, modelos: object = {}, extra: Record<string, string> = {}) =>
  JSON.parse(correr(["--tipo", tipo, "--json"], fijos, modelos, extra).stdout) as Sal;

test("Claude 7d sano (58 % libre) contra Codex o Gemini con mucha más semanal libre: ganan Codex o Gemini en equilibrado y ahorro", () => {
  // Claude: 42 % usado 7d (58 % libre, vuelve en 72 h -> esperado 57 %), 75 % usado 5h (25 % libre)
  // Codex recién reiniciado: 1 % usado 7d (99 % libre, 168 h), 9 % usado 5h (91 % libre)
  const conCodex = cupos({ claude: { u7: 0.42, h7: 72, u5: 0.75 }, codex: { u7: 0.01, h7: 168, u5: 0.09 } });
  for (const perfil of ["equilibrado", "ahorro"]) {
    for (const tipo of ["codigo-multi", "codigo-acotado"]) {
      const r = elegir(tipo, conCodex, { perfil }, { REPARTO_AGY: "0" });
      assert.ok(r.modelo.startsWith("codex:"), `${perfil}/${tipo}: esperaba Codex, salió ${r.modelo} — ${r.motivo}`);
    }
  }
  // Con Gemini (93 % 7d / 90 % 5h) en vez de Codex: también gana la semanal más holgada
  const conGemini = cupos({ claude: { u7: 0.42, h7: 72, u5: 0.75 }, gemini: { u7: 0.07, h7: 120, u5: 0.1 } });
  for (const perfil of ["equilibrado", "ahorro"]) {
    for (const tipo of ["codigo-multi", "codigo-acotado"]) {
      const r = elegir(tipo, conGemini, { perfil }, { REPARTO_CODEX: "0" });
      assert.ok(r.modelo.startsWith("gemini-"), `${perfil}/${tipo}: esperaba Gemini, salió ${r.modelo} — ${r.motivo}`);
    }
  }
  // En ahorro, incluso con ambos en Nivel 1 (5h >= 50 %), Codex con mucha más cuota libre (91 % vs 58 %) no queda tapado por el peso de API
  const ambosSanos = cupos({ claude: { u7: 0.42, h7: 100, u5: 0.4 }, codex: { u7: 0.01, h7: 168, u5: 0.09 } });
  const rAh = elegir("codigo-multi", ambosSanos, { perfil: "ahorro", reserva_lider: 0 }, { REPARTO_AGY: "0" });
  assert.ok(rAh.modelo.startsWith("codex:"), `esperaba Codex, salió ${rAh.modelo} — ${rAh.motivo}`);
  assert.match(rAh.motivo, /Perfil ahorro:.*cuota libre/);
});

test("cuando 7d SÍ es problema, el semanal manda por encima de la 5h en equilibrado y ahorro", () => {
  // Codex con semanal bajo y por encima del ritmo (85 % usado -> 15 % libre) aunque su 5h está vacía (95 % libre)
  // Claude con semanal sano (30 % usado -> 70 % libre) aunque su 5h está apretada (70 % usado -> 30 % libre)
  const codexMal7d = cupos({ claude: { u7: 0.3, h7: 96, u5: 0.7 }, codex: { u7: 0.85, h7: 96, u5: 0.05 } });
  for (const perfil of ["equilibrado", "ahorro"]) {
    const r = elegir("codigo-multi", codexMal7d, { perfil, reserva_lider: 0 }, { REPARTO_AGY: "0" });
    assert.ok(r.modelo.startsWith("claude-"), `${perfil}: semanal manda sobre 5h, salió ${r.modelo} — ${r.motivo}`);
  }
  // Caso simétrico: Claude con semanal bajo (15 % libre) y 5h vacía vs Codex con semanal sano (70 % libre) y 5h al 30 %
  const claudeMal7d = cupos({ claude: { u7: 0.85, h7: 96, u5: 0.05 }, codex: { u7: 0.3, h7: 96, u5: 0.7 } });
  for (const perfil of ["equilibrado", "ahorro"]) {
    const r = elegir("codigo-multi", claudeMal7d, { perfil }, { REPARTO_AGY: "0" });
    assert.ok(r.modelo.startsWith("codex:"), `${perfil}: semanal manda sobre 5h, salió ${r.modelo} — ${r.motivo}`);
  }
});

test("un proveedor recién reiniciado (99 % 7d a 168 h, 91 % 5h) no pierde en urgencia contra otro a mitad de semana (58 % 7d a 72 h)", () => {
  const f = cupos({ claude: { u7: 0.42, h7: 72, u5: 0.4 }, codex: { u7: 0.01, h7: 168, u5: 0.09 } });
  const tabla = JSON.parse(correr(["--tabla", "--json"], f, {}, { REPARTO_AGY: "0" }).stdout) as { modelos: { id: string; urgencia: number }[] };
  const claude = tabla.modelos.find((m) => m.id === "claude-sonnet-5-6")!;
  const codex = tabla.modelos.find((m) => m.id.startsWith("codex:gpt-6.1-sol"))!;
  assert.ok(codex && claude, "ambos figuran en --tabla");
  assert.ok(codex.urgencia > claude.urgencia + 0.2, `Codex recién reiniciado (${codex.urgencia}) debe superar a Claude (${claude.urgencia})`);
});

test("banda del preferido se suelta si el preferido ya tiene carga y otra suscripción holgada está libre", () => {
  // Gemini (Neon) con 1 worker activo y 75 % libre; Codex libre con 0 workers y 91 % libre
  const f = cupos({ gemini: { u7: 0.25, h7: 96, u5: 0.25 }, codex: { u7: 0.01, h7: 168, u5: 0.09 } });
  const r = elegir("codigo-multi", f, { perfil: "equilibrado" }, { REPARTO_CARGA_FIJA: '{"gemini": 1}' });
  assert.ok(r.modelo.startsWith("codex:"), `esperaba que Codex relevara a Gemini cargado, salió ${r.modelo} — ${r.motivo}`);
});

test("ChatGPT / Codex aparece en --plan ver, pa --plan ver, --tipo --json (ritmo), avisosDeUso y --explicar", () => {
  const f = cupos({ claude: { u7: 0.42, h7: 72, u5: 0.2 }, codex: { u7: 0.3, h7: 96, u5: 0.9 } });
  // --plan ver
  const plan = correr(["--plan", "ver"], f, {}, { REPARTO_AGY: "0" }).stdout;
  assert.match(plan, /Ritmo ChatGPT – codex semanal: usado 30 %, esperado 43 %/);
  // pa --plan ver
  const paPlan = spawnSync(path.join(BIN, "pa"), ["--plan", "ver"], {
    encoding: "utf8",
    env: {
      ...process.env,
      TZ: "UTC",
      TRAMA_REPARTO: "ts",
      PA_STATE: path.join(tmp, `pa-plan-${n++}`),
      REPARTO_STATE: path.join(tmp, `rep-plan-${n++}`),
      REPARTO_CUPOS_FIJOS: f,
      REPARTO_AHORA: AHORA,
      REPARTO_AGY: "0",
      REPARTO_CODEX: "1",
      REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}',
      REPARTO_OPENCODE_FIJO: "[]",
      TRAMA_MODELOS: arch({ version: 1 }),
    },
  });
  assert.equal(paPlan.status, 0, paPlan.stderr);
  assert.match(paPlan.stdout, /Ritmo ChatGPT – codex semanal: usado 30 %/);
  // --tipo --json: ritmo + avisos (5h de Codex al 90 % >= 85 %)
  const j = elegir("codigo-multi", f, {}, { REPARTO_AGY: "0" });
  const rtCodex = j.ritmo.find((r) => r.proveedor === "openai" && r.grupo === "codex");
  assert.ok(rtCodex, `falta Codex en ritmo: ${JSON.stringify(j.ritmo)}`);
  assert.equal(rtCodex.ventana, "7d");
  assert.ok(j.avisos.some((a) => /Codex de 5 h al 90 %/.test(a)), `falta aviso de Codex 5h: ${JSON.stringify(j.avisos)}`);
  // --tipo --explicar: ritmo + ventanas reales (nunca "sin ventanas")
  const exp = correr(["--tipo", "codigo-multi", "--explicar"], f, {}, { REPARTO_AGY: "0" }).stdout;
  assert.match(exp, /Ritmo ChatGPT – codex semanal:/);
  assert.match(exp, /ChatGPT – Codex: 5h 10 % libre \(vuelve en 3 h\), 7d 70 % libre/);
  assert.doesNotMatch(exp, /ChatGPT: sin ventanas/);
});

test("textoPlan y --explicar aclaran la reserva del líder cuando usado_w !== usado", () => {
  // 42 % usado con 72 h restantes (esperado 57 %) y reserva_lider 35 % -> 65 % del cupo de workers -> 1,1×
  const f = cupos({ claude: { u7: 0.42, h7: 72, u5: 0.2 } });
  const planAhorro = correr(["--plan", "ver"], f, { perfil: "ahorro" }, { REPARTO_AGY: "0", REPARTO_CODEX: "0" }).stdout;
  assert.match(planAhorro, /usado 42 % \(65 % del cupo de workers, reserva líder 35 %\), esperado 57 % -> 1,1×/);
  const expAhorro = correr(["--tipo", "codigo-multi", "--explicar"], f, { perfil: "ahorro" }, { REPARTO_AGY: "0", REPARTO_CODEX: "0" }).stdout;
  assert.match(expAhorro, /usado 42 % \(65 % del cupo de workers, reserva líder 35 %\), esperado 57 % -> 1,1×/);
  // Sin reserva (equilibrado): el formato queda igual que antes
  const planEq = correr(["--plan", "ver"], f, { perfil: "equilibrado" }, { REPARTO_AGY: "0", REPARTO_CODEX: "0" }).stdout;
  assert.match(planEq, /usado 42 %, esperado 57 %/);
  assert.doesNotMatch(planEq, /reserva líder/);
});

test("costo_usd = 0 en medicion.tsv no deja en costo_real = 0 a modelos pagos de agy/codex, y PESOS incluye terra", () => {
  assert.equal(PESOS.terra, 0.3);
  assert.equal(pesoDe("terra"), 0.3);
  const header = "fecha\tid\tproyecto\tmodelo\teffort\tleer\tseguir\tis_error\tnum_turns\tduration_s\ttokens\tcosto_usd\tbien\tplan\tcompactaciones\tautocompact\torigen\tcache_read\tcache_creation\tephemeral_1h\tephemeral_5m\ttipo\tintegrada\tretrabajo\tcuenta\n";
  const fila = (id: string, modelo: string, effort: string, costo: string) =>
    `2026-10-20T10:00:00+00:00\t${id}\tproy\t${modelo}\t${effort}\t0\t0\tfalse\t10\t5\t1000\t${costo}\t\t\t0\t\t\t\t\t\t\tcodigo-multi\t1\t0\t\n`;
  let tsv = header;
  for (let i = 0; i < 10; i++) tsv += fila(`op${i}`, "claude-opus-5-6", "high", "4.00");
  for (let i = 0; i < 10; i++) tsv += fila(`cx${i}`, "codex:gpt-6.1-sol", "high", "0");
  for (let i = 0; i < 10; i++) tsv += fila(`ne${i}`, "gemini-4-neon", "high", "0");
  const filas = leerMedicion(tsv);
  // costo_usd = 0 no suma muestra de costo, pero sí conserva dato/ok
  const mSol = muestra(filas, { tipo: "codigo-multi", modelo: "codex:gpt-6.1-sol", effort: "high" }, "2026-08-27");
  assert.equal(mSol.n, 0);
  assert.equal(mSol.dato, 10);
  const med = arch(tsv, "tsv");
  const f = cupos({ claude: { u7: 0.3, h7: 96, u5: 0.2 }, gemini: { u7: 0.2, h7: 96, u5: 0.2 }, codex: { u7: 0.2, h7: 96, u5: 0.2 } });
  const r = elegir("codigo-multi", f, { perfil: "agresivo" }, { REPARTO_MEDICION: med });
  const sol = r.candidatos.find((c) => c.modelo === "codex:gpt-6.1-sol-high")!;
  const neon = r.candidatos.find((c) => c.modelo === "gemini-4-neon-high")!;
  assert.ok(sol && typeof sol.costo_real === "number" && sol.costo_real > 0, `Codex Sol no debe quedar en $0: ${JSON.stringify(sol)}`);
  assert.equal(sol.usd_por_exito, undefined);
  assert.ok(neon && typeof neon.costo_real === "number" && neon.costo_real > 0, `Gemini Neon no debe quedar en $0: ${JSON.stringify(neon)}`);
  assert.equal(neon.usd_por_exito, undefined);
});

test("un modelo sobrecalificado con mal historial no recibe puntaje extra por utilDe", () => {
  // En codigo-acotado (piso haiku = 43 AA), Opus (58 AA) tiene penalidad PESO_SOBRA: antes malHistorial lo subía a utilDe(43, 43) (+9 pts)
  const header = "fecha\tid\tproyecto\tmodelo\teffort\tleer\tis_error\ttipo\tbien\tintegrada\tretrabajo\n";
  let tsv = header;
  // 6 corridas de Opus en codigo-acotado, sólo 2 sin retrabajo (33 % < 50 %) -> malHistorial
  for (let i = 0; i < 6; i++) tsv += `2026-10-20T10:00:00+00:00\top${i}\tp\tclaude-opus-5-6\tmedium\t0\tfalse\tcodigo-acotado\t\t1\t${i < 2 ? 0 : 1}\n`;
  const medMalo = arch(tsv, "tsv");
  const f = cupos({ claude: { u7: 0.3, h7: 96, u5: 0.2 } });
  const sin = elegir("codigo-acotado", f, { perfil: "equilibrado" }, { REPARTO_AGY: "0", REPARTO_CODEX: "0" });
  const con = elegir("codigo-acotado", f, { perfil: "equilibrado" }, { REPARTO_AGY: "0", REPARTO_CODEX: "0", REPARTO_MEDICION: medMalo });
  const pSin = sin.candidatos.find((c) => c.modelo === "claude-opus-5-6")!.puntaje!;
  const pCon = con.candidatos.find((c) => c.modelo === "claude-opus-5-6")!.puntaje!;
  // Con 33 % ok, castigo ≈ 6,67 pts; sin el bug de utilDe debe bajar al menos 6 pts (antes subía +2,3 pts!)
  assert.ok(pCon < pSin - 6, `Opus con mal historial (${pCon}) debe bajar frente a sin historial (${pSin})`);
});

test("reparto --resumen ya no dice 'pa todavía no lo lanza' para modelos de Codex", () => {
  const f = cupos({ claude: { u7: 0.2, h7: 96, u5: 0.2 }, codex: { u7: 0.1, h7: 120, u5: 0.1 } });
  const out = correr(["--resumen"], f, {}, { REPARTO_AGY: "0", REPARTO_CODEX: "1" }).stdout;
  assert.match(out, /-m codex:gpt-6\.1-sol-high /);
  assert.match(out, /cupo de Codex/);
  assert.doesNotMatch(out, /todavía no lo lanza/);
});

// Con la semana recién reiniciada, un 14 % usado ya daba 1,4× el ritmo (el esperado mínimo es 10 %) y le restaba puntos a lo que más cupo tenía.
test("una semana recién reiniciada con 14 % usado no resta por ritmo; a mitad de semana el exceso sí resta", () => {
  const ritmoPts = (codex: VentCfg) => {
    const r = elegir("codigo-acotado", cupos({ claude: { u5: 0.2, u7: 0.5 }, codex }), { perfil: "ahorro" });
    return (r.candidatos.find((c) => c.modelo.startsWith("codex:") && !c.descartado_por) as Cand & { ritmo_pts?: number }).ritmo_pts ?? 0;
  };
  assert.equal(Math.abs(ritmoPts({ u5: 0.1, u7: 0.14, h7: 163 })), 0);
  assert.ok(ritmoPts({ u5: 0.1, u7: 0.8, h7: 72 }) < -10);
});

test("la ventana de 5 h no pesa en el puntaje (2026-12-13): apretada o libre, vuelva en minutos o en horas, el puntaje es el mismo", () => {
  const puntaje = (u5: number, h5: number) =>
    elegir("codigo-acotado", cupos({ claude: { u5: 0.2, u7: 0.5 }, codex: { u5, u7: 0.12, h5, h7: 163 } }), { perfil: "ahorro" }).candidatos.find((c) => c.modelo.startsWith("codex:") && !c.descartado_por)!.puntaje!;
  assert.equal(puntaje(0.72, 0.4), puntaje(0.72, 4));
  assert.equal(puntaje(0.72, 4), puntaje(0.05, 4));
});
