// Parar una corrida que espera cupo es que no siga (cli/pa/matar.ts), y apagar la PC no es pararla (cli/pa/lanzar.ts, `alSalir`): sólo
// `--parar` y `--matar` borran `<id>.cupo`. Todo en un estado temporal, sin lanzar ningún motor.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { idCorrida } from "../electron/cli/pa/corridas.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { leerEspera, ponerEspera, tomarEspera } from "../electron/cli/pa/espera-cupo.ts";
import { cmdHilos } from "../electron/cli/pa/hilos.ts";
import { lanzarClaude, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { cmdMatar, cmdParar, matarRun } from "../electron/cli/pa/matar.ts";

import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raices: string[] = [];
after(() => raices.forEach((r) => rmSync(r, { recursive: true, force: true })));
const MUERTO = "999999999";
/** Un árbol de procesos de mentira en el que no hay nadie. */
const NADIE = { vive: () => false, arbolDe: () => [], delSid: () => [], escala: 0 };

function armar() {
  const raiz = realpathSync(carpetaTemporal("parar-espera-"));
  raices.push(raiz);
  const s = { out: "", err: "" };
  const env = { HOME: raiz, USERPROFILE: raiz, PA_STATE: path.join(raiz, "estado"), PA_JEFE: "el líder", PA_JEFE_ID: "", PATH: process.env.PATH, PROYECTOS_REGISTRY: path.join(raiz, "registry.json") };
  mkdirSync(path.join(raiz, "demo"));
  writeFileSync(env.PROYECTOS_REGISTRY, JSON.stringify({ projects: [{ name: "demo", path: path.join(raiz, "demo") }] }));
  const pa = prologo([], env, { out: (t: string) => void (s.out += t), err: (t: string) => void (s.err += t) });
  const dir = path.join(raiz, "estado", "demo");
  mkdirSync(dir, { recursive: true });
  const esperar = (id: string, x: object = {}) => ponerEspera(dir, id, { esperando: true, vuelve: 2_000_000_000, retomas: 1, modelo: "claude-opus-5-6", effort: "high", ...x });
  const running = (id: string, x: { leer?: boolean } = {}) => {
    const f = path.join(raiz, "estado", x.leer ? `demo.leer-${id}.running` : "demo.running");
    writeFileSync(f, `pid=${MUERTO}\npa_pid=${MUERTO}\nproyecto=demo\nid=${id}\nruta=${raiz}\nleer=${x.leer ? 1 : 0}\npuesto=1\nsid=\n`);
    return f;
  };
  return { raiz, pa, dir, s, esperar, running };
}

test("--matar --id de una que espera cupo sin proceso: la para y no revive, igual que --parar", async () => {
  for (const parar of [cmdParar, (pa: Parameters<typeof cmdParar>[0], id: string) => cmdMatar(pa, "demo", { runId: id })]) {
    const a = armar();
    const id = idCorrida(1);
    a.esperar(id);
    writeFileSync(path.join(a.dir, `${id}.hilo`), "tarea=x\n");
    tomarEspera(a.dir, id, 1);
    assert.equal(await parar(a.pa, id), 0);
    assert.equal(leerEspera(a.dir, id), null);
    assert.equal(existsSync(path.join(a.dir, `${id}.cupo-toma1`)), false);
    assert.match(a.s.out, /esperaba cupo; ya no sigue sola/);
  }
});

test("--matar de un `.running` huérfano (corte de luz, SIGKILL o taskkill /F), también --leer: tampoco revive", async () => {
  for (const leer of [false, true]) {
    const a = armar();
    const id = idCorrida(2);
    a.esperar(id);
    const run = a.running(id, { leer });
    assert.equal(await cmdMatar(a.pa, "demo", { runId: id }, NADIE), 0);
    assert.equal(leerEspera(a.dir, id), null, `leer=${leer}`);
    assert.equal(existsSync(run), false);
  }
});

test("el `pa` que cae a la fuerza mientras se lo mata y alcanza a anotar la espera otra vez: tampoco revive", async () => {
  const a = armar();
  const id = idCorrida(3);
  a.esperar(id);
  assert.equal(await matarRun(a.pa, a.running(id), { ...NADIE, delSid: () => (a.esperar(id), []) }), 0);
  assert.equal(leerEspera(a.dir, id), null);
});

/** Una corrida que se cortó y espera adentro de `pa`; `cerrar` la baja en ese momento. */
async function esperando(cerrar: (a: ReturnType<typeof armar>, id: string, abortar: AbortController) => void) {
  const a = armar();
  const id = idCorrida(4);
  const ruta = path.join(a.raiz, "demo");
  const c: Corrida = {
    proyecto: "demo", slug: "demo", ts: id, ruta, rutaTrabajo: ruta, rama: "", base: "", origen: "", puesto: "aca", leer: false, usaWorktree: false, tengoLock: true,
    modelo: "claude-opus-5-6", esfuerzo: "high", cuenta: "claude", tarea: "x", tareaJefe: "x", lanzo: "jefe", sid: "00000000-0000-4000-8000-000000000001",
    resume: false, conMcp: false, maxTurns: "", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: true,
  };
  const abortar = new AbortController();
  const rc = await lanzarClaude(a.pa, c, {
    senal: abortar.signal,
    senalesProceso: true,
    graciaProcesosMs: 0,
    ejecutar: async (l) => (writeFileSync(l.out, JSON.stringify({ is_error: true, result: "You've hit your 5-hour limit · resets 8am" })), 1),
    ganchos: { relanzarPorCupo: async () => (a.esperar(id), cerrar(a, id, abortar), false) },
  });
  assert.equal(rc, 130);
  return { a, id };
}

test("apagar o reiniciar la PC (SIGTERM ordenado) no pierde la espera: queda anotada para que la relance Trama", async () => {
  const { a, id } = await esperando(() => void process.emit("SIGTERM", "SIGTERM"));
  assert.equal(leerEspera(a.dir, id)?.esperando, true);
});

test("la misma señal, de --parar o --matar (borran la espera antes) o por el canal de Windows: no queda nada anotado", async () => {
  const señal = await esperando((a, id) => (rmSync(path.join(a.dir, `${id}.cupo`)), void process.emit("SIGTERM", "SIGTERM")));
  assert.equal(leerEspera(señal.a.dir, señal.id), null);
  const canal = await esperando((_a, _id, abortar) => abortar.abort());
  assert.equal(leerEspera(canal.a.dir, canal.id), null);
});

/** `vieja` esperaba cupo y `nueva` hace cola para seguirla. */
function relevo() {
  const a = armar();
  const [vieja, nueva] = [idCorrida(5), idCorrida(6)];
  const h = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", windowsHide: true });
  after(() => void h.kill("SIGKILL"));
  for (const id of [vieja, nueva]) writeFileSync(path.join(a.dir, `${id}.hilo`), "tarea=x\n");
  writeFileSync(path.join(a.dir, `${vieja}.json`), JSON.stringify({ is_error: true, result: "límite" }));
  writeFileSync(path.join(a.dir, `${nueva}.pid`), String(h.pid));
  a.esperar(vieja, { relevo: nueva });
  const fila = async () => {
    a.s.out = "";
    await cmdHilos(a.pa, ["--json"]);
    return (JSON.parse(a.s.out) as { hilos: { id: string; estado: string; espera_cupo?: number; espera_cayo?: boolean }[] }).hilos.find((x) => x.id === vieja);
  };
  return { ...a, vieja, nueva, h, fila };
}

test("mientras la que la sigue hace cola, la vieja no figura en espera; si ésa muere en cola, vuelve a figurar", async () => {
  const a = relevo();
  assert.equal((await a.fila())?.espera_cupo, undefined);
  a.h.kill("SIGKILL");
  await esperarHasta(() => a.h.signalCode !== null);
  const f = await a.fila();
  assert.deepEqual([f?.estado, f?.espera_cayo], ["trabajando", true]);
});

test("parar cualquiera de las dos es que no siga ninguna", async () => {
  for (const cual of ["vieja", "nueva"] as const) {
    const a = relevo();
    assert.equal(await cmdParar(a.pa, a[cual]), 0);
    await esperarHasta(() => a.h.exitCode !== null || a.h.signalCode !== null);
    assert.equal(leerEspera(a.dir, a.vieja), null, cual);
  }
});
