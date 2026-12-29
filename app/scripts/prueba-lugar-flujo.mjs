#!/usr/bin/env node
// El lugar del mapa de flujo (src/hilo/flujo/LugarFlujo.tsx) con la app offscreen (HILOS_PRUEBA, fixtures y fakes, nunca la Trama de verdad):
//   - abrir, cerrar y plegar no vuelve a montar el chat: es el mismo nodo, con lo escrito y donde se estaba leyendo;
//   - el ancho justo, el arrastre (queda guardado) y el doble clic;
//   - lo que se desliza es `transform`; en un chat quieto se guarda solo y en uno con trabajo vuelve;
//   - en una ventana angosta no le saca lugar al chat.
//   npm run build && node scripts/prueba-lugar-flujo.mjs        (FOTOS=<carpeta> deja las capturas)
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function abrir(variante, ancho, alto, extra = {}) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-lugar-"));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const base = { ...process.env };
  for (const k of ["ELECTRON_RUN_AS_NODE", "HILOS_MOTOR", "TRAMA_UNIDAD"]) delete base[k];
  const proc = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: {
      ...base,
      HILOS_PRUEBA: "200",
      HILOS_CAPTURA: "lider-estado",
      HILOS_CAPTURA_MS: "200000",
      HILOS_VARIANTE: variante,
      HILOS_IDIOMA: "es",
      HILOS_TAM: `${ancho} ${alto}`,
      HILOS_STATE: path.join(tmp, "hilos"),
      HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
      HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
      PA_STATE: path.join(tmp, "pa"),
      HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
      HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
      HILOS_AGY: "/nonexistent/agy",
      HILOS_TABLERO: "/bin/false",
      ...extra,
    },
    stdio: "ignore",
  });
  const cerrar = () => {
    proc.kill();
    rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  let url = null;
  for (let i = 0; i < 150 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      url = ts.find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) {
    cerrar();
    throw new Error("la app no abrió el puerto de CDP");
  }
  const ws = new WebSocket(url);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    pend.get(m.id)?.(m);
    pend.delete(m.id);
  });
  ws.addEventListener("close", () => {
    for (const r of pend.values()) r({ error: { message: "la ventana de prueba se cerró" } });
    pend.clear();
  });
  const cdp = (method, params = {}) =>
    new Promise((r) => {
      pend.set(++n, r);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.error || r.result?.exceptionDetails) throw new Error(r.error?.message ?? r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  /** Espera a que `fn` dé algo verdadero (o se rinde a los 8 s y devuelve lo último). */
  const hasta = async (fn, ...args) => {
    let v;
    for (let i = 0; i < 160; i++) {
      v = await en(fn, ...args);
      if (v) return v;
      await espera(50);
    }
    return v;
  };
  await cdp("Page.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false });
  await hasta(() => !!document.querySelector(".flujo-lugar-chat .caja textarea") && !!document.querySelector(".flujo-lugar-chat .conv-zona"));
  await en(() => document.querySelector(".app").classList.remove("pointer-events-none"));
  const raton = (type, x, y, mas = {}) => cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...mas });
  const foto = async (nombre) => {
    if (!fotos) return;
    await raton("mouseMoved", 5, 5, { button: "none" });
    await espera(500);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  };
  return { en, hasta, raton, foto, cerrar };
}

const tocarFlujo = () => [...document.querySelectorAll(".migas .flujo-toggle")].find((b) => b.querySelector(".lucide-cpu")).click();
const quieto = () => !document.getAnimations().some((a) => a.id === "lugar");
const mapaPuesto = () => !!document.querySelector(".flujo-lugar-mapa .flujo-panel") && !document.getAnimations().some((a) => a.id === "lugar");
const sinMapa = () => !document.querySelector(".flujo-lugar-mapa");
const anchos = () => {
  const m = document.querySelector(".flujo-lugar-mapa");
  return { mapa: m ? Math.round(m.getBoundingClientRect().width) : 0, chat: Math.round(document.querySelector(".flujo-lugar-chat").getBoundingClientRect().width), total: document.querySelector(".flujo-lugar").clientWidth };
};
/** Marca los nodos del chat, escribe en la caja y deja la lectura por la mitad. */
const preparar = () => {
  const z = document.querySelector(".flujo-lugar-chat .conv-zona");
  if (z.scrollHeight - z.clientHeight < 1200) {
    const x = document.createElement("div");
    x.style.cssText = "height:1800px;flex:none";
    z.firstElementChild.prepend(x);
  }
  const t = document.querySelector(".flujo-lugar-chat .caja textarea");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(t, "a medio escribir");
  t.dispatchEvent(new Event("input", { bubbles: true }));
  z.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true }));
  z.scrollTop = Math.round((z.scrollHeight - z.clientHeight) / 2);
  window.__chat = { z, t, cajas: document.querySelector(".flujo-lugar-chat") };
};
const chatIgual = () => {
  const c = window.__chat;
  const z = document.querySelector(".flujo-lugar-chat .conv-zona");
  const t = document.querySelector(".flujo-lugar-chat .caja textarea");
  return { mismo: z === c.z && t === c.t && document.querySelector(".flujo-lugar-chat") === c.cajas, texto: t.value, top: Math.round(z.scrollTop) };
};

async function sigueIgual(a, top, que) {
  await espera(200);
  const v = await a.en(chatIgual);
  ok(v.mismo && v.texto === "a medio escribir", `${que}: el chat es el mismo nodo, con lo escrito`);
  ok(Math.abs(v.top - top) <= 40, `${que}: sigue donde se estaba leyendo (${top} → ${v.top})`);
}

async function ancha() {
  const a = await abrir("nueve-flujo", 1920, 1080);
  try {
    ok(await a.en(sinMapa), "arranca sin mapa");
    await a.en(preparar);
    await espera(300);
    const { top } = await a.en(chatIgual);
    await a.en(tocarFlujo);
    ok(await a.hasta(() => document.getAnimations().some((x) => x.id === "lugar" && x.effect.getKeyframes().every((k) => k.transform && !("width" in k)))), "al abrir se desliza con transform");
    ok(await a.hasta(mapaPuesto), "el mapa queda puesto");
    await sigueIgual(a, top, "abrir");
    const justo = await a.en(anchos);
    ok(justo.mapa === 476 && justo.chat === justo.total - justo.mapa, `con nueve toma lo justo y el resto es del chat (${JSON.stringify(justo)})`);

    const d = await a.en(() => {
      const r = document.querySelector(".flujo-lugar-divisor").getBoundingClientRect();
      return { x: r.left + 4, y: r.top + 80 };
    });
    await a.raton("mousePressed", d.x, d.y);
    for (const dx of [20, 60, 120]) await a.raton("mouseMoved", d.x - dx, d.y, { buttons: 1 });
    await a.raton("mouseReleased", d.x - 120, d.y);
    await a.hasta(quieto);
    const tirado = await a.en(anchos);
    ok(tirado.mapa === justo.mapa + 120, `arrastrar el divisor lo agranda (${justo.mapa} → ${tirado.mapa})`);
    ok((await a.en(() => localStorage.getItem("hilos:flujo:anchoMapa"))) === "588", "lo elegido queda guardado");
    const x2 = d.x - 120;
    for (const clickCount of [1, 2]) {
      await a.raton("mousePressed", x2, d.y, { clickCount });
      await a.raton("mouseReleased", x2, d.y, { clickCount });
    }
    await a.hasta(quieto);
    ok((await a.en(anchos)).mapa === justo.mapa && (await a.en(() => localStorage.getItem("hilos:flujo:anchoMapa"))) === null, "doble clic vuelve a lo justo");
    await a.foto("lugar-nueve");

    await a.en(() => document.querySelector(".flujo-lugar-plegar").click());
    ok(await a.hasta(() => !!document.querySelector(".flujo-lugar-tira") && document.querySelector(".flujo-lugar-chat").inert), "el chat se pliega en su tira");
    await a.hasta(quieto);
    await a.foto("lugar-plegado");
    await a.en(() => document.querySelector(".flujo-lugar-btn").click());
    await a.hasta(quieto);
    await sigueIgual(a, top, "plegar y volver");

    await a.en(tocarFlujo);
    ok(await a.hasta(sinMapa), "cerrar lo saca del todo");
    await sigueIgual(a, top, "cerrar");
    // Abrir y cerrar a mitad de camino: termina donde se pidió, sin restos.
    await a.en(tocarFlujo);
    await espera(90);
    await a.en(tocarFlujo);
    await espera(60);
    await a.en(tocarFlujo);
    ok(await a.hasta(mapaPuesto), "tocar tres veces seguidas termina abierto");
    ok((await a.en(() => getComputedStyle(document.querySelector(".flujo-lugar-mapa")).transform)) === "none", "sin quedar corrido");
    await sigueIgual(a, top, "tres toques");

    // Otro chat sin nadie trabajando: guardado; al volver al que tiene trabajo, ahí está.
    const ir = (id) => document.querySelector(`[data-lider="${id}"]`).click();
    const en = (id) => document.querySelector(`[data-lider="${id}"][aria-current="true"]`) && !!document.querySelector(".flujo-lugar-chat .caja textarea");
    const boton = () => [...document.querySelectorAll(".migas .flujo-toggle")].find((b) => b.querySelector(".lucide-cpu"))?.getAttribute("data-tip");
    const [aca, quietoId] = await a.en(() => {
      const ids = [...new Set([...document.querySelectorAll("[data-lider]")].filter((n) => n.offsetWidth).map((n) => n.dataset.lider))];
      const aca = document.querySelector('[data-lider][aria-current="true"]').dataset.lider;
      return [aca, ids.find((x) => x !== aca)];
    });
    await a.en(ir, quietoId);
    ok(await a.hasta(en, quietoId), `pasa a otro chat (${quietoId})`);
    ok(await a.hasta(sinMapa), "en un chat sin nadie trabajando está guardado");
    ok((await a.en(boton))?.includes("Se guardó solo"), "y el botón dice por qué");
    await a.en(ir, aca);
    await a.hasta(en, aca);
    ok(await a.hasta(mapaPuesto), "al volver al que tiene trabajo, ahí está");
  } finally {
    a.cerrar();
  }
}

async function uno() {
  const a = await abrir("uno-flujo", 1920, 1080);
  try {
    await a.en(tocarFlujo);
    await a.hasta(mapaPuesto);
    const v = await a.en(anchos);
    ok(v.mapa === 292, `con uno el mapa es más angosto (${JSON.stringify(v)})`);
    await a.foto("lugar-uno");
  } finally {
    a.cerrar();
  }
}

async function claro() {
  if (!fotos) return;
  const a = await abrir("nueve-flujo", 1920, 1080, { HILOS_TEMA: "claro" });
  try {
    await a.en(tocarFlujo);
    await a.hasta(mapaPuesto);
    await a.foto("lugar-nueve-claro");
  } finally {
    a.cerrar();
  }
}

async function angosta() {
  const a = await abrir("nueve-flujo", 1100, 800);
  try {
    await a.foto("lugar-angosta-cerrado");
    await a.en(tocarFlujo);
    await a.hasta(mapaPuesto);
    const v = await a.en(anchos);
    ok(v.mapa > 0 && v.chat >= 440, `en 1100 el chat no baja de lo cómodo (${JSON.stringify(v)})`);
    await a.foto("lugar-angosta");
  } finally {
    a.cerrar();
  }
}

/** Con la letra más grande, en 1100 no entran los dos: el mapa sale sólo si se lo pide, y el chat se pliega. */
async function sinLugar() {
  const a = await abrir("nueve-flujo", 1100, 800, { HILOS_LETRA: "18" });
  const boton = () => [...document.querySelectorAll(".migas .flujo-toggle")].find((b) => b.querySelector(".lucide-cpu")).getAttribute("aria-pressed");
  try {
    await a.en(tocarFlujo);
    ok((await a.hasta(mapaPuesto)) && (await a.en(() => !!document.querySelector(".flujo-lugar-tira"))), "sin lugar para los dos, el mapa se abre con el chat plegado");
    await a.en(() => document.querySelector(".flujo-lugar-btn").click());
    ok(await a.hasta(sinMapa), "mostrar el chat saca el mapa que no entra");
    ok((await a.en(boton)) === "false", "y el botón lo dice");
    await a.en(tocarFlujo);
    ok((await a.hasta(mapaPuesto)) && (await a.en(boton)) === "true", "el botón lo vuelve a traer");
    await a.en(tocarFlujo);
    ok((await a.hasta(sinMapa)) && !(await a.en(() => document.querySelector(".flujo-lugar-chat").inert)), "y al cerrarlo el chat queda entero");
  } finally {
    a.cerrar();
  }
}

await Promise.all([ancha(), uno(), angosta()]);
await Promise.all([claro(), sinLugar()]);
console.log(fallas ? `\n${fallas} fallas` : "\ntodo bien");
process.exit(fallas ? 1 : 0);
