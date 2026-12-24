// motor/hooks/salida-larga.mjs: una salida larga de la terminal entra al chat con sus dos puntas y la ruta de la entera, en workers y líderes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { settingsCierreCupo } from "../electron/cierre-cupo-texto.ts";
import { SALIDA_DE_ERROR_MAX } from "../electron/cli/hooks.ts";
import { envDeLaLlamada, settingsWorker } from "../electron/cli/pa/lanzar.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { entornoClaude } from "../electron/lider-arma.ts";
import { POSIX } from "./plataforma.ts";

const HOOKS = path.join(import.meta.dirname, "..", "..", "motor", "hooks");
const casa = mkdtempSync(path.join(tmpdir(), "trama-salida-"));
after(() => rmSync(casa, { recursive: true, force: true }));

const larga = (n: number) => {
  let s = "PRIMERA\n";
  for (let i = 0; s.length < n - 7; i++) s += `renglón ${i} ñandú 🐧\n`;
  return `${s.slice(0, n - 7).replace(/[\uD800-\uDBFF]$/, "x")}\nÚLTIMA`;
};
let id = 0;
function correr(respuesta: Record<string, unknown>, mas: Record<string, unknown> = {}) {
  const entrada = {
    hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "x" }, tool_use_id: `toolu_${++id}`,
    transcript_path: path.join(casa, "sesion.jsonl"), tool_response: { stdout: "", stderr: "", interrupted: false, isImage: false, ...respuesta }, ...mas,
  };
  const r = spawnSync(process.execPath, [path.join(HOOKS, "salida-larga.mjs")], { input: JSON.stringify(entrada), encoding: "utf8", windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.updatedToolOutput : null;
}
const rutaEn = (s: string) => /Entera en (.+?) — /.exec(s)![1]!;

test("100 000 caracteres: quedan el principio, el final y la ruta de la entera", () => {
  for (const tool_name of ["Bash", "PowerShell"]) {
    const texto = larga(100_000);
    const r = correr({ stdout: texto, stderr: "aviso" }, { tool_name });
    assert.ok(r.stdout.length < 5_000, `${r.stdout.length}`);
    assert.match(r.stdout, /\nPRIMERA\n/);
    assert.match(r.stdout, /\nÚLTIMA$/);
    assert.ok(!r.stdout.includes("\uFFFD"));
    assert.equal(r.stderr, "aviso", "lo demás no se toca");
    const f = rutaEn(r.stdout);
    assert.equal(readFileSync(f, "utf8"), texto, "no se pierde nada");
    if (POSIX) assert.equal(statSync(f).mode & 0o777, 0o600);
  }
});

test("la que ya guardó Claude Code: se usa su archivo, sin otra copia, y su final sale de ahí", () => {
  const f = path.join(casa, "guardada.txt");
  const texto = larga(400_000);
  writeFileSync(f, texto);
  const r = correr({ stdout: texto.slice(0, 30_000), persistedOutputPath: f, persistedOutputSize: 400_000 });
  assert.equal(rutaEn(r.stdout), f);
  assert.match(r.stdout, /\nÚLTIMA$/);
  assert.ok(!r.stdout.includes("\uFFFD"), "los cortes no parten un carácter");
  assert.equal(r.persistedOutputPath, undefined, "si queda, Claude Code muestra sólo el principio");
  assert.ok(!existsSync(path.join(casa, "sesion", "tool-results", `toolu_${id}-entera.txt`)));
});

test("un solo renglón enorme también se recorta", () => {
  const r = correr({ stdout: "x".repeat(50_000) });
  assert.ok(r.stdout.length < 5_000 && r.stdout.length > 4_000);
});

test("lo que no se toca: hasta 16 000, una imagen, otra herramienta, un comando que falló o si no se puede guardar", () => {
  assert.equal(correr({ stdout: larga(16_000) }), null);
  assert.equal(correr({ stdout: larga(50_000), isImage: true }), null);
  assert.equal(correr({ stdout: larga(50_000) }, { tool_name: "Read" }), null);
  assert.equal(correr({}, { hook_event_name: "PostToolUseFailure", tool_response: undefined, error: larga(50_000) }), null);
  assert.equal(correr({ stdout: larga(50_000) }, { transcript_path: undefined }), null);
  assert.equal(correr({ stdout: larga(50_000) }, { tool_use_id: "../afuera" }), null);
  assert.equal(correr({ stdout: "x", persistedOutputPath: path.join(casa, "no-existe") }), null);
});

test("se registra una vez en el worker y en el líder, y los dos leen el final de un comando que falla", () => {
  const veces = (settings: string) => (JSON.parse(settings).hooks.PostToolUse as { matcher?: string; hooks: { command: string }[] }[])
    .filter((g) => g.hooks.some((h) => h.command.includes("salida-larga.mjs"))).map((g) => g.matcher);
  const pa = { env: {}, io: { out: () => {}, err: () => {} }, home: casa, plat: process.platform, hooks: HOOKS } as unknown as Pa;
  const matcher = process.platform === "win32" ? "Bash|PowerShell" : "Bash";
  assert.deepEqual(veces(settingsWorker(pa, { hb: path.join(casa, "w.heartbeat"), leer: false, local: true, node: process.execPath })), [matcher]);
  assert.deepEqual(veces(settingsCierreCupo(HOOKS, { conSalida: true })), [matcher]);
  assert.deepEqual(veces(settingsCierreCupo(HOOKS, { conSalida: true, plataforma: "win32" })), ["Bash|PowerShell"]);
  assert.deepEqual(veces(settingsCierreCupo(HOOKS)), []);

  const sinTope = envDeLaLlamada(pa, {} as Parameters<typeof envDeLaLlamada>[1]);
  assert.equal(sinTope.BASH_MAX_OUTPUT_LENGTH, SALIDA_DE_ERROR_MAX);
  assert.equal(entornoClaude({ PATH: "/usr/bin" }, casa).BASH_MAX_OUTPUT_LENGTH, SALIDA_DE_ERROR_MAX);
  // Lo que fijó la persona manda.
  assert.equal(envDeLaLlamada({ ...pa, env: { BASH_MAX_OUTPUT_LENGTH: "9000" } } as Pa, {} as Parameters<typeof envDeLaLlamada>[1]).BASH_MAX_OUTPUT_LENGTH, undefined);
  assert.equal(entornoClaude({ PATH: "/usr/bin", BASH_MAX_OUTPUT_LENGTH: "9000" }, casa).BASH_MAX_OUTPUT_LENGTH, "9000");
});
