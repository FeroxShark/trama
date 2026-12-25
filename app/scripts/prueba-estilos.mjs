#!/usr/bin/env node
// Prueba de punta a punta de los tres estilos de ventana (src/estilos-ventana.css): abre la app offscreen (HILOS_PRUEBA, sin ventana)
// con fixtures. Comprueba que arranca en «Todo vidrio», que cada tarjeta de Ajustes > Apariencia > Fondo cambia `data-estilo` al
// toque, que las flechas mueven la elección, que recargar lo conserva, que el buscador de Ajustes la encuentra, que en «Una sola
// ventana» los divisores entre paneles se arrastran y que a 390 px no hay tarjetas ni resultado. Nada toca `pa` ni las preferencias.
//   npm run build && node scripts/prueba-estilos.mjs        (FOTOS=<carpeta> deja capturas)
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "hilos-estilos-")));
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const puerto = 9300 + Math.floor(Math.random() * 600);

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
  env: {
    ...process.env,
    HILOS_PRUEBA: "60",
    HILOS_IDIOMA: "es",
    HILOS_FIXTURES: "1",
    HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
    PA_STATE: path.join(tmp, "pa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
    HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
    CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
    HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
    HILOS_AGY: "/nonexistent/agy",
    NPM_FALSO_LOG: path.join(tmp, "npm-falso.log"),
    HILOS_HYPRCTL: "/bin/false",
    HILOS_KITTEN: "/bin/false",
    HILOS_ESTILO: "",
  },
  stdio: "ignore",
});

async function conectar() {
  for (let i = 0; i < 150; i++) {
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
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  }
});
const cdp = (method, params = {}) =>
  new Promise((r) => {
    const id = ++n;
    pend.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
async function en(fn, ...args) {
  const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
  return r.result?.result?.value;
}
async function hasta(fn, tope, ...args) {
  for (let i = 0; i < tope * 20; i++) {
    const v = await en(fn, ...args).catch(() => null);
    if (v) return v;
    await espera(50);
  }
  return null;
}
async function foto(nombre) {
  if (!fotos) return;
  await espera(300);
  const r = await cdp("Page.captureScreenshot", { format: "png" });
  writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
}

const medir = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
const estilo = () => en(() => document.documentElement.getAttribute("data-estilo"));
const elegida = () => en(() => document.querySelector('.ajes-tarjeta[aria-checked="true"]')?.dataset.estiloId ?? null);
const tarjetas = () => en(() => [...document.querySelectorAll(".ajes-tarjeta")].filter((x) => x.getClientRects().length).length);
const tocar = (id) => en((id) => document.querySelector(`.ajes-tarjeta[data-estilo-id="${id}"]`)?.click(), id);
async function tecla(key, code) {
  for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code });
  await espera(100);
}
async function abrirAjustes() {
  await en(() => document.querySelector('.pie button[data-panel="ajustes"]')?.click());
  return hasta(() => !!document.querySelector(".aj-it[data-cat]"), 8);
}
async function irAFondo() {
  await en(() => document.querySelector(".aj-it[data-cat='apariencia']")?.click());
  await hasta(() => !!document.querySelector('[data-pestana="fondo"]'), 5);
  await en(() => document.querySelector('[data-pestana="fondo"]')?.click());
  await espera(150);
}
/** Escribe en el buscador de Ajustes y devuelve los títulos de los resultados. */
async function buscar(q) {
  await en((q) => {
    const el = document.querySelector(".aj-busca-c");
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, q);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, q);
  await espera(150);
  return en(() => [...document.querySelectorAll(".aj-res-n")].map((x) => x.textContent));
}

try {
  // Sin ventana no hay foco del sistema: sin esto las teclas se pierden y el buscador no muestra resultados.
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await medir(1600, 900);
  // Perfil nuevo: la guía de bienvenida aparece sola y se lleva el foco de las flechas. Sin ventana el estado de las guías vive en
  // localStorage (datos/fuente.ts, `guiasLocal`): se dejan apagadas antes de cargar.
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Page.reload");
  await espera(500);
  ok(await hasta(() => !!document.querySelector(".pie button"), 15), "la app abrió");
  ok((await estilo()) === "vidrio", "arranca con data-estilo=vidrio");

  ok(await abrirAjustes(), "Ajustes abre");
  await irAFondo();
  ok((await tarjetas()) === 3, "Apariencia > Fondo muestra las tres tarjetas");
  for (const id of ["ventana", "islas", "vidrio"]) {
    await tocar(id);
    await espera(50);
    ok((await estilo()) === id && (await elegida()) === id, `tocar «${id}» cambia data-estilo al momento`);
    await foto(`estilos-${id}`);
  }

  await en(() => document.querySelector('.ajes-tarjeta[aria-checked="true"]').focus());
  for (const [key, code, queda] of [["ArrowRight", 39, "ventana"], ["ArrowDown", 40, "islas"], ["ArrowRight", 39, "vidrio"], ["ArrowLeft", 37, "islas"], ["ArrowUp", 38, "ventana"]]) {
    await tecla(key, code);
    // Con la máquina cargada el cuadro tarda: se espera al cambio, no a un tiempo fijo.
    await hasta((q) => document.documentElement.dataset.estilo === q && document.activeElement?.dataset.estiloId === q, 5, queda);
    const foco = await en(() => document.activeElement?.dataset.estiloId ?? null);
    ok((await estilo()) === queda && (await elegida()) === queda && foco === queda, `${key} mueve la elección y el foco a «${queda}»`);
  }

  await cdp("Page.reload");
  await espera(500);
  ok(await hasta(() => !!document.querySelector(".pie button"), 15), "la app volvió tras recargar");
  ok((await estilo()) === "ventana", "recargar conserva el estilo elegido");

  // El panel puede quedar abierto tras recargar (la categoría viaja en el hash).
  if (!(await en(() => !!document.querySelector(".aj-busca-c")))) await abrirAjustes();
  for (const q of ["estilo de la ventana", "vidrio", "islas", "transparente"]) {
    const res = await buscar(q);
    ok(res.includes("Estilo de la ventana"), `el buscador lo encuentra con «${q}»: ${JSON.stringify(res)}`);
  }
  await buscar("islas");
  await en(() => [...document.querySelectorAll(".aj-res-f")].find((x) => x.querySelector(".aj-res-n").textContent === "Estilo de la ventana")?.click());
  ok(await hasta(() => !!document.querySelector('[data-pestana="fondo"][aria-selected="true"]') && !!document.querySelector(".ajes-tarjeta")?.getClientRects().length, 3), "elegir el resultado lleva a la pestaña Fondo");

  // Con «Una sola ventana» los paneles van pegados: el divisor no ocupa lugar y aun así se agarra.
  await en(() => document.querySelector('.pie button[data-panel="ajustes"]')?.click());
  await espera(400);
  const divisor = () =>
    en(() => {
      const d = [...document.querySelectorAll('.acople-divisor[aria-orientation="vertical"]:not([data-inerte])')].find((x) => x.getClientRects().length);
      if (!d) return null;
      const r = d.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
  const anchoBarra = () => en(() => (document.querySelector(".riel")?.closest(".acople-zona") ?? document.querySelector(".riel")).getBoundingClientRect().width);
  const d = await divisor();
  ok(!!d, "en «ventana» hay un divisor entre paneles");
  if (d) {
    const antes = await anchoBarra();
    // Tres píxeles al costado: la franja para agarrarlo es más ancha que la línea.
    const x = d.x + 3;
    const raton = (type, x, extra = {}) => cdp("Input.dispatchMouseEvent", { type, x, y: d.y, button: "left", pointerType: "mouse", ...extra });
    await raton("mouseMoved", x, { button: "none" });
    await raton("mousePressed", x, { buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 8; i++) {
      await raton("mouseMoved", x + i * 10, { buttons: 1 });
      await espera(30);
    }
    await raton("mouseReleased", x + 80, { clickCount: 1 });
    await espera(300);
    const despues = await anchoBarra();
    ok(despues >= antes + 40, `arrastrarlo agranda el panel: ${Math.round(antes)} → ${Math.round(despues)} px`);
    await foto("estilos-arrastrado");
  }

  await medir(390, 844);
  await cdp("Page.reload");
  await espera(500);
  ok(await hasta(() => !!document.querySelector(".pie button"), 15), "a 390 px la app abre");
  if (!(await en(() => !!document.querySelector(".aj-busca-c")))) await abrirAjustes();
  const res = await buscar("islas");
  ok(await en(() => !!document.querySelector(".aj-res")), "a 390 px el buscador abre su lista");
  ok(!res.includes("Estilo de la ventana"), `a 390 px el buscador no lo ofrece: ${JSON.stringify(res)}`);
  await buscar("");
  await irAFondo();
  ok((await en(() => !!document.querySelector('[data-pestana="color"]'))) && (await tarjetas()) === 0, "a 390 px no están las tarjetas");
  await foto("estilos-390");
} finally {
  ws.close();
  await cerrarElectron(app);
  rmSync(tmp, { recursive: true, force: true });
}
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
