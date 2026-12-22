#!/usr/bin/env node
// Lo que gasta la ventana mientras un chat trabaja (2026-12-08, laptop con v0.3.42: el renderer 33-38 % de un núcleo y el
// gpu-process 10-12 % durante un turno, con la ventana enfocada). La app offscreen con fixtures (`lider-trabajando` +
// `HILOS_VARIANTE=turno`: un líder con 90 mensajes de historia), manejada por CDP como scripts/prueba-reposo.mjs. La prueba
// le manda al líder un turno inventado, siempre el mismo, por los oyentes del stream (`__turno`, como `alEvento` del main):
// texto en pedazos cada 50 ms (lo que suelta electron/lider.ts, PARCIAL_MS), dos llamadas a herramientas con su salida y un
// mensaje largo con títulos, listas, tablas y bloques de código que sigue creciendo hasta el final. Son dos pasadas del mismo
// turno, cada una con su app recién abierta: con el foco emulado y sin foco (la ventana a la vista con otra cosa delante, un
// juego o el editor: #2440). Cada una mide SEG segundos (default 20): cuadros, dibujos, capas, script, layout, estilo y la CPU de cada proceso (sólo Linux;
// bajo xvfb el gpu-process dibuja por software: el número que vale para la laptop es el del renderer).
// Al final imprime una huella del HTML de la conversación: el mismo turno da la misma huella, y un arreglo que la cambia
// cambió lo que se ve.
// Sale con 1 si pasa un techo (TECHOS). Sin ventanas ni nada de la persona: HOME, estado y perfil temporales.
//   npm run build && xvfb-run -a node scripts/prueba-chat-activo.mjs
//   FOCO=si | FOCO=no: una sola pasada (sin eso, las dos; los archivos de la pasada sin foco terminan en `.sin-foco`);
//   JSON=1: el resultado en una línea por pasada; FOTO=<png>: la captura al final; VISTA=<html>: el HTML de la conversación;
//   HILOS=1: la CPU de cada hilo del renderer; TECHOS=0: sólo mide; EXPERIMENTO=<js>: corre eso antes del turno; PERFIL=<archivo.cpuprofile>: perfila el renderer (CDP Profiler) e imprime las 15 funciones con
//   más tiempo propio.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// Sin FOCO, una pasada de cada una, cada una en su proceso: la conversación arranca igual en las dos.
if (!process.env.FOCO) {
  let peor = 0;
  for (const FOCO of ["si", "no"]) {
    const sufijo = Object.fromEntries(["FOTO", "VISTA", "PERFIL", "TRAZA"].filter((k) => FOCO === "no" && process.env[k]).map((k) => [k, `${process.env[k]}.sin-foco`]));
    const r = spawnSync(process.execPath, [import.meta.filename], { stdio: "inherit", windowsHide: true, env: { ...process.env, ...sufijo, FOCO } });
    peor = Math.max(peor, r.status ?? 1);
  }
  process.exit(peor);
}
const CON_FOCO = process.env.FOCO !== "no";
const PASADA = CON_FOCO ? "con foco" : "sin foco";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-chat-activo-")));
const puerto = 9300 + Math.floor(Math.random() * 600);
const SEG = Number(process.env.SEG ?? 20);
/**
 * Techos del turno activo con foco, holgados para una máquina lenta del CI (ver la medición de abajo): lo que no debe volver es un
 * render por evento (más de 40 cuadros/s) ni el script del render entero del mensaje por cada pedazo de texto.
 */
const TECHOS = { cuadros: 40, script: 250 };
/**
 * Dibujos por segundo sin foco: 15 pasos del latido más lo que cambia aparte (unos 23 medidos). Una sola animación corriendo, aunque
 * no cambie de valor, los lleva a los de la pantalla (60, o 200 a 200 Hz): src/barra/latido-compositor.ts, #2440.
 */
const TECHO_DIBUJOS_SIN_FOCO = 34;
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
    HILOS_CAPTURA: "lider-trabajando",
    // 90 mensajes de historia y el gancho `__turno` (src/datos/fuente.ts, `escenaFija`).
    HILOS_VARIANTE: "turno",
    HILOS_PANTALLA: path.join(tmp, "pantalla"),
    HILOS_PANTALLA_MS: String((SEG + 90) * 1000),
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
/** Si el proceso `pid` desciende del de la app. */
function esDeLaApp(pid) {
  for (let p = pid, n = 0; p > 1 && n < 10; n++) {
    if (p === app.pid) return true;
    const st = readFileSync(`/proc/${p}/stat`, "utf8");
    p = Number(st.slice(st.lastIndexOf(")") + 2).split(" ")[1]);
  }
  return false;
}
/** CPU (ms) de cada hilo del renderer, por nombre (CrRendererMain, Compositor, los de raster…): HILOS=1, sólo Linux. */
function cpuHilosRenderer() {
  const r = {};
  if (!existsSync("/proc/self/stat")) return r;
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const cl = readFileSync(`/proc/${d}/cmdline`, "utf8");
      if (!cl.includes("--type=renderer")) continue;
      if (!esDeLaApp(Number(d))) continue;
      for (const h of readdirSync(`/proc/${d}/task`)) {
        const st = readFileSync(`/proc/${d}/task/${h}/stat`, "utf8");
        const nombre = `${d}:` + st.slice(st.indexOf("(") + 1, st.lastIndexOf(")")).replace(/\d+$/, "#");
        const c = st.slice(st.lastIndexOf(")") + 2).split(" ");
        r[nombre] = (r[nombre] ?? 0) + (Number(c[11]) + Number(c[12])) * 10;
      }
    } catch {}
  }
  return r;
}
/** Una medición de SEG segundos: el trazado (cuadros, dibujos, capas), las métricas y la CPU. */
let perfil = null;
async function medir() {
  trazado.length = 0;
  await cdp("Tracing.start", {
    traceConfig: { includedCategories: ["devtools.timeline", "disabled-by-default-devtools.timeline.frame", "cc"], recordMode: "recordContinuously" },
    transferMode: "ReportEvents",
  });
  const cpu0 = cpuPorTipo();
  const hilos0 = process.env.HILOS ? cpuHilosRenderer() : {};
  const a = await metricas();
  const t0 = performance.now();
  if (process.env.PERFIL) {
    await cdp("Profiler.enable");
    await cdp("Profiler.setSamplingInterval", { interval: 250 });
    await cdp("Profiler.start");
  }
  await espera(SEG * 1000);
  if (process.env.PERFIL) perfil = (await cdp("Profiler.stop")).result.profile;
  const b = await metricas();
  const cpu1 = cpuPorTipo();
  const hilos1 = process.env.HILOS ? cpuHilosRenderer() : {};
  const seg = (performance.now() - t0) / 1000;
  await new Promise((r) => {
    trazadoListo = r;
    void cdp("Tracing.end");
  });
  if (process.env.TRAZA) writeFileSync(process.env.TRAZA, JSON.stringify(trazado));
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
    ...(process.env.HILOS ? { hilos_pct: Object.fromEntries(Object.keys(hilos1).map((k) => [k, +((hilos1[k] - (hilos0[k] ?? 0)) / 10 / seg).toFixed(1)]).filter(([, v]) => v > 0.5)) } : {}),
    cpu_pct: Object.fromEntries(Object.keys(cpu1).filter((k) => cpu1[k] - (cpu0[k] ?? 0) > 0).map((k) => [k, +((cpu1[k] - (cpu0[k] ?? 0)) / 10 / seg).toFixed(1)])),
  };
}
const metricas = async () => Object.fromEntries((await cdp("Performance.getMetrics")).result.metrics.map((m) => [m.name, m.value]));


/**
 * El turno inventado, en pasos de 50 ms (cada paso, los eventos que suelta el main en ese rato). Sin azar: el mismo turno siempre.
 * Corre en la página (sin CDP por evento, que gastaría en el renderer) y deja `__turnoListo` en true al terminar.
 */
function turnoEnPagina(pasos) {
  const modelo = "claude-opus-5-5";
  const t = [];
  let tok = 0;
  const trozos = (texto, n = 16) => {
    const r = [];
    let k = 0;
    while (k < texto.length) {
      let f = Math.min(texto.length, k + n);
      while (f < texto.length && f < k + n + 12 && !/\s/.test(texto[f])) f++;
      r.push(texto.slice(k, f));
      k = f;
    }
    return r;
  };
  const escribir = (mid, texto) => {
    t.push([{ tipo: "hace", hace: { que: "escribiendo", nombre: null, detalle: null } }, { tipo: "tokens", salida: 3, nuevo: true }]);
    trozos(texto).forEach((x, k) => {
      const ev = [{ tipo: "parcial", texto: x }];
      if (k % 20 === 19) ev.push({ tipo: "tokens", salida: (tok += 4 * 20), nuevo: false });
      t.push(ev);
    });
    return { tipo: "mensaje", mid, texto, herramientas: [], modelo };
  };
  const herramienta = (mid, cierre, nombre, entrada, detalle, id, salida, espera) => {
    const det = [{ nombre, entrada, id }];
    t.push([cierre, { tipo: "mensaje", mid, texto: "", herramientas: [`${nombre}: ${detalle}`], modelo, det }, { tipo: "hace", hace: { que: "herramienta", nombre, detalle, ...(entrada.description ? { desc: entrada.description } : {}) } }]);
    for (let k = 0; k < espera; k++) t.push([]);
    t.push([{ tipo: "resultado", id, texto: salida, error: false }]);
  };
  const a = escribir(
    "m1",
    "Miro primero cómo llega el stream a la ventana y qué se vuelve a dibujar con cada pedazo.\n\n- `vivo.ts` junta los eventos del líder.\n- `Lider.tsx` arma la lista de mensajes.\n- La barra escucha sólo el estado.\n",
  );
  const leido = Array.from({ length: 40 }, (_, k) => `${k + 1}\texport function paso${k}(x: number) { return x + ${k}; }`).join("\n");
  herramienta("m1", a, "Read", { file_path: "/home/ana/trama/app/src/hilo/vivo.ts" }, "src/hilo/vivo.ts", "toolu_c1", leido, 16);
  const b = escribir(
    "m2",
    'El reductor copia el texto entero en cada pedazo:\n\n```ts\ncase "parcial":\n  return { ...e, parcial: e.parcial + ev.texto };\n```\n\nCorro los tests de esa parte antes de tocar nada.\n',
  );
  const salida = Array.from({ length: 30 }, (_, k) => `ok ${k + 1} - vivo: caso ${k + 1} (${(k * 7) % 40} ms)`).join("\n") + "\n# tests 30\n# pass 30\n# fail 0";
  herramienta("m2", b, "Bash", { command: "npm test -- tests/vivo.test.ts", description: "Corre los tests del stream" }, "npm test -- tests/vivo.test.ts", "toolu_c2", salida, 24);
  const seccion = (k) =>
    [
      `## ${k + 1}. Lo que pasa en la parte ${k + 1}`,
      "",
      `Con cada pedazo de texto el **render** vuelve a pasar por \`Texto.tsx\` y por el *markdown* entero; en la parte ${k + 1} eso suma.`,
      "",
      `- Primero se juntan los eventos del paso ${k + 1}.`,
      "- Después se dibuja una sola vez por cuadro.",
      "- La lista de mensajes viejos no cambia.",
      "",
      "```ts",
      `export function medir${k}(eventos: Evento[]): number {`,
      "  let total = 0;",
      `  for (const e of eventos) total += e.texto.length * ${k + 2};`,
      "  return total;",
      "}",
      "```",
      "",
      ...(k % 2 === 0 ? ["| Parte | Antes | Después |", "| --- | --- | --- |", `| ${k + 1} | ${30 + k} % | ${12 + k} % |`, `| ${k + 2} | ${28 + k} % | ${11 + k} % |`, ""] : []),
      `> Nota ${k + 1}: nada de esto cambia lo que se ve.`,
      "",
    ].join("\n");
  escribir("m3", Array.from({ length: 30 }, (_, k) => seccion(k)).join("\n"));
  const lista = t.slice(0, pasos);
  window.__turnoListo = false;
  let k = 0;
  const id = setInterval(() => {
    for (const ev of lista[k++] ?? []) window.__turno(ev);
    if (k >= lista.length) {
      clearInterval(id);
      window.__turnoListo = true;
    }
  }, 50);
  return lista.length;
}

/** Las 15 funciones con más tiempo propio del perfil (`archivo:línea función`). */
function masCaras(p) {
  const nodos = new Map(p.nodes.map((x) => [x.id, x]));
  const propio = new Map();
  const dt = p.timeDeltas;
  for (let k = 0; k < p.samples.length; k++) {
    const f = nodos.get(p.samples[k]).callFrame;
    const clave = `${f.functionName || "(anónima)"} ${f.url ? path.basename(f.url) : ""}:${f.lineNumber + 1}`;
    propio.set(clave, (propio.get(clave) ?? 0) + (dt[k + 1] ?? 0));
  }
  const total = [...propio.values()].reduce((a, b) => a + b, 0);
  return [...propio.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([k, us]) => `${((us / total) * 100).toFixed(1).padStart(5)} %  ${(us / 1000).toFixed(0).padStart(6)} ms  ${k}`);
}

let codigo = 0;
try {
  // Desde 2026-12-14 el trabajo de un turno se pliega en una línea (`.trabajo`) y la tarjeta de actividad (`.tv`) sólo existe mientras
  // llegan eventos del turno: no hay ninguna antes de empezar, así que se espera la conversación y el gancho, no la tarjeta.
  if (!(await hasta(() => !!document.querySelector(".conv-zona") && typeof window.__turno === "function", 20))) throw new Error("no apareció la conversación o el gancho __turno");
  // Que termine de acomodarse (fuentes y la historia). espera-justificada: el turno arranca con la vista quieta, no hay condición que esperar.
  await espera(2500);
  await cdp("Performance.enable", { timeDomain: "timeTicks" });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: CON_FOCO });
  const ok = (cond, que) => {
    console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
    if (!cond) codigo = 1;
  };
  if (process.env.EXPERIMENTO) console.error(JSON.stringify(await en(new Function(process.env.EXPERIMENTO))));
  // Como quien mira el chat mientras trabaja: al fondo, así la vista sigue lo que llega (src/hilo/seguir.ts).
  const abajoAntes = await en(async () => {
    const z = document.querySelector(".conv-zona");
    if (!z) return null;
    z.scrollTop = z.scrollHeight;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return Math.round(z.scrollHeight - z.scrollTop - z.clientHeight);
  });
  ok(abajoAntes !== null && abajoAntes <= 4, `la vista arranca al fondo (falta ${abajoAntes} px)`);
  // Un segundo de turno antes de medir y uno después: la medición cae entera con el turno andando.
  const pasos = (SEG + 2) * 20;
  const hay = await cdp("Runtime.evaluate", { expression: `(${turnoEnPagina})(${pasos})`, returnByValue: true });
  ok(hay.result?.result?.value === pasos, `el turno tiene ${hay.result?.result?.value} pasos de 50 ms (${pasos})`);
  // espera-justificada: el segundo de turno antes de medir.
  await espera(1000);
  const r = await medir();
  r.foco = await en(() => document.hasFocus());
  ok(await hasta(() => window.__turnoListo === true, 15), "el turno terminó de llegar");
  // Lo que se ve al final: el HTML de la conversación sin la tarjeta de actividad (su reloj y sus íconos cambian solos).
  // espera-justificada: que se dibuje el último pedazo.
  await espera(500);
  const vista = await en(() => {
    const c = document.querySelector(".conv")?.cloneNode(true);
    if (!c) return null;
    c.querySelectorAll(".tv").forEach((x) => x.remove());
    const z = document.querySelector(".conv-zona");
    return { html: c.innerHTML, letras: c.textContent.length, abajo: z ? Math.round(z.scrollHeight - z.scrollTop - z.clientHeight) : null };
  });
  r.huella = vista ? createHash("sha256").update(vista.html).digest("hex").slice(0, 12) : null;
  r.letras = vista?.letras ?? 0;
  r.abajo = vista?.abajo ?? null;
  if (process.env.FOTO) writeFileSync(process.env.FOTO, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  if (process.env.VISTA) writeFileSync(process.env.VISTA, vista?.html ?? "");
  console.log(process.env.JSON ? JSON.stringify(r) : `${PASADA}: ${JSON.stringify(r)}`);
  if (perfil) {
    writeFileSync(process.env.PERFIL, JSON.stringify(perfil));
    console.log(masCaras(perfil).join("\n"));
  }
  ok(r.foco === CON_FOCO, `${PASADA}: document.hasFocus() da ${r.foco}`);
  ok(r.abajo !== null && r.abajo <= 4, `la vista sigue el turno al fondo (falta ${r.abajo} px)`);
  ok(r.letras > 5000, `la conversación muestra el turno (${r.letras} letras)`);
  if (process.env.TECHOS !== "0") {
    ok(r.cuadros_s <= TECHOS.cuadros, `${r.cuadros_s} cuadros/s (techo ${TECHOS.cuadros})`);
    ok(r.script_ms_s <= TECHOS.script, `${r.script_ms_s} ms de script por segundo (techo ${TECHOS.script})`);
    if (!CON_FOCO) ok(r.dibujos_s <= TECHO_DIBUJOS_SIN_FOCO, `sin foco: ${r.dibujos_s} dibujos/s (techo ${TECHO_DIBUJOS_SIN_FOCO}; con una animación corriendo, 60)`);
  }
} catch (e) {
  console.error(`FALLA: ${e.message}`);
  codigo = 1;
}
fin();
process.exit(codigo);
