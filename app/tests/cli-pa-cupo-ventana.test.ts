// pa con la ventana de 5 h y la semanal (politica.ts, cupo.ts y cupo-ventana.ts, 2026-12-13): cuando reparto dice que el elegido tiene
// la 5 h llena y vuelve pronto (`espera`), pa no cambia el modelo: con --async la corrida queda en cola hasta el reinicio (el hijo espera en
// `esperarReinicio`) y en primer plano no se lanza (75). Con -m, la 5 h llena que vuelve pronto espera con cualquier modelo; la semanal,
// sólo con un claude-* pedido a mano. Los mensajes dicen qué ventana frenó y cuándo vuelve. Reparto es de mentira: no se lanza nada.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after } from "node:test";
import { spawnSync } from "node:child_process";
import { testPosix as test } from "./plataforma.ts";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { esperarReinicio } from "../electron/cli/pa/cupo.ts";
import type { Env, Pa } from "../electron/cli/pa/entorno.ts";
import { frenoDeModelo, llamadaDe, type Llamada } from "../electron/cli/pa/politica.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("cupo-ventana-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
let n = 0;

function sandbox(): { env: Env; estado: string } {
  const base = path.join(raiz, `s${n++}`);
  const home = path.join(base, "home");
  const proyecto = path.join(base, "demo");
  const estado = path.join(base, "estado");
  mkdirSync(path.join(home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proyecto, { recursive: true });
  spawnSync("git", ["-C", proyecto, "init", "-q", "-b", "main"]);
  const reg = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: proyecto }] }));
  const env: Env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|REPARTO_|CLAUDE|HILOS_)/.test(k)) env[k] = v;
  Object.assign(env, { HOME: home, USER: "gonza", XDG_CONFIG_HOME: path.join(home, ".config"), PA_STATE: estado, PROYECTOS_REGISTRY: reg, TRAMA_MODELOS: path.join(home, "no-hay.json"), PA_TIPO: "codigo-acotado", PA_JEFE: "", PA_JEFE_ID: "" });
  return { env, estado };
}

function repartoFalso(o: { elegir?: object; tabla?: object; sustituir?: object; entra?: Awaited<ReturnType<NonNullable<Reparto["entra"]>>> }): Reparto {
  return {
    ruta: "/falso/reparto",
    ejecutable: () => true,
    enfriado: async () => null,
    elegir: async () => (o.elegir ? { rc: 0, salida: JSON.stringify(o.elegir) } : { rc: 1, salida: "" }),
    tabla: async () => (o.tabla ? JSON.stringify(o.tabla) : ""),
    cuentaPara: async () => "",
    plan: () => 0,
    ...(o.entra !== undefined ? { entra: async () => o.entra ?? null } : {}),
    ...(o.sustituir !== undefined
      ? { sustituir: async () => ({ rc: (o.sustituir as { sustituir?: boolean }).sustituir ? 0 : 1, salida: JSON.stringify(o.sustituir) }) }
      : {}),
  };
}

async function pa(argv: string[], env: Env, rep: Reparto, extra: Partial<Deps> = {}): Promise<{ rc: number; e: string; l: Llamada | null }> {
  let e = "";
  let l: Llamada | null = null;
  const io = { out: () => {}, err: (t: string) => void (e += t) };
  const deps: Deps = { reparto: () => rep, proyecto: { lanzar: (x: Llamada) => ((l = x), 0) }, ...extra };
  const rc = await main(argv, env, io, deps);
  return { rc, e, l };
}

const en = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const hm = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const TAREA = "Listo cuando: x. Cómo verificar: y";

test("(c) reparto elige un Claude con la 5 h llena que vuelve en 1 h: en primer plano no lanza (75) y dice ventana y hora", async () => {
  const d = sandbox();
  const vuelve = en(1);
  const texto = `Claude 5 h llena: vuelve ${hm(vuelve)}`;
  const rep = repartoFalso({ elegir: { modelo: "claude-haiku-5-5", effort: "medium", motivo: "con cupo", todo_lleno: false, espera: { ventana: "5h", vuelve, texto } } });
  const r = await pa(["demo", "--tipo", "codigo-acotado", TAREA], d.env, rep);
  assert.equal(r.rc, 75, r.e);
  assert.match(r.e, new RegExp(`pa: ${texto}\\. No lanzo: con --async queda en cola y sale sola al reinicio con claude-haiku-5-5 effort medium\\.`));
});

test("(c) con --async la corrida sigue con el mismo modelo y effort, y el hijo recibe hasta cuándo espera", async () => {
  const d = sandbox();
  const vuelve = en(1);
  const rep = repartoFalso({ elegir: { modelo: "claude-haiku-5-5", effort: "medium", motivo: "con cupo", todo_lleno: false, espera: { ventana: "5h", vuelve, texto: "Claude 5 h llena: vuelve 12:23" } } });
  const r = await pa(["demo", "--async", "--tipo", "codigo-acotado", TAREA], d.env, rep);
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, "claude-haiku-5-5");
  assert.equal(r.l?.esfuerzo, "medium");
  assert.equal(d.env.PA_ESPERA_HASTA, vuelve);
  assert.equal(d.env.PA_ESPERA_MOTIVO, "Claude 5 h llena: vuelve 12:23");
  assert.equal(d.env.PA_ESPERA_TIPO, undefined, "una ventana llena espera la hora");
  assert.match(r.e, /pa: Claude 5 h llena: vuelve 12:23, queda en cola: sale sola al reinicio con claude-haiku-5-5 effort medium\./);
});

test("sin `espera` (la 5 h vuelve en más de 2 h: reparto ya eligió otro) pa sigue como siempre", async () => {
  const d = sandbox();
  const rep = repartoFalso({ elegir: { modelo: "claude-sonnet-5-5", effort: "high", motivo: "Claude 5 h llena: vuelve 15:23, va con Gemini 4 Neon.", todo_lleno: false } });
  const r = await pa(["demo", "--tipo", "codigo-acotado", TAREA], d.env, rep);
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, "claude-sonnet-5-5");
  assert.equal(d.env.PA_ESPERA_HASTA, undefined);
});

test("-m claude-* con la semanal llena que vuelve en 1 h espera (75 en primer plano); con 3 días avisa como siempre", async () => {
  const d = sandbox();
  // Entre las 23 y las 24 «en 1 h» ya es mañana y la hora sale con el día adelante («dom 00:14»): por eso el `(?:\S+ )?`.
  const pronto = en(1);
  const fila = (vuelve: string, ventana = "7d") => ({ modelos: [{ id: "claude-opus-5-5", cupo_libre: 0.01, vuelve, ventanas: [{ id: "5h", libre: ventana === "5h" ? 0.01 : 0.6, vuelve: ventana === "5h" ? vuelve : en(3) }, { id: "7d", libre: ventana === "7d" ? 0.01 : 0.5, vuelve: ventana === "7d" ? vuelve : en(80) }] }] });
  const alt = { modelo: "gemini-4-neon-high", effort: "", motivo: "x" };
  const r = await pa(["demo", "-m", "claude-opus-5-5", TAREA], d.env, repartoFalso({ tabla: fila(pronto), elegir: alt }));
  assert.equal(r.rc, 75, r.e);
  assert.match(r.e, new RegExp(`pa: claude-opus-5-5: semanal llena: vuelve (?:\\S+ )?${hm(pronto)}\\. No lanzo: con --async queda en cola`));
  const lejos = await pa(["demo", "-m", "claude-opus-5-5", TAREA], d.env, repartoFalso({ tabla: fila(en(72)), elegir: alt }));
  assert.equal(lejos.rc, 0, lejos.e);
  assert.match(lejos.e, /claude-opus-5-5 no tiene cupo ahora \(vuelve .*\)\. Alternativa que sugiere reparto para codigo-acotado: -m gemini-4-neon-high/);
  // la 5 h llena que vuelve pronto espera también con -m de otro proveedor; la semanal de un modelo que no es Claude, no
  const filaG = (ventana: string) => ({ modelos: [{ ...fila(pronto, ventana).modelos[0], id: "gemini-4-neon-high" }] });
  const g5 = await pa(["demo", "-m", "gemini-4-neon-high", TAREA], d.env, repartoFalso({ tabla: filaG("5h"), elegir: alt }));
  assert.equal(g5.rc, 75, g5.e);
  assert.match(g5.e, new RegExp(`gemini-4-neon-high: 5 h llena: vuelve (?:\\S+ )?${hm(pronto)}`));
  const g7 = await pa(["demo", "-m", "gemini-4-neon-high", TAREA], d.env, repartoFalso({ tabla: filaG("7d"), elegir: alt }));
  assert.doesNotMatch(g7.e, /No lanzo: con --async queda en cola/);
});

test("-m claude-sonnet con 5 h llena que vuelve pronto y agy con cupo sustituye antes de encolar (primer plano y --async)", async () => {
  const pronto = en(1);
  const tabla = {
    modelos: [
      { id: "claude-sonnet-5-5", cupo_libre: 0.01, vuelve: pronto, ventanas: [{ id: "5h", libre: 0.01, vuelve: pronto }, { id: "7d", libre: 0.6, vuelve: en(80) }] },
    ],
  };
  const sustituirOk = { sustituir: true, a: "agy:claude-sonnet-5-5-high", motivo: "agy 85 % libre" };
  const motores = { chequearGemini: async () => "" };

  // En primer plano sustituye y corre por agy en vez de salir 75.
  const d1 = sandbox();
  const fg = await pa(["demo", "-m", "claude-sonnet-5-5", TAREA], d1.env, repartoFalso({ tabla, sustituir: sustituirOk }), { motores });
  assert.equal(fg.rc, 0, fg.e);
  assert.equal(fg.l?.modelo, "agy:claude-sonnet-5-5-high");
  assert.equal(fg.l?.motor, "agy");
  assert.equal(d1.env.PA_ESPERA_HASTA, undefined);

  // Con --async tampoco encola esperando el reinicio de Claude si sustituyó por agy.
  const d2 = sandbox();
  const bg = await pa(["demo", "--async", "-m", "claude-sonnet-5-5", TAREA], d2.env, repartoFalso({ tabla, sustituir: sustituirOk }), { motores });
  assert.equal(bg.rc, 0, bg.e);
  assert.equal(bg.l?.modelo, "agy:claude-sonnet-5-5-high");
  assert.equal(bg.l?.motor, "agy");
  assert.equal(d2.env.PA_ESPERA_HASTA, undefined);
  assert.doesNotMatch(bg.e, /queda en cola/);

  // Con --exacto o sin sustitución sigue encolando (75 en primer plano).
  const d3 = sandbox();
  const ex = await pa(["demo", "-m", "claude-sonnet-5-5", "--exacto", TAREA], d3.env, repartoFalso({ tabla, sustituir: sustituirOk }), { motores });
  assert.equal(ex.rc, 75, ex.e);

  const d4 = sandbox();
  const noSust = await pa(["demo", "-m", "claude-sonnet-5-5", TAREA], d4.env, repartoFalso({ tabla, sustituir: { sustituir: false, motivo: "agy lleno" } }), { motores });
  assert.equal(noSust.rc, 75, noSust.e);
});

test("frenoDeModelo: la ventana llena de la fila de --tabla; de varias cuentas, la que vuelve antes", () => {
  const tabla = JSON.stringify({
    modelos: [
      { id: "claude-sonnet-5-5", ventanas: [{ id: "5h", libre: 0.01, vuelve: "2026-10-26T15:00:00Z" }, { id: "7d", libre: 0.4, vuelve: "2026-10-29T00:00:00Z" }] },
      { id: "claude-sonnet-5-5", ventanas: [{ id: "5h", libre: 0.02, vuelve: "2026-10-26T13:00:00Z" }] },
      { id: "claude-haiku-5-5", ventanas: [{ id: "5h", libre: 0.5, vuelve: "2026-10-26T13:00:00Z" }] },
    ],
  });
  assert.deepEqual(frenoDeModelo(tabla, "claude-sonnet-5-5"), { ventana: "5h", vuelve: "2026-10-26T13:00:00Z" });
  assert.equal(frenoDeModelo(tabla, "claude-haiku-5-5"), null);
  assert.equal(frenoDeModelo("", "claude-haiku-5-5"), null);
});

function paHijo(env: Record<string, string> = {}): { pa: Pa; avisos: () => string } {
  let avisos = "";
  const dir = path.join(raiz, `h${n++}`);
  const pa: Pa = {
    env: { PATH: process.env.PATH, ...env },
    io: { out: () => {}, err: (t: string) => void (avisos += t) },
    plat: "linux",
    home: path.join(dir, "home"),
    state: path.join(dir, "estado"),
    lockdir: path.join(dir, "estado", "lock"),
    bin: path.join(dir, "motor", "bin"),
    plan: "pro",
    autocompact: null,
    puestos: 3,
    tope: 10,
    ramWorkerMb: 2048,
    ramReservaMb: 6144,
    ramRecienMin: 3,
  };
  return { pa, avisos: () => avisos };
}

test("el hijo de --async hace cola sin puesto hasta el reinicio (más el margen) y sigue con el mismo modelo", async () => {
  const { pa, avisos } = paHijo({ PA_ESPERA_MARGEN_S: "60", PA_ESPERA_PASO_S: "600" });
  const t0 = Date.parse("2026-10-26T11:23:00Z");
  const l = { ...llamadaDe({} as never), modelo: "claude-haiku-5-5", esfuerzo: "medium", esperaHasta: "2026-10-26T12:23:00Z", esperaMotivo: "Claude 5 h llena: vuelve 12:23" } as Llamada;
  const dir = path.join(pa.state, "demo");
  const ts = "20261026-112300-1";
  const colas: string[] = [];
  const adm = {
    escribirCola: (m: string) => {
      colas.push(m);
      writeFileSync(path.join(dir, `${ts}.cola`), m);
    },
    reiniciarCola: () => {},
  };
  let ahora = t0;
  const dormidas: number[] = [];
  const reloj = { ahora: () => ahora, dormir: async (ms: number) => void (dormidas.push(ms), (ahora += ms)) };
  assert.equal(await esperarReinicio(pa, l, adm, dir, ts, reloj), true);
  // 1 h + 60 s de margen, en pasos de 10 min
  assert.equal(ahora, Date.parse("2026-10-26T12:24:00Z"));
  assert.deepEqual(dormidas, [600_000, 600_000, 600_000, 600_000, 600_000, 600_000, 60_000]);
  assert.equal(colas[0], "Claude 5 h llena: vuelve 12:23, queda en cola");
  assert.equal(existsSync(path.join(dir, `${ts}.cola`)), false, "al volver, la cola se borra");
  assert.equal(l.modelo, "claude-haiku-5-5");
  assert.equal(l.esfuerzo, "medium");
  assert.match(avisos(), /pa: volvió la ventana \(Claude 5 h llena: vuelve 12:23\): corro con claude-haiku-5-5 effort medium\./);
  // ya pasó la hora (o no hay espera): no hace cola
  const tarde = { ...l, esperaHasta: "2026-10-26T10:00:00Z" } as Llamada;
  assert.equal(await esperarReinicio(pa, tarde, adm, dir, ts, reloj), false);
  const sin = { ...l, esperaHasta: "" } as Llamada;
  assert.equal(await esperarReinicio(pa, sin, adm, dir, ts, reloj), false);
});

const HAY = { modelos: [{ id: "codex:gpt-6.2-sol-high", cupo_libre: 0.08, vuelve: null, ventanas: [{ id: "5h", libre: 0.08, vuelve: en(4) }, { id: "7d", libre: 0.7, vuelve: en(80) }] }] };
const noEntra = (h: number) => ({ entra: false, ventana: "5h", vuelve: en(h), texto: "no entra: a Codex le queda 8 % de la ventana de 5 h y codigo-multi gasta ~15 %" });

test("-m y la tarea no entra en lo que queda: en primer plano avisa y lanza; con --async espera el reinicio", async () => {
  const d = sandbox();
  const argv = ["-m", "codex:gpt-6.2-sol-high", "--tipo", "codigo-multi", TAREA];
  const extra: Partial<Deps> = { motores: { chequearCodex: async () => "", chequearDsh: async () => "", chequearGemini: async () => "" } as never };
  const r = await pa(["demo", ...argv], d.env, repartoFalso({ tabla: HAY, entra: noEntra(4) }), extra);
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, "codex:gpt-6.2-sol-high");
  assert.match(r.e, /aviso: codex:gpt-6\.2-sol-high: no entra: a Codex le queda 8 %.*Lo lanzo igual porque lo pediste con -m.*Con --async queda en cola/);
  assert.equal(d.env.PA_ESPERA_HASTA, undefined);

  const f = noEntra(4);
  const a = await pa(["demo", "--async", ...argv], d.env, repartoFalso({ tabla: HAY, entra: f }), extra);
  assert.equal(a.rc, 0, a.e);
  assert.equal(a.l?.modelo, "codex:gpt-6.2-sol-high");
  assert.equal(d.env.PA_ESPERA_HASTA, f.vuelve);
  assert.equal(d.env.PA_ESPERA_TIPO, "codigo-multi", "el hijo vuelve a preguntar si entra");
  assert.match(a.e, /no entra: a Codex le queda 8 %.*queda en cola: sale sola al reinicio/);
});

test("-m con --async: si la ventana vuelve en días no espera, avisa; si entra o no se sabe, no dice nada", async () => {
  const argv = ["demo", "--async", "-m", "claude-sonnet-5-5", "--tipo", "codigo-multi", TAREA];
  const lejos = sandbox();
  const r = await pa(argv, lejos.env, repartoFalso({ tabla: { modelos: [] }, entra: noEntra(72) }));
  assert.equal(r.rc, 0, r.e);
  assert.equal(lejos.env.PA_ESPERA_HASTA, undefined);
  assert.match(r.e, /aviso: claude-sonnet-5-5: no entra/);
  assert.doesNotMatch(r.e, /Con --async queda en cola/);
  for (const entra of [{ entra: true, ventana: "", vuelve: "", texto: "entra" }, null]) {
    const x = await pa(argv, sandbox().env, repartoFalso({ tabla: { modelos: [] }, entra }));
    assert.equal(x.rc, 0, x.e);
    assert.doesNotMatch(x.e, /entra/);
  }
});

test("en cola porque no entraba: entra pero la ventana quedó llena, o reparto no contesta, sigue esperando; con lugar sale", async () => {
  const { pa, avisos } = paHijo({ PA_ESPERA_PASO_S: "60" });
  const t0 = Date.parse("2026-10-26T11:23:00Z");
  const vuelve = "2026-10-26T15:23:00Z";
  const l = { ...llamadaDe({} as never), modelo: "claude-opus-5-5", cuenta: "claude-2", esperaHasta: vuelve, esperaMotivo: "claude-opus-5-5: no entra: viejo", esperaTipo: "debug" } as Llamada;
  const colas: string[] = [];
  const adm = { escribirCola: (m: string) => void colas.push(m), reiniciarCola: () => {} };
  let ahora = t0;
  const reloj = { ahora: () => ahora, dormir: async (ms: number) => void (ahora += ms) };
  const fila = (libre: number) => JSON.stringify({ modelos: [{ id: "claude-opus-5-5", cupo_libre: libre, vuelve, ventanas: [{ id: "7d", libre, vuelve }] }] });
  const si = { entra: true, ventana: "", vuelve: "", texto: "" };
  const entra = [null, { entra: false, ventana: "7d", vuelve, texto: "no entra: nuevo" }, si, si, si];
  const tablas = [fila(0.02), "", fila(0.2)];
  const pedidos: unknown[] = [];
  const rep = { entra: async (m: string, o: object) => (pedidos.push([m, o]), entra.shift() ?? null), tabla: async () => tablas.shift() ?? "" };
  assert.equal(await esperarReinicio(pa, l, adm, path.join(pa.state, "demo"), "t", reloj, rep), true);
  assert.deepEqual(pedidos[0], ["claude-opus-5-5", { tipo: "debug", cuenta: "claude-2" }]);
  assert.equal(ahora - t0, 5 * 60_000, "una consulta por vuelta y sale en la quinta");
  assert.deepEqual(colas.slice(0, 3), ["claude-opus-5-5: no entra: viejo, queda en cola", "claude-opus-5-5: no entra: viejo, queda en cola", "claude-opus-5-5: no entra: nuevo, queda en cola"]);
  assert.match(colas[3]!, /claude-opus-5-5: semanal llena: vuelve .*, queda en cola/);
  assert.equal(colas[4], colas[3], "sin la tabla no se sabe: vale lo último");
  assert.match(avisos(), /ya hay lugar en el cupo/);
});

test("la ventana de Claude volvió antes (un reset): con una lectura nueva le pregunta a reparto y sale; sin ella no lo molesta", async () => {
  const estado = path.join(raiz, "antes");
  const dir = path.join(estado, "demo");
  mkdirSync(dir, { recursive: true });
  const t0 = Date.parse("2026-10-26T11:23:00Z");
  let ahora = t0;
  let tablas = 0;
  const pa = { env: {}, io: { out: () => {}, err: () => {} }, state: estado, home: estado } as unknown as Pa;
  const l = { ...llamadaDe({} as never), modelo: "claude-opus-5-6", esperaHasta: new Date(t0 + 4 * 3600_000).toISOString(), esperaMotivo: "Claude 5 h llena" } as Llamada;
  const reloj = { ahora: () => ahora, dormir: async (ms: number) => {
    ahora += ms;
    const ts = ahora / 1000;
    if (ahora === t0 + 10 * 60_000) writeFileSync(path.join(estado, "uso.json"), JSON.stringify({ version: 1, five_hour: { pct: 0, resets_at: null, ts }, seven_day: { pct: 30, resets_at: ts + 86_400, ts } }));
  } };
  const rep = { tabla: async () => (tablas++, JSON.stringify({ modelos: [{ id: "claude-opus-5-6", cupo_libre: 0.7, vuelve: null, ventanas: [{ id: "5h", libre: 1, vuelve: null }] }] })) };
  assert.equal(await esperarReinicio(pa, l, { escribirCola: () => {}, reiniciarCola: () => {} }, dir, "t", reloj, rep), true);
  assert.deepEqual([(ahora - t0) / 60_000, tablas], [10, 1]);
});
