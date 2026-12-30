#!/usr/bin/env node
// Cada worker de la lista (dos líneas: nombre y estado, modelo y esfuerzo), sobre la app de verdad offscreen (datos inventados: `calientes` con la variante `renglones`). En letra chica y la más
// grande, angosta, los dos idiomas y temas, con vidrio y en las tres vistas mide: 24 px de alto, nada cortado sin «…» ni pisado, contraste 4,5,
// el globo y el menú con lo que el renglón no escribe. Y una vez maneja: mouse, teclado, clic, plegar y «reducir movimiento».
//   npm run build && node scripts/prueba-renglones.mjs
//   FOTOS=<carpeta>   dónde quedan las capturas de la ventana entera (default: una carpeta temporal)
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { desplegarCarpetas } from "./desplegar-carpetas.mjs";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = path.resolve(process.env.FOTOS ?? mkdtempSync(path.join(os.tmpdir(), "trama-renglones-fotos-")));
mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-renglones-"));
for (const d of ["hilos", "pa", "sesiones"]) mkdirSync(path.join(tmp, d));
writeFileSync(path.join(tmp, "registry.json"), JSON.stringify({ projects: [] }));
writeFileSync(path.join(tmp, "settings.json"), "{}");
writeFileSync(path.join(tmp, "plan"), "max\n");
writeFileSync(path.join(tmp, "CLAUDE.md"), "");
const puerto = 9300 + Math.floor(Math.random() * 600);
const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
  env: {
    ...process.env,
    HILOS_PRUEBA: "300",
    HILOS_FIXTURES: "1",
    HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
    PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
    PA_STATE: path.join(tmp, "pa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
    PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
    HILOS_SESIONES: path.join(tmp, "sesiones"),
    HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
    HILOS_CLAUDE_SETTINGS: path.join(tmp, "settings.json"),
    HILOS_CLAUDE_MD: path.join(tmp, "CLAUDE.md"),
    HILOS_PA_PLAN: path.join(tmp, "plan"),
    HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
    HILOS_AGY: "/nonexistent/agy",
    HILOS_TABLERO: "/bin/false",
    AVISO_CONTEXTO: "",
  },
  stdio: "ignore",
});

let pagina = null;
for (let i = 0; i < 150 && !pagina; i++) {
  try {
    const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
    pagina = ts.find((t) => t.type === "page" && /^(file|https?):/.test(t.url)) ?? null;
  } catch {}
  if (!pagina) await espera(100);
}
if (!pagina) {
  app.kill();
  throw new Error("la app no abrió el puerto de CDP");
}
const ws = new WebSocket(pagina.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let n = 0;
const pend = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  pend.get(m.id)?.(m);
  pend.delete(m.id);
});
const cdp = (method, params = {}) =>
  new Promise((r) => {
    pend.set(++n, r);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
async function en(fn, ...args) {
  const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
  return r.result?.result?.value;
}
async function hasta(fn, ...args) {
  for (let i = 0; i < 80; i++) {
    const v = await en(fn, ...args).catch(() => null);
    if (v) return v;
    await espera(100);
  }
  return null;
}
await cdp("Page.enable");
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.clear(); localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });

/** Abre la barra con esos datos y esa vista. */
async function abrir({ variante, tema = "oscuro", idioma = "es", letra = 13, vidrio = false }) {
  const url = new URL(pagina.url);
  url.search = new URLSearchParams({ captura: "calientes", variante, idioma, letra: String(letra), fixtures: "1", interactivo: "1", ...(tema === "claro" ? { tema } : {}), ...(vidrio ? { vidrio: "si" } : {}) }).toString();
  await cdp("Page.navigate", { url: url.href });
  await espera(300);
  if (!(await hasta(() => !!document.querySelector(".lista [data-renglon], .lista [data-lider]")))) throw new Error(`no abrió ${variante}`);
  await espera(900);
  // Con vidrio, algo detrás para que se note.
  if (vidrio) await en(() => (document.documentElement.style.background = "linear-gradient(135deg, #2f6b4f, #7a3f6a)"));
  if (variante.includes("proyecto")) {
    await desplegarCarpetas(en);
    await espera(600);
    await en(() => document.querySelectorAll('.lista .resumen-w[aria-expanded="false"]').forEach((b) => b.click()));
  }
  if (variante.includes("plana")) {
    await en(() => document.querySelectorAll('.lista-plana .cal-wtog[aria-expanded="false"]').forEach((b) => b.click()));
    await espera(300);
    await en(() => document.querySelector(".lista-plana [data-renglon]")?.scrollIntoView({ block: "center" }));
  }
  await espera(700);
}
const foto = async (nombre) => writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));

// Corre en la página.
function medir() {
  const fallas = [];
  const lienzo = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const rgba = (c) => {
    lienzo.clearRect(0, 0, 1, 1);
    lienzo.fillStyle = c;
    lienzo.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = lienzo.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const sobre = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = (c) => [0, 1, 2].reduce((s, i) => { const v = c[i] / 255; return s + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
  const fondoDe = (el) => {
    const capas = [];
    for (let e = el; e; e = e.parentElement) capas.push(rgba(getComputedStyle(e).backgroundColor));
    return capas.reverse().reduce((f, c) => sobre(c, f), rgba(getComputedStyle(document.documentElement).getPropertyValue("--fondo")));
  };
  const visible = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden" && !e.closest(".sr-only") && getComputedStyle(e).clipPath !== "inset(50%)"; // escondido a la vista, queda para el lector de pantalla

  const renglones = [...document.querySelectorAll(".lista :is(.cal-wbtn, .fila[data-renglon])")].filter(visible);
  let minimo = { c: 99, que: "" };
  const altos = new Set();
  const altoDe = new Map(); // el que está en cola suma su motivo: el alto se compara entre los del mismo tipo
  const conPuntos = [];
  for (const b of renglones) {
    const quien = b.textContent.trim().slice(0, 40);
    const caja = b.getBoundingClientRect();
    altos.add(Math.round(caja.height));
    const tipo = b.dataset.tipo === "cola" ? "cola" : "resto";
    altoDe.set(tipo, (altoDe.get(tipo) ?? new Set()).add(Math.round(caja.height)));
    if (caja.height < 23.9) fallas.push(`alto ${caja.height.toFixed(1)} < 24: ${quien}`);
    // Las piezas de cada línea, de izquierda a derecha: ninguna pisa a la siguiente ni se sale; y una línea no pisa a la otra.
    const fila = b.querySelector(".dw");
    const lineas = [...b.querySelectorAll(".dw-r1, .dw-r2")].filter(visible);
    const grupos = lineas.length ? lineas.map((l) => [...l.children]) : [[...(fila ? fila.children : b.querySelectorAll(":scope > :not(.l2), :scope > .l2 > *"))]];
    if (lineas.length === 2 && lineas[0].getBoundingClientRect().bottom > lineas[1].getBoundingClientRect().top + 0.5) fallas.push(`se pisan las dos líneas de ${quien}`);
    for (const grupo of grupos) grupo.filter(visible).map((e) => ({ e, r: e.getBoundingClientRect() })).filter((p) => p.r.width > 0).sort((x, y) => x.r.left - y.r.left).forEach((p, i, piezas) => {
      if (p.r.left < caja.left - 0.5 || p.r.right > caja.right + 0.5 || p.r.top < caja.top - 0.5 || p.r.bottom > caja.bottom + 0.5) fallas.push(`se sale: ${p.e.className} de ${quien}`);
      if (i && piezas[i - 1].r.right > p.r.left + 0.5 && piezas[i - 1].r.bottom > p.r.top + 0.5 && p.r.bottom > piezas[i - 1].r.top + 0.5) fallas.push(`se pisan: ${piezas[i - 1].e.className} y ${p.e.className} de ${quien}`);
    });
    const nombre = b.querySelector(".dw-nombre, .l1 .t");
    if (nombre && nombre.getBoundingClientRect().width < 40) fallas.push(`nombre de ${Math.round(nombre.getBoundingClientRect().width)}px: ${quien}`);
    const tip = b.dataset.tip ?? "";
    // En dos líneas el modelo y el esfuerzo van escritos en la segunda; en una, sólo para el lector de pantalla.
    const marca = b.querySelector(".dw-r2 .marca-modelo[data-parte='todo']");
    const modelo = marca ? [...marca.querySelectorAll(":scope > :not(.mm-logo)")].map((e) => e.textContent.trim()).filter(Boolean) : (b.querySelector(".dw-modelo .sr-only, .chip-mod .sr-only")?.textContent.split(" · ") ?? []);
    // Escrito entero en el renglón, el globo no lo repite.
    const escrito = marca ? [...marca.querySelectorAll(":scope > :not(.mm-logo)")].filter((e) => visible(e) && e.scrollWidth <= e.clientWidth + 1).map((e) => e.textContent).join(" ") : "";
    if (!modelo.length || !modelo.slice(0, 2).every((m) => tip.includes(m) || escrito.includes(m))) fallas.push(`el globo no dice modelo y esfuerzo: ${quien}`);
    if (nombre && !tip.includes(nombre.textContent.replace(/…$/, ""))) fallas.push(`el globo no dice el nombre entero: ${quien}`);
  }
  const textos = [...renglones, ...[...document.querySelectorAll(".lista :is(.cal-wtog, .resumen-w, .mini-pliegue)")].filter(visible)];
  for (const b of textos) {
    if (!b.matches("[data-renglon]") && b.getBoundingClientRect().height < 23.9) fallas.push(`alto ${b.getBoundingClientRect().height.toFixed(1)} < 24: ${b.textContent.trim().slice(0, 40)}`);
    const nodos = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
    for (let t; (t = nodos.nextNode()); ) {
      const el = t.parentElement;
      if (!t.textContent.trim() || !visible(el)) continue;
      const fondo = fondoDe(el);
      const [a, c] = [lum(sobre(rgba(getComputedStyle(el).color), fondo)), lum(fondo)].sort((x, y) => y - x);
      const r = (a + 0.05) / (c + 0.05);
      if (r < minimo.c) minimo = { c: r, que: t.textContent.trim().slice(0, 30) };
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible") {
        if (getComputedStyle(el).textOverflow !== "ellipsis") fallas.push(`cortado sin «…»: ${t.textContent.trim().slice(0, 40)}`);
        else conPuntos.push(t.textContent.trim().slice(0, 30));
      }
    }
  }
  if (minimo.c < 4.5) fallas.push(`contraste ${minimo.c.toFixed(2)}: ${minimo.que}`);
  for (const [tipo, hs] of altoDe) if (hs.size > 1) fallas.push(`renglones de distinto alto (${tipo}): ${[...hs]}`);
  // El ícono del modelo en una columna dentro de cada chat.
  for (const lista of document.querySelectorAll(".lista .cal-wlista")) {
    const x = [...lista.querySelectorAll(".dw-modelo")].map((e) => Math.round(e.getBoundingClientRect().left));
    if (x.length && Math.max(...x) - Math.min(...x) > 2) fallas.push(`íconos de modelo corridos: ${x}`);
  }

  for (const b of document.querySelectorAll(".lista :is(.cal-w, .w) > .acc .mini")) {
    if (b.offsetHeight && b.offsetHeight < 24) fallas.push(`botón del hover de ${b.offsetHeight} px: ${b.textContent}`);
  }
  return { botones: document.querySelectorAll(".lista :is(.cal-w, .w) > .acc .mini").length, renglones: renglones.length, alto: [...altos], contraste: +minimo.c.toFixed(2), peor: minimo.que, conPuntos: conPuntos.length, fallas: [...new Set(fallas)] };
}

const CASOS = [];
for (const vista of ["", "-plana", "-proyecto"])
  for (const [tema, idioma, letra, ancho, vidrio] of [
    ["oscuro", "es", 13, ""],
    ["claro", "en", 13, "", true],
    ["oscuro", "en", 18, "-angosta", true],
    ["claro", "es", 18, "-angosta"],
  ])
    CASOS.push({ variante: `renglones${vista}${ancho}`, tema, idioma, letra, vidrio: !!vidrio });

try {
  for (const c of process.env.SOLO === "globo" ? [] : CASOS) {
    const nombre = `${c.variante}-${c.tema}-${c.idioma}-${c.letra}${c.vidrio ? "-vidrio" : ""}`;
    await abrir(c);
    const m = await en(medir);
    await foto(nombre);
    ok(m.renglones > 0 && !m.fallas.length, `${nombre}: ${m.renglones} renglones de ${m.alto} px, contraste mín ${m.contraste} («${m.peor}»), ${m.conPuntos} con «…», ${m.botones} botones de hover`);
    for (const f of m.fallas) console.log(`        ${f}`);
  }

  await abrir({ variante: "renglones" });
  const COLA = '.cal-wbtn[data-tipo="cola"]';
  const dice = (t) => ["Lista de compras", "Sonnet 5.5", "high", "tope global: 5 workers vivos"].every((x) => t.includes(x));
  const globo = () => en(() => document.querySelector("#tip[data-visible]")?.textContent ?? "");
  const p = await en((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { x: r.left + 60, y: r.top + r.height / 2 };
  }, COLA);
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y });
  await espera(600);
  let g = await globo();
  ok(dice(g), `mouse: el globo dice nombre, modelo, esfuerzo y motivo de la cola: ${JSON.stringify(g)}`);
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 900, y: 300 });
  const tecla = async (key, code, modifiers = 0) => {
    for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, modifiers });
    await espera(150);
  };
  // Desde el renglón de antes, Tab: el foco de teclado llega al que está en cola.
  await en((s) => {
    const todos = [...document.querySelectorAll(".lista button")];
    todos[todos.indexOf(document.querySelector(s)) - 1].focus();
  }, COLA);
  await tecla("Tab", 9);
  ok(await en((s) => document.activeElement === document.querySelector(s), COLA), "teclado: Tab llega al renglón");
  g = await globo();
  ok(dice(g), `teclado: el foco muestra el mismo globo: ${JSON.stringify(g)}`);
  await en(() => {
    document.activeElement.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  const menu = await hasta(() => document.querySelector('[role="menu"] .dw-menu-datos')?.textContent);
  ok(!!menu && dice(menu), "clic derecho o tecla de menú: el menú dice lo mismo");
  const acciones = await en(() => [...document.querySelectorAll('[role="menu"] [data-accion]')].map((e) => e.dataset.accion));
  ok(acciones.includes("renombrar") && acciones.includes("copiar"), `y sigue ofreciendo sus acciones: ${acciones.join(" ")}`);
  await foto("menu-del-worker");
  await tecla("Escape", 27);
  await espera(400);

  const filas = () => en(() => document.querySelectorAll('[data-lider="s-act-w2"] ~ .cal-workers .cal-wbtn').length);
  await en(() => document.querySelector('[data-lider="s-act-w2"] ~ .cal-workers .cal-wtog').click());
  await espera(300);
  ok((await filas()) === 0, "plegar esconde los renglones");
  await en(() => document.querySelector('[data-lider="s-act-w2"] ~ .cal-workers .cal-wtog').click());
  await espera(300);
  ok((await filas()) === 6, "desplegar los vuelve a mostrar");
  await en((s) => document.querySelector(s).click(), COLA);
  ok(!!(await hasta((s) => document.querySelector(s)?.getAttribute("aria-current") === "true", COLA)), "clic en el renglón abre el worker");

  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await espera(200);
  const duraciones = await en(() => [...document.querySelectorAll(".lista :is(.cal-wbtn, .cal-chev)")].map((e) => getComputedStyle(e).transitionDuration));
  ok(duraciones.every((d) => d.split(", ").every((x) => x === "0s")), "con «reducir movimiento» los renglones y la flecha no hacen transición");
} finally {
  ws.close();
  app.kill();
}
console.log(`${fallas ? `${fallas} fallas` : "todo bien"}; capturas en ${fotos}`);
process.exit(fallas ? 1 : 0);
