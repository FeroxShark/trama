import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { archivoCupoCodex, leerCupoCodexVivo, refrescarCupoCodex } from "../electron/cli/cupo-codex.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const REPARTO_TS = path.join(import.meta.dirname, "..", "electron", "cli", "reparto.ts");
const AHORA = "2026-12-16T12:00:00Z";
const T = (iso: string) => Date.parse(iso) / 1000;
const VUELVE_5H = T("2026-12-16T16:00:00Z");
const VUELVE_7D = T("2026-12-21T00:00:00Z");
const win = process.platform === "win32";

const corto = (usedPercent: number, resetsAt = VUELVE_5H) => ({ usedPercent, windowDurationMins: 300, resetsAt });
const semanal = (usedPercent: number) => ({ usedPercent, windowDurationMins: 10080, resetsAt: VUELVE_7D });

const FALSO = String.raw`
import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { appendFileSync, readFileSync } from "node:fs";
if (process.argv[2] === "login") {
  process.stderr.write("Logged in using ChatGPT\n");
  process.exit(0);
}
assert.deepEqual(process.argv.slice(2), ["app-server"]);
assert.equal(process.env.OPENAI_API_KEY, undefined);
assert.equal(process.env.CODEX_API_KEY, undefined);
appendFileSync(process.env.CODEX_INTENTOS, "intento\n");
const cfg = JSON.parse(readFileSync(process.env.CODEX_RESPUESTA, "utf8"));
let paso = 0;
const enviar = (m) => process.stdout.write(JSON.stringify(m) + "\n");
for await (const linea of createInterface({ input: process.stdin })) {
  const m = JSON.parse(linea);
  paso++;
  if (paso === 1) {
    assert.equal(m.id, 1);
    assert.equal(m.method, "initialize");
    assert.equal(m.params.clientInfo.name, "trama");
    enviar({ id: 1, result: {} });
  } else if (paso === 2) {
    assert.deepEqual(m, { method: "initialized" });
  } else {
    assert.equal(paso, 3);
    assert.deepEqual(m, { id: 2, method: "account/rateLimits/read" });
    if (cfg.error) {
      enviar({ id: 2, error: { message: "sin sesión" } });
    } else {
      const respuesta = JSON.stringify({ id: 2, result: {
        rateLimits: { ...cfg, accountId: "identificador-falso", credits: { resetId: "reinicio-falso" } },
        rateLimitsByLimitId: { sobrante: "credencial-falsa" },
      } });
      enviar({ method: "account/rateLimits/updated" });
      process.stdout.write(respuesta.slice(0, 12));
      process.stdout.write(respuesta.slice(12) + "\r\n");
    }
  }
}
`;

function entorno(t: TestContext, tieneAuth = true) {
  const tmp = carpetaTemporal("reparto-codex-");
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const home = path.join(tmp, "perfil");
  const bin = path.join(tmp, "bin");
  mkdirSync(home);
  mkdirSync(bin);
  if (tieneAuth) writeFileSync(path.join(home, "auth.json"), "{}");
  const falso = path.join(bin, "servidor-falso.mjs");
  const codex = path.join(bin, win ? "codex.cmd" : "codex");
  writeFileSync(falso, FALSO);
  writeFileSync(codex, win ? '@ECHO off\r\n"%_prog%" "%dp0%\\servidor-falso.mjs" %*\r\n' : '#!/bin/sh\nexec "$CODEX_NODE" "$CODEX_FALSO" "$@"\n', { mode: 0o755 });

  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PA_|REPARTO_|TRAMA_|CODEX_)/.test(k) && k.toUpperCase() !== "PATH" && k !== "STATE"));
  const env = {
    ...base,
    HOME: tmp,
    USERPROFILE: tmp,
    LOCALAPPDATA: tmp,
    APPDATA: tmp,
    CODEX_HOME: home,
    CODEX_NODE: process.execPath,
    CODEX_FALSO: falso,
    CODEX_INTENTOS: path.join(tmp, "intentos"),
    CODEX_RESPUESTA: path.join(tmp, "respuesta.json"),
    OPENAI_API_KEY: "clave-falsa",
    CODEX_API_KEY: "clave-falsa",
    HILOS_CODEX: codex,
    PATH: path.dirname(process.execPath),
    REPARTO_STATE: path.join(tmp, "estado"),
    REPARTO_AGY: "0",
    REPARTO_CLAUDE: "0",
    REPARTO_CUENTAS_BIN: path.join(tmp, "no-hay-cuentas"),
    REPARTO_AVISAR: "0",
    REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}',
    REPARTO_OPENCODE_FIJO: "[]",
    TRAMA_MODELOS: path.join(tmp, "no-hay.json"),
    PA_STATE: path.join(tmp, "pa-estado"),
  };
  const archivo = archivoCupoCodex(env.REPARTO_STATE, env.CODEX_HOME);
  const responder = (o: object) => writeFileSync(env.CODEX_RESPUESTA, JSON.stringify(o));
  const intentos = () => existsSync(env.CODEX_INTENTOS) ? readFileSync(env.CODEX_INTENTOS, "utf8").trimEnd().split("\n").length : 0;

  async function chatgpt(ahora: string, vivo = "1") {
    const stdout = await new Promise<string>((resolver, rechazar) => {
      execFile(process.execPath, [REPARTO_TS, "--cupos", "--json"], {
        env: { ...env, REPARTO_AHORA: ahora, REPARTO_CODEX_VIVO: vivo }, windowsHide: true, timeout: 15_000,
      }, (error, salida, stderr) => {
        if (error || stderr) rechazar(error ?? new Error(stderr));
        else resolver(salida);
      });
    });
    return JSON.parse(stdout).suscripciones.find((s: { id: string }) => s.id === "openai");
  }
  async function leer(ahora = AHORA, vivo = "1") {
    const s = await chatgpt(ahora, vivo);
    if (!s) return null;
    const w = (id: string) => s.grupos[0].ventanas.find((v: { id: string }) => v.id === id).usado;
    return { h5: w("5h"), d7: w("7d") };
  }

  const plan = async (ahora: string): Promise<string | undefined> => (await chatgpt(ahora)).plan;

  return { home, env, archivo, codex, responder, intentos, leer, plan };
}

function medicion(ts: string, p5: number, p7?: number) {
  const primary = { used_percent: p5, window_minutes: 300, resets_at: VUELVE_5H };
  const secondary = p7 === undefined ? undefined : { used_percent: p7, window_minutes: 10080, resets_at: VUELVE_7D };
  return JSON.stringify({ timestamp: ts, payload: { rate_limits: { primary, secondary } } });
}

function rollout(home: string, nombre: string, lineas: string[], mtimeIso: string) {
  const dir = path.join(home, "sessions", "2026", "12", "16");
  mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `rollout-${nombre}.jsonl`);
  writeFileSync(f, lineas.join("\n") + "\n");
  utimesSync(f, T(mtimeIso), T(mtimeIso));
}

test("rollouts: gana el timestamp de la medición aunque su archivo se haya tocado antes", async (t) => {
  const x = entorno(t);
  const vieja = medicion("2026-12-16T08:00:00Z", 30, 20);
  const posterior = medicion("2026-12-16T11:00:00Z", 90, 80);
  rollout(x.home, "a", [posterior], "2026-12-16T11:00:01Z");
  rollout(x.home, "b", [vieja, JSON.stringify({ timestamp: "2026-12-16T11:30:00Z", payload: { type: "mensaje" } })], "2026-12-16T11:30:00Z");
  assert.deepEqual(await x.leer(AHORA, "0"), { h5: 0.9, d7: 0.8 });
  assert.equal(x.intentos(), 0);
});

test("rollouts: cada ventana sale de su medición más reciente", async (t) => {
  const x = entorno(t);
  rollout(x.home, "a", [medicion("2026-12-16T10:00:00Z", 10, 70)], "2026-12-16T10:00:00Z");
  rollout(x.home, "b", [medicion("2026-12-16T11:00:00Z", 55)], "2026-12-16T11:00:00Z");
  assert.deepEqual(await x.leer(AHORA, "0"), { h5: 0.55, d7: 0.7 });
});

test("el 0 % en vivo gana al 95 % del rollout y se guarda sin datos de la cuenta", async (t) => {
  const x = entorno(t);
  const antes = "2026-12-15T11:38:00Z";
  rollout(x.home, "viejo", [medicion(antes, 95, 95)], antes);
  const limites = { primary: corto(0), secondary: semanal(0) };
  x.responder(limites);
  assert.deepEqual(await x.leer(), { h5: 0, d7: 0 });
  assert.deepEqual(JSON.parse(readFileSync(x.archivo, "utf8")), {
    intento: Date.parse(AHORA), lectura: { hora: Date.parse(AHORA), limites },
  });
  assert.equal(x.intentos(), 1);
  assert.deepEqual(await x.leer("2026-12-16T12:00:59Z"), { h5: 0, d7: 0 });
  assert.equal(x.intentos(), 1);
});

test("si falla el vivo, usa por ventana la lectura guardada o el rollout más nuevo y pausa 60 s", async (t) => {
  const x = entorno(t);
  x.responder({ primary: corto(20), secondary: semanal(30) });
  assert.deepEqual(await x.leer(), { h5: 0.2, d7: 0.3 });
  const nuevo = "2026-12-16T12:00:30Z";
  rollout(x.home, "nuevo", [medicion(nuevo, 40)], nuevo);
  x.responder({ error: true });
  assert.deepEqual(await x.leer("2026-12-16T12:01:00Z"), { h5: 0.4, d7: 0.3 });
  assert.deepEqual(await x.leer("2026-12-16T12:01:59Z"), { h5: 0.4, d7: 0.3 });
  assert.equal(x.intentos(), 2);
  x.responder({ primary: corto(50), secondary: semanal(60) });
  assert.deepEqual(await x.leer("2026-12-16T12:02:00Z"), { h5: 0.5, d7: 0.6 });
  assert.equal(x.intentos(), 3);
});

test("una ventana que se reinició queda sin dato al vencer, también si luego falla el vivo", async (t) => {
  const x = entorno(t);
  const antes = "2026-12-16T11:00:00Z";
  const vencida = JSON.parse(medicion(antes, 95));
  vencida.payload.rate_limits.primary.resets_at = T(AHORA);
  rollout(x.home, "viejo", [JSON.stringify(vencida)], antes);
  x.responder({ primary: corto(95, T("2026-12-16T12:00:10Z")), secondary: semanal(0) });
  assert.deepEqual(await x.leer(), { h5: 0.95, d7: 0 });
  assert.deepEqual(await x.leer("2026-12-16T12:00:10Z"), { h5: null, d7: 0 });
  x.responder({ error: true });
  assert.deepEqual(await x.leer("2026-12-16T12:01:00Z"), { h5: null, d7: 0 });
});

test("sin auth.json no arranca el servidor", async (t) => {
  const x = entorno(t, false);
  assert.equal(await x.leer(), null);
  assert.equal(x.intentos(), 0);
});

test("las lecturas simultáneas comparten un único servidor", async (t) => {
  const x = entorno(t);
  const limites = { primary: corto(0), secondary: semanal(0) };
  x.responder(limites);
  const opciones = { env: x.env, reloj: () => Date.parse(AHORA) };
  const lecturas = await Promise.all([
    refrescarCupoCodex(x.archivo, x.codex, opciones),
    refrescarCupoCodex(x.archivo, x.codex, opciones),
  ]);
  assert.deepEqual(lecturas, Array(2).fill({ hora: Date.parse(AHORA), limites }));
  assert.equal(x.intentos(), 1);
});

test("a los 5 s cierra el PID del servidor que no contesta", async (t) => {
  const x = entorno(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const arrancado = Promise.withResolvers<ReturnType<typeof spawn>>();
  const cerrado = Promise.withResolvers<unknown[]>();
  const lectura = leerCupoCodexVivo(process.execPath, {
    env: x.env,
    lanzar: (bin, _args, opciones) => {
      assert.equal(opciones.windowsHide, true);
      const hijo = spawn(bin, ["-e", "process.stdin.resume()"], { ...opciones, windowsHide: true });
      hijo.once("spawn", () => arrancado.resolve(hijo));
      hijo.once("close", (...args) => cerrado.resolve(args));
      return hijo;
    },
  });
  const hijo = await arrancado.promise;
  t.mock.timers.tick(4_999);
  assert.equal(hijo.killed, false);
  t.mock.timers.tick(1);
  assert.equal(await lectura, null);
  assert.equal(hijo.killed, true);
  assert.deepEqual(await cerrado.promise, [null, "SIGKILL"]);
});

test("el plan de la cuenta sale de la lectura en vivo, se guarda y llega a los cupos; «unknown» es no saberlo", async (t) => {
  const x = entorno(t);
  const lecturaDe = () => JSON.parse(readFileSync(x.archivo, "utf8")).lectura as { plan?: string };
  x.responder({ primary: semanal(0), planType: "free" });
  await x.leer();
  assert.equal(lecturaDe().plan, "free");
  assert.equal(await x.plan("2026-12-16T12:00:30Z"), "free");
  x.responder({ error: true });
  assert.equal(await x.plan("2026-12-16T12:01:01Z"), "free", "si falla el vivo queda el último que se supo");
  x.responder({ primary: semanal(0), planType: "plus" });
  assert.equal(await x.plan("2026-12-16T12:03:00Z"), "plus");
  x.responder({ primary: semanal(0), planType: "unknown" });
  assert.equal(await x.plan("2026-12-16T12:05:00Z"), undefined);
});
