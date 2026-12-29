// El control de un modelo que se paga aparte dentro de `pa` (electron/cli/pa/pago.ts): el pedido, la lista `-m a,b`, el que sigue cuando el
// anterior cortó, y lo que no le llega al worker. Lo de punta a punta (con `--async`) está en tests/pa-opencode.test.ts.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { relanzarPorFallback } from "../electron/cli/pa/cupo.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { entornoWorker } from "../electron/cli/pa/entorno-worker.ts";
import { armarLanzamiento, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { Modelos } from "../electron/cli/pa/modelos.ts";
import { correrLista, escanear } from "../electron/cli/pa/opciones.ts";
import { pagoSinElegir, sumarAprobado } from "../electron/cli/pa/pago.ts";
import { llamadaDe, type Llamada } from "../electron/cli/pa/politica.ts";
import { cobraPorApi } from "../electron/modelos-celular.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("pa-pago-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const PAGO = "dsh:deepseek/x";
const GRATIS = "opencode:opencode/big-pickle";
const ajustes = path.join(tmp, "modelos.json");
writeFileSync(ajustes, JSON.stringify({ version: 1, workers: { lectura: { modelo: PAGO } } }));
const captura = () => {
  const io = { e: "", out: () => {}, err: (s: string) => void (io.e += s) };
  return io;
};

test("un modelo terminado en :free no es de pago; espacios y mayúsculas no lo esconden", () => {
  assert.equal(cobraPorApi("opencode:openrouter/qwen/qwen3-coder:free"), false);
  assert.equal(cobraPorApi("opencode:openrouter/qwen/qwen3-coder"), true);
  for (const m of [" dsh:deepseek/x ", "DSH:DeepSeek/x", "OpenCode:opencode/gpt-5"]) assert.equal(cobraPorApi(m), true, m);
});

test("dentro de un worker sólo vale lo que la persona puso en Ajustes para esa tarea", () => {
  const modelos = new Modelos({ TRAMA_MODELOS: ajustes }, captura());
  const c = { env: {}, modelos, tipo: "codigo-acotado", leer: false, okDueno: false, aprobados: "" };
  assert.equal(pagoSinElegir(PAGO, c), true);
  for (const x of [{ okDueno: true }, { aprobados: PAGO }, { aprobados: sumarAprobado("opencode:a/b", PAGO) }, { tipo: "lectura" }]) assert.equal(pagoSinElegir(PAGO, { ...c, ...x }), false, JSON.stringify(x));
  const worker = { ...c, env: { PA_WORKER: "1" } };
  assert.equal(pagoSinElegir(PAGO, { ...worker, okDueno: true, aprobados: PAGO }), true);
  assert.equal(pagoSinElegir(PAGO, { ...worker, tipo: "lectura" }), false);
});

test("ni PA_ASYNC ni PA_PAGO_OK llegan al worker, tampoco si el proyecto los deja pasar", () => {
  assert.deepEqual(entornoWorker({ PA_ASYNC: "1", PA_PAGO_OK: PAGO, PA_TS: "1" }, { permitidas: ["PA_*"] }).env, { PA_TS: "1" });
});

test("-m a,b: el de pago que nadie eligió se saltea; si no queda ninguno, 98", async () => {
  const correr = async (args: string[], env = {}) => {
    const io = captura();
    const intentos: string[] = [];
    const rc = await correrLista(args, escanear(args, env, "Gonza"), new Modelos({ TRAMA_MODELOS: ajustes }, io), io, { env, enfriado: () => null, intento: (a) => (intentos.push(a[1]!), 0) });
    return { rc, intentos, e: io.e };
  };
  const r = await correr(["-m", `${PAGO},${GRATIS}`, "--tipo", "debug", "x"]);
  assert.deepEqual([r.rc, r.intentos], [0, [GRATIS]]);
  assert.match(r.e, /dsh:deepseek\/x se paga aparte.*lo salteo/);
  const nada = await correr(["-m", `${PAGO},DSH:deepseek/y`, "--tipo", "debug", "x"]);
  assert.deepEqual([nada.rc, nada.intentos], [98, []]);
  const lista = `${PAGO},${GRATIS}`;
  for (const [args, env] of [[["--ok-dueno", "x"], {}], [["--leer", "x"], {}], [["revisá el código"], {}], [["x"], { PA_PAGO_OK: PAGO }]] as [string[], object][])
    assert.deepEqual((await correr(["-m", lista, ...args], env)).intentos, [PAGO], JSON.stringify([args, env]));
});

test("al cortar el anterior, el siguiente de la lista pasa el mismo control", async () => {
  let n = 0;
  const seguir = async (resto: string, extra: Partial<Llamada> = {}) => {
    const dir = path.join(tmp, `c${n++}`);
    const proy = path.join(dir, "proy");
    mkdirSync(path.join(dir, "estado", "demo"), { recursive: true });
    mkdirSync(proy, { recursive: true });
    const git = (...a: string[]) => spawnSync("git", ["-C", proy, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).stdout.trim();
    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "base");
    const io = captura();
    const pa = { env: { PATH: process.env.PATH, HOME: dir, PA_ASYNC: "1", PA_REPARTO: path.join(dir, "no-hay"), TRAMA_MODELOS: ajustes }, io, plat: "linux", home: dir, state: path.join(dir, "estado"), lockdir: dir, bin: dir, plan: "pro", autocompact: null } as unknown as Pa;
    const c = { proyecto: "demo", slug: "demo", ts: "20261229-1", ruta: proy, rutaTrabajo: proy, rama: "main", base: git("rev-parse", "HEAD"), puesto: "1", leer: false, usaWorktree: true, modelo: GRATIS, esfuerzo: "", cuenta: "", tarea: "x", tareaJefe: "x", lanzo: "jefe", sid: "s", maxTurns: "1", baseDelta: [], jefe: "", jefeId: "", motor: "dsh" } as unknown as Corrida;
    const l = { ...llamadaDe({} as never), tipo: "debug", fbResto: resto, ...extra } as Llamada;
    return { rc: await relanzarPorFallback(pa, l)(armarLanzamiento(pa, c)), modelo: c.modelo, e: io.e };
  };
  const otro = "opencode:opencode/beam-free";
  const r = await seguir(`${PAGO},${otro}`);
  assert.deepEqual([r.rc, r.modelo], [true, otro], r.e);
  assert.match(r.e, /se paga aparte.*lo salteo/);
  assert.equal((await seguir(PAGO)).rc, false);
  assert.equal((await seguir(PAGO, { pagoOk: PAGO })).modelo, PAGO);
});
