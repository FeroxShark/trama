// Las carpetas temporales de las pruebas salen de `carpetaTemporal` (scripts/temporales.mjs), que las borra al salir también
// corriendo el archivo suelto (`node --test <archivo>`), donde nadie limpia el temporal (tablero #3295).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal, esperarYBorrar } from "../scripts/temporales.mjs";

// Un import (o un `await import` desestructurado) de `mkdtemp` de node:fs, o `fs.mkdtemp(…)`. No mira cadenas sueltas ni Python
// (`tempfile.mkdtemp`). Si una prueba necesita que la carpeta la sobreviva, va en EXCEPCIONES con el motivo.
const DIRECTO = [
  /\{[^{}]*\bmkdtemp(?:Sync)?\b[^{}]*\}\s*(?:from\s*|=\s*(?:await\s+import|require)\s*\(\s*)["'](?:node:)?fs(?:\/promises)?["']/,
  /(?<!\btempfile)\.mkdtemp(?:Sync)?\s*\(/,
];
const EXCEPCIONES: Record<string, string> = {};

const usaDirecto = (texto: string) => DIRECTO.some((r) => r.test(texto));

test("ninguna prueba usa mkdtemp directo: va por carpetaTemporal", () => {
  const raiz = import.meta.dirname;
  const malas = (readdirSync(raiz, { recursive: true }) as string[])
    .filter((f) => /\.[cm]?[jt]sx?$/.test(f))
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => f !== "temporales.test.ts" && !(f in EXCEPCIONES) && usaDirecto(readFileSync(path.join(raiz, f), "utf8")));
  assert.deepEqual(malas, [], "usá carpetaTemporal(prefijo, base?) de scripts/temporales.mjs");
});

test("la búsqueda ve las formas de usar mkdtemp y no las cadenas que sólo lo nombran", () => {
  for (const mal of [
    'import { mkdtempSync, rmSync } from "node:fs";',
    'import fs, {\n  mkdtemp,\n} from "node:fs/promises";',
    'const { mkdtempSync } = await import("node:fs");',
    'const { mkdtempSync } = require("fs");',
    'const d = fs.mkdtempSync(path.join(os.tmpdir(), "x-"));',
  ]) assert.ok(usaDirecto(mal), mal);
  for (const bien of ["real = tempfile.mkdtemp(dir=x)", `temas("x.ts", 'const casa = mkdtempSync("x");')`, 'import { rmSync } from "node:fs";']) {
    assert.ok(!usaDirecto(bien), bien);
  }
});

test("carpetaTemporal se borra al salir, en el temporal o en la base que se le pida, aunque el proceso falle", () => {
  const base = carpetaTemporal("temporales-base-");
  const modulo = pathToFileURL(path.join(import.meta.dirname, "..", "scripts", "temporales.mjs")).href;
  const hijo = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `const { carpetaTemporal } = await import(${JSON.stringify(modulo)}); console.log(carpetaTemporal("x-", ${JSON.stringify(base)})); console.log(carpetaTemporal("temporales-hija-")); throw new Error("a propósito");`],
    { encoding: "utf8", windowsHide: true, env: { ...process.env, TMPDIR: base, TEMP: base, TMP: base } },
  );
  assert.equal(hijo.status, 1, hijo.stderr);
  const creadas = hijo.stdout.trim().split("\n");
  assert.equal(creadas.length, 2, hijo.stdout);
  for (const d of creadas) {
    assert.equal(path.dirname(d), base);
    assert.ok(!existsSync(d), d);
  }
});

/** Un proceso que escribe sin parar en `dir` hasta que se le cierra la entrada (o, con `sordo`, hasta que lo matan). */
async function escritor(dir: string, sordo = false) {
  const codigo = `const fs = require("node:fs"); let n = 0;
    setInterval(() => { try { fs.mkdirSync(process.argv[1], { recursive: true }); fs.writeFileSync(process.argv[1] + "/" + n++, "x"); } catch {} }, 1);
    process.stdin.resume().on("end", () => { if (${!sordo}) process.exit(0); });`;
  const p = spawn(process.execPath, ["-e", codigo, dir], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
  await esperarHasta(() => existsSync(path.join(dir, "3")), { tope: 30_000 });
  return p;
}

test("esperarYBorrar no toca la carpeta mientras el proceso escribe, y la borra cuando termina", async () => {
  const dir = path.join(carpetaTemporal("temporales-cierre-"), "perfil");
  const p = await escritor(dir);
  let intentos = 0;
  const fin = esperarYBorrar(dir, p, {
    tope: 60_000,
    borrar: async (d: string) => {
      intentos++;
      assert.notEqual(p.exitCode, null, "se borró con el proceso vivo");
      await rm(d, { recursive: true, force: true });
    },
  });
  const antes = readdirSync(dir).length;
  await esperarHasta(() => readdirSync(dir).length > antes, { tope: 30_000 });
  assert.equal(intentos, 0);
  p.stdin!.end();
  assert.equal(await fin, true);
  assert.ok(!existsSync(dir));
});

test("esperarYBorrar corta al que no termina y borra igual", async () => {
  const dir = path.join(carpetaTemporal("temporales-cierre-"), "perfil");
  const p = await escritor(dir, true);
  assert.equal(await esperarYBorrar(dir, p, { tope: 1 }), true);
  assert.equal(p.signalCode, "SIGKILL");
  assert.ok(!existsSync(dir));
});

test("esperarYBorrar que no puede borrar avisa y la prueba no falla", () => {
  const base = carpetaTemporal("temporales-base-");
  writeFileSync(path.join(base, "x"), "");
  const modulo = pathToFileURL(path.join(import.meta.dirname, "..", "scripts", "temporales.mjs")).href;
  const hijo = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `const { esperarYBorrar } = await import(${JSON.stringify(modulo)}); let n = 0; const r = await esperarYBorrar(${JSON.stringify(base)}, [null, undefined], { topeBorrar: 1, borrar: async () => { n++; throw new Error("ENOTEMPTY a propósito"); } }); console.log(r, n > 0);`],
    { encoding: "utf8", windowsHide: true },
  );
  assert.equal(hijo.status, 0, hijo.stderr);
  assert.equal(hijo.stdout.trim(), "false true");
  assert.match(hijo.stderr, /aviso: no se pudo borrar .*ENOTEMPTY a propósito/);
});

test("carpetaTemporal también borra una carpeta que quedó sin permisos (podman cortado a la mitad), y no falla", { skip: process.platform === "win32" }, () => {
  const base = carpetaTemporal("temporales-base-");
  const modulo = pathToFileURL(path.join(import.meta.dirname, "..", "scripts", "temporales.mjs")).href;
  const hijo = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `import { chmodSync, mkdirSync } from "node:fs"; const { carpetaTemporal } = await import(${JSON.stringify(modulo)}); const d = carpetaTemporal("x-", ${JSON.stringify(base)}); mkdirSync(d + "/work/work/hondo", { recursive: true }); chmodSync(d + "/work/work", 0);`],
    { encoding: "utf8", windowsHide: true },
  );
  assert.equal(hijo.status, 0, hijo.stderr);
  assert.deepEqual(readdirSync(base), []);
});
