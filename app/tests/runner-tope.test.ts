// scripts/test.mjs: el tope por archivo mata el árbol entero (también lo que se desprendió) y ningún archivo deja procesos
// vivos. Corre el runner sobre las carpetas de scripts/fixtures (TRAMA_TEST_DIR) y mira cada proceso por su pid.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { esperarHasta } from "./esperar.ts";
import { vivo } from "../electron/cli/base/proc.ts";

const raiz = path.resolve(import.meta.dirname, "..");

/** Corre el runner sobre scripts/fixtures/<carpeta>. `fin` da el código y la salida al terminar. */
function runner(carpeta: string, env: Record<string, string>, args: string[] = []) {
  const hijo = spawn(process.execPath, [path.join(raiz, "scripts", "test.mjs"), ...args], {
    cwd: raiz,
    env: (() => { const e = { ...process.env, TRAMA_TEST_DIR: path.join(raiz, "scripts", "fixtures", carpeta), ...env }; delete e.TRAMA_TEST_SOLO; return e; })(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let salida = "";
  hijo.stdout.setEncoding("utf8").on("data", (d: string) => (salida += d));
  hijo.stderr.setEncoding("utf8").on("data", (d: string) => (salida += d));
  const fin = new Promise<{ codigo: number | null; salida: string }>((r) => hijo.on("close", (codigo) => r({ codigo, salida })));
  return { hijo, fin };
}

async function esperar(cond: () => boolean, ms = 10_000): Promise<boolean> {
  await esperarHasta(cond, { tope: ms, cada: 10 });
  return true;
}

const pidsEn = () => path.join(mkdtempSync(path.join(os.tmpdir(), "trama-tope-")), "pids.json");
const leerPids = (archivo: string) => JSON.parse(readFileSync(archivo, "utf8")) as number[];

test("un archivo que se cuelga se corta a su tope y no deja vivo ni uno de sus procesos", { timeout: 60_000 }, async () => {
  const pids = pidsEn();
  const r = await runner("cuelga", { TRAMA_TEST_ARCHIVO_S: "5", TRAMA_TEST_PIDS: pids }).fin;
  assert.notEqual(r.codigo, 0);
  assert.match(r.salida, /sin terminar un caso en 5 s; se cortó/);
  const lista = leerPids(pids);
  assert.equal(lista.length, 2);
  await esperar(() => lista.every((p) => !vivo(p)));
  assert.deepEqual(lista.filter((p) => vivo(p)), []);
});

test("el tope mira si siguen terminando casos: uno que avanza pasa aunque tarde más, y un caso colgado después de otros se corta igual", { timeout: 60_000 }, async () => {
  // 6 casos de 0,8 s: 4,8 s en total contra un tope de 4 s (deja 3,2 s para que arranque el proceso: en Windows tarda).
  const bien = await runner("avanza", { TRAMA_TEST_ARCHIVO_S: "4" }, ["--paridad"]).fin;
  assert.equal(bien.codigo, 0, bien.salida);
  assert.match(bien.salida, /# pass 6/);
  const mal = await runner("avanza", { TRAMA_TEST_ARCHIVO_S: "4", TRAMA_TEST_CUELGA: "1" }, ["--paridad"]).fin;
  assert.equal(mal.codigo, 124, mal.salida);
  // «caso 5 (806ms)» en Node 26, «caso 5» en Node 22 (sale en TAP).
  assert.match(mal.salida, /sin terminar un caso en 4 s; se cortó \(lo último que informó: caso [56]\b/);
});

test("un archivo que avanza sin fin se corta en el techo", { timeout: 60_000 }, async () => {
  // 8 casos de 0,8 s: 6,4 s contra un techo de 5 s. El tope por caso (4 s) no puede llegar antes aunque el arranque tarde.
  const r = await runner("avanza", { TRAMA_TEST_ARCHIVO_S: "4", TRAMA_TEST_TECHO_S: "5", TRAMA_TEST_CASOS: "8" }, ["--paridad"]).fin;
  assert.equal(r.codigo, 124, r.salida);
  assert.match(r.salida, /sigue tras 5 s, el techo por archivo; se cortó/);
});

test("un archivo que termina con un proceso desprendido vivo: lo mata y avisa, sin fallar", { skip: process.platform !== "linux", timeout: 60_000 }, async () => {
  const pids = pidsEn();
  const r = await runner("sobra", { TRAMA_TEST_PIDS: pids }).fin;
  assert.equal(r.codigo, 0);
  assert.match(r.salida, /dejó 1 proceso\(s\) vivo\(s\); se mataron/);
  const lista = leerPids(pids);
  await esperar(() => lista.every((p) => !vivo(p)));
  assert.deepEqual(lista.filter((p) => vivo(p)), []);
});

test("si el runner muere sin avisar (SIGKILL), el vigía mata lo que dejó", { skip: process.platform !== "linux", timeout: 60_000 }, async () => {
  const pids = pidsEn();
  const { hijo } = runner("cuelga", { TRAMA_TEST_ARCHIVO_S: "100", TRAMA_TEST_PIDS: pids });
  assert.ok(await esperar(() => existsSync(pids)), "el archivo no llegó a colgarse");
  hijo.kill("SIGKILL");
  const lista = leerPids(pids);
  await esperar(() => lista.every((p) => !vivo(p)), 15_000);
  assert.deepEqual(lista.filter((p) => vivo(p)), []);
});
