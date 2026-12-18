// ¿Entra la tarea en lo que queda? (cli/gasto-cupo.ts y reparto.ts, 2026-12-17). Casos reales:
// - 12/12: una tarea larga fue a Codex con 8 % libre en la ventana de 5 h y se cortó a los 535 s.
// - 13/11: tres workers juntos fueron a agy con la semanal en 0 % libre.
// Y las tandas: cada corrida viva o recién asignada reserva su estimado, una sola vez.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { repartoProceso } from "../electron/cli/pa/programas.ts";
import { estimar, PISO_CORTO, PISO_LARGO, reservado, sinAnotadas, type MuestraCupo } from "../electron/cli/gasto-cupo.ts";

const REPARTO = path.join(import.meta.dirname, "..", "electron", "cli", "reparto.ts");
const tmp = mkdtempSync(path.join(os.tmpdir(), "reparto-entra-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const AHORA = "2026-12-12T12:00:00Z";
const en = (h: number) => new Date(Date.parse(AHORA) + h * 3600_000).toISOString().replace(".000", "");
const vents = (u5: number, u7: number, h5 = 4) => [{ id: "5h", usado: u5, vuelve: en(h5) }, { id: "7d", usado: u7, vuelve: en(80) }];
const codex = (u5: number, u7: number, h5 = 4) => ({ id: "openai", nombre: "ChatGPT", grupos: [{ id: "codex", nombre: "Codex", ventanas: vents(u5, u7, h5) }] });
const google = (u5: number, u7: number) => ({ id: "google", nombre: "Google AI Pro", grupos: ["gemini", "claude-gpt", "gemini-4-argon"].map((id) => ({ id, nombre: id, ventanas: vents(u5, u7) })) });
const claude = (u5: number, u7: number) => ({ id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: vents(u5, u7) });

function mundo(subs: object[], extra: Record<string, string> = {}) {
  const raiz = path.join(tmp, `m${n++}`);
  mkdirSync(path.join(raiz, "estado"), { recursive: true });
  writeFileSync(path.join(raiz, "cupos.json"), JSON.stringify({ version: 1, leido: AHORA, suscripciones: subs }));
  writeFileSync(path.join(raiz, "modelos.json"), JSON.stringify({ version: 1, agy_min_libre_5h: 0 }));
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PA_|REPARTO_|TRAMA_|CODEX_)/.test(k) && k !== "STATE"));
  const env = {
    ...base, HOME: raiz, TZ: "UTC", REPARTO_CUPOS_FIJOS: path.join(raiz, "cupos.json"), REPARTO_AHORA: AHORA, REPARTO_STATE: path.join(raiz, "estado"), PA_STATE: path.join(raiz, "pa"),
    REPARTO_AGY: "1", REPARTO_CLAUDE: "1", REPARTO_DSH: "0", REPARTO_OPENCODE: "0", REPARTO_AA: "0", REPARTO_AA_FOTO: "0", REPARTO_AA_SUPLEMENTO: "0",
    TRAMA_MODELOS: path.join(raiz, "modelos.json"), REPARTO_MEDICION: path.join(raiz, "no-hay.tsv"), ...extra,
  };
  const correr = (...args: string[]) => spawnSync(process.execPath, [REPARTO, ...args], { encoding: "utf8", env });
  const elegir = (tipo: string) => JSON.parse(correr("--tipo", tipo, "--json").stdout) as Sal;
  return { raiz, env, correr, elegir };
}
type Cand = { modelo: string; grupo: string; descartado_por: string | null; espera?: { texto: string } };
type Sal = { modelo: string; motivo: string; todo_lleno: boolean; candidatos: Cand[]; espera?: { texto: string } };
const delGrupo = (s: Sal, g: string) => s.candidatos.filter((c) => c.grupo === g && !/^calidad|sólo a pedido|Opus no arranca/.test(c.descartado_por ?? ""));

test("12/12: una tarea larga no va a Codex con 8 % libre en la ventana de 5 h; una corta sí entra", () => {
  const m = mundo([codex(0.92, 0.3), claude(0.1, 0.3)]);
  const r = m.elegir("codigo-multi");
  assert.doesNotMatch(r.modelo, /^codex:/);
  const cs = delGrupo(r, "codex");
  assert.ok(cs.length && cs.every((c) => /^no entra: a Codex le queda 8 % de la ventana de 5 h y codigo-multi gasta ~15 % \(piso fijo/.test(c.descartado_por ?? "")), JSON.stringify(cs));
  assert.match(r.motivo, /Codex: no entra codigo-multi en la ventana de 5 h/);
  assert.ok(delGrupo(m.elegir("codigo-acotado"), "codex").some((c) => c.descartado_por === null), "corta: piso de 5 %");
  assert.match(m.correr("--tipo", "codigo-multi", "--explicar").stdout, /no entra: a Codex/);
});

test("si la ventana de 5 h vuelve pronto, sigue valiendo la cola: mismo modelo, con espera", () => {
  const r = mundo([codex(0.92, 0.3, 1)], { REPARTO_CLAUDE: "0", REPARTO_AGY: "0" }).elegir("codigo-multi");
  assert.match(r.modelo, /^codex:/);
  assert.match(r.espera?.texto ?? "", /no alcanza para codigo-multi.*vuelve 13:00/);
});

test("13/11: con la semanal de agy en 0 % libre no va ninguno de los tres", () => {
  const m = mundo([google(0, 1), claude(0.1, 0.3)], { REPARTO_RESERVAR: "1" });
  for (let i = 0; i < 3; i++) assert.match(m.elegir("codigo-multi").modelo, /^claude-/);
});

test("tanda de 3: cada asignada reserva su estimado y la tercera ya no entra en Codex", () => {
  const m = mundo([codex(0.6, 0.3)], { REPARTO_CLAUDE: "0", REPARTO_AGY: "0", REPARTO_RESERVAR: "1" });
  const tres = [1, 2, 3].map(() => m.elegir("codigo-multi"));
  assert.deepEqual(tres.map((r) => r.todo_lleno), [false, false, true], "40 % libre: entran dos de 15 %");
  assert.match(delGrupo(tres[2]!, "codex")[0]!.descartado_por ?? "", /30 % reservado por 2 workers en curso/);
});

test("tanda lanzada a la vez (tres procesos): tampoco cuentan todos con el mismo cupo", async () => {
  const { spawn } = await import("node:child_process");
  const m = mundo([codex(0.6, 0.3)], { REPARTO_CLAUDE: "0", REPARTO_AGY: "0", REPARTO_RESERVAR: "1" });
  const env = { ...process.env, HOME: m.raiz, REPARTO_CUPOS_FIJOS: path.join(m.raiz, "cupos.json"), REPARTO_AHORA: AHORA, REPARTO_STATE: path.join(m.raiz, "estado"), PA_STATE: path.join(m.raiz, "pa"), REPARTO_AGY: "0", REPARTO_CLAUDE: "0", REPARTO_DSH: "0", REPARTO_OPENCODE: "0", REPARTO_AA: "0", REPARTO_AA_FOTO: "0", TRAMA_MODELOS: path.join(m.raiz, "modelos.json"), REPARTO_MEDICION: path.join(m.raiz, "no"), REPARTO_RESERVAR: "1", REPARTO_CARGA_FIJA: "" };
  const uno = () => new Promise<Sal>((si) => {
    const h = spawn(process.execPath, [REPARTO, "--tipo", "codigo-multi", "--json"], { env, windowsHide: true });
    let s = "";
    h.stdout.on("data", (d) => (s += d));
    h.on("close", () => si(JSON.parse(s) as Sal));
  });
  const rs = await Promise.all([uno(), uno(), uno()]);
  assert.equal(rs.filter((r) => r.todo_lleno).length, 1);
});

test("una corrida viva reserva según su tipo y su arranque; la muerta no", () => {
  const m = mundo([codex(0.75, 0.3)], { REPARTO_CLAUDE: "0", REPARTO_AGY: "0" });
  const dir = path.join(m.raiz, "pa", "demo");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "w1.hilo"), `modelo=codex:gpt-6.2-sol-high\ncuenta=chatgpt\ntipo=debug\ninicio=${Date.parse(AHORA) / 1000 - 60}\n`);
  assert.equal(m.elegir("codigo-multi").todo_lleno, false, "sin un pid vivo no hay corrida");
  writeFileSync(path.join(dir, "w1.pid"), String(process.pid));
  const r = m.elegir("codigo-multi");
  assert.equal(r.todo_lleno, true);
  assert.match(delGrupo(r, "codex")[0]!.descartado_por ?? "", /14 % reservado por 1 worker en curso/);
});

test("la tabla dice por qué no entra", () => {
  const m = mundo([codex(0.96, 0.3)]);
  const filas = (JSON.parse(m.correr("--tabla", "--json").stdout) as { modelos: { grupo: string; motivo_cupo?: string }[] }).modelos.filter((f) => f.grupo === "codex");
  assert.ok(filas.length && filas.every((f) => /no entra: a Codex le queda 4 %/.test(f.motivo_cupo ?? "")), JSON.stringify(filas[0]));
  assert.match(m.correr("--tabla").stdout, /no entra: a Codex le queda 4 %/);
});

test("--entra contesta por un modelo pedido a mano", () => {
  const m = mundo([codex(0.92, 0.3)]);
  const r = m.correr("--entra", "codex:gpt-6.2-sol-high", "--tipo", "frontend", "--json");
  const j = JSON.parse(r.stdout) as { entra: boolean; ventana: string; vuelve: string; texto: string };
  assert.equal(r.status, 1);
  assert.deepEqual([j.entra, j.ventana, j.vuelve], [false, "5h", en(4)]);
  assert.equal(m.correr("--entra", "codex:gpt-6.2-sol-high", "--tipo", "mecanico", "--json").status, 0);
});

// ---- lo puro

test("el estimado sale de lo medido con 5 corridas o más; con menos, el piso", () => {
  const ms: MuestraCupo[] = [];
  const corridas = [];
  for (let i = 0; i < 6; i++) {
    const t = 1000 + i * 10_000;
    const u = i * 0.1;
    ms.push({ t, clave: "codex", ventana: "5h", usado: u, vuelve: 1e9 }, { t: t + 1300, clave: "codex", ventana: "5h", usado: u + 0.04 + i / 1000, vuelve: 1e9 });
    corridas.push({ clave: "codex", tipo: "debug", inicio: t + 60, fin: t + 1260 });
  }
  const e = estimar(ms, corridas, "debug", "codex", "5h");
  assert.equal(e.n, 6);
  assert.ok(Math.abs(e.gasto - 0.044) < 0.002, String(e.gasto));
  assert.deepEqual(estimar(ms, corridas.slice(0, 4), "debug", "codex", "5h"), { gasto: PISO_LARGO["5h"], n: 0 });
  assert.deepEqual(estimar([], [], "lectura", "codex", "5h"), { gasto: PISO_CORTO["5h"], n: 0 });
  // dos corridas a la vez se reparten la suba; una ventana que se reinició en el medio no cuenta
  const dobles = [...corridas, ...corridas];
  assert.ok(Math.abs(estimar(ms, dobles, "debug", "codex", "5h").gasto - 0.022) < 0.002);
  assert.equal(estimar(ms.map((m, i) => ({ ...m, vuelve: i * 1e6 })), corridas, "debug", "codex", "5h").n, 0);
});

test("no se cuenta dos veces: lo que la lectura ya incluye no se reserva, ni la asignación de una corrida que ya arrancó", () => {
  const viva = { clave: "codex", tipo: "debug", inicio: 1000 };
  const est = () => 0.15;
  const dur = () => 1200;
  assert.equal(reservado([viva], "codex", 900, est, dur).total, 0.15);
  assert.equal(reservado([viva], "codex", 1600, est, dur).total, 0.075);
  assert.equal(reservado([viva], "codex", 2300, est, dur).total, 0);
  assert.equal(reservado([viva], "gemini", 900, est, dur).total, 0);
  const asignadas = [{ clave: "codex", tipo: "debug", inicio: 990 }, { clave: "codex", tipo: "debug", inicio: 995 }];
  assert.equal(sinAnotadas([viva], asignadas).length, 2, "una de las dos asignaciones ya es la corrida viva");
});

test("pa pregunta --entra por su proceso de reparto: dice que no con la hora, que sí, o null si no contesta", async () => {
  const m = mundo([codex(0.92, 0.3), claude(0.1, 0.3)]);
  const rep = path.join(m.raiz, "reparto");
  writeFileSync(rep, `#!/bin/sh\nexec '${process.execPath}' '${REPARTO}' "$@"\n`);
  chmodSync(rep, 0o755);
  const con = (r: string) => repartoProceso({ env: { ...m.env, PA_REPARTO: r }, plat: "linux", bin: m.raiz, state: path.join(m.raiz, "pa"), home: m.raiz } as unknown as Pa);
  const no = await con(rep).entra!("codex:gpt-6.2-sol-high", { tipo: "codigo-multi" });
  assert.equal(no?.entra, false);
  assert.equal(Date.parse(no!.vuelve), Date.parse(en(4)));
  assert.match(no!.texto, /^no entra: a Codex/);
  assert.equal((await con(rep).entra!("claude-sonnet-5-5", { tipo: "codigo-multi" }))?.entra, true);
  assert.equal(await con(path.join(m.raiz, "no-hay")).entra!("claude-sonnet-5-5", { tipo: "debug" }), null);
});
