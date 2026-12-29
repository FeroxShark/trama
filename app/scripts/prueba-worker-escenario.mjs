#!/usr/bin/env node
// Prueba de punta a punta de la pantalla de un worker, «el escenario» (src/hilo/worker-escenario/, CDP, sin ventana, datos inventados:
// `worker-vista*` y `worker-en-cola`). En la PC, en la PC angosta y en el celular, los siete momentos (trabajando, terminó, trabado,
// falló, preguntó, en cola, sin conexión): cada uno muestra lo suyo y sus botones, nada se sale de costado y ninguna frase sale dos
// veces. Además: tocar un momento abre el detalle y Escape lo cierra devolviendo el foco, con 300 pasos la línea no se amontona, leer
// para atrás no se corre solo y al abrir no se anima nada.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-worker-escenario.mjs
//   FOTOS=<carpeta>: además deja cada momento; GIF=<carpeta>: los cuadros del celular trabajando (cuadro-000.png…).
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
const gif = process.env.GIF ? path.resolve(process.env.GIF) : null;
for (const d of [fotos, gif]) if (d) mkdirSync(d, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const VISTAS = {
  pc: { tam: [1280, 800], escala: 1, movil: false },
  angosta: { tam: [950, 800], escala: 1, movil: false },
  celu: { tam: [412, 915], escala: 2, movil: true },
};
// [momento, captura, variante, data-estado, lo que tiene que estar, botón que tiene que estar (null: ninguno)]
const MOMENTOS = [
  ["trabajando", "worker-vista-hilo", "trabajando", "trabajando", '.esc-obj[data-que="paso"] .wk-ru', "[data-parar]"],
  ["pensando", "worker-vista-hilo", "pensando", "trabajando", '.esc-obj[data-que="paso"]', "[data-parar]"],
  ["termino", "worker-vista-hilo", "termino", "listo", '.esc-obj[data-que="entrega"] .wk-chips', undefined],
  ["trabado", "worker-vista-hilo", "trabado", "trabado", ".esc-aviso", "[data-parar]"],
  ["fallo", "worker-vista-hilo", "fallo", "falla", '.esc-linea li[data-mal]', "[data-seguir-con]"],
  ["pregunto", "worker-vista", "decision", "pide", '.esc-obj[data-que="pregunta"] button', "[data-pasar]"],
  ["cola", "worker-en-cola", "", "cola", '.esc-obj[data-que="cola"]', "[data-parar]"],
  ["sin-conexion", "worker-vista-vivo", "dosmaq-caida", "trabajando", ".esc-aviso", null],
];
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function abrir() {
  const tmp = realpathSync(carpetaTemporal("trama-escenario-"));
  mkdirSync(path.join(tmp, "estado"));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, "c"), XDG_DATA_HOME: path.join(tmp, "d"), XDG_STATE_HOME: path.join(tmp, "s"), HILOS_PRUEBA: "200", HILOS_IDIOMA: "es", HILOS_FIXTURES: "1", HILOS_CAPTURA: "worker-vista", HILOS_CAPTURA_MS: "200000", HILOS_STATE: path.join(tmp, "estado"), HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), HILOS_AGY: "/nonexistent/agy" },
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
    const r = await cdp("Runtime.evaluate", { expression: `Promise.resolve((${fn})(...${JSON.stringify(args)}))`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (que, fn, ...args) => {
    for (let i = 0; i < 500; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(40);
    }
    throw new Error(`no llegó: ${que}`);
  };
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  const medida = async ({ tam: [width, height], escala, movil }) => {
    await cdp("Emulation.setTouchEmulationEnabled", movil ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: escala, mobile: movil });
  };
  async function cargar(captura, variante, idioma = "es") {
    const u = new URL(await en(() => location.href));
    u.searchParams.set("captura", captura);
    u.searchParams.set("variante", variante);
    u.searchParams.set("idioma", idioma);
    await en(() => (window.__vieja = true));
    await cdp("Page.navigate", { url: u.href });
    await hasta(`el escenario de ${captura} ${variante}`, () => !window.__vieja && !!document.querySelector(".esc-in .esc-linea"));
    await en(() => document.querySelector(".app").classList.remove("pointer-events-none")); // una captura no se toca
    await espera(300);
  }
  const foto = async (dir, nombre) => writeFileSync(path.join(dir, `${nombre}.png`), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  return { cargar, cdp, en, hasta, medida, foto, cerrar: async () => (ws.close(), await cerrarElectron(app)) };
}

/** Lo que se ve del escenario. */
const mirar = (que, boton) => {
  const raiz = document.querySelector(".esc-rollo");
  const txt = (s) => document.querySelector(s)?.textContent.trim() ?? "";
  // Lo que se sale de costado, sin contar lo que vive dentro de una caja que corre o recorta.
  const salidos = [...raiz.querySelectorAll("*")].filter((n) => {
    const r = n.getBoundingClientRect();
    if (!r.width || (r.right <= innerWidth + 1 && r.left >= -1)) return false;
    // `contain: strict` (los dibujos del logo, tiras de cuadros) también recorta.
    for (let p = n.parentElement; p && p !== raiz; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible" || /strict|content|paint/.test(getComputedStyle(p).contain)) return false;
    return true;
  });
  return {
    estado: document.querySelector(".esc-in").dataset.estado,
    titulo: txt(".esc-tit"),
    cab: txt(".esc-obj-cab b"),
    esta: !!document.querySelector(que),
    boton: boton ? !!document.querySelector(boton) : null,
    botones: document.querySelectorAll(".esc-acc button").length,
    costado: raiz.scrollWidth - raiz.clientWidth,
    salidos: salidos.slice(0, 3).map((n) => n.className),
  };
};

async function probar(a, vista) {
  const v = VISTAS[vista];
  await a.medida(v);
  for (const [momento, captura, variante, estado, que, boton] of MOMENTOS) {
    const q = `${vista}, ${momento}:`;
    await a.cargar(captura, variante);
    const x = await a.en(mirar, que, boton ?? null);
    ok(x.estado === estado && x.titulo && x.esta, `${q} está en «${x.estado}», dice «${x.titulo}» y muestra lo suyo`);
    if (boton) ok(x.boton, `${q} con su botón ${boton}`);
    if (boton === null) ok(x.botones === 0, `${q} sin conexión no hay botones (${x.botones})`);
    ok(x.costado <= 1 && !x.salidos.length, `${q} nada se sale de costado${x.salidos.length ? `: ${x.salidos.join(" | ")}` : ""}`);
    ok(!x.cab || !x.titulo.toLowerCase().includes(x.cab.toLowerCase()) || /\.\w+$/.test(x.cab), `${q} el encabezado de la tarjeta no repite el título (${x.cab || "sin encabezado"})`);
    if (fotos) await a.foto(fotos, `${vista}-${momento}`);
  }
}

/** El detalle, los 300 pasos y lo que no se mueve solo. */
async function probarLinea(a, vista) {
  const v = VISTAS[vista];
  const q = `${vista}, línea:`;
  await a.medida(v);
  await a.cargar("worker-vista-hilo", "muchos");
  const l = await a.en(() => {
    const ol = document.querySelector(".esc-linea ol");
    const anchos = [...ol.querySelectorAll("li")].map((n) => n.getBoundingClientRect().width);
    const altos = [...ol.querySelectorAll("li > button")].map((n) => n.getBoundingClientRect().height);
    return { n: anchos.length, angosto: Math.min(...anchos), bajo: Math.min(...altos), corre: ol.scrollWidth - ol.clientWidth, resto: ol.scrollWidth - ol.clientWidth - ol.scrollLeft, animaciones: document.querySelector(".esc-linea").getAnimations({ subtree: true }).length };
  });
  ok(l.n > 150 && l.angosto >= 90 && l.corre > 1000, `${q} con 300 pasos son ${l.n} momentos de ${Math.round(l.angosto)} px o más, y la fila corre de costado`);
  ok(l.resto < 8, `${q} abre en la punta`);
  ok(l.animaciones === 0, `${q} al abrir no se anima nada (${l.animaciones})`);
  if (v.movil) ok(l.bajo >= 44, `${q} cada momento se toca con el dedo (${Math.round(l.bajo)} px)`);

  await a.en(() => (document.querySelector(".esc-linea ol").scrollLeft = 0));
  await espera(100);
  await a.en(() => document.querySelector(".esc-controles .wk-solo").click());
  await espera(200);
  await a.en(() => document.querySelector(".esc-controles .wk-solo").click());
  await espera(200);
  await a.medida({ ...v, tam: [v.tam[0] - 20, v.tam[1]] });
  await espera(300);
  ok((await a.en(() => document.querySelector(".esc-linea ol").scrollLeft)) < 8, `${q} leyendo para atrás no se corre solo`);

  await a.en(() => {
    // Con la pantalla corrida hasta abajo, que es donde está la línea.
    const r = document.querySelector(".esc-rollo");
    r.scrollTop = r.scrollHeight;
    const b = document.querySelector(".esc-linea li > button");
    b.focus({ preventScroll: true });
    b.click();
  });
  const det = await a.hasta("el detalle", () => {
    const d = document.querySelector(".esc-det");
    const r = d?.getBoundingClientRect();
    return r && { entra: r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1, pasos: d.querySelectorAll(".esc-det-pasos li").length, foco: d.contains(document.activeElement) };
  });
  ok(det.entra && det.foco, `${q} tocar un momento abre su detalle, entero y con el foco (${det.pasos} pasos)`);
  if (fotos) await a.foto(fotos, `${vista}-detalle`);
  await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await a.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  ok(await a.hasta("que se cierre", () => !document.querySelector(".esc-det") && document.activeElement?.matches(".esc-linea li > button")), `${q} Escape lo cierra y devuelve el foco`);
}

const a = await abrir();
try {
  for (const vista of process.env.VISTA ? [process.env.VISTA] : Object.keys(VISTAS)) {
    await probar(a, vista);
    await probarLinea(a, vista);
  }
  // En inglés, los títulos propios van traducidos.
  await a.medida(VISTAS.celu);
  await a.cargar("worker-vista-hilo", "fallo", "en");
  const en = await a.en(mirar, ".esc-linea", null);
  ok(en.titulo === "The worker failed", `en: el título va en inglés («${en.titulo}»)`);
  if (fotos) await a.foto(fotos, "celu-en-fallo");
  if (gif) {
    await a.cargar("worker-vista-hilo", "trabajando");
    for (let i = 0; i < 24; i++) {
      await a.foto(gif, `cuadro-${String(i).padStart(3, "0")}`);
      await espera(80);
    }
  }
} finally {
  await a.cerrar();
}
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
