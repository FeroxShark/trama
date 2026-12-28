#!/usr/bin/env node
// Cuánto tarda abrir un chat desde la lista del celular: del toque al segundo cuadro. Compara con el viaje del logo y sin él
// («reducir movimiento» lo apaga). Sin ventanas ni datos de la persona. `npm run build && node scripts/medir-abrir-chat.mjs`
// Para comparar: `RAIZ=<otra carpeta app ya compilada>` mide esa; `VARIANTE` cambia los datos (por defecto, chats con gestos) y `TOQUES` cuántos.
import { mkdtempSync, mkdirSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(process.env.RAIZ ?? path.join(import.meta.dirname, ".."));
const TOQUES = Math.max(12, Number(process.env.TOQUES) || 12);
const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-abrir-")));
const casa = path.join(tmp, "casa");
mkdirSync(casa);
const puerto = 9300 + Math.floor(Math.random() * 600);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
  env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_STATE: path.join(tmp, "estado"), HILOS_PERFIL: path.join(tmp, "perfil"), HILOS_AISLAR_PERMITE: path.resolve(raiz, "..", "motor"), HILOS_CAPTURA: "lista-celular", HILOS_VARIANTE: process.env.VARIANTE ?? "estados-gestos-sin-abrir", HILOS_PANTALLA: path.join(tmp, "p"), HILOS_PANTALLA_MS: "90000", HILOS_TAM: "412 915", HILOS_ESCALA: "1", HILOS_TACTIL: "1", HILOS_IDIOMA: "es" },
  stdio: "ignore",
});
process.on("exit", () => app.kill("SIGKILL"));
let url;
for (let i = 0; i < 200 && !url; i++) {
  url = await fetch(`http://127.0.0.1:${puerto}/json/list`).then((r) => r.json()).then((t) => t.find((x) => x.type === "page")?.webSocketDebuggerUrl).catch(() => null);
  if (!url) await espera(100);
}
const ws = new WebSocket(url);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let n = 0;
const pend = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); });
const cdp = (method, params = {}) => new Promise((r) => { pend.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const en = async (js) => (await cdp("Runtime.evaluate", { expression: js, awaitPromise: true, returnByValue: true })).result?.result?.value;
await espera(3000);
await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
const una = () => en(`new Promise((res) => {
  const fila = document.querySelector('.lista [data-lider="s-act-e4"]');
  const t0 = performance.now();
  fila.click();
  requestAnimationFrame(() => requestAnimationFrame(() => res({ ms: performance.now() - t0, viaja: !!document.querySelector(".lch-vuela") })));
})`);
for (const [nombre, valor] of [["sin viaje", "reduce"], ["con viaje", ""], ["sin viaje", "reduce"], ["con viaje", ""]]) {
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: valor }] });
  const ms = [];
  let viajo = 0;
  // Los dos primeros toques de cada tanda no cuentan: pagan lo que todavía está frío.
  for (let i = -2; i < TOQUES; i++) {
    const r = await una();
    if (i >= 0) {
      ms.push(r.ms);
      viajo += r.viaja;
    }
    await espera(600);
    await en("history.back()");
    await espera(700);
  }
  ms.sort((a, b) => a - b);
  const mediana = (ms[(TOQUES - 1) >> 1] + ms[TOQUES >> 1]) / 2;
  console.log(`${nombre}: mediana ${mediana.toFixed(1)} ms, de ${ms[0].toFixed(1)} a ${ms.at(-1).toFixed(1)} (${TOQUES} toques, viajó ${viajo})`);
}
process.exit(0);
