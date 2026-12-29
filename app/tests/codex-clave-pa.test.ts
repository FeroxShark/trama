// `pa` sin `-m` no lanza un worker de codex cuando codex entra con clave de API (se cobra por uso): ni por la asignación fija de
// modelos.json, ni si reparto falla, ni porque reparto lo ofrezca. Con `-m` sale si la persona lo eligió, y con la suscripción no cambia nada.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after } from "node:test";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { motoresDe } from "../electron/cli/pa/otros-motores.ts";
import type { Llamada } from "../electron/cli/pa/politica.ts";
import { chequeoCodex, textoDe } from "../electron/cli/pa/motores/chequeo.ts";
import { CHATGPT, CLAVE, codexFalso } from "./codex-falso-login.ts";
import { testPosix as test } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = realpathSync(carpetaTemporal("codex-clave-pa-"));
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
  let cuentas: Deps["cuentas"];
  const pa = async (...args: string[]) => {
    let err = "";
    let l: Llamada | null = null;
    const deps: Deps = { motores: motoresDe, proyecto: { lanzar: (x) => ((l = x), 0) }, ...(cuentas ? { cuentas } : {}) };
    const rc = await main(["demo", ...args, "x"], env, { out: () => {}, err: (t) => void (err += t) }, deps);
    const fin = l as Llamada | null;
    return { rc, err, modelo: fin?.modelo ?? "", motor: fin?.motor ?? "", cuenta: fin?.cuentaUsada ?? "", cuentaEnv: (fin?.cuentaEnv ?? []).join(" ") };
  };
  /** Una segunda cuenta de ChatGPT («otra»), con su propia carpeta de codex; `preferida`: la que eligió la persona. */
  const otraCuenta = (preferida: boolean) => {
    const dir = path.join(raiz, "codex-otra");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "auth.json"), "{}");
    const f = path.join(raiz, "cuentas.json");
    writeFileSync(f, JSON.stringify({ version: 1, cuentas: [{ id: "otra", proveedor: "chatgpt", nombre: "Otra", dir }], ...(preferida ? { preferidas: { chatgpt: "otra" } } : {}) }));
    env.TRAMA_CUENTAS = f;
    cuentas = () => ({ env: async (id) => (id === "otra" ? { rc: 0, salida: JSON.stringify({ proveedor: "chatgpt", sacar: ["OPENAI_API_KEY"], poner: { CODEX_HOME: dir } }) } : { rc: 1, salida: "no existe" }) });
  };
  return { env, consultas, reparto, pa, otraCuenta };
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

test("con -m y clave de API sale sólo si la persona lo eligió; con la suscripción, siempre", async () => {
  const no = await mundo(CLAVE).pa("-m", ID);
  assert.deepEqual([no.rc, no.modelo], [98, ""], no.err);
  assert.match(no.err, /se paga aparte del plan \(codex está conectado con clave de API.*--ok-dueno/);
  const lista = mundo(CLAVE);
  lista.env.PA_FALLBACK_RESTO = "claude-sonnet-5-5";
  assert.equal((await lista.pa("-m", ID)).rc, 96, "en una lista sigue el próximo");
  const ventana = mundo(CLAVE);
  ventana.env.PA_PAGO_OK = ID;
  for (const r of [await mundo(CLAVE).pa("-m", ID, "--ok-dueno"), await ventana.pa("-m", ID), await mundo(CLAVE, { version: 1, workers: { "codigo-acotado": { modelo: ID } } }).pa("-m", ID), await mundo(CHATGPT).pa("-m", ID)]) {
    assert.equal(r.rc, 0, r.err);
    assert.deepEqual([r.modelo, r.motor], [ID, "codex"], r.err);
    assert.equal(lineas(r.err).length, 0, r.err);
  }
});

test("con -m y sin saber con qué entra no sale sin el sí, y dice qué hacer; una falla pasajera se pregunta de nuevo", async () => {
  const no = await mundo("process.exit(0);").pa("-m", ID);
  assert.deepEqual([no.rc, no.modelo], [98, ""], no.err);
  assert.match(no.err, /no pude saber si codex entra con la suscripción.*si usás la suscripción, entrá con `codex login` y repetila.*--ok-dueno/);
  const si = await mundo("process.exit(0);").pa("-m", ID, "--ok-dueno");
  assert.deepEqual([si.rc, si.modelo], [0, ID], si.err);
  // la primera vez falla y la segunda contesta
  const m = mundo(`const { existsSync, writeFileSync } = await import("node:fs"); const f = process.argv[1] + ".ya"; if (existsSync(f)) { ${CHATGPT} } else { writeFileSync(f, ""); process.exit(1); }`);
  const r = await m.pa("-m", ID);
  assert.deepEqual([r.rc, r.modelo, r.motor], [0, ID, "codex"], r.err);
  assert.equal(m.consultas(), 2);
});

test("el chequeo automático de codex y el de -m rechazan lo que no sea la suscripción", () => {
  const ver = (login: string, sinPedirlo: boolean) => textoDe(chequeoCodex({ proyecto: "demo", tarea: "x", env: mundo(login).env, sinPedirlo: sinPedirlo ? ID : undefined }));
  assert.match(ver(CLAVE, true), /clave de API/);
  assert.match(ver("process.exit(0);", true), /no pude saber/);
  assert.match(ver(`process.stderr.write("Not logged in\\n"); process.exit(1);`, true), /no tiene sesión/);
  assert.equal(ver(CHATGPT, true), "");
  assert.match(ver(CLAVE, false), /clave de API/);
  assert.match(ver("process.exit(0);", false), /no pude saber/);
  assert.equal(ver(CHATGPT, false), "");
});

// Con dos cuentas de ChatGPT vale la de la cuenta con la que va a correr, no la de siempre.
/** Un codex que entra distinto según la carpeta: `otra` es la de la segunda cuenta. */
const segunCuenta = (siempre: string, otra: string) => `if (process.env.CODEX_HOME.endsWith("codex-otra")) { ${otra} } else { ${siempre} }`;

for (const [caso, modelos, ofrece] of [["reparto fijo", FIJO, null], ["reparto que lo ofrece", { version: 1 }, ID]] as const) {
  const armar = (siempre: string, otra: string, preferida = true) => {
    const m = mundo(segunCuenta(siempre, otra), modelos);
    if (ofrece) m.reparto(ofrece);
    m.otraCuenta(preferida);
    return m;
  };

  test(`${caso}: la de siempre con suscripción y la preferida con clave: no sale por codex, y la cuenta es la de Claude`, async () => {
    const r = await armar(CHATGPT, CLAVE).pa();
    assert.equal(r.rc, 0, r.err);
    assert.match(r.modelo, /^claude-/, r.err);
    assert.deepEqual([r.motor, r.cuenta, r.cuentaEnv], ["claude", "claude", ""], r.err);
    assert.ok(lineas(r.err).length >= 1, r.err);
  });

  test(`${caso}: la de siempre con clave y la preferida con suscripción: sale por codex con la preferida`, async () => {
    const r = await armar(CLAVE, CHATGPT).pa();
    assert.equal(r.rc, 0, r.err);
    assert.deepEqual([r.modelo, r.motor, r.cuenta], [ID, "codex", "otra"], r.err);
    assert.match(r.cuentaEnv, /CODEX_HOME=.*codex-otra/);
    assert.equal(lineas(r.err).length, 0, r.err);
  });

  test(`${caso}: --cuenta con clave y sin -m cae a Claude con su cuenta`, async () => {
    const r = await armar(CHATGPT, CLAVE, false).pa("--cuenta", "otra");
    assert.equal(r.rc, 0, r.err);
    assert.match(r.modelo, /^claude-/, r.err);
    assert.deepEqual([r.motor, r.cuenta, r.cuentaEnv], ["claude", "claude", ""], r.err);
  });
}

test("con -m y el sí de la persona, la preferida con clave sigue andando", async () => {
  const m = mundo(segunCuenta(CHATGPT, CLAVE));
  m.otraCuenta(true);
  assert.equal((await m.pa("-m", ID)).rc, 98);
  const r = await m.pa("-m", ID, "--ok-dueno");
  assert.equal(r.rc, 0, r.err);
  assert.deepEqual([r.modelo, r.motor, r.cuenta], [ID, "codex", "otra"], r.err);
});
