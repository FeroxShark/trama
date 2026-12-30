#!/usr/bin/env node
// La caja de escribir crece sin saltar (CDP, sin ventana, datos inventados): en un chat nuevo, con la caja al medio, y en uno empezado,
// con la caja abajo. Se le suman renglones y se anota dónde quedó dibujada en cada cuadro. Cada borde tiene que ir de donde estaba a
// donde queda sin pasarse: nunca más lejos de su destino que lo que creció. Con movimiento reducido, en su lugar desde el primer cuadro.
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-caja-crece.mjs
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function abrir(captura) {
  const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-crece-")));
  mkdirSync(path.join(tmp, "estado"));
  const puerto = 9800 + Math.floor(Math.random() * 300);
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, "c"), XDG_DATA_HOME: path.join(tmp, "d"), XDG_STATE_HOME: path.join(tmp, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: "es", HILOS_FIXTURES: "1", HILOS_CAPTURA: captura, HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(tmp, "estado"), HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), HILOS_AGY: "/nonexistent/agy" },
    stdio: "ignore",
  });
  const cerrar = async () => (await cerrarElectron(app), rmSync(tmp, { recursive: true, force: true }));
  let url = null;
  for (let i = 0; i < 300 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      url = ts.find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) return await cerrar(), Promise.reject(new Error("la app no abrió"));
  const ws = new WebSocket(url);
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
  await cdp("Page.enable");
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  for (let i = 0; i < 300 && !(await en(() => !!document.querySelector(".caja-zona .caja textarea")).catch(() => false)); i++) await espera(50);
  await espera(800);
  return { cdp, en, cerrar: async () => (ws.close(), await cerrar()) };
}

/** Escribe `texto` y anota los bordes de la caja en cada cuadro ya dibujado (el mensaje llega después de acomodar y animar). */
const filmar = async (texto) => {
  const caja = document.querySelector(".caja-zona .caja");
  const ta = caja.querySelector("textarea");
  const bordes = () => {
    const r = caja.getBoundingClientRect();
    return { arriba: r.top, abajo: r.bottom };
  };
  const antes = bordes();
  const cuadros = [];
  const canal = new MessageChannel();
  ta.focus();
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, texto);
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  const desde = performance.now();
  await new Promise((listo) => {
    canal.port1.onmessage = () => {
      cuadros.push(bordes());
      performance.now() - desde < 700 ? requestAnimationFrame(() => canal.port2.postMessage(0)) : listo();
    };
    requestAnimationFrame(() => canal.port2.postMessage(0));
  });
  canal.port1.close();
  return { antes, cuadros, fin: bordes(), medio: !!document.querySelector(".caja-bajo") };
};

const r1 = (x) => Math.round(x * 10) / 10;
const renglones = (n) => Array.from({ length: n }, (_, i) => `renglón ${i + 1}`).join("\n");

function mirar(que, m, reducido) {
  const crece = Math.abs(m.fin.abajo - m.fin.arriba - (m.antes.abajo - m.antes.arriba));
  const lejos = (b) => Math.max(...m.cuadros.map((c) => Math.abs(c[b] - m.fin[b])));
  // Cuánto se pasa del tramo entre donde estaba y donde queda.
  const pasa = (b) => Math.max(0, ...m.cuadros.map((c) => Math.max(c[b] - Math.max(m.antes[b], m.fin[b]), Math.min(m.antes[b], m.fin[b]) - c[b])));
  const dato = `cambia ${r1(crece)} px; arriba ${r1(m.antes.arriba)}→${r1(m.fin.arriba)}, lejos ${r1(lejos("arriba"))}, se pasa ${r1(pasa("arriba"))}; ${m.cuadros.length} cuadros: ${m.cuadros.slice(0, 8).map((c) => r1(c.arriba)).join(" ")}`;
  ok(crece > 10 && m.cuadros.length > 5, `${que}: la caja cambia de alto`);
  if (reducido) ok(lejos("arriba") < 1 && lejos("abajo") < 1, `${que}: en su lugar desde el primer cuadro (${dato})`);
  else ok(lejos("arriba") <= crece + 1 && pasa("arriba") <= 1, `${que}: va derecho a su lugar (${dato})`);
}

async function chat(captura, nombre, alMedio) {
  const app = await abrir(captura);
  try {
    for (const reducido of [false, true]) {
      await app.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reducido ? "reduce" : "no-preference" }] });
      await app.en(filmar, renglones(1));
      for (const [de, a] of [[1, 2], [2, 3], [3, 4], [4, 7], [7, 1]]) {
        const m = await app.en(filmar, renglones(a));
        const que = `[${nombre}${reducido ? ", reducido" : ""}] de ${de} a ${a} renglones`;
        if (m.medio !== alMedio) ok(false, `${que}: la caja no está donde se la quería probar`);
        // Hasta donde entra sin crecer no hay nada que mirar.
        const alto = (x) => x.abajo - x.arriba;
        if (Math.abs(alto(m.fin) - alto(m.antes)) < 1 && a < 4) continue;
        mirar(que, m, reducido);
      }
    }
  } finally {
    await app.cerrar();
  }
}

const vueltas = await Promise.allSettled([chat("lider-nuevo", "chat nuevo", true), chat("lider", "chat empezado", false)]);
for (const v of vueltas) if (v.status === "rejected") ok(false, String(v.reason?.message ?? v.reason));
console.log(fallas ? `\n${fallas} falla(s)` : "\nTodo ok");
process.exit(fallas ? 1 : 0);
