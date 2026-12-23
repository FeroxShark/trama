// Admisión por tipo de trabajo, medida del scope y «qué ocupa» (electron/cli/pa/memoria.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { anotarMemoria, claseDeCorrida, costoEstimadoMb, medirScope, parsearTasklist, queOcupa } from "../electron/cli/pa/memoria.ts";
import { ramAlcanza, ramReservadaMb, ramReservar, ramSoltar } from "../electron/cli/pa/puestos.ts";
import type { Proyecto } from "../electron/cli/pa/worktrees.ts";
import { esperarHasta } from "./esperar.ts";

const carpeta = () => mkdtempSync(path.join(os.tmpdir(), "pa-mem-"));

test("sin datos vale el costo de siempre; con 5 corridas del tipo, lo habitual más el margen", () => {
  const d = carpeta();
  assert.equal(claseDeCorrida(true, "codigo-multi"), "leer");
  assert.equal(claseDeCorrida(false, ""), "otro");
  assert.equal(costoEstimadoMb(d, "leer", 2048), 2048);
  for (const h of [200, 250, 300, 350]) anotarMemoria(d, "x", "leer", { picoMb: 900, habitualMb: h });
  assert.equal(costoEstimadoMb(d, "leer", 2048), 2048);
  anotarMemoria(d, "x", "leer", { picoMb: 900, habitualMb: 400 });
  assert.equal(costoEstimadoMb(d, "leer", 2048), 912);
  for (let i = 0; i < 5; i++) anotarMemoria(d, "y", "codigo-multi", { picoMb: 4300, habitualMb: 1900 });
  assert.equal(costoEstimadoMb(d, "codigo-multi", 2048), 2412);
  assert.equal(costoEstimadoMb(d, "otro", 2048), 2048);
});

test("un --leer medido entra con menos memoria que uno sin datos, y reserva lo suyo", () => {
  const d = carpeta();
  const meminfo = path.join(d, "meminfo");
  writeFileSync(meminfo, `MemAvailable: ${7500 * 1024} kB\n`);
  for (let i = 0; i < 5; i++) anotarMemoria(d, "x", "leer", { picoMb: 500, habitualMb: 300 });
  const x = { pa: { env: { PA_MEMINFO: meminfo }, plat: "linux", state: d, lockdir: d, ramWorkerMb: 2048, ramReservaMb: 6144, ramRecienMin: 3 } } as unknown as Proyecto;
  assert.equal(ramAlcanza(x, 1, "leer").motivo, "");
  assert.equal(ramAlcanza(x, 1, "leer").haceFalta, 812 + 6144);
  assert.match(ramAlcanza(x, 1, "codigo-multi").motivo, /hacen falta 8192 MB \(costo 2048 \+ reserva 6144\)/);
  ramReservar(x, 812);
  try {
    assert.equal(ramReservadaMb(x), 812);
  } finally {
    ramSoltar(x);
  }
});

test("la medida del scope: pico y mediana de la memoria propia; fuera del scope no mide", async () => {
  let n = 0;
  const archivos = (f: string) => {
    if (f.endsWith("cgroup")) return "0::/u/trama-workers.slice/pa-corrida-1.scope\n";
    if (f.endsWith("memory.peak")) return String(900 * 1048576);
    n++;
    return `anon ${(n === 1 ? 100 : 200) * 1048576}\nfile 5\n`;
  };
  const m = medirScope(1, "pa-corrida-1.scope", { leer: archivos, pasoMs: 1 });
  await esperarHasta(() => n >= 5);
  assert.deepEqual(m.terminar(), { picoMb: 900, habitualMb: 200 });
  assert.equal(medirScope(1, "pa-corrida-2.scope", { leer: archivos }).terminar(), null);
});

test("qué ocupa: los tres más grandes, sumados y en palabras simples", () => {
  const texto = queOcupa("linux", { procesos: [["qemu-system-x86", 4096], ["firefox", 1024], ["Isolated Web Co", 1024], ["claude", 512], ["cosa", 100]] });
  assert.equal(texto, "el emulador de Android, 4,0 GB; el navegador, 2,0 GB; los agentes de Claude, 0,5 GB");
  assert.deepEqual(parsearTasklist('"chrome.exe","12","Console","1","1.048.576 KB"\r\n'), [["chrome.exe", 1024]]);
});

test("de verdad en Linux, qué ocupa sale de /proc", { skip: process.platform !== "linux" }, () => {
  assert.match(queOcupa("linux"), /GB/);
  assert.ok(readFileSync("/proc/self/status", "utf8").includes("RssAnon"));
});
