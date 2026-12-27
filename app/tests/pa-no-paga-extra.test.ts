// Que un trabajo de `pa` no gaste por fuera de la suscripción ni pare a los demás por un límite ajeno (2026-12-25):
// al 100 % del uso guardado se detiene el worker de Claude, con Claude lleno no se lanza, y el límite propio de una familia
// (Fable) frena sólo a esa familia. Claude y reparto son de mentira: no se llama a ningún modelo.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test as testTodos } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { main } from "../electron/cli/pa/cli.ts";
import type { Env, Pa } from "../electron/cli/pa/entorno.ts";
import { lanzarClaude, usoNecesitaRefresco, type Corrida, type Lanzamiento, type OpcionesUso } from "../electron/cli/pa/lanzar.ts";
import type { Llamada } from "../electron/cli/pa/politica.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("no-paga-extra-"));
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
async function correr(o: {
  duraMs: number;
  alCorrer: (estado: string) => void;
  modelo?: string;
  salida?: object;
  rcFin?: number;
  claude?: string;
  script?: string;
  esperarListo?: boolean;
  uso?: OpcionesUso;
}) {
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
    ...(o.claude ? { claude: o.claude } : {}),
    ...(o.uso ? { uso: o.uso } : {}),
    ganchos: { relanzarPorCupo: async (l: Lanzamiento) => ((detenidaPorUso = Boolean(l.topeUso)), false) },
    ejecutar: (l, { alArrancar }) => new Promise((listo) => {
      // espera-justificada: el claude de mentira tiene que durar lo suyo; si `pa` no lo detiene, termina solo y bien
      const h = spawn(process.execPath, ["-e", o.script ?? `setTimeout(() => {}, ${o.duraMs})`], {
        stdio: o.esperarListo ? ["ignore", "pipe", "ignore"] : "ignore",
        windowsHide: true,
      });
      h.on("exit", (code, sig) => {
        senal = sig;
        if (!sig) writeFileSync(l.out, JSON.stringify(o.salida ?? { type: "result", is_error: false, result: "RESULTADO: listo" }));
        listo(sig ? 143 : (o.rcFin ?? code ?? 0));
      });
      alArrancar(h.pid!);
      if (o.esperarListo && h.stdout) {
        let visto = false;
        let buf = "";
        h.stdout.setEncoding("utf8").on("data", (d: string) => {
          buf += d;
          if (!visto && buf.includes("LISTO\n")) {
            visto = true;
            o.alCorrer(estado);
          }
        });
      } else {
        o.alCorrer(estado);
      }
    }),
  });
  return { rc, avisos, estado, base, senal: () => senal, detenidaPorUso, limite: path.join(estado, "limite.hasta") };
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

test("si el worker ignora SIGTERM al llegar al 100 %, escala y mata su árbol con SIGKILL sin tocar procesos ajenos", async () => {
  const dir = path.join(raiz, `terco-${n++}`);
  mkdirSync(dir, { recursive: true });
  const archivoHijo = path.join(dir, "nieto.pid");
  // espera-justificada: proceso ajeno que sigue vivo hasta el cleanup del test para comprobar que pa no lo toca
  const ajeno = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore", windowsHide: true });
  try {
    // Tanto el padre como el nieto ignoran SIGTERM y recién avisan LISTO cuando ambos tienen el handler puesto.
    const script = [
      `const { spawn } = require("node:child_process");`,
      `const { writeFileSync } = require("node:fs");`,
      `process.on("SIGTERM", () => {});`,
      // espera-justificada: tope de vida del nieto de mentira por si el test fallara antes del SIGKILL
      `const h = spawn(process.execPath, ["-e", 'process.on("SIGTERM", () => {}); process.stdout.write("H"); setTimeout(() => {}, 15000);'], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });`,
      `writeFileSync(${JSON.stringify(archivoHijo)}, String(h.pid));`,
      `h.stdout.once("data", () => process.stdout.write("LISTO\\n"));`,
      // espera-justificada: tope de vida del worker de mentira por si el test fallara antes del SIGKILL
      `setTimeout(() => { try { h.kill("SIGKILL"); } catch {} }, 10000);`,
    ].join("\n");
    const t = await correr({
      duraMs: 10000,
      script,
      esperarListo: true,
      uso: { graciaTermMs: 40, graciaKillMs: 40 },
      alCorrer: (e) => usar(e, { h5: { pct: 100 } }),
    });
    assert.equal(t.senal(), "SIGKILL", t.avisos);
    assert.equal(t.rc, 76, t.avisos);
    assert.match(t.avisos, /SIGKILL/);
    const nieto = Number(readFileSync(archivoHijo, "utf8"));
    await esperarHasta(() => {
      try {
        process.kill(nieto, 0);
        return false;
      } catch {
        return true;
      }
    }, { topeMs: 2000, etiqueta: "el nieto debe morir con SIGKILL" });
    // Un proceso ajeno (no descendiente del worker) sigue intacto
    assert.doesNotThrow(() => process.kill(ajeno.pid!, 0));
  } finally {
    try { ajeno.kill("SIGKILL"); } catch { /* ya salió */ }
  }
});

/** Escribe un `claude.mjs` falso que contesta `get_usage` con `respuesta` (o con error si `respuesta` es `"error"`). */
function claudeUsoFalso(dir: string, respuesta: { pct: number; enS?: number } | "error"): string {
  mkdirSync(dir, { recursive: true });
  const archivo = path.join(dir, "claude.mjs");
  const resets = new Date(Date.now() + (typeof respuesta === "object" ? (respuesta.enS ?? 3600) : 3600) * 1000).toISOString();
  const cuerpo = respuesta === "error"
    ? `{ type: "control_response", response: { subtype: "error", request_id: o.request_id, error: "sin red" } }`
    : `{ type: "control_response", response: { subtype: "success", request_id: o.request_id, response: { rate_limits: { five_hour: { utilization: ${respuesta.pct}, resets_at: ${JSON.stringify(resets)} } } } } }`;
  writeFileSync(
    archivo,
    [
      `import readline from "node:readline";`,
      `const rl = readline.createInterface({ input: process.stdin });`,
      `rl.on("line", (l) => {`,
      `  const o = JSON.parse(l);`,
      `  if (o.request?.subtype === "initialize") process.stdout.write(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: o.request_id, response: {} } }) + "\\n");`,
      `  if (o.request?.subtype === "get_usage") {`,
      `    process.stdout.write(JSON.stringify(${cuerpo}) + "\\n");`,
      `    process.exit(0);`,
      `  }`,
      `});`,
    ].join("\n"),
  );
  return archivo;
}

test("con lectura vieja pide una lectura fresca por get_usage: corta si confirma 100 %, no corta si bajó o si falla", async () => {
  // 1) Lectura vieja (100 %) + fresca confirma 100 % → detiene y guarda la lectura nueva
  const c100 = claudeUsoFalso(path.join(raiz, `fresco-100-${n++}`), { pct: 100 });
  const t1 = await correr({ duraMs: 6000, claude: c100, alCorrer: (e) => usar(e, { h5: { pct: 100, hace: 3600 } }) });
  assert.equal(t1.senal(), "SIGTERM", t1.avisos);
  assert.equal(t1.rc, 76, t1.avisos);
  assert.equal(t1.detenidaPorUso, true);
  const guardado = JSON.parse(readFileSync(path.join(t1.estado, "uso.json"), "utf8")) as { five_hour?: { pct: number; ts: number } };
  assert.equal(guardado.five_hour?.pct, 100);
  assert.ok(ahoraS() - (guardado.five_hour?.ts ?? 0) < 30);

  // 2) Lectura vieja (100 %, p. ej. antes de un reset) + fresca dice 20 % → NO corta y actualiza uso.json
  const c20 = claudeUsoFalso(path.join(raiz, `fresco-20-${n++}`), { pct: 20 });
  const t2 = await correr({ duraMs: 300, claude: c20, alCorrer: (e) => usar(e, { h5: { pct: 100, hace: 3600 } }) });
  assert.equal(t2.senal(), null, t2.avisos);
  assert.equal(t2.rc, 0, t2.avisos);
  const guardado2 = JSON.parse(readFileSync(path.join(t2.estado, "uso.json"), "utf8")) as { five_hour?: { pct: number; oficial?: boolean } };
  assert.equal(guardado2.five_hour?.pct, 20);
  assert.equal(guardado2.five_hour?.oficial, true);

  // 3) Lectura vieja (80 %) + fresca dice 100 % → detecta el 100 % y corta
  const t3 = await correr({ duraMs: 6000, claude: c100, alCorrer: (e) => usar(e, { h5: { pct: 80, hace: 3600 } }) });
  assert.equal(t3.senal(), "SIGTERM", t3.avisos);
  assert.equal(t3.rc, 76, t3.avisos);

  // 4) Lectura vieja (100 %) + get_usage devuelve error → NO corta a ciegas
  const cErr = claudeUsoFalso(path.join(raiz, `fresco-err-${n++}`), "error");
  const t4 = await correr({ duraMs: 300, claude: cErr, alCorrer: (e) => usar(e, { h5: { pct: 100, hace: 3600 } }) });
  assert.equal(t4.senal(), null, t4.avisos);
  assert.equal(t4.rc, 0, t4.avisos);
});

// ------------------------------------------------------------------------------------------------ pruebas puras (Linux y Windows, sin reloj real)

/** Corre `lanzarClaude` con proceso y temporizadores simulados (para escalada, PID reciclado, Windows y lectura vieja). */
async function simularUso(o: {
  plat: "linux" | "win32";
  pid?: number;
  usoInicial?: { h5?: V; sem?: V; fable?: V };
  uso: OpcionesUso;
  /** Estado de `pa` compartido entre dos workers (default: uno propio). */
  estado?: string;
  pasos: (ctx: { estado: string; salir: (rc: number) => void }) => Promise<void> | void;
}) {
  const base = path.join(raiz, `sim-${n++}`);
  const proy = path.join(base, "proy");
  const estado = o.estado ?? path.join(base, "estado");
  mkdirSync(proy, { recursive: true });
  mkdirSync(estado, { recursive: true });
  if (o.usoInicial) usar(estado, o.usoInicial);
  let avisos = "";
  const pa = {
    env: { PATH: process.env.PATH, HOME: base, TRAMA_MODELOS: path.join(base, "no") },
    io: { out: () => {}, err: (t: string) => void (avisos += t) }, plat: o.plat, home: base, state: estado, lockdir: path.join(estado, "lock"), bin: base,
    plan: "pro", autocompact: null, puestos: 3, tope: 10, ramWorkerMb: 1, ramReservaMb: 1, ramRecienMin: 3,
  } as unknown as Pa;
  const c = {
    proyecto: "demo", slug: "demo", ts: "20261225-000000-1", ruta: proy, rutaTrabajo: proy, rama: "", base: "", origen: "", puesto: "aca", leer: false, usaWorktree: false, tengoLock: true,
    modelo: "claude-sonnet-5-5", esfuerzo: "high", cuenta: "claude", tarea: "x", tareaJefe: "x", lanzo: "jefe", sid: "00000000-0000-4000-8000-000000000001",
    resume: false, conMcp: false, maxTurns: "", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: false,
  } as Corrida;
  const rc = await lanzarClaude(pa, c, {
    senalesProceso: false,
    graciaProcesosMs: 0,
    uso: o.uso,
    ganchos: { relanzarPorCupo: async () => false },
    ejecutar: (l, { alArrancar }) => new Promise((listo) => {
      alArrancar(o.pid ?? 42000);
      const salir = (codigo: number) => {
        if (codigo === 0) writeFileSync(l.out, JSON.stringify({ type: "result", is_error: false, result: "RESULTADO: listo" }));
        listo(codigo);
      };
      void Promise.resolve(o.pasos({ estado, salir }));
    }),
  });
  return { rc, avisos, estado };
}

testTodos("usoNecesitaRefresco distingue lectura fresca de ausente o vieja", () => {
  const t = 1_700_000_000;
  assert.equal(usoNecesitaRefresco(null, "claude-sonnet-5-5", t), true);
  assert.equal(usoNecesitaRefresco({ five_hour: { pct: 50, resets_at: t + 3600, ts: t - 60 }, seven_day: null }, "claude-sonnet-5-5", t), false);
  assert.equal(usoNecesitaRefresco({ five_hour: { pct: 50, resets_at: t + 3600, ts: t - 601 }, seven_day: null }, "claude-sonnet-5-5", t), true);
  assert.equal(usoNecesitaRefresco({ five_hour: { pct: 10, resets_at: t + 3600, ts: t - 5 }, seven_day: { pct: 90, resets_at: t + 3600, ts: t - 700 } }, "claude-sonnet-5-5", t), true);
});

test("escalada en Linux: SIGTERM → segundo SIGTERM+SIGCONT al árbol → SIGKILL al árbol (hijos primero, nunca ajenos ni PIDs reciclados)", async (tc) => {
  tc.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const senales: [number, NodeJS.Signals][] = [];
  const inicios = new Map<number, string>([[42000, "t-raiz"], [42001, "t-hijo"], [42002, "t-nieto"]]);
  let arbolActual = [42000, 42001, 42002];
  const r = await simularUso({
    plat: "linux",
    pid: 42000,
    usoInicial: { h5: { pct: 100 } },
    uso: {
      mirarMs: 1000,
      graciaTermMs: 5000,
      graciaKillMs: 5000,
      inicioDe: (p) => inicios.get(p),
      vivo: (p, ini) => ini !== undefined && inicios.get(p) === ini,
      arbol: () => arbolActual,
      senal: (p, s) => void senales.push([p, s]),
    },
    pasos: ({ salir }) => {
      // Primer tick: SIGTERM sólo a la raíz
      tc.mock.timers.tick(1000);
      assert.deepEqual(senales, [[42000, "SIGTERM"]]);
      // A los 5 s: segundo corte (SIGTERM + SIGCONT) al árbol, descendientes primero
      tc.mock.timers.tick(5000);
      assert.deepEqual(senales.slice(1), [
        [42002, "SIGTERM"], [42002, "SIGCONT"],
        [42001, "SIGTERM"], [42001, "SIGCONT"],
        [42000, "SIGTERM"], [42000, "SIGCONT"],
      ]);
      // Entre el segundo corte y SIGKILL: 42002 muere y su PID se recicla (otro starttime!), y nace 42003
      inicios.set(42002, "t-ajeno-reciclado");
      inicios.set(42003, "t-nuevo");
      arbolActual = [42000, 42001, 42003];
      tc.mock.timers.tick(5000);
      assert.deepEqual(senales.slice(7), [
        [42003, "SIGKILL"],
        [42001, "SIGKILL"],
        [42000, "SIGKILL"],
      ]);
      salir(137);
    },
  });
  assert.equal(r.rc, 76, r.avisos);
  assert.match(r.avisos, /SIGKILL/);
});

test("PID reciclado en la raíz (Linux): si el proceso cambió de starttime antes de escalar, no manda SIGKILL", async (tc) => {
  tc.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const senales: [number, NodeJS.Signals][] = [];
  let startRaiz = "t-original";
  const r = await simularUso({
    plat: "linux",
    pid: 43000,
    usoInicial: { h5: { pct: 100 } },
    uso: {
      mirarMs: 1000,
      graciaTermMs: 5000,
      graciaKillMs: 5000,
      inicioDe: (p) => (p === 43000 ? startRaiz : undefined),
      vivo: (p, ini) => p === 43000 && ini === startRaiz,
      arbol: () => [43000],
      senal: (p, s) => void senales.push([p, s]),
    },
    pasos: ({ salir }) => {
      tc.mock.timers.tick(1000);
      assert.deepEqual(senales, [[43000, "SIGTERM"]]);
      // El worker salió y el SO reusó el PID 43000 para otro programa
      startRaiz = "t-otro-programa";
      tc.mock.timers.tick(15000);
      assert.deepEqual(senales, [[43000, "SIGTERM"]], "nunca debe mandar otro TERM ni SIGKILL al PID reciclado");
      salir(143);
    },
  });
  assert.equal(r.rc, 76, r.avisos);
  assert.doesNotMatch(r.avisos, /SIGKILL/);
});

testTodos("Windows: corta el árbol por matarArbol (taskkill /T /F) y frena si el PID se recicló", async (tc) => {
  tc.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const llamadas: [number, NodeJS.Signals][] = [];
  let startWin = "133800000000000000";
  const r = await simularUso({
    plat: "win32",
    pid: 51000,
    usoInicial: { h5: { pct: 100 } },
    uso: {
      mirarMs: 1000,
      graciaTermMs: 5000,
      graciaKillMs: 5000,
      inicioDe: () => startWin,
      vivo: (p, ini) => p === 51000 && ini === startWin,
      matarArbol: (p, s) => void llamadas.push([p, s]),
    },
    pasos: ({ salir }) => {
      tc.mock.timers.tick(1000);
      assert.deepEqual(llamadas, [[51000, "SIGTERM"]]);
      tc.mock.timers.tick(5000);
      assert.deepEqual(llamadas, [[51000, "SIGTERM"], [51000, "SIGKILL"]]);
      // Si el PID se recicla antes del último reintento, no vuelve a llamar a taskkill
      startWin = "133800000099999999";
      tc.mock.timers.tick(5000);
      assert.deepEqual(llamadas, [[51000, "SIGTERM"], [51000, "SIGKILL"]]);
      salir(137);
    },
  });
  assert.equal(r.rc, 76, r.avisos);
});

testTodos("con lectura ausente o vieja sin respuesta, no corta y respeta la pausa entre reintentos", async (tc) => {
  tc.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  let pedidos = 0;
  let reloj = ahoraS();
  const senales: [number, NodeJS.Signals][] = [];
  const r = await simularUso({
    plat: process.platform === "win32" ? "win32" : "linux",
    pid: 44000,
    uso: {
      mirarMs: 1000,
      reintentoUsoS: 120,
      ahoraS: () => reloj,
      inicioDe: () => "t-44000",
      vivo: () => true,
      senal: (p, s) => void senales.push([p, s]),
      matarArbol: (p, s) => void senales.push([p, s]),
      pedir: async () => {
        pedidos++;
        return null;
      },
    },
    pasos: async ({ salir }) => {
      tc.mock.timers.tick(1000);
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(pedidos, 1);
      // 30 s después todavía está en pausa: no spamea get_usage
      reloj += 30;
      tc.mock.timers.tick(1000);
      await Promise.resolve();
      assert.equal(pedidos, 1);
      // Pasados 120 s vuelve a intentar
      reloj += 100;
      tc.mock.timers.tick(1000);
      await Promise.resolve();
      assert.equal(pedidos, 2);
      assert.deepEqual(senales, []);
      salir(0);
    },
  });
  assert.equal(r.rc, 0, r.avisos);
});

test("en Linux sin starttime del proceso no manda SIGKILL a ciegas, y con lectura fresca bajo el 100 % no pide otra", async (tc) => {
  tc.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const senales: [number, NodeJS.Signals][] = [];
  const r1 = await simularUso({
    plat: "linux",
    pid: 45000,
    usoInicial: { h5: { pct: 100 } },
    uso: {
      mirarMs: 1000,
      graciaTermMs: 5000,
      graciaKillMs: 5000,
      inicioDe: () => undefined,
      arbol: () => [45000],
      senal: (p, s) => void senales.push([p, s]),
    },
    pasos: ({ salir }) => {
      tc.mock.timers.tick(15000);
      assert.deepEqual(senales, []);
      salir(0);
    },
  });
  assert.equal(r1.rc, 0, r1.avisos);

  let pedidos = 0;
  const r2 = await simularUso({
    plat: "linux",
    pid: 45001,
    usoInicial: { h5: { pct: 40 }, sem: { pct: 30 } },
    uso: {
      mirarMs: 1000,
      inicioDe: () => "t-45001",
      vivo: () => true,
      pedir: async () => {
        pedidos++;
        return null;
      },
    },
    pasos: async ({ salir }) => {
      tc.mock.timers.tick(5000);
      await Promise.resolve();
      assert.equal(pedidos, 0);
      salir(0);
    },
  });
  assert.equal(r2.rc, 0, r2.avisos);
});

/** Deja correr el disco hasta que se cumpla (con `mock.timers` no sirve esperar por reloj). */
async function girar(cond: () => boolean) {
  const tope = Date.now() + 10_000;
  while (!cond() && Date.now() < tope) await new Promise((r) => setImmediate(r));
  assert.ok(cond(), "no se cumplió");
}

const lectura = (pct: number, ts: number) => ({ five_hour: { pct, resets_at: ts + 3600, ts, oficial: true }, seven_day: null });
const usoGuardado = (estado: string) => (JSON.parse(readFileSync(path.join(estado, "uso.json"), "utf8")) as { five_hour: { ts: number } }).five_hour.ts;
const plat = process.platform === "win32" ? "win32" as const : "linux" as const;
const deMentira = (pid: number) => ({ mirarMs: 1000, inicioDe: () => `t-${pid}`, vivo: () => true, senal: () => {}, matarArbol: () => {} });
const marcaDe = (estado: string) => path.join(estado, "uso-pidiendo.claude");

testTodos("usoNecesitaRefresco: desde el 90 % una lectura de más de 90 s ya no alcanza", () => {
  const t = 1_700_000_000;
  const v = (pct: number, hace: number, en = 3600) => ({ five_hour: { pct, resets_at: t + en, ts: t - hace }, seven_day: null });
  assert.equal(usoNecesitaRefresco(v(98, 120), "claude-sonnet-5-5", t), true);
  assert.equal(usoNecesitaRefresco(v(90, 91), "claude-sonnet-5-5", t), true);
  assert.equal(usoNecesitaRefresco(v(98, 90), "claude-sonnet-5-5", t), false);
  assert.equal(usoNecesitaRefresco(v(89, 120), "claude-sonnet-5-5", t), false);
  assert.equal(usoNecesitaRefresco(v(98, 120, -5), "claude-sonnet-5-5", t), false, "esa ventana ya se reinició");
  const conFable = { ...v(10, 5), por_modelo: [{ modelo: "Fable", pct: 98, resets_at: t + 3600, ts: t - 120 }] };
  assert.equal(usoNecesitaRefresco(conFable, "claude-fable-5-2", t), true);
  assert.equal(usoNecesitaRefresco(conFable, "claude-sonnet-5-5", t), false, "la ventana de otra familia no cuenta");
});

testTodos("un 98 % de hace 120 s se vuelve a pedir, con 90 s entre pedidos que salen bien; un 60 % no pide nada", async (tc) => {
  // sólo el reloj que mira el uso: si Windows tiene tomado `uso.json`, guardarlo reintenta con un `setTimeout` que tiene que correr
  tc.mock.timers.enable({ apis: ["setInterval"] });
  for (const [pct, esperados] of [[98, 1], [60, 0]] as const) {
    let pedidos = 0;
    let reloj = ahoraS();
    await simularUso({
      plat,
      pid: 46000,
      usoInicial: { h5: { pct, hace: 120 } },
      uso: { ...deMentira(46000), reintentoUsoS: 120, ahoraS: () => reloj, pedir: async () => (pedidos++, lectura(98, reloj)) },
      pasos: async ({ estado, salir }) => {
        tc.mock.timers.tick(1000);
        assert.equal(pedidos, esperados);
        if (esperados) {
          await girar(() => usoGuardado(estado) === reloj && !existsSync(marcaDe(estado)));
          reloj += 89;
          tc.mock.timers.tick(1000);
          assert.equal(pedidos, 1);
          reloj += 2;
          tc.mock.timers.tick(1000);
          assert.equal(pedidos, 2);
          await girar(() => !existsSync(marcaDe(estado)));
        }
        salir(0);
      },
    });
  }
});

testTodos("dos workers de la misma cuenta a la vez: un solo pedido, y el otro usa la lectura guardada", async (tc) => {
  // sólo el reloj que mira el uso: al arrancar dos a la vez, uno espera al otro con `setTimeout`
  tc.mock.timers.enable({ apis: ["setInterval"] });
  const estado = path.join(raiz, `dos-${n++}`);
  const reloj = ahoraS();
  let pedidos = 0;
  let contestar = () => {};
  const salidas: ((rc: number) => void)[] = [];
  const uno = (pid: number) => simularUso({
    plat,
    pid,
    estado,
    usoInicial: { h5: { pct: 98, hace: 120 } },
    uso: {
      ...deMentira(pid),
      ahoraS: () => reloj,
      pedir: () => (pedidos++, new Promise((r) => (contestar = () => r(lectura(98, reloj))))),
    },
    pasos: ({ salir }) => void salidas.push(salir),
  });
  const todos = [uno(47000), uno(47001)];
  await girar(() => salidas.length === 2);
  tc.mock.timers.tick(1000);
  assert.equal(pedidos, 1);
  tc.mock.timers.tick(1000);
  assert.equal(pedidos, 1, "con el pedido en vuelo nadie pide otro");
  contestar();
  await girar(() => usoGuardado(estado) === reloj && !existsSync(marcaDe(estado)));
  tc.mock.timers.tick(1000);
  assert.equal(pedidos, 1);
  salidas.forEach((s) => s(0));
  await Promise.all(todos);
});

testTodos("la marca de pedido en curso: una fresca frena, una de más de 60 s no, y se borra al terminar el worker", async (tc) => {
  tc.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  for (const [haceS, esperados] of [[0, 0], [61, 1]] as const) {
    const estado = path.join(raiz, `marca-${n++}`);
    mkdirSync(estado, { recursive: true });
    writeFileSync(marcaDe(estado), "");
    const cuando = new Date(Date.now() - haceS * 1000);
    utimesSync(marcaDe(estado), cuando, cuando);
    let pedidos = 0;
    await simularUso({
      plat,
      pid: 48000,
      estado,
      usoInicial: { h5: { pct: 98, hace: 120 } },
      // nunca contesta: el worker termina con el pedido en vuelo
      uso: { ...deMentira(48000), pedir: () => (pedidos++, new Promise<null>(() => {})) },
      pasos: ({ salir }) => {
        tc.mock.timers.tick(1000);
        assert.equal(pedidos, esperados);
        salir(0);
      },
    });
    assert.equal(existsSync(marcaDe(estado)), esperados === 0, "sólo queda la ajena");
  }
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
