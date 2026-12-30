#!/usr/bin/env node
// La franja de etapas de los ayudantes (src/hilo/etapas/) en la app offscreen, con ayudantes inventados: aparece sola, no pasa su alto,
// tocarla (y en el celular tirar de ella) abre el mapa, el chat pegado al final sigue al final, se va sola y sin ayudantes no está.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-etapas.mjs
//   FOTOS=<carpeta> deja además las capturas (celular 412 y 360, computadora, claro y oscuro) y los cuadros del GIF; SOLO=celular|pc.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
const SID = "s-fix-c7";

async function abrir(ancho, alto, extra = {}, celular = false) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-etapas-"));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const base = { ...process.env };
  for (const k of ["ELECTRON_RUN_AS_NODE", "HILOS_MOTOR", "TRAMA_UNIDAD"]) delete base[k];
  const proc = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: {
      ...base,
      HILOS_PRUEBA: "200",
      HILOS_CAPTURA: "lider",
      HILOS_CAPTURA_MS: "200000",
      HILOS_VARIANTE: "",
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
  ws.addEventListener("close", () => {
    for (const r of pend.values()) r({ result: { exceptionDetails: { exception: { description: "la ventana de prueba se cerró" } } } });
    pend.clear();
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
  const hasta = async (fn, ms = 4000, ...args) => {
    const tope = Date.now() + ms;
    while (Date.now() < tope) {
      if (await en(fn, ...args)) return true;
      await espera(60);
    }
    return false;
  };
  await cdp("Page.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: celular ? 2 : 1, mobile: celular });
  if (celular) await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await hasta(() => !!document.querySelector(".migas-chat .ruta-tit"), 10000);
  // Las capturas apagan el puntero y el movimiento: acá el mouse y los viajes son la prueba.
  await en(() => {
    document.querySelector(".app").classList.remove("pointer-events-none");
    document.body.classList.remove("quieto");
    window.__errores = [];
    addEventListener("error", (e) => window.__errores.push(String(e.message)));
  });
  const foto = async (nombre) => {
    if (!fotos) return;
    await espera(350);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  };
  const cerrar = async () => {
    ws.close();
    proc.kill();
    await esperarYBorrar(tmp, proc);
  };
  return { cdp, en, hasta, foto, cerrar };
}

// ---------- los ayudantes inventados ----------

const LEE = ["Read", { file_path: "/srv/menu/carta.ts" }];
const BUSCA = ["Grep", { pattern: "temporada" }];
const ESCRIBE = ["Edit", { file_path: "/srv/menu/precios.ts" }];
const PRUEBA = ["Bash", { command: "npm test", description: "Corre las pruebas" }];
/** título, modelo y lo que hace al arrancar. */
const TAREAS = [
  ["Juntar las recetas", "claude-sonnet-5-6", BUSCA],
  ["Armar la carta", "gemini-4-argon", ESCRIBE],
  ["Probar los precios", "codex:gpt-6.2-sol", PRUEBA],
  ["Revisar las fotos", "claude-opus-5-6", LEE],
  ["Ordenar los platos", "claude-haiku-5-5", ESCRIBE],
  ["Buscar proveedores", "gemini-4-neon-xhigh", BUSCA],
  ["Pasar a inglés", "claude-sonnet-5-6", ESCRIBE],
  ["Probar la impresión", "codex:gpt-6.2-sol", PRUEBA],
  ["Contar el stock", "gemini-4-neon-xhigh", LEE],
];

/** Pone `n` ayudantes del chat abierto. `como[i]`: "ok" | "cola" | "pide" | "fallo" | "revisa" o una herramienta. */
const poner = (sid, tareas, n, como) => {
  const ahora = Math.floor(Date.now() / 1000);
  window.__hace ??= {};
  window.__inicio ??= ahora;
  window.__workerVivo = (id) => {
    const h = window.__hace[id];
    if (!h) return { id, sello: "nada", t: 1, paso: null };
    return { id, sello: JSON.stringify(h), t: 1, paso: { id: JSON.stringify(h), nombre: h[0], detalle: null, entrada: h[1], resultado: null, evento: null } };
  };
  const base = { origen: "jefe", jefe: "x", jefe_id: sid, proyecto: "atlas", sigue_de: null, en_cola: false, duracion_s: null, puesto: null, rama: null, commits: 0, decision: null, decision_nada: null, resultado: null, archivado: false, leer: false, cache_ttl_s: null, cache_vence: null, cache_frio: null, cache_modelo: null };
  window.__hilosPrueba = tareas.slice(0, n).map((t, i) => {
    const id = `20261229-10000${i}-1`;
    const c = como[i];
    window.__hace[id] = Array.isArray(c) ? c : (window.__hace[id] ?? t[2]);
    const dur = { duracion_s: Math.max(1, ahora - window.__inicio) };
    const extra = c === "ok" ? { estado: "entregado", ...dur } : c === "cola" ? { en_cola: true, cola_motivo: "tope global: 5 workers vivos" } : c === "pide" ? { estado: "falta-info", ...dur } : c === "fallo" ? { estado: "murio", ...dur } : c === "revisa" ? { estado: "entregado", revision: "pendiente", ...dur } : {};
    return { ...base, id, tarea: t[0], titulo: t[0], modelo: t[1], effort: "high", estado: "trabajando", inicio: window.__inicio + (c === "nuevo" ? ahora - window.__inicio : 0), ...extra };
  });
  dispatchEvent(new Event("hilos-prueba"));
};

const medidas = () => {
  const f = document.querySelector(".franja");
  const z = [...document.querySelectorAll(".conv")].find((c) => c.clientHeight);
  return {
    alto: f ? Math.round(f.getBoundingClientRect().height) : 0,
    fondo: z ? Math.round(z.scrollHeight - z.scrollTop - z.clientHeight) : null,
    sobra: f ? [...f.querySelectorAll(".fr-paso, .fr-paso b, .fr-logos, .fr-renglon")].filter((n) => n.getBoundingClientRect().bottom > f.getBoundingClientRect().bottom + 0.5 || n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent) : [],
    ancho: document.documentElement.scrollWidth - innerWidth,
  };
};
const enEtapa = (e) => document.querySelectorAll(`.fr-paso[data-lugar="${e}"] .fr-logo`).length;

async function celular(ancho, alto, extra, suf) {
  const a = await abrir(ancho, alto, extra, true);
  const poneme = (n, como = {}) => a.en(poner, SID, TAREAS, n, como);
  try {
    await poneme(0);
    ok(await a.hasta(() => !document.querySelector(".franja"), 9000), `celular ${ancho}: sin ayudantes no está`);
    await a.foto(`celular-${ancho}-sin${suf}`);
    await poneme(1);
    ok(await a.hasta(() => !!document.querySelector(".franja")), `celular ${ancho}: aparece sola con el primero`);
    ok(await a.hasta(() => document.querySelectorAll('.fr-paso[data-lugar="busca"] .fr-logo').length === 1, 5000), `celular ${ancho}: el que busca queda en Busca`);
    await espera(1200);
    let m = await a.en(medidas);
    ok(m.alto > 0 && m.alto <= 64 && m.ancho <= 0, `celular ${ancho}: alto ${m.alto} px (máximo 64), sin correrse de costado`);
    ok(m.fondo !== null && m.fondo <= 2, `celular ${ancho}: el chat pegado al final sigue al final (faltan ${m.fondo} px)`);
    ok(!m.sobra.length, `celular ${ancho}, uno: nada cortado (${m.sobra})`);
    await a.foto(`celular-${ancho}-1${suf}`);
    await poneme(3);
    await a.hasta(() => document.querySelectorAll(".franja .fr-logo").length === 3);
    await a.hasta(() => !!document.querySelector('.fr-paso[data-lugar="prueba"] .fr-logo'), 5000);
    await espera(900);
    m = await a.en(medidas);
    ok(!m.sobra.length, `celular ${ancho}, tres: nada cortado (${m.sobra})`);
    const abajo = await a.en(() => ({ lista: document.querySelectorAll(".techo").length, renglon: document.querySelector(".lt-equipo .lt-t b")?.textContent ?? null, equipo: document.querySelectorAll(".lt-red, .lt-ayudante").length }));
    ok(!abajo.lista && !abajo.equipo && abajo.renglon === "Esperando a su equipo", `celular ${ancho}: abajo queda sólo el renglón del líder (${JSON.stringify(abajo)})`);
    await a.foto(`celular-${ancho}-3${suf}`);

    // Un cambio de etapa necesita durar.
    await poneme(3, { 0: ESCRIBE });
    await espera(1800);
    ok((await a.en(enEtapa, "busca")) === 1, `celular ${ancho}: un cambio recién visto no lo mueve`);
    ok(await a.hasta(() => !document.querySelector('.fr-paso[data-lugar="busca"] .fr-logo'), 5000), `celular ${ancho}: si dura, se muda`);

    await poneme(9, { 0: BUSCA, 3: "revisa", 5: "cola", 8: "pide" });
    await a.hasta(() => document.querySelectorAll('.fr-paso[data-lugar="escribe"] :is(.fr-logo, .fr-mas)').length > 1, 5000);
    await espera(1200);
    m = await a.en(medidas);
    ok(m.alto <= 64 && !m.sobra.length && m.ancho <= 0, `celular ${ancho}, nueve: alto ${m.alto}, nada cortado (${m.sobra})`);
    ok((await a.en(() => document.querySelector(".franja").getAttribute("aria-label"))).includes("En cola: 1"), `celular ${ancho}: lo aparte se dice en palabras`);
    await a.foto(`celular-${ancho}-9${suf}`);

    // Tocarla abre el mapa.
    const centro = await a.en(() => {
      const r = document.querySelector(".franja").getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    const dedo = (type, y) => a.cdp("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: centro.x, y }] });
    await dedo("touchStart", centro.y);
    await dedo("touchEnd");
    ok(await a.hasta(() => !!document.querySelector(".fcel[data-abierto] .flujo-nodo")), `celular ${ancho}: tocarla abre el mapa`);
    await espera(700);
    await a.en(() => document.querySelector(".fcel-asa").click());
    ok(await a.hasta(() => !document.querySelector(".fcel")), `celular ${ancho}: y se vuelve`);
    // Tirar de ella: el mapa va con el dedo.
    await dedo("touchStart", centro.y);
    for (const dy of [12, 60, 140, 240]) await dedo("touchMove", centro.y + dy);
    await espera(120);
    const a1 = await a.en(() => new DOMMatrix(getComputedStyle(document.querySelector(".fcel-hoja")).transform).m42);
    await dedo("touchMove", centro.y + 420);
    await espera(120);
    const a2 = await a.en(() => new DOMMatrix(getComputedStyle(document.querySelector(".fcel-hoja")).transform).m42);
    ok(a1 < -200 && a2 > a1 + 120, `celular ${ancho}: tirando, el mapa va con el dedo (${Math.round(a1)} → ${Math.round(a2)})`);
    await dedo("touchMove", centro.y + 560);
    await dedo("touchEnd");
    ok(await a.hasta(() => !!document.querySelector(".fcel[data-abierto]")), `celular ${ancho}: soltando abajo queda abierto`);
    await espera(700);
    await a.en(() => document.querySelector(".fcel-asa").click());
    await a.hasta(() => !document.querySelector(".fcel"));

    // La lista de chats.
    await a.en(() => document.querySelector('.migas-chat [data-lado], .migas-chat button[aria-label^="Volver"], .migas-chat button').click());
    if (await a.hasta(() => !!document.querySelector(".filita"), 5000)) {
      await espera(1500);
      const f = await a.en(() => {
        const x = [...document.querySelectorAll(".filita")].find((n) => n.getBoundingClientRect().width);
        x?.scrollIntoView({ block: "center" });
        return x ? { rotulo: x.getAttribute("aria-label"), boton: x.closest("button")?.textContent } : null;
      });
      ok(!!f && /: \d/.test(f.rotulo) && !/corriendo/.test(f.boton), `celular ${ancho}: la lista dice las etapas (${f?.rotulo})`);
      await a.foto(`celular-${ancho}-lista${suf}`);
    } else {
      ok(false, `celular ${ancho}: la filita está en la lista`);
      await a.foto(`celular-${ancho}-lista-falla${suf}`);
    }
    ok(!(await a.en(() => window.__errores.join(" | "))), `celular ${ancho}: sin errores`);
  } finally {
    await a.cerrar();
  }
}

async function computadora(tema) {
  const a = await abrir(1920, 1080, tema === "claro" ? { HILOS_TEMA: "claro" } : {});
  const suf = tema === "claro" ? "-claro" : "";
  const poneme = (n, como = {}) => a.en(poner, SID, TAREAS, n, como);
  try {
    await poneme(0);
    await a.hasta(() => !document.querySelector(".franja"), 9000);
    await poneme(3);
    ok(await a.hasta(() => !!document.querySelector('.fr-paso[data-lugar="prueba"] .fr-logo'), 6000), `pc ${tema}: aparece sola, cada uno en su etapa`);
    await espera(1200);
    let m = await a.en(medidas);
    ok(m.alto > 0 && m.alto <= 52 && !m.sobra.length, `pc ${tema}: alto ${m.alto} px (máximo 52), nada cortado (${m.sobra})`);
    ok(m.fondo !== null && m.fondo <= 2, `pc ${tema}: el chat pegado al final sigue al final (faltan ${m.fondo} px)`);
    const col = await a.en(() => {
      const f = document.querySelector(".franja").getBoundingClientRect();
      const c = [...document.querySelectorAll(".conv")].find((x) => x.clientHeight);
      const s = getComputedStyle(c);
      const r = c.getBoundingClientRect();
      return { franja: [Math.round(f.left), Math.round(f.right)], texto: [Math.round(r.left + parseFloat(s.paddingLeft)), Math.round(r.right - parseFloat(s.paddingRight))] };
    });
    ok(Math.abs(col.franja[0] - col.texto[0]) <= 8 && Math.abs(col.franja[1] - col.texto[1]) <= 16, `pc ${tema}: mide lo que el texto (${JSON.stringify(col)})`);
    await a.foto(`pc-3${suf}`);
    await poneme(9, { 3: "revisa", 5: "cola", 8: "fallo" });
    await a.hasta(() => !!document.querySelector(".fr-varios"), 5000);
    await espera(1500);
    m = await a.en(medidas);
    ok(m.alto <= 52 && !m.sobra.length, `pc ${tema}, nueve: alto ${m.alto}, nada cortado (${m.sobra})`);
    await a.foto(`pc-9${suf}`);
    if (tema === "oscuro") {
      const filita = await a.en(() => [...document.querySelectorAll(".barra .filita, .lista .filita, .filita")].find((n) => n.getBoundingClientRect().width)?.getAttribute("aria-label") ?? null);
      ok(!!filita, `pc: la barra dice las etapas (${filita})`);
      const caja = await a.en(() => {
        const r = document.querySelector(".filita").closest(".lp-fila, li, .arbol").getBoundingClientRect();
        return { x: 0, y: Math.max(0, r.top - 90), width: r.right + 16, height: Math.min(520, innerHeight - r.top + 90), scale: 2 };
      });
      if (fotos) {
        const r = await a.cdp("Page.captureScreenshot", { format: "png", clip: caja });
        writeFileSync(path.join(fotos, "pc-barra.png"), Buffer.from(r.result.data, "base64"));
      }
      await a.en(() => document.querySelector(".franja").click());
      ok(await a.hasta(() => !!document.querySelector(".flujo-nodo") && !document.querySelector(".franja"), 6000), "pc: clic abre el mapa y la franja no se repite");
      await a.en(() => document.querySelector(".flujo-toggle:not([data-estado-chat]):not([data-boton-dormir])").click());
      ok(await a.hasta(() => !!document.querySelector(".franja"), 4000), "pc: cerrado el mapa, vuelve");
      await poneme(9, Object.fromEntries(TAREAS.map((_, i) => [i, "ok"])));
      ok(await a.hasta(() => document.querySelectorAll('.fr-paso[data-lugar="listo"] :is(.fr-logo, .fr-mas)').length > 1, 2500), "pc: todos terminados, quedan a la vista en Listo");
      await a.foto("pc-listos");
      ok(await a.hasta(() => !document.querySelector(".franja"), 9000), "pc: y se va sola");
      await a.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      await poneme(2, { 0: "nuevo", 1: "nuevo" });
      await a.hasta(() => !!document.querySelector(".franja"));
      ok((await a.en(() => document.querySelector(".franja").getAnimations({ subtree: true }).filter((x) => !(x instanceof CSSAnimation) && !(x instanceof CSSTransition)).length)) === 0, "pc: con «reducir movimiento» aparece sin viajar");
    }
    ok(!(await a.en(() => window.__errores.join(" | "))), `pc ${tema}: sin errores`);
  } finally {
    await a.cerrar();
  }
}

/** El GIF: en el celular, tres que van pasando de etapa. */
async function gif() {
  const a = await abrir(412, 915, {}, true);
  const poneme = (n, como = {}) => a.en(poner, SID, TAREAS, n, como);
  const tmp = mkdtempSync(path.join(os.tmpdir(), "etapas-gif-"));
  try {
    await poneme(0);
    await a.hasta(() => !document.querySelector(".franja"), 9000);
    const cuadros = [];
    let andando = true;
    const graba = (async () => {
      while (andando) {
        const r = await a.cdp("Page.captureScreenshot", { format: "jpeg", quality: 80, clip: { x: 0, y: 0, width: 412, height: 915, scale: 1 } });
        if (!r.result?.data) break;
        cuadros.push({ t: Date.now(), datos: r.result.data });
        await espera(60);
      }
    })();
    await espera(600);
    await poneme(1, { 0: "nuevo" });
    await espera(2200);
    await poneme(3, { 1: "nuevo", 2: "nuevo" });
    await espera(3000);
    await poneme(3, { 0: ESCRIBE, 1: PRUEBA });
    await espera(5200);
    await poneme(3, { 0: PRUEBA, 1: "revisa", 2: "ok" });
    await espera(5200);
    await poneme(3, { 0: "ok", 1: "ok", 2: "ok" });
    await espera(2500);
    andando = false;
    await graba;
    const args = [];
    cuadros.forEach((c, i) => {
      const f = path.join(tmp, `${String(i).padStart(4, "0")}.jpg`);
      writeFileSync(f, Buffer.from(c.datos, "base64"));
      args.push("-delay", String(Math.max(2, Math.round(((cuadros[i + 1]?.t ?? c.t + 800) - c.t) / 10))), f);
    });
    execFileSync("magick", [...args, "-loop", "0", "-resize", "412x", "-layers", "Optimize", path.join(fotos, "celular-etapas.gif")]);
    ok(cuadros.length > 30, `gif: ${cuadros.length} cuadros`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    await a.cerrar();
  }
}

const solo = process.env.SOLO;
if (!solo || solo === "celular") {
  await celular(412, 915, {}, "");
  await celular(360, 780, { HILOS_LETRA: "17" }, "-letra17");
}
if (!solo || solo === "pc") {
  await computadora("oscuro");
  await computadora("claro");
}
if (fotos && (!solo || solo === "gif")) await gif();
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
