#!/usr/bin/env node
// Los ayudantes arriba del chat (src/hilo/etapas/) en la app offscreen, con ayudantes inventados. En la computadora, sus logos en la
// cabecera: no cambian su alto, no pisan nada, tocarlos abre el mapa y sin ayudantes está el botón «Flujo». En el celular, la franja de
// etapas: aparece sola, no pasa su alto, tocarla o tirar de ella abre el mapa y el chat pegado al final sigue al final.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-etapas.mjs
//   FOTOS=<carpeta> deja además las capturas (celular 412 y 360, computadora, claro y oscuro) y pc.gif; SOLO=celular|pc|gif.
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

/** Lo que hay en la cabecera: logos, renglón, altos y si algo se pisa o se sale. */
const cabecera = () => {
  const h = document.querySelector(".migas-chat");
  const z = [...document.querySelectorAll(".conv")].find((c) => c.clientHeight);
  const caja = (n) => n.getBoundingClientRect();
  const linea = h.querySelector(".eqc-linea:not([data-sale])");
  const veo = !!linea && caja(linea).width > 0;
  const piezas = [...h.querySelectorAll(".ruta-tit, .ruta-sub, .eqc-logos, .lider-resumen-cab, .estado, .flujo-toggle, .btn2"), ...(veo ? [linea] : [])].filter((n) => caja(n).width > 0);
  const boton = document.querySelector(".ctx-boton");
  if (boton && caja(boton).width) piezas.push(boton);
  const pisa = [];
  piezas.forEach((x, i) =>
    piezas.slice(i + 1).forEach((y) => {
      if (x.contains(y) || y.contains(x)) return;
      const [a, b] = [caja(x), caja(y)];
      if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) pisa.push(`${x.className.baseVal ?? x.className} / ${y.className.baseVal ?? y.className}`);
    }),
  );
  return {
    alto: Math.round(caja(h).height * 10) / 10,
    chat: z ? Math.round(caja(z).height * 10) / 10 : null,
    fondo: z ? Math.round(z.scrollHeight - z.scrollTop - z.clientHeight) : null,
    logos: h.querySelectorAll(".eqc-uno").length,
    mas: h.querySelector(".eqc-mas")?.textContent ?? null,
    lugares: [...h.querySelectorAll(".eqc-uno")].map((n) => n.dataset.lugar),
    dibujos: h.querySelectorAll(".eqc-uno > .eqc-paso svg").length,
    conLogo: [...h.querySelectorAll(".eqc-uno .eqc-logo")].filter((n) => n.querySelector("svg, canvas, img") && caja(n).width >= 20).length,
    renglon: veo ? linea.textContent : null,
    tono: linea?.dataset.tono ?? null,
    cortado: veo ? [...linea.children].some((n) => n.scrollWidth > n.clientWidth + 1) : false,
    pisa,
    franja: document.querySelectorAll(".franja").length,
    ancho: document.documentElement.scrollWidth - innerWidth,
  };
};
const centroDe = (i) => {
  const r = document.querySelectorAll(".migas-chat .eqc-uno")[i].getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};
const animando = () => document.getAnimations().filter((x) => x.playState === "running" && x.effect?.target?.closest?.(".eqc")).length;
const PIENSA = ["Bash", { command: "npm install" }];

async function computadora(tema) {
  const a = await abrir(1920, 1080, tema === "claro" ? { HILOS_TEMA: "claro" } : {});
  const poneme = (n, como = {}, tareas = TAREAS) => a.en(poner, SID, tareas, n, como);
  const ver = () => a.en(cabecera);
  const logos = (n) => a.hasta((n) => document.querySelectorAll(".migas-chat .eqc-uno").length === n, 6000, n);
  const mouse = (p) => a.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y, pointerType: "mouse" });
  const clic = () => a.en(() => document.querySelector(".migas-chat button.eqc-logos").click());
  const botonFlujo = () => !!document.querySelector(".migas-chat button.flujo-toggle[data-flujo]");
  try {
    await poneme(0);
    await a.hasta(() => !document.querySelector(".eqc"), 9000);
    await espera(800);
    const antes = await ver();
    ok(antes.logos === 0 && (await a.en(botonFlujo)), `pc ${tema}: sin ayudantes está el botón «Flujo» de siempre`);
    if (tema === "claro") {
      await poneme(5);
      await logos(5);
      await espera(2800);
      await a.foto("pc-claro");
      const m = await ver();
      ok(m.logos === 5 && !m.pisa.length && m.alto === antes.alto, `pc claro: cinco logos, nada pisado (${m.pisa})`);
      ok(!(await a.en(() => window.__errores.join(" | "))), "pc claro: sin errores");
      return;
    }

    await poneme(1, { 0: "nuevo" });
    ok(await logos(1), "pc: con el primero aparecen los logos");
    ok(await a.hasta(() => document.querySelector(".migas-chat .eqc-uno")?.dataset.lugar === "busca", 5000), "pc: lleva el dibujo de su etapa (busca)");
    await espera(900);
    let m = await ver();
    ok(!(await a.en(botonFlujo)) && m.franja === 0, "pc: los logos reemplazan al botón «Flujo» y no hay franja");
    ok(m.alto === antes.alto && m.chat === antes.chat, `pc: la cabecera y el chat no cambian de alto (${antes.alto}→${m.alto}, ${antes.chat}→${m.chat})`);
    ok(m.fondo !== null && m.fondo <= 2, `pc: el chat pegado al final sigue al final (faltan ${m.fondo} px)`);
    ok(m.renglon?.startsWith("Juntar las recetas"), `pc: al recién llegado se lo nombra (${m.renglon})`);
    ok(!m.pisa.length && m.ancho <= 0, `pc, uno: nada pisado (${m.pisa})`);
    const rotulo = await a.en(() => document.querySelector(".eqc-logos").getAttribute("aria-label"));
    ok(/Busca: 1 \(Juntar las recetas\)/.test(rotulo) && /Abrir el mapa/.test(rotulo), `pc: se dice en palabras (${rotulo})`);
    await a.foto("pc-uno");
    ok(await a.hasta(() => !document.querySelector(".eqc-linea:not([data-sale])"), 3500), "pc: pasado el momento, el renglón se va");

    await poneme(5);
    ok(await logos(5), "pc: cinco logos");
    await espera(900);
    m = await ver();
    ok(m.conLogo === 5 && m.dibujos === 5, `pc: cada uno con su logo y su dibujo (${m.conLogo}, ${m.dibujos}: ${m.lugares})`);
    ok(m.alto === antes.alto && !m.pisa.length, `pc, cinco: mismo alto, nada pisado (${m.pisa})`);
    ok((await a.en(animando)) > 0, "pc: trabajando, algo se mueve");
    await a.foto("pc-cinco");

    await espera(1500);
    const p = await a.en(centroDe, 1);
    await mouse(p);
    ok(await a.hasta(() => document.querySelector(".eqc-linea:not([data-sale]) b")?.textContent === "Armar la carta", 2000), "pc: al pasar el mouse dice «Tarea · qué hace»");
    await espera(500);
    m = await ver();
    ok(!m.pisa.length && !m.cortado, `pc, mouse: entero y sin pisar (${m.renglon})`);
    await a.foto("pc-mouse");
    await mouse({ x: p.x, y: p.y + 300 });
    ok(await a.hasta(() => !document.querySelector(".eqc-linea:not([data-sale])"), 2000), "pc: al sacar el mouse se va");

    await poneme(5, { 2: "pide" });
    ok(await a.hasta(() => document.querySelector(".eqc-linea:not([data-sale])")?.dataset.tono === "pregunta", 4000), "pc: el que espera se nombra solo");
    await espera(4500);
    m = await ver();
    ok(m.tono === "pregunta" && /Probar los precios.*Espera/.test(m.renglon) && !m.pisa.length, `pc: y queda fijo, con su palabra (${m.renglon})`);
    ok(await a.en(() => { const q = document.querySelector(".eqc-linea:not([data-sale]) > span"); return q.scrollWidth <= q.clientWidth + 1; }), "pc: la palabra no se corta");
    await a.foto("pc-necesita");

    await poneme(5, { 1: "ok" });
    ok(await a.hasta(() => document.querySelectorAll(".migas-chat .eqc-uno")[1]?.dataset.lugar === "listo", 3000), "pc: el que termina muestra el tilde");
    ok(await a.hasta(() => document.querySelectorAll(".migas-chat .eqc-uno").length === 4, 5000), "pc: y a los segundos se va");

    await poneme(9, { 1: "ok", 3: "revisa", 5: "cola", 8: "pide" });
    ok(await a.hasta(() => !!document.querySelector(".migas-chat .eqc-mas"), 5000), "pc: más de seis, «+N»");
    await espera(1500);
    m = await ver();
    ok(m.logos === 6 && m.mas === "+2" && m.lugares.includes("pregunta"), `pc, nueve: ${m.logos} logos y ${m.mas}, con el que espera a la vista (${m.lugares})`);
    ok(m.alto === antes.alto && !m.pisa.length && m.ancho <= 0, `pc, nueve: mismo alto, nada pisado (${m.pisa})`);
    await a.foto("pc-nueve");

    const filita = await a.en(() => [...document.querySelectorAll(".filita")].find((n) => n.getBoundingClientRect().width)?.getAttribute("aria-label") ?? null);
    ok(!!filita, `pc: la barra sigue diciendo las etapas (${filita})`);

    await clic();
    ok(await a.hasta(() => !!document.querySelector(".flujo-nodo") && document.querySelector(".eqc-logos")?.getAttribute("aria-pressed") === "true", 6000), "pc: clic en los logos abre el mapa y quedan apretados");
    await espera(1200);
    m = await ver();
    ok(m.logos > 0 && m.alto === antes.alto && !m.pisa.length, `pc, mapa: los logos siguen y nada se pisa (${m.logos}, ${m.pisa})`);
    await a.foto("pc-mapa");
    await clic();
    ok(await a.hasta(() => document.querySelector(".eqc-logos")?.getAttribute("aria-pressed") === "false", 4000), "pc: otro clic lo cierra");

    await poneme(9, Object.fromEntries(TAREAS.map((_, i) => [i, "ok"])));
    ok(await a.hasta(() => /^Terminaron los /.test(document.querySelector(".eqc-linea:not([data-sale])")?.textContent ?? ""), 3000), "pc: al final dice que terminaron");
    await a.foto("pc-listos");
    ok(await a.hasta(() => !document.querySelector(".eqc"), 9000), "pc: se van solos");
    ok(await a.en(botonFlujo), "pc: y vuelve el botón «Flujo»");

    // Sin nada que hacer, nada se mueve.
    const otros = TAREAS.map(([t, mo, h], i) => [`${t}`, mo, h, i]);
    await a.en(() => {
      window.__hace = {};
      window.__inicio = undefined;
    });
    await poneme(3, { 0: "cola", 1: "cola", 2: "cola" }, otros);
    await logos(3);
    await espera(3500);
    ok((await a.en(animando)) === 0, `pc: en cola no se mueve nada (${await a.en(animando)})`);
    await a.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await poneme(5, { 3: "nuevo", 4: "nuevo" });
    await logos(5);
    await espera(400);
    ok((await a.en(animando)) === 0 && (await a.en(() => document.querySelector(".eqc").getAnimations({ subtree: true }).length)) === 0, "pc: con «reducir movimiento» nada viaja ni se mueve");
    ok(!(await a.en(() => window.__errores.join(" | "))), "pc: sin errores");
  } finally {
    await a.cerrar();
  }
}

/** La ventana más angosta que interesa: el renglón se corta o no está, y nada se pisa. */
async function angosta() {
  const a = await abrir(1100, 768);
  const poneme = (n, como = {}) => a.en(poner, SID, TAREAS, n, como);
  try {
    await poneme(0);
    await a.hasta(() => !document.querySelector(".eqc"), 9000);
    await espera(800);
    const antes = await a.en(cabecera);
    for (const [n, como] of [[1, {}], [5, { 2: "pide" }], [9, { 8: "fallo" }]]) {
      await poneme(n, como);
      await a.hasta(() => !!document.querySelector(".migas-chat .eqc-uno"), 6000);
      await espera(2600);
      const m = await a.en(cabecera);
      ok(m.alto === antes.alto && !m.pisa.length && m.ancho <= 0 && m.logos > 0, `pc 1100, ${n}: ${m.logos} logos ${m.mas ?? ""}, renglón ${JSON.stringify(m.renglon)}, nada pisado (${m.pisa})`);
      if (n === 5) await a.foto("pc-angosta");
    }
    await a.en(() => document.querySelector(".migas-chat button.eqc-logos").click());
    await espera(1800);
    const m = await a.en(cabecera);
    ok(!m.pisa.length, `pc 1100 con el mapa abierto: nada pisado (${m.pisa})`);
    await a.foto("pc-angosta-mapa");
  } finally {
    await a.cerrar();
  }
}

/** Con dos o más grupos aparte, en el celular se ven los logos. */
async function aparte(ancho, alto, extra, suf) {
  const a = await abrir(ancho, alto, extra, true);
  const poneme = (n, como) => a.en(poner, SID, TAREAS.map(([t, mo, h], i) => [t, mo, i === 1 || i === 6 ? PIENSA : h]), n, como);
  const estado = () => ({
    alto: Math.round(document.querySelector(".franja").getBoundingClientRect().height),
    renglones: [...document.querySelectorAll(".fr-varios .fr-renglon")].map((n) => `${n.dataset.lugar}:${n.querySelectorAll(".fr-logo").length}`),
    // El aire entre las palabras de dos etapas vecinas.
    aire: Math.min(...[...document.querySelectorAll(".fr-paso:not(.fr-aparte) b")].map((b) => b.getBoundingClientRect()).flatMap((r, i, t) => (i ? [r.left - t[i - 1].right] : []))),
    fuera: [...document.querySelectorAll(".franja :is(.fr-paso, .fr-renglon, .fr-logo, .fr-mas, b)")].filter((n) => {
      const [r, f] = [n.getBoundingClientRect(), document.querySelector(".franja").getBoundingClientRect()];
      return r.width && (r.left < f.left - 0.5 || r.right > f.right - 0.5 || r.top < f.top - 0.5 || r.bottom > f.bottom + 0.5 || n.scrollWidth > n.clientWidth + 1);
    }).map((n) => n.className || n.textContent),
  });
  try {
    await poneme(0, {});
    await a.hasta(() => !document.querySelector(".franja"), 9000);
    for (const [n, como, nombre] of [[4, { 3: "cola" }, "dos"], [6, { 3: "cola", 4: "pide", 5: "cola" }, "tres"], [9, { 3: "cola", 4: "pide", 5: "fallo", 7: "cola", 8: "frenado" }, "muchos"]]) {
      await poneme(n, como);
      await a.hasta(() => !!document.querySelector(".fr-varios .fr-logo"), 6000);
      await espera(1600);
      const m = await a.en(estado);
      ok(m.alto <= 64 && m.renglones.length >= 2 && m.renglones.every((r) => !r.endsWith(":0")) && !m.fuera.length && m.aire >= 2, `celular ${ancho}, aparte ${nombre}: alto ${m.alto}, ${m.renglones}, aire ${Math.round(m.aire * 10) / 10} px (${m.fuera})`);
      await a.foto(nombre === "dos" ? `celular-aparte${suf}` : `celular-aparte-${nombre}${suf}`);
    }
  } finally {
    await a.cerrar();
  }
}

/** El GIF de la computadora: la vuelta entera, con la cabecera y el arranque del chat. */
async function gif() {
  const a = await abrir(1440, 810);
  const poneme = (n, como = {}) => a.en(poner, SID, TAREAS, n, como);
  const mouse = (p) => a.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y, pointerType: "mouse" });
  const tmp = mkdtempSync(path.join(os.tmpdir(), "etapas-gif-"));
  try {
    await poneme(0);
    await a.hasta(() => !document.querySelector(".eqc"), 9000);
    await espera(600);
    const clip = await a.en(() => {
      const r = document.querySelector(".migas-chat").closest(".hilo").getBoundingClientRect();
      return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: 260, scale: 1 };
    });
    // La flecha del mouse, dibujada: la captura no trae la del sistema.
    await a.en(() => {
      const f = document.createElement("div");
      f.id = "flecha";
      f.style.cssText = "position:fixed;z-index:99;left:0;top:0;width:18px;height:22px;pointer-events:none;opacity:0";
      f.innerHTML = '<svg width="18" height="22" viewBox="0 0 24 28"><path d="M3 2v19.5l5-4.6 3.3 7.6 3.6-1.6-3.3-7.4h6.8z" fill="#f6f7fa" stroke="#08080a" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      document.body.append(f);
    });
    const flecha = (p, ve) => a.en((p, ve) => {
      const f = document.getElementById("flecha");
      f.style.transform = `translate(${p.x}px,${p.y}px)`;
      f.style.opacity = ve ? "1" : "0";
    }, p, ve);
    const cuadros = [];
    let andando = true;
    const graba = (async () => {
      while (andando) {
        const r = await a.cdp("Page.captureScreenshot", { format: "png", clip });
        if (!r.result?.data) break;
        cuadros.push({ t: Date.now(), datos: r.result.data });
        await espera(70);
      }
    })();
    await espera(500);
    await poneme(1, { 0: "nuevo" });
    await espera(2200);
    await poneme(5, { 1: "nuevo", 2: "nuevo", 3: "nuevo", 4: "nuevo" });
    await espera(2800);
    const p = await a.en(centroDe, 1);
    await flecha(p, true);
    await mouse(p);
    await espera(1600);
    await flecha({ x: p.x, y: p.y + 120 }, false);
    await mouse({ x: p.x, y: p.y + 300 });
    await espera(600);
    await poneme(5, { 1: "ok" });
    await espera(3600);
    await poneme(5, { 1: "ok", 2: "pide" });
    await espera(2400);
    await poneme(5, { 0: "ok", 1: "ok", 2: "ok", 3: "ok", 4: "ok" });
    await espera(6200);
    andando = false;
    await graba;
    const args = [];
    cuadros.forEach((c, i) => {
      const f = path.join(tmp, `${String(i).padStart(4, "0")}.png`);
      writeFileSync(f, Buffer.from(c.datos, "base64"));
      args.push("-delay", String(Math.max(2, Math.round(((cuadros[i + 1]?.t ?? c.t + 800) - c.t) / 10))), f);
    });
    execFileSync("magick", [...args, "-loop", "0", "-resize", "900x", "+dither", "-colors", "128", "-layers", "Optimize", path.join(fotos, "pc.gif")]);
    ok(cuadros.length > 30, `gif: ${cuadros.length} cuadros`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    await a.cerrar();
  }
}

const solo = process.env.SOLO;
if (!solo || solo === "celular") {
  await aparte(412, 915, {}, "");
  await aparte(360, 780, { HILOS_LETRA: "17" }, "-letra17");
  await celular(412, 915, {}, "");
  await celular(360, 780, { HILOS_LETRA: "17" }, "-letra17");
}
if (!solo || solo === "pc") {
  await computadora("oscuro");
  await computadora("claro");
  await angosta();
}
if (fotos && (!solo || solo === "gif")) await gif();
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
