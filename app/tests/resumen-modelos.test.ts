// El hook de arranque del líder (motor/hooks/resumen-modelos.mjs) con el reparto de verdad (motor/bin/reparto → TS), sólo caché:
// < 1500 bytes; con la caché de cupo vencida no llama a agy al arrancar y lanza el refresco desacoplado; sin caché dice «cupo sin medir»
// y no llama a agy. agy es un script falso que anota cada llamada; el refresco (`reparto --resumen`, sin --corto) es otro falso que sólo
// anota que se lanzó, así el arranque se mira sin depender de lo que haga el refresco.
import { test, after } from "node:test";
import { soloPosix } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { esperarHasta } from "./esperar.ts";
import { destinoShimTrama, programaRefresco } from "../../motor/hooks/resumen-modelos.mjs";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const HOOK = path.join(RAIZ, "motor", "hooks", "resumen-modelos.mjs");
const REPARTO = path.join(RAIZ, "motor", "bin", "reparto");

const tmp = carpetaTemporal("resumen-modelos-");
after(() => rmSync(tmp, { recursive: true, force: true }));

const home = path.join(tmp, "home");
const bin = path.join(tmp, "bin");
const estado = path.join(tmp, "estado");
const agyLog = path.join(tmp, "agy.log");
const refrescoLog = path.join(tmp, "refresco.log");
mkdirSync(home, { recursive: true });
mkdirSync(bin, { recursive: true });
mkdirSync(estado, { recursive: true });

// agy falso: anota la llamada y falla (como una sesión vencida), sin tocar nada real.
writeFileSync(path.join(bin, "agy"), `#!/bin/sh\necho "$*" >> '${agyLog}'\nexit 1\n`, { mode: 0o755 });
// reparto falso: `--resumen --corto` va al reparto real (el que mira el arranque); cualquier otra cosa (el refresco) sólo se anota.
writeFileSync(
  path.join(bin, "reparto"),
  `#!/bin/sh\nif [ "$1" = "--resumen" ] && [ "$2" = "--corto" ]; then exec '${REPARTO}' "$@"; fi\necho "$*" >> '${refrescoLog}'\nexit 0\n`,
  { mode: 0o755 },
);

function correrHook(estadoDir: string) {
  return spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ cwd: home, source: "startup" }),
    encoding: "utf8",
    timeout: 20_000,
    env: {
      HOME: home,
      PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      REPARTO_STATE: estadoDir,
      PA_STATE: path.join(tmp, "pa"),
      TRAMA_MODELOS: path.join(tmp, "no-existe.json"),
      TRAMA_CLAVES: path.join(tmp, "no-existe.env"),
      REPARTO_CODEX: "0",
      REPARTO_DSH: "0",
      REPARTO_OPENCODE: "0",
    },
  });
}

test("sin caché de cupo: el hook dice «cupo sin medir», pesa menos de 1500 bytes y no llama a agy ni refresca", { skip: soloPosix("agy falso por shebang"), timeout: 60_000 }, () => {
  const r = correrHook(path.join(tmp, "vacia"));
  assert.equal(r.status, 0);
  const salida = r.stdout;
  assert.ok(Buffer.byteLength(salida) < 1500, `salida de ${Buffer.byteLength(salida)} bytes`);
  assert.match(salida, /cupo sin medir/);
  assert.match(salida, /más: reparto --resumen/);
  assert.equal(existsSync(agyLog), false, "agy no debe llamarse sin caché");
  assert.equal(existsSync(refrescoLog), false, "sin caché no hay nada que refrescar");
});

test("caché de cupo vencida: usa la vieja con su edad, pesa menos de 1500 bytes, no llama a agy al arrancar y lanza el refresco", { skip: soloPosix("agy falso por shebang"), timeout: 60_000 }, async () => {
  const quota = {
    command: { data: { groups: [{ name: "Gemini 3 Pro", buckets: [
      { window: "5h", remaining_fraction: 0.4, reset_time: new Date(Date.now() + 3_600_000).toISOString() },
      { window: "weekly", remaining_fraction: 0.6, reset_time: new Date(Date.now() + 86_400_000).toISOString() },
    ] }] } },
  };
  writeFileSync(path.join(estado, "quota.json"), JSON.stringify({ leido: Date.now() / 1000 - 3600, json: quota }));

  const r = correrHook(estado);
  assert.equal(r.status, 0);
  assert.ok(Buffer.byteLength(r.stdout) < 1500, `salida de ${Buffer.byteLength(r.stdout)} bytes`);
  assert.match(r.stdout, /\(cupo de hace \d+ min\)/);
  assert.equal(existsSync(agyLog), false, "el arranque no llama a agy con la caché vencida");
  await esperarHasta(() => existsSync(refrescoLog), { tope: 10_000 });
  assert.match(readFileSync(refrescoLog, "utf8"), /--resumen/);
});

// Windows (con la lectura y la existencia inyectadas, así corre en Linux): el reparto.cmd de la instalación es el shim de Trama
// (payload-nativo.js `shimCmd`); el refresco va a node + reparto.js directo, sin cmd. Sin ese shim no se adivina el programa.
const SHIM = '@echo off\r\n"%~dp0..\\node\\node.exe" "%~dp0..\\app\\scripts\\asegurar-cli.mjs" "%~dp0..\\app\\dist-electron\\cli\\reparto.js"\r\n"%~dp0..\\node\\node.exe" "%~dp0..\\app\\dist-electron\\cli\\reparto.js" %*\r\n';
const CMD = "D:\\trama\\bin\\reparto.cmd";

test("Windows: el reparto.cmd de Trama se refresca con node y reparto.js directo, sin cmd", () => {
  assert.deepEqual(programaRefresco(CMD, "win32", () => SHIM, () => true), {
    file: "D:\\trama\\node\\node.exe",
    args: ["D:\\trama\\app\\dist-electron\\cli\\reparto.js"],
  });
  assert.deepEqual(destinoShimTrama(CMD, () => SHIM, (f) => !f.endsWith("reparto.js")), null, "sin reparto.js no hay destino");
});

test("Windows: un .cmd que no es el shim de Trama no se refresca (null), y en Linux el reparto va tal cual", () => {
  assert.equal(programaRefresco(CMD, "win32", () => "@echo off\r\nreparto.exe %*\r\n", () => true), null);
  assert.equal(programaRefresco(CMD, "win32", () => null, () => true), null);
  assert.deepEqual(programaRefresco("/usr/bin/reparto", "linux"), { file: "/usr/bin/reparto", args: [] });
});
