#!/usr/bin/env node
// Cuánto tarda abrir un chat desde la lista, en el celular o en la computadora: del toque al chat pintado. Intercala toques de
// dedo (`detail: 1`, el que anima: «se abre», src/hilo/abrir-chat/) con toques de teclado (`detail: 0`, que abre sin animar).
// Sin ventanas ni datos de la persona. `npm run build && node scripts/medir-abrir-chat.mjs`
// Para comparar: `RAIZ=<otra carpeta app ya compilada>` mide esa; `TAM="1366 768"` la computadora; `TOQUES` cuántos (10).
import { mkdtempSync, mkdirSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(process.env.RAIZ ?? path.join(import.meta.dirname, ".."));
const TOQUES = Math.max(10, Number(process.env.TOQUES) || 10);
const TAM = process.env.TAM ?? "412 915";
const CELU = Number(TAM.split(" ")[0]) < 600;
const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-abrir-")));
const casa = path.join(tmp, "casa");
mkdirSync(casa);
const puerto = 9300 + Math.floor(Math.random() * 600);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
  env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_STATE: path.join(tmp, "estado"), HILOS_PERFIL: path.join(tmp, "perfil"), HILOS_AISLAR_PERMITE: path.resolve(raiz, "..", "motor"), HILOS_CAPTURA: "lista-celular", HILOS_VARIANTE: process.env.VARIANTE ?? "estados-gestos-sin-abrir", HILOS_PANTALLA: path.join(tmp, "p"), HILOS_PANTALLA_MS: "600000", HILOS_TAM: TAM, HILOS_ESCALA: "1", HILOS_TACTIL: CELU ? "1" : "0", HILOS_IDIOMA: "es" },
  stdio: "ignore",
});
process.on("exit", () => app.kill("SIGKILL"));
let url;
for (let i = 0; i < 200 && !url; i++) {
  try {
    url = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page" && /^file:/.test(t.url))?.webSocketDebuggerUrl;
  } catch {}
  if (!url) await espera(100);
}
if (!url) throw new Error("la app no abrió el puerto de CDP");
const ws = new WebSocket(url);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let n = 0;
const pend = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); });
const cdp = (method, params = {}) => new Promise((r) => { pend.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const en = async (js) => (await cdp("Runtime.evaluate", { expression: js, awaitPromise: true, returnByValue: true })).result?.result?.value;
await espera(3000);
await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
/** El renglón `i` de la lista. */
const FILA = (i) => `document.querySelectorAll('.lista [data-lider]')[${i}]`;
// El toque se da justo después de un cuadro: así todos arrancan en la misma fase de la pantalla y la medición no baila 16 ms.
// «Pintado» es el primer cuadro en que el chat tocado (su título en la cabecera) ya salió.
const una = (detail) => en(`new Promise((res) => requestAnimationFrame(() => setTimeout(() => {
  const fila = ${FILA(2)};
  const titulo = (fila.querySelector(".cal-tit-chat, [data-titulo]") ?? fila).textContent.trim();
  let pintado = 0;
  const t0 = performance.now();
  fila.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: ${detail} }));
  // React deja el chat en el DOM en la microtarea que sigue al toque: se mira después de ella.
  let toque = 0;
  let listo = false;
  queueMicrotask(() => queueMicrotask(() => {
    toque = performance.now() - t0;
    listo = document.querySelector(".hilo .ruta-tit")?.textContent.trim() === titulo;
  }));
  requestAnimationFrame((cuadro) => setTimeout(() => (pintado = performance.now() - t0), 0));
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const ms = performance.now() - t0;
    const anima = !!document.querySelector(".abrir-capa, .lch-vuela");
    setTimeout(() => res({ ms, pintado, toque, listo, anima }), 0);
  }));
}, 0)))`);
// Antes de cada toque queda abierto OTRO chat (el renglón 1), así cada uno cambia de chat de verdad.
const volver = async () => {
  await espera(600);
  if (CELU) await en("history.back()");
  await espera(500);
  await en(`${FILA(1)}.click()`);
  await espera(600);
  if (CELU) await en("history.back()");
  await espera(700);
};
await volver();
const tandas = { "teclado (sin animar)": { detail: 0 }, "dedo (animando)": { detail: 1 } };
for (const t of Object.values(tandas)) Object.assign(t, { ms: [], pintado: [], toque: [], listo: 0, anima: 0 });
// Los primeros toques no cuentan: pagan lo que todavía está frío. El orden se invierte en cada vuelta, para que ninguna quede siempre primera.
for (let i = -2; i < TOQUES; i++) {
  const orden = Object.values(tandas);
  if (i % 2) orden.reverse();
  for (const t of orden) {
    const r = await una(t.detail);
    if (i >= 0) {
      for (const k of ["ms", "pintado", "toque"]) t[k].push(r[k]);
      t.listo += r.listo;
      t.anima += r.anima;
    }
    await volver();
  }
}
const medianaDe = (v) => {
  v.sort((a, b) => a - b);
  return (v[(TOQUES - 1) >> 1] + v[TOQUES >> 1]) / 2;
};
for (const [nombre, t] of Object.entries(tandas)) {
  console.log(`${TAM.replace(" ", "x")} ${nombre}: chat en el DOM al toque ${medianaDe(t.toque).toFixed(1)} ms, pintado ${medianaDe(t.pintado).toFixed(1)} ms, segundo cuadro ${medianaDe(t.ms).toFixed(1)} ms (medianas de ${TOQUES}; listo al volver del toque ${t.listo}/${TOQUES}, animó ${t.anima}/${TOQUES})`);
}
process.exit(0);
