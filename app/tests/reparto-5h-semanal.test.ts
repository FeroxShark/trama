// La ventana de 5 h y la semanal se tratan distinto (electron/cli/reparto.ts y cupo-ventana.ts, 2026-12-13):
// - 5 h = velocidad: no entra en el puntaje; llena y con el reinicio a ESPERA_MAX_H (2 h) o menos, el que gana sigue siendo el mismo
//   modelo y sale `espera` (pa lo deja en cola); con el reinicio más lejos, se descarta (lo de sin_cupo).
// - Semanal = presupuesto: la reserva del líder achica al acercarse el reinicio, min(reserva_lider, gasto del líder por hora × horas
//   activas hasta el reinicio); llena, va con otro proveedor y el motivo dice qué ventana frenó y cuándo vuelve.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gastoLiderDe } from "../electron/cli/reparto.ts";
import { esperaVentana, frenoDeVentanas, horaVuelve, textoLlena } from "../electron/cli/cupo-ventana.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const REPARTO = path.join(import.meta.dirname, "..", "..", "motor", "bin", "reparto");
const tmp = carpetaTemporal("reparto-5h-sem-");
after(() => rmSync(tmp, { recursive: true, force: true }));

// lunes 2026-10-26 11:23 UTC (los tests corren con TZ=UTC)
const AHORA = "2026-10-26T11:23:00Z";
const en = (h: number) => new Date(Date.parse(AHORA) + h * 3600_000).toISOString().replace(".000", "");
let n = 0;
const arch = (j: unknown) => {
  const f = path.join(tmp, `a${n++}`);
  writeFileSync(f, typeof j === "string" ? j : JSON.stringify(j));
  return f;
};

type V = { u5: number; h5: number; u7: number; h7: number };
const vents = (v: V) => [{ id: "5h", usado: v.u5, vuelve: en(v.h5) }, { id: "7d", usado: v.u7, vuelve: en(v.h7) }];
function cupos(o: { claude?: V; gemini?: V }): string {
  const subs: object[] = [];
  if (o.claude) subs.push({ id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: vents(o.claude) });
  if (o.gemini) subs.push({ id: "google", nombre: "Google AI Pro", grupos: [{ id: "gemini", nombre: "Gemini", ventanas: vents(o.gemini) }] });
  return arch({ version: 1, leido: AHORA, suscripciones: subs });
}
const GEMINI: V = { u5: 0.1, h5: 3, u7: 0.3, h7: 60 };
const SIN_MEDICION = arch("");

function correr(args: string[], fijos: string, modelos: object = {}, extra: Record<string, string> = {}) {
  const r = spawnSync(REPARTO, args, {
    encoding: "utf8",
    env: {
      ...process.env,
      TZ: "UTC",
      TRAMA_REPARTO: "ts",
      REPARTO_CUPOS_FIJOS: fijos,
      REPARTO_AGY: "1",
      REPARTO_CODEX: "0",
      REPARTO_CLAUDE: "1",
      REPARTO_AHORA: AHORA,
      REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}',
      REPARTO_OPENCODE_FIJO: "[]",
      REPARTO_STATE: path.join(tmp, `estado${n++}`),
      PA_STATE: path.join(tmp, `pa${n++}`),
      REPARTO_CARGA_FIJA: "{}",
      REPARTO_MEDICION: SIN_MEDICION,
      TRAMA_MODELOS: arch({ version: 1, ...modelos }),
      ...extra,
    },
  });
  assert.equal(r.status, 0, `${args.join(" ")}\n${r.stderr}\n${r.stdout}`);
  return r.stdout;
}
type Cand = { modelo: string; effort: string | null; descartado_por: string | null; puntaje: number | null; espera?: { ventana: string; vuelve: string; texto: string } };
type Sal = { modelo: string; effort: string | null; motivo: string; todo_lleno: boolean; candidatos: Cand[]; espera?: { ventana: string; vuelve: string; texto: string } };
const elegir = (tipo: string, fijos: string, modelos: object = {}, extra: Record<string, string> = {}) => JSON.parse(correr(["--tipo", tipo, "--json"], fijos, modelos, extra)) as Sal;
const claudes = (s: Sal) => s.candidatos.filter((c) => c.modelo.startsWith("claude-") && !/^calidad|Opus no arranca|es igual o mejor y no cuesta más/.test(c.descartado_por ?? ""));

test("(a) 4 % semanal libre con el reinicio en 37 min: la reserva del líder baja a ~1 % y Claude es elegible (perfil ahorro)", () => {
  const f = cupos({ claude: { u5: 0.2, h5: 3, u7: 0.96, h7: 37 / 60 }, gemini: GEMINI });
  const r = elegir("frontend", f, { perfil: "ahorro" });
  assert.ok(claudes(r).length > 0 && claudes(r).every((c) => c.descartado_por === null), JSON.stringify(claudes(r)));
  // con Claude como única suscripción con cupo, se elige Claude (no queda «todo lleno»)
  const solo = elegir("frontend", cupos({ claude: { u5: 0.2, h5: 3, u7: 0.96, h7: 37 / 60 } }), { perfil: "ahorro" }, { REPARTO_AGY: "0" });
  assert.ok(solo.modelo.startsWith("claude-"), solo.modelo);
  assert.equal(solo.todo_lleno, false);
  // --explicar muestra la reserva calculada con su cuenta
  const exp = correr(["--tipo", "frontend", "--explicar"], f, { perfil: "ahorro" });
  assert.match(exp, /Reserva para el líder \(semanal de Claude\): 0,9 % = el menor entre 35 % \(reserva_lider\) y 1,5 % por hora × 0,6 h activas hasta el reinicio \(gasto del líder: default: no hay historial de uso para medirlo\)\. En la de 5 h: 10 % fijo \(reserva_lider_5h\)\./);
});

test("(b) 4 % semanal libre con 3 días al reinicio: Claude no es elegible y va con otro proveedor, diciendo qué ventana y cuándo vuelve", () => {
  const f = cupos({ claude: { u5: 0.2, h5: 3, u7: 0.96, h7: 72 }, gemini: GEMINI });
  const r = elegir("frontend", f, { perfil: "ahorro" });
  assert.ok(claudes(r).length > 0 && claudes(r).every((c) => /reserva del líder: a Claude semanal le queda 4 % y se guarda el 35 %.*vuelve en 3 d 0 h \(jue 11:23\)/.test(c.descartado_por ?? "")), JSON.stringify(claudes(r)));
  assert.ok(r.modelo.startsWith("gemini-"), r.modelo);
  assert.match(r.motivo, /Claude semanal llena: vuelve jue 11:23, va con Gemini/);
  // la cuenta: 1,5 % × 72 h = 108 %, así que manda el tope del perfil
  const exp = correr(["--tipo", "frontend", "--explicar"], f, { perfil: "ahorro" });
  assert.match(exp, /Reserva para el líder \(semanal de Claude\): 35 % = el menor entre 35 % \(reserva_lider\) y 1,5 % por hora × 72,0 h activas/);
});

test("la reserva del líder escala con las horas activas: gasto_lider_por_hora de modelos.json y los días ausentes del plan", () => {
  // 10 h al reinicio con 2 %/h: se guarda el 20 %; con 15 % libre no alcanza, con 25 % sí
  const m = { perfil: "ahorro", gasto_lider_por_hora: 0.02 };
  const corto = elegir("frontend", cupos({ claude: { u5: 0.2, h5: 3, u7: 0.85, h7: 10 }, gemini: GEMINI }), m);
  assert.ok(claudes(corto).every((c) => /se guarda el 20 %.*lo que gasta el líder en 10 h activas hasta el reinicio; el tope es 35 %/.test(c.descartado_por ?? "")), JSON.stringify(claudes(corto)));
  const alcanza = elegir("frontend", cupos({ claude: { u5: 0.2, h5: 3, u7: 0.75, h7: 10 }, gemini: GEMINI }), m);
  assert.ok(claudes(alcanza).every((c) => c.descartado_por === null), JSON.stringify(claudes(alcanza)));
  // el json del ritmo lleva la cuenta
  const plan = JSON.parse(correr(["--plan", "ver", "--json"], cupos({ claude: { u5: 0.2, h5: 3, u7: 0.75, h7: 10 } }), m)) as { ritmo: { proveedor: string; reserva_lider: number; reserva_lider_tope?: number; gasto_lider_fuente?: string }[] };
  const fila = plan.ritmo.find((x) => x.proveedor === "claude")!;
  assert.equal(fila.reserva_lider, 0.2);
  assert.equal(fila.reserva_lider_tope, 0.35);
  assert.equal(fila.gasto_lider_fuente, "gasto_lider_por_hora de modelos.json");
  // mañana y pasado ausentes: de 60 h al reinicio sólo cuentan las de hoy (12 h 37 min) -> 1,5 % × 12,6 h = 19 %
  const estado = path.join(tmp, "estado-plan");
  mkdirSync(estado, { recursive: true });
  writeFileSync(path.join(estado, "plan.json"), JSON.stringify({ version: 1, ausente: ["2026-10-27", "2026-10-28"] }));
  const exp = correr(["--tipo", "frontend", "--explicar"], cupos({ claude: { u5: 0.2, h5: 3, u7: 0.5, h7: 60 } }), { perfil: "ahorro" }, { REPARTO_STATE: estado });
  assert.match(exp, /Reserva para el líder \(semanal de Claude\): 19 % = el menor entre 35 % \(reserva_lider\) y 1,5 % por hora × 12,6 h activas/);
});

test("el gasto del líder se mide en statusline/historial.jsonl, sin contar los tramos con un worker de Claude corriendo", () => {
  // unidad: 30 h sin workers con 15 puntos de suba -> 0,5 %/h; el tramo con worker (que sube 40) no cuenta
  const t0 = 1_800_000_000;
  const m = (h: number, sem: number) => ({ ts: t0 + h * 3600, sem, sem_reset: t0 + 200 * 3600 });
  const muestras = [m(0, 10), m(10, 15), m(20, 20), m(21, 60), m(41, 60)];
  const worker: [number, number][] = [[t0 + 20.5 * 3600, t0 + 20.8 * 3600]];
  const g = gastoLiderDe(muestras, worker);
  assert.ok(g, "con 40 h sin workers hay medición");
  assert.equal(g.horas, 40);
  assert.equal(g.porHora, 0.1 / 40);
  // con menos de 24 h sin workers no hay medición (vale el default)
  assert.equal(gastoLiderDe([m(0, 10), m(10, 15)], []), null);
  // un cambio de semana (otro sem_reset) no suma
  assert.equal(gastoLiderDe([m(0, 90), { ts: t0 + 30 * 3600, sem: 5, sem_reset: t0 + 400 * 3600 }], []), null);

  // integración: REPARTO_HISTORIAL y REPARTO_MEDICION de la prueba, 30 h sin workers con 9 puntos de suba -> 0,3 %/h
  const ahoraS = Date.parse(AHORA) / 1000;
  const reset = Date.parse(en(10)) / 1000;
  const hist = [0, 10, 20, 30].map((h, i) => JSON.stringify({ ts: ahoraS - (30 - h) * 3600, h5: 1, h5_reset: ahoraS + 3600, sem: 60 + 3 * i, sem_reset: reset })).join("\n");
  const exp = correr(["--tipo", "frontend", "--explicar"], cupos({ claude: { u5: 0.2, h5: 3, u7: 0.69, h7: 10 } }), { perfil: "ahorro" }, { REPARTO_HISTORIAL: arch(hist) });
  assert.match(exp, /Reserva para el líder \(semanal de Claude\): 3,0 % = el menor entre 35 % \(reserva_lider\) y 0,3 % por hora × 10,0 h activas hasta el reinicio \(gasto del líder: medido en 30 h sin workers de Claude de los últimos 14 días\)/);
});

test("(c) 5 h llena con el reinicio en 1 h: mismo modelo y effort que con la 5 h libre, y sale en cola hasta el reinicio", () => {
  for (const tipo of ["codigo-acotado", "debug", "lectura"]) {
    const libre = elegir(tipo, cupos({ claude: { u5: 0.1, h5: 3, u7: 0.3, h7: 72 }, gemini: GEMINI }));
    const media = elegir(tipo, cupos({ claude: { u5: 0.6, h5: 3, u7: 0.3, h7: 72 }, gemini: GEMINI }));
    const llena = elegir(tipo, cupos({ claude: { u5: 0.99, h5: 1, u7: 0.3, h7: 72 }, gemini: GEMINI }));
    // la 5 h no pesa: el puntaje y la elección no cambian con lo que se usó de ella
    assert.deepEqual([media.modelo, media.effort], [libre.modelo, libre.effort], `${tipo}: 5 h a medias`);
    assert.deepEqual([llena.modelo, llena.effort], [libre.modelo, libre.effort], `${tipo}: 5 h llena`);
    const p = (s: Sal) => s.candidatos.find((c) => c.modelo === "claude-sonnet-5-5")?.puntaje;
    assert.equal(p(media), p(libre), `${tipo}: el puntaje de Sonnet no depende de la 5 h`);
    if (libre.modelo.startsWith("claude-")) {
      assert.deepEqual(llena.espera, { ventana: "5h", vuelve: en(1), texto: "Claude 5 h llena: vuelve 12:23" });
      assert.match(llena.motivo, /Claude 5 h llena: vuelve 12:23, queda en cola con Claude/);
    } else assert.equal(llena.espera, undefined);
  }
  // codigo-acotado prefiere Haiku: con su 5 h llena y el reinicio en 1 h sigue siendo Haiku, en cola
  const r = elegir("codigo-acotado", cupos({ claude: { u5: 0.99, h5: 1, u7: 0.3, h7: 72 }, gemini: GEMINI }));
  assert.equal(r.modelo, "claude-haiku-5-5");
  assert.equal(r.espera?.ventana, "5h");
  assert.equal(r.todo_lleno, false);
  // la reserva del líder en 5 h (perfil ahorro: 10 % fija) cuenta como llena para los workers
  const reserva = elegir("frontend", cupos({ claude: { u5: 0.92, h5: 1.5, u7: 0.3, h7: 72 } }), { perfil: "ahorro" }, { REPARTO_AGY: "0" });
  assert.ok(reserva.modelo.startsWith("claude-"), reserva.modelo);
  assert.equal(reserva.espera?.texto, "Claude 5 h llena: vuelve 12:53");
});

test("(d) 5 h llena con el reinicio en 4 h: no espera, lo de sin_cupo (con «otro», otro proveedor y el motivo lo dice)", () => {
  const r = elegir("codigo-acotado", cupos({ claude: { u5: 0.99, h5: 4, u7: 0.3, h7: 72 }, gemini: GEMINI }));
  assert.ok(!r.modelo.startsWith("claude-"), r.modelo);
  assert.equal(r.espera, undefined);
  assert.ok(claudes(r).every((c) => /^ventana 5h llena \(99 % usado\), vuelve en 4 h \(15:23\)/.test(c.descartado_por ?? "")), JSON.stringify(claudes(r)));
  assert.match(r.motivo, /Claude 5 h llena: vuelve 15:23, va con Gemini/);
  // sin otro proveedor: todo lleno, y pa hace lo de sin_cupo
  const solo = elegir("codigo-acotado", cupos({ claude: { u5: 0.99, h5: 4, u7: 0.3, h7: 72 } }), {}, { REPARTO_AGY: "0" });
  assert.equal(solo.todo_lleno, true);
  assert.equal(solo.espera, undefined);
});

test("la semanal llena manda sobre la 5 h: con las dos llenas y la 5 h por volver, no espera", () => {
  const r = elegir("codigo-acotado", cupos({ claude: { u5: 0.99, h5: 1, u7: 0.99, h7: 1.5 }, gemini: GEMINI }));
  assert.ok(!r.modelo.startsWith("claude-"), r.modelo);
  assert.equal(r.espera, undefined);
  assert.match(r.motivo, /Claude semanal llena: vuelve 12:53, va con/);
});

test("agy con poco cupo de 5 h para código (agy_min_libre_5h) también espera si vuelve pronto", () => {
  const f = (h5: number) => cupos({ gemini: { u5: 0.8, h5, u7: 0.3, h7: 60 } });
  const pronto = elegir("codigo-multi", f(1), {}, { REPARTO_CLAUDE: "0" });
  assert.ok(pronto.modelo.startsWith("gemini-"), pronto.modelo);
  assert.equal(pronto.espera?.texto, "Gemini 5 h llena: vuelve 12:23");
  const lejos = elegir("codigo-multi", f(4), {}, { REPARTO_CLAUDE: "0" });
  assert.equal(lejos.espera, undefined);
  assert.ok(lejos.candidatos.some((c) => /^poco cupo en agy: .*vuelve en 4 h \(15:23\)/.test(c.descartado_por ?? "")));
});

test("(e) los textos dicen la ventana y la hora: hoy «14:30», en la semana «lun 12:00», más lejos «dd/mm»", () => {
  const ahora = new Date(2026, 9, 26, 11, 23); // lunes, hora local
  assert.equal(horaVuelve(new Date(2026, 9, 26, 14, 30), ahora), "14:30");
  assert.equal(horaVuelve(new Date(2026, 9, 27, 9, 5), ahora), "mar 09:05");
  assert.equal(horaVuelve(new Date(2026, 9, 31, 12, 0), ahora), "sáb 12:00");
  assert.equal(horaVuelve(new Date(2026, 10, 2, 12, 0), ahora), "02/11 12:00"); // a una semana: con fecha, no «lun»
  const jueves = new Date(2026, 9, 29, 18, 0);
  assert.equal(textoLlena("5h", new Date(2026, 9, 29, 20, 30).toISOString(), jueves), "5 h llena: vuelve 20:30");
  assert.equal(textoLlena("7d", new Date(2026, 10, 2, 12, 0).toISOString(), jueves), "semanal llena: vuelve lun 12:00");
  assert.equal(textoLlena("7d", null, ahora), "semanal llena: no se sabe cuándo vuelve");
  // esperar: 5 h hasta 2 h; la semanal sólo con Claude pedido con -m; sin hora, nunca
  const a = new Date(Date.parse(AHORA));
  assert.equal(esperaVentana("5h", en(1), a), true);
  assert.equal(esperaVentana("5h", en(2), a), true);
  assert.equal(esperaVentana("5h", en(2.1), a), false);
  assert.equal(esperaVentana("7d", en(1), a), false);
  assert.equal(esperaVentana("7d", en(1), a, true), true);
  assert.equal(esperaVentana("7d", en(3), a, true), false);
  assert.equal(esperaVentana("5h", null, a), false);
  assert.equal(esperaVentana("5h", en(-0.5), a), false); // la hora ya pasó: el dato es viejo, la ventana ya volvió
  // la ventana que frena según --tabla: de las llenas, la que vuelve más tarde
  assert.deepEqual(frenoDeVentanas([{ id: "5h", libre: 0.01, vuelve: en(1) }, { id: "7d", libre: 0.5, vuelve: en(50) }]), { ventana: "5h", vuelve: en(1) });
  assert.deepEqual(frenoDeVentanas([{ id: "5h", libre: 0.01, vuelve: en(1) }, { id: "7d", libre: 0.0, vuelve: en(50) }]), { ventana: "7d", vuelve: en(50) });
  assert.equal(frenoDeVentanas([{ id: "5h", libre: 0.5, vuelve: en(1) }]), null);
});

test("modelos.json: reserva_lider_5h y gasto_lider_por_hora fuera de rango se rechazan con una línea", () => {
  for (const malo of [{ reserva_lider_5h: 1.5 }, { gasto_lider_por_hora: -1 }, { gasto_lider_por_hora: "1,5" }]) {
    const r = spawnSync(REPARTO, ["--tipo", "lectura", "--json"], {
      encoding: "utf8",
      env: { ...process.env, TZ: "UTC", TRAMA_REPARTO: "ts", REPARTO_CUPOS_FIJOS: cupos({ claude: { u5: 0.1, h5: 3, u7: 0.3, h7: 72 } }), REPARTO_AGY: "0", REPARTO_CODEX: "0", REPARTO_AHORA: AHORA, REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}', REPARTO_OPENCODE_FIJO: "[]", REPARTO_STATE: path.join(tmp, `estado${n++}`), REPARTO_CARGA_FIJA: "{}", REPARTO_MEDICION: SIN_MEDICION, TRAMA_MODELOS: arch({ version: 1, ...malo }) },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, new RegExp(`no va \\(${Object.keys(malo)[0]} `), r.stderr);
  }
});
