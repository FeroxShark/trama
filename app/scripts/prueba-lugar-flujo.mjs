#!/usr/bin/env node
// El lugar del mapa de flujo (src/hilo/flujo/LugarFlujo.tsx) con la app offscreen (HILOS_PRUEBA, fixtures y fakes, nunca la Trama de verdad):
//   - abrir, cerrar y plegar no vuelve a montar el chat: es el mismo nodo, con lo escrito y donde se estaba leyendo;
//   - el ancho justo, el arrastre (queda guardado) y el doble clic;
//   - lo que se desliza es `transform`; en un chat quieto se guarda solo y en uno con trabajo vuelve;
//   - en una ventana angosta no le saca lugar al chat;
//   - arriba y flotando: se elige en la cabecera, queda guardado, nada se pisa ni se corta y el chat sigue siendo el mismo.
//   npm run build && node scripts/prueba-lugar-flujo.mjs        (FOTOS=<carpeta> deja las capturas; SOLO=costado|lugares, una mitad)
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
  const cerrar = async () => {
    proc.kill();
    await esperarYBorrar(tmp, proc);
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
    await cerrar();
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
  const tam = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  return { en, hasta, raton, foto, tam, cerrar };
}

const tocarFlujo = () => document.querySelector(".migas [data-flujo]").click();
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
/** `top`: el último renglón a la vista. El chat se ancla ahí (`anclarFondo`): lo que cambie de alto no corre lo que se lee. */
const chatIgual = () => {
  const c = window.__chat;
  const z = document.querySelector(".flujo-lugar-chat .conv-zona");
  const t = document.querySelector(".flujo-lugar-chat .caja textarea");
  return { mismo: z === c.z && t === c.t && document.querySelector(".flujo-lugar-chat") === c.cajas, texto: t.value, top: Math.round(z.scrollTop + z.clientHeight) };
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
    ok(justo.mapa === 600 && justo.chat === justo.total - justo.mapa, `con nueve toma lo justo y el resto es del chat (${JSON.stringify(justo)})`);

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
    ok((await a.en(() => localStorage.getItem("hilos:flujo:anchoMapa"))) === "712", "lo elegido queda guardado");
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
    const boton = () => document.querySelector(".migas [data-flujo]")?.getAttribute("data-tip");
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
    await a.cerrar();
  }
}

async function uno() {
  const a = await abrir("uno-flujo", 1920, 1080);
  try {
    await a.en(tocarFlujo);
    await a.hasta(mapaPuesto);
    const v = await a.en(anchos);
    ok(v.mapa === 508, `con uno el mapa es más angosto (${JSON.stringify(v)})`);
    await a.foto("lugar-uno");
  } finally {
    await a.cerrar();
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
    await a.cerrar();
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
    await a.cerrar();
  }
}

/** Con la letra más grande, en 1100 no entran los dos: el mapa sale sólo si se lo pide, y el chat se pliega. */
async function sinLugar() {
  const a = await abrir("nueve-flujo", 1100, 800, { HILOS_LETRA: "18" });
  const boton = () => document.querySelector(".migas [data-flujo]")?.getAttribute("aria-pressed");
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
    await a.cerrar();
  }
}

const elegir = async (a, lugar) => {
  await a.en(() => document.querySelector("[data-elegir-lugar]").click());
  await a.hasta(() => !!document.querySelector('.cmenu [data-accion="flotando"]'));
  if (lugar) await a.en((l) => document.querySelector(`.cmenu [data-accion="${l}"]`).click(), lugar);
  if (lugar) await a.hasta((l) => document.querySelector(".flujo-lugar").dataset.lugar === l && !document.querySelector(".cmenu"), lugar);
  await a.hasta(mapaPuesto);
};
/**
 * Lo que se pisa o se corta con el mapa puesto; vacío, nada. Las pantallitas nunca se achican: si no entran, el mapa se desliza. Una que no
 * se ve entera vale sólo si deslizando con la rueda llega a verse entera (o con su cabecera, si es más alta que el lugar), y el botón
 * «más abajo» tiene que avisar de las que quedaron tapadas.
 */
const problemas = async () => {
  const caja = (q) => document.querySelector(q)?.getBoundingClientRect();
  const todo = caja(".flujo-lugar");
  const m = caja(".flujo-lugar-mapa");
  const esc = caja(".flujo-stage");
  const abajo = caja(".flujo-lugar-chat > .caja-zona");
  const cab = caja(".flujo-cab");
  const malas = [];
  const cabe = (r, en, que) => (r.left < en.left - 1 || r.top < en.top - 1 || r.right > en.right + 1 || r.bottom > en.bottom + 1) && malas.push(que);
  const pisa = (a, b, que) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1 && malas.push(que);
  cabe(m, todo, "el mapa se sale de la ventana");
  cabe(abajo, todo, "la caja de escribir se sale");
  pisa(m, abajo, "el mapa tapa la caja de escribir");
  const cartas = [...document.querySelectorAll(".flujo-nodo")].map((n) => [n.querySelector(".flujo-tit").textContent, n.getBoundingClientRect()]);
  const entera = (r) => r.left >= esc.left - 1 && r.right <= esc.right + 1 && r.top >= esc.top - 1 && (r.height > esc.height ? r.top + 48 <= esc.bottom : r.bottom <= esc.bottom + 1);
  const faltan = new Set([...document.querySelectorAll(".flujo-nodo")].filter((n) => !entera(n.getBoundingClientRect())));
  if (faltan.size) {
    if ([...faltan].some((n) => n.getBoundingClientRect().top + 48 > esc.bottom) && !document.querySelector(".flujo-mas-abajo")) malas.push("nada avisa que hay más abajo");
    const rodar = async (deltaY) => {
      document.querySelector(".flujo-stage").dispatchEvent(new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true }));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    };
    for (let i = 0; i < 60 && faltan.size; i++) {
      await rodar(30);
      for (const n of faltan) if (entera(n.getBoundingClientRect())) faltan.delete(n);
    }
    await rodar(-100000);
    for (const n of faltan) malas.push(`«${n.querySelector(".flujo-tit").textContent}» se corta y deslizando no se llega a ver`);
  }
  cartas.forEach(([t, r], i) => {
    cartas.slice(i + 1).forEach(([o, s]) => pisa(r, s, `«${t}» pisa a «${o}»`));
  });
  const hud = caja(".flujo-stage > .flujo-hud");
  if (hud) for (const [t, r] of cartas) pisa(hud, r, `los controles tapan a «${t}»`);
  const partes = [...document.querySelectorAll(".flujo-cab > *")].map((n) => n.getBoundingClientRect());
  partes.forEach((r, i) => {
    cabe(r, cab, "la cabecera se corta");
    partes.slice(i + 1).forEach((s) => pisa(r, s, "la cabecera se pisa"));
  });
  for (const q of [".flujo-cab-tit", ".flujo-cab-resumen"]) {
    const n = document.querySelector(q);
    if (n.scrollWidth > n.clientWidth + 1) malas.push(`${q} no se lee entero`);
  }
  const z = caja(".flujo-lugar-chat > .conv-zona");
  if (z.bottom - Math.max(z.top, document.querySelector(".flujo-lugar").dataset.lugar === "arriba" ? m.bottom : z.top) < 80) malas.push("no queda conversación a la vista");
  return malas;
};
const TAMANOS = [[1920, 1080], [1440, 900], [1100, 700]];

/** Arriba y flotando con `n` ayudantes: se elige, el chat es el mismo y nada se pisa en ningún tamaño. */
async function otros(variante, n, extra = {}, sufijo = "") {
  const a = await abrir(variante, 1920, 1080, extra);
  const que = `${n}${sufijo}`;
  try {
    await a.en(preparar);
    await espera(300);
    const { top } = await a.en(chatIgual);
    await a.en(tocarFlujo);
    await a.hasta(mapaPuesto);
    ok((await a.en(() => document.querySelector(".flujo-lugar").dataset.lugar)) === "costado", `${que}: sin elegir nada va al costado`);
    if (n === "nueve" && !sufijo) {
      await elegir(a, null);
      await a.foto("elegir");
      ok((await a.en(() => document.querySelectorAll('.cmenu [role^="menuitem"]').length)) === 3, "el menú ofrece los tres lugares");
      await a.en(() => document.querySelector('.cmenu [data-accion="costado"]').click());
    }
    for (const lugar of ["arriba", "flotando"]) {
      await elegir(a, lugar);
      await sigueIgual(a, top, `${que}, ${lugar}`);
      ok((await a.en(() => localStorage.getItem("hilos:flujo:lugar"))) === lugar, `${que}, ${lugar}: queda guardado`);
      for (const [w, h] of TAMANOS) {
        await a.tam(w, h);
        await a.en(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        await espera(350);
        const malas = await a.en(problemas);
        const z = await a.en(() => document.querySelector(".flujo-zoom-val").textContent);
        ok(!malas.length, `${que}, ${lugar} en ${w}x${h} (${z}): ${malas.join("; ") || "nada se pisa ni se corta"}`);
        await a.foto(`${lugar}-${que}${w === 1920 ? "" : `-${w}`}`);
      }
      await a.tam(1920, 1080);
      await a.hasta(quieto);
      await a.en(tocarFlujo);
      ok(await a.hasta(sinMapa), `${que}, ${lugar}: cerrar lo saca del todo`);
      await sigueIgual(a, top, `${que}, ${lugar}, cerrar`);
      await a.en(tocarFlujo);
      await espera(80);
      await a.en(tocarFlujo);
      await espera(60);
      await a.en(tocarFlujo);
      ok(await a.hasta(mapaPuesto), `${que}, ${lugar}: tocar tres veces seguidas termina abierto`);
      ok((await a.en(() => { const e = getComputedStyle(document.querySelector(".flujo-lugar-mapa")); return e.transform === "none" && e.opacity === "1"; })), `${que}, ${lugar}: sin quedar corrido`);
    }
    if (n === "nueve" && !sufijo) await mover(a, top);
    if (n === "uno") await moverUno(a);
    await elegir(a, "costado");
    await sigueIgual(a, top, `${que}, volver al costado`);
  } finally {
    await a.cerrar();
  }
}

const recuadro = () => {
  const [m, l] = [".flujo-lugar-mapa", ".flujo-lugar"].map((q) => document.querySelector(q).getBoundingClientRect());
  return { x: Math.round(m.left - l.left), y: Math.round(m.top - l.top), w: Math.round(m.width), h: Math.round(m.height), total: Math.round(l.width) };
};
const tirar = async (a, dx, dy) => {
  const d = await a.en(() => {
    const r = document.querySelector(".flujo-cab-tit").getBoundingClientRect();
    return { x: Math.round(r.left + 10), y: Math.round(r.top + 8) };
  });
  await a.raton("mousePressed", d.x, d.y);
  for (const k of [0.3, 0.7, 1]) await a.raton("mouseMoved", d.x + dx * k, d.y + dy * k, { buttons: 1 });
  await a.raton("mouseReleased", d.x + dx, d.y + dy);
  await espera(120);
};
/** Con uno solo el recuadro deja lugar a los costados: se arrastra en los dos sentidos. */
async function moverUno(a) {
  const v0 = await a.en(recuadro);
  await tirar(a, -200, -60);
  const v1 = await a.en(recuadro);
  ok(v0.w < v0.total - 300 && Math.abs(v0.x - 200 - v1.x) <= 1 && Math.abs(v0.y - 60 - v1.y) <= 1, `uno, flotando: se arrastra de la cabecera para los dos lados (${JSON.stringify([v0, v1])})`);
}
/** Flotando: se arrastra de la cabecera, no se va de la ventana, se achica y al volver a abrir está donde quedó. */
async function mover(a, top) {
  const v0 = await a.en(recuadro);
  await tirar(a, -200, -60);
  const v1 = await a.en(recuadro);
  // Con nueve pantallitas ocupa todo el ancho: ahí sólo sube y baja. De costado lo mira `moverUno`.
  const x1 = Math.max(12, v0.x - 200);
  ok(Math.abs(x1 - v1.x) <= 1 && Math.abs(v0.y - 60 - v1.y) <= 1, `flotando se arrastra de la cabecera (${JSON.stringify([v0, v1])})`);
  await a.en(tocarFlujo);
  await a.hasta(sinMapa);
  await a.en(tocarFlujo);
  await a.hasta(mapaPuesto);
  const v2 = await a.en(recuadro);
  ok(v2.x === v1.x && v2.y === v1.y, "al cerrarlo y abrirlo está donde quedó");
  await tirar(a, -1500, -900);
  ok(!(await a.en(problemas)).length, "tirando para afuera se queda adentro");
  ok(await a.en(() => { const r = document.querySelector(".flujo-lugar-mapa").getBoundingClientRect(); return [0.02, 0.5, 0.98].every((x) => [0.02, 0.3, 0.6, 0.98].every((y) => document.elementFromPoint(r.left + 8 + (r.width - 16) * x, r.top + 8 + (r.height - 16) * y)?.closest(".flujo-lugar-mapa"))); }), "nada del chat se pinta encima del mapa");
  // El menú de comandos sale de la caja hacia arriba: queda sobre el mapa.
  await tirar(a, 700, 1000);
  await a.en(() => { const t = document.querySelector(".flujo-lugar-chat .caja textarea"); t.focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(t, "/"); t.dispatchEvent(new Event("input", { bubbles: true })); });
  await a.hasta(() => !!document.querySelector(".menu-cmd"));
  await espera(300);
  await a.foto("flotando-comandos");
  ok(await a.en(() => { const r = document.querySelector(".menu-cmd").getBoundingClientRect(); return [0.1, 0.5, 0.9].every((x) => [0.1, 0.5, 0.9].every((y) => document.elementFromPoint(r.left + r.width * x, r.top + r.height * y)?.closest(".menu-cmd"))); }), "el menú de comandos queda encima del mapa");
  await a.en(() => { const t = document.querySelector(".flujo-lugar-chat .caja textarea"); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(t, "a medio escribir"); t.dispatchEvent(new Event("input", { bubbles: true })); });
  await tirar(a, 1700, 1000);
  ok(!(await a.en(problemas)).length, "y no llega a tapar la caja de escribir");
  await a.en(() => document.querySelector("[data-achicar]").click());
  await espera(150);
  const mini = await a.en(recuadro);
  ok(mini.h < 60 && mini.w < 300, `se achica a su cabecera (${JSON.stringify(mini)})`);
  await a.foto("flotando-achicado");
  await a.en(() => document.querySelector("[data-achicar]").click());
  await a.hasta(mapaPuesto);
  ok((await a.en(recuadro)).w === v0.w, "y vuelve entero");
  await a.hasta(() => document.querySelectorAll(".flujo-nodo").length > 4);
  await a.en(() => document.querySelectorAll(".flujo-nodo")[4].dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await a.hasta(() => !!document.querySelector(".flujo-cajon"));
  await espera(300);
  ok(await a.en(() => { const [c, s] = [".flujo-cajon", ".flujo-stage"].map((q) => document.querySelector(q).getBoundingClientRect()); return c.left >= s.right - 1 && c.width > 200; }), "el detalle se abre al lado del mapa");
  const malas = await a.en(problemas);
  ok(!malas.length, `con el detalle abierto: ${malas.join("; ") || "nada se pisa ni se corta"}`);
  await a.foto("flotando-detalle");
  await sigueIgual(a, top, "mover, achicar y abrir un detalle");
}

const corridas = {
  costado: async () => {
    await Promise.all([ancha(), uno(), angosta()]);
    await Promise.all([claro(), sinLugar()]);
  },
  lugares: () => Promise.all([otros("nueve-flujo", "nueve"), otros("uno-flujo", "uno"), otros("nueve-flujo", "nueve", { HILOS_TEMA: "claro" }, "-claro")]),
};
// SOLO=lugares o SOLO=costado corre una mitad.
for (const [k, f] of Object.entries(corridas)) if (!process.env.SOLO || process.env.SOLO === k) await f();
console.log(fallas ? `\n${fallas} fallas` : "\ntodo bien");
process.exit(fallas ? 1 : 0);
