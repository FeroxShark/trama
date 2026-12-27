// scripts/test.mjs: una ruta o un nombre suelto en argv corre sólo ese archivo (igual que TRAMA_TEST_SOLO); si no existe corta con 2
// y nunca corre todo. Corre el runner sobre scripts/fixtures/dos (TRAMA_TEST_DIR), con dos archivos.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const raiz = path.resolve(import.meta.dirname, "..");
const carpeta = path.join(raiz, "scripts", "fixtures", "dos");

function runner(args: string[], env: Record<string, string> = {}) {
  const e: Record<string, string | undefined> = { ...process.env, TRAMA_TEST_DIR: carpeta, ...env };
  delete e.TRAMA_TEST_SOLO;
  if (env.TRAMA_TEST_SOLO) e.TRAMA_TEST_SOLO = env.TRAMA_TEST_SOLO;
  const r = spawnSync(process.execPath, [path.join(raiz, "scripts", "test.mjs"), ...args], { cwd: raiz, env: e, encoding: "utf8", timeout: 60_000 });
  return { codigo: r.status, salida: `${r.stdout}${r.stderr}` };
}

test("una ruta suelta corre sólo ese archivo", () => {
  const r = runner(["scripts/fixtures/dos/uno.test.ts"]);
  assert.equal(r.codigo, 0);
  assert.match(r.salida, /1\/1 archivos sin fallas/);
  assert.match(r.salida, /marca-uno/);
  assert.doesNotMatch(r.salida, /marca-dos/);
});

test("un nombre pelado y TRAMA_TEST_SOLO también", () => {
  assert.match(runner(["dos.test.ts"]).salida, /1\/1 archivos sin fallas/);
  assert.match(runner([], { TRAMA_TEST_SOLO: "dos.test.ts" }).salida, /1\/1 archivos sin fallas/);
  assert.match(runner(["uno.test.ts", "dos.test.ts"]).salida, /2\/2 archivos sin fallas/);
});

test("sin argumentos corre los dos", () => {
  assert.match(runner([]).salida, /2\/2 archivos sin fallas/);
});

test("un archivo que no existe sale con 2 y su nombre, sin correr nada", () => {
  const r = runner(["scripts/fixtures/dos/tres.test.ts"]);
  assert.equal(r.codigo, 2);
  assert.match(r.salida, /tres\.test\.ts/);
  assert.doesNotMatch(r.salida, /marca-|archivos sin fallas/);
});

test("uno bueno y uno malo también cortan: no corre el bueno solo", () => {
  const r = runner(["uno.test.ts", "tipo.test.ts"]);
  assert.equal(r.codigo, 2);
  assert.match(r.salida, /tipo\.test\.ts/);
  assert.doesNotMatch(r.salida, /marca-uno/);
});

test("un archivo de otra carpeta no se toma por homónimo", () => {
  const r = runner(["tests/uno.test.ts"]);
  assert.equal(r.codigo, 2);
});

test("un archivo cortado por su tope hace salir al runner con 124", () => {
  const r = runner([], { TRAMA_TEST_DIR: path.join(raiz, "scripts", "fixtures", "cuelga"), TRAMA_TEST_ARCHIVO_S: "2", TRAMA_TEST_PIDS: path.join(mkdtempSync(path.join(os.tmpdir(), "trama-args-")), "pids.json") });
  assert.equal(r.codigo, 124);
  assert.match(r.salida, /cuelga\.test\.ts: sin terminar un caso en 2 s/);
});

test("limpia TRAMA_WORKERS_REMOTOS, ANTIGRAVITY_*, HILOS_CLAUDE y HILOS_AISLAR_PERMITE, y sólo pasa HILOS_CLAUDE a las pruebas de cadena real de Privado", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "trama-env-claude-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const claudeFalso = path.join(dir, "claude-falso");
  const ajena = path.join(dir, "permiso-ajeno");
  writeFileSync(claudeFalso, "#!/bin/sh\n");
  writeFileSync(
    path.join(dir, "normal.test.ts"),
    `import assert from "node:assert/strict";
import { test } from "node:test";
test("normal sin HILOS_CLAUDE, ANTIGRAVITY_* ni permiso ajeno", () => {
  assert.equal(process.env.TRAMA_WORKERS_REMOTOS, undefined);
  assert.equal(process.env.ANTIGRAVITY_CSRF_TOKEN, undefined);
  assert.equal(process.env.HILOS_CLAUDE, undefined);
  assert.ok(!(process.env.HILOS_AISLAR_PERMITE ?? "").includes(${JSON.stringify(ajena)}));
  assert.ok(!(process.env.HILOS_AISLAR_PERMITE ?? "").includes(${JSON.stringify(claudeFalso)}));
});
`,
  );
  writeFileSync(
    path.join(dir, "privado-sesion.test.ts"),
    `import assert from "node:assert/strict";
import { test } from "node:test";
test("privado-sesion recibe HILOS_CLAUDE y su permiso, sin permiso ajeno", () => {
  assert.equal(process.env.HILOS_CLAUDE, ${JSON.stringify(claudeFalso)});
  assert.ok((process.env.HILOS_AISLAR_PERMITE ?? "").includes(${JSON.stringify(claudeFalso)}));
  assert.ok(!(process.env.HILOS_AISLAR_PERMITE ?? "").includes(${JSON.stringify(ajena)}));
});
`,
  );
  const r = runner([], { TRAMA_TEST_DIR: dir, TRAMA_WORKERS_REMOTOS: "1", ANTIGRAVITY_CSRF_TOKEN: "secreto-prueba", HILOS_CLAUDE: claudeFalso, HILOS_AISLAR_PERMITE: ajena });
  assert.equal(r.codigo, 0, r.salida);
  assert.match(r.salida, /2\/2 archivos sin fallas/);
});
