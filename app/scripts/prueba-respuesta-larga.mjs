#!/usr/bin/env node
// Prueba de «Ver todo» en las respuestas largas de un líder: abre la app offscreen con la captura `lider-larga` (fixtures) y mide por CDP que
// una respuesta de 3000 letras se recorte, que abrir y cerrar no corran lo que se está leyendo (tampoco pegado al fondo), que quede abierta
// al recargar, que la búsqueda de Chromium la encuentre y la abra, que se maneje con el teclado y que Copiar copie todo.
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-respuesta-larga.mjs     (unos 15 s)
//   FOTOS=<carpeta>   además deja capturas
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const raiz = path.resolve(import.meta.dirname, "..");
// Sin DISPLAY ni WAYLAND_DISPLAY (una máquina sin xvfb) la app va sin pantalla, como scripts/prueba-reposo.mjs.
const SIN_PANTALLA = process.env.DISPLAY || process.env.WAYLAND_DISPLAY ? [] : ["--ozone-platform=headless"];
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

/** Un extremo de CDP. */
async function conectar(url) {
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
  return { cdp, ws };
}

/** Abre la app con las respuestas largas y devuelve cómo manejarla. */
async function abrir() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-larga-"));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const inspector = puerto + 1000;
  const app = spawn(path.join(raiz, "node_modules/electron/dist/electron"), [`--inspect=127.0.0.1:${inspector}`, raiz, `--remote-debugging-port=${puerto}`, ...SIN_PANTALLA], {
    env: {
      ...process.env,
      HILOS_PRUEBA: "90",
      HILOS_CAPTURA: "lider-larga",
      // En modo captura la app se cierra sola a los 8 s: acá vive lo que dure la prueba.
      HILOS_CAPTURA_MS: "90000",
      HILOS_IDIOMA: "es",
      HILOS_TAM: "1280 900",
      HILOS_STATE: path.join(tmp, "hilos"),
      HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
      HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
      PA_STATE: path.join(tmp, "pa"),
      HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
      HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
      HILOS_AGY: "/nonexistent/agy", // sin agy instalado: el aviso de agy no sale ni toca la red
      HILOS_TABLERO: "/bin/false",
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
    app.kill();
    throw new Error("la app no abrió el puerto de CDP");
  }
  const { cdp, ws } = await conectar(url);
  // El proceso principal: la búsqueda de Chromium (`findInPage`) sólo se pide desde ahí.
  const principal = await conectar((await (await fetch(`http://127.0.0.1:${inspector}/json/list`)).json())[0].webSocketDebuggerUrl);
  const buscar = async (texto) => {
    const r = await principal.cdp("Runtime.evaluate", {
      expression: `new Promise((si) => { const { webContents } = process.getBuiltinModule("module").createRequire(process.cwd() + "/")("electron"); const w = webContents.getAllWebContents()[0]; w.on("found-in-page", (_e, r) => r.finalUpdate && si(r.matches)); w.findInPage(${JSON.stringify(texto)}); })`,
      awaitPromise: true,
      returnByValue: true,
    });
    return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description;
  };
  /** Corre `fn` en la página (se manda como texto) y devuelve lo que devuelva. */
  async function en(fn, ...args) {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  }
  /** Espera hasta que `fn` devuelva algo verdadero (tope 10 s). */
  async function hasta(fn, que, ...args) {
    for (let i = 0; i < 100; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(100);
    }
    console.log(`      (se esperó en vano: ${que})`);
    return null;
  }
  /** La pantalla: la de la ventana (mouse) o la de un teléfono (dedo). */
  async function pantalla(ancho, alto, dedo) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: dedo ? 2 : 1, mobile: dedo });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: dedo, maxTouchPoints: 5 });
    await espera(250);
  }
  /** El centro del último `sel` visible, donde esté: traerlo a la vista movería lo que se mide. */
  const centro = (sel) =>
    en((sel) => {
      const el = [...document.querySelectorAll(sel)].findLast((e) => e.getClientRects().length);
      const r = el?.getBoundingClientRect();
      return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null;
    }, sel);
  async function clic(sel) {
    const p = await centro(sel);
    if (!p) return false;
    await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...p });
    await cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...p, button: "left", clickCount: 1 });
    await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...p, button: "left", clickCount: 1 });
    await espera(80);
    return true;
  }
  async function foto(nombre) {
    if (!fotos) return;
    await espera(300);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  }
  const cerrar = () => {
    ws.close();
    principal.ws.close();
    app.kill();
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  return { cdp, en, hasta, pantalla, clic, foto, buscar, cerrar };
}

const a = await abrir();
const BOTON = ".vt-b";
/** Cómo está la última respuesta y dónde queda lo que se lee: el primer párrafo visible, el botón y el scroll. */
const estado = () =>
  a.en(() => {
    const z = document.querySelector(".conv-zona");
    const el = [...document.querySelectorAll(".conv > .el")].at(-1);
    const b = el.querySelector(".vt-b");
    const arriba = z.getBoundingClientRect().top;
    const y = (e) => Math.round(e.getBoundingClientRect().top - arriba);
    return {
      abierta: b.getAttribute("aria-expanded"),
      dice: b.textContent,
      hidden: el.querySelector(".vt-resto").getAttribute("hidden"),
      alto: Math.round(el.getBoundingClientRect().height),
      corte: y(b.previousElementSibling.previousElementSibling),
      boton: y(b),
      top: Math.round(z.scrollTop),
      zona: z.clientHeight,
      fondo: Math.round(z.scrollHeight - z.scrollTop - z.clientHeight),
      foco: document.activeElement === b,
    };
  });
/** Las capturas no atienden al puntero (`pointer-events-none` en `.app`): acá sí, que hay que tocar. */
const tocable = () => a.en(() => void (document.head.appendChild(document.createElement("style")).textContent = ".app.pointer-events-none { pointer-events: auto !important; }"));
const quieto = () => espera(350);
const cerca = (x, y) => Math.abs(x - y) <= 1;
try {
  await a.pantalla(1280, 900, false);
  await a.hasta(() => !!document.querySelector(".vt-b"), "el botón");
  await tocable();
  await quieto();
  const n = await a.en(() => [...document.querySelectorAll(".conv > .el")].map((e) => !!e.querySelector(".vt-b")));
  ok(JSON.stringify(n) === "[false,false,true]", `sólo se recorta la que no pregunta ni trae un comando (${n})`);
  const cerrada = await estado();
  ok(cerrada.abierta === "false" && cerrada.hidden === "until-found" && cerrada.dice === "Ver todo", `recortada: ${cerrada.alto} px, «${cerrada.dice}»`);
  ok(cerrada.fondo <= 1, "el chat abre al fondo");
  await a.foto("larga-cerrada");

  await a.clic(BOTON);
  await quieto();
  const abierta = await estado();
  ok(abierta.abierta === "true" && abierta.dice === "Ver menos" && abierta.alto > cerrada.alto * 1.8, `abierta: ${abierta.alto} px, «${abierta.dice}»`);
  ok(cerca(abierta.corte, cerrada.corte), `al abrir, pegado al fondo, lo que se leía no se corre (${cerrada.corte} → ${abierta.corte})`);
  await a.foto("larga-abierta");

  await a.en(() => [...document.querySelectorAll(".vt-b")].at(-1).scrollIntoView({ block: "center" }));
  await quieto();
  const antes = await estado();
  await a.clic(BOTON);
  await quieto();
  const cierre = await estado();
  ok(cierre.abierta === "false" && cierre.alto === cerrada.alto, "se vuelve a recortar igual");
  // Más abajo del final no hay a dónde bajar: el botón queda donde estaba o el chat queda al fondo.
  ok(cerca(cierre.boton, antes.boton) || cierre.fondo <= 1, `al cerrar, el botón queda donde se lo tocó (${antes.boton} → ${cierre.boton})`);

  // Con el corte arriba de la pantalla: abrir sigue sin mover lo que está a la vista.
  await a.en(() => document.querySelector(".conv-zona").scrollBy(0, -200));
  await quieto();
  const medio = await estado();
  await a.en(() => [...document.querySelectorAll(".vt-b")].at(-1).focus({ preventScroll: true }));
  for (const type of ["keyDown", "keyUp"]) await a.cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  await quieto();
  const teclado = await estado();
  ok(teclado.abierta === "true" && teclado.foco && cerca(teclado.corte, medio.corte), `con Enter se abre, el foco sigue en el botón y nada se corre (${medio.corte} → ${teclado.corte})`);

  await a.cdp("Page.reload");
  await espera(500);
  await a.hasta(() => !!document.querySelector(".vt-b"), "el botón tras recargar");
  await tocable();
  await quieto();
  ok((await estado()).abierta === "true", "recargado, lo que se abrió sigue abierto");
  await a.en(() => [...document.querySelectorAll(".vt-b")].at(-1).scrollIntoView({ block: "center" }));
  await a.clic(BOTON);
  await quieto();
  ok((await estado()).abierta === "false", "y se cierra");

  const copiado = await a.en(async () => {
    let x = null;
    const c = navigator.clipboard;
    if (c) c.writeText = async (s) => void (x = s);
    document.execCommand = () => ((x ??= document.activeElement?.value ?? null), true);
    [...document.querySelectorAll('.am[data-lado="izq"] .am-b')].filter((b) => /Copiar/.test(b.getAttribute("aria-label"))).at(-1).click();
    await new Promise((r) => setTimeout(r, 200));
    return x;
  });
  ok(typeof copiado === "string" ? copiado.includes("mareógrafo") && copiado.endsWith("sin conexión.") : false, `Copiar copia todo (${copiado?.length} letras)`);

  // Está en las tres respuestas; en la recortada sólo cuenta si la búsqueda ve lo escondido.
  const veces = await a.buscar("mareógrafo automático");
  ok(veces === 3, `la búsqueda de Chromium cuenta también lo escondido (${veces} de 3)`);
  for (let i = 0; i < 3 && (await estado()).abierta === "false"; i++) {
    await a.buscar("mareógrafo automático");
    await quieto();
  }
  const hallada = await estado();
  ok(hallada.abierta === "true", "y al llegar a lo escondido lo abre");

  // Una que llega con el chat a la vista: entera mientras se escribe y al terminar; recortada recién al volver a abrir el chat.
  const ultima = () =>
    a.en(() => {
      const z = document.querySelector(".conv-zona");
      const el = [...document.querySelectorAll(".conv > .el")].at(-1);
      return { letras: el.textContent.length, corte: !!el.querySelector(".vt-b"), larga: "larga" in el.dataset, fondo: Math.round(z.scrollHeight - z.scrollTop - z.clientHeight), nueva: el.textContent.startsWith("Sí, así quedó") };
    });
  const mandar = async () => {
    await a.clic(".caja-zona textarea");
    await a.cdp("Input.insertText", { text: "¿Quedó igual?" });
    for (const type of ["keyDown", "keyUp"]) await a.cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  };
  await mandar();
  let vistas = 0;
  let plegada = false;
  let fin = null;
  for (let i = 0; i < 200 && !fin; i++) {
    const u = await ultima();
    if (u.nueva && !u.larga && u.letras > 1500) vistas++;
    plegada ||= u.nueva && u.corte;
    if (u.nueva && u.larga) fin = u;
    await espera(20);
  }
  await quieto();
  fin = await ultima();
  ok(vistas > 0 && !plegada && !fin.corte && fin.letras > 2900 && fin.fondo <= 1, `la que llega no se pliega ni al terminar (${vistas} vistazos mientras se escribía, ${fin.letras} letras, a ${fin.fondo} px del fondo)`);
  const abrirChat = async (id) => {
    await a.en((id) => document.querySelector(`.cal-abrir[data-lider="${id}"]`).click(), id);
    await quieto();
  };
  await abrirChat("s-fix-e9");
  const otro = await ultima();
  await abrirChat("s-fix-c7");
  const vuelta = await ultima();
  ok(!otro.nueva && vuelta.nueva && vuelta.corte && vuelta.fondo <= 1, "al volver a abrir el chat, se recorta y queda al fondo");

  // Se va leyendo por la mitad una recién llegada: al volver sigue entera y en el mismo lugar.
  await mandar();
  await a.hasta(() => [...document.querySelectorAll(".conv > .el")].at(-1).dataset.larga, "la segunda");
  await quieto();
  // Tras recargar, la rueda de CDP llega pero offscreen no mueve nada (con el recorte apagado tampoco): se sube a mano.
  await a.en(() => document.querySelector(".conv-zona").scrollBy(0, -260));
  await quieto();
  const donde = () => a.en(() => Math.round([...document.querySelectorAll(".conv > .el")].at(-1).getBoundingClientRect().top));
  const antesDeIrse = await donde();
  await abrirChat("s-fix-e9");
  await abrirChat("s-fix-c7");
  ok(antesDeIrse < 0 && cerca(await donde(), antesDeIrse), `al irse a mitad de una recién llegada, vuelve al mismo lugar (${antesDeIrse} → ${await donde()})`);

  await a.pantalla(412, 915, true);
  await quieto();
  const dedo = await a.en(() => {
    const b = [...document.querySelectorAll(".vt-b")].at(-1).getBoundingClientRect();
    return { alto: b.height, ancho: document.documentElement.scrollWidth };
  });
  ok(dedo.alto >= 43 && dedo.ancho <= 412, `en el celular el botón mide ${dedo.alto} px y nada se sale`);
} finally {
  a.cerrar();
}
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
