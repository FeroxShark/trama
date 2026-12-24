#!/usr/bin/env node
// Cuánto procesador gasta Trama según lo que esté pasando, en seis casos (#2440):
//   quieta     un chat a la vista y nada en marcha
//   turno      ese chat contestando, a la vista y con foco
//   otro       contesta un chat y a la vista hay otro
//   oculta     un chat contestando y la ventana escondida (lo que ve Chromium cuando el compositor avisa que está tapada del todo)
//   gamer      un chat contestando, el modo juego prendido (uno de prueba) y la ventana a la vista sin foco
//   trabajos   tres workers corriendo y ningún chat contestando
// Motor y ventana de verdad (sin GPU como la instalada, en la pantalla de mentira de electron-aislado.mjs), aislados en un tmp como scripts/medir-sensacion.mjs; el `claude` es el falso.
// La ventana no es offscreen: ésa copia cada dibujo al main y escondida sigue dibujando, dos gastos que la de la persona no tiene.
// De cada caso: procesador de la ventana (renderer), del dibujo (gpu-process), del main y del motor, en % de un núcleo, durante SEG segundos sin
// nada que mida adentro. Después, en unos segundos aparte (el trazado gasta), quién pide los dibujos: dibujos/s, cuadros del hilo principal/s,
// commits de React/s, pedazos de texto/s, ms de script, estilo y layout por segundo y las animaciones que corren.
//   npm run build && node scripts/medir-cpu-turno.mjs [--seg 20] [--solo turno,otro] [--salida <tabla.json>] [--perfil <carpeta>]
//   --app <carpeta>   mide otra compilada de `app/` (la de antes), para correr las dos a la vez con la misma carga
//   --experimento <archivo.js>   corre eso en la página antes de medir
//   node scripts/medir-cpu-turno.mjs --juntar antes1.json,antes2.json,antes3.json despues1.json,…   la tabla de medianas
// Sólo Linux (lee /proc). Una corrida de seis casos tarda unos cuatro minutos: cada turno dura más que su medición.
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const mediana = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const red = (x) => Math.round(x * 10) / 10;
const CASOS = ["quieta", "turno", "otro", "oculta", "gamer", "trabajos"];

if (process.argv.includes("--juntar")) {
  const grupos = process.argv.slice(process.argv.indexOf("--juntar") + 1).map((g) => g.split(",").map((f) => JSON.parse(readFileSync(f, "utf8"))));
  for (const c of CASOS)
    for (const k of ["ventana", "dibujo", "main", "motor", "dibujos_s", "cuadros_s", "react_s", "script_ms_s", "estilo_ms_s"]) {
      const v = grupos.map((g) => mediana(g.filter((r) => r.casos[c]).map((r) => r.casos[c][k] ?? 0)));
      if (v.some((x) => x !== undefined)) console.log(`${c.padEnd(9)} ${k.padEnd(12)} ${v.map((x) => String(x).padStart(7)).join("  →")}`);
    }
  for (const g of grupos) console.log(`carga de la PC: ${g.map((r) => r.carga.join("–")).join(", ")}`);
  process.exit(0);
}

const { ELECTRON, lanzarElectron } = await import("./electron-aislado.mjs");
const APP = path.resolve(arg("--app", path.join(import.meta.dirname, "..")));
const SEG = Number(arg("--seg", "20"));
const SEG_TRAZA = 5;
const SOLO = arg("--solo", "").split(",").filter(Boolean);
const SALIDA = arg("--salida", "");
const PERFIL = arg("--perfil", "");
const va = (c) => !SOLO.length || SOLO.includes(c);
for (const f of ["dist/index.html", "dist-electron/motor.js"])
  if (!existsSync(path.join(APP, f))) {
    console.error("falta el build (npm run build)");
    process.exit(2);
  }
if (PERFIL) mkdirSync(PERFIL, { recursive: true });
// Si algo se cuelga, corta: seis casos tardan unos cuatro minutos.
setTimeout(() => (console.error("medir-cpu-turno: no terminó a tiempo"), process.exit(124)), (SEG + 45) * CASOS.length * 1000).unref();
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------------------------------------ datos inventados
const tmp = mkdtempSync(path.join(os.tmpdir(), "cpu-turno-"));
const [home, estado, paState, run, tableroDir, bin] = ["home", "estado", "pa", "run", "tablero", "bin"].map((d) => path.join(tmp, d));
const claude = path.join(home, ".claude");
for (const d of [estado, paState, run, tableroDir, bin, path.join(home, ".config", "trama"), path.join(home, ".local", "bin")]) mkdirSync(d, { recursive: true });
chmodSync(run, 0o700);
const bajar = [];
process.on("exit", () => {
  for (const p of bajar) try { p.kill("SIGKILL"); } catch {}
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1));

const FRASE = "el motor lee el transcript por partes y guarda sólo lo que hace falta para mostrar la conversación de cada chat abierto. ";
const texto = (n) => FRASE.repeat(Math.ceil(n / FRASE.length)).slice(0, n);
const ahora = Math.floor(Date.now() / 1000);
const PROYS = Array.from({ length: 6 }, (_, i) => ({ name: `proy${i}`, path: path.join(home, "Proyectos", `proy${i}`), desc: `Proyecto ${i}` }));
for (const p of PROYS) {
  mkdirSync(p.path, { recursive: true });
  const g = (...a) => spawnSync("git", ["-c", "user.name=x", "-c", "user.email=x@x", ...a], { cwd: p.path, env: { PATH: process.env.PATH, HOME: home }, windowsHide: true });
  g("init", "-q", "-b", "main");
  g("commit", "-q", "--allow-empty", "-m", "base");
}
writeFileSync(path.join(paState, "eventos.jsonl"), "");
writeFileSync(path.join(tmp, "registry.json"), JSON.stringify({ projects: PROYS }));
const carpetaDe = (cwd) => path.join(claude, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
function transcript(sid, cwd, vueltas) {
  mkdirSync(carpetaDe(cwd), { recursive: true });
  const f = path.join(carpetaDe(cwd), `${sid}.jsonl`);
  let padre = null;
  let t = Date.now() - 7200_000;
  let todo = "";
  const linea = (o) => {
    const uuid = randomUUID();
    todo += JSON.stringify({ sessionId: sid, cwd, version: "2.0.0", isSidechain: false, userType: "external", ...o, uuid, parentUuid: padre, timestamp: new Date((t += 900)).toISOString() }) + "\n";
    padre = uuid;
  };
  const usage = { input_tokens: 4, cache_creation_input_tokens: 900, cache_read_input_tokens: 80_000, output_tokens: 700 };
  const asistente = (content) => linea({ type: "assistant", message: { id: `msg_${randomUUID()}`, model: "claude-opus-5-6", role: "assistant", content: [content], usage } });
  for (let v = 0; v < vueltas; v++) {
    linea({ type: "user", message: { role: "user", content: `pedido ${v + 1}: ${texto(200)}` } });
    for (let h = 0; h < 4; h++) {
      const id = `toolu_${randomUUID().replaceAll("-", "")}`;
      asistente({ type: "tool_use", id, name: "Bash", input: { command: `grep -n algo src/archivo-${h}.ts`, description: "Busca algo" } });
      linea({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: texto(3000) }] }, toolUseResult: { stdout: texto(3000) } });
    }
    asistente({ type: "text", text: `## Parte ${v + 1}\n\n${texto(500)}\n\n- **uno**: ${texto(60)}\n- dos: \`src/archivo.ts\`\n\n\`\`\`ts\nexport const parte${v} = (x: number) => x + ${v};\n\`\`\`\n\n${texto(300)}` });
  }
  writeFileSync(f, todo);
  return f;
}
const chats = Array.from({ length: 24 }, (_, i) => ({ sid: randomUUID(), i, cwd: PROYS[i % PROYS.length].path }));
for (const c of chats) transcript(c.sid, c.cwd, 25);
writeFileSync(path.join(estado, "lideres.json"), JSON.stringify({ version: 1, lideres: chats.map((c) => ({ sid: c.sid, nombre: `chat-${c.i}`, modelo: "claude-opus-5-6", effort: "high", creado: ahora - 86400, ultimo: ahora - 60 - c.i * 60, cache_ttl_s: 3600, modo: "bypassPermissions", cwd: c.cwd })) }));
writeFileSync(path.join(estado, "preferencias.json"), JSON.stringify({ version: 1, effort: {}, idioma: "es", letra: 14, fuente: "geist", bienvenida: true, novedades: JSON.parse(readFileSync(path.join(APP, "package.json"), "utf8")).version, consumo: true, autoIntegrar: false, limpieza: { auto: false } }));

// Una corrida vieja por proyecto: el motor mira las carpetas que ya están cuando arranca.
for (const [i, p] of PROYS.entries()) {
  const d = path.join(paState, p.name);
  mkdirSync(d, { recursive: true });
  const id = `20260101-10000${i}-${80000 + i}`;
  writeFileSync(path.join(d, `${id}.hilo`), `tarea=Vieja ${i}\ntitulo=Vieja ${i}\nmodelo=claude-sonnet-5-6\neffort=high\ninicio=${ahora - 90000}\n`);
  writeFileSync(path.join(d, `${id}.listo`), "rc=0\n");
}

const guion = (f, cuerpo) => writeFileSync(f, `#!/bin/sh\n${cuerpo}\n`, { mode: 0o755 });
const cli = (n) => `ELECTRON_RUN_AS_NODE=1 exec "${ELECTRON}" "${path.join(APP, "dist-electron", "cli", `${n}.js`)}" "$@"`;
const tableroCmd = path.join(tmp, "tablero.sh");
guion(tableroCmd, cli("tablero"));
guion(path.join(home, ".local", "bin", "pa"), cli("pa"));
// El modo juego de prueba: el archivo dice si está prendido, y lo leen los dos comandos por los que Trama podría enterarse.
const juego = path.join(tmp, "juego");
guion(path.join(tmp, "tope-juego"), `[ -e "${juego}" ] && echo '{"estado":"si"}' || echo '{"estado":"no"}'`);
guion(path.join(bin, "modo"), `[ -e "${juego}" ] && a=true || a=false; echo "{\\"modos\\":[{\\"gaming\\":{\\"activo\\":$a}}]}"`);

const env = {
  PATH: [path.join(home, ".local", "bin"), bin, ...(process.env.PATH ?? "").split(":").filter((d) => !d.startsWith(os.homedir()))].join(":"),
  LANG: process.env.LANG ?? "C.UTF-8",
  HOME: home,
  XDG_RUNTIME_DIR: run,
  HILOS_STATE: estado,
  HILOS_LOCAL: path.join(run, "trama"),
  HILOS_FIXTURES: "0",
  HILOS_SESIONES: path.join(tmp, "sesiones"),
  CLAUDE_CONFIG_DIR: claude,
  PA_STATE: paState,
  PA_PROJ: path.join(claude, "projects"),
  PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
  TABLERO_DIR: tableroDir,
  TABLERO_VISTA: path.join(tableroDir, "vista.json"),
  HILOS_TABLERO: tableroCmd,
  HILOS_CLAUDE: path.join(APP, "scripts", "claude-falso.mjs"),
  HILOS_NPM: path.join(APP, "scripts", "npm-falso.sh"),
  HILOS_AGY: "/nonexistent/agy",
  HILOS_TAILSCALE: "/bin/false",
  HILOS_VRAM: "/bin/false",
  TRAMA_TOPE_JUEGO: path.join(tmp, "tope-juego"),
  // «novela» son ~540 palabras: el turno dura lo que la medición, el trazado y un margen.
  TRAMA_FALSO_TOKEN_MS: String(Math.max(20, Math.ceil(((SEG + SEG_TRAZA + 7) * 1000) / 540))),
  HILOS_BUILD: tmp,
};

// ------------------------------------------------------------------------------------------------ procesos
const motor = lanzarElectron([path.join(APP, "dist-electron", "motor.js")], { env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["ignore", "ignore", "pipe"] });
bajar.push(motor);
let errMotor = "";
motor.stderr.on("data", (d) => (errMotor = (errMotor + d).slice(-3000)));
const sock = path.join(run, "trama", "motor.sock");
for (let i = 0; !existsSync(sock) || !existsSync(path.join(estado, "dueno")); i++) {
  if (i > 600 || motor.exitCode !== null) throw new Error(`el motor no arrancó: ${errMotor}`);
  await dormir(50);
}
const azar = Math.floor(Math.random() * 300);
const [PUERTO, INSPECTOR] = [9300 + azar, 9650 + azar];
const ventana = lanzarElectron([`--inspect=127.0.0.1:${INSPECTOR}`, APP, `--remote-debugging-port=${PUERTO}`], { env: { ...env, TRAMA_AISLAR: "1", HILOS_PERFIL: path.join(tmp, "perfil"), HILOS_BANDEJA: "0", HILOS_TAM: "1600 1000" }, stdio: "ignore" });
bajar.push(ventana);

async function devtools(puerto, cual) {
  let url = null;
  for (let i = 0; i < 600 && !url; i++) {
    try {
      url = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find(cual)?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await dormir(50);
  }
  if (!url) throw new Error("la ventana no abrió el puerto de DevTools");
  const ws = new WebSocket(url);
  await new Promise((ok, mal) => (ws.addEventListener("open", ok, { once: true }), ws.addEventListener("error", mal, { once: true })));
  let n = 0;
  const pend = new Map();
  const oyentes = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) (pend.get(m.id)(m), pend.delete(m.id));
    else oyentes.get(m.method)?.(m.params);
  });
  const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
  const evaluar = async (expression, extra = {}) => {
    const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, ...extra });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error al evaluar");
    return r.result?.result?.value;
  };
  return { cdp, evaluar, oir: (m, f) => oyentes.set(m, f), en: (fn, ...a) => evaluar(`(${fn})(...${JSON.stringify(a)})`) };
}
const pagina = await devtools(PUERTO, (t) => t.type === "page" && t.url.startsWith("file:"));
const principal = await devtools(INSPECTOR, () => true);
// Sin emular el foco: esa emulación también hace pasar por visible una ventana escondida.
const enMain = (js) => principal.evaluar(js, { includeCommandLineAPI: true });
const enVentana = (js) => enMain(`{ const { BrowserWindow } = process.getBuiltinModule("module").createRequire(process.cwd() + "/")("electron"); const v = BrowserWindow.getAllWindows()[0]; ${js} }`);
await enVentana("v.show(); v.focus()");
await pagina.cdp("Page.enable");
// Los commits de React: el gancho de sus DevTools también lo llama la versión de producción.
await pagina.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `window.__react = 0; window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), inject: () => 1, onCommitFiberRoot: () => void window.__react++, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {} };` });
await pagina.cdp("Page.reload");
async function hasta(fn, seg, ...a) {
  for (let i = 0; i < seg * 10; i++) {
    if (await pagina.en(fn, ...a).catch(() => null)) return true;
    await dormir(100);
  }
  throw new Error(`no llegó: ${fn}`);
}
await hasta(() => [...document.querySelectorAll("[data-lider]")].some((x) => x.offsetWidth > 0), 30);
await pagina.en(() => void setInterval(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Desactivar guías")?.click(), 300));
await dormir(1500);

const punto = (sel) => pagina.en((s) => {
  const e = [...document.querySelectorAll(s)].find((x) => x.offsetWidth > 0);
  if (!e) return null;
  e.scrollIntoView({ block: "nearest" });
  const r = e.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, sel);
async function clic(sel) {
  const p = await punto(sel);
  if (!p) throw new Error(`no está ${sel}`);
  for (const [type, extra] of [["mouseMoved", {}], ["mousePressed", { button: "left", clickCount: 1 }], ["mouseReleased", { button: "left", clickCount: 1 }]]) await pagina.cdp("Input.dispatchMouseEvent", { type, ...p, ...extra });
}
const abrir = async (c) => {
  await clic(`[data-lider="${c.sid}"]`);
  await hasta((s) => !!document.querySelector(`[data-lider="${s}"]`) && [...document.querySelectorAll(".conv-zona")].some((z) => z.offsetWidth > 0), 15, c.sid);
  await dormir(800);
};
const novela = async (c) => {
  await abrir(c);
  await clic(".caja textarea, .hilo textarea");
  await pagina.cdp("Input.insertText", { text: "novela" });
  await dormir(200);
  await pagina.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", text: "\r", windowsVirtualKeyCode: 13 });
  await pagina.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter" });
  await hasta(() => [...document.querySelectorAll(".conv-zona")].some((z) => z.offsetWidth > 0 && z.textContent.includes("La huerta del fondo")), 20);
  // Lejos de la caja y de la lista: que el puntero encima no cuente.
  await pagina.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 800, y: 2 });
};

// ------------------------------------------------------------------------------------------------ medir
/** CPU en ms (usuario + sistema): la del motor con sus hijos, y la de la ventana por tipo de proceso. */
function cpu() {
  const st = new Map();
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const s = readFileSync(`/proc/${d}/stat`, "utf8");
      st.set(Number(d), s.slice(s.lastIndexOf(")") + 2).split(" "));
    } catch {}
  }
  const r = { ventana: 0, dibujo: 0, main: 0, motor: 0 };
  for (const [pid, c] of st) {
    let raiz = pid;
    for (let k = 0; k < 12 && raiz > 1 && raiz !== ventana.pid && raiz !== motor.pid; k++) raiz = Number(st.get(raiz)?.[1] ?? 0);
    const propio = (Number(c[11]) + Number(c[12])) * 10;
    if (raiz === motor.pid) r.motor += propio + (Number(c[13]) + Number(c[14])) * 10;
    else if (raiz === ventana.pid) {
      let tipo = "main";
      try {
        tipo = /--type=([\w-]+)/.exec(readFileSync(`/proc/${pid}/cmdline`, "utf8"))?.[1] ?? "main";
      } catch {}
      r[tipo === "renderer" ? "ventana" : tipo === "gpu-process" ? "dibujo" : "main"] += propio;
    }
  }
  return r;
}
const trazado = [];
let trazadoListo = () => {};
pagina.oir("Tracing.dataCollected", (p) => trazado.push(...p.value));
pagina.oir("Tracing.tracingComplete", () => trazadoListo());
await pagina.cdp("Performance.enable", { timeDomain: "timeTicks" });
const metricas = async () => ({ ...Object.fromEntries((await pagina.cdp("Performance.getMetrics")).result.metrics.map((m) => [m.name, m.value])), react: await pagina.en(() => window.__react), texto: await pagina.en(() => window.__texto ?? 0) });
const casos = {};
// `--experimento <archivo.js>`: corre eso en la página antes de medir (probar una causa sin recompilar); lo que deje en `window.__sale` va al resultado.
const EXPERIMENTO = arg("--experimento", "");
const carga = [red(os.loadavg()[0])];

async function medir(caso) {
  const [a, t] = [cpu(), performance.now()];
  await dormir(SEG * 1000);
  const [b, ms] = [cpu(), performance.now() - t];
  const r = Object.fromEntries(Object.keys(a).map((k) => [k, red(((b[k] - a[k]) * 100) / ms)]));
  // Quién pide los dibujos: aparte, con el trazado prendido.
  await pagina.en(() => {
    window.__texto = 0;
    window.__mira = new MutationObserver(() => void window.__texto++);
    for (const z of document.querySelectorAll(".conv-zona")) window.__mira.observe(z, { childList: true, subtree: true, characterData: true });
  });
  trazado.length = 0;
  if (PERFIL) (await pagina.cdp("Profiler.enable"), await pagina.cdp("Profiler.start"));
  await pagina.cdp("Tracing.start", { traceConfig: { includedCategories: ["devtools.timeline", "disabled-by-default-devtools.timeline.frame", "disabled-by-default-devtools.timeline.invalidationTracking", "cc"], recordMode: "recordContinuously" }, transferMode: "ReportEvents" });
  const [m, t1] = [await metricas(), performance.now()];
  await dormir(SEG_TRAZA * 1000);
  const [n, seg] = [await metricas(), (performance.now() - t1) / 1000];
  await new Promise((ok) => ((trazadoListo = ok), void pagina.cdp("Tracing.end")));
  if (PERFIL) {
    writeFileSync(path.join(PERFIL, `${caso}.cpuprofile`), JSON.stringify((await pagina.cdp("Profiler.stop")).result.profile));
    writeFileSync(path.join(PERFIL, `${caso}.traza.json`), JSON.stringify(trazado));
  }
  const cuenta = (nombre) => red(trazado.filter((e) => e.name === nombre && ["X", "B", "b", "I", "i", "n"].includes(e.ph)).length / seg);
  const por = (k, f = 1) => red(((n[k] - m[k]) * f) / seg);
  const pag = await pagina.en(() => {
    window.__mira.disconnect();
    const anima = {};
    for (const a of document.getAnimations()) if (a.playState === "running") { const k = `${a.id || a.animationName || a.transitionProperty}@${a.effect?.target?.className?.baseVal ?? a.effect?.target?.className}`; anima[k] = (anima[k] ?? 0) + 1; }
    return { oculta: document.hidden, foco: document.hasFocus(), contesta: [...document.querySelectorAll(".conv-zona")].some((z) => z.offsetWidth > 0 && z.textContent.includes("Fin de la novela.")) ? "terminó" : "sigue", anima, ...(window.__sale ? { sale: window.__sale } : {}) };
  });
  casos[caso] = { ...r, dibujos_s: cuenta("LayerTreeHostImpl::PrepareToDraw"), cuadros_s: cuenta("Commit"), pintados_s: cuenta("Paint"), react_s: por("react"), texto_s: por("texto"), script_ms_s: por("ScriptDuration", 1000), estilo_ms_s: por("RecalcStyleDuration", 1000), layout_ms_s: por("LayoutDuration", 1000), tareas_ms_s: por("TaskDuration", 1000), ...pag };
  console.error(caso, JSON.stringify(casos[caso]));
  if (PERFIL && !pag.oculta) writeFileSync(path.join(PERFIL, `${caso}.png`), Buffer.from((await pagina.cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
}
const terminar = () => dormir(5000);

await abrir(chats[0]);
await pagina.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 800, y: 2 });
await dormir(4000);
if (EXPERIMENTO) await pagina.evaluar(readFileSync(EXPERIMENTO, "utf8"));
if (va("quieta")) await medir("quieta");
if (va("turno")) (await novela(chats[1]), await dormir(1000), await medir("turno"), await terminar());
if (va("otro")) (await novela(chats[2]), await abrir(chats[0]), await pagina.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 800, y: 2 }), await dormir(500), await medir("otro"), await terminar());
if (va("oculta")) {
  await novela(chats[3]);
  await enVentana("v.hide()");
  await dormir(1000);
  await medir("oculta");
  await enVentana("v.show()");
  await terminar();
}
if (va("gamer")) {
  writeFileSync(juego, "");
  await novela(chats[4]);
  await enVentana("v.blur()");
  await dormir(1000);
  await medir("gamer");
  await enVentana("v.focus()");
  rmSync(juego);
  await terminar();
}
if (va("trabajos")) {
  const dos = (n) => String(n).padStart(2, "0");
  for (let i = 0; i < 3; i++) {
    const p = PROYS[i];
    const inicio = Math.floor(Date.now() / 1000) - 120 + i;
    const f = new Date(inicio * 1000);
    const id = `${f.getFullYear()}${dos(f.getMonth() + 1)}${dos(f.getDate())}-${dos(f.getHours())}${dos(f.getMinutes())}${dos(f.getSeconds())}-${90000 + i}`;
    const sid = randomUUID();
    const tr = transcript(sid, path.join(tmp, "arboles", `m${i}`), 2);
    const d = path.join(paState, p.name);
    mkdirSync(d, { recursive: true });
    const comun = `modelo=claude-sonnet-5-6\ninicio=${inicio}\njefe=chat-0\njefe_id=${chats[0].sid}\n`;
    writeFileSync(path.join(d, `${id}.hilo`), `tarea=Medir ${i}\ntitulo=Medir ${i}\neffort=high\n${comun}`);
    writeFileSync(path.join(d, `${id}.sid`), `${sid}\n`);
    // Un worker vivo: el proceso existe y su transcript crece cada segundo y medio.
    const cod = `const fs=require("fs");let n=0;setInterval(()=>{const id="toolu_v${i}_"+n++;const b={sessionId:"${sid}",isSidechain:false,timestamp:new Date().toISOString()};fs.appendFileSync(${JSON.stringify(tr)},JSON.stringify({...b,type:"assistant",uuid:id+"a",message:{id,model:"claude-sonnet-5-6",role:"assistant",content:[{type:"tool_use",id,name:"Bash",input:{command:"npm test"}}],usage:{input_tokens:3,output_tokens:90,cache_read_input_tokens:50000}}})+"\\n"+JSON.stringify({...b,type:"user",uuid:id+"r",message:{role:"user",content:[{type:"tool_result",tool_use_id:id,content:"ok ".repeat(800)}]}})+"\\n")},1500)`;
    const w = spawn(process.execPath, ["-e", cod], { stdio: "ignore", windowsHide: true, env: { PATH: env.PATH, HOME: home } });
    bajar.push(w);
    writeFileSync(path.join(paState, `${p.name}-${i}.running`), `pid=${w.pid}\npa_pid=${w.pid}\nproyecto=${p.name}\nid=${id}\nruta=${p.path}\nruta_trabajo=${p.path}\nleer=0\n${comun}sid=${sid}\ntranscript=${tr}\ntarea=Medir ${i}\n`);
    // Como avisa `pa`: el motor relee la lista cuando crece este archivo.
    appendFileSync(path.join(paState, "eventos.jsonl"), JSON.stringify({ t: new Date().toISOString(), ev: "arranca", id, proyecto: p.name }) + "\n");
  }
  await abrir(chats[0]);
  await pagina.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 800, y: 2 });
  await hasta(() => document.body.textContent.includes("Medir 2"), 30).catch(async (e) => {
    const png = path.join(os.tmpdir(), "medir-cpu-turno-trabajos.png");
    writeFileSync(png, Buffer.from((await pagina.cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
    throw new Error(`${e.message} (${png})`);
  });
  await dormir(2500);
  await medir("trabajos");
}
carga.push(red(os.loadavg()[0]));
const json = JSON.stringify({ fecha: new Date().toISOString(), seg: SEG, carga, casos }, null, 1);
if (SALIDA) writeFileSync(SALIDA, json + "\n");
console.log(json);
process.exit(0);
