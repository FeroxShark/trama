// `pa` sin `-m` no lanza un worker de codex cuando codex entra con clave de API (se cobra por uso): ni por la asignación fija de
// modelos.json, ni si reparto falla, ni porque reparto lo ofrezca. Con `-m` sigue andando, y con la suscripción no cambia nada.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { motoresDe } from "../electron/cli/pa/otros-motores.ts";
import type { Llamada } from "../electron/cli/pa/politica.ts";
import { chequeoCodex, textoDe } from "../electron/cli/pa/motores/chequeo.ts";
import { CHATGPT, CLAVE, codexFalso } from "./codex-falso-login.ts";
import { testPosix as test } from "./plataforma.ts";

const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "codex-clave-pa-")));
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const ID = "codex:gpt-6.2-sol-high";
const FIJO = { version: 1, reparto: "fijo", workers: { default: { modelo: ID, effort: "high" } } };
const AUTO = { version: 1, workers: { default: { modelo: ID, effort: "high" } } };

function mundo(login: string, modelos: object = { version: 1 }) {
  const raiz = path.join(tmp, `m${n++}`);
  const home = path.join(raiz, "home");
  const proy = path.join(raiz, "demo");
  const codexHome = path.join(raiz, "codex");
  for (const d of [path.join(home, ".config", "proyectos"), proy, codexHome]) mkdirSync(d, { recursive: true });
  spawnSync("git", ["-C", proy, "init", "-q", "-b", "main"]);
  writeFileSync(path.join(home, ".config", "proyectos", "registry.json"), JSON.stringify({ projects: [{ name: "demo", path: proy }] }));
  writeFileSync(path.join(codexHome, "auth.json"), "{}");
  // El `reparto` de verdad (con PA_REPARTO=0 `pa` igual lo consulta) no sale a mirar cupos de nadie.
  writeFileSync(path.join(raiz, "cupos.json"), '{"version":1,"suscripciones":[]}');
  writeFileSync(path.join(raiz, "modelos.json"), JSON.stringify(modelos));
  const { bin, consultas } = codexFalso(raiz, login);
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|REPARTO_|CLAUDE|CODEX_)/.test(k)) env[k] = v;
  Object.assign(env, {
    HOME: home, USER: "ana", XDG_CONFIG_HOME: path.join(home, ".config"), PA_STATE: path.join(raiz, "estado"), PROYECTOS_REGISTRY: path.join(home, ".config", "proyectos", "registry.json"),
    TRAMA_MODELOS: path.join(raiz, "modelos.json"), PA_TIPO: "codigo-acotado", PA_JEFE: "", PA_JEFE_ID: "", CODEX_HOME: codexHome, HILOS_CODEX: bin,
    REPARTO_CUPOS_FIJOS: path.join(raiz, "cupos.json"), REPARTO_AA: "0", REPARTO_AA_FOTO: "0",
  });
  /** Un reparto de mentira (un script): `--tipo` contesta `modelo`, o falla. */
  const reparto = (modelo: string | null) => {
    const f = path.join(raiz, "reparto");
    const dice = modelo ? `case "$1" in --tipo) echo '${JSON.stringify({ modelo, effort: "high", motivo: "de mentira" })}';; esac\nexit 0` : "exit 1";
    writeFileSync(f, `#!/bin/sh\n${dice}\n`, { mode: 0o755 });
    env.PA_REPARTO = f;
  };
  reparto(null);
  const pa = async (...args: string[]) => {
    let err = "";
    let l: Llamada | null = null;
    const deps: Deps = { motores: motoresDe, proyecto: { lanzar: (x) => ((l = x), 0) } };
    const rc = await main(["demo", ...args, "x"], env, { out: () => {}, err: (t) => void (err += t) }, deps);
    const fin = l as Llamada | null;
    return { rc, err, modelo: fin?.modelo ?? "", motor: fin?.motor ?? "" };
  };
  return { env, consultas, reparto, pa };
}

const lineas = (err: string) => err.split("\n").filter((l) => /clave de API/.test(l));

for (const [caso, preparar] of [
  ["reparto fijo", () => mundo(CLAVE, FIJO)],
  ["reparto caído", () => mundo(CLAVE, AUTO)],
  ["PA_REPARTO=0", () => {
    const m = mundo(CLAVE, AUTO);
    m.env.PA_REPARTO = "0";
    return m;
  }],
  ["reparto que lo ofrece", () => {
    const m = mundo(CLAVE);
    m.reparto(ID);
    return m;
  }],
] as const) {
  test(`${caso}, con clave de API: sin -m no sale por codex y lo dice`, async () => {
    const r = await preparar().pa();
    assert.equal(r.rc, 0, r.err);
    assert.match(r.modelo, /^claude-/, r.err);
    assert.equal(r.motor, "claude");
    assert.ok(lineas(r.err).length >= 1, r.err);
    assert.match(r.err, new RegExp(`-m ${ID}`), "dice cómo elegirlo a mano");
    assert.doesNotMatch(r.err, /sk-inventada/);
  });
}

for (const [caso, preparar] of [
  ["reparto fijo", () => mundo(CHATGPT, FIJO)],
  ["reparto caído", () => mundo(CHATGPT, AUTO)],
  ["reparto que lo ofrece", () => {
    const m = mundo(CHATGPT);
    m.reparto(ID);
    return m;
  }],
] as const) {
  test(`${caso}, con la suscripción: sigue saliendo por codex`, async () => {
    const r = await preparar().pa();
    assert.equal(r.rc, 0, r.err);
    assert.deepEqual([r.modelo, r.motor], [ID, "codex"], r.err);
  });
}

test("con -m expreso y clave de API sigue andando", async () => {
  const r = await mundo(CLAVE, FIJO).pa("-m", ID);
  assert.equal(r.rc, 0, r.err);
  assert.deepEqual([r.modelo, r.motor], [ID, "codex"], r.err);
  assert.equal(lineas(r.err).length, 0, r.err);
});

test("el chequeo automático de codex rechaza lo que no sea la suscripción; el de -m, no", () => {
  const ver = (login: string, sinPedirlo: boolean) => textoDe(chequeoCodex({ proyecto: "demo", tarea: "x", env: mundo(login).env, sinPedirlo: sinPedirlo ? ID : undefined }));
  assert.match(ver(CLAVE, true), /clave de API/);
  assert.match(ver("process.exit(0);", true), /no pude saber/);
  assert.match(ver(`process.stderr.write("Not logged in\\n"); process.exit(1);`, true), /no tiene sesión/);
  assert.equal(ver(CHATGPT, true), "");
  assert.equal(ver(CLAVE, false), "");
});
