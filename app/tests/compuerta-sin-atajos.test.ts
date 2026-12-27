// La compuerta de workers remotos sin atajos (docs/diseno/workers-en-otra-maquina.md, §4 y §5): un relanzamiento dentro de la misma
// corrida vuelve a pasar por la política de juego, y un encargo en cola de un nodo revocado no arranca al salir (aunque el motor
// de la PC esté apagado). Todo con estado temporal y detector falso: nunca se toca el systemd ni la sesión.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { esperarHasta } from "./esperar.ts";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { prologo, Salida, type Env } from "../electron/cli/pa/entorno.ts";
import { lanzarProyecto, type OpcionesOrquesta } from "../electron/cli/pa/orquesta.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { Admision, puestoLibre, type OpcionesPuesto } from "../electron/cli/pa/puestos.ts";
import type { Proyecto } from "../electron/cli/pa/worktrees.ts";
import type { CorrerComando } from "../electron/cli/pa/prioridad.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-compuerta-"));
after(() => rmSync(raiz, { recursive: true, force: true }));

const NUBE = "claude-sonnet-5-5";
const REMOTO: Env = { TRAMA_WORKERS_REMOTOS: "1", PA_JEFE_MAQUINA: "laptop", PA_PROTEGER_JUEGO: "1", PA_JEFE_ID: "sid-1" };

const repartoFalso: Reparto = {
  ruta: "/falso/reparto",
  ejecutable: () => true,
  enfriado: async () => null,
  elegir: async () => ({ rc: 1, salida: "" }),
  tabla: async () => "",
  cuentaPara: async () => "",
  plan: () => 0,
};

let seq = 0;
function armar(extra: Env = {}) {
  const base = path.join(raiz, `c${++seq}`);
  const state = path.join(base, "estado");
  const hilos = path.join(base, "hilos");
  const ruta = path.join(base, "demo");
  const home = path.join(base, "home");
  for (const d of [ruta, hilos, path.join(home, ".config", "proyectos")]) mkdirSync(d, { recursive: true });
  const git = (...a: string[]) => spawnSync("git", ["-C", ruta, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8", windowsHide: true });
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "init");
  const registry = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "demo", path: ruta }] }));
  const env: Env = {
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    HILOS_STATE: hilos,
    PA_STATE: state,
    PROYECTOS_REGISTRY: registry,
    TRAMA_MODELOS: path.join(home, "no-hay.json"),
    PA_MEMINFO: path.join(base, "no-hay-meminfo"),
    PA_TIPO: "codigo-acotado", PA_JEFE: "",
    PA_JEFE_ID: "",
    PATH: process.env.PATH,
    ...extra,
  };
  const juego = { foto: "sin-juego" as "sin-juego" | "desconocido" };
  const correr: CorrerComando = () => {
    const mal = juego.foto === "desconocido";
    const j = { slice: "trama-workers.slice", estado: mal ? "desconocido" : "no", motivo: mal ? "modo estado --json falló" : "", aplicado: false, cuota_pct: null };
    return { status: mal ? 1 : 0, stdout: JSON.stringify(j), stderr: "" };
  };
  const opcionesJuego = { anda: () => true, correr, pausaMs: 20 };
  return { base, state, hilos, home, env, juego, opcionesJuego };
}

/** Un worker de mentira que sale con 529 la primera vez; cambiar el modelo antes del segundo intento es cosa de `ganchos`. */
async function lanzar(s: ReturnType<typeof armar>, alPrimero: () => void, ganchos?: OpcionesOrquesta["ganchos"], texto = "529 Overloaded") {
  const claude = path.join(s.home, process.platform === "win32" ? "claude.cmd" : "claude");
  writeFileSync(claude, process.platform === "win32" ? "@echo 9.9.9\r\n" : "#!/bin/sh\necho 9.9.9\n", { mode: 0o755 });
  const modelos: string[] = [];
  let err = "";
  const deps: Deps = {
    reparto: () => repartoFalso,
    claudeConSesion: () => true,
    esEjecutable: () => true,
    proyecto: {
      lanzar: lanzarProyecto({
        claude,
        juego: s.opcionesJuego,
        ganchos,
        espera529Ms: 1,
        senalesProceso: false,
        ejecutar: async (lz) => {
          modelos.push(lz.c.modelo);
          if (modelos.length === 1) alPrimero();
          writeFileSync(lz.out, JSON.stringify({ type: "result", is_error: true, result: texto }));
          return 1;
        },
      }),
    },
  };
  const rc = await main(["demo", "-m", NUBE, "tarea"], s.env, { out: () => {}, err: (t) => (err += t) }, deps);
  return { rc, modelos, err };
}

test("relanzamiento: en una corrida local, el reintento por 529 corre como siempre", async () => {
  const s = armar({ PA_PROTEGER_JUEGO: "1" });
  const r = await lanzar(s, () => (s.juego.foto = "desconocido"));
  assert.equal(r.modelos.length, 2, r.err);
});

test("relanzamiento: remoto con la política verificada, el reintento corre", async () => {
  const s = armar(REMOTO);
  const r = await lanzar(s, () => {});
  assert.equal(r.modelos.length, 2, r.err);
});

test("relanzamiento: si la política de juego ya no se puede verificar, el reintento no corre", async () => {
  const s = armar(REMOTO);
  const r = await lanzar(s, () => (s.juego.foto = "desconocido"));
  assert.equal(r.modelos.length, 1, r.err);
  assert.notEqual(r.rc, 0);
  assert.match(r.err, /juego: modo estado --json falló\. No relanzo/);
});

test("relanzamiento: un cambio a un modelo local no pasa la compuerta", async () => {
  const s = armar(REMOTO);
  let cambios = 0;
  const r = await lanzar(
    s,
    () => {},
    {
      relanzarPorCupo: async (lz) => {
        if (cambios++) return false;
        lz.c.modelo = "ollama:qwen4";
        return true;
      },
    },
    "usage limit",
  );
  assert.deepEqual(r.modelos, [NUBE], r.err);
  assert.match(r.err, /juego: .*nube.*No relanzo/);
});

const sale = (codigo: number, f: () => Promise<unknown>) => assert.rejects(f, (e: unknown) => e instanceof Salida && e.codigo === codigo);

/** El encargo `t1` en cola detrás de una corrida local que tiene el único puesto (o el único lugar). */
async function encolar(extra: Env, o: OpcionesPuesto = {}) {
  const s = armar({ ...REMOTO, PA_PUESTOS: "1", PA_TOPE: "1", ...extra });
  const pa = prologo([], s.env, { out: () => {}, err: () => {} });
  const proy = (ts: string): Proyecto => ({ pa, proyecto: "demo", ruta: path.join(s.base, "demo"), slug: "demo", dir: path.join(s.state, "demo"), ts });
  const maquina = pa.env.PA_JEFE_MAQUINA;
  delete pa.env.PA_JEFE_MAQUINA;
  const previo = new Admision(proy("previo"), { async: false });
  await previo.tomarPuesto();
  pa.env.PA_JEFE_MAQUINA = maquina;
  const cupo = { topes: {}, grupoDe: () => null, actual: () => ({ modelo: NUBE, cuenta: "" }) };
  const a = new Admision(proy("t1"), { async: true, juego: s.opcionesJuego, cupo, ...o });
  const de = (ext: string) => path.join(s.state, "demo", `t1.${ext}`);
  const encolado = () => esperarHasta(() => existsSync(de("cola")), "t1 en cola");
  return { ...s, pa, proy, previo, a, de, encolado };
}

const revocar = (hilos: string, ...nodos: string[]) =>
  writeFileSync(path.join(hilos, "workers-revocados.json"), JSON.stringify({ version: 1, nodos: nodos.map((nodo) => ({ nodo })) }));

/** El pedido como lo guarda el motor de la PC (workers-remotos.ts): de ahí sale el nodo de la corrida. */
function pedido(hilos: string, corrida: string, nodo: string) {
  mkdirSync(path.join(hilos, "workers-remotos"), { recursive: true });
  writeFileSync(path.join(hilos, "workers-remotos", "pedido.json"), JSON.stringify({ version: 1, corrida, slug: "demo", nodo }));
}

const maquinas = (hilos: string) =>
  writeFileSync(
    path.join(hilos, "maquinas.json"),
    JSON.stringify({ version: 1, esta: "pc", maquinas: [], workers: { pares: [{ maquina: "laptop", nombre: "Laptop", nodo: "nLAPTOP", generacion: 1 }] } }),
  );

for (const [nombre, preparar] of [
  ["el pedido guardado", (h: string) => pedido(h, "t1", "nLAPTOP")],
  ["maquinas.json", maquinas],
  ["ninguna parte (falla cerrado)", () => {}],
] as const) {
  test(`cola: un nodo revocado mientras esperaba no arranca y queda cancelado (nodo según ${nombre})`, async () => {
    const s = await encolar({});
    preparar(s.hilos);
    const espera = sale(130, () => s.a.tomarPuesto());
    await s.encolado();
    revocar(s.hilos, "nLAPTOP");
    await s.previo.soltarTodo();
    await espera;
    assert.match(readFileSync(s.de("listo"), "utf8"), /^rc=130$/m);
    assert.match(readFileSync(s.de("listo"), "utf8"), /^motivo=cancelado: .*revocó.*laptop.*no corrió/m);
    assert.equal(existsSync(s.de("puesto")), false);
    assert.equal(existsSync(s.de("cola")), false);
    assert.equal(await puestoLibre(s.proy("x"), "1"), true);
  });
}

test("cola: si lo revocado es otro nodo, o la capacidad está apagada, el encargo arranca", async () => {
  for (const extra of [{}, { TRAMA_WORKERS_REMOTOS: "" }] as Env[]) {
    const s = await encolar(extra);
    pedido(s.hilos, "t1", "nLAPTOP");
    revocar(s.hilos, extra.TRAMA_WORKERS_REMOTOS === "" ? "nLAPTOP" : "nOTRO");
    const espera = s.a.tomarPuesto();
    await s.encolado();
    await s.previo.soltarTodo();
    await espera;
    assert.equal(s.a.puesto, "1");
    assert.equal(existsSync(s.de("listo")), false);
    await s.a.soltarTodo();
  }
});

test("cola: también un --leer en cola y un encargo que espera por la política de juego", async () => {
  const leer = await encolar({}, { leer: true });
  pedido(leer.hilos, "t1", "nLAPTOP");
  const e1 = sale(130, () => leer.a.esperarLugar());
  await leer.encolado();
  revocar(leer.hilos, "nLAPTOP");
  await e1;
  assert.match(readFileSync(leer.de("listo"), "utf8"), /^motivo=cancelado/m);
  await leer.previo.soltarTodo();

  const juego = await encolar({});
  await juego.previo.soltarTodo();
  juego.juego.foto = "desconocido";
  pedido(juego.hilos, "t1", "nLAPTOP");
  const e2 = sale(130, () => juego.a.tomarPuesto());
  await juego.encolado();
  revocar(juego.hilos, "nLAPTOP");
  await e2;
  assert.match(readFileSync(juego.de("listo"), "utf8"), /^motivo=cancelado/m);
});
