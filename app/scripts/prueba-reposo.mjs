#!/usr/bin/env node
// Lo que gasta la ventana en reposo con cosas en marcha (2026-12-08: el renderer gastaba 45-50 % de un núcleo pintando 60
// cuadros por segundo sin que nadie escribiera). La app offscreen con fixtures en `lider-trabajando` + `HILOS_VARIANTE=fondo`
// (la tarjeta «Corriendo un comando» con su reloj, workers corriendo en la barra, la pastilla de tareas de fondo con su
// ícono que gira), manejada por CDP. Nadie escribe: sólo cambian los contadores de 1 Hz y los íconos de carga
// (src/barra/latido.ts). Mide SEG segundos (default 6) sin foco y otros tantos con el foco emulado:
//   cuadros/s     cuadros del hilo principal (`Commit` del trazado);
//   dibujos/s     lo que dibuja el compositor del renderer (`LayerTreeHostImpl::PrepareToDraw`), con o sin hilo principal;
//   capas/s       capas que se vuelven a pintar (`Paint`, varias por cuadro);
//   script, tareas, layout y estilo por segundo (Performance.getMetrics) y la CPU de cada proceso (sólo Linux).
// Sale con 1 si pasa un techo (TECHOS). Sin ventanas ni nada de la persona: HOME, estado y perfil temporales, como
// scripts/captura.sh. Sin DISPLAY ni WAYLAND_DISPLAY usa `--ozone-platform=headless`.
//   npm run build && xvfb-run -a node scripts/prueba-reposo.mjs
//   JSON=1: una línea por medición; FOTO=<png>: la captura; TECHOS=0: sólo mide; EXPERIMENTO=<js>: corre eso antes de medir.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-reposo-")));
const puerto = 9300 + Math.floor(Math.random() * 600);
const SEG = Number(process.env.SEG ?? 6);
/**
 * Techos del reposo (antes: 60 cuadros/s y ~7 ms de script por segundo con foco o sin él). Los cuadros salen de latido.ts
 * (PASOS_SIN_FOCO = 10, PASOS_FOCO = 24) más el segundero; el script es holgado para una máquina lenta del CI, pero un
 * contador que vuelva a renderizar medio árbol cada segundo, o un bucle de requestAnimationFrame, lo pasa.
 */
const TECHOS = {
  "sin foco": { cuadros: 15, script: 20 },
  "con foco": { cuadros: 32, script: 30 },
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const casa = path.join(tmp, "casa");
mkdirSync(casa);
const motor = path.resolve(raiz, "..", "motor");
const camino = (process.env.PATH ?? "").split(":").filter((d) => !(d === os.homedir() || d.startsWith(os.homedir() + "/"))).join(":");
const env = { ...process.env };
for (const k of ["CLAUDE_CONFIG_DIR", "PA_STATE", "PROYECTOS_REGISTRY", "TABLERO_DIR", "TABLERO_VISTA"]) delete env[k];

const app = spawn(path.join(raiz, "node_modules/electron/dist/electron"), [raiz, `--remote-debugging-port=${puerto}`, ...(process.env.DISPLAY || process.env.WAYLAND_DISPLAY ? [] : ["--ozone-platform=headless"])], {
  env: {
    ...env,
    HOME: casa,
    XDG_CONFIG_HOME: path.join(casa, ".config"),
    XDG_DATA_HOME: path.join(casa, ".local/share"),
    XDG_CACHE_HOME: path.join(casa, ".cache"),
    XDG_STATE_HOME: path.join(casa, ".local/state"),
    PATH: camino,
    HILOS_STATE: path.join(tmp, "estado"),
    HILOS_PERFIL: path.join(tmp, "perfil"),
    HILOS_AISLAR_PERMITE: motor,
    HILOS_CAPTURA: process.env.ESTADO ?? "lider-trabajando",
    // Con dos tareas de fondo: la pastilla «2 en segundo plano» y su ícono que gira.
    HILOS_VARIANTE: process.env.VARIANTE ?? "fondo",
    HILOS_PANTALLA: path.join(tmp, "pantalla"),
    HILOS_PANTALLA_MS: String((SEG + 60) * 1000),
    HILOS_TAM: "1600 1000",
    HILOS_ESCALA: "1",
    HILOS_IDIOMA: "es",
  },
  stdio: process.env.VERBOSO ? "inherit" : "ignore",
});
const fin = () => {
  try {
    app.kill("SIGKILL");
  } catch {}
};
process.on("exit", fin);

async function conectar() {
  for (let i = 0; i < 300; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      const p = ts.find((t) => t.type === "page");
      if (p) return p.webSocketDebuggerUrl;
    } catch {}
    await espera(100);
  }
  throw new Error("la app no abrió el puerto de CDP");
}

const ws = new WebSocket(await conectar());
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let n = 0;
const pend = new Map();
const trazado = [];
let trazadoListo = null;
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  } else if (m.method === "Tracing.dataCollected") trazado.push(...m.params.value);
  else if (m.method === "Tracing.tracingComplete") trazadoListo?.();
});
const cdp = (method, params = {}) =>
  new Promise((r) => {
    const id = ++n;
    pend.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
async function en(fn) {
  const r = await cdp("Runtime.evaluate", { expression: `(${fn})()`, awaitPromise: true, returnByValue: true });
  return r.result?.result?.value;
}
async function hasta(fn, seg) {
  for (let i = 0; i < seg * 10; i++) {
    if (await en(fn).catch(() => null)) return true;
    await espera(100);
  }
  return false;
}
/** CPU (ms de usuario + sistema) de los procesos de la app por tipo (`renderer`, `gpu-process`…), sólo en Linux. */
function cpuPorTipo() {
  const r = {};
  if (!existsSync("/proc/self/stat")) return r;
  const hz = 100;
  // Primero quiénes son (tres vueltas: hijos de hijos), después la CPU de cada uno una sola vez (antes se sumaba en cada
  // vuelta y daba el triple).
  const stat = new Map();
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const st = readFileSync(`/proc/${d}/stat`, "utf8");
      stat.set(Number(d), st.slice(st.lastIndexOf(")") + 2).split(" "));
    } catch {}
  }
  const hijos = new Set([app.pid]);
  for (let vuelta = 0; vuelta < 3; vuelta++) for (const [pid, c] of stat) if (hijos.has(Number(c[1]))) hijos.add(pid);
  for (const pid of hijos) {
    const c = stat.get(pid);
    if (!c) continue;
    try {
      const tipo = /--type=([\w-]+)/.exec(readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " "))?.[1] ?? "main";
      r[tipo] = (r[tipo] ?? 0) + ((Number(c[11]) + Number(c[12])) * 1000) / hz;
    } catch {}
  }
  return r;
}
/** Una medición de SEG segundos: el trazado (cuadros, dibujos, capas), las métricas y la CPU. */
async function medir() {
  trazado.length = 0;
  await cdp("Tracing.start", {
    traceConfig: { includedCategories: ["devtools.timeline", "disabled-by-default-devtools.timeline.frame", "cc"], recordMode: "recordContinuously" },
    transferMode: "ReportEvents",
  });
  const cpu0 = cpuPorTipo();
  const a = await metricas();
  const t0 = performance.now();
  await espera(SEG * 1000);
  const b = await metricas();
  const cpu1 = cpuPorTipo();
  const seg = (performance.now() - t0) / 1000;
  await new Promise((r) => {
    trazadoListo = r;
    void cdp("Tracing.end");
  });
  const cuenta = (nombre) => trazado.filter((e) => e.name === nombre && ["X", "B", "b", "I", "i", "n"].includes(e.ph)).length;
  const porSeg = (k, f = 1) => +((((b[k] ?? 0) - (a[k] ?? 0)) * f) / seg).toFixed(2);
  return {
    seg: +seg.toFixed(1),
    cuadros_s: +(cuenta("Commit") / seg).toFixed(1),
    dibujos_s: +(cuenta("LayerTreeHostImpl::PrepareToDraw") / seg).toFixed(1),
    capas_s: +(cuenta("Paint") / seg).toFixed(1),
    script_ms_s: porSeg("ScriptDuration", 1000),
    tareas_ms_s: porSeg("TaskDuration", 1000),
    layout_s: porSeg("LayoutCount"),
    layout_ms_s: porSeg("LayoutDuration", 1000),
    estilo_s: porSeg("RecalcStyleCount"),
    estilo_ms_s: porSeg("RecalcStyleDuration", 1000),
    cpu_pct: Object.fromEntries(Object.keys(cpu1).filter((k) => cpu1[k] - (cpu0[k] ?? 0) > 0).map((k) => [k, +((cpu1[k] - (cpu0[k] ?? 0)) / 10 / seg).toFixed(1)])),
  };
}
const metricas = async () => Object.fromEntries((await cdp("Performance.getMetrics")).result.metrics.map((m) => [m.name, m.value]));

let codigo = 0;
try {
  if (!(await hasta(() => !!document.querySelector(".conv-zona .tv"), 20))) throw new Error("no apareció la tarjeta de actividad (`.tv`): la escena `lider-trabajando` emite sus eventos al montar y se pierden si todavía no hay oyentes del stream)");
  // Que termine de acomodarse (fuentes, la entrada de la tarjeta). espera-justificada: lo que se mide es el reposo, no hay condición que esperar.
  await espera(2500);
  const escena = await en(() => ({
    tarjeta: document.querySelector(".conv-zona .tv")?.dataset.t ?? null,
    reloj: document.querySelector(".conv-zona .tv .tv-x")?.textContent ?? "",
    fondo: !!document.querySelector(".bgt .gira-arco"),
    // Las filas que corren: la palabra «Corriendo» de las islas de Calientes (el chat suelto o el líder) y, en la lista de abajo, la onda y la lanzadera de un worker.
    corren: document.querySelectorAll(".calientes .cal-est[data-estado=\"corre\"], .lista .onda, .lista .lanzadera").length,
    infinitas: document
      .getAnimations()
      .filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations === Infinity)
      .map((a) => a.animationName ?? "?"),
  }));
  if (process.env.FOTO) writeFileSync(process.env.FOTO, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  await cdp("Performance.enable", { timeDomain: "timeTicks" });
  if (process.env.EXPERIMENTO) console.error(JSON.stringify(await en(new Function(process.env.EXPERIMENTO))));
  const ok = (cond, que) => {
    console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
    if (!cond) codigo = 1;
  };
  ok(escena.tarjeta === "comando" && /^\d+ s$/.test(escena.reloj), `la tarjeta de un comando con su reloj: ${escena.tarjeta} «${escena.reloj}»`);
  ok(escena.fondo, "la pastilla de tareas de fondo con su ícono que gira");
  ok(escena.corren > 0, `${escena.corren} filas de la barra con algo corriendo`);
  ok(escena.infinitas.length === 0, `ninguna animación CSS infinita corriendo: ${JSON.stringify(escena.infinitas)}`);
  for (const modo of ["sin foco", "con foco"]) {
    // Una ventana offscreen no tiene el foco; con el foco emulado de DevTools, `document.hasFocus()` da true.
    await cdp("Emulation.setFocusEmulationEnabled", { enabled: modo === "con foco" });
    await espera(300);
    const r = await medir();
    r.modo = modo;
    r.foco = await en(() => document.hasFocus());
    console.log(process.env.JSON ? JSON.stringify(r) : `${modo}: ${JSON.stringify(r)}`);
    if (process.env.TECHOS === "0") continue;
    const t = TECHOS[modo];
    ok(r.foco === (modo === "con foco"), `${modo}: document.hasFocus() da ${r.foco}`);
    ok(r.cuadros_s <= t.cuadros, `${modo}: ${r.cuadros_s} cuadros/s (techo ${t.cuadros}; antes 60)`);
    ok(r.script_ms_s <= t.script, `${modo}: ${r.script_ms_s} ms de script por segundo (techo ${t.script})`);
    ok(r.cuadros_s >= 1, `${modo}: los íconos se siguen moviendo (${r.cuadros_s} cuadros/s)`);
  }
  const reloj = await en(() => document.querySelector(".conv-zona .tv .tv-x")?.textContent ?? "");
  ok(reloj !== escena.reloj, `el reloj de la tarjeta avanzó: «${escena.reloj}» → «${reloj}»`);
} catch (e) {
  console.error(`FALLA: ${e.message}`);
  codigo = 1;
}
fin();
process.exit(codigo);
