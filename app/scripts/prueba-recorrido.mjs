#!/usr/bin/env node
// La pantalla del Recorrido (src/recorrido) con los datos de ejemplo (`HILOS_CAPTURA=recorrido`), sin ventana y por CDP: contestar con
// una opción y con texto propio, deshacer, cambiar el destino, saltear, el teclado y la rueda, el visor y, en un celular de mentira, el
// dedo y los blancos de 44 px. Lo que la pantalla manda queda en `window.__recorrido` (muestra.tsx): nada toca `pa` ni el motor.
//   npx vite build && npx tsc -p tsconfig.electron.json && node scripts/prueba-recorrido.mjs
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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

let puertos = 9300 + Math.floor(Math.random() * 500);
async function abrir({ W, H, celular = false, idioma = "es" }) {
  const casa = mkdtempSync(path.join(os.tmpdir(), "trama-recorrido-"));
  mkdirSync(path.join(casa, "estado"));
  writeFileSync(path.join(casa, "estado", "preferencias.json"), JSON.stringify({ guias: { off: true, vistas: {} } }));
  const puerto = puertos++;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: idioma, HILOS_FIXTURES: "1", HILOS_CAPTURA: "recorrido", HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(casa, "estado"), HILOS_PRUEBA_PERFIL: path.join(casa, "perfil"), HILOS_AGY: "/nonexistent/agy", ...(celular ? { HILOS_TACTIL: "1" } : {}) },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 200 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      url = ts.find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) throw new Error("la app no abrió");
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
  const en = async (expresion) => {
    const r = await cdp("Runtime.evaluate", { expression: expresion, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (expresion, vueltas = 100) => {
    for (let i = 0; i < vueltas; i++) {
      const v = await en(expresion).catch(() => null);
      if (v) return v;
      await espera(50);
    }
    return null;
  };
  await cdp("Page.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: celular ? 2 : 1, mobile: celular });
  if (celular) await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await hasta(`!!document.querySelector(".rc .rc-parada")`, 200);

  const centro = (sel) => en(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return b.width ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; })()`);
  /** Un toque de verdad (mouse o dedo) en el centro del elemento. */
  const tocar = async (sel) => {
    await hasta(`document.getAnimations().every((a) => a.playState !== "running" || a.effect.getTiming().iterations === Infinity)`);
    const p = await centro(sel);
    if (!p) return ok(false, `no está ${sel}`);
    if (celular) {
      await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
      await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...p });
      await cdp("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...p });
      await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...p });
    }
    await espera(60);
  };
  const TECLAS = { Escape: 27, Enter: 13, ArrowLeft: 37, ArrowRight: 39 };
  const tecla = async (key) => {
    const extra = { key, code: key, windowsVirtualKeyCode: TECLAS[key], ...(key === "Enter" ? { text: "\r" } : {}) };
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", ...extra });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...extra });
    await espera(80);
  };
  const escribir = async (text) => {
    await cdp("Input.insertText", { text });
    await espera(80);
  };
  /** El dedo de un punto a otro. */
  const arrastrar = async (desde, hacia) => {
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [desde] });
    for (let i = 1; i <= 6; i++) await cdp("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: desde.x + ((hacia.x - desde.x) * i) / 6, y: desde.y + ((hacia.y - desde.y) * i) / 6 }] });
    // Se frena antes de soltar: sin eso Chromium lo toma como un envión y el toque que sigue sólo lo corta (sin clic).
    await espera(250);
    await cdp("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [hacia] });
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await espera(250);
  };
  const paso = () => en(`document.querySelector(".rc").dataset.paso`);
  const registro = () => en(`window.__recorrido`);
  const cerrar = async () => {
    ws.close();
    await cerrarElectron(app);
  };
  return { cdp, en, hasta, tocar, tecla, escribir, arrastrar, paso, registro, cerrar };
}

const boton = (i) => `.rc-ops .rc-op:nth-child(${i})`;
const PEDIDO = ".rc-tx";

// ---------------------------------------------------------------- computadora
{
  const v = await abrir({ W: 1514, H: 842 });
  ok((await v.paso()) === "0" && (await v.en(`document.querySelector(".rc-n").textContent`)) === "1 de 3", "arranca en la primera de tres");
  ok(await v.en(`[...document.querySelectorAll(".rc-dip figcaption")].map((e) => e.textContent).join() === "Antes,Ahora"`), "antes y ahora con su rótulo");
  ok(await v.en(`(() => { const [a, b] = [...document.querySelectorAll(".rc-foto")].map((e) => e.getBoundingClientRect()); return Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1; })()`), "las dos imágenes del mismo tamaño");
  ok(await v.en(`!!document.querySelector(".rc-otro textarea") && document.querySelectorAll(".rc-op").length === 2`), "dos opciones y además «Otro»");

  await v.tocar(".rc-foto");
  ok(await v.hasta(`!!document.querySelector(".visor-img img")`), "tocar la imagen abre el visor");
  await v.tecla("Escape");
  ok(await v.hasta(`!document.querySelector(".visor-img")`), "Esc cierra el visor");
  ok((await v.paso()) === "0" && (await v.registro()).salteos === 0, "…y no saltea");

  await v.tocar(boton(1));
  ok(await v.hasta(`document.querySelector(".rc-dije b")?.textContent === "Azul"`), "contestar con una opción la muestra");
  ok((await v.registro()).respuestas.length === 0, "…y todavía no salió (se puede deshacer)");
  ok(await v.hasta(`document.querySelector(".rc").dataset.paso === "1"`), "a los 2 s pasa sola a la siguiente");
  ok(JSON.stringify((await v.registro()).respuestas) === `[["carrito","Azul"]]`, "salió una vez: carrito, Azul");

  await v.tocar(boton(1));
  await v.hasta(`!!document.querySelector("[data-ac=deshacer]")`);
  await v.tocar("[data-ac=deshacer]");
  await espera(2300);
  ok((await v.registro()).respuestas.length === 1 && (await v.paso()) === "1", "Deshacer: no sale nada y se queda");

  await v.tocar(".rc-otro textarea");
  await v.escribir("que pruebe dos veces");
  await v.tecla("ArrowLeft");
  ok((await v.paso()) === "1", "con el foco en la caja las flechas no pasan de parada");
  ok(await v.en(`document.querySelector(".rc-otro-va").textContent.includes("que pruebe dos veces")`), "dice qué le llega al chat");
  await v.tecla("Enter");
  ok(await v.hasta(`window.__recorrido.respuestas.length === 2`), "la respuesta propia sale");
  ok(JSON.stringify((await v.registro()).respuestas[1]) === `["luces","que pruebe dos veces"]`, "luces, con el texto escrito");

  await v.hasta(`document.querySelector(".rc").dataset.paso === "2"`);
  await v.tecla("ArrowLeft");
  ok((await v.paso()) === "1", "flecha izquierda: atrás");
  await v.tecla("ArrowRight");
  ok((await v.paso()) === "2", "flecha derecha: adelante");
  await v.tocar("[data-ac=antes]");
  ok((await v.paso()) === "1", "el botón Anterior");
  await espera(700);
  await v.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: 750, y: 300, deltaX: 0, deltaY: 120 });
  ok(await v.hasta(`document.querySelector(".rc").dataset.paso === "2"`), "la rueda pasa de parada");

  // Lo nuevo: a dónde va.
  await v.tocar("[data-ac=pedir]");
  ok(await v.hasta(`document.querySelector(".rc-compo").dataset.abierta === "si"`), "«Pedir algo nuevo» abre la caja");
  ok((await v.en(`document.querySelector(".rc-compo").dataset.va`)) === "nuevo", "sin texto: chat nuevo");
  await v.tocar(PEDIDO);
  await v.escribir("que el carrito nuevo recuerde lo que dejaste");
  ok((await v.en(`document.querySelector(".rc-compo").dataset.va + " " + document.querySelector("[data-camino=chat] b").textContent`)) === "chat carrito nuevo", "nombra un chat abierto: va a ése");
  await v.tocar("[data-camino=nuevo]");
  ok((await v.en(`document.querySelector(".rc-compo").dataset.va`)) === "nuevo", "un toque lo cambia a chat nuevo");
  await v.tocar("[data-camino=chat]");
  ok(await v.hasta(`document.querySelectorAll(".rc-ch").length === 4`), "«chat abierto» muestra los cuatro");
  await v.tocar(`.rc-ch[data-chat="alfa"]`);
  ok((await v.en(`document.querySelector("[data-camino=chat] b").textContent`)) === "bot de trading simulado", "se elige otro de un toque");
  await v.tocar("[data-camino=nuevo]");
  await v.tocar("[data-camino=nuevo]");
  await v.tocar("[data-ac=cambiarProyecto]");
  await v.tocar(`.rc-pr[data-proy="ideas"]`);
  ok(await v.en(`document.querySelector(".rc-en small").textContent === "Lo elegiste vos"`), "el proyecto elegido a mano queda dicho");
  await v.tecla("Escape");
  ok((await v.en(`document.querySelector(".rc").dataset.vista`)) === "chico", "Esc cierra la lista de destinos");
  await v.tocar(PEDIDO);
  await v.tecla("Enter");
  ok(JSON.stringify((await v.registro()).pedidos) === JSON.stringify([[{ tipo: "nuevo", proyecto: "/proyectos/ideas" }, "que el carrito nuevo recuerde lo que dejaste"]]), "el pedido sale con el destino elegido");

  await v.tocar("[data-ac=abrir]");
  ok(JSON.stringify((await v.registro()).abiertos) === `["alfa"]`, "«Abrir el chat» avisa cuál");
  await v.tecla("Escape");
  ok((await v.paso()) === "fin" && (await v.registro()).salteos === 1, "Esc saltea hasta el final");
  ok(await v.en(`document.querySelector(".rc-fin h1").textContent === "Queda una pregunta." && document.querySelector(".rc-fin p").textContent.includes("mejoras barra de chat")`), "el final dice lo que falta y lo que sigue trabajando");
  await v.tocar("[data-ir=alfa]");
  ok((await v.paso()) === "2", "«Contestar» vuelve a esa pregunta");
  await v.tocar(boton(1));
  await v.hasta(`window.__recorrido.respuestas.length === 3`);
  ok(await v.hasta(`document.querySelector(".rc-fin h1")?.textContent === "Estás al día."`), "contestado todo: estás al día");
  await v.tocar("[data-ac=deNuevo]");
  ok((await v.paso()) === "0", "«Ver de nuevo» vuelve a la primera");

  await v.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await v.tecla("ArrowRight");
  ok(await v.en(`document.querySelector(".rc").getAnimations({ subtree: true }).every((a) => a.effect.getTiming().duration < 1)`), "con «reducir movimiento», quieto");
  await v.cerrar();
}

// ---------------------------------------------------------------- celular, con el dedo
{
  const v = await abrir({ W: 412, H: 915, celular: true, idioma: "en" });
  const chicos = () =>
    v.en(`[...document.querySelectorAll(".rc button")].filter((e) => e.checkVisibility() && !e.closest("[inert]")).map((e) => [e.className || e.ariaLabel, e.getBoundingClientRect()]).filter(([, b]) => b.width && (b.width < 43.5 || b.height < 43.5)).map(([n, b]) => n + " " + Math.round(b.width) + "x" + Math.round(b.height))`);
  let c = await chicos();
  ok(!c.length, `blancos de 44 px en la parada ${c.join(", ")}`);
  await v.arrastrar({ x: 340, y: 300 }, { x: 60, y: 310 });
  ok(await v.hasta(`document.querySelector(".rc").dataset.paso === "1"`), "el dedo hacia la izquierda pasa a la siguiente");
  await v.arrastrar({ x: 60, y: 300 }, { x: 340, y: 310 });
  ok(await v.hasta(`document.querySelector(".rc").dataset.paso === "0"`), "y hacia la derecha vuelve");
  ok((await v.registro()).respuestas.length === 0, "arrastrar no contesta nada");
  await v.tocar(boton(2));
  ok(await v.hasta(`window.__recorrido.respuestas[0]?.[1] === "Black"`), "tocar una opción con el dedo contesta");
  await v.hasta(`document.querySelector(".rc").dataset.paso === "1"`);
  await v.tocar("[data-ac=pedir]");
  c = await chicos();
  ok(!c.length, `blancos de 44 px con la caja abierta ${c.join(", ")}`);
  await v.tocar("[data-camino=chat]");
  await v.hasta(`!!document.querySelector(".rc-ch")`);
  c = await chicos();
  ok(!c.length, `blancos de 44 px con los destinos abiertos ${c.join(", ")}`);
  await v.tocar(".rc-ch");
  await v.tocar("[data-ac=noPedir]");
  await v.tocar("[data-ac=saltear]");
  ok((await v.paso()) === "fin" && (await v.registro()).salteos === 1, "la cruz saltea");
  await v.cerrar();
}

console.log(fallas ? `\n${fallas} FALLAS` : "\ntodo bien");
process.exit(fallas ? 1 : 0);
