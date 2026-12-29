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
// scripts/captura.sh, y sin pantalla (scripts/electron-aislado.mjs).
//   npm run build && node scripts/prueba-reposo.mjs
//   JSON=1: una línea por medición; FOTO=<png>: la captura; TECHOS=0: sólo mide; EXPERIMENTO=<js>: corre eso antes de medir.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { fpsConReintento } from "./reposo-fps.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-reposo-")));
const puerto = 9300 + Math.floor(Math.random() * 600);
const SEG = Number(process.env.SEG ?? 6);
/**
 * Techos del reposo con cosas en marcha. Con foco, `recorre-canto` y los spinners corren en el compositor (WAAPI en escalones,
 * src/barra/latido-compositor.ts, 60 pasos/s), así que el hilo principal casi no comitea (sólo el reloj de 1 Hz) ni dispara
 * layout ni recalcs de estilo en cada cuadro. Sin foco esas animaciones están en pausa y las adelanta el latido (15 pasos/s, un
 * cuadro cada uno): corriendo, la ventana dibuja en cada vblank aunque no cambie nada (`dibujos`, #2440). Un regreso al timer de 24-60 pasos, a `--recorrido-canto`,
 * a girar un `<path>` SVG o a animar un ícono `display: none` rompe estos techos al instante.
 */
const TECHOS = {
  "sin foco": { cuadros: 22, dibujos: 24, script: 15, layout: 6, estilo: 40, fpsMin: 11, fpsMax: 18 },
  "con foco": { cuadros: 8, script: 15, layout: 6, estilo: 20, fpsMin: 55, fpsMax: 65 },
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const casa = path.join(tmp, "casa");
mkdirSync(casa);
const motor = path.resolve(raiz, "..", "motor");
const camino = (process.env.PATH ?? "").split(":").filter((d) => !(d === os.homedir() || d.startsWith(os.homedir() + "/"))).join(":");
const env = { ...process.env };
for (const k of ["CLAUDE_CONFIG_DIR", "PA_STATE", "PROYECTOS_REGISTRY", "TABLERO_DIR", "TABLERO_VISTA"]) delete env[k];

const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`, "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"], {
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
    // Con dos tareas de fondo: la línea de la caja las cuenta («+2 de fondo») y su señal gira.
    HILOS_VARIANTE: process.env.VARIANTE ?? "fondo",
    HILOS_PANTALLA: path.join(tmp, "pantalla"),
    // La app de prueba se apaga sola: tiene que durar más que todas las mediciones juntas.
    HILOS_PANTALLA_MS: String((SEG * 14 + 120) * 1000),
    // Con los cinco chats que trabajan (`gestos`), ventana más alta: que todas sus filas queden a la vista y animadas.
    HILOS_TAM: /gestos/.test(process.env.VARIANTE ?? "") ? "1600 1300" : "1600 1000",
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
  if (!(await hasta(() => !!document.querySelector(".techo"), 20))) throw new Error("no apareció la línea de actividad");
  // Que termine de acomodarse (fuentes, la entrada de la tarjeta). espera-justificada: lo que se mide es el reposo, no hay condición que esperar.
  await espera(2500);
  const escena = await en(() => ({
    tarjeta: document.querySelector(".techo")?.dataset.t ?? null,
    reloj: document.querySelector(".lt-reloj")?.textContent || document.querySelector(".techo .tv-tiempo")?.textContent || "",
    fondo: !!document.querySelector(".techo .gira-arco"),
    // Las filas que corren: en Calientes, el chat (anillo a la vista y la palabra «Corriendo», que en el renglón queda para el
    // lector de pantalla) y, en la lista de abajo, la onda y la lanzadera de un worker.
    corren:
      [...document.querySelectorAll(".calientes .cal-abrir")].filter(
        (f) => f.querySelector('[data-estado="corre"] .ui-girando')?.checkVisibility() && /Corriendo/.test(f.querySelector('[data-estado="corre"]:is(.cal-est, .sr-only)')?.textContent ?? ""),
      ).length + document.querySelectorAll(".lista .onda, .lista .lanzadera").length,
    infinitas: document
      .getAnimations()
      .filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations === Infinity && a.id !== "latido-compositor")
      .map((a) => a.animationName ?? a.id ?? "?"),
    // Sin foco están en pausa: las adelanta el latido.
    compositor: document.getAnimations().filter((a) => a.id === "latido-compositor").length,
  }));
  if (process.env.FOTO) writeFileSync(process.env.FOTO, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  await cdp("Performance.enable", { timeDomain: "timeTicks" });
  if (process.env.EXPERIMENTO) console.error(JSON.stringify(await en(new Function(process.env.EXPERIMENTO))));
  const ok = (cond, que) => {
    console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
    if (!cond) codigo = 1;
  };
  ok(escena.tarjeta === "comando" && /^(?:\d+ s|\d+:\d{2})$/.test(escena.reloj), `la tarjeta de un comando con su reloj: ${escena.tarjeta} «${escena.reloj}»`);
  ok(escena.fondo, "la línea de la caja con su señal que gira");
  ok(escena.corren > 0, `${escena.corren} filas de la barra con algo corriendo`);
  ok(escena.infinitas.length === 0, `ninguna animación CSS infinita colada: ${JSON.stringify(escena.infinitas)}`);
  ok(escena.compositor > 0, `${escena.compositor} piezas en marcha (latido-compositor)`);
  /** Mide los cuadros reales por segundo a los que cambian `recorre-canto` y el spinner `Girando`. */
  const medirFps = () =>
    en(async () => {
      const canto = document.querySelector(".cal-isla.recorre-canto");
      const gira = [...document.querySelectorAll(".cal-isla .ui-girando.gira-arco")].find((n) => n.checkVisibility?.({ visibilityProperty: true }) !== false) ?? null;
      const t0 = performance.now();
      let lc = "";
      let lg = "";
      let cc = 0;
      let cg = 0;
      let rafs = 0;
      await new Promise((res) => {
        const paso = () => {
          rafs++;
          const cv = canto ? getComputedStyle(canto, "::after").translate : "";
          const gv = gira ? getComputedStyle(gira).transform : "";
          if (cv !== lc) {
            lc = cv;
            cc++;
          }
          if (gv !== lg) {
            lg = gv;
            cg++;
          }
          if (performance.now() - t0 < 1500) requestAnimationFrame(paso);
          else res();
        };
        requestAnimationFrame(paso);
      });
      const s = (performance.now() - t0) / 1000;
      return { canto: !!canto, rafs_s: +(rafs / s).toFixed(1), canto_fps: +(cc / s).toFixed(1), gira_fps: +(cg / s).toFixed(1) };
    });
  // La lista por carpetas no lleva la luz del canto: ésa vive en la vista de un solo proyecto, que se mide después con los mismos techos.
  for (const [vista, modo] of [["carpetas", "sin foco"], ["carpetas", "con foco"], ["un proyecto", "sin foco"], ["un proyecto", "con foco"]]) {
    if (vista === "un proyecto" && modo === "sin foco") {
      await en(() => document.querySelector('.cal-isla[data-estado="corre"]').closest(".gl-proy").querySelector(".gl-cab").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 60, clientY: 200 })));
      await hasta(() => { const b = document.querySelector('[role="menu"] [data-accion="filtrar"]'); b?.click(); return !!b; }, 3);
      ok(await hasta(() => !document.querySelector(".gl-proy") && !!document.querySelector(".cal-isla.recorre-canto"), 3), "con un solo proyecto, la tarjeta que corre lleva la luz del canto");
      await espera(1500);
    }
    console.log(`     vista: ${vista}`);
    const medirVista = async () => {
      // Una ventana offscreen no tiene el foco; con el foco emulado de DevTools, `document.hasFocus()` da true.
      await cdp("Emulation.setFocusEmulationEnabled", { enabled: modo === "con foco" });
      await espera(300);
      const r = await medir();
      const fps = await medirFps();
      r.modo = modo;
      r.foco = await en(() => document.hasFocus());
      r.canto_fps = fps.canto_fps;
      r.gira_fps = fps.gira_fps;
      r.rafs_s = fps.rafs_s;
      // Todas en la misma fase y en la del reloj del documento, también al cambiar el foco: ninguna quedó congelada ni salta.
      const fase = await en(() => {
        const l = document.getAnimations().filter((a) => a.id === "latido-compositor");
        const ts = l.map((a) => Number(a.currentTime));
        return { corren: l.filter((a) => a.playState === "running").length, piezas: l.length, entre: Math.max(...ts) - Math.min(...ts), atraso: Math.abs(document.timeline.currentTime - ts[0]) };
      });
      console.log(process.env.JSON ? JSON.stringify(r) : `${modo}: ${JSON.stringify(r)}`);
      // Sin la luz del canto (vista por carpetas) no hay fps de canto que comprobar, sólo el del spinner.
      return { r, fps: { ...fps, canto_fps: fps.canto ? fps.canto_fps : null }, fase };
    };
    const t = TECHOS[modo];
    // En un runner lento del CI `rAF` puede bajar de 60 Hz: el piso se ajusta si rAF cae por debajo de 58 Hz.
    const v = await fpsConReintento(medirVista, {
      min: (fps) => (modo === "con foco" && fps.rafs_s < 58 ? Math.floor(fps.rafs_s * 0.88) : t.fpsMin),
      max: t.fpsMax,
      reintentar: process.env.TECHOS !== "0",
    });
    if (process.env.TECHOS === "0") continue;
    const { r, fase } = v.medidas.at(-1);
    ok(r.foco === (modo === "con foco"), `${modo}: document.hasFocus() da ${r.foco}`);
    ok(fase.corren === (modo === "con foco" ? fase.piezas : 0), `${modo}: ${fase.corren} de ${fase.piezas} animaciones corriendo solas`);
    ok(fase.entre < 1 && fase.atraso < 250, `${modo}: las piezas van en fase (${fase.entre.toFixed(1)} ms entre sí, a ${fase.atraso.toFixed(0)} ms del reloj)`);
    if (t.dibujos) ok(r.dibujos_s <= t.dibujos, `${modo}: ${r.dibujos_s} dibujos/s (techo ${t.dibujos}; con una animación corriendo, 60)`);
    ok(r.cuadros_s <= t.cuadros, `${modo}: ${r.cuadros_s} cuadros/s del hilo principal (techo ${t.cuadros}; antes 25-60)`);
    ok(r.script_ms_s <= t.script, `${modo}: ${r.script_ms_s} ms de script por segundo (techo ${t.script})`);
    ok(r.layout_s <= t.layout, `${modo}: ${r.layout_s} layouts/s (techo ${t.layout}; SVG <path> daba 60)`);
    ok(r.estilo_s <= t.estilo, `${modo}: ${r.estilo_s} recalcs de estilo/s (techo ${t.estilo})`);
    ok(v.pasa, `${modo}: ${v.mensaje}`);
  }
  const reloj = await en(() => document.querySelector(".lt-reloj")?.textContent || document.querySelector(".techo .tv-tiempo")?.textContent || "");
  ok(reloj !== escena.reloj, `el reloj de la tarjeta avanzó: «${escena.reloj}» → «${reloj}»`);
  // Sin nada animado el compositor suelta todas las piezas y deja de componer a 60 Hz.
  if (process.env.TECHOS !== "0") {
    await en(() => {
      for (const c of ["recorre-canto", "gira-arco", "gira", "lanzadera", "onda", "late", "halo", "brillo", "fulgor", "pliega", "posta", "parpadea", "gm-piensa", "gm-lee", "gm-escribe", "gm-corre", "gm-busca", "gm-reparte", "cb-vida-mueve", "co-lineas-mueve", "co-cursor-mueve"]) {
        for (const n of [...document.getElementsByClassName(c)]) n.classList.remove(c);
      }
    });
    const solto = await hasta(() => document.getAnimations().filter((a) => a.id === "latido-compositor").length === 0, 3);
    ok(solto, "sin piezas animadas, el compositor suelta todas las animaciones (0 activas)");
  }
  // Las reacciones del logo que trabaja en marcha (hablando: late con la voz; trabado: el reloj que cuenta), con el mismo techo.
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  const url = new URL(await en(() => location.href));
  url.searchParams.set("captura", "lider-trabaja");
  url.searchParams.set("variante", "corriendo");
  await en(() => (window.__vieja = true));
  await cdp("Page.enable");
  await cdp("Page.navigate", { url: url.href });
  if (!(await hasta(() => !window.__vieja && !!window.__trabaja && !!document.querySelector('.lt[data-fase="fuera"]'), 20))) throw new Error("no apareció la escena");
  // Chat pensando (cerebro) y chat corriendo (consola) en reposo, dentro del mismo techo (20 recalcs de estilo/s).
  for (const [caso, sel] of [
    ["pensando", '.lt-actor .cb[data-e="piensa"] > .cb-vida-mueve'],
    ["corriendo", '.lt-actor .co[data-e="corre"] .co-cursor-mueve'],
  ]) {
    await en(`() => window.__trabaja(${JSON.stringify(caso)})`);
    if (!(await hasta(`() => !!document.querySelector(${JSON.stringify(sel)})`, 8))) throw new Error(`no apareció: chat ${caso}`);
    // espera-justificada: se mide el régimen, no la entrada del cerebro ni de la consola.
    await espera(1500);
    const r = await medir();
    ok(r.estilo_s <= TECHOS["con foco"].estilo, `chat ${caso}: ${r.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
    ok(r.layout_s <= TECHOS["con foco"].layout, `chat ${caso}: ${r.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  }
  for (const [caso, pide] of [
    ["hablando", { escucha: { como: "habla", canal: "turno", trabada: false } }],
    ["trabado", { escucha: null, hace: 130_000 }],
  ]) {
    await en(`() => window.__trabaja("corriendo", { senales: { novedad: Date.now() - ${pide.hace ?? 0}, ritmo: null, escucha: ${JSON.stringify(pide.escucha)} }, nivel: ${pide.escucha ? 0.1 : undefined} })`);
    const sel = caso === "hablando" ? '.lt-nota[data-tipo="escucha"]' : '.lt[data-reaccion="trabado"]';
    if (!(await hasta(`() => !!document.querySelector(${JSON.stringify(sel)})`, 5))) throw new Error(`no apareció: ${caso}`);
    // espera-justificada: se mide el régimen, no la entrada.
    await espera(1500);
    const r = await medir();
    ok(r.estilo_s <= TECHOS["con foco"].estilo, `reacción ${caso}: ${r.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
    ok(r.layout_s <= TECHOS["con foco"].layout, `reacción ${caso}: ${r.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  }
  // El equipo en marcha: tres ayudantes con su logo haciendo lo suyo (cada uno con su gesto) y el grande repartiendo.
  await en(() => {
    const pasos = [["Bash", { command: "npm test", description: "Correr las pruebas" }], ["Read", { file_path: "/srv/a.ts" }], ["Grep", { pattern: "cola" }]];
    window.__workerVivo = (id) => {
      const [nombre, entrada] = pasos[Number(id.slice(-1))];
      return { id, sello: "1", t: 1, paso: { id: `p${id}`, nombre, detalle: Object.values(entrada)[0], entrada, resultado: null, evento: null } };
    };
    const workers = ["claude-opus-5-6", "gemini-4-argon", "codex:gpt-6.3-astra"].map((modelo, i) => ({ id: `20261228-100000-${i}`, nombre: `Ayudante ${i + 1}`, modelo, paso: null, volvio: false, fallo: false, desde: Math.floor(Date.now() / 1000) }));
    window.__trabaja("delegando", { con: { workers } });
  });
  if (!(await hasta(() => document.querySelector("[data-equipo]")?.textContent.includes("Correr las pruebas"), 8))) throw new Error("no apareció: equipo");
  // espera-justificada: se mide el régimen, no la entrada ni los vuelos.
  await espera(2000);
  const equipo = await medir();
  ok(equipo.estilo_s <= TECHOS["con foco"].estilo, `equipo trabajando: ${equipo.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
  ok(equipo.layout_s <= TECHOS["con foco"].layout, `equipo trabajando: ${equipo.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  // «Te necesita»: el logo esperando al lado de la pregunta real con su gesto lento, dentro del mismo techo.
  await en(() => window.__trabaja("esperando", { pregunta: true, clave: "reposo-necesita" }));
  if (!(await hasta(() => !!document.querySelector(".lt-necesita .pide.tp"), 5))) throw new Error("no apareció: te necesita");
  // espera-justificada: se mide el régimen tras terminar la entrada.
  await espera(1500);
  const necesita = await medir();
  ok(necesita.estilo_s <= TECHOS["con foco"].estilo, `te necesita esperando: ${necesita.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
  ok(necesita.layout_s <= TECHOS["con foco"].layout, `te necesita esperando: ${necesita.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  // Dictando con la escena de un turno corriendo (con tres ayudantes en pantalla grabando queda entre 19 y 23): el logo en la caja sigue la voz (micrófono falso de Chromium) y después escribe.
  await en(() => window.__trabaja("corriendo"));
  // espera-justificada: que se vaya el equipo antes de dictar.
  await espera(2000);
  const tocarMic = () => en(() => (window.__dictarFalso = () => new Promise(() => {}), document.querySelector(".caja-zona .dic .dic-b").click(), true));
  for (const fase of ["grabando", "transcribiendo"]) {
    await tocarMic();
    if (!(await hasta(() => !!document.querySelector(".caja-zona .dic-slot"), 8))) throw new Error(`no apareció el logo en la caja: ${fase}`);
    if (!(await en(() => document.querySelector(".caja-zona .dic-slot").dataset.fase))?.startsWith(fase)) throw new Error(`no quedó en ${fase}`);
    // espera-justificada: se mide el régimen, no el vuelo del logo.
    await espera(1500);
    const r = await medir();
    ok(r.estilo_s <= TECHOS["con foco"].estilo, `dictado ${fase}: ${r.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
    ok(r.layout_s <= TECHOS["con foco"].layout, `dictado ${fase}: ${r.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  }
  // La repetición de un turno en marcha: la barra del momento avanza sola y las entradas son de una vez.
  url.searchParams.set("captura", "lider-pasos");
  url.searchParams.set("variante", "terminado");
  await en(() => (window.__vieja = true));
  await cdp("Page.navigate", { url: url.href });
  if (!(await hasta(() => !window.__vieja && !!document.querySelector(".conv .hp .rep-boton"), 20))) throw new Error("no apareció el botón de la repetición");
  await en(() => document.querySelector(".conv .hp .rep-boton").click());
  if (!(await hasta(() => !!document.querySelector(".rep"), 5))) throw new Error("no apareció: repetición");
  // espera-justificada: se mide el régimen, no la entrada de la tarjeta.
  await espera(600);
  const repe = await medir();
  ok(repe.estilo_s <= TECHOS["con foco"].estilo, `repetición andando: ${repe.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
  ok(repe.layout_s <= TECHOS["con foco"].layout, `repetición andando: ${repe.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  // Un aviso llegando: vuela al logo, el logo lo agarra y lo deja en el chat. Todo transform y opacity, una vez.
  url.searchParams.set("captura", "lider-trabajando");
  url.searchParams.set("variante", "turno");
  await en(() => (window.__vieja = true));
  await cdp("Page.navigate", { url: url.href });
  if (!(await hasta(() => !window.__vieja && !!window.__llega && !!document.querySelector(".conv") && !!document.querySelector("[data-lt-agarra]"), 20))) throw new Error("no apareció el chat para el aviso");
  // espera-justificada: la línea de base de los avisos se toma con el chat ya pintado y la escena puesta.
  await espera(1500);
  await en(() => window.__llega('<task-notification><status>completed</status><summary>Background command "Armar la app" completed (exit code 0)</summary></task-notification>'));
  if (!(await hasta(() => !!document.querySelector(".av-ficha"), 5))) throw new Error("no apareció: el aviso volando");
  const llegando = await medir();
  ok(llegando.estilo_s <= TECHOS["con foco"].estilo, `un aviso llegando: ${llegando.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
  ok(llegando.layout_s <= TECHOS["con foco"].layout, `un aviso llegando: ${llegando.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  ok(await en(() => !document.querySelector(".av-ficha, .av-gesto, .av-llevo")), "terminada la llegada no queda nada volando");
  // La pantalla de un worker trabajando («el escenario»): el logo grande haciendo lo suyo, el reloj y la línea de tiempo.
  url.searchParams.set("captura", "worker-vista-hilo");
  url.searchParams.set("variante", "trabajando");
  await en(() => (window.__vieja = true));
  await cdp("Page.navigate", { url: url.href });
  if (!(await hasta(() => !window.__vieja && !!document.querySelector('.esc-in[data-estado="trabajando"] .esc-logo svg'), 20))) throw new Error("no apareció el escenario del worker");
  // espera-justificada: se mide el régimen, no la entrada.
  await espera(2000);
  const escenario = await medir();
  ok(escenario.estilo_s <= TECHOS["con foco"].estilo, `escenario de un worker: ${escenario.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
  ok(escenario.layout_s <= TECHOS["con foco"].layout, `escenario de un worker: ${escenario.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  // Compactando: la prensa con su ciclo en marcha, dentro del mismo techo.
  url.searchParams.set("captura", "compactando");
  url.searchParams.delete("variante");
  await en(() => (window.__vieja = true));
  await cdp("Page.navigate", { url: url.href });
  if (!(await hasta(() => !window.__vieja && document.querySelectorAll(".cp-vida-mueve").length >= 1, 20))) throw new Error("no apareció la prensa compactando");
  // espera-justificada: se mide el régimen, no la entrada.
  await espera(1500);
  const prensa = await medir();
  ok(prensa.estilo_s <= TECHOS["con foco"].estilo, `compactando: ${prensa.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
  ok(prensa.layout_s <= TECHOS["con foco"].layout, `compactando: ${prensa.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  // Las rayitas con 300 mensajes, 6 decisiones (una sin contestar) y el renglón fijado arriba: quieto, sin timers ni recalcs.
  url.searchParams.set("captura", "lider-formato");
  url.searchParams.set("variante", "rayitas-decisiones");
  await en(() => (window.__vieja = true));
  await cdp("Page.navigate", { url: url.href });
  if (!(await hasta(() => !window.__vieja && !!document.querySelector(".ray-fijada") && document.querySelectorAll(".ray-d").length === 6, 20))) throw new Error("no aparecieron las rayitas con decisiones");
  // espera-justificada: se mide el reposo tras terminar la entrada del renglón fijado.
  await espera(600);
  const rayitas = await medir();
  ok(rayitas.estilo_s <= TECHOS["con foco"].estilo, `rayitas con decisiones: ${rayitas.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
  ok(rayitas.layout_s <= TECHOS["con foco"].layout, `rayitas con decisiones: ${rayitas.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  // Lista con 10 filas mezcladas (cerebros, consolas y demás gestos) a la vista, dentro del mismo techo (20).
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1400, deviceScaleFactor: 1, mobile: false });
  url.searchParams.set("captura", "calientes");
  url.searchParams.set("variante", "estados-gestos-diez");
  await en(() => (window.__vieja = true));
  await cdp("Page.navigate", { url: url.href });
  if (
    !(await hasta(
      () =>
        !window.__vieja &&
        document.querySelectorAll(".calientes .cb-vida-mueve").length >= 3 &&
        document.querySelectorAll(".calientes .co-cursor-mueve").length >= 3 &&
        document.querySelectorAll(".calientes .lch-logo:is(.gm-lee, .gm-escribe, .gm-busca, .gm-reparte)").length >= 4,
      15,
    ))
  ) {
    throw new Error("no aparecieron las 10 filas mezcladas en la lista");
  }
  // espera-justificada: se mide el régimen con las 10 filas animando en la lista.
  await espera(1500);
  const listaDiez = await medir();
  ok(listaDiez.estilo_s <= TECHOS["con foco"].estilo, `lista con 10 filas mezcladas: ${listaDiez.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
  ok(listaDiez.layout_s <= TECHOS["con foco"].layout, `lista con 10 filas mezcladas: ${listaDiez.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  // Ultracode y Fast prendidos en un chat quieto: el equipo gira y las estelas laten en el botón del modelo (ModosLogo.tsx).
  url.searchParams.set("captura", "lider-avisos");
  url.searchParams.set("variante", "x");
  await en(() => (window.__vieja = true));
  await cdp("Page.navigate", { url: url.href });
  if (!(await hasta(() => !window.__vieja && !!document.querySelector(".caja-zona .cm-boton"), 20))) throw new Error("no apareció la caja");
  for (const tipo of ["ultracode", "fast"]) {
    await en(() => document.querySelector(".caja-zona .cm-boton").click());
    if (!(await hasta(`() => !!document.querySelector('.cm-tog[data-tipo="${tipo}"]')`, 5))) throw new Error(`no apareció el interruptor: ${tipo}`);
    await en(`() => document.querySelector('.cm-tog[data-tipo="${tipo}"]').click()`);
    if (!(await hasta(`() => document.querySelector('.cm-tog[data-tipo="${tipo}"]').getAttribute("aria-pressed") === "true"`, 5))) throw new Error(`no quedó prendido: ${tipo}`);
    await en(() => document.querySelector(".caja-zona .cm-boton").click());
    if (!(await hasta(() => !document.querySelector(".cm-cuerpo"), 5))) throw new Error("no se cerró el menú");
  }
  // espera-justificada: se mide el régimen, no la entrada.
  await espera(1500);
  ok(await en(() => document.querySelector(".caja-zona .ml")?.dataset.gestos === "equipo estela" && document.querySelectorAll(".caja-zona .ml-palabra").length === 2), "los dos modos prendidos a la vista");
  const modos = await medir();
  ok(modos.estilo_s <= TECHOS["con foco"].estilo, `modos prendidos en quieto: ${modos.estilo_s} recalcs de estilo/s (techo ${TECHOS["con foco"].estilo})`);
  ok(modos.layout_s <= TECHOS["con foco"].layout, `modos prendidos en quieto: ${modos.layout_s} layouts/s (techo ${TECHOS["con foco"].layout})`);
  console.log(`     modos prendidos en quieto: ${modos.cuadros_s} cuadros/s del hilo principal, ${modos.dibujos_s} dibujos/s, ${modos.script_ms_s} ms/s de script`);
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: false });
  await espera(1500);
  const solos = await medir();
  ok(solos.estilo_s <= TECHOS["sin foco"].estilo, `modos prendidos sin foco: ${solos.estilo_s} recalcs de estilo/s (techo ${TECHOS["sin foco"].estilo})`);
  ok(solos.dibujos_s <= TECHOS["sin foco"].dibujos, `modos prendidos sin foco: ${solos.dibujos_s} dibujos/s (techo ${TECHOS["sin foco"].dibujos})`);
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
} catch (e) {
  console.error(`FALLA: ${e.message}`);
  codigo = 1;
}
fin();
process.exit(codigo);
