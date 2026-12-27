// Una corrida que muere en cola deja escrito el motivo (`cli/pa/muerte.ts`), `pa --estado` lo muestra, `--matar --id` también la baja y, si en un
// día mueren más de 5, sale un solo aviso. Todo en un estado temporal, con procesos propios.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { avisoMuertasEnCola, cmdEstado, cmdEsperar } from "../electron/cli/pa/async.ts";
import { main } from "../electron/cli/pa/cli.ts";
import { idCorrida } from "../electron/cli/pa/corridas.ts";
import { prologo, Salida, type Env } from "../electron/cli/pa/entorno.ts";
import { cmdMatar } from "../electron/cli/pa/matar.ts";
import { leerMuerte, muerteDe } from "../electron/cli/pa/muerte.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raices: string[] = [];
const hijos: ChildProcess[] = [];
after(() => {
  for (const h of hijos) h.kill("SIGKILL");
  for (const r of raices) rmSync(r, { recursive: true, force: true });
});

const MUERTO = "999999999";
function armar(extra: Env = {}) {
  const raiz = realpathSync(carpetaTemporal("pa-muerte-"));
  raices.push(raiz);
  const s = { out: "", err: "" };
  const env: Env = { HOME: raiz, USERPROFILE: raiz, PA_STATE: path.join(raiz, "estado"), PA_JEFE: "el líder", PA_JEFE_ID: "", PA_MEMINFO: path.join(raiz, "meminfo"), PATH: process.env.PATH, ...extra };
  const io = { out: (t: string) => void (s.out += t), err: (t: string) => void (s.err += t) };
  const pa = prologo([], env, io);
  const dir = path.join(raiz, "estado", "demo");
  mkdirSync(dir, { recursive: true });
  const poner = (id: string, archivos: Record<string, string>) => {
    for (const [e, t] of Object.entries(archivos)) writeFileSync(path.join(dir, `${id}.${e}`), t);
  };
  const leer = (id: string, e: string) => readFileSync(path.join(dir, `${id}.${e}`), "utf8");
  return { raiz, env, io, pa, dir, s, poner, leer };
}
/** Un proceso propio que espera, como el hijo de `--async` en cola. */
function enCola(): ChildProcess {
  const h = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", windowsHide: true });
  hijos.push(h);
  return h;
}

test("estado: la muerta de golpe dice cuándo dejó de dar señales y qué esperaba, y queda escrito en el log", async () => {
  const a = armar();
  const id = idCorrida(1);
  a.poner(id, { pid: MUERTO, log: "", cola: "los 3 puestos ocupados" });
  await cmdEstado(a.pa);
  assert.match(a.s.out, new RegExp(`MURIÓ EN COLA demo +\\(id: ${id}, se cortó de golpe, sin avisar \\(la mataron a la fuerza o faltó memoria\\); última señal .*; esperaba: los 3 puestos ocupados; mirá `));
  assert.doesNotMatch(a.s.out, /nunca tomó puesto/);
  assert.match(a.leer(id, "log"), /no llegó a arrancar: se cortó de golpe/);
  assert.match(a.leer(id, "err"), /no llegó a arrancar/, "el aviso al líder lo lee de ahí");
  const log = a.leer(id, "log");
  await cmdEstado(a.pa);
  assert.equal(a.leer(id, "log"), log, "se escribe una sola vez");
});

test("muerteDe: si la PC reinició poco después de la última señal, lo dice; si fue mucho después, no lo inventa", () => {
  const a = armar();
  const [x, y] = [idCorrida(1), idCorrida(2)];
  const ts = 1_790_000_000;
  for (const id of [x, y]) {
    a.poner(id, { pid: MUERTO, log: "", cola: "RAM: poca" });
    for (const e of ["pid", "cola"]) utimesSync(path.join(a.dir, `${id}.${e}`), ts, ts);
  }
  assert.match(muerteDe(a.dir, x, ts + 60).motivo, /^la PC se apagó o se reinició/);
  assert.match(muerteDe(a.dir, y, ts + 7200).motivo, /^se cortó de golpe/);
});

test("--matar --id baja también una corrida en cola y deja dicho quién fue; no cuenta como muerta", async () => {
  const a = armar();
  const h = enCola();
  const id = idCorrida(3);
  a.poner(id, { pid: String(h.pid), log: "", cola: "los 3 puestos ocupados" });
  assert.equal(await cmdMatar(a.pa, "demo", { runId: id }), 0);
  await esperarHasta(() => h.exitCode !== null || h.signalCode !== null);
  assert.match(a.s.out, new RegExp(`corrida ${id} de 'demo' bajada \\(estaba en cola\\)`));
  assert.equal(leerMuerte(a.dir, id)?.clase, "parada");
  await cmdEstado(a.pa);
  assert.match(a.s.out, new RegExp(`BAJADA +demo +\\(id: ${id}, la bajó «el líder» con pa --matar --id; esperaba: los 3 puestos ocupados\\)`));
  assert.doesNotMatch(a.s.out, /MURIÓ EN COLA/);
  await assert.rejects(() => cmdMatar(a.pa, "demo", { runId: "no-existe" }), (e: unknown) => e instanceof Salida && e.codigo === 1);
});

test("una señal mientras espera deja escrito cuál fue", { skip: process.platform === "win32" }, async () => {
  const a = armar();
  const id = idCorrida(4);
  a.poner(id, { log: "", cola: "tope global: 6 workers vivos" });
  const mod = pathToFileURL(path.resolve(import.meta.dirname, "../electron/cli/pa/muerte.ts")).href;
  const h = spawn(process.execPath, ["--input-type=module", "-e", `const m = await import(${JSON.stringify(mod)}); m.vigilarCola(${JSON.stringify(a.dir)}, ${JSON.stringify(id)}); setInterval(() => {}, 1000); process.stdout.write("listo");`], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  hijos.push(h);
  await new Promise((r) => h.stdout!.once("data", r));
  h.kill("SIGTERM");
  await esperarHasta(() => h.signalCode !== null || h.exitCode !== null);
  assert.equal(h.signalCode, "SIGTERM", "la señal sigue su curso");
  assert.match(a.leer(id, "log"), /señal SIGTERM.*esperaba: tope global/);
  assert.equal(leerMuerte(a.dir, id)?.clase, "senal");
});

test("el hijo de --async que sale con error antes de arrancar deja el código y lo último que dijo", async () => {
  const a = armar();
  const proy = path.join(a.raiz, "demo");
  mkdirSync(proy);
  const reg = path.join(a.raiz, "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: proy }] }));
  const id = idCorrida(5);
  a.poner(id, { pid: String(process.pid), log: "ya dijo algo\n" });
  const env: Env = { ...a.env, PROYECTOS_REGISTRY: reg, TRAMA_MODELOS: path.join(a.raiz, "no.json"), PA_REPARTO: "0", PA_ASYNC: "1", PA_TS: id };
  const lanzar = (_l: unknown, pa: { io: { err: (t: string) => void } }) => (pa.io.err("pa: límite de sesión hasta las 14:30.\n"), 76);
  assert.equal(await main(["demo", "-m", "claude-sonnet-5-5", "--tipo", "lectura", "--", "algo"], env, a.io, { proyecto: { lanzar } }), 76);
  assert.deepEqual([leerMuerte(a.dir, id)?.clase, leerMuerte(a.dir, id)?.motivo], ["error", "salió con código 76: límite de sesión hasta las 14:30"]);
  await assert.rejects(() => cmdEsperar({ ...a.pa, env: { ...a.pa.env, PROYECTOS_REGISTRY: reg } }, ["demo", "--id", "nada"]), Salida);
});

test("más de 5 muertas en un día: un solo aviso, sin contar las que alguien bajó", () => {
  const a = armar();
  for (let i = 1; i <= 5; i++) a.poner(idCorrida(i), { pid: MUERTO, log: "", cola: "los 3 puestos ocupados" });
  a.poner(idCorrida(90), { pid: MUERTO, log: "", muerte: "clase=parada\nmotivo=la bajaron\n" });
  assert.equal(avisoMuertasEnCola(a.pa), "", "5 no alcanzan y la bajada no suma");
  a.poner(idCorrida(6), { pid: MUERTO, log: "" });
  assert.match(avisoMuertasEnCola(a.pa), /hoy murieron 6 corridas en cola, sin arrancar\. Lo que más se repite \(6\): se cortó de golpe/);
  assert.equal(avisoMuertasEnCola(a.pa), "", "una vez por día");
  assert.ok(existsSync(path.join(a.pa.state, "aviso-muertas")));
});
