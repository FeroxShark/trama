#!/usr/bin/env node
// Las rayitas del chat (src/hilo/Rayitas.tsx) con la app offscreen (fixtures, nunca la Trama de verdad) y mouse y teclas de verdad por CDP,
// en un chat de 300 mensajes de la persona con sólo la última página cargada: están todas, tocar una sin cargar la trae y cae en ese
// mensaje, Alt+flechas y las flechas del foco van de a uno, el globo dice el mensaje, la rueda mueve el chat, saltar mientras el líder
// responde no vuelve al fondo y ninguna se vuelve a dibujar con el texto que llega, y a 390 px o con el panel angosto no se ven.
// Sale con 1 si algo falla.
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-rayitas.mjs        (FOTOS=<carpeta> deja capturas a 1920x1080)
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { esperarYBorrar } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function abrir(captura, variante, ancho, alto, extra = {}) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-rayitas-"));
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
  const cdp = (method, params = {}) =>
    new Promise((r) => {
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
  await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false });
  for (let i = 0; i < 100 && !(await en(() => !!document.querySelector(".conv > .yo")).catch(() => false)); i++) await espera(100);
  await espera(1200);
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
  const tecla = async (key, modifiers = 0) => {
    const windowsVirtualKeyCode = { End: 35, Home: 36, ArrowUp: 38, ArrowDown: 40, Enter: 13 }[key];
    for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: key, modifiers, windowsVirtualKeyCode, ...(type === "keyDown" && key === "Enter" ? { text: "\r" } : {}) });
  };
  const clic = async (x, y) => {
    await raton("mouseMoved", x, y);
    await raton("mousePressed", x, y, { button: "left", clickCount: 1 });
    await raton("mouseReleased", x, y, { button: "left", clickCount: 1 });
  };
  const cerrar = async () => {
    ws.close();
    proc.kill();
    await esperarYBorrar(tmp, proc);
  };
  return { cdp, en, raton, rueda, foto, tecla, clic, cerrar };
}

/** Cómo está: las rayitas, el contador, el globo y qué mensaje quedó a la altura a la que se salta. */
const estado = () => {
  const z = document.querySelector(".conv-zona");
  const arriba = z.getBoundingClientRect().top;
  const yo = [...document.querySelectorAll(".conv > .yo")].map((e) => ({ y: Math.round(e.getBoundingClientRect().top - arriba), n: Number(/Pedido (\d+)/.exec(e.textContent)?.[1]) }));
  const via = document.querySelector(".ray")?.getBoundingClientRect();
  return {
    cuenta: document.querySelector(".ray-pie span")?.textContent ?? null,
    opciones: document.querySelectorAll(".ray-i").length,
    globo: document.querySelector(".ray-globo p")?.textContent ?? null,
    aca: yo.find((x) => Math.abs(x.y - 28) <= 3)?.n ?? null,
    cargados: yo.length,
    fondo: Math.round(z.scrollHeight - z.scrollTop - z.clientHeight),
    top: Math.round(z.scrollTop),
    via: via ? { x: Math.round(via.left + 20), ys: [...document.querySelectorAll(".ray-i")].map((e) => [Number(e.dataset.n), via.top + parseFloat(e.style.top)]) } : null,
  };
};
const ALT = 1;
const a = await abrir("lider-formato", "paginada", 1920, 1080);
const hasta = async (fn, tope = 60) => {
  let e = await a.en(estado);
  for (let i = 0; i < tope && !fn(e); i++) {
    await espera(50);
    e = await a.en(estado);
  }
  return e;
};
/** La altura de la rayita `n` (de 1 en adelante): la suya o la de la dibujada más cercana. */
const altura = (e, n) => e.via.ys.reduce((m, x) => (Math.abs(x[0] - (n - 1)) < Math.abs(m[0] - (n - 1)) ? x : m));
try {
  let e = await hasta((e) => e.cuenta);
  ok(e.cuenta === "300 / 300" && e.cargados < 60, `están los 300 mensajes con ${e.cargados} cargados (${e.cuenta}, ${e.opciones} rayitas)`);
  await a.foto("reposo");

  await a.raton("mouseMoved", e.via.x, altura(e, 290)[1]);
  await espera(250);
  e = await a.en(estado);
  ok(/^Pedido 2(89|90|91):/.test(e.globo ?? ""), `el globo dice cómo empieza el mensaje («${e.globo?.slice(0, 40)}»)`);
  await a.foto("globo");

  for (const n of [285, 150, 12, 1, 222]) {
    const [k, y] = altura(e, n);
    const t0 = Date.now();
    await a.clic(e.via.x, y);
    e = await hasta((e) => e.aca === k + 1);
    ok(Math.abs((e.aca ?? 0) - (k + 1)) === 0 && e.cuenta === `${k + 1} / 300`, `tocar la ${k + 1} cae en su mensaje (quedó en ${e.aca}, ${e.cuenta}, ${Date.now() - t0} ms, ${e.cargados} cargados)`);
    await espera(400);
    const b = await a.en(estado);
    ok(b.aca === k + 1, `  y sigue ahí a los 400 ms (${b.aca})`);
  }
  await a.en(() => document.querySelector(".caja-zona textarea").focus());
  let de = Number(e.cuenta.split(" ")[0]);
  for (const [key, d] of [["ArrowUp", -1], ["ArrowUp", -1], ["ArrowDown", 1]]) {
    await a.tecla(key, ALT);
    de += d;
    e = await hasta((e) => e.aca === de);
    ok(e.aca === de && e.cuenta === `${de} / 300`, `Alt+${key} desde la caja va al ${de} (quedó en ${e.aca}, ${e.cuenta})`);
  }
  await a.en(() => document.querySelector(".ray").focus());
  await a.tecla("Home");
  e = await hasta((e) => e.aca === 1);
  ok(e.aca === 1 && /^Pedido 1:/.test(e.globo ?? ""), `con el foco, Inicio va al primero y el globo lo sigue (${e.aca})`);
  await a.foto("foco");
  await a.tecla("End");
  e = await hasta((e) => e.cuenta === "300 / 300");
  ok(e.cuenta === "300 / 300", `y Fin, al último (${e.cuenta})`);

  const antes = e.top;
  await a.rueda({ x: e.via.x, y: altura(e, 150)[1] }, -900);
  e = await a.en(estado);
  ok(e.top < antes - 300 && e.cuenta !== "300 / 300", `la rueda sobre las rayitas mueve el chat y el contador la sigue (${antes} → ${e.top}, ${e.cuenta})`);

  // Con el líder respondiendo.
  await a.raton("mouseMoved", 1000, 400);
  await a.en(() => document.querySelector(".caja-zona textarea").focus());
  await a.cdp("Input.insertText", { text: "novela" });
  await a.tecla("Enter");
  await espera(1500);
  e = await hasta((e) => /\/ 301$/.test(e.cuenta));
  ok(e.cuenta === "301 / 301", `el mensaje nuevo suma su rayita (${e.cuenta})`);
  await a.en(() => {
    window.__cambios = 0;
    window.__letras = document.querySelector(".conv").textContent.length;
    window.__mo = new MutationObserver((ms) => (window.__cambios += ms.length));
    window.__mo.observe(document.querySelector(".ray"), { childList: true, subtree: true, attributes: true, characterData: true });
  });
  await espera(1500);
  const [cambios, letras] = await a.en(() => [window.__cambios, document.querySelector(".conv").textContent.length - window.__letras]);
  ok(cambios === 0 && letras > 30, `mientras llega el texto las rayitas no se tocan (${letras} letras, ${cambios} cambios)`);
  const [k, y] = altura(e, 100);
  await a.clic(e.via.x, y);
  e = await hasta((e) => e.aca === k + 1);
  await espera(1500);
  const quedo = await a.en(estado);
  const crecio = await a.en(() => document.querySelector(".conv").textContent.length - window.__letras);
  ok(quedo.aca === k + 1 && crecio > letras, `saltar mientras responde queda en el ${k + 1} aunque siga llegando texto (${quedo.aca}, ${quedo.cuenta})`);

  for (const [ancho, alto] of [[390, 844], [1100, 800]]) {
    await a.cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false });
    await espera(600);
    const r = await a.en(() => {
      const v = document.querySelector(".ray")?.getBoundingClientRect();
      const c = document.querySelector(".conv");
      return { hay: !!v, libre: !v || v.right <= c.getBoundingClientRect().left + parseFloat(getComputedStyle(c).paddingLeft) };
    });
    ok(ancho > 390 ? r.libre : !r.hay, `a ${ancho} px ${r.hay ? "entran sin tapar el texto" : "no se muestran"}`);
  }
} finally {
  await a.cerrar();
}
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
