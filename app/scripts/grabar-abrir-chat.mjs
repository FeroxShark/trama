#!/usr/bin/env node
// Graba lo que de verdad sale en pantalla al abrir un chat, cuadro por cuadro y al tiempo de verdad: ventana
// translúcida sobre un fondo de pantalla, chats de cientos de mensajes que llegan tarde, Flujo al costado, Misión a la derecha, workers
// abiertos debajo del chat y la CPU frenada. Deja una tira de fotos por caso para mirarla. Con fixtures y sin ventanas.
//   npm run build && VIDRIO=<imagen> node scripts/grabar-abrir-chat.mjs <carpeta> [caso…]
//   FRENOS=4,6   cuánto se frena la CPU en cada pasada
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const [salida, ...pedidos] = process.argv.slice(2);
if (!salida) throw new Error("falta la carpeta de salida");
const FRENOS = (process.env.FRENOS ?? "4,6").split(",").map(Number);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const PC = [1600, 900];
const CELU = [412, 915];
/** `abre`: los renglones que se tocan, en orden y cada `cada` ms. El primero que se abre, antes de grabar, es `desde`. */
const CASOS = {
  "1-vidrio": { tam: PC, vidrio: true, variante: "renglones-eternos", desde: 1, abre: [0] },
  "2-tarde": { tam: PC, vidrio: true, variante: "renglones-eternos-tarda", desde: 1, abre: [2] },
  "3-flujo-mision": { tam: PC, vidrio: true, variante: "renglones-eternos", desde: 1, abre: [0], flujo: true, mision: true },
  "4-seguidos": { tam: PC, vidrio: true, variante: "renglones-eternos", desde: 0, abre: [1, 2, 0, 0], cada: 160 },
  "5-lisa": { tam: PC, vidrio: false, variante: "renglones-eternos", desde: 1, abre: [0] },
  "6-celular": { tam: CELU, variante: "renglones-eternos", desde: 0, abre: [1], vuelve: true },
  "7-celular-tarde": { tam: CELU, variante: "renglones-eternos-tarda", desde: 0, abre: [1] },
};

/** Si entre dos fotos cambió algo grande. */
function distintos(a, b) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "trama-dif-"));
  const [fa, fb] = ["a.jpg", "b.jpg"].map((n) => path.join(dir, n));
  writeFileSync(fa, a);
  writeFileSync(fb, b);
  const r = spawnSync("magick", ["compare", "-metric", "RMSE", fa, fb, "null:"], { encoding: "utf8" });
  rmSync(dir, { recursive: true, force: true });
  return Number(/\(([\d.e-]+)\)/.exec(r.stderr)?.[1] ?? 0) > 0.025;
}

async function grabar(nombre, c) {
  const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-graba-")));
  const casa = path.join(tmp, "casa");
  mkdirSync(casa);
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const celu = c.tam[0] < 600;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_STATE: path.join(tmp, "estado"), HILOS_PERFIL: path.join(tmp, "perfil"), HILOS_AISLAR_PERMITE: path.resolve(raiz, "..", "motor"), HILOS_CAPTURA: "calientes", HILOS_VARIANTE: c.variante, HILOS_PANTALLA: path.join(tmp, "p"), HILOS_PANTALLA_MS: "600000", HILOS_TAM: c.tam.join(" "), HILOS_ESCALA: "1", HILOS_TACTIL: celu ? "1" : "0", HILOS_IDIOMA: "es", ...(c.vidrio && process.env.VIDRIO ? { HILOS_VIDRIO: process.env.VIDRIO } : null) },
    stdio: "ignore",
  });
  process.on("exit", () => app.kill("SIGKILL"));
  try {
    let url;
    for (let i = 0; i < 300 && !url; i++) {
      url = await fetch(`http://127.0.0.1:${puerto}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page" && /^file:/.test(t.url))?.webSocketDebuggerUrl).catch(() => null);
      if (!url) await espera(100);
    }
    if (!url) throw new Error("la app no abrió el puerto de CDP");
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    let n = 0;
    let cuadros = null;
    const pend = new Map();
    const cdp = (method, params = {}) => new Promise((r) => { pend.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.method === "Page.screencastFrame") {
        cuadros?.push({ t: m.params.metadata.timestamp * 1000, png: Buffer.from(m.params.data, "base64") });
        void cdp("Page.screencastFrameAck", { sessionId: m.params.sessionId });
      }
      pend.get(m.id)?.(m);
      pend.delete(m.id);
    });
    const en = async (fn, ...args) => {
      const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
      return r.result?.result?.value;
    };
    await espera(2500);
    await cdp("Page.enable");
    await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
    await cdp("Emulation.setDeviceMetricsOverride", { width: c.tam[0], height: c.tam[1], deviceScaleFactor: 1, mobile: celu });
    if (celu) await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await espera(300);
    const tocar = async (sel, i = 0) => {
      const p = await en((sel, i) => { const e = document.querySelectorAll(sel)[i]; if (!e) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel, i);
      if (!p) throw new Error(`no está ${sel} (${i})`);
      if (celu) {
        await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
        await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 });
    };
    const FILA = ".lista button[data-lider]";
    const VOLVER = ".hilo .migas .lado";
    const enChat = () => en(() => document.querySelector(".app").hasAttribute("data-oculta"));
    if (celu && (await enChat())) (await tocar(VOLVER), await espera(600));
    const preparar = async () => {
      await tocar(FILA, c.desde);
      await espera(1500);
      if (c.flujo && !(await en(() => !!document.querySelector(".flujo-lugar-mapa")))) (await en(() => document.querySelector(".migas [data-flujo]")?.click()), await espera(900));
      if (c.mision && (await en(() => document.querySelector(".ctx-boton")?.getAttribute("aria-pressed") === "false"))) (await en(() => document.querySelector(".ctx-boton")?.click()), await espera(900));
      if (celu) (await tocar(VOLVER), await espera(700));
    };
    const tramo = async (etiqueta, accion) => {
      cuadros = [];
      await cdp("Page.startScreencast", { format: "jpeg", quality: 85, everyNthFrame: 1 });
      await espera(250);
      const t0 = Date.now();
      await accion();
      await espera(2800);
      await cdp("Page.stopScreencast");
      const vistos = cuadros;
      cuadros = null;
      const dir = path.join(salida, etiqueta);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      // Con la CPU frenada el chat tarda en abrirse: la tira arranca en el último cuadro quieto (los giros de los que trabajan no cuentan).
      const todos = [...vistos.filter((q) => q.t < t0).slice(-1), ...vistos.filter((q) => q.t >= t0)];
      const primero = Math.max(1, todos.findIndex((q, i) => i > 0 && distintos(todos[0].png, q.png)));
      const cambio = todos[primero]?.t ?? t0;
      const elegidos = todos.slice(primero - 1).filter((q) => q.t < cambio + 900);
      const rutas = elegidos.map((q, i) => {
        const f = path.join(dir, `${String(i).padStart(2, "0")}-${String(Math.max(0, Math.round(q.t - cambio))).padStart(4, "0")}ms.jpg`);
        writeFileSync(f, q.png);
        return f;
      });
      const deTira = rutas.slice(0, 16);
      spawnSync("magick", ["montage", ...(process.env.FUENTE ? ["-font", process.env.FUENTE] : []), "-pointsize", "22", "-label", "%t", ...deTira, "-tile", celu ? "8x" : "4x", "-geometry", celu ? "240x+4+4" : "560x+4+4", "-background", "#777777", path.join(salida, `${etiqueta}.jpg`)]);
      console.log(`${etiqueta}: ${rutas.length} cuadros${todos.length > 1 && primero === 1 ? " (ojo: ¿cambió?)" : ""}, el primero a los ${Math.round(cambio - t0)} ms del toque (${rutas.map((f) => Number(path.basename(f).slice(3, 7))).slice(0, 14).join(" ")})`);
    };
    for (const freno of FRENOS) {
      await cdp("Emulation.setCPUThrottlingRate", { rate: 1 });
      await preparar();
      await cdp("Emulation.setCPUThrottlingRate", { rate: freno });
      await tramo(`${nombre}-freno${freno}`, async () => {
        for (const i of c.abre) {
          await tocar(FILA, i);
          if (c.cada) await espera(c.cada);
        }
      });
      if (c.vuelve) await tramo(`${nombre}-vuelta-freno${freno}`, () => tocar(VOLVER));
      else if (celu) (await tocar(VOLVER), await espera(900));
    }
    ws.close();
  } finally {
    app.kill("SIGKILL");
    await espera(200);
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const elegidos = Object.entries(CASOS).filter(([k]) => !pedidos.length || pedidos.some((p) => k.startsWith(p)));
for (const [k, c] of elegidos) await grabar(k, c);
process.exit(0);
