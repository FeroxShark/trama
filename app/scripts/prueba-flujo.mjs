#!/usr/bin/env node
// El mapa del Flujo (src/hilo/flujo/) en la app offscreen, con workers de mentira: que entren todos o se deslice, que lo que pasa se
// anime una vez y que con «reducir movimiento» no se mueva nada. Sale con 1 si algo falla.
//   npm run build && node scripts/prueba-flujo.mjs        (FOTOS=<carpeta> deja uno, tres, nueve y angosto a 1920x1080, y en claro;
//   SOLO=celular o SOLO=pc corre una mitad: el celular va a 412x915 y a 360x780, con el dedo)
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

async function abrir(captura, variante, ancho, alto, extra = {}, celular = false) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-flujo-"));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const base = { ...process.env };
  // Heredadas de quien lanza (un worker, el motor): con ellas Electron correría como Node pelado.
  for (const k of ["ELECTRON_RUN_AS_NODE", "HILOS_MOTOR", "TRAMA_UNIDAD"]) delete base[k];
  const proc = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: {
      ...base,
      HILOS_PRUEBA: "200",
      HILOS_CAPTURA: captura,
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
  let url = null;
  for (let i = 0; i < 150 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      url = ts.find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) {
    proc.kill();
    throw new Error("la app no abrió el puerto de CDP");
  }
  const ws = new WebSocket(url);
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
  let cerrado = false;
  ws.addEventListener("close", () => {
    cerrado = true;
    for (const r of pend.values()) r({ result: { exceptionDetails: { exception: { description: "la ventana de prueba se cerró antes de contestar" } } } });
    pend.clear();
  });
  const cdp = (method, params = {}) =>
    new Promise((r) => {
      if (cerrado) return r({ result: { exceptionDetails: { exception: { description: "la ventana de prueba ya estaba cerrada" } } } });
      const id = ++n;
      pend.set(id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  await cdp("Page.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile: celular });
  if (celular) await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  for (let i = 0; i < 100 && !(await en((c) => !!document.querySelector(c ? ".migas-chat .ruta-tit" : ".flujo-toggle:not([data-estado-chat]):not([data-boton-dormir])"), celular)); i++) await espera(100);
  // Las capturas apagan el puntero en toda la app (para que no salga un hover de casualidad): acá el mouse es la prueba.
  await en(() => document.querySelector(".app").classList.remove("pointer-events-none"));
  const raton = (type, x, y, mas = {}) => cdp("Input.dispatchMouseEvent", { type, x, y, button: "none", ...mas });
  const rueda = async (p, dy, mas = {}) => {
    await raton("mouseWheel", p.x, p.y, { deltaX: 0, deltaY: dy, ...mas });
    await espera(350);
  };
  const foto = async (nombre) => {
    if (!fotos) return;
    await espera(400);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  };
  const cerrar = () => {
    ws.close();
    proc.kill();
    rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  return { cdp, en, raton, rueda, foto, cerrar };
}


const TAREAS = [
  ["Buscar el corte", "claude-sonnet-5-6", "high", "Edit", { file_path: "/srv/dictado.ts" }],
  ["Escribir la guía", "gemini-4-argon", null, "Write", { file_path: "/srv/guia.md" }],
  ["Probar el audio", "codex:gpt-6.2-sol", "high", "Bash", { command: "npm test", description: "Prueba tu grabación" }],
  ["Pensar los avisos", "claude-opus-5-6", "max", null, {}],
  ["Pasar a inglés", "gemini-4-neon-xhigh", null, "Edit", { file_path: "/srv/en.ts" }],
  ["Probar en Windows", "codex:gpt-6.2-sol", "high", "Bash", { command: "npm test -- rutas" }],
  ["Mirar las fotos", "claude-haiku-5-5", null, "Read", { file_path: "/srv/captura.png" }],
  ["Buscar repetidos", "gemini-4-neon-xhigh", null, "Grep", { pattern: "repetido" }],
  ["Anotar cambios", "claude-sonnet-5-6", "low", "Edit", { file_path: "/srv/CHANGELOG.md" }],
];
/** Pone `n` workers del chat abierto; `cambios` pisa lo que haga falta de cada uno (por posición). */
const poner = (tareas, n, cambios) => {
  const ahora = Math.floor(Date.now() / 1000);
  window.__workerVivo = (id) => {
    const t = tareas[Number(id.slice(-1))];
    const viejo = window.__viejos?.[0];
    const [nombre, entrada] = viejo ?? [t[3], t[4]];
    return { id, sello: `s${window.__viejos?.length ?? 0}`, t: 1, paso: nombre ? { id: `p${window.__viejos?.length ?? 0}`, nombre, detalle: null, entrada, resultado: null, evento: null } : null };
  };
  const base = { origen: "jefe", jefe: "x", jefe_id: window.__sid, proyecto: "atlas", sigue_de: null, en_cola: false, duracion_s: null, puesto: null, rama: null, commits: 0, decision: null, decision_nada: null, resultado: null, archivado: false, leer: false, cache_ttl_s: null, cache_vence: null, cache_frio: null, cache_modelo: null };
  window.__hilosPrueba = tareas.slice(0, n).map((t, i) => ({ ...base, id: `20261229-100000-${i}`, tarea: t[0], titulo: t[0], modelo: t[1], effort: t[2], estado: "trabajando", inicio: ahora - 60 * (n - i), ...(cambios[i] === "ok" ? { estado: "listo", duracion_s: 60 * (n - i) - 1 } : cambios[i] === "pide" ? { estado: "falta-info", decision: "¿Con qué audio pruebo?" } : {}) }));
  dispatchEvent(new Event("hilos-prueba"));
};
const animadas = () => document.querySelector(".flujo-stage").getAnimations({ subtree: true }).filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition) && !a.effect.target.closest(".flujo-logo")).length;
const cartas = () => document.querySelectorAll(".flujo-nodo").length;
/** El ancho que le da la ventana al mapa, sin depender de cuánto tomó el chat. */
const ancho = (px) => {
  const s = (document.querySelector("#ancho-prueba") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "ancho-prueba" })));
  s.textContent = `.hilo-b3-chat{flex:1 1 0%!important;max-width:none!important;width:auto!important}.flujo-panel{flex:0 0 ${px}px!important}`;
};
/** Tarjetas encimadas, letra recortada en lo que no puede faltar y si el mapa quedó a tamaño real. */
const mirar = () => {
  const cs = [...document.querySelectorAll(".flujo-nodo")].map((n) => n.getBoundingClientRect());
  const pisan = cs.some((a, i) => cs.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
  const est = [...document.querySelectorAll(".flujo-est")].every((e) => e.scrollWidth <= e.clientWidth + 1 && e.textContent.trim() && e.querySelector("svg"));
  const alto = [...document.querySelectorAll(".flujo-nodo")].filter((n) => [...n.children].some((h) => !h.matches(".flujo-fondo") && h.getBoundingClientRect().bottom > n.getBoundingClientRect().bottom + 1)).length;
  return { pisan, est, alto, zoom: document.querySelector(".flujo-zoom-val").textContent, flechas: document.querySelectorAll(".flujo-cable").length };
};

/** Con el mouse y el teclado: el zoom, correr una tarjeta, ordenar, encuadrar, deslizar cuando no entran y abrir el detalle. */
async function aMano(a, hasta) {
  const zoom = () => document.querySelector(".flujo-zoom-val").textContent;
  const lugar = () => document.querySelectorAll(".flujo-nodo")[2].style.transform;
  const boton = (texto) => a.en((t) => [...document.querySelectorAll(".flujo-panel button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === t).click(), texto);
  const p = await a.en(() => {
    const r = document.querySelectorAll(".flujo-nodo")[2].getBoundingClientRect();
    return { x: Math.round(r.left + 90), y: Math.round(r.top + 20) };
  });
  const antes = await a.en(lugar);
  await a.raton("mousePressed", p.x, p.y, { button: "left", clickCount: 1 });
  await a.raton("mouseMoved", p.x - 30, p.y + 20, { button: "left", buttons: 1 });
  await a.raton("mouseMoved", p.x - 60, p.y + 40, { button: "left", buttons: 1 });
  await a.raton("mouseReleased", p.x - 60, p.y + 40, { button: "left", clickCount: 1 });
  await espera(150);
  ok((await a.en(lugar)) !== antes && !(await a.en(() => !!document.querySelector(".flujo-cajon"))), "a mano: la tarjeta se corre y no abre el detalle");
  await a.rueda(p, -100);
  ok((await a.en(zoom)) === "108%", "a mano: la rueda agranda");
  await boton("Encuadrar");
  await espera(100);
  ok(parseInt(await a.en(zoom)) <= 100, "a mano: Encuadrar trae todo");
  await boton("Ordenar");
  await espera(400);
  ok((await a.en(lugar)) === antes && (await a.en(zoom)) === "100%", "a mano: Ordenar deja todo en su lugar");
  await a.raton("mousePressed", p.x, p.y, { button: "left", clickCount: 1 });
  await a.raton("mouseReleased", p.x, p.y, { button: "left", clickCount: 1 });
  ok(await hasta(() => !!document.querySelector(".flujo-cajon")), "a mano: tocar una tarjeta abre su detalle");
  await a.en(() => void (document.head.appendChild(document.createElement("style")).textContent = ".flujo-stage{flex:none!important;height:420px!important}"));
  await espera(300);
  const mundo = () => document.querySelector(".flujo-mundo").style.transform;
  const m = await a.en(mundo);
  await a.rueda({ x: p.x, y: 300 }, 120);
  ok((await a.en(mundo)) !== m && (await a.en(zoom)) === "100%", "a mano: con menos lugar del que hace falta, la rueda desliza");
  await a.en(() => [...document.querySelectorAll(".flujo-nodo")].at(-1).focus({ focusVisible: true }));
  await espera(200);
  ok(await a.en(() => { const n = document.activeElement.getBoundingClientRect(), s = document.querySelector(".flujo-stage").getBoundingClientRect(); return n.top >= s.top && n.bottom <= s.bottom; }), "a mano: con el teclado, la elegida queda a la vista");
}

async function corrida(tema) {
  const a = await abrir("lider-formato", "", 1920, 1080, tema === "claro" ? { HILOS_TEMA: "claro" } : {});
  const suf = tema === "claro" ? "-claro" : "";
  const hasta = async (fn, ...args) => {
    for (let i = 0; i < 60; i++) {
      if (await a.en(fn, ...args)) return true;
      await espera(50);
    }
    return false;
  };
  const son = (n) => hasta((x) => document.querySelectorAll(".flujo-nodo").length === x, n + 1);
  try {
    await a.en(() => document.querySelector(".flujo-toggle:not([data-estado-chat]):not([data-boton-dormir])").click());
    await hasta(() => !!document.querySelector(".flujo-nodo"));
    let esta = false;
    for (const sid of ["s-fix-c7"]) {
      await a.en((s) => void (window.__sid = s), sid);
      await a.en(poner, TAREAS, 1, {});
      await espera(300);
      if ((esta = (await a.en(cartas)) === 2 && (await a.en(() => document.querySelectorAll(".flujo-cable").length)) === 1)) break;
    }
    ok(esta, `${tema}: un ayudante con su flecha`);
    if (!esta) return void (await a.foto(`fallo${suf}`), console.log(await a.en(() => [document.querySelectorAll(".flujo-nodo").length, document.querySelector(".flujo-panel")?.textContent.slice(0, 300), !!document.querySelector(".flujo-toggle")])));
    await a.en(ancho, 284);
    // Dos pasos ya hechos antes del de ahora.
    for (const p of [["Grep", { pattern: "se corta" }], ["Read", { file_path: "/srv/dictado.ts" }], null]) {
      await a.en((x, n) => void (window.__viejos = x ? Object.assign([x], { length: n }) : undefined), p, p?.[0] === "Grep" ? 1 : 2);
      await espera(1300);
    }
    const revisar = async (que) => {
      const m = await a.en(mirar);
      ok(!m.pisan && m.est && !m.alto && m.zoom === "100%", `${tema}, ${que}: a tamaño real, sin pisarse ni salirse (${JSON.stringify(m)})`);
      await a.foto(que + suf);
    };
    await revisar("uno");
    await a.en(ancho, 468);
    await espera(500);
    await a.en(poner, TAREAS, 3, {});
    await son(3);
    ok((await a.en(animadas)) > 0, `${tema}: los nuevos nacen con movimiento`);
    await espera(1300);
    ok((await a.en(animadas)) === 0, `${tema}: y después queda quieto`);
    await a.en(poner, TAREAS, 3, { 2: "pide" });
    ok(await hasta(() => !!document.querySelector(".flujo-viaje")), `${tema}: el pedido vuelve por la flecha`);
    await a.foto(`viaje${suf}`);
    await espera(1300);
    await revisar("tres");
    await a.en(ancho, 340);
    await espera(1300);
    await revisar("angosto");
    await a.en(ancho, 468);
    await a.en(poner, TAREAS, 9, {});
    await son(9);
    await espera(1500);
    await revisar("nueve");
    await a.en(poner, TAREAS, 9, { 0: "ok", 4: "pide" });
    await espera(1300);
    await revisar("termino");
    if (tema === "oscuro") await aMano(a, hasta);
    await a.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await a.en(poner, TAREAS, 9, { 0: "ok", 1: "ok" });
    const quieto = await hasta(() => document.querySelectorAll('.flujo-nodo[data-estado="ok"]').length === 2);
    ok(quieto && (await a.en(animadas)) === 0 && !(await a.en(() => !!document.querySelector(".flujo-viaje"))), `${tema}: con «reducir movimiento» cambia sin moverse`);
  } finally {
    a.cerrar();
  }
}

/** El mapa del celular: baja desde la cabecera, se lee entero, el dedo lo desplaza y no recarga el chat. */
async function corridaCelular(tema, w, alto) {
  const a = await abrir("lider-formato", "", w, alto, tema === "claro" ? { HILOS_TEMA: "claro" } : {}, true);
  const que = `celular ${w}, ${tema}`;
  const suf = `${w === 412 ? "" : `-${w}`}${tema === "claro" ? "-claro" : ""}`;
  const hasta = async (fn, ...args) => {
    for (let i = 0; i < 60; i++) {
      if (await a.en(fn, ...args)) return true;
      await espera(50);
    }
    return false;
  };
  const son = (n) => hasta((x) => document.querySelectorAll(".flujo-nodo").length === x, n + 1);
  const toque = (type, x, y) => a.cdp("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const tirar = async (x0, y0, x1, y1, soltar = true) => {
    await toque("touchStart", x0, y0);
    for (let i = 1; i <= 8; i++) {
      await toque("touchMove", x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8);
      await espera(16);
    }
    if (soltar) await toque("touchEnd");
  };
  const tocar = async (sel, i = 0) => {
    // Quieto desde hace 10 cuadros: un toque con el mapa todavía andando sólo lo frena, como en el teléfono.
    const p = await a.en(async (s, n) => {
      const lugar = () => { const r = document.querySelectorAll(s)[n]?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; };
      let antes = lugar();
      for (let quieto = 0, cuadros = 0; quieto < 10 && cuadros < 300; cuadros++) {
        await new Promise(requestAnimationFrame);
        const ahora = lugar();
        quieto = ahora && antes && ahora.x === antes.x && ahora.y === antes.y ? quieto + 1 : 0;
        antes = ahora;
      }
      return antes;
    }, sel, i);
    if (!p) return ok(false, `${que}: no está ${sel}`);
    await toque("touchStart", p.x, p.y);
    await toque("touchEnd");
  };
  const abierto = () => { const h = document.querySelector(".fcel[data-abierto] .fcel-hoja"); return !!h && !h.style.transform && !!h.querySelector(".flujo-nodo"); };
  const cerrado = () => !document.querySelector(".fcel");
  /** Letra de menos de 13 px, texto cortado, lo que se sale de la pantalla y lo que se toca con menos de 44 px. */
  const leer = () => {
    const f = document.querySelector(".fcel-hoja");
    const ve = (e) => e.getClientRects().length && !e.closest(".flujo-solo-lector, svg");
    const textos = [...f.querySelectorAll("*")].filter((e) => ve(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
    const nombre = (e) => `${e.className}:${e.textContent.slice(0, 24)}`;
    return {
      chica: textos.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 13).map(nombre),
      cortado: textos.filter((e) => !e.matches(".flujo-cajon *") && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline").map(nombre),
      afuera: [...f.querySelectorAll(".flujo-nodo, button")].filter((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).map(nombre),
      dedo: [...f.querySelectorAll("button, .flujo-nodo")].filter((e) => { const r = e.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).map(nombre),
    };
  };
  const revisar = async (n) => {
    await a.en(poner, TAREAS, n, {});
    await son(n);
    await espera(1500);
    const cs = await a.en(() => { const r = [...document.querySelectorAll(".flujo-nodo")].map((e) => e.getBoundingClientRect()); return r.some((x, i) => r.some((y, j) => j > i && x.top < y.bottom - 1 && y.top < x.bottom - 1)); });
    const m = await a.en(leer);
    ok(!cs && Object.values(m).every((l) => !l.length), `${que}, ${n}: se lee entero, sin pisarse, y todo se puede tocar ${JSON.stringify(m)}`);
    await a.foto(`celu-${{ 1: "uno", 3: "tres", 9: "nueve" }[n]}${suf}`);
  };
  try {
    await a.en((s) => void (window.__sid = s), "s-fix-c7");
    await a.en(poner, TAREAS, 1, {});
    await espera(500);
    await a.en(() => { const c = document.querySelector(".conv"); c.dataset.mismo = "si"; c.scrollTop = 120; window.__alto = c.scrollTop; });
    const medio = await a.en(() => { const r = document.querySelector(".migas-chat .ruta").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await tirar(medio.x, medio.y, medio.x, medio.y + 40, false);
    // Quieto antes de soltar: con la máquina cargada los movimientos llegan juntos y parecería un tirón rápido.
    await espera(150);
    await toque("touchEnd");
    ok(await hasta(cerrado), `${que}: un tirón corto, sin envión, no lo deja abierto`);
    await tirar(medio.x, medio.y, medio.x + 4, medio.y + 420);
    ok(await hasta(abierto), `${que}: tirando de la cabecera del chat baja el mapa`);
    for (const n of [1, 3, 9]) await revisar(n);
    // Con menos alto del que hace falta, el dedo desplaza y no cierra ni abre nada.
    await a.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: 600, deviceScaleFactor: 1, mobile: true });
    await espera(400);
    await tirar(w / 2, 480, w / 2, 200);
    ok((await hasta(() => document.querySelector(".flujo-rollo").scrollTop > 100)) && (await a.en(abierto)) && !(await a.en(() => !!document.querySelector(".flujo-cajon"))), `${que}: el dedo desplaza el mapa, sin cerrarlo ni abrir un detalle`);
    await a.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: alto, deviceScaleFactor: 1, mobile: true });
    await espera(400);
    await tocar(".flujo-nodo", 4);
    const conDetalle = await hasta(() => !!document.querySelector(".fcel .flujo-cajon"));
    await espera(400);
    const m = await a.en(leer);
    const elegida = await a.en(() => { const n = document.querySelector('.flujo-nodo[data-sel="true"]')?.getBoundingClientRect(), s = document.querySelector(".flujo-rollo").getBoundingClientRect(); return !!n && n.top >= s.top - 1 && n.bottom <= s.bottom + 1; });
    ok(conDetalle && elegida && Object.values(m).every((l) => !l.length), `${que}: tocar una tarjeta abre su detalle y la deja a la vista ${JSON.stringify(m)}`);
    await a.foto(`celu-detalle${suf}`);
    await tocar(".fcel .flujo-cajon-cerrar");
    await hasta(() => !document.querySelector(".flujo-cajon"));
    // De costado es de los paneles: hacia Misión, el mapa espera abierto; hacia la lista, se cierra y queda el chat.
    const quieta = (x) => hasta((n) => Math.abs(document.querySelector(".hilo").getBoundingClientRect().left - n) < 1, x);
    await tirar(w - 60, 300, 40, 306);
    ok((await hasta(() => document.querySelector(".app").hasAttribute("data-mision"))) && (await quieta(-w)), `${que}: de costado se abre Misión`);
    await espera(300);
    await tirar(60, 300, w - 40, 306);
    ok((await quieta(0)) && (await espera(300), await a.en(abierto)), `${que}: y al volver el mapa sigue ahí`);
    await tirar(60, 300, w - 40, 306);
    ok((await hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"))) && (await quieta(w)), `${que}: hacia el otro lado se abre la lista`);
    await espera(300);
    await tirar(w - 60, 300, 40, 306);
    ok((await quieta(0)) && (await hasta(cerrado)), `${que}: y al volver está el chat`);
    await espera(300);
    await tirar(medio.x, medio.y, medio.x, medio.y + 420);
    await hasta(abierto);
    await espera(300);
    await tirar(w / 2, alto - 24, w / 2, alto - 440);
    ok(await hasta(cerrado), `${que}: subiéndolo desde abajo se cierra`);
    const igual = await a.en(() => { const c = document.querySelector(".conv"); return c.dataset.mismo === "si" && Math.abs(c.scrollTop - window.__alto) < 2 && !document.querySelector(".hilo [inert]"); });
    ok(igual, `${que}: el chat es el mismo, donde estaba`);
    await espera(200);
    await tirar(medio.x, medio.y, medio.x, medio.y + 420);
    await hasta(abierto);
    await a.en(() => history.back());
    ok(await hasta(cerrado), `${que}: el Atrás del teléfono lo cierra`);
    await a.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await espera(300);
    await tocar(".cab-mas");
    await hasta(() => [...document.querySelectorAll('[role="menuitem"]')].some((b) => b.textContent.includes("flujo")));
    await a.en(() => [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.includes("flujo"))?.click());
    ok(await hasta(abierto), `${que}: también se abre desde el menú, sin deslizarse`);
    await tocar('.fcel [aria-label="Volver al chat"]');
    ok(await hasta(cerrado), `${que}: el botón vuelve al chat`);
  } finally {
    a.cerrar();
  }
}

const temas = process.env.TEMA ? [process.env.TEMA] : ["oscuro", "claro"];
const solo = process.env.SOLO;
await Promise.all([...(solo === "celular" ? [] : temas.map(corrida)), ...(solo === "pc" ? [] : temas.flatMap((t) => [corridaCelular(t, 412, 915), corridaCelular(t, 360, 780)]))]);
process.exit(fallas ? 1 : 0);
