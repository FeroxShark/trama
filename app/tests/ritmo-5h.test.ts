// El ritmo del cupo de 5 h de Claude (cli/pa/ritmo.ts): con menos de lo que guarda libre y antes de la última hora, un trabajo nuevo que iría a
// Claude espera, y al soltarlo se vuelve a elegir desde cero. Reloj y motor de mentira: no se lanza ningún modelo.
import assert from "node:assert/strict";
import cp, { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { after, mock } from "node:test";
import { completarCola } from "../electron/cola-pa.ts";
import { planLeer, planGrabar, ponerModo } from "../electron/cli/modo-gasto.ts";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import type { Env, Pa } from "../electron/cli/pa/entorno.ts";
import { entornoWorker } from "../electron/cli/pa/entorno-worker.ts";
import { cmdParar } from "../electron/cli/pa/matar.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import { llamadaDe, type Llamada } from "../electron/cli/pa/politica.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { esperarRitmo, frenoRitmo, relanzamiento, type Reloj } from "../electron/cli/pa/ritmo.ts";
import { esperarHasta } from "./esperar.ts";
import { testPosix as test } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const PA = path.join(import.meta.dirname, "..", "electron", "cli", "pa.ts");
const raiz = realpathSync(carpetaTemporal("ritmo-5h-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
let seq = 0;

const H = 3600_000;
const T0 = Date.now();
const hm = (ms: number) => `${String(new Date(ms).getHours()).padStart(2, "0")}:${String(new Date(ms).getMinutes()).padStart(2, "0")}`;

/** Una máquina de mentira: estado, proyecto y los dos archivos que mira el ritmo. */
function maquina() {
  const base = path.join(raiz, `m${++seq}`);
  const ruta = path.join(base, "demo");
  const state = path.join(base, "estado");
  mkdirSync(ruta, { recursive: true });
  mkdirSync(path.join(state, "reparto"), { recursive: true });
  const git = (...a: string[]) => spawnSync("git", ["-C", ruta, "-c", "user.email=a@b", "-c", "user.name=x", ...a]);
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "init");
  const claude = path.join(base, "claude");
  writeFileSync(claude, "#!/bin/sh\necho 9.9.9\n");
  chmodSync(claude, 0o755);
  const registry = path.join(base, "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "demo", path: ruta }] }));
  const env: Env = {
    HOME: base, USERPROFILE: base, XDG_CONFIG_HOME: path.join(base, ".config"), HILOS_STATE: path.join(base, "hilos"), CLAUDE_CONFIG_DIR: path.join(base, "claude-config"),
    PA_STATE: state, PROYECTOS_REGISTRY: registry, TRAMA_MODELOS: path.join(base, "no.json"), PA_MEMINFO: path.join(base, "no-hay"), PA_JEFE: "", PA_JEFE_ID: "",
    PA_REPARTO: "0", PA_TIPO: "codigo-acotado", PATH: `${base}:/usr/bin:/bin`,
  };
  const plan = path.join(state, "reparto", "plan.json");
  const ritmo = (o: object | null = { libre: 0.38 }) => writeFileSync(plan, JSON.stringify({ version: 1, ausente: [], ...(o ? { ritmo: o } : {}) }));
  /** `libre`: % libre de la ventana de 5 h; `en`: cuánto falta para el reinicio. */
  const uso = (libre: number, en: number | null = 4 * H) =>
    writeFileSync(path.join(state, "uso.json"), JSON.stringify({ version: 1, five_hour: { pct: 100 - libre, resets_at: en === null ? null : Math.floor((T0 + en) / 1000), ts: Math.floor(T0 / 1000) } }));
  const pa = { env, state, home: base, io: { out: () => {}, err: () => {} }, plat: "linux" } as unknown as Pa;
  return { base, ruta, state, dir: path.join(state, "demo"), env, claude, ritmo, uso, pa };
}
type Maquina = ReturnType<typeof maquina>;

const llamada = (o: Partial<Llamada> = {}): Llamada => ({ ...llamadaDe({} as never), motor: "claude", modelo: "claude-opus-5-5", ...o });

/** Reloj de mentira; `al(ms, f)`: corre `f` cuando el reloj llega a T0 + ms. */
function reloj() {
  let ahora = T0;
  const pendientes: [number, () => void][] = [];
  const dormidas: number[] = [];
  const r: Reloj = {
    ahora: () => ahora,
    dormir: async (ms) => {
      dormidas.push(ms);
      ahora += ms;
      for (const p of pendientes.filter(([t]) => T0 + t <= ahora)) {
        pendientes.splice(pendientes.indexOf(p), 1);
        p[1]();
      }
    },
  };
  return { r, dormidas, pasado: () => ahora - T0, al: (ms: number, f: () => void) => void pendientes.push([ms, f]) };
}

const adm = (colas: string[] = []) => ({ escribirCola: (m: string) => void colas.push(m), reiniciarCola: () => {} });

/** `pa demo …` entero, con el motor de mentira. */
async function lanzar(m: Maquina, args: string[], extra: Env = {}, o: { rep?: Reparto; reloj?: Reloj; comandoAsync?: string[]; entornos?: Env[] } = {}) {
  let err = "";
  const corrio: { ts: string; modelo: string }[] = [];
  const env = { ...m.env, ...extra };
  const deps = {
    claudeConSesion: () => true,
    esEjecutable: () => true,
    ...(o.rep ? { reparto: (pa: Pa) => (o.entornos?.push(pa.env), o.rep!) } : {}),
    proyecto: {
      lanzar: lanzarProyecto({
        claude: m.claude,
        senalesProceso: false,
        relojRitmo: o.reloj,
        comandoAsync: o.comandoAsync,
        ejecutar: async (lz) => {
          corrio.push({ ts: lz.c.ts, modelo: lz.c.modelo });
          writeFileSync(lz.out, JSON.stringify({ type: "result", subtype: "success", session_id: lz.c.sid, result: "RESULTADO: listo" }));
          return 0;
        },
      }),
    },
  } as unknown as Deps;
  const rc = await main(["demo", ...args], env, { out: () => {}, err: (t) => void (err += t) }, deps);
  return { rc, err, corrio, env };
}

/** Lo que `lanzarAsync` deja antes de lanzar al hijo. */
function dejarHijo(m: Maquina, id: string) {
  const x = (e: string) => path.join(m.dir, `${id}.${e}`);
  mkdirSync(m.dir, { recursive: true });
  writeFileSync(x("pid"), String(process.pid));
  writeFileSync(x("jefe"), "jefe=\njefe_id=\n");
  writeFileSync(x("log"), "");
  return x;
}

/** El `pa` de verdad, en otro proceso. */
const paReal = (m: Maquina, args: string[]) =>
  cp.spawnSync(process.execPath, [PA, ...args], { env: m.env, encoding: "utf8", timeout: 60_000 });

/** El hijo de --async, como lo lanza el padre (`argsHijo`). */
const HIJO = ["-m", "claude-opus-5-5", "--force", "--", "tarea"];
const hijo = (ts: string, m = "claude-opus-5-5"): Env => ({ PA_ASYNC: "1", PA_TS: ts, PA_RITMO_PEDIDO: JSON.stringify({ m, exacto: false, effort: "", envEffort: null }) });

test("1. reparto elige como siempre; si lo elegido no es Claude, no espera nada", async () => {
  const m = maquina();
  m.ritmo();
  m.uso(5);
  for (const motor of ["agy", "codex", "grok", "dsh", "ollama"] as const) assert.equal(frenoRitmo(m.pa, llamada({ motor }), T0), null, motor);
  assert.ok(frenoRitmo(m.pa, llamada(), T0));
});

test("2. espera sólo si está prendido y sin vencer, queda menos de lo que guarda y falta más de una hora; sin un dato, no", () => {
  const m = maquina();
  const frena = () => frenoRitmo(m.pa, llamada(), T0);
  m.uso(10);
  assert.equal(frena(), null, "sin plan.json");
  m.ritmo(null);
  assert.equal(frena(), null, "apagado");
  m.ritmo({ libre: 0.38, hasta: new Date(T0 - H).toISOString() });
  assert.equal(frena(), null, "vencido");
  m.ritmo({ libre: 0.38, hasta: new Date(T0 + 24 * H).toISOString() });
  assert.equal(frena()?.hasta, Math.floor((T0 + 4 * H) / 1000) * 1000 - H);
  m.uso(38);
  assert.equal(frena(), null, "justo lo que guarda ya alcanza");
  m.uso(37);
  assert.ok(frena());
  m.uso(10, 0.9 * H);
  assert.equal(frena(), null, "última hora");
  m.uso(10, -H);
  assert.equal(frena(), null, "la ventana ya se reinició");
  m.uso(10, null);
  assert.equal(frena(), null, "no se sabe cuándo se reinicia");
  rmSync(path.join(m.state, "uso.json"));
  assert.equal(frena(), null, "sin uso.json");
});

test("3. la espera mira cada minuto y sale al apagarse, al vencer, en la última hora, al reiniciarse, con lugar o a las 12 h", async () => {
  const casos: [string, (m: Maquina, r: ReturnType<typeof reloj>) => void, number][] = [
    ["apagado", (m, r) => r.al(5 * 60_000, () => m.ritmo(null)), 5 * 60_000],
    ["vence", (m) => m.ritmo({ libre: 0.38, hasta: new Date(T0 + 7 * 60_000).toISOString() }), 7 * 60_000],
    ["última hora", (m) => m.uso(10, 2 * H), H],
    ["con lugar", (m, r) => r.al(3 * 60_000, () => m.uso(60)), 3 * 60_000],
    ["reiniciada, y la lectura nueva ya viene baja", (m, r) => r.al(3 * 60_000, () => m.uso(10, 9 * H)), 4 * H],
  ];
  for (const [nombre, preparar, tarda] of casos) {
    const m = maquina();
    m.ritmo();
    m.uso(10);
    const r = reloj();
    preparar(m, r);
    const x = await esperarRitmo({ ...m.pa, env: { ...m.env, PA_ASYNC: "1" } }, llamada(), adm(), m.dir, r.r);
    assert.ok(x && "esperado" in x, nombre);
    // en la última hora se suma el desfase de 0 a 90 s con el que salen repartidas
    assert.ok(r.pasado() - tarda > -61_000 && r.pasado() - tarda < 91_000, `${nombre}: tardó ${r.pasado()} y no ${tarda}`);
    assert.ok(r.dormidas.every((d) => d <= 60_000), nombre);
  }
  // nunca hay lugar y la ventana se corre siempre: a las 12 h sale igual, y ya no vuelve a esperar
  const m = maquina();
  m.ritmo();
  m.uso(10, 40 * H);
  const r = reloj();
  const env: Env = { ...m.env, PA_ASYNC: "1", PA_ESPERA_PASO_S: "3600" };
  const x = await esperarRitmo({ ...m.pa, env }, llamada(), adm(), m.dir, r.r);
  assert.deepEqual(x, { esperado: 12 * H });
  assert.equal(await esperarRitmo({ ...m.pa, env: { ...env, PA_RITMO_ESPERO: String(12 * H) } }, llamada(), adm(), m.dir, r.r), null);
  // lo ya esperado cuenta para el total
  const y = await esperarRitmo({ ...m.pa, env: { ...env, PA_RITMO_ESPERO: String(10 * H) } }, llamada(), adm(), m.dir, reloj().r);
  assert.deepEqual(y, { esperado: 12 * H });
});

test("4. al salir se elige de nuevo desde cero: otra vez reparto, con el mismo id", async () => {
  const m = maquina();
  m.ritmo();
  m.uso(10);
  let ofrece = "claude-sonnet-5-5";
  const pedidos: string[] = [];
  const rep = {
    ruta: "/falso", ejecutable: () => true, enfriado: async () => null, tabla: async () => "", cuentaPara: async () => "", plan: () => 0,
    elegir: async (tipo: string) => (pedidos.push(tipo), { rc: 0, salida: JSON.stringify({ modelo: ofrece, effort: "high", motivo: "x", todo_lleno: false }) }),
  } as unknown as Reparto;
  const r = reloj();
  r.al(2 * 60_000, () => {
    ofrece = "claude-haiku-5-5";
    m.uso(90);
  });
  const entornos: Env[] = [];
  const x = await lanzar(m, ["-m", "claude-opus-5-5", "--force", "--tipo", "codigo-acotado", "--", "tarea"], { ...hijo("20270101-000000-1", ""), PA_REPARTO: "" }, { rep, reloj: r.r, entornos });
  assert.equal(x.rc, 0, x.err);
  assert.equal(pedidos.length, 1, "el hijo no elige al arrancar (lo hizo el padre): sólo después de esperar");
  assert.deepEqual(x.corrio, [{ ts: "20270101-000000-1", modelo: "claude-haiku-5-5" }]);
  // el primero es el del hijo al arrancar; el segundo, el de la vuelta: sigue siendo el hijo de --async, con lo ya esperado anotado
  assert.equal(entornos.length, 2);
  assert.equal(entornos[1]!.PA_ASYNC, "1");
  assert.equal(entornos[1]!.PA_TS, "20270101-000000-1");
  assert.ok(Number(entornos[1]!.PA_RITMO_ESPERO) >= 2 * 60_000);
  assert.equal(existsSync(path.join(m.dir, "20270101-000000-1.cola")), false);
});

test("4. al volver a elegir corren los frenos de siempre: un límite anotado durante la espera no deja lanzar", async () => {
  const m = maquina();
  m.ritmo();
  m.uso(10);
  const r = reloj();
  r.al(60_000, () => {
    writeFileSync(path.join(m.state, "limite.hasta"), String(Math.floor(Date.now() / 1000) + 3600));
    m.ritmo(null);
  });
  const id = "20270101-000000-2";
  const archivo = dejarHijo(m, id);
  const x = await lanzar(m, HIJO, hijo(id), { reloj: r.r });
  assert.equal(x.rc, 76, x.err);
  assert.deepEqual(x.corrio, []);
  assert.match(readFileSync(archivo("listo"), "utf8"), /^salida=\nrc=76\n[\s\S]*^motivo=.*límite de sesión/m);
  assert.equal(existsSync(archivo("pid")), true);
  assert.equal(existsSync(archivo("cola")), false);
});

test("5. no frena --seguir, --seguir-con, la retoma tras un corte, --sin-ritmo, PA_SIN_RITMO=1 ni nada de --objetivo", async () => {
  const m = maquina();
  m.ritmo();
  m.uso(10);
  // --seguir es también la retoma tras un corte; --seguir-con llega al hijo como --retoma-de
  for (const o of [{ seguir: true }, { seguirCon: "claude-opus-5-5" }, { retomaDe: "20270101-000000-1" }, { sinRitmo: true }, { objetivo: "meta" }])
    assert.equal(frenoRitmo(m.pa, llamada(o), T0), null, JSON.stringify(o));
  for (const e of [{ PA_SIN_RITMO: "1" }, { PA_INTENTO_OBJETIVO: "1" }]) assert.equal(frenoRitmo({ ...m.pa, env: { ...m.env, ...e } }, llamada(), T0), null, JSON.stringify(e));
  assert.ok(frenoRitmo({ ...m.pa, env: { ...m.env, PA_SIN_RITMO: "0" } }, llamada(), T0));
  const x = await lanzar(m, ["-m", "claude-opus-5-5", "--force", "--sin-ritmo", "tarea"]);
  assert.equal(x.rc, 0, x.err);
  assert.equal(x.corrio.length, 1);
});

test("6. haciendo cola dice hasta cuándo guarda; sin --async no lanza (75)", async () => {
  const m = maquina();
  m.ritmo();
  m.uso(10);
  const colas: string[] = [];
  const r = reloj();
  r.al(60_000, () => m.ritmo(null));
  await esperarRitmo({ ...m.pa, env: { ...m.env, PA_ASYNC: "1" } }, llamada(), adm(colas), m.dir, r.r);
  const hasta = hm(Math.floor((T0 + 4 * H) / 1000) * 1000 - H);
  assert.deepEqual(colas, [`guarda el 38 % hasta las ${hasta}`]);
  m.ritmo();
  const x = await lanzar(m, ["-m", "claude-opus-5-5", "--force", "tarea"]);
  assert.equal(x.rc, 75, x.err);
  assert.match(x.err, new RegExp(`guarda el 38 % hasta las ${hasta} \\(ritmo de 5 h\\)\\. No lanzo`));
  assert.deepEqual(x.corrio, []);
});

test("6. pa --parar lo saca de la cola como a cualquiera", async () => {
  const m = maquina();
  m.ritmo();
  m.uso(10);
  const id = "20270101-000000-7";
  const h = cp.spawn(process.execPath, [PA, "demo", ...HIJO], { env: { ...m.env, ...hijo(id) }, stdio: "ignore" });
  const fin = new Promise((r) => h.once("exit", (rc, s) => r(s ?? rc)));
  try {
    await esperarHasta(() => existsSync(path.join(m.dir, `${id}.cola`)), { tope: 20_000 });
    assert.match(readFileSync(path.join(m.dir, `${id}.cola`), "utf8"), /^guarda el 38 % hasta las /);
    let out = "";
    const io = { out: (t: string) => void (out += t), err: (t: string) => void (out += t) };
    const rc = await cmdParar(prologo(["--parar", id], { ...m.env }, io, "linux"), id);
    assert.equal(rc, 0, out);
    assert.match(out, /estaba en cola/);
    await fin;
  } finally {
    h.kill("SIGKILL");
  }
});

test("el padre de --async le pasa al hijo lo pedido sólo con el ritmo prendido", async () => {
  const espia = `const fs=require("fs"),e=process.env;fs.writeFileSync(e.PA_STATE+"/env.json",JSON.stringify(e));fs.writeFileSync(e.PA_STATE+"/demo/"+e.PA_TS+".listo","salida=\\nrc=0\\n")`;
  for (const [prendido, args, pedido, sin] of [
    [true, [], { m: "claude-opus-5-5", exacto: false, effort: "", envEffort: null }, undefined],
    [false, [], undefined, undefined],
    [true, ["--sin-ritmo"], undefined, "1"],
  ] as const) {
    const m = maquina();
    if (prendido) m.ritmo();
    const x = await lanzar(m, ["-m", "claude-opus-5-5", "--force", "--async", ...args, "tarea"], {}, { comandoAsync: [process.execPath, "-e", espia] });
    assert.equal(x.rc, 0, x.err);
    await esperarHasta(() => existsSync(path.join(m.state, "env.json")) && readFileSync(path.join(m.state, "env.json"), "utf8").endsWith("}"), { tope: 20_000 });
    const e = JSON.parse(readFileSync(path.join(m.state, "env.json"), "utf8")) as Env;
    assert.deepEqual(e.PA_RITMO_PEDIDO && JSON.parse(e.PA_RITMO_PEDIDO), pedido);
    assert.equal(e.PA_SIN_RITMO, sin);
  }
});

test("al volver a elegir sale lo que puso el padre y entra lo que pidió el jefe", () => {
  const argv = ["demo", "-m", "claude-opus-5-5", "--effort", "high", "--tipo", "debug", "--", "arreglá -m --effort"];
  const env = { PA_EFFORT: "high", PA_REPARTO_TIPO: "debug", PA_RITMO_PEDIDO: JSON.stringify({ m: "", exacto: false, effort: "", envEffort: null }) };
  const r = relanzamiento(argv, env, 5);
  assert.deepEqual(r.argv, ["demo", "--tipo", "debug", "--async", "--", "arreglá -m --effort"]);
  assert.deepEqual([r.env.PA_EFFORT, r.env.PA_REPARTO_TIPO, r.env.PA_RITMO_ESPERO], [undefined, undefined, "5"]);
  const p = relanzamiento(argv, { PA_RITMO_PEDIDO: JSON.stringify({ m: "sonnet", exacto: true, effort: "low", envEffort: null }) }, 5);
  assert.deepEqual(p.argv, ["demo", "-m", "sonnet", "--tipo", "debug", "--exacto", "--effort", "low", "--async", "--", "arreglá -m --effort"]);
  assert.deepEqual(entornoWorker({ PA_SIN_RITMO: "1", PA_RITMO_PEDIDO: "{}", PA_RITMO_ESPERO: "1", PATH: "/bin" }).env, { PATH: "/bin" });
});

test("apagado, la salida y los archivos son los de siempre, aunque quede poco cupo", async () => {
  const correr = async (preparar: (m: Maquina) => void, extra: Env = {}) => {
    const m = maquina();
    preparar(m);
    const x = await lanzar(m, extra.PA_ASYNC ? HIJO : ["-m", "claude-opus-5-5", "--force", "tarea"], extra);
    const archivos = readdirSync(m.dir).map((f) => f.replace(/\d{8}-\d{6}-\d+/, "ID")).sort();
    return { rc: x.rc, err: x.err.replaceAll(m.base, "").replace(/\d{8}-\d{6}-\d+/g, "ID"), archivos };
  };
  for (const extra of [{}, { PA_ASYNC: "1", PA_TS: "20270101-000000-9" }]) {
    const sin = await correr(() => {}, extra);
    assert.equal(sin.rc, 0, sin.err);
    assert.deepEqual(await correr((m) => m.uso(5), extra), sin, "sin plan");
    assert.deepEqual(await correr((m) => (m.uso(5), m.ritmo({ libre: 0.38, hasta: "2020-01-01T00:00:00Z" })), extra), sin, "vencido");
  }
});

test("diez trabajos esperando no lanzan ningún proceso", async () => {
  const m = maquina();
  m.ritmo();
  m.uso(10, 3 * H);
  let procesos = 0;
  for (const k of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"] as const)
    mock.method(cp, k, () => {
      procesos++;
      throw new Error("no se lanza nada");
    });
  syncBuiltinESMExports();
  try {
    const todos = await Promise.all(
      Array.from({ length: 10 }, (_, i) => esperarRitmo({ ...m.pa, env: { ...m.env, PA_ASYNC: "1" } }, llamada(), adm(), m.dir, reloj().r)),
    );
    assert.equal(todos.filter((x) => x && "esperado" in x).length, 10);
    assert.equal(procesos, 0);
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test("pa --plan ritmo: se prende, se apaga, vence al final del día y no lo pisa el modo de gasto", async () => {
  const m = maquina();
  const plan = path.join(m.state, "reparto", "plan.json");
  const correr = async (...a: string[]) => {
    let t = "";
    const rc = await main(["--plan", "ritmo", ...a], { ...m.env }, { out: (s) => void (t += s), err: (s) => void (t += s) });
    return { rc, t };
  };
  assert.match((await correr()).t, /guarda el 38 % libre hasta la última hora de la ventana\./);
  const anio = new Date().getFullYear() + 1;
  assert.match((await correr("25", "hasta", `${anio}-01-03`)).t, /guarda el 25 % .*, hasta el 03\/01\./);
  const guardado = planLeer(new Date(), plan);
  assert.equal(guardado.ritmo?.libre, 0.25);
  assert.equal(Date.parse(guardado.ritmo!.hasta!), new Date(anio, 0, 4).getTime());
  planGrabar(ponerModo(ponerModo(guardado, "gastar"), "normal"), new Date(), plan);
  assert.equal(planLeer(new Date(), plan).ritmo?.libre, 0.25);
  for (const mal of [["0"], ["100"], ["hasta", "2020-01-01"], ["hasta"], ["x"]]) assert.equal((await correr(...mal)).rc, 2, mal.join(" "));
  assert.match((await correr("no")).t, /apagado/);
  assert.equal(existsSync(plan), false, "sin nada más que guardar, el archivo se borra como siempre");
});

test("un trabajo que esperó y después no puede arrancar no desaparece: queda su resultado con el código y el motivo", async () => {
  const m = maquina();
  m.ritmo();
  m.uso(10);
  const git = (...a: string[]) => spawnSync("git", ["-C", m.ruta, ...a]);
  git("branch", "vieja");
  mkdirSync(m.dir, { recursive: true });
  writeFileSync(path.join(m.dir, "20270101-000000-0.corrida"), "rama=vieja\n");
  const id = "20270101-000000-3";
  const archivo = dejarHijo(m, id);
  const r = reloj();
  r.al(60_000, () => {
    git("branch", "-D", "vieja");
    m.ritmo(null);
  });
  const x = await lanzar(m, ["-m", "claude-opus-5-5", "--force", "--actualizar", "20270101-000000-0", "--", "tarea"], hijo(id), { reloj: r.r });
  assert.equal(x.rc, 2, x.err);
  assert.match(readFileSync(archivo("listo"), "utf8"), /^salida=\nrc=2\n[\s\S]*^motivo=.*la rama vieja ya no existe/m);
  for (const e of ["pid", "jefe", "log"]) assert.equal(existsSync(archivo(e)), true, e);
  assert.match(paReal(m, ["--estado"]).stdout, new RegExp(`NO ARRANCÓ +\\S+ +\\(id: ${id}, .*la rama vieja ya no existe`));
  const e = paReal(m, ["--esperar", "demo"]);
  assert.equal(e.status, 2, e.stderr);
  assert.match(e.stderr, /la rama vieja ya no existe/);
  assert.match(e.stdout, new RegExp(`corrida ${id} · rc=2`));
});

test("lo mismo con 76: `pa --esperar --id` lo entrega", async () => {
  const m = maquina();
  m.ritmo();
  m.uso(10);
  const id = "20270101-000000-4";
  dejarHijo(m, id);
  const r = reloj();
  r.al(60_000, () => {
    writeFileSync(path.join(m.state, "limite.hasta"), String(Math.floor(Date.now() / 1000) + 3600));
    m.ritmo(null);
  });
  await lanzar(m, HIJO, hijo(id), { reloj: r.r });
  const e = paReal(m, ["--esperar", "demo", "--id", id]);
  assert.equal(e.status, 76, e.stderr);
  assert.match(e.stderr, /límite de sesión/);
});

/** Un hijo de --async de verdad que ya salió de la espera y está eligiendo de nuevo (un reparto de mentira que no contesta). */
async function eligiendoDeNuevo(m: Maquina, id: string) {
  m.ritmo();
  m.uso(10);
  const reparto = path.join(m.base, "reparto");
  const marca = path.join(m.base, "eligiendo");
  writeFileSync(reparto, `#!/bin/sh\n[ "$1" = --tipo ] || exit 1\n: > ${marca}\nexec sleep 30\n`);
  chmodSync(reparto, 0o755);
  const archivo = dejarHijo(m, id);
  const h = cp.spawn(process.execPath, [PA, "demo", "-m", "claude-opus-5-5", "--force", "--tipo", "codigo-acotado", "--", "tarea"], {
    env: { ...m.env, ...hijo(id, ""), PA_REPARTO: reparto, PA_ESPERA_PASO_S: "1" },
    stdio: "ignore",
  });
  writeFileSync(archivo("pid"), String(h.pid));
  const fin = new Promise((r) => h.once("exit", (rc, s) => r(s ?? rc)));
  await esperarHasta(() => existsSync(archivo("cola")), { tope: 20_000 });
  m.ritmo(null);
  await esperarHasta(() => existsSync(marca), { tope: 20_000 });
  return { h, fin, archivo };
}

test("mientras vuelve a elegir sigue en la cola: `pa --parar` lo deja frenado, no como falla", async () => {
  const m = maquina();
  const id = "20270101-000000-5";
  const x = await eligiendoDeNuevo(m, id);
  try {
    assert.equal(existsSync(x.archivo("cola")), true);
    let out = "";
    const io = { out: (t: string) => void (out += t), err: (t: string) => void (out += t) };
    assert.equal(await cmdParar(prologo(["--parar", id], m.env, io, "linux"), [id]), 0, out);
    await x.fin;
    assert.match(readFileSync(x.archivo("muerte"), "utf8"), /^clase=parada$/m);
    const fila = { id, proyecto: path.basename(m.dir), estado: "murio" } as Parameters<typeof completarCola>[0][number];
    await completarCola([fila], m.state);
    assert.equal(fila.sacada, true);
    assert.equal(fila.sin_arrancar, undefined);
  } finally {
    x.h.kill("SIGKILL");
  }
});

test("mientras vuelve a elegir, una señal deja escrito el motivo", async () => {
  const m = maquina();
  const x = await eligiendoDeNuevo(m, "20270101-000000-6");
  try {
    x.h.kill("SIGTERM");
    assert.equal(await x.fin, "SIGTERM");
    assert.match(readFileSync(x.archivo("muerte"), "utf8"), /^clase=senal$/m);
  } finally {
    x.h.kill("SIGKILL");
  }
});

test("al empezar la última hora cada trabajo sale con su desfase, de 0 a 90 segundos", async () => {
  const m = maquina();
  m.ritmo();
  m.uso(10);
  const salidas = await Promise.all(
    Array.from({ length: 10 }, async () => {
      const r = reloj();
      await esperarRitmo({ ...m.pa, env: { ...m.env, PA_ASYNC: "1" } }, llamada(), adm(), m.dir, r.r);
      return r.pasado();
    }),
  );
  const empieza = Math.floor((T0 + 4 * H) / 1000) * 1000 - H - T0;
  for (const s of salidas) assert.ok(s >= empieza && s <= empieza + 90_000, `salió a ${s - empieza} ms`);
  assert.ok(new Set(salidas).size > 1, "no despiertan todos en el mismo momento");
});

test("si reparto había fallado y en la vuelta anda, no queda el aviso viejo", async () => {
  const m = maquina();
  m.ritmo();
  m.uso(10);
  const id = "20270101-000000-8";
  const r = reloj();
  r.al(60_000, () => m.ritmo(null));
  const x = await lanzar(m, HIJO, { ...hijo(id), PA_REPARTO_FALLO: "reparto no contestó" }, { reloj: r.r });
  assert.equal(x.rc, 0, x.err);
  assert.equal(x.corrio.length, 1);
  assert.equal(existsSync(path.join(m.dir, `${id}.reparto-fallo`)), false);
});

test("pa --plan ver agrega la línea del ritmo sólo con el ritmo prendido", async () => {
  const m = maquina();
  const rep = { ruta: "/falso", ejecutable: () => true, plan: () => 0 } as unknown as Reparto;
  const ver = async () => {
    let t = "";
    const rc = await main(["--plan", "ver"], { ...m.env }, { out: (s) => void (t += s), err: (s) => void (t += s) }, { reparto: () => rep } as unknown as Deps);
    assert.equal(rc, 0, t);
    return t;
  };
  assert.doesNotMatch(await ver(), /Ritmo/);
  m.ritmo();
  assert.match(await ver(), /Ritmo de 5 h de Claude: guarda el 38 % libre/);
});
