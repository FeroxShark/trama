#!/usr/bin/env node
// Comprueba que en la cabecera del chat ningún botón pisa a otro ni se sale de la cabecera. Mide los hijos visibles de la
// cabecera (`.hilo > .migas`) y el botón flotante del panel (`.ctx-boton`): dos rectángulos que se cruzan, o un hijo que asoma
// fuera de la cabecera, es un fallo. Estados: te-espera y lider-trabajando; anchos 1024, 1280, 1366 y 1892; letra 15 y 17; es y en.
//   python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-cabecera-pisa.mjs [--estados=te-espera] [--anchos=1366]
import { mkdirSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const opcion = (n, def) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? def;
const ESTADOS = opcion("estados", "te-espera,lider-trabajando").split(",");
const ANCHOS = opcion("anchos", "1024,1280,1366,1892").split(",").map(Number);
const LETRAS = [15, 17];
const IDIOMAS = ["es", "en"];
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = mkdtempSync(path.join(os.tmpdir(), "trama-cabecera-pisa-"));
const casa = path.join(tmp, "casa");
mkdirSync(casa);
const puerto = 9700 + Math.floor(Math.random() * 200);
// Nunca con lo de la persona: HOME, XDG, estado y perfil temporales, sin ventana (headless).
const env = {
  ...process.env,
  HOME: casa,
  XDG_CONFIG_HOME: path.join(casa, ".config"),
  XDG_DATA_HOME: path.join(casa, ".local/share"),
  XDG_CACHE_HOME: path.join(casa, ".cache"),
  XDG_STATE_HOME: path.join(casa, ".local/state"),
  HILOS_PRUEBA: "1800",
  HILOS_FIXTURES: "1",
  HILOS_TAM: "1366 768",
  HILOS_STATE: path.join(casa, "hilos"),
  PA_STATE: path.join(casa, "pa"),
  HILOS_PRUEBA_PERFIL: path.join(casa, "perfil"),
  HILOS_AISLAR_LOG: path.join(casa, "aislar.log"),
  HILOS_AISLAR_PERMITE: path.resolve(raiz, "../motor"),
  HILOS_AGY: "/nonexistent/agy",
};
delete env.CLAUDE_CONFIG_DIR;
const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], { env, stdio: "ignore" });
process.on("exit", () => app.kill());

let url = null;
for (let i = 0; i < 200 && !url; i++) {
  try {
    url = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl;
  } catch {}
  if (!url) await espera(100);
}
if (!url) throw new Error("la app no abrió el puerto de CDP");
const ws = new WebSocket(url);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pend = new Map();
let alCargar = null;
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.method === "Page.loadEventFired") alCargar?.();
  pend.get(m.id)?.(m);
  pend.delete(m.id);
});
const cdp = (method, params = {}) =>
  new Promise((r, mal) => {
    const n = ++id;
    const tope = setTimeout(() => mal(new Error(`${method}: sin respuesta`)), 20_000);
    pend.set(n, (m) => (clearTimeout(tope), r(m)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const en = async (fn, ...args) => {
  const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
  return r.result?.result?.value;
};
const navegar = async (destino) => {
  const cargada = new Promise((r) => (alCargar = r));
  await cdp("Page.navigate", { url: destino });
  await Promise.race([cargada, espera(8000)]);
};
await cdp("Page.enable");

/** Lo que corre en la página: los rectángulos de los hijos visibles de la cabecera y del botón del panel. */
function medirCabecera() {
  const cab = document.querySelector("header.migas.migas-chat") ?? document.querySelector(".hilo > .migas");
  if (!cab) return { error: "sin cabecera" };
  const R = (e) => e.getBoundingClientRect();
  const visible = (e) => {
    const cs = getComputedStyle(e);
    const b = R(e);
    // Lo que sólo ve el lector de pantalla (1 px) o está plegado no cuenta.
    return cs.display !== "none" && cs.visibility !== "hidden" && b.width > 2 && b.height > 2 && cs.clipPath !== "inset(50%)";
  };
  const hijos = [...cab.children].filter(visible).map((e) => ({ nombre: e.className?.baseVal ?? e.className ?? e.tagName, r: R(e) }));
  const panel = document.querySelector(".ctx-boton");
  if (panel && visible(panel)) hijos.push({ nombre: "ctx-boton", r: R(panel) });
  const cb = R(cab);
  const fallos = [];
  for (let i = 0; i < hijos.length; i++) {
    const a = hijos[i].r;
    if (a.left < cb.left - 1 || a.right > cb.right + 1 || a.top < cb.top - 1 || a.bottom > cb.bottom + 1) fallos.push(`${hijos[i].nombre} se sale de la cabecera`);
    for (let j = i + 1; j < hijos.length; j++) {
      const b = hijos[j].r;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 1 && h > 1) fallos.push(`${hijos[i].nombre} pisa a ${hijos[j].nombre} (${Math.round(w)}×${Math.round(h)} px)`);
    }
  }
  return { hijos: hijos.map((h) => h.nombre), fallos };
}

let total = 0;
const rotos = [];
for (const estado of ESTADOS) {
  for (const idioma of IDIOMAS) {
    for (const letra of LETRAS) {
      const base = pathToFileURL(path.join(raiz, "dist/index.html")).href;
      const q = new URLSearchParams({ fixtures: "1", captura: estado, idioma, letra: String(letra) });
      await cdp("Emulation.setDeviceMetricsOverride", { width: ANCHOS[0], height: 768, deviceScaleFactor: 1, mobile: false });
      await navegar("about:blank");
      await navegar(`${base}?${q}`);
      await en(() => {
        const e = document.createElement("style");
        e.textContent = "*, *::before, *::after { content-visibility: visible !important; }";
        document.head.append(e);
      });
      // Espera a que la cabecera esté pintada (la página carga sus datos después del evento de carga).
      for (let i = 0; i < 60 && !(await en(() => !!document.querySelector("header.migas.migas-chat"))); i++) await espera(100);
      for (const ancho of ANCHOS) {
        await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: 768, deviceScaleFactor: 1, mobile: false });
        await espera(250);
        const r = await en(medirCabecera);
        total++;
        if (process.env.DEBUG_PISA) console.log(JSON.stringify(await en(() => ({ h: [...document.querySelectorAll("header")].map((x) => x.className), n: document.body.innerText.slice(0, 160), u: location.href.slice(0, 120), r: document.readyState }))));
        if (r.error) rotos.push(`${estado} ${idioma} letra ${letra} ${ancho}: ${r.error}`);
        else if (r.fallos.length) rotos.push(`${estado} ${idioma} letra ${letra} ${ancho}: ${r.fallos.join("; ")}`);
      }
    }
  }
}
app.kill();
console.log(`Cabeceras medidas: ${total}`);
if (rotos.length) {
  console.log(`Cabecera pisada o cortada: ${rotos.length}`);
  for (const r of rotos) console.log(`  ${r}`);
  process.exit(1);
}
console.log("Cabecera pisada o cortada: 0");
