#!/usr/bin/env node
// Mide abrir un chat, del clic en la lista a la conversación pintada y abajo del todo, con una o más copias de la app ya compiladas
// (offscreen, fixtures y fakes, sin tocar `pa` ni los líderes de verdad), intercaladas para que la carga de la PC pese igual en todas:
//   paginada   300 mensajes de la persona, llega la última página (el caso común)
//   larga      1000 mensajes de la persona, llegan todos juntos
// De cada una: `primera` (los chats que no se abrieron), `volver` (los ya abiertos) y `traba`, los ms de tareas largas en el segundo que
// sigue al clic. Todo en mediana.
//   npm run build && node scripts/medir-abrir.mjs [etiqueta=carpeta de app ...]      (RONDAS=2, por defecto; sin nada, esta copia)
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const aca = path.resolve(import.meta.dirname, "..");
const copias = process.argv.slice(2).map((x) => [x.slice(0, x.indexOf("=")), path.resolve(x.slice(x.indexOf("=") + 1))]);
if (!copias.length) copias.push(["esta", aca]);
const RONDAS = Number(process.env.RONDAS ?? 2);
const LIDERES = ["s-fix-a3", "s-fix-e9", "s-fix-c7"];
const VUELTAS = 4;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const mediana = (xs) => Math.round([...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]);

async function medir(raiz, variante) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-abrir-"));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const base = { ...process.env };
  // Heredadas de quien lanza (un worker, el motor): con ellas Electron correría como Node pelado.
  for (const k of ["ELECTRON_RUN_AS_NODE", "HILOS_MOTOR", "TRAMA_UNIDAD"]) delete base[k];
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: {
      ...base,
      HILOS_PRUEBA: "120",
      HILOS_CAPTURA: "lider-formato",
      HILOS_CAPTURA_MS: "120000",
      HILOS_VARIANTE: variante,
      HILOS_IDIOMA: "es",
      HILOS_TAM: "1920 1080",
      HILOS_STATE: path.join(tmp, "hilos"),
      HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
      HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
      PA_STATE: path.join(tmp, "pa"),
      HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
      HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
      HILOS_AGY: "/nonexistent/agy",
      HILOS_TABLERO: "/bin/false",
    },
    stdio: "ignore",
  });
  let ws;
  try {
    let url = null;
    for (let i = 0; i < 150 && !url; i++) {
      url = await fetch(`http://127.0.0.1:${puerto}/json/list`).then((r) => r.json()).then((ts) => ts.find((t) => t.type === "page")?.webSocketDebuggerUrl, () => null);
      if (!url) await espera(100);
    }
    if (!url) throw new Error("la app no abrió el puerto de CDP");
    ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    let n = 0;
    const pend = new Map();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      pend.get(m.id)?.(m);
      pend.delete(m.id);
    });
    const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
    const en = async (fn, ...args) => {
      const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
      return r.result?.result?.value;
    };
    await cdp("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    for (let i = 0; i < 150 && !(await en(() => !!document.querySelector(".conv > .yo")).catch(() => false)); i++) await espera(100);
    await espera(1500);
    const primera = [];
    const volver = [];
    const traba = [];
    for (let v = 0; v < VUELTAS; v++)
      for (const id of LIDERES) {
        const r = await en(async (id) => {
          let largas = 0;
          const po = new PerformanceObserver((l) => l.getEntries().forEach((e) => (largas += e.duration)));
          po.observe({ type: "longtask" });
          const viejo = document.querySelector(".conv");
          const t0 = performance.now();
          document.querySelector(`.cal-abrir[data-lider="${id}"]`).click();
          const abrio = await new Promise((si, no) => {
            const tope = setTimeout(() => no(new Error(`no abrió ${id}`)), 20000);
            const mirar = () => {
              const z = document.querySelector(".conv-zona");
              if (!z || z.firstElementChild === viejo || !z.querySelector(".conv > .yo") || z.scrollHeight - z.scrollTop - z.clientHeight > 4) return requestAnimationFrame(mirar);
              // El cuadro siguiente: éste ya está en pantalla.
              requestAnimationFrame(() => {
                clearTimeout(tope);
                si(performance.now() - t0);
              });
            };
            requestAnimationFrame(mirar);
          });
          await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (performance.now() - t0))));
          po.disconnect();
          return { abrio, largas };
        }, id);
        // El último de la lista ya estaba abierto al arrancar.
        if (v === 0 && id !== LIDERES.at(-1)) primera.push(r.abrio);
        else volver.push(r.abrio);
        traba.push(r.largas);
      }
    return { primera, volver, traba };
  } finally {
    ws?.close();
    app.kill();
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

for (const variante of ["paginada", "larga"])
  for (let k = 1; k <= RONDAS; k++)
    for (const [nombre, raiz] of k % 2 ? copias : copias.toReversed()) {
      const r = await medir(raiz, variante);
      console.log(`${variante.padEnd(9)} ronda ${k}  ${nombre.padEnd(8)} primera ${mediana(r.primera)} ms   volver ${mediana(r.volver)} ms   traba ${mediana(r.traba)} ms   (carga ${os.loadavg()[0].toFixed(1)})`);
    }
