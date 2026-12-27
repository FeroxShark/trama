// Lectura contra marca de agotado (cli/cupo-marca.ts y reparto.ts, 2026-12-17): gana lo más nuevo. Caso real del 16/12 14:44: agotado.json
// tenía `codex` por un 429, una lectura posterior decía 0 % usado y `pa` se negó igual («vuelve 23/12», la hora de la semanal).
// Todo con reloj fijo (REPARTO_AHORA) y un CODEX_HOME y un estado temporales: las lecturas de Codex salen de rollouts con su hora.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { causaDe, marcaNueva, vencidaPorLectura, type Marca } from "../electron/cli/cupo-marca.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const REPARTO = path.join(import.meta.dirname, "..", "electron", "cli", "reparto.ts");
const tmp = carpetaTemporal("cupo-marca-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;

const V5 = "2026-12-16T21:00:00Z";
const V7 = "2026-12-23T14:00:00Z";
const ID = "codex:gpt-6.2-sol-high";

function mundo() {
  const raiz = path.join(tmp, `m${n++}`);
  const home = path.join(raiz, "codex");
  const estado = path.join(raiz, "estado");
  const bin = path.join(raiz, "codex-bin");
  for (const d of [home, estado]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(home, "auth.json"), "{}");
  writeFileSync(bin, '#!/bin/sh\n[ "$1 $2" = "login status" ] && { echo "Logged in using ChatGPT" >&2; exit 0; }\nexit 1\n', { mode: 0o755 });
  writeFileSync(path.join(raiz, "modelos.json"), '{"version":1}');
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PA_|REPARTO_|TRAMA_|CODEX_)/.test(k) && k !== "STATE"));
  const env = {
    ...base, HOME: raiz, TZ: "UTC", CODEX_HOME: home, HILOS_CODEX: bin, REPARTO_CODEX_VIVO: "0", REPARTO_STATE: estado, PA_STATE: path.join(raiz, "pa"),
    REPARTO_AGY: "0", REPARTO_CLAUDE: "0", REPARTO_DSH: "0", REPARTO_OPENCODE: "0", REPARTO_AVISAR: "0", REPARTO_AA: "0", REPARTO_AA_FOTO: "0",
    REPARTO_CUENTAS_BIN: path.join(raiz, "no-hay"), TRAMA_MODELOS: path.join(raiz, "modelos.json"), REPARTO_MEDICION: path.join(raiz, "no-hay.tsv"),
  };
  /** Una lectura del cupo de Codex tomada a esa hora (un rollout). */
  const lectura = (hora: string, u5: number, u7: number) => {
    const dir = path.join(home, "sessions", "2026", "12", "16");
    mkdirSync(dir, { recursive: true });
    const w = (used_percent: number, window_minutes: number, v: string) => ({ used_percent, window_minutes, resets_at: Date.parse(v) / 1000 });
    writeFileSync(path.join(dir, `rollout-${n++}.jsonl`), `${JSON.stringify({ timestamp: hora, payload: { rate_limits: { primary: w(u5, 300, V5), secondary: w(u7, 10080, V7) } } })}\n`);
  };
  const correr = (ahora: string, ...args: string[]) => spawnSync(process.execPath, [REPARTO, ...args], { encoding: "utf8", env: { ...env, REPARTO_AHORA: ahora } });
  const marca = () => (JSON.parse(readFileSync(path.join(estado, "agotado.json"), "utf8")) as Record<string, Marca>).codex!;
  const agotado = (ahora: string) => correr(ahora, "--enfriado", ID).status === 0;
  return { estado, lectura, correr, marca, agotado };
}

test("16/12: una lectura posterior a la marca con lugar en todas las ventanas la borra y Codex vuelve a elegirse", () => {
  const m = mundo();
  m.lectura("2026-12-16T14:00:00Z", 96, 40);
  assert.equal(m.correr("2026-12-16T14:30:00Z", "--agotar", ID).status, 0);
  assert.equal(m.agotado("2026-12-16T14:31:00Z"), true);
  m.lectura("2026-12-16T14:40:00Z", 0, 0);
  assert.equal(m.agotado("2026-12-16T14:44:00Z"), false, "la lectura de las 14:40 es más nueva que la marca");
  const r = JSON.parse(m.correr("2026-12-16T14:44:00Z", "--tipo", "codigo-acotado", "--json").stdout) as { modelo: string; todo_lleno: boolean };
  assert.match(r.modelo, /^codex:/);
  assert.equal(r.todo_lleno, false);
  assert.ok(Date.parse(m.marca().hasta) <= Date.parse("2026-12-16T14:44:00Z"), "el archivo también queda vencido: lo leen la app y el python");
});

test("una lectura anterior a la marca NO la borra, ni una posterior con una ventana llena", () => {
  const m = mundo();
  m.lectura("2026-12-16T14:00:00Z", 0, 0);
  assert.equal(m.correr("2026-12-16T14:30:00Z", "--agotar", ID, "--hasta", "2026-12-16T19:00:00Z").status, 0);
  assert.equal(m.agotado("2026-12-16T14:44:00Z"), true);
  m.lectura("2026-12-16T14:50:00Z", 0, 100);
  assert.equal(m.agotado("2026-12-16T14:55:00Z"), true);
});

test("«vuelve» es la hora de la ventana llena, no la semanal: la otra conserva lo medido", () => {
  const m = mundo();
  m.lectura("2026-12-16T14:00:00Z", 100, 40);
  const r = m.correr("2026-12-16T14:30:00Z", "--agotar", ID);
  assert.match(r.stdout, /agotado hasta 2026-12-16T21:00:00Z/);
  assert.equal(m.marca().ventana, "5h");
  const g = JSON.parse(m.correr("2026-12-16T14:31:00Z", "--cupos", "--json").stdout).suscripciones.find((s: { id: string }) => s.id === "openai").grupos[0];
  assert.deepEqual(g.ventanas.map((w: { id: string; usado: number; vuelve: string }) => [w.id, w.usado, w.vuelve]), [["5h", 1, V5], ["7d", 0.4, V7]]);
});

test("sin ventana llena ni hora, la marca dura lo de la ventana de 5 h aunque sólo se conozca la semanal", () => {
  const m = mundo();
  assert.match(m.correr("2026-12-16T14:30:00Z", "--agotar", ID).stdout, /agotado hasta 2026-12-16T19:30:00Z/);
});

test("ping-pong: si el 429 vuelve tras borrar la marca, la lectura tiene que esperar cada vez más", () => {
  const m = mundo();
  m.correr("2026-12-16T14:00:00Z", "--agotar", ID);
  m.lectura("2026-12-16T14:01:00Z", 0, 0);
  assert.equal(m.agotado("2026-12-16T14:02:00Z"), false);
  m.correr("2026-12-16T14:03:00Z", "--agotar", ID);
  m.lectura("2026-12-16T14:04:00Z", 0, 0);
  assert.equal(m.agotado("2026-12-16T14:05:00Z"), true, "segunda marca: 5 min firme");
  m.lectura("2026-12-16T14:09:00Z", 0, 0);
  assert.equal(m.agotado("2026-12-16T14:10:00Z"), false);
  m.correr("2026-12-16T14:11:00Z", "--agotar", ID);
  m.lectura("2026-12-16T14:20:00Z", 0, 0);
  assert.equal(m.agotado("2026-12-16T14:21:00Z"), true, "tercera: 15 min firme");
});

test("lo puro: varios workers que chocan con la misma marca viva no alargan la espera; la de hace mucho no cuenta", () => {
  const t = (s: string) => new Date(`2026-12-16T${s}Z`);
  const a = marcaNueva(undefined, t("14:00:00"), t("19:00:00"), "5h");
  const b = marcaNueva(a, t("14:00:05"), t("19:00:00"), "5h");
  assert.equal(b.veces, 1);
  const borrada: Marca = { ...b, hasta: t("14:10:00").toISOString(), borrada: t("14:10:00").toISOString() };
  assert.equal(marcaNueva(borrada, t("14:12:00"), t("19:00:00"), "5h").veces, 2);
  assert.equal(marcaNueva(borrada, t("23:12:00"), t("23:50:00"), "5h").veces, 1);
  const lugar = [{ id: "5h", usado: 0.1 }, { id: "7d", usado: 0.2 }];
  assert.equal(vencidaPorLectura(a, { hora: t("14:01:00").getTime(), ventanas: lugar }), true);
  assert.equal(vencidaPorLectura(a, { hora: null, ventanas: lugar }), false, "sin hora no se sabe si es posterior");
  assert.equal(vencidaPorLectura(a, { hora: t("14:01:00").getTime(), ventanas: [{ id: "5h", usado: 0.1 }, { id: "7d", usado: null }] }), false, "falta una ventana");
  assert.equal(vencidaPorLectura(a, { hora: t("14:01:00").getTime(), ventanas: [{ id: "5h", usado: 0.97 }] }), false);
  assert.equal(causaDe([{ id: "5h", usado: 0.2, vuelve: null }, { id: "7d", usado: 1, vuelve: V7 }], null, t("14:00:00")), "7d");
});
