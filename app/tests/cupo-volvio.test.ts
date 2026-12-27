// El cupo de Claude que vuelve antes de la hora (electron/cupo-volvio.ts): cuándo se le cree a la lectura guardada, y que `reparto` y `pa` dejen de
// frenar esa cuenta (la marca de agotado y el límite anotado).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { archivoLimite, leerUsoClaude, soltarLimite, ventanaDeTexto, volvioAntes } from "../electron/cupo-volvio.ts";
import type { Lectura } from "../electron/uso.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("cupo-volvio-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const T = Date.parse("2026-12-22T12:00:00Z") / 1000;
const v = (pct: number, ts = T + 600, resets_at: number | null = null) => ({ pct, ts, resets_at, oficial: true as const });
const uso = (h5: Lectura["five_hour"], h7: Lectura["seven_day"] = v(40), por_modelo: Lectura["por_modelo"] = []): Lectura => ({ five_hour: h5, seven_day: h7, por_modelo });
const H5 = [{ ventana: "5h" }];

test("se le cree a una lectura posterior al corte, de esa ventana y con 20 % libre", () => {
  const va = (l: Lectura | null, ventanas: { ventana: string; grupo?: string }[] = H5, modelo = "claude-opus-5-6") => volvioAntes(l, { desde: T, modelo, ventanas }, T + 900);
  assert.equal(va(uso(v(0))), true);
  assert.equal(va(uso(v(80))), true);
  assert.equal(va(uso(v(81))), false);
  assert.equal(va(uso(v(0, T))), false, "la del momento del corte no vale");
  assert.equal(va(uso(v(0, T + 600, T + 800))), false, "de una ventana que ya terminó");
  assert.equal(va(null), false);
  assert.equal(va(uso(v(0)), [{ ventana: "7d" }]), true);
  assert.equal(va(uso(v(0), v(90)), [{ ventana: "7d" }]), false);
  assert.equal(va(uso(v(0), v(90))), true, "la semana gastada pero no llena no frena a la de 5 h");
  assert.equal(va(uso(v(0), v(98))), false);
  assert.equal(va(uso(v(0), v(90)), []), false, "sin saber cuál cortó, las dos con lugar");
  const fable = uso(v(0), v(40), [{ ...v(100), modelo: "Fable" }]);
  assert.equal(va(fable, H5, "claude-fable-5-2"), false);
  assert.equal(va(fable), true, "el límite de Fable no frena a Opus");
  assert.equal(va(fable, [{ ventana: "7d", grupo: "fable" }], "claude-fable-5-2"), false);
});

test("qué ventana dice el texto del corte", () => {
  assert.deepEqual(["5-hour", "session", "weekly", "Fable", "Opus 5.6", "usage"].map((x) => ventanaDeTexto(`You've hit your ${x} limit · resets 8am`)), [
    { ventana: "5h" }, { ventana: "5h" }, { ventana: "7d" }, { ventana: "7d", grupo: "fable" }, { ventana: "7d", grupo: "opus" }, null,
  ]);
});

test("la cuenta de siempre junta el uso de pa y el de la app; una agregada lee sólo el suyo", () => {
  const pa = path.join(tmp, "junta");
  mkdirSync(path.join(pa, "hilos"), { recursive: true });
  mkdirSync(path.join(pa, "cuentas", "max"), { recursive: true });
  writeFileSync(path.join(pa, "uso.json"), JSON.stringify({ version: 1, ...uso(v(100, T, T + 3600)) }));
  writeFileSync(path.join(pa, "hilos", "uso.json"), JSON.stringify({ version: 1, ...uso(v(3)) }));
  writeFileSync(path.join(pa, "cuentas", "max", "uso.json"), JSON.stringify({ version: 1, ...uso(v(55)) }));
  assert.deepEqual(["", "claude", "max", "nadie"].map((c) => leerUsoClaude(pa, c, {}, tmp)?.five_hour?.pct), [3, 3, 55, undefined]);
});

test("el límite anotado se suelta sólo con una lectura posterior que lo desmienta", () => {
  const pa = path.join(tmp, "limite");
  mkdirSync(pa, { recursive: true });
  const f = archivoLimite(pa, "");
  writeFileSync(f, String(T + 9000));
  utimesSync(f, T, T);
  const soltar = () => soltarLimite(pa, "", "claude-opus-5-6", {}, tmp, T + 900);
  assert.equal(soltar(), false);
  writeFileSync(path.join(pa, "uso.json"), JSON.stringify({ version: 1, ...uso(v(0, T - 60), v(0, T - 60)) }));
  assert.equal(soltar(), false);
  assert.ok(existsSync(f));
  writeFileSync(path.join(pa, "uso.json"), JSON.stringify({ version: 1, ...uso(v(0)) }));
  assert.equal(soltar(), true);
  assert.equal(existsSync(f), false);
});

test("reparto: tras un reset la marca de Claude se cae y la ventana sin hora de reinicio cuenta como libre", () => {
  const raiz = path.join(tmp, "reparto");
  const pa = path.join(raiz, "pa");
  mkdirSync(pa, { recursive: true });
  writeFileSync(path.join(raiz, "modelos.json"), '{"version":1}');
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PA_|REPARTO_|TRAMA_|CODEX_|HILOS_)/.test(k)));
  const correr = (min: number, ...args: string[]) =>
    spawnSync(process.execPath, [path.join(import.meta.dirname, "..", "electron", "cli", "reparto.ts"), ...args], {
      encoding: "utf8",
      env: {
        ...base, HOME: raiz, USERPROFILE: raiz, TZ: "UTC", PA_STATE: pa, REPARTO_STATE: path.join(raiz, "estado"), TRAMA_MODELOS: path.join(raiz, "modelos.json"), REPARTO_AHORA: new Date((T + min * 60) * 1000).toISOString().replace(".000", ""),
        REPARTO_AGY: "0", REPARTO_DSH: "0", REPARTO_OPENCODE: "0", REPARTO_AVISAR: "0", REPARTO_AA: "0", REPARTO_AA_FOTO: "0", REPARTO_CODEX_VIVO: "0", CODEX_HOME: path.join(raiz, "no"),
        REPARTO_CUENTAS_BIN: path.join(raiz, "no-hay"), REPARTO_MEDICION: path.join(raiz, "no-hay.tsv"),
      },
    });
  const claude = (min: number) => (JSON.parse(correr(min, "--cupos", "--json").stdout) as { suscripciones: { id: string; agotado?: string; ventanas: { usado: number }[] }[] }).suscripciones.find((s) => s.id === "claude")!;
  const dejar = (h5: Lectura["five_hour"], h7: Lectura["seven_day"]) => writeFileSync(path.join(pa, "uso.json"), JSON.stringify({ version: 1, ...uso(h5, h7) }));
  const semana = T + 3 * 86_400;
  dejar(v(100, T, T + 3 * 3600), v(85, T, semana));
  assert.equal(correr(0, "--agotar", "claude-opus-5-6", "--hasta", "2026-12-22T15:00:00Z").status, 0);
  assert.ok(claude(5).agotado);
  dejar(v(0, T + 600), v(85, T + 600, semana));
  const c = claude(15);
  assert.equal(c.agotado, undefined);
  assert.deepEqual(c.ventanas.map((w) => w.usado), [0, 0.85]);
  assert.ok(Date.parse(JSON.parse(readFileSync(path.join(raiz, "estado", "agotado.json"), "utf8"))["claude-oficial"].hasta) / 1000 <= T + 900, "la marca queda vencida en el archivo");
});
