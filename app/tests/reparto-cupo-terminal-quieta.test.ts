// Una terminal de Claude quieta reescribe su statusline con lo último que vio y la hora de ahora: `reparto --cupos` no puede tomar
// esa lectura sólo por ser la más nueva. Vale la misma regla que en la barra (`mejor` de electron/uso.ts). HOME y estado de
// prueba: no lee nada real.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const REPARTO = path.join(import.meta.dirname, "..", "electron", "cli", "reparto.ts");
const tmp = carpetaTemporal("reparto-quieta-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;

const AHORA = "2026-10-26T12:00:00Z";
const T = Date.parse(AHORA) / 1000;
const VIEJA = T + 3600; // reinicio de la ventana que ya conocía la terminal
const NUEVA = T + 5 * 3600; // la que abrió un reinicio adelantado

type L = { pct: number; reset: number; hace: number; oficial?: true };
/** Lo que `reparto --cupos` dice usado en la ventana de 5 h, con lo guardado por Trama (`uso`) y una terminal (`statusline` o `historial`). */
function usado(uso: L, terminal: L, fuente: "statusline" | "historial" = "statusline"): number {
  const raiz = path.join(tmp, `m${n++}`);
  const pa = path.join(raiz, "pa");
  const hilos = path.join(raiz, "hilos");
  for (const d of [path.join(pa, "statusline"), hilos]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(hilos, "uso.json"), JSON.stringify({ version: 1, five_hour: { pct: uso.pct, resets_at: uso.reset, ts: T - uso.hace, ...(uso.oficial ? { oficial: true } : {}) }, seven_day: null }));
  if (fuente === "statusline")
    writeFileSync(path.join(pa, "statusline", "s1.json"), JSON.stringify({ ts: T - terminal.hace, rate_limits: { five_hour: { used_percentage: terminal.pct, resets_at: terminal.reset } } }));
  else writeFileSync(path.join(pa, "statusline", "historial.jsonl"), `${JSON.stringify({ ts: T - terminal.hace, h5: terminal.pct, h5_reset: terminal.reset })}\n`);
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PA_|REPARTO_|TRAMA_|HILOS_|CODEX_|CLAUDE_)/.test(k) && k !== "STATE"));
  const r = spawnSync(process.execPath, [REPARTO, "--cupos", "--json"], {
    encoding: "utf8",
    env: {
      ...base, HOME: raiz, TZ: "UTC", REPARTO_AHORA: AHORA, PA_STATE: pa, HILOS_STATE: hilos, REPARTO_STATE: path.join(raiz, "estado"), REPARTO_AGY: "0", REPARTO_DSH: "0",
      REPARTO_OPENCODE: "0", REPARTO_AVISAR: "0", REPARTO_AA: "0", REPARTO_AA_FOTO: "0", REPARTO_CODEX_VIVO: "0", HILOS_CODEX: path.join(raiz, "no-hay"),
      HILOS_CLAUDE: path.join(raiz, "no-hay"), REPARTO_CUENTAS_BIN: path.join(raiz, "no-hay"), TRAMA_MODELOS: path.join(raiz, "no-hay.json"),
    },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const claude = (JSON.parse(r.stdout) as { suscripciones: { id: string; ventanas: { id: string; usado: number }[] }[] }).suscripciones.find((s) => s.id === "claude")!;
  return claude.ventanas.find((v) => v.id === "5h")!.usado;
}

for (const fuente of ["statusline", "historial"] as const) {
  test(`${fuente} de una terminal quieta: no le pisa el 96 % guardado con su 20 % viejo`, () => {
    assert.equal(usado({ pct: 96, reset: VIEJA, hace: 120, oficial: true }, { pct: 20, reset: VIEJA, hace: 5 }, fuente), 0.96);
    assert.equal(usado({ pct: 96, reset: VIEJA, hace: 120 }, { pct: 20, reset: VIEJA, hace: 5 }, fuente), 0.96);
  });
  test(`${fuente} de una terminal quieta: tras un reinicio adelantado, su ventana anterior no cuenta`, () => {
    assert.equal(usado({ pct: 2, reset: NUEVA, hace: 120, oficial: true }, { pct: 96, reset: VIEJA, hace: 5 }, fuente), 0.02);
  });
}

test("la oficial vale aunque diga menos, y una terminal que dice más sigue contando", () => {
  assert.equal(usado({ pct: 30, reset: VIEJA, hace: 5, oficial: true }, { pct: 80, reset: VIEJA, hace: 120 }), 0.3);
  assert.equal(usado({ pct: 30, reset: VIEJA, hace: 120, oficial: true }, { pct: 45, reset: VIEJA, hace: 5 }), 0.45);
});
