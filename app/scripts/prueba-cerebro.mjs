#!/usr/bin/env node
// El logo que se hace cerebro (src/hilo/cerebro), en la app compilada y sin pantalla (`captura=cerebro-demo`), a 412 px y en PC,
// con tema oscuro y claro. Comprueba:
//   - cada empresa muestra un dibujo distinto pensando, en los tres tamaños;
//   - `vuelve` y `sale` dejan el mismo SVG que `Logo` y los mismos píxeles que antes de animar, y avisan con `onFin`;
//   - `entra` queda pensando; con movimiento reducido (sistema o `body.quieto`) no anima nada;
//   - nodos por copia (< 15), la tarea más larga al armar los 27 cerebros (< 50 ms) y, con 20 mini pensando, los recálculos de
//     estilo por segundo (< 5); fuera de la vista no se anima.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-cerebro.mjs
//   FOTOS=<carpeta>: deja una captura de cada tema (PC y celular) y el GIF del celular (necesita ffmpeg).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = carpetaTemporal("trama-cerebro-");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const puerto = 9300 + Math.floor(Math.random() * 600);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

const casa = path.join(tmp, "casa");
mkdirSync(casa);
const env = { ...process.env };
for (const k of ["CLAUDE_CONFIG_DIR", "PA_STATE", "PROYECTOS_REGISTRY", "TABLERO_DIR", "TABLERO_VISTA"]) delete env[k];
const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
  env: {
    ...env,
    HOME: casa,
    XDG_CONFIG_HOME: path.join(casa, ".config"),
    XDG_DATA_HOME: path.join(casa, ".local/share"),
    XDG_CACHE_HOME: path.join(casa, ".cache"),
    XDG_STATE_HOME: path.join(casa, ".local/state"),
    HILOS_STATE: path.join(tmp, "estado"),
    HILOS_PERFIL: path.join(tmp, "perfil"),
    HILOS_AISLAR_PERMITE: path.resolve(raiz, "..", "motor"),
    HILOS_CAPTURA: "cerebro-demo",
    HILOS_PANTALLA: path.join(tmp, "pantalla"),
    HILOS_PANTALLA_MS: "600000",
    HILOS_TAM: "1600 1000",
    HILOS_ESCALA: "1",
    HILOS_IDIOMA: "es",
  },
  stdio: process.env.VERBOSO ? "inherit" : "ignore",
});
process.on("exit", () => app.kill("SIGKILL"));

async function conectar() {
  for (let i = 0; i < 300; i++) {
    try {
      const p = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page");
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
    pend.set(++n, r);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const en = async (fn, ...args) => {
  const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
  return r.result?.result?.value;
};
const hasta = async (que, fn, ...args) => {
  for (let i = 0; i < 300; i++) {
    const v = await en(fn, ...args).catch(() => null);
    if (v) return v;
    await espera(40);
  }
  throw new Error(`no llegó: ${que}`);
};

await cdp("Page.enable");
await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
const medida = async ([width, height], escala, mobile) => {
  await cdp("Emulation.setTouchEmulationEnabled", mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
  await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: escala, mobile });
};
const menosMovimiento = (si) => cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: si ? "reduce" : "no-preference" }] });
const cargar = async (variante = "") => {
  const u = new URL(await en(() => location.href));
  u.searchParams.set("captura", "cerebro-demo");
  u.searchParams.set("variante", variante);
  await en(() => (window.__vieja = true));
  await cdp("Page.navigate", { url: u.href });
  await hasta("la muestra", () => !window.__vieja && !!document.querySelector(".cbdemo .cb"));
};
const tema = (t) => en((t) => (document.documentElement.dataset.tema = t), t);
const poner = (e) => en((e) => document.querySelector(`[data-estado="${e}"]`).click(), e);
const pensando = () => hasta("los 27 pensando", () => document.querySelectorAll(".cbdemo-fila .cb[data-e=piensa] > .cb-ent").length === 27);
const foto = async () => (await cdp("Page.captureScreenshot", { format: "png" })).result.data;
/** Los recortes de cada caja de `sel`, en píxeles de la pantalla. */
const cajas = (sel) => en((sel) => [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).map((r) => [r.x, r.y, r.width, r.height].map((v) => Math.round(v * devicePixelRatio))), sel);
/** Qué fracción de píxeles cambia entre dos recortes, de una captura o de dos (se compara adentro de la página). */
const comparar = (pngA, pngB, pares) =>
  en(
    async (pngs, pares) => {
      const lienzos = await Promise.all(
        pngs.map(async (png) => {
          const img = new Image();
          img.src = `data:image/png;base64,${png}`;
          await img.decode();
          const c = document.createElement("canvas");
          [c.width, c.height] = [img.width, img.height];
          const g = c.getContext("2d", { willReadFrequently: true });
          g.drawImage(img, 0, 0);
          return g;
        }),
      );
      return pares.map(([a, b]) => {
        const [x, y] = [lienzos[0].getImageData(...a).data, lienzos[1].getImageData(...b).data];
        let n = 0;
        for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 24) n++;
        return (n * 4) / x.length;
      });
    },
    [pngA, pngB],
    pares,
  );
const diferencias = (png, pares) => comparar(png, png, pares);
const diferencias2 = (antes, despues, cajas) => comparar(antes, despues, cajas.map((c) => [c, c]));

const VISTAS = { celular: [[412, 900], 2, true], pc: [[1600, 900], 1, false] };
const EMPRESAS = ["anthropic", "google", "agy", "openai", "grok", "opencode", "local", "ollama", "dsh"];
const TAMS = ["grande", "chico", "mini"];

for (const [vista, m] of Object.entries(VISTAS))
  for (const t of ["grafito", "claro"]) {
    const donde = `${vista} ${t === "claro" ? "claro" : "oscuro"}`;
    await medida(...m);
    // El logo de siempre en cada caja, antes de animar nada. Se compara cada caja consigo misma: en el celular (escala 2) Chromium
    // no dibuja igual el mismo SVG en dos lugares de la pantalla (bordes suavizados distintos).
    await cargar();
    await tema(t);
    await espera(400);
    const antes = await foto();
    const logos = await cajas(".cbdemo-fila .cb");
    const dibujos = () => en(() => [...document.querySelectorAll(".cbdemo-fila")].every((f) => {
      const limpio = (n) => n.innerHTML.replace(/(id="|url\(#)[^")]+/g, "$1x");
      const [cbs, refs] = [f.querySelectorAll(".cb"), f.querySelectorAll(".cbdemo-ref")];
      return [...cbs].every((c, i) => limpio(c) === limpio(refs[i]));
    }));
    ok(await dibujos(), `${donde}: en reposo cada caja tiene el mismo SVG que Logo`);
    await menosMovimiento(true); // quieto: sin la luz que recorre, la comparación entre empresas es de la forma
    await poner("piensa");
    await pensando();
    await espera(200);
    let png = await foto();
    const cerebros = await cajas(".cbdemo-fila .cb");
    for (let k = 0; k < 3; k++) {
      const pares = [];
      for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) pares.push([cerebros[i * 3 + k], cerebros[j * 3 + k]]);
      const d = await diferencias(png, pares);
      const min = Math.min(...d);
      const [a, b] = pares[d.indexOf(min)].map((c) => EMPRESAS[Math.floor(cerebros.findIndex((x) => x.join() === c.join()) / 3)]);
      ok(min > 0.02, `${donde} ${TAMS[k]}: los nueve dibujos son distintos (los más parecidos, ${a} y ${b}: ${(min * 100).toFixed(1)} % de píxeles)`);
    }
    // En movimiento: entra queda pensando, y vuelve y sale dejan el logo de siempre.
    await menosMovimiento(false);
    await poner("logo");
    await hasta("logo", () => !document.querySelector(".cbdemo-fila .cb > i"));
    for (const [estado, fines] of [["entra", 27], ["vuelve", 54], ["sale", 81]]) {
      if (estado !== "entra") {
        await poner("piensa");
        await pensando();
      }
      await poner(estado);
      const fin = await hasta(`${estado} termina`, (f) => Number(document.querySelector("output").dataset.fines) === f, fines).catch(() => false);
      ok(fin, `${donde}: ${estado} avisa con onFin en las 27`);
      if (estado === "entra") ok(await en(() => document.querySelectorAll(".cbdemo-fila .cb[data-e=piensa] > .cb-ent").length === 27), `${donde}: entra queda pensando`);
      else {
        await espera(150);
        ok(await dibujos(), `${donde}: ${estado} deja el mismo SVG que Logo`);
        const d = await diferencias2(antes, await foto(), logos);
        const mal = d.flatMap((x, i) => (x ? [`${EMPRESAS[Math.floor(i / 3)]} ${TAMS[i % 3]} ${(x * 100).toFixed(2)} %`] : []));
        ok(!mal.length, `${donde}: ${estado} deja los píxeles del logo de antes (27 comparados${mal.length ? `; distintos: ${mal.join(", ")}` : ", 0 píxeles distintos"})`);
      }
    }
    if (fotos) {
      await poner("piensa");
      await pensando();
      // PC a escala 1; el celular, también (las reglas de capturas piden ESCALA=1).
      await medida(m[0], 1, m[2]);
      await espera(400);
      writeFileSync(path.join(fotos, `${vista}-${t === "claro" ? "claro" : "oscuro"}.png`), Buffer.from(await foto(), "base64"));
    }
  }

// Movimiento reducido: el sistema y `body.quieto`.
await medida([412, 900], 1, true);
for (const [que, prender] of [
  ["menos movimiento del sistema", () => menosMovimiento(true)],
  ["body.quieto", () => en(() => document.body.classList.add("quieto"))],
]) {
  await menosMovimiento(false);
  await cargar();
  await prender();
  await poner("entra");
  await hasta("entra quieto", () => Number(document.querySelector("output").dataset.fines) === 27);
  // Los 27 dibujos se arman de a poco: en una máquina lenta tardan más. Después, el rato en que algo podría ponerse a andar.
  await hasta("los 27 cerebros", () => document.querySelectorAll(".cbdemo-fila .cb[data-e=piensa] > .cb-ent").length === 27).catch(() => {});
  await espera(700);
  const r = await en(() => ({ animaciones: document.getAnimations().filter((a) => a.playState === "running").length, pensando: document.querySelectorAll(".cbdemo-fila .cb[data-e=piensa] > .cb-ent").length }));
  ok(r.animaciones === 0 && r.pensando === 27, `${que}: cerebro quieto y nada animado (${r.animaciones} animaciones, ${r.pensando} cerebros)`);
  await poner("vuelve");
  ok(await hasta("vuelve quieto", () => !document.querySelector(".cbdemo-fila .cb > i")), `${que}: fuera de pensar, el logo`);
}
await menosMovimiento(false);

// Peso: nodos por copia y la tarea más larga al armar los 27 de una.
await cargar();
await en(() => document.body.classList.remove("quieto"));
await espera(500);
await cdp("Tracing.start", { traceConfig: { includedCategories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "__metadata"] }, transferMode: "ReportEvents" });
await poner("piensa");
await pensando();
await espera(500);
const listo = new Promise((r) => (trazadoListo = r));
await cdp("Tracing.end");
await listo;
const principales = new Set(trazado.filter((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain").map((e) => `${e.pid} ${e.tid}`));
// `tdur`: lo que trabajó el hilo. El reloj (`dur`) suma lo que esperó por un servidor cargado.
const tareas = trazado.filter((e) => e.name === "RunTask" && principales.has(`${e.pid} ${e.tid}`) && e.dur).map((e) => (e.tdur ?? e.dur) / 1000);
const larga = Math.max(...tareas);
ok(tareas.length > 0 && larga < 50, `tarea más larga al armar 27 cerebros: ${larga.toFixed(1)} ms (${tareas.length} tareas medidas)`);
const nodos = await en(() => Math.max(...[...document.querySelectorAll(".cbdemo-fila .cb")].map((c) => 1 + c.querySelectorAll("*").length)));
ok(nodos < 15, `nodos de DOM por copia pensando: ${nodos}`);
const imagenes = await en(() => new Set([...document.querySelectorAll(".cb > i")].map((i) => i.getAttribute("style"))).size);
ok(imagenes === 54, `cada cerebro se arma una vez y se comparte: ${imagenes} tiras distintas para 27 cerebros (ida y vida)`);

// Veinte mini pensando: el hilo principal no trabaja.
await cargar("veinte");
await hasta("veinte pensando", () => document.querySelectorAll(".cb > .cb-vida-mueve").length === 20);
await espera(1500);
await cdp("Performance.enable");
const metricas = async () => Object.fromEntries((await cdp("Performance.getMetrics")).result.metrics.map((x) => [x.name, x.value]));
const [a, ta] = [await metricas(), Date.now()];
await espera(6000);
const [b, seg] = [await metricas(), (Date.now() - ta) / 1000];
const porSeg = (k) => (b[k] - a[k]) / seg;
ok(porSeg("RecalcStyleCount") < 5, `20 mini pensando: ${porSeg("RecalcStyleCount").toFixed(2)} recálculos de estilo/s, ${porSeg("LayoutCount").toFixed(2)} layouts/s, script ${(porSeg("ScriptDuration") * 1000).toFixed(1)} ms/s`);
const fases = await en(() => {
  const as = document.getAnimations().filter((x) => x.id === "latido-compositor" && x.playState === "running");
  return { n: as.length, inicios: [...new Set(as.map((x) => x.startTime))] };
});
ok(fases.n === 20 && fases.inicios.join() === "0", `las 20 andan y en fase (${fases.n} animaciones, startTime ${fases.inicios.join()})`);
// Fuera de la vista no se anima.
await en(() => (document.querySelector(".cbdemo-veinte").style.marginTop = "3000px"));
ok(await hasta("se sueltan", () => !document.getAnimations().some((x) => x.id === "latido-compositor")).catch(() => false), "fuera de la vista no queda ninguna animando");

if (fotos) {
  // El GIF del celular: entra, piensa (una vuelta) y vuelve, cuadro por cuadro (cada 80 ms) sobre las animaciones de la app.
  const cuadros = path.join(tmp, "cuadros");
  mkdirSync(cuadros);
  await medida([412, 760], 2, true);
  await cargar();
  let k = 0;
  const sacar = async () => writeFileSync(path.join(cuadros, `${String(k++).padStart(4, "0")}.png`), Buffer.from(await foto(), "base64"));
  const fijar = (ms) => en((ms) => (document.getAnimations().forEach((x) => (x.pause(), (x.currentTime = ms))), new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))), ms);
  const fines = () => en(() => Number(document.querySelector("output").dataset.fines));
  // Antes, una vuelta para armar los cerebros: así los cuadros salen de una corrida sin esperas.
  await poner("piensa");
  await pensando();
  await poner("logo");
  await espera(200);
  for (let i = 0; i < 6; i++) await sacar();
  const unaVez = async (estado, pasos) => {
    await poner(estado);
    await hasta(`${estado} en marcha`, () => document.getAnimations().some((x) => x.playState === "running" && x.id !== "latido-compositor"));
    for (let i = 0; i < pasos; i++) {
      await fijar(i * 80 + 1);
      await sacar();
    }
  };
  await unaVez("entra", 14);
  await poner("piensa");
  await hasta("piensa en marcha", () => document.querySelectorAll(".cbdemo-fila .cb > .cb-vida-mueve").length === 27 && document.getAnimations().filter((x) => x.id === "latido-compositor").length === 27);
  for (let i = 0; i < 48; i++) {
    await fijar(i * 80 + 1);
    await sacar();
  }
  await unaVez("vuelve", 14);
  await poner("logo");
  await espera(200);
  for (let i = 0; i < 6; i++) await sacar();
  const gif = path.join(fotos, "celu-entra-piensa-vuelve.gif");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "12.5", "-i", path.join(cuadros, "%04d.png"), "-vf", "scale=412:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse", gif]);
  console.log(`GIF: ${gif} (${k} cuadros, fines ${await fines()})`);
}

console.log(fallas ? `\n${fallas} FALLA(S)` : "\nTodo bien");
process.exit(fallas ? 1 : 0);
