#!/usr/bin/env node
// Cuánto tarda abrir un chat desde la lista del celular: del toque al segundo cuadro. Intercala toques con el viaje del logo y sin él
// (a la fila se le saca la marca `lch` sólo mientras dura el toque: `prepararViaje` no encuentra el logo y todo lo demás queda igual).
// En una compilación sin viaje las dos tandas miden lo mismo: es el margen de ruido. Sin ventanas ni datos de la persona. `npm run build && node scripts/medir-abrir-chat.mjs`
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
  env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_STATE: path.join(tmp, "estado"), HILOS_PERFIL: path.join(tmp, "perfil"), HILOS_AISLAR_PERMITE: path.resolve(raiz, "..", "motor"), HILOS_CAPTURA: "lista-celular", HILOS_VARIANTE: process.env.VARIANTE ?? "estados-gestos-sin-abrir", HILOS_PANTALLA: path.join(tmp, "p"), HILOS_PANTALLA_MS: "600000", HILOS_TAM: "412 915", HILOS_ESCALA: "1", HILOS_TACTIL: "1", HILOS_IDIOMA: "es" },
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
// El toque se da justo después de un cuadro: así todos arrancan en la misma fase de la pantalla y la medición no baila 16 ms.
const una = (conViaje) => en(`new Promise((res) => requestAnimationFrame(() => setTimeout(() => {
  const fila = document.querySelector('.lista [data-lider="s-act-e4"]');
  const hueco = ${conViaje} ? null : fila.querySelector(".lch");
  let pintado = 0;
  let toque = 0;
  // Pedido antes del toque: su aviso sale antes que el de \`prepararViaje\`, así que corre con el chat ya pintado y la copia todavía sin armar.
  requestAnimationFrame((cuadro) => setTimeout(() => (pintado = toque + performance.now() - cuadro), 0));
  const t0 = performance.now();
  hueco?.classList.remove("lch");
  fila.click();
  hueco?.classList.add("lch");
  toque = performance.now() - t0;
  let trabajo = 0;
  requestAnimationFrame((cuadro) => {
    // Este aviso va en la cola después del de \`prepararViaje\`: corre cuando el cuadro ya se armó y, si hubo, la copia ya salió.
    setTimeout(() => (trabajo = toque + performance.now() - cuadro), 0);
    requestAnimationFrame(() => {
      const ms = performance.now() - t0;
      const viaja = !!document.querySelector(".lch-vuela");
      setTimeout(() => res({ ms, pintado, trabajo, viaja }), 0);
    });
  });
}, 0)))`);
const tandas = { "sin viaje": { con: false, ms: [], pintado: [], trabajo: [], viajo: 0 }, "con viaje": { con: true, ms: [], pintado: [], trabajo: [], viajo: 0 } };
// Los primeros toques no cuentan: pagan lo que todavía está frío. El orden se invierte en cada vuelta, para que ninguna quede siempre primera.
for (let i = -2; i < TOQUES; i++) {
  const orden = Object.values(tandas);
  if (i % 2) orden.reverse();
  for (const t of orden) {
    const r = await una(t.con);
    if (i >= 0) {
      t.ms.push(r.ms);
      t.trabajo.push(r.trabajo);
      t.pintado.push(r.pintado);
      t.viajo += r.viaja;
    }
    await espera(600);
    await en("history.back()");
    await espera(700);
  }
}
const medianaDe = (v) => {
  v.sort((a, b) => a - b);
  return (v[(TOQUES - 1) >> 1] + v[TOQUES >> 1]) / 2;
};
for (const [nombre, t] of Object.entries(tandas)) {
  console.log(`${nombre}: chat pintado ${medianaDe(t.pintado).toFixed(1)} ms, al segundo cuadro ${medianaDe(t.ms).toFixed(1)} ms, trabajo del toque y el primer cuadro ${medianaDe(t.trabajo).toFixed(1)} ms (medianas de ${TOQUES} toques, viajó ${t.viajo})`);
}
process.exit(0);
