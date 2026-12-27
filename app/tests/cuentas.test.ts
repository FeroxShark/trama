// Ajustes > Cuentas (electron/cuentas.ts): agy conectado, sin conectar y con el binario en ~/.local/bin fuera del PATH
// del servicio, contra scripts/agy-falso.mjs; Claude con su `auth status`. Nada toca la red ni una cuenta de verdad.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { correrReal, crearSondeoAgy, cuentaValida, estadoCuentas, sondearAgy, sondearClaude, sondearCodex, type Deps, type Salida } from "../electron/cuentas.ts";
import { hayAgy } from "../electron/capacidades.ts";
import { resolverAgy } from "../electron/binario.ts";
import { textoT } from "../electron/errores.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

// Un PATH mínimo donde esté el `node` que corre la prueba (agy-falso.mjs es `#!/usr/bin/env node`).
const BASICO = [path.dirname(process.execPath), "/usr/bin", "/bin"].join(":");
const FALSO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "agy-falso.mjs");
const tmp = carpetaTemporal("hilos-cuentas-");
after(() => rmSync(tmp, { recursive: true, force: true }));

/** Un `agy` en una carpeta: un sh que corre el falso con el mismo node (no depende del PATH). */
function agyEn(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const f = path.join(dir, "agy");
  writeFileSync(f, `#!/bin/sh\nexec "${process.execPath}" "${FALSO}" "$@"\n`);
  chmodSync(f, 0o755);
  return f;
}

const reales = (env: Record<string, string | undefined>, home: string): Deps => ({ env, home, correr: correrReal });

test("agy conectado: `agy models` trae modelos", async () => {
  const c = await sondearAgy(reales({ HILOS_AGY: FALSO, PATH: BASICO }, tmp));
  assert.deepEqual(c, { instalado: true, logueado: true, cuenta: null, error: null });
});

test("agy se sondea al abrir y cada 30 minutos, aunque se consulte su estado entre medio", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let llamadas = 0;
  const sondeo = crearSondeoAgy(async () => {
    llamadas++;
    return { instalado: true, logueado: true, cuenta: null, error: null };
  });
  const parar = sondeo.programar();
  try {
    assert.equal(llamadas, 1);
    t.mock.timers.tick(60_000);
    await sondeo.leer();
    t.mock.timers.tick(29 * 60_000 - 1);
    assert.equal(llamadas, 1);
    t.mock.timers.tick(1);
    assert.equal(llamadas, 2);
  } finally {
    parar();
  }
});

test("agy sin sesión o con error se vuelve a sondear al pedirlo (cada 10 s como mucho, uno solo a la vez); con sesión no", async () => {
  let reloj = 0;
  let llamadas = 0;
  let conSesion = false;
  let soltar = () => {};
  const sondeo = crearSondeoAgy(async () => {
    llamadas++;
    await new Promise<void>((ok) => (soltar = ok));
    return { instalado: true, logueado: conSesion, cuenta: null, error: null };
  }, () => reloj);
  const primero = sondeo.leer();
  reloj = 60_000;
  assert.equal(sondeo.leer(), primero, "con uno en vuelo no sale otro");
  soltar();
  assert.equal((await primero).logueado, false);
  reloj += 9_999;
  assert.equal(sondeo.leer(), primero, "antes de los 10 s queda lo que había");
  assert.equal(llamadas, 1);
  // La persona inició sesión y vuelve a la ventana.
  conSesion = true;
  reloj += 1;
  const segundo = sondeo.leer();
  assert.equal(sondeo.leer(), segundo);
  soltar();
  assert.equal((await segundo).logueado, true);
  assert.equal(llamadas, 2);
  reloj += 10 * 60_000;
  assert.equal(sondeo.leer(), segundo, "con sesión no se vuelve a preguntar");
  assert.equal(llamadas, 2);
});

test("un sondeo de agy que revienta queda como error y se reintenta", async () => {
  let reloj = 0;
  let llamadas = 0;
  const sondeo = crearSondeoAgy(async () => {
    if (++llamadas === 1) throw new Error("x");
    return { instalado: true, logueado: true, cuenta: null, error: null };
  }, () => reloj);
  assert.equal((await sondeo.leer()).error, textoT("main.agyNoConsultado"));
  reloj = 10_000;
  assert.equal((await sondeo.leer()).logueado, true);
});

test("agy models corre en una carpeta temporal que se borra y sin acceso a la pantalla", async () => {
  const falso = path.join(tmp, "agy-cwd");
  writeFileSync(falso, '#!/bin/sh\nprintf "%s\\n" "$PWD" "gemini-4-argon-high"\n', { mode: 0o755 });
  let carpeta = "";
  const home = path.join(tmp, "casa-cwd");
  await sondearAgy({
    env: { HILOS_AGY: falso, HOME: home, DISPLAY: ":1", WAYLAND_DISPLAY: "wayland-0" },
    home,
    correr: async (bin, args, env, tope, cwd) => {
      assert.ok(cwd);
      carpeta = cwd;
      assert.equal(path.dirname(cwd), os.tmpdir());
      assert.notEqual(cwd, home);
      assert.equal(env.HOME, home);
      assert.equal(env.DISPLAY, undefined);
      assert.equal(env.WAYLAND_DISPLAY, undefined);
      assert.equal(env.BROWSER, "/bin/false");
      const salida = await correrReal(bin, args, env, tope, cwd);
      assert.equal(salida.stdout.split("\n")[0], realpathSync(cwd));
      return salida;
    },
  });
  assert.ok(carpeta);
  assert.equal(existsSync(carpeta), false);
});

test("agy sin conectar: no trae nada y no es un error", async () => {
  const c = await sondearAgy(reales({ HILOS_AGY: FALSO, PATH: BASICO, TRAMA_FALSO_AGY_LOGIN: "0" }, tmp));
  assert.deepEqual(c, { instalado: true, logueado: false, cuenta: null, error: null });
});

test("agy en ~/.local/bin y un PATH pelado (el servicio): se encuentra y está conectado", async () => {
  const home = path.join(tmp, "casa-a");
  agyEn(path.join(home, ".local", "bin"));
  const vacio = path.join(tmp, "path-vacio"); // un PATH sin agy (aquí /usr/bin tiene el de verdad)
  mkdirSync(vacio, { recursive: true });
  const env = { PATH: vacio };
  assert.equal(resolverAgy(env, home), path.join(home, ".local", "bin", "agy"));
  assert.equal(hayAgy(env, home), true);
  assert.deepEqual(await sondearAgy(reales(env, home)), { instalado: true, logueado: true, cuenta: null, error: null });
  // Sin sesión en ese mismo agy: instalado, sin conectar.
  const sinSesion = await sondearAgy(reales({ ...env, TRAMA_FALSO_AGY_LOGIN: "0" }, home));
  assert.equal(sinSesion.instalado, true);
  assert.equal(sinSesion.logueado, false);
});

test("agy en /usr/local/bin o ~/.antigravity/bin también se encuentra; sin él: no instalado", async () => {
  const home = path.join(tmp, "casa-b");
  const en = (...fs: string[]) => (f: string) => fs.includes(f);
  assert.equal(resolverAgy({ PATH: "/usr/bin" }, home, en(path.join(home, ".antigravity", "bin", "agy"))), path.join(home, ".antigravity", "bin", "agy"));
  assert.equal(hayAgy({ PATH: "" }, home, en("/usr/local/bin/agy")), true);
  assert.equal(hayAgy({ PATH: "" }, home, en()), false);
  const c = await sondearAgy({ env: { PATH: "/nada" }, home: path.join(tmp, "casa-sin"), esEjecutable: () => false, correr: correrReal });
  assert.deepEqual(c, { instalado: false, logueado: false, cuenta: null, error: null });
});

test("agy que falla (sin red) o no contesta: error con el motivo, nunca 'sin conectar' a ciegas", async () => {
  const c = await sondearAgy(reales({ HILOS_AGY: FALSO, PATH: BASICO, TRAMA_FALSO_AGY_ERROR: "dial tcp: lookup falló" }, tmp));
  assert.equal(c.instalado, true);
  assert.equal(c.logueado, false);
  assert.equal(c.error, "dial tcp: lookup falló");
  const colgado: Deps = { env: { HILOS_AGY: FALSO }, home: tmp, correr: async () => ({ code: null, stdout: "", stderr: "", tiempo: true, noExiste: false }) };
  assert.equal((await sondearAgy(colgado)).error, textoT("main.agyTiempo"));
});

const claudeDice = (s: Partial<Salida>): Deps => ({
  env: { HILOS_CLAUDE: "/x/claude" },
  home: tmp,
  correr: async () => ({ code: 0, stdout: "", stderr: "", tiempo: false, noExiste: false, ...s }),
});

test("claude: conectado con su correo, sin sesión (sale con 1 y dice el JSON) y un claude que no se entiende", async () => {
  assert.deepEqual(await sondearClaude(claudeDice({ stdout: '{"loggedIn":true,"email":"ana@ejemplo.org"}' })), { instalado: true, logueado: true, cuenta: "ana@ejemplo.org", error: null });
  assert.deepEqual(await sondearClaude(claudeDice({ code: 1, stdout: '{"loggedIn":false}' })), { instalado: true, logueado: false, cuenta: null, error: null });
  const raro = await sondearClaude(claudeDice({ code: 2, stderr: "unknown command: auth\n" }));
  assert.equal(raro.logueado, false);
  assert.equal(raro.error, "unknown command: auth");
  assert.equal((await sondearClaude(claudeDice({ noExiste: true }))).instalado, false);
});

test("estadoCuentas junta los dos y cuentaValida no deja pasar basura", async () => {
  const r = await estadoCuentas({ ...claudeDice({ stdout: '{"loggedIn":true}' }), env: { HILOS_CLAUDE: "/x/claude", HILOS_AGY: FALSO, PATH: BASICO }, correr: async (bin, a, env, t) => (bin === FALSO ? correrReal(bin, a, env, t) : { code: 0, stdout: '{"loggedIn":true}', stderr: "", tiempo: false, noExiste: false }) });
  assert.equal(r.version, 1);
  assert.equal(r.claude.logueado, true);
  assert.equal(r.agy.logueado, true);
  assert.deepEqual(cuentaValida({ instalado: 1, logueado: true, cuenta: 5, error: "" }), { instalado: false, logueado: true, cuenta: null, error: null });
});

const codexDice = (s: Partial<Salida>): Deps => ({
  env: { HILOS_CODEX: "/x/codex" },
  home: tmp,
  correr: async () => ({ code: 0, stdout: "", stderr: "", tiempo: false, noExiste: false, ...s }),
});

test("codex (ChatGPT): conectado, sin sesión, no instalado (lo normal, no un error) y uno que no contesta", async () => {
  assert.deepEqual(await sondearCodex(codexDice({ stderr: "Logged in using ChatGPT\n" })), { instalado: true, logueado: true, cuenta: null, error: null });
  assert.deepEqual(await sondearCodex(codexDice({ code: 1, stderr: "Not logged in\n" })), { instalado: true, logueado: false, cuenta: null, error: null });
  assert.deepEqual(await sondearCodex(codexDice({ noExiste: true })), { instalado: false, logueado: false, cuenta: null, error: null });
  assert.equal((await sondearCodex(codexDice({ tiempo: true }))).error, textoT("main.codexTiempo"));
});

test("codex con clave de API no cuenta como conectado y lo dice; lo que se anota para reparto es el veredicto", async () => {
  const anotados: string[] = [];
  const con = (x: { code?: number; stderr: string }) => ({ ...codexDice(x), anotarCodex: (v: string) => void anotados.push(v) });
  const clave = await sondearCodex(con({ stderr: "Logged in using an API key - sk-inventada\n" }));
  assert.equal(clave.logueado, false);
  assert.match(clave.error ?? "", /codexClaveApi/);
  assert.doesNotMatch(JSON.stringify(clave), /sk-inventada/);
  assert.equal((await sondearCodex(con({ stderr: "Logged in using ChatGPT\n" }))).logueado, true);
  assert.equal((await sondearCodex(con({ code: 1, stderr: "Not logged in\n" }))).logueado, false);
  assert.equal((await sondearCodex(con({ code: 3, stderr: "boom\n" }))).logueado, false);
  assert.deepEqual(anotados, ["clave", "chatgpt", "sin-sesion"], "una duda no pisa lo que se sabía");
});
