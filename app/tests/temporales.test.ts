// Las carpetas temporales de las pruebas salen de `carpetaTemporal` (scripts/temporales.mjs), que las borra al salir también
// corriendo el archivo suelto (`node --test <archivo>`), donde nadie limpia el temporal (tablero #3295).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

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
