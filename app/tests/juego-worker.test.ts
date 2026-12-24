// Admisión protegida en destino (docs/diseno/workers-en-otra-maquina.md, §4 y §7, pedazo 10): un encargo de otra máquina sólo
// infiere en la nube y, en un destino que protege el juego, sólo entra con la política verificada. El detector es falso (`anda` y `correr` inyectados):
// nunca se toca el systemd, el `modo` ni el Sunshine de la sesión.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { esperarHasta } from "./esperar.ts";
import { prologo, Salida, type Env } from "../electron/cli/pa/entorno.ts";
import { Admision, puestoLibre, type OpcionesPuesto } from "../electron/cli/pa/puestos.ts";
import type { Proyecto } from "../electron/cli/pa/worktrees.ts";
import type { CorrerComando } from "../electron/cli/pa/prioridad.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const REMOTO: Env = { TRAMA_WORKERS_REMOTOS: "1", PA_JEFE_MAQUINA: "laptop", PA_PROTEGER_JUEGO: "1" };
const NUBE = "claude-sonnet-5-5";

type Foto = "sin-juego" | "juego" | "juego-sin-cuota" | "desconocido";

function armar(extra: Env = {}) {
  const raiz = carpetaTemporal("pa-juego-");
  const state = path.join(raiz, "estado");
  const ruta = path.join(raiz, "demo");
  mkdirSync(ruta, { recursive: true });
  const git = (...a: string[]) => spawnSync("git", ["-C", ruta, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "init");
  let err = "";
  const env: Env = { HOME: raiz, PA_STATE: state, PA_PROJ: path.join(raiz, "proj"), PA_MEMINFO: path.join(raiz, "no-hay-meminfo"), ...extra };
  const pa = prologo([], env, { out: () => {}, err: (s) => (err += s) });
  const proy = (ts: string): Proyecto => ({ pa, proyecto: "demo", ruta, slug: "demo", dir: path.join(state, "demo"), ts });
  const juego = { foto: "sin-juego" as Foto, anda: true, consultas: 0, entornos: [] as Env[] };
  const correr: CorrerComando = (_cmd, _args, e) => {
    juego.consultas++;
    juego.entornos.push({ ...e });
    const base = { slice: "trama-workers.slice", motivo: "" };
    const j = {
      "sin-juego": { ...base, estado: "no", aplicado: false, cuota_pct: null },
      juego: { ...base, estado: "si", motivo: "modo estado", aplicado: true, cuota_pct: 200 },
      "juego-sin-cuota": { ...base, estado: "si", aplicado: false, cuota_pct: null },
      desconocido: { ...base, estado: "desconocido", motivo: "modo estado --json falló", aplicado: false, cuota_pct: null },
    }[juego.foto];
    return { status: juego.foto === "desconocido" ? 1 : 0, stdout: JSON.stringify(j), stderr: "" };
  };
  const modelo = { id: NUBE };
  const opciones = (o: OpcionesPuesto = {}): OpcionesPuesto => ({
    cupo: { topes: {}, grupoDe: () => null, actual: () => ({ modelo: modelo.id, cuenta: "" }) },
    juego: { anda: () => juego.anda, correr, pausaMs: 20 },
    ...o,
  });
  const cola = (ts: string) => path.join(state, "demo", `${ts}.cola`);
  const enCola = async (ts: string, re: RegExp) => {
    await esperarHasta(() => existsSync(cola(ts)) && re.test(readFileSync(cola(ts), "utf8")), `${ts} en cola por ${re}`);
  };
  return { raiz, state, pa, proy, juego, modelo, opciones, cola, enCola, err: () => err };
}

const sale75 = (f: () => Promise<unknown>) => assert.rejects(f, (e: unknown) => e instanceof Salida && e.codigo === 75);

test("juego: un encargo local, o con la capacidad apagada, entra como siempre y sin consultar la política", async () => {
  for (const extra of [{}, { PA_JEFE_MAQUINA: "laptop", PA_PROTEGER_JUEGO: "1" }, { TRAMA_WORKERS_REMOTOS: "1", PA_PROTEGER_JUEGO: "1" }]) {
    const s = armar(extra);
    s.juego.foto = "desconocido";
    s.modelo.id = "ollama:qwen4";
    const a = new Admision(s.proy("t1"), s.opciones());
    await a.tomarPuesto();
    assert.equal(a.puesto, "1");
    assert.equal(s.juego.consultas, 0);
    await a.soltarTodo();
  }
});

test("juego: un destino que no protege el juego no consulta la política, pero un remoto sigue siendo sólo de nube", async () => {
  const s = armar({ ...REMOTO, PA_PROTEGER_JUEGO: "" });
  s.juego.foto = "desconocido";
  const a = new Admision(s.proy("t1"), s.opciones());
  await a.tomarPuesto();
  await a.soltarTodo();
  assert.equal(s.juego.consultas, 0);
  s.modelo.id = "ollama:qwen4";
  await sale75(() => new Admision(s.proy("t2"), s.opciones()).tomarPuesto());
  assert.match(s.err(), /juego: .*nube/);
});

test("juego: con juego y cuota verificada entra un modelo de nube, desde Windows también, y sin anulaciones del slice", async () => {
  const s = armar({ ...REMOTO, PA_JEFE_MAQUINA: "pc-windows", PA_SIN_SLICE: "1", TRAMA_JUEGO_FORZAR: "0" });
  s.juego.foto = "juego";
  const a = new Admision(s.proy("t1"), s.opciones());
  await a.tomarPuesto();
  assert.equal(a.puesto, "1");
  assert.equal(s.juego.consultas, 1);
  assert.equal(s.juego.entornos[0]!.TRAMA_JUEGO_FORZAR, undefined);
  // el entorno con el que se lanza el worker tampoco las conserva: si no, correría fuera del slice
  assert.equal(s.pa.env.PA_SIN_SLICE, undefined);
  assert.equal(s.pa.env.TRAMA_JUEGO_FORZAR, undefined);
  await a.soltarTodo();
});

test("juego: la política se vuelve a verificar al salir de la cola; en cola no retiene puesto ni lugar", async () => {
  const s = armar({ ...REMOTO, PA_PUESTOS: "1", PA_TOPE: "1" });
  const previo = new Admision(s.proy("previo"), { async: false });
  delete s.pa.env.PA_JEFE_MAQUINA;
  await previo.tomarPuesto();
  s.pa.env.PA_JEFE_MAQUINA = "laptop";

  const a = new Admision(s.proy("t1"), s.opciones({ async: true }));
  let entro = false;
  const espera = a.tomarPuesto().then(() => (entro = true));
  await s.enCola("t1", /tope global/);
  // el juego arranca mientras espera y no se puede verificar
  s.juego.foto = "desconocido";
  await previo.soltarTodo();
  await s.enCola("t1", /juego: modo estado --json falló/);
  await esperarHasta(() => s.juego.consultas >= 3, "reintentos de la política");
  assert.equal(entro, false);
  assert.equal(existsSync(path.join(s.state, "demo", "t1.puesto")), false);
  await esperarHasta(async () => await puestoLibre(s.proy("x"), "1"), "el puesto libre entre reintentos");

  s.juego.foto = "juego";
  await espera;
  assert.equal(a.puesto, "1");
  assert.equal(a.tengoLock, true);
  assert.equal(existsSync(s.cola("t1")), false);
  await a.soltarTodo();
});

test("juego: un modelo local o un pedido que necesita GPU se difiere, también sin juego", async () => {
  for (const modelo of ["ollama:qwen4", "dsh:ollama/qwen4", ""]) {
    const s = armar(REMOTO);
    s.modelo.id = modelo;
    await sale75(() => new Admision(s.proy("t1"), s.opciones()).tomarPuesto());
    assert.match(s.err(), /juego: .*(nube|modelo)/);
    assert.equal(await puestoLibre(s.proy("x"), "1"), true);
  }
  for (const variable of ["PA_REQUIERE_GPU", "PA_EXIGIR_GARANTIA_GPU"]) {
    const s = armar({ ...REMOTO, [variable]: "1" });
    await sale75(() => new Admision(s.proy("t1"), s.opciones()).tomarPuesto());
    assert.match(s.err(), /juego: .*GPU/);
  }
  // en cola arranca solo cuando el modelo pasa a ser de nube (sin_cupo y fallback lo cambian)
  const s = armar(REMOTO);
  s.modelo.id = "ollama:qwen4";
  const a = new Admision(s.proy("t1"), s.opciones({ async: true }));
  const espera = a.tomarPuesto();
  await s.enCola("t1", /juego: .*nube/);
  assert.equal(s.juego.consultas, 0);
  s.modelo.id = NUBE;
  await espera;
  assert.equal(a.puesto, "1");
  await a.soltarTodo();
});

test("juego: sin garantías falla cerrado, también en --leer, y no deja un lugar tomado", async () => {
  const casos: [string, (s: ReturnType<typeof armar>) => void, RegExp][] = [
    ["sin slice", (s) => (s.juego.anda = false), /trama-workers\.slice/],
    ["estado desconocido", (s) => (s.juego.foto = "desconocido"), /modo estado --json falló/],
    ["juego sin cuota", (s) => (s.juego.foto = "juego-sin-cuota"), /sin cuota de CPU/],
  ];
  for (const [nombre, romper, motivo] of casos) {
    const s = armar({ ...REMOTO, PA_TOPE: "1" });
    romper(s);
    await sale75(() => new Admision(s.proy("t1"), s.opciones({ leer: true })).esperarLugar());
    await sale75(() => new Admision(s.proy("t2"), s.opciones()).tomarPuesto());
    assert.match(s.err(), motivo, nombre);
    // el único lugar del tope quedó libre
    delete s.pa.env.PA_JEFE_MAQUINA;
    const local = new Admision(s.proy("t3"), s.opciones());
    await local.tomarPuesto();
    await local.soltarTodo();
  }
});

test("juego: los topes de siempre siguen valiendo para un encargo remoto", async () => {
  const s = armar({ ...REMOTO, PA_TOPE: "1" });
  const a = new Admision(s.proy("t1"), s.opciones());
  await a.tomarPuesto();
  await sale75(() => new Admision(s.proy("t2"), s.opciones()).tomarPuesto());
  assert.match(s.err(), /tope global/);
  await a.soltarTodo();
});

test("juego: un destino win32 comprueba la política inyectada con la ruta de su detector", () => {
  const s = armar(REMOTO);
  s.pa.plat = "win32";
  s.pa.bin = path.win32.join("C:\\Trama", "bin");
  s.juego.foto = "juego";
  const o = s.opciones();
  const correr = o.juego!.correr!;
  o.juego!.correr = (cmd, args, env) => {
    assert.equal(cmd, "C:\\Trama\\bin\\trama-tope-juego");
    return correr(cmd, args, env);
  };
  // Sólo consulta la compuerta: ninguna operación de disco usa las rutas simuladas.
  const a = new Admision(s.proy("t1"), o);
  assert.equal(a.negativaRelanzo(NUBE), "");
  s.juego.foto = "juego-sin-cuota";
  assert.match(a.negativaRelanzo(NUBE), /sin cuota de CPU/);
  assert.equal(s.juego.consultas, 2);
});

test("juego: un destino Windows sin política nativa deja el encargo sin admitir", async () => {
  const s = armar(REMOTO);
  s.pa.plat = "win32";
  await sale75(() => new Admision(s.proy("t1"), s.opciones({ juego: undefined })).tomarPuesto());
  const juegoIncompleto = { anda: () => assert.fail("un detector incompleto no se debe consultar en Windows") };
  await sale75(() => new Admision(s.proy("t2"), s.opciones({ leer: true, juego: juegoIncompleto })).esperarLugar());
  assert.match(s.err(), /juego: .*política nativa/);
  assert.equal(s.juego.consultas, 0);
  assert.equal(existsSync(path.join(s.state, "demo", "t1.puesto")), false);
});
