// Guardia de workers en Codex 0.171+: registro en hooks.json, confianza en config.toml (`[hooks.state."..."]`)
// y preservación + remapeo de esa confianza dentro del CODEX_HOME temporal de un preset.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
  aplicarConfianzaHookCodex,
  claveEstadoHookCodex,
  comandoGuardiaCodex,
  copiarHooksCodexAislado,
  hashHookCodex,
  MATCHER_GUARDIA_CODEX,
  MENSAJE_GUARDIA_CODEX,
  registrarGuardiaCodex,
  remapearConfianzaHooksCodex,
  TIMEOUT_GUARDIA_CODEX,
} from "../electron/cli/hooks.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { armarLanzamiento, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { aislarSkills, ejecutarOtro } from "../electron/cli/pa/otros-motores.ts";
import { presetsFabrica } from "../electron/presets-tipos.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const mudo = { out: () => {}, err: () => {} };
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const GUARDIA_REAL = path.join(REPO, "motor", "hooks", "guardias-worker.mjs");
const REGISTRAR_REAL = path.join(REPO, "motor", "hooks", "registrar-guardia-codex.mjs");

function crearCasa(t: TestContext) {
  const raiz = carpetaTemporal("codex-hooks-");
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const claude = path.join(raiz, "claude");
  for (const s of ["taste-skill", "otra"]) {
    mkdirSync(path.join(claude, "skills", s), { recursive: true });
    writeFileSync(path.join(claude, "skills", s, "SKILL.md"), "x\n");
  }
  const env: Record<string, string> = {
    HOME: raiz,
    USERPROFILE: raiz,
    LOCALAPPDATA: path.join(raiz, "local"),
    PA_STATE: path.join(raiz, "estado"),
    CLAUDE_CONFIG_DIR: claude,
  };
  const pa = prologo([], env, mudo);
  return { raiz, env, pa };
}

test("hashHookCodex coincide exactamente con la huella SHA-256 de Codex 0.171", () => {
  const hash = hashHookCodex({
    evento: "pre_tool_use",
    matcher: MATCHER_GUARDIA_CODEX,
    command: "'/usr/bin/node' '/home/usuario/.local/share/trama/fuente/motor/hooks/guardias-worker.mjs' codex",
    timeout: TIMEOUT_GUARDIA_CODEX,
    async: false,
    statusMessage: MENSAJE_GUARDIA_CODEX,
  });
  assert.equal(hash, "sha256:d45a57ee10a0916f284fe25f3c799e69065ddaa4bf04f67fbb377f011fb3a11a");
});

test("aplicarConfianzaHookCodex y remapearConfianzaHooksCodex soportan rutas Linux y Windows y conservan el resto", () => {
  const winOrig = "C:\\Users\\Ana\\.codex\\hooks.json";
  const winTmp = "C:\\Users\\Ana\\AppData\\Local\\trama\\tmp\\pa-codex-1\\hooks.json";
  const claveWin = claveEstadoHookCodex(winOrig, "pre_tool_use", 0, 0);
  const hash1 = "sha256:1111";
  const hash2 = "sha256:2222";
  const base = 'model = "gpt-6.2-sol"\n\n[mcp_servers.trama]\ncommand = "node"\n';

  const uno = aplicarConfianzaHookCodex(base, claveWin, hash1);
  assert.ok(uno.includes(`[hooks.state.${JSON.stringify(claveWin)}]`));
  assert.ok(uno.includes("enabled = true"));
  assert.ok(uno.includes(`trusted_hash = "${hash1}"`));
  assert.ok(uno.includes("[mcp_servers.trama]"));
  assert.equal(aplicarConfianzaHookCodex(uno, claveWin, hash1), uno, "idempotente");

  const actualizado = aplicarConfianzaHookCodex(uno, claveWin, hash2);
  assert.ok(actualizado.includes(`trusted_hash = "${hash2}"`));
  assert.ok(!actualizado.includes(hash1));

  const remapeado = remapearConfianzaHooksCodex(actualizado, winOrig, winTmp);
  const claveWinTmp = claveEstadoHookCodex(winTmp, "pre_tool_use", 0, 0);
  assert.ok(remapeado.includes(`[hooks.state.${JSON.stringify(claveWinTmp)}]`));
  assert.ok(!remapeado.includes(JSON.stringify(claveWin)));
  assert.ok(remapeado.includes(`trusted_hash = "${hash2}"`));

  // Windows command usa sintaxis PowerShell (`& 'node.exe' '...' codex`)
  assert.equal(
    comandoGuardiaCodex("C:\\trama\\guardias-worker.mjs", { node: "C:\\trama\\node.exe", plataforma: "win32" }),
    "& 'C:\\trama\\node.exe' 'C:\\trama\\guardias-worker.mjs' codex",
  );
});

test("registrarGuardiaCodex deja hooks.json y confianza en config.toml sin pisar hooks ajenos y es idempotente", (t) => {
  const { raiz } = crearCasa(t);
  const codex = path.join(raiz, ".codex");
  mkdirSync(codex, { recursive: true });
  const ajeno = { matcher: "Bash", hooks: [{ type: "command", command: "echo ajeno" }] };
  writeFileSync(path.join(codex, "hooks.json"), JSON.stringify({ hooks: { PreToolUse: [ajeno] } }, null, 2));
  writeFileSync(path.join(codex, "config.toml"), 'model = "gpt-6.2-sol"\n');

  const r1 = registrarGuardiaCodex(codex, { guardia: GUARDIA_REAL, node: process.execPath });
  assert.equal(r1.estado, "registrado");
  assert.equal(r1.clave, `${path.resolve(codex, "hooks.json")}:pre_tool_use:1:0`);

  const hooks = JSON.parse(readFileSync(path.join(codex, "hooks.json"), "utf8"));
  assert.deepEqual(hooks.hooks.PreToolUse[0], ajeno);
  assert.equal(hooks.hooks.PreToolUse[1].matcher, MATCHER_GUARDIA_CODEX);
  assert.equal(hooks.hooks.PreToolUse[1].hooks[0].statusMessage, MENSAJE_GUARDIA_CODEX);

  const toml = readFileSync(path.join(codex, "config.toml"), "utf8");
  assert.ok(toml.includes('model = "gpt-6.2-sol"'));
  assert.ok(toml.includes(`[hooks.state.${JSON.stringify(r1.clave)}]`));
  assert.ok(toml.includes("enabled = true"));
  assert.ok(toml.includes(`trusted_hash = ${JSON.stringify(r1.hash)}`));

  const r2 = registrarGuardiaCodex(codex, { guardia: GUARDIA_REAL, node: process.execPath });
  assert.equal(r2.estado, "ya");

  // Con conservarExistente=true no pisa un comando cuyo archivo ya existe
  const r3 = registrarGuardiaCodex(codex, { guardia: path.join(raiz, "otro-guardias-worker.mjs"), node: process.execPath, conservarExistente: true });
  assert.equal(r3.estado, "ya");
  assert.equal(r3.hash, r1.hash);
});

test("aislarSkills copia hooks.json y remapea la confianza al CODEX_HOME del preset sin tocar el original", (t) => {
  const { raiz, env, pa } = crearCasa(t);
  const codex = path.join(raiz, ".codex");
  mkdirSync(codex, { recursive: true });
  writeFileSync(path.join(codex, "auth.json"), "{}");
  writeFileSync(path.join(codex, "config.toml"), 'model = "gpt-6.2-sol"\n');

  const reg = registrarGuardiaCodex(codex, { guardia: GUARDIA_REAL, node: process.execPath });
  assert.equal(reg.estado, "registrado");
  const origTomlAntes = readFileSync(path.join(codex, "config.toml"), "utf8");

  const preset = presetsFabrica().presets.codigo!;
  const aislado = aislarSkills("codex", pa, env, preset);
  try {
    const tmpHome = aislado.env.CODEX_HOME!;
    assert.notEqual(tmpHome, codex);
    const tmpHooks = path.resolve(tmpHome, "hooks.json");
    const tmpToml = readFileSync(path.join(tmpHome, "config.toml"), "utf8");
    const claveTmp = claveEstadoHookCodex(tmpHooks, "pre_tool_use", 0, 0);

    assert.ok(existsSync(tmpHooks), "hooks.json existe en el CODEX_HOME del preset");
    assert.ok(tmpToml.includes(`[hooks.state.${JSON.stringify(claveTmp)}]`), "la clave de confianza apunta al hooks.json del preset");
    assert.ok(tmpToml.includes("enabled = true"));
    assert.ok(tmpToml.includes(`trusted_hash = ${JSON.stringify(reg.hash)}`));
    assert.ok(!tmpToml.includes(JSON.stringify(reg.clave)), "no deja la clave vieja como única confianza");
    assert.equal(readFileSync(path.join(codex, "config.toml"), "utf8"), origTomlAntes, "el config.toml original no se ensucia");
  } finally {
    aislado.limpiar();
  }
});

test("copiarHooksCodexAislado también agrega confianza si orig tenía hooks.json pero aún no tenía hooks.state en config.toml", (t) => {
  const { raiz } = crearCasa(t);
  const orig = path.join(raiz, "orig");
  const tmp = path.join(raiz, "tmp");
  mkdirSync(orig, { recursive: true });
  mkdirSync(tmp, { recursive: true });
  const cmd = comandoGuardiaCodex(GUARDIA_REAL, { node: process.execPath });
  writeFileSync(
    path.join(orig, "hooks.json"),
    JSON.stringify({ hooks: { PreToolUse: [{ matcher: MATCHER_GUARDIA_CODEX, hooks: [{ type: "command", command: cmd, timeout: TIMEOUT_GUARDIA_CODEX, statusMessage: MENSAJE_GUARDIA_CODEX }] }] } }),
  );
  writeFileSync(path.join(orig, "config.toml"), 'model = "gpt-6.2-sol"\n');

  assert.equal(copiarHooksCodexAislado(orig, tmp), true);
  const tmpToml = readFileSync(path.join(tmp, "config.toml"), "utf8");
  const claveTmp = claveEstadoHookCodex(path.resolve(tmp, "hooks.json"), "pre_tool_use", 0, 0);
  const hashEsperado = hashHookCodex({
    evento: "pre_tool_use",
    matcher: MATCHER_GUARDIA_CODEX,
    command: cmd,
    timeout: TIMEOUT_GUARDIA_CODEX,
    statusMessage: MENSAJE_GUARDIA_CODEX,
  });
  assert.ok(tmpToml.includes(`[hooks.state.${JSON.stringify(claveTmp)}]`));
  assert.ok(tmpToml.includes(`trusted_hash = ${JSON.stringify(hashEsperado)}`));
});

test("ejecutarOtro: un worker Codex con preset recibe hooks.json y confianza activos en su CODEX_HOME", { skip: process.platform === "win32" }, async (t) => {
  const { raiz, env } = crearCasa(t);
  const bin = path.join(raiz, "bin");
  mkdirSync(bin, { recursive: true });
  const visto = path.join(raiz, "visto.json");
  writeFileSync(
    path.join(bin, "codex"),
    `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const h = process.env.CODEX_HOME;
fs.writeFileSync(${JSON.stringify(visto)}, JSON.stringify({
  home: h,
  paWorker: process.env.PA_WORKER,
  hooks: fs.readFileSync(path.join(h, "hooks.json"), "utf8"),
  config: fs.readFileSync(path.join(h, "config.toml"), "utf8"),
}));
`,
    { mode: 0o755 },
  );
  const pa = prologo([], { ...env, PATH: `${bin}${path.delimiter}${process.env.PATH}` }, mudo);
  const c: Corrida = {
    proyecto: "demo", slug: "demo", ts: "1", ruta: raiz, rutaTrabajo: raiz, rama: "", base: "", origen: "", puesto: "",
    leer: true, usaWorktree: false, tengoLock: false, modelo: "codex:gpt-6.2-sol-high", esfuerzo: "", cuenta: "chatgpt",
    motor: "codex", preset: "codigo", tarea: "x", tareaJefe: "x", lanzo: "jefe", sid: "s", resume: false, conMcp: false,
    maxTurns: "", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: false,
  };
  const l = armarLanzamiento(pa, c);
  mkdirSync(l.dir, { recursive: true });
  await ejecutarOtro(l, { alArrancar: () => {} });

  const v = JSON.parse(readFileSync(visto, "utf8")) as { home: string; paWorker: string; hooks: string; config: string };
  assert.equal(v.paWorker, "1");
  assert.match(v.hooks, /guardias-worker\.mjs/);
  const claveTmp = claveEstadoHookCodex(path.resolve(v.home, "hooks.json"), "pre_tool_use", 0, 0);
  assert.ok(v.config.includes(`[hooks.state.${JSON.stringify(claveTmp)}]`), "el CODEX_HOME temporal tiene la clave de confianza");
  assert.ok(v.config.includes("enabled = true"));
  assert.match(v.config, /trusted_hash = "sha256:[0-9a-f]{64}"/);
  assert.equal(existsSync(v.home), false, "el CODEX_HOME temporal se borra al terminar");
});

test("registrar-guardia-codex.mjs deja también la confianza en config.toml", (t) => {
  const { raiz } = crearCasa(t);
  const codex = path.join(raiz, "codex-cli");
  mkdirSync(codex, { recursive: true });
  const r = spawnSync(process.execPath, [REGISTRAR_REAL, codex, process.execPath], { encoding: "utf8", windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  const toml = readFileSync(path.join(codex, "config.toml"), "utf8");
  const clave = claveEstadoHookCodex(path.resolve(codex, "hooks.json"), "pre_tool_use", 0, 0);
  assert.ok(toml.includes(`[hooks.state.${JSON.stringify(clave)}]`));
  assert.ok(toml.includes("enabled = true"));
  assert.match(toml, /trusted_hash = "sha256:[0-9a-f]{64}"/);
});
