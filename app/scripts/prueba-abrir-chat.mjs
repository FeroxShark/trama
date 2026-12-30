#!/usr/bin/env node
// Abrir un chat, cuadro por cuadro y con la CPU frenada: con la ventana translúcida o lisa, con chats de cientos de mensajes, listos o que
// llegan tarde, y en un celular de 412×915. En ningún cuadro puede haber algo suelto encima, un título escondido o repetido, ni la lista
// encimada con el chat. Con fixtures y sin ventanas: nada toca la sesión real. Para mirar los cuadros, scripts/grabar-abrir-chat.mjs.
//   npm run build && node scripts/prueba-abrir-chat.mjs
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function abrir(ancho, alto, celu, { variante, vidrio, tema }) {
  const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-seabre-")));
  const casa = path.join(tmp, "casa");
  mkdirSync(casa);
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_STATE: path.join(tmp, "estado"), HILOS_PERFIL: path.join(tmp, "perfil"), HILOS_AISLAR_PERMITE: path.resolve(raiz, "..", "motor"), HILOS_CAPTURA: "calientes", HILOS_VARIANTE: variante, HILOS_PANTALLA: path.join(tmp, "p"), HILOS_PANTALLA_MS: "600000", HILOS_TAM: `${ancho} ${alto}`, HILOS_ESCALA: "1", HILOS_TACTIL: celu ? "1" : "0", HILOS_IDIOMA: "es", ...(tema ? { HILOS_TEMA: tema } : null), ...(vidrio ? { HILOS_VIDRIO: path.join(raiz, "build", "icon.png") } : null) },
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
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    pend.get(m.id)?.(m);
  });
  const cdp = (method, params = {}) => new Promise((r) => { pend.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  async function en(fn, ...args) {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  }
  await espera(3000);
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  if (celu) {
    // Un teléfono de verdad: el dedo en vez del mouse (`pointer: coarse`), que es lo que prende el deslizar.
    await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile: true });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await espera(400);
  }

  /** El toque de verdad: el dedo en el celular, el mouse en la computadora. */
  async function tocarEn(x, y) {
    if (celu) {
      await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
      await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    }
  }
  const tocar = async (sel) => {
    const p = await en((sel) => { const e = document.querySelector(sel); e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
    await tocarEn(p.x, p.y);
  };
  const ids = await en(() => [...document.querySelectorAll(".lista button[data-lider]")].map((b) => b.dataset.lider));
  const fila = (i) => `.lista button[data-lider="${ids[i]}"]`;
  const cerrar = () => app.kill("SIGKILL");
  return { cdp, en, tocar, fila, cerrar };
}

/** Mira la pantalla en cada cuadro hasta `cortar`. Lo que esté mal queda anotado una vez, con el momento. */
const vigilar = (a) =>
  a.en(() => {
    const app = document.querySelector(".app");
    const deBody = new Set(document.body.children);
    const v = (window.__vigia = { cuadros: 0, leyendo: 0, mal: {}, sigue: true });
    const t0 = performance.now();
    const mal = (que) => (v.mal[que] ??= Math.round(performance.now() - t0));
    const mirar = () => {
      if (!v.sigue) return;
      v.cuadros++;
      if (document.querySelector(".conv-leyendo")) v.leyendo++;
      for (const n of document.body.children) if (!deBody.has(n) && n.getAttribute("aria-hidden") === "true") mal(`algo suelto encima (${n.className})`);
      for (const n of document.querySelectorAll(".hilo .migas .ruta-tit, .hilo .migas .mm-logo svg, .lista button[data-lider] :is(.cal-tit-chat, [data-titulo], .lch-logo)")) if (getComputedStyle(n).opacity === "0") mal("un título o un logo escondido");
      const [barra, hilo] = [app.querySelector(".barra-cuerpo"), app.querySelector("main.hilo")];
      if (barra && hilo && getComputedStyle(hilo).visibility === "visible") {
        const [b, h] = [barra.getBoundingClientRect(), hilo.getBoundingClientRect()];
        if (Math.min(b.right, h.right) - Math.max(b.left, h.left) > 2) mal("la lista encimada con el chat");
      }
      for (const n of [app.querySelector(".barra"), barra, hilo]) if (n && getComputedStyle(n).clipPath !== "none") mal("la lista o el chat recortados");
      requestAnimationFrame(mirar);
    };
    mirar();
  });
const cortar = (a) => a.en(() => ((window.__vigia.sigue = false), { ...window.__vigia, titulo: document.querySelector(".hilo .ruta-tit")?.textContent }));

async function caso(nombre, { celu = false, freno, tarda = false, ...como }) {
  const a = await abrir(...(celu ? [412, 915] : [1366, 768]), celu, { variante: `renglones-eternos${tarda ? "-tarda" : ""}`, ...como });
  const bien = (v, que) => ok(v.cuadros > 5 && !Object.keys(v.mal).length, `${nombre}: ${que} (${v.cuadros} cuadros${Object.entries(v.mal).map(([q, t]) => `; ${q}, a los ${t} ms`).join("")})`);
  const VOLVER = ".hilo .migas .lado";
  const enChat = () => a.en(() => document.querySelector(".app").hasAttribute("data-oculta"));
  if (celu && (await enChat())) {
    await a.tocar(VOLVER);
    await espera(600);
  }
  await a.tocar(a.fila(0));
  await espera(1200);
  if (celu) {
    await a.tocar(VOLVER);
    await espera(600);
  }
  await a.cdp("Emulation.setCPUThrottlingRate", { rate: freno });

  await vigilar(a);
  await a.tocar(a.fila(1));
  await espera(2500);
  const ida = await cortar(a);
  bien(ida, "al abrir no hay nada raro en ningún cuadro");
  ok(ida.titulo === "recetario", `${nombre}: quedó abierto el que se tocó (${ida.titulo})`);
  if (tarda) ok(ida.leyendo > 0, `${nombre}: el chat llegó tarde de verdad (${ida.leyendo} cuadros leyendo)`);

  await vigilar(a);
  if (celu) await a.tocar(VOLVER);
  else {
    // Varios seguidos, sin esperar, y el que ya está abierto.
    for (const i of [2, 0, 1, 1]) {
      await a.tocar(a.fila(i));
      await espera(120);
    }
  }
  await espera(2500);
  const vuelta = await cortar(a);
  bien(vuelta, celu ? "al volver a la lista, tampoco" : "varios seguidos y el que ya está abierto, tampoco");
  if (celu) ok(!(await enChat()), `${nombre}: quedó en la lista`);
  else ok(vuelta.titulo === "recetario", `${nombre}: quedó abierto el último (${vuelta.titulo})`);
  a.cerrar();
}

// De a dos a la vez: cada una es una ventana aparte.
await Promise.all([caso("ventana translúcida, chat que llega tarde", { vidrio: true, tarda: true, freno: 4 }), caso("celular, chat que llega tarde", { celu: true, tarda: true, freno: 4 })]);
await Promise.all([caso("ventana lisa, tema claro", { tema: "claro", freno: 4 }), caso("celular, chat listo", { celu: true, freno: 6 })]);
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
