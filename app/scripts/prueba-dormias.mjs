#!/usr/bin/env node
// «Mientras dormías» (src/hilo/dormias/), en la app compilada y sin pantalla (`captura=dormias`), a 412×915, 360×640 con letra 17,
// 1366×768 y 1920×1080, en es y en. Comprueba: la tarjeta ocupa el ancho que le toca y nada queda cortado ni encimado; tocar una foto
// sólo la agranda; contestar las tres vacía la pila; cerrar (la X, Escape, afuera, Atrás) deja la pastilla y la pastilla la reabre.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-dormias.mjs
//   FOTOS=<carpeta>: deja las capturas y el GIF del recorrido, celular y PC (necesita ffmpeg).
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = carpetaTemporal("trama-dormias-");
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
    HILOS_CAPTURA: "dormias",
    HILOS_VARIANTE: "3",
    HILOS_PANTALLA: path.join(tmp, "pantalla"),
    HILOS_PANTALLA_MS: "600000",
    HILOS_TAM: "1920 1080",
    HILOS_ESCALA: "1",
    HILOS_IDIOMA: "es",
  },
  stdio: process.env.VERBOSO ? "inherit" : "ignore",
});
process.on("exit", () => app.kill("SIGKILL"));

async function conectar() {
  for (let i = 0; i < 300; i++) {
    try {
      const p = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page" && /^(file|https?):/.test(t.url));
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
let alCuadro = null;
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  }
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
  for (let i = 0; i < 200; i++) {
    const v = await en(fn, ...args).catch(() => null);
    if (v) return v;
    await espera(40);
  }
  ok(false, `no llegó: ${que}`);
  return null;
};

await cdp("Page.enable");
await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });

const PANTALLAS = {
  celu: { ancho: 412, alto: 915, celular: true },
  chico: { ancho: 360, alto: 640, celular: true, letra: 17 },
  notebook: { ancho: 1366, alto: 768 },
  pc: { ancho: 1920, alto: 1080 },
};
let pantalla = PANTALLAS.pc;

async function abrir(nombre, { variante = "3", idioma = "es" } = {}) {
  pantalla = PANTALLAS[nombre];
  await cdp("Emulation.setTouchEmulationEnabled", pantalla.celular ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
  await cdp("Emulation.setDeviceMetricsOverride", { width: pantalla.ancho, height: pantalla.alto, deviceScaleFactor: 1, mobile: !!pantalla.celular });
  const u = new URL(await en(() => location.href));
  u.searchParams.set("captura", "dormias");
  u.searchParams.set("variante", variante);
  u.searchParams.set("idioma", idioma);
  u.searchParams.set("letra", String(pantalla.letra ?? 13));
  await en(() => (window.__vieja = true));
  await cdp("Page.navigate", { url: u.href });
  await hasta("la app", () => !window.__vieja && !!document.querySelector(".app"));
  await hasta("las tarjetas o la pastilla", (v) => !!document.querySelector("[data-dormias] .dm-tarjeta, [data-dormias-pastilla]") || v.startsWith("0-pastilla"), variante);
  await espera(500);
}

/** El centro del primer `sel` visible; `null` si no está. Lo trae a la vista si su zona se desliza. */
const centro = (sel, texto = null) =>
  en(
    (sel, texto) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length && !e.disabled && (texto === null || e.textContent.includes(texto)));
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    },
    sel,
    texto,
  );
async function tocarEn(x, y) {
  if (pantalla.celular) {
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }
}
async function tocar(sel, texto = null) {
  await espera(350);
  const p = await centro(sel, texto);
  if (!p) {
    ok(false, `no está para tocar: ${sel} ${texto ?? ""}`);
    return false;
  }
  await tocarEn(p.x, p.y);
  return true;
}
const foto = async () => (await cdp("Page.captureScreenshot", { format: "png" })).result.data;
async function sacar(nombre) {
  if (!fotos) return;
  await espera(450);
  writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(await foto(), "base64"));
}

/** La tarjeta de adelante: su caja, lo que se sale de ella, el texto cortado y lo que se pisa. */
const medir = () =>
  en(() => {
    const todas = [...document.querySelectorAll("[data-dormias] .dm-tarjeta")];
    const t = todas.at(-1);
    if (!t) return null;
    const r = t.getBoundingClientRect();
    const fuera = [];
    const cortado = [];
    for (const e of t.querySelectorAll("h2, h3, p, span, button, textarea")) {
      if (!e.getClientRects().length) continue;
      const b = e.getBoundingClientRect();
      if (b.width && (b.left < r.left - 1 || b.right > r.right + 1)) fuera.push(e.className || e.tagName);
      const s = getComputedStyle(e);
      if (s.overflow !== "visible" && e.tagName !== "TEXTAREA" && (e.scrollWidth > e.clientWidth + 1 || (s.textOverflow === "ellipsis" && e.scrollHeight > e.clientHeight + 1))) cortado.push(`${e.className || e.tagName}: ${e.textContent.slice(0, 30)}`);
    }
    // La parte que se ve: recortada por las zonas que deslizan.
    const aLaVista = (e) => {
      let { left, right, top, bottom } = e.getBoundingClientRect();
      for (let p = e.parentElement; p && p !== t; p = p.parentElement) {
        if (getComputedStyle(p).overflowY === "visible") continue;
        const c = p.getBoundingClientRect();
        [left, right, top, bottom] = [Math.max(left, c.left), Math.min(right, c.right), Math.max(top, c.top), Math.min(bottom, c.bottom)];
      }
      return { left, right, top, bottom };
    };
    // Lo que se toca no se pisa entre sí.
    const botones = [...t.querySelectorAll("button, textarea")].filter((e) => e.getClientRects().length && !e.closest(".fp-marco"));
    const pisados = [];
    for (let i = 0; i < botones.length; i++)
      for (let j = i + 1; j < botones.length; j++) {
        const a = aLaVista(botones[i]);
        const b = aLaVista(botones[j]);
        // Lo que se escribe queda pegado abajo, con fondo propio: lo que desliza por detrás no está encimado.
        if (!!botones[i].closest(".tp-pie") !== !!botones[j].closest(".tp-pie")) continue;
        if (botones[i].contains(botones[j]) || botones[j].contains(botones[i])) continue;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) pisados.push(`${botones[i].className} / ${botones[j].className}`);
      }
    const zona = t.querySelector(".dm-cuerpo, .dm-filas");
    return { x: r.x, y: r.y, ancho: r.width, alto: r.height, abajo: r.bottom, fuera, cortado, pisados, desliza: zona ? zona.scrollHeight - zona.clientHeight : 0, vw: innerWidth, vh: innerHeight, ancha: document.documentElement.scrollWidth };
  });
async function revisar(que) {
  await espera(350);
  const m = await medir();
  if (!m) return ok(false, `${que}: no hay tarjeta`);
  const anchoBien = pantalla.celular ? m.ancho >= m.vw - 40 : m.ancho >= Math.min(900, m.vw - 60);
  ok(anchoBien, `${que}: ancho ${Math.round(m.ancho)} de ${m.vw}`);
  ok(m.y >= 0 && m.abajo <= m.vh + 1 && m.ancha <= m.vw, `${que}: entra en la pantalla (${Math.round(m.y)}–${Math.round(m.abajo)} de ${m.vh})`);
  ok(!m.fuera.length && !m.cortado.length && !m.pisados.length, `${que}: nada cortado ni encimado ${[...m.fuera, ...m.cortado, ...m.pisados].join(" | ")}`);
  if (m.desliza > 1) console.log(`      (${que}: el contenido desliza ${m.desliza}px adentro de la tarjeta)`);
}

const hayPila = () => en(() => !!document.querySelector("[data-dormias] .dm-tarjeta"));
const sinPila = () => hasta("se cerró", () => !document.querySelector("[data-dormias]"));
const pastilla = () => en(() => document.querySelector("[data-dormias-pastilla]")?.textContent ?? null);
const cuenta = () => en(() => [...document.querySelectorAll("[data-dormias] .dm-n")].at(-1)?.textContent ?? null);
const enTarjeta = "[data-dormias] .dm-tarjeta:last-of-type";

/** Contesta la tarjeta a la vista: elige la primera opción con su botón y manda. */
async function contestar() {
  await tocar(`${enTarjeta} .fp-grupo .fp-op > button:not(.fp-ver), ${enTarjeta} .tp-ops .tp-op`);
  await tocar(`${enTarjeta} .tp-enviar`);
}

// --- El recorrido, en las cuatro pantallas y los dos idiomas ---------------------------------------------------------------------
for (const nombre of Object.keys(PANTALLAS)) {
  for (const idioma of ["es", "en"]) {
    const de = `${nombre} ${idioma}`;
    await abrir(nombre, { idioma });
    await revisar(`${de} primera`);
    ok(await en((t) => document.querySelector("[data-dormias] .dm-tapa h2")?.textContent === t, idioma === "es" ? "Mientras dormías" : "While you slept"), `${de}: el título`);
    ok(await en(() => document.querySelectorAll("[data-dormias] .dm-fila").length === 5), `${de}: un renglón por chat que trabajó`);
    await sacar(`${nombre}-${idioma}-0`);
    await tocar(`${enTarjeta} .dm-boton`);
    for (let k = 1; k <= 3; k++) {
      await hasta(`la pregunta ${k}`, (t) => [...document.querySelectorAll("[data-dormias] .dm-n")].at(-1)?.textContent === t, idioma === "es" ? `${k} de 3` : `${k} of 3`);
      await espera(400);
      await revisar(`${de} pregunta ${k}`);
      await sacar(`${nombre}-${idioma}-${k}`);
      if (k === 1) {
        // Tocar la foto sólo la agranda: la pregunta sigue sin elegir.
        await tocar(`${enTarjeta} .fp-ver`);
        const visor = await hasta(`${de}: el visor`, () => !!document.querySelector(".visor-img"));
        if (visor && idioma === "es") await sacar(`${nombre}-visor`);
        await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await espera(500);
        ok(await hayPila(), `${de}: Escape cierra la foto y deja las tarjetas`);
        ok(await en(() => !document.querySelector('[data-dormias] [aria-pressed="true"]')), `${de}: mirar la foto no elige`);
      }
      await contestar();
      if (k === 1) {
        await espera(500);
        await revisar(`${de} elegida o la que sigue`);
      }
    }
    await hasta(`${de}: listo`, () => !!document.querySelector("[data-dormias] .dm-listo"));
    await sacar(`${nombre}-${idioma}-4`);
    await sinPila();
    ok((await pastilla()) === null, `${de}: contestadas las tres, no queda pila ni pastilla`);
  }
}

// --- Cerrar, la pastilla y las variantes ------------------------------------------------------------------------------------------
for (const nombre of ["celu", "chico", "pc"]) {
  await abrir(nombre);
  await tocar(`${enTarjeta} .dm-x`);
  await sinPila();
  ok((await pastilla())?.includes("Faltan 3"), `${nombre}: la X deja «Faltan 3» (${await pastilla()})`);
  await sacar(`${nombre}-pastilla`);
  await tocar("[data-dormias-pastilla]");
  await hasta("reabre en la primera", () => [...document.querySelectorAll("[data-dormias] .dm-n")].at(-1)?.textContent === "1 de 3");
  await contestar();
  await hasta("la segunda", () => [...document.querySelectorAll("[data-dormias] .dm-n")].at(-1)?.textContent === "2 de 3");
  await espera(500);
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sinPila();
  ok((await pastilla())?.includes("Faltan 2"), `${nombre}: Escape deja «Faltan 2» (${await pastilla()})`);
  await tocar("[data-dormias-pastilla]");
  await hasta("reabre en la que sigue", () => [...document.querySelectorAll("[data-dormias] .dm-n")].at(-1)?.textContent === "2 de 3");
  await espera(400);
  if (PANTALLAS[nombre].celular) await en(() => history.back());
  else await tocarEn(8, 300);
  await sinPila();
  ok((await pastilla()) !== null, `${nombre}: ${PANTALLAS[nombre].celular ? "Atrás" : "tocar afuera"} la cierra y queda la pastilla`);
}

for (const nombre of ["celu", "pc"]) {
  await abrir(nombre, { variante: "1" });
  ok(await en(() => document.querySelector("[data-dormias] .dm-boton")?.textContent === "1 para elegir"), `${nombre}: con una, «1 para elegir»`);
  await tocar(`${enTarjeta} .dm-boton`);
  await hasta("1 de 1", () => [...document.querySelectorAll("[data-dormias] .dm-n")].at(-1)?.textContent === "1 de 1");
  await contestar();
  await sinPila();
  ok((await pastilla()) === null, `${nombre}: contestada la única, no queda nada`);

  await abrir(nombre, { variante: "0-tarde" });
  await revisar(`${nombre} sin preguntas`);
  ok(await en(() => document.querySelector("[data-dormias] .dm-tapa h2")?.textContent === "Mientras no estabas"), `${nombre}: de día dice «Mientras no estabas»`);
  await sacar(`${nombre}-sin-preguntas`);
  await tocar(`${enTarjeta} .dm-boton`, "Listo");
  await sinPila();
  ok((await pastilla()) === null, `${nombre}: «Listo» no deja pastilla`);

  await abrir(nombre);
  await tocar(`${enTarjeta} .dm-fila`, "Compras");
  await sinPila();
  ok(await hasta("el chat abierto", () => !!document.querySelector(".hilo") && document.body.textContent.includes("Compras")), `${nombre}: tocar un renglón abre el chat`);
  ok((await pastilla())?.includes("Faltan 3"), `${nombre}: y quedan las tres en la pastilla`);
  await sacar(`${nombre}-en-un-chat`);
}

// Claro: se mira.
await abrir("celu");
await en(() => (document.documentElement.dataset.tema = "claro"));
await sacar("celu-claro-0");
await tocar(`${enTarjeta} .dm-boton`);
await sacar("celu-claro-1");
await abrir("pc");
await en(() => (document.documentElement.dataset.tema = "claro"));
await tocar(`${enTarjeta} .dm-boton`);
await sacar("pc-claro-1");

// --- El GIF del recorrido entero ---------------------------------------------------------------------------------------------------
if (fotos) {
  for (const nombre of ["celu", "pc"]) {
    const dir = path.join(tmp, `gif-${nombre}`);
    mkdirSync(dir, { recursive: true });
    await abrir(nombre);
    const lista = [];
    let k = 0;
    const cuadro = async (seg) => {
      const f = path.join(dir, `${String(k++).padStart(3, "0")}.png`);
      writeFileSync(f, Buffer.from(await foto(), "base64"));
      lista.push(`file '${f}'`, `duration ${seg}`);
    };
    const transicion = async () => {
      for (let i = 0; i < 4; i++) await cuadro(0.07);
      await espera(400);
    };
    await cuadro(2);
    await tocar(`${enTarjeta} .dm-boton`);
    await transicion();
    for (let q = 1; q <= 3; q++) {
      await espera(300);
      await cuadro(1.6);
      await tocar(`${enTarjeta} .fp-grupo .fp-op > button:not(.fp-ver), ${enTarjeta} .tp-ops .tp-op`);
      await espera(300);
      await cuadro(1.2);
      await tocar(`${enTarjeta} .tp-enviar`);
      await transicion();
    }
    await cuadro(1.2);
    await sinPila();
    await abrir(nombre);
    await tocar(`${enTarjeta} .dm-x`);
    await espera(500);
    await cuadro(2);
    await tocar("[data-dormias-pastilla]");
    await espera(600);
    await cuadro(1.5);
    lista.push(lista.at(-2));
    writeFileSync(path.join(dir, "lista.txt"), lista.join("\n"));
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "lista.txt"), "-vf", "split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse", "-fps_mode", "vfr", path.join(fotos, `recorrido-${nombre}.gif`)]);
    rmSync(dir, { recursive: true, force: true });
    ok(true, `recorrido-${nombre}.gif`);
  }
}

console.log(fallas ? `${fallas} fallas` : "todo bien");
app.kill("SIGKILL");
process.exit(fallas ? 1 : 0);
