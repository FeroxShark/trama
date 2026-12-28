#!/usr/bin/env node
// Prueba del dictado en el celular (CDP, sin ventana, datos inventados): al grabar, transcribir y terminar, la caja y el último
// mensaje no se mueven ni 1 px (sin contar lo que entra al escribir). «Transcribiendo…» se lee entero y va adentro de la caja (con la
// caja vacía, en el texto de ejemplo; con texto, en la fila de botones). El error de dictado flota sobre el chat, sin empujar.
// Mide a 412 px, con el teclado cerrado (915 px de alto) y abierto (560). Las capturas `lider-dictado` fuerzan la fase; la transición
// real (grabar, transcribir, terminar) no se puede forzar desde acá: se mide cada fase y que la caja quede igual en todas.
//   npm run build && node scripts/prueba-dictado-caja.mjs        (FOTOS=<carpeta> deja la foto de cada fase a 412 px)
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const TEXTO = "Veo que estoy escribiendo código o leyendo un archivo y quiero dictarlo";
// IDIOMA=en LETRA=17 para las otras combinaciones (la app arranca con una sola).
const IDIOMA = process.env.IDIOMA === "en" ? "en" : "es";
const LETRA = process.env.LETRA === "17" ? "17" : "15";
const ES = IDIOMA === "en" ? "Transcribing…" : "Transcribiendo…";
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};
let puertos = 9800 + Math.floor(Math.random() * 300);

async function abrir() {
  const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-dictado-")));
  mkdirSync(path.join(tmp, "estado"));
  const puerto = puertos++;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, "c"), XDG_DATA_HOME: path.join(tmp, "d"), XDG_STATE_HOME: path.join(tmp, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: IDIOMA, HILOS_FIXTURES: "1", HILOS_CAPTURA: "lider-dictado", HILOS_VARIANTE: "libre", HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(tmp, "estado"), HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), HILOS_AGY: "/nonexistent/agy", HILOS_LETRA: LETRA },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 300 && !url; i++) {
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
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, ...args) => {
    for (let i = 0; i < 300; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(50);
    }
    return null;
  };
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const medida = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });

  /** Carga una captura de `lider-dictado` con la variante `variante` y espera la caja. */
  async function cargar(variante) {
    const u = new URL(await en(() => location.href));
    u.searchParams.set("captura", "lider-dictado");
    u.searchParams.set("variante", variante);
    await en(() => (window.__vieja = true));
    await cdp("Page.navigate", { url: u.href });
    if (!(await hasta((sel) => !window.__vieja && !!document.querySelector(sel), ".caja-zona .caja.pozo"))) throw new Error(`no apareció la caja (${variante})`);
    await espera(500);
  }

  await medida(412, 915);
  if (!(await hasta(() => !!document.querySelector(".app")))) throw new Error("la app no pintó");

  /** Pone el texto en la caja (como lo haría el teclado) y espera que la caja se acomode. */
  const poner = (texto) =>
    en((t) => {
      const ta = document.querySelector(".caja-zona .caja textarea");
      ta.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, t);
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }, texto);

  const foto = async (archivo) => writeFileSync(archivo, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  return {
    cargar,
    poner,
    medida,
    en,
    foto,
    cerrar: async () => (ws.close(), await cerrarElectron(app), rmSync(tmp, { recursive: true, force: true })),
  };
}

/** Lo que se ve: la caja, el último mensaje, el aviso y el error. */
const medir = (ES) => {
  const caja = document.querySelector(".caja-zona .caja.pozo").getBoundingClientRect();
  const msgs = [...document.querySelectorAll(".hilo .yo, .hilo .ia, .hilo [data-msg]")];
  const ult = msgs.length ? msgs[msgs.length - 1].getBoundingClientRect() : null;
  const aviso = document.querySelector(".caja-zona .dic-aviso");
  const flota = document.querySelector(".caja-zona .dic-flota");
  const ta = document.querySelector(".caja-zona .caja textarea");
  const cs = getComputedStyle(ta);
  const medirTexto = (s) => {
    const c = document.createElement("canvas").getContext("2d");
    c.font = `${cs.fontSize} ${cs.fontFamily}`;
    return Math.ceil(c.measureText(s).width);
  };
  return {
    caja: { top: Math.round(caja.top * 10) / 10, bottom: Math.round(caja.bottom * 10) / 10, alto: Math.round(caja.height * 10) / 10 },
    ultimo: ult ? { top: Math.round(ult.top * 10) / 10, bottom: Math.round(ult.bottom * 10) / 10 } : null,
    texto: ta.value.length,
    aviso: aviso ? { texto: aviso.textContent, ancho: aviso.clientWidth, anchoReal: aviso.scrollWidth, rect: aviso.getBoundingClientRect().left } : null,
    taAncho: ta.clientWidth,
    flota: flota ? { texto: flota.textContent, bottom: Math.round(flota.getBoundingClientRect().bottom), cajaTop: Math.round(caja.top) } : null,
    medirTexto: medirTexto(ES),
  };
};

const CASOS = [
  { nombre: "libre", variante: "libre" },
  { nombre: "grabando", variante: "grabando" },
  { nombre: "transcribiendo", variante: "transcribiendo" },
  { nombre: "error", variante: "error" },
];
const ALTOS = [915, 560];

const app = await abrir();
try {
  for (const alto of ALTOS) {
    const q = `[412×${alto} ${IDIOMA} ${LETRA}]`;
    const medidas = {};
    for (const { nombre, variante } of CASOS) {
      await app.medida(412, alto);
      await app.cargar(variante);
      medidas[nombre] = await app.en(medir, ES);
      if (fotos) await app.foto(path.join(fotos, `${nombre}-${alto}.png`));
    }
    // Con texto escrito: la caja queda igual entre libre y transcribiendo (lo que entra al escribir es igual en las dos).
    await app.cargar("libre");
    await app.poner(TEXTO);
    await espera(300);
    const libreTexto = await app.en(medir, ES);
    await app.cargar("transcribiendo");
    await app.poner(TEXTO);
    await espera(300);
    const transTexto = await app.en(medir, ES);
    if (fotos) await app.foto(path.join(fotos, `transcribiendo-texto-${alto}.png`));

    const cajaQuieta = (a, b) => Math.abs(a.caja.top - b.caja.top) < 1 && Math.abs(a.caja.bottom - b.caja.bottom) < 1;
    const chatQuieto = (a, b) => (!a.ultimo && !b.ultimo) || (a.ultimo && b.ultimo && Math.abs(a.ultimo.bottom - b.ultimo.bottom) < 1);
    ok(cajaQuieta(medidas.libre, medidas.transcribiendo), `${q} sin texto: la caja no se mueve libre→transcribiendo (${medidas.libre.caja.top} / ${medidas.transcribiendo.caja.top})`);
    ok(chatQuieto(medidas.libre, medidas.transcribiendo), `${q} sin texto: el último mensaje no se mueve libre→transcribiendo`);
    ok(cajaQuieta(medidas.libre, medidas.grabando), `${q} sin texto: la caja no se mueve libre→grabando`);
    ok(cajaQuieta(medidas.libre, medidas.error), `${q} con error: la caja no se mueve`);
    ok(cajaQuieta(libreTexto, transTexto), `${q} con texto: la caja no se mueve libre→transcribiendo (${libreTexto.caja.alto} px / ${transTexto.caja.alto} px)`);
    ok(chatQuieto(libreTexto, transTexto), `${q} con texto: el último mensaje no se mueve`);

    const av = medidas.transcribiendo.aviso;
    ok(av && av.texto === ES && av.anchoReal <= av.ancho, `${q} sin texto: «${ES}» se lee entero adentro de la caja (${av?.anchoReal} ≤ ${av?.ancho} px)`);
    const avT = transTexto.aviso;
    ok(avT && avT.texto === ES && avT.anchoReal <= avT.ancho, `${q} con texto: «${ES}» se lee entero en la fila de botones (${avT?.anchoReal} ≤ ${avT?.ancho} px)`);
    ok(avT && avT.rect < 200, `${q} con texto: el aviso queda a la izquierda`);
    ok(medidas.error.flota && medidas.error.flota.bottom <= medidas.error.flota.cajaTop, `${q} el error flota sobre la caja, pegado a su borde de arriba`);
    ok(medidas.libre.aviso === null && medidas.grabando.aviso === null, `${q} sin aviso en libre y grabando`);
  }
} finally {
  await app.cerrar();
}
console.log(fallas ? `\n${fallas} falla(s)` : "\nTodo ok");
process.exit(fallas ? 1 : 0);
