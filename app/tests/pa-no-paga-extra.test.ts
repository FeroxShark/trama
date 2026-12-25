// Que un trabajo de `pa` no gaste por fuera de la suscripción ni pare a los demás por un límite ajeno (2026-12-25):
// al 100 % del uso guardado se detiene el worker de Claude, con Claude lleno no se lanza, y el límite propio de una familia
// (Fable) frena sólo a esa familia. Claude y reparto son de mentira: no se llama a ningún modelo.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { main } from "../electron/cli/pa/cli.ts";
import type { Env, Pa } from "../electron/cli/pa/entorno.ts";
import { lanzarClaude, type Corrida, type Lanzamiento } from "../electron/cli/pa/lanzar.ts";
import type { Llamada } from "../electron/cli/pa/politica.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";

const raiz = realpathSync(mkdtempSync(path.join(os.tmpdir(), "no-paga-extra-")));
after(() => rmSync(raiz, { recursive: true, force: true }));
let n = 0;
const ahoraS = () => Math.floor(Date.now() / 1000);

type V = { pct: number; en?: number; hace?: number };
/** El `uso.json` que guarda Trama: `en` = segundos hasta el reinicio, `hace` = hace cuánto se vio. */
function usar(estado: string, o: { h5?: V; sem?: V; fable?: V }) {
  const v = (x: V) => ({ pct: x.pct, resets_at: ahoraS() + (x.en ?? 3600), ts: ahoraS() - (x.hace ?? 0) });
  mkdirSync(estado, { recursive: true });
  writeFileSync(path.join(estado, "uso.json"), JSON.stringify({
    version: 1, five_hour: o.h5 ? v(o.h5) : null, seven_day: o.sem ? v(o.sem) : null, ...(o.fable ? { por_modelo: [{ modelo: "Fable", ...v(o.fable) }] } : {}),
  }));
}

// ------------------------------------------------------------------------------------------------ el worker que ya corre

/** Lanza una corrida cuyo «claude» es un proceso que dura `duraMs` y termina bien; `alCorrer` escribe el uso mientras corre. */
async function correr(o: { duraMs: number; alCorrer: (estado: string) => void; modelo?: string; salida?: object; rcFin?: number }) {
  const base = path.join(raiz, `w${n++}`);
  const proy = path.join(base, "proy");
  mkdirSync(proy, { recursive: true });
  const estado = path.join(base, "estado");
  let avisos = "";
  const pa = {
    env: { PATH: process.env.PATH, HOME: base, PA_USO_MIRAR_S: "0.02", TRAMA_MODELOS: path.join(base, "no") },
    io: { out: () => {}, err: (t: string) => void (avisos += t) }, plat: "linux", home: base, state: estado, lockdir: path.join(estado, "lock"), bin: base,
    plan: "pro", autocompact: null, puestos: 3, tope: 10, ramWorkerMb: 1, ramReservaMb: 1, ramRecienMin: 3,
  } as unknown as Pa;
  const c = {
    proyecto: "demo", slug: "demo", ts: "20261225-000000-1", ruta: proy, rutaTrabajo: proy, rama: "", base: "", origen: "", puesto: "aca", leer: false, usaWorktree: false, tengoLock: true,
    modelo: o.modelo ?? "claude-sonnet-5-5", esfuerzo: "high", cuenta: "claude", tarea: "x", tareaJefe: "x", lanzo: "jefe", sid: "00000000-0000-4000-8000-000000000001",
    resume: false, conMcp: false, maxTurns: "", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: false,
  } as Corrida;
  let senal: NodeJS.Signals | null = null;
  let detenidaPorUso = false;
  const rc = await lanzarClaude(pa, c, {
    senalesProceso: false,
    graciaProcesosMs: 0,
    ganchos: { relanzarPorCupo: async (l: Lanzamiento) => ((detenidaPorUso = Boolean(l.topeUso)), false) },
    ejecutar: (l, { alArrancar }) => new Promise((listo) => {
      // espera-justificada: el claude de mentira tiene que durar lo suyo; si `pa` no lo detiene, termina solo y bien
      const h = spawn(process.execPath, ["-e", `setTimeout(() => {}, ${o.duraMs})`], { stdio: "ignore" });
      h.on("exit", (code, sig) => {
        senal = sig;
        if (!sig) writeFileSync(l.out, JSON.stringify(o.salida ?? { type: "result", is_error: false, result: "RESULTADO: listo" }));
        listo(sig ? 143 : (o.rcFin ?? code ?? 0));
      });
      alArrancar(h.pid!);
      o.alCorrer(estado);
    }),
  });
  return { rc, avisos, estado, senal: () => senal, detenidaPorUso, limite: path.join(estado, "limite.hasta") };
}

for (const [nombre, uso, modelo] of [
  ["la ventana de 5 h", { h5: { pct: 100 } }, "claude-sonnet-5-5"],
  ["la semanal", { h5: { pct: 10 }, sem: { pct: 100.4 } }, "claude-sonnet-5-5"],
] as const) {
  test(`un worker de Claude en curso se detiene cuando ${nombre} llega al 100 %`, async () => {
    const t = await correr({ duraMs: 8000, modelo, alCorrer: (e) => usar(e, uso) });
    assert.equal(t.senal(), "SIGTERM", t.avisos);
    assert.equal(t.detenidaPorUso, true, "sigue por el camino del corte por cupo");
    assert.equal(t.rc, 76, t.avisos);
    assert.match(t.avisos, /100 %/);
    assert.ok(existsSync(t.limite));
  });
}

for (const [nombre, uso] of [
  ["la lectura es vieja", { h5: { pct: 100, hace: 3600 } }],
  ["la ventana de esa lectura ya se reinició", { h5: { pct: 100, en: -5 } }],
  ["queda lugar", { h5: { pct: 99 }, sem: { pct: 50 } }],
  ["lo lleno es el límite de otra familia", { h5: { pct: 10 }, fable: { pct: 100 } }],
] as const) {
  test(`no se detiene nada si ${nombre}`, async () => {
    const t = await correr({ duraMs: 400, alCorrer: (e) => usar(e, uso) });
    assert.equal(t.senal(), null);
    assert.equal(t.rc, 0, t.avisos);
  });
}

test("el corte por el límite de Fable al terminar no anota el de la cuenta: sólo el de la familia", async () => {
  const t = await correr({ duraMs: 1, modelo: "claude-fable-5-2", rcFin: 1, alCorrer: () => {}, salida: { type: "result", is_error: true, result: "You've hit your Fable limit · resets 8am" } });
  assert.equal(t.rc, 76, t.avisos);
  assert.equal(existsSync(t.limite), false);
  assert.ok(existsSync(path.join(t.estado, "limite-familia.fable.claude")));
});

// ------------------------------------------------------------------------------------------------ lanzar

function proyecto(): { env: Env; estado: string } {
  const base = path.join(raiz, `s${n++}`);
  const home = path.join(base, "home");
  const proy = path.join(base, "demo");
  const estado = path.join(base, "estado");
  mkdirSync(path.join(home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proy, { recursive: true });
  spawnSync("git", ["-C", proy, "init", "-q", "-b", "main"]);
  const reg = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: proy }] }));
  const env: Env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|REPARTO_|CLAUDE|HILOS_)/.test(k)) env[k] = v;
  Object.assign(env, { HOME: home, USER: "u", XDG_CONFIG_HOME: path.join(home, ".config"), PA_STATE: estado, PROYECTOS_REGISTRY: reg, TRAMA_MODELOS: path.join(home, "no-hay.json"), PA_TIPO: "codigo-acotado", PA_JEFE: "", PA_JEFE_ID: "" });
  return { env, estado };
}

function reparto(o: { elegir?: object[]; tabla?: object }): Reparto & { pedidos: string[] } {
  const pedidos: string[] = [];
  let k = 0;
  return {
    pedidos,
    ruta: "/falso/reparto",
    ejecutable: () => true,
    enfriado: async () => null,
    elegir: async (_t: string, x?: { noDisponible?: string[] }) => {
      pedidos.push((x?.noDisponible ?? []).join(","));
      const r = o.elegir?.[Math.min(k++, o.elegir.length - 1)];
      return r ? { rc: 0, salida: JSON.stringify(r) } : { rc: 1, salida: "" };
    },
    tabla: async () => (o.tabla ? JSON.stringify(o.tabla) : ""),
    cuentaPara: async () => "",
    plan: () => 0,
  };
}

async function pa(argv: string[], env: Env, rep: Reparto) {
  let e = "";
  let l: Llamada | null = null;
  const rc = await main(argv, env, { out: () => {}, err: (t: string) => void (e += t) }, { reparto: () => rep, proyecto: { lanzar: (x: Llamada) => ((l = x), 0) } });
  return { rc, e, l: l as Llamada | null };
}

const TAREA = "Listo cuando: x. Cómo verificar: y";
const LLENO = { modelo: "claude-haiku-5-5", effort: "medium", motivo: "todo lleno", todo_lleno: true };

test("todo lleno y Claude al 100 %: aunque sin_cupo diga «otro», en primer plano no lanza (76)", async () => {
  const d = proyecto();
  usar(d.estado, { h5: { pct: 100 } });
  const r = await pa(["demo", "--tipo", "codigo-acotado", TAREA], d.env, reparto({ elegir: [LLENO] }));
  assert.equal(r.rc, 76, r.e);
  assert.equal(r.l, null);
});

test("y con --async queda en cola hasta que la ventana se renueve", async () => {
  const d = proyecto();
  usar(d.estado, { h5: { pct: 100, en: 1800 } });
  const r = await pa(["demo", "--async", "--tipo", "codigo-acotado", TAREA], d.env, reparto({ elegir: [LLENO] }));
  assert.equal(r.rc, 0, r.e);
  assert.ok(Math.abs(Date.parse(d.env.PA_ESPERA_HASTA ?? "") / 1000 - (ahoraS() + 1800)) < 60, `${d.env.PA_ESPERA_HASTA}`);
});

test("-m claude-* con la semanal al 100 % que vuelve en 3 días: 76, también con --async", async () => {
  const fila = { modelos: [{ id: "claude-opus-5-5", cupo_libre: 0, vuelve: new Date(Date.now() + 72 * 3600_000).toISOString(), ventanas: [] }] };
  for (const extra of [[], ["--async"]]) {
    const d = proyecto();
    usar(d.estado, { h5: { pct: 10 }, sem: { pct: 100, en: 72 * 3600 } });
    const r = await pa(["demo", ...extra, "-m", "claude-opus-5-5", TAREA], d.env, reparto({ tabla: fila }));
    assert.equal(r.rc, 76, r.e);
  }
});

test("Claude con lugar, o con una lectura que ya se reinició: se lanza como siempre", async () => {
  for (const h5 of [{ pct: 99 }, { pct: 100, en: -5 }]) {
    const d = proyecto();
    usar(d.estado, { h5 });
    const r = await pa(["demo", "-m", "claude-opus-5-5", TAREA], d.env, reparto({}));
    assert.equal(r.rc, 0, r.e);
  }
});

test("con Fable cortado, Sonnet y Opus siguen y Fable no; reparto pide otro si eligió Fable", async () => {
  const d = proyecto();
  mkdirSync(d.estado, { recursive: true });
  writeFileSync(path.join(d.estado, "limite-familia.fable.claude"), String(ahoraS() + 72 * 3600));
  assert.equal((await pa(["demo", "-m", "claude-sonnet-5-5", TAREA], d.env, reparto({}))).rc, 0);
  const f = await pa(["demo", "-m", "claude-fable-5-2", TAREA], d.env, reparto({}));
  assert.equal(f.rc, 76, f.e);
  const rep = reparto({ elegir: [{ modelo: "claude-fable-5-2", effort: "high", motivo: "m" }, { modelo: "claude-opus-5-5", effort: "high", motivo: "m" }] });
  const r = await pa(["demo", "--tipo", "codigo-acotado", TAREA], d.env, rep);
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, "claude-opus-5-5");
  assert.match(rep.pedidos[1] ?? "", /claude-fable/);
});
