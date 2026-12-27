// Admisión por tipo de trabajo, medida del scope y «qué ocupa» (electron/cli/pa/memoria.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cmdEstado } from "../electron/cli/pa/async.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { anotarMemoria, claseDeCorrida, costoEstimadoMb, medirScope, parsearTasklist, queOcupa } from "../electron/cli/pa/memoria.ts";
import { Admision, ramAlcanza, ramReservadaMb, ramReservar, ramSoltar } from "../electron/cli/pa/puestos.ts";
import type { Proyecto } from "../electron/cli/pa/worktrees.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const carpeta = () => carpetaTemporal("pa-mem-");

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

/** Un pa con 7,5 GB libres y las `clases` medidas (5 corridas cada una, con lo habitual dado), con un worker vivo como en `pa --estado`. */
async function estadoConMemoria(clases: [clase: string, habitualMb: number][]) {
  const d = carpeta();
  const meminfo = path.join(d, "meminfo");
  writeFileSync(meminfo, `MemAvailable: ${7500 * 1024} kB\n`);
  const state = path.join(d, "estado");
  mkdirSync(path.join(state, "demo"), { recursive: true });
  for (const [clase, habitual] of clases) for (let i = 0; i < 5; i++) anotarMemoria(state, `${clase}-${i}`, clase, { picoMb: 2 * habitual, habitualMb: habitual });
  const ruta = path.join(d, "demo");
  mkdirSync(ruta);
  let out = "";
  const pa = prologo([], { HOME: d, USERPROFILE: d, PA_STATE: state, PA_JEFE: "", PA_JEFE_ID: "", PA_MEMINFO: meminfo, PATH: process.env.PATH }, { out: (t) => (out += t), err: () => {} });
  const x = { pa, proyecto: "demo", ruta, slug: "demo", dir: path.join(state, "demo"), ts: "20261225-100000-1" };
  const uno = new Admision(x);
  await uno.tomarPuesto();
  ramSoltar(x); // la reserva de arranque de ese worker no es lo que se mide acá
  try {
    await cmdEstado(pa);
  } finally {
    await uno.soltarTodo();
  }
  return { x, out };
}

test("pa --estado dice lo que cobra la admisión: la cuenta de la clase más barata y la más cara medidas", async () => {
  const { x, out } = await estadoConMemoria([
    ["leer", 300],
    ["codigo-multi", 1900],
  ]);
  assert.equal(ramAlcanza(x, 1, "leer").haceFalta, 6956);
  assert.equal(ramAlcanza(x, 1, "codigo-multi").haceFalta, 8556);
  assert.match(out, /hacen falta 6956 MB \(leer, la más barata\) a 8556 MB \(codigo-multi, la más cara\)/);
  assert.match(out, /un worker nuevo entra si es «leer»; uno de «codigo-multi» haría cola: faltan 1056 MB libres para uno/);
});

test("pa --estado sin clases medidas: un solo costo fijo, igual que la admisión", async () => {
  const { out } = await estadoConMemoria([]);
  assert.match(out, /hacen falta 8192 MB \(2048 \+ 6144\)/);
  assert.match(out, /un worker nuevo haría cola: disponible 7500 MB, reservada 0 MB \(workers recién admitidos\), hacen falta 8192 MB \(costo 2048 \+ reserva 6144\); ahora no entra ninguno más: faltan 692 MB libres para uno/);
});
