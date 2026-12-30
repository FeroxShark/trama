#!/usr/bin/env node
// Las pantallitas en vivo del Flujo (src/hilo/flujo/Pantallita.tsx) con la app offscreen y workers de muestra: código que se escribe y
// se lee, la salida de una prueba, una foto apaisada y una parada. Deja las capturas de la PC (1366x768) y del celular (412x915),
// arriba y deslizado hasta abajo, y un GIF del celular deslizando; de paso mira que se deslice y que nada salte.
//   npm run build && node scripts/captura-flujo-vivo.mjs <carpeta>      (SOLO=pc|celular|otros corre una parte)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { esperarYBorrar } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const destino = path.resolve(process.argv[2] ?? path.join(raiz, "bench-resultados/captura/flujo-vivo"));
mkdirSync(destino, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

// ---------- las fotos de muestra ----------

const lienzo = mkdtempSync(path.join(os.tmpdir(), "flujo-fotos-"));
const dibujar = (nombre, tam, trazos) => {
  const png = path.join(lienzo, nombre);
  execFileSync("magick", ["-size", tam, "xc:#eef0f2", ...trazos.flatMap(([color, forma]) => ["-fill", color, "-draw", forma]), png]);
  return { tipo: "image/png", datos: readFileSync(png).toString("base64") };
};
const FOTOS = {
  "/srv/tienda.png": dibujar("a.png", "640x400", [
    ["#1f4a45", "rectangle 0,0 640,52"],
    ["#cfe4df", "roundrectangle 28,80 300,372 10,10"],
    ["#207a70", "roundrectangle 100,170 220,292 14,14"],
    ["#16181c", "rectangle 336,100 590,124"],
    ["#16181c", "rectangle 336,138 500,160"],
    ["#d9512e", "roundrectangle 420,214 600,264 8,8"],
    ["#8a8f99", "rectangle 336,300 560,310"],
    ["#8a8f99", "rectangle 336,322 470,332"],
  ]),
  "/srv/celular.png": dibujar("b.png", "300x620", [
    ["#1f4a45", "rectangle 0,0 300,56"],
    ["#cfe4df", "roundrectangle 20,76 280,330 10,10"],
    ["#207a70", "roundrectangle 100,150 200,262 14,14"],
    ["#16181c", "rectangle 20,354 240,378"],
    ["#16181c", "rectangle 20,390 160,414"],
    ["#8a8f99", "rectangle 20,450 270,460"],
    ["#d9512e", "roundrectangle 20,540 280,594 8,8"],
  ]),
};

// ---------- los workers de muestra ----------

const escribe = (archivo, viejo, nuevo) => ({ nombre: "Edit", entrada: { file_path: archivo }, evento: { tipo: "escribe", herramienta: "Edit", archivo, viejo, nuevo, entero: false } });
const corre = (command, lineas, error = false) => ({ nombre: "Bash", entrada: { command }, evento: { tipo: "salida", lineas, error } });
const lee = (archivo, texto) => ({ nombre: "Read", entrada: { file_path: archivo }, resultado: texto ? { texto, error: false } : null });

const BANDEJA = ["export function ordenar(filas) {", "  return filas.sort(porFecha);", "}"];
const BANDEJA2 = ["export function ordenar(filas) {", "  const nuevas = filas.filter(nueva);", "  const leidas = filas.filter(leida);", "  // primero lo que falta leer", "  return [...nuevas, ...leidas];", "}"];
const GUIA = Array.from({ length: 30 }, (_, i) => `${i + 1}\t${["// Cómo se graba", "export const PASOS = [", '  "Abrí el chat",', '  "Tocá el micrófono",', '  "Hablá sin apuro",', "];", "", "export function paso(n: number) {", "  return PASOS[n] ?? null;", "}"][i % 10]}`).join("\n");
const DICTADO = ["> npm test dictado", "✓ graba un minuto (212 ms)", "✓ no corta al hablar (180 ms)", "✓ junta los pedazos", "✗ guarda al cerrar", "  esperaba 1 archivo, hubo 0", "✓ reintenta si se cae", "1 de 6 falló"];
const AVISOS = ["export const avisos = {", '  nuevo: "New",', "};"];
const AVISOS2 = ["export const avisos = {", '  nuevo: "New",', '  listo: "Done",', '  falta: "Missing",', "};"];
const MEDIR = ["abre en 412 ms", "lee 38 chats", "pinta en 96 ms", "junta 12 workers", "más rápido que ayer"];

const TAREAS = [
  { titulo: "Ordenar la bandeja", modelo: "claude-sonnet-5-6", effort: "high", paso: escribe("/srv/orden.ts", BANDEJA, BANDEJA2) },
  { titulo: "Arreglar la tienda", modelo: "gemini-4-argon", effort: null, paso: lee("/srv/tienda.png") },
  { titulo: "Probar el dictado", modelo: "codex:gpt-6.2-sol", effort: "high", paso: corre("npm test dictado", DICTADO, false) },
  { titulo: "Mirar el celular", modelo: "claude-haiku-5-5", effort: null, paso: lee("/srv/celular.png") },
  { titulo: "Escribir la guía de grabación", modelo: "claude-opus-5-6", effort: "max", paso: lee("/srv/guia.ts", GUIA) },
  { titulo: "Traducir los avisos", modelo: "claude-haiku-5-5", effort: null, paso: escribe("/srv/en.ts", AVISOS, AVISOS2) },
  { titulo: "Medir el arranque", modelo: "codex:gpt-6.2-sol", effort: "low", paso: corre("npm run medir", MEDIR) },
  { titulo: "Pensar los avisos", modelo: "claude-opus-5-6", effort: "max", paso: null },
  { titulo: "Buscar repetidos", modelo: "gemini-4-neon-xhigh", effort: null, paso: { nombre: "Grep", entrada: { pattern: "repetido" } } },
];

/** En la página: pone los primeros `n`; `cambios` pisa el estado de alguno (por posición). */
const poner = (tareas, n, cambios, fotos) => {
  const ahora = Math.floor(Date.now() / 1000);
  window.__fotosPrueba = fotos;
  window.__workerVivo = (id) => {
    const t = tareas[Number(id.slice(-1))];
    if (!t) return null;
    const p = t.paso;
    const paso = p ? { id: `p${id}`, nombre: p.nombre, detalle: p.entrada.file_path ?? p.entrada.command ?? p.entrada.pattern ?? null, entrada: p.entrada, resultado: p.resultado ?? null, evento: p.evento ? { ...p.evento, id: `p${id}` } : null } : null;
    return { id, sello: "s1", t: 1, paso };
  };
  const base = { origen: "jefe", jefe: "x", jefe_id: window.__sid, proyecto: "atlas", sigue_de: null, en_cola: false, duracion_s: null, puesto: null, rama: null, commits: 0, decision: null, decision_nada: null, resultado: null, archivado: false, leer: false, cache_ttl_s: null, cache_vence: null, cache_frio: null, cache_modelo: null };
  const estados = { ok: (i) => ({ estado: "listo", duracion_s: 60 * i + 30 }), pide: () => ({ estado: "falta-info", decision: "¿Con qué audio pruebo?" }), fallo: () => ({ estado: "murio", resultado: "Se cortó sin contestar" }) };
  window.__hilosPrueba = tareas.slice(0, n).map((t, i) => ({ ...base, id: `20261230-100000-${i}`, tarea: t.titulo, titulo: t.titulo, modelo: t.modelo, effort: t.effort, estado: "trabajando", inicio: ahora - 60 * (i + 1), ...(cambios[i] ? estados[cambios[i]](i) : {}) }));
  dispatchEvent(new Event("hilos-prueba"));
};

// ---------- la app ----------

async function abrir(ancho, alto, celular, extra = {}) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "flujo-vivo-"));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const base = { ...process.env };
  for (const k of ["ELECTRON_RUN_AS_NODE", "HILOS_MOTOR", "TRAMA_UNIDAD"]) delete base[k];
  const proc = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: {
      ...base,
      HILOS_PRUEBA: "200",
      HILOS_CAPTURA: "lider-formato",
      HILOS_CAPTURA_MS: "200000",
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
  await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: celular ? 2 : 1, mobile: celular });
  if (celular) await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  for (let i = 0; i < 100 && !(await en((c) => !!document.querySelector(c ? ".migas-chat .ruta-tit" : ".migas [data-flujo]"), celular)); i++) await espera(100);
  await en(() => document.querySelector(".app").classList.remove("pointer-events-none"));
  await en(() => void (window.__sid = "s-fix-c7"));
  const png = async () => Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64");
  const foto = async (nombre) => {
    await espera(400);
    writeFileSync(path.join(destino, `${nombre}.png`), await png());
  };
  const workers = async (cuantos, cambios = {}) => {
    await en(poner, TAREAS, cuantos, cambios, FOTOS);
    await espera(2200);
  };
  const cerrar = async () => {
    ws.close();
    proc.kill();
    await esperarYBorrar(tmp, proc);
  };
  return { cdp, en, png, foto, workers, cerrar };
}

/** Lo que se mide en la página: las pantallitas, si se pisan las tarjetas y el zoom. */
const mirar = () => {
  const cs = [...document.querySelectorAll(".flujo-nodo")].map((n) => n.getBoundingClientRect());
  const ps = [...document.querySelectorAll(".flujo-pantalla")].map((p) => p.getBoundingClientRect());
  return {
    pantallas: ps.length,
    alto: Math.round(Math.min(...ps.map((p) => p.height))),
    ancho: Math.round(Math.min(...ps.map((p) => p.width))),
    columnas: new Set(ps.map((p) => Math.round(p.left))).size,
    pisan: cs.some((a, i) => cs.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)),
    abajo: document.querySelector(".flujo-mas-abajo")?.textContent ?? "",
    mapa: Math.round(document.querySelector(".flujo-panel").getBoundingClientRect().width),
    zoom: document.querySelector(".flujo-zoom-val")?.textContent ?? "",
  };
};

async function pc() {
  const a = await abrir(1366, 768, false);
  try {
    await a.en(() => document.querySelector(".migas [data-flujo]").click());
    await espera(500);
    for (const n of [1, 3, 6, 9]) {
      await a.workers(n);
      const m = await a.en(mirar);
      ok(m.pantallas === n && !m.pisan && m.alto >= 126, `pc, ${n}: ${JSON.stringify(m)}`);
      await a.foto(`pc-${n}-arriba`);
      const s = await a.en(() => {
        const r = document.querySelector(".flujo-stage").getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      if (!m.abajo) continue;
      const mundo = () => document.querySelector(".flujo-mundo").style.transform;
      const antes = await a.en(mundo);
      for (let i = 0; i < 16; i++) await a.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: s.x, y: s.y, deltaX: 0, deltaY: 240 });
      await espera(500);
      ok((await a.en(mundo)) !== antes && (await a.en(mirar)).zoom === "100%", `pc, ${n}: la rueda desliza sin agrandar`);
      await a.foto(`pc-${n}-abajo`);
      if (n === 9) {
        // Deslizado hasta el medio, uno de arriba termina: lo que se mira no se mueve.
        for (let i = 0; i < 3; i++) await a.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: s.x, y: s.y, deltaX: 0, deltaY: -240 });
        await espera(500);
        const mirado = () => {
          const arriba = document.querySelector(".flujo-stage").getBoundingClientRect().top;
          const n = [...document.querySelectorAll('.flujo-nodo[data-tarjeta="pantalla"]')].filter((e) => e.getBoundingClientRect().top >= arriba).sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top)[0];
          return { titulo: n.querySelector(".flujo-tit").textContent, y: Math.round(n.getBoundingClientRect().top) };
        };
        const v = await a.en(mirado);
        await a.workers(n, { 0: "ok" });
        const d = await a.en((titulo) => Math.round([...document.querySelectorAll(".flujo-nodo")].find((e) => e.querySelector(".flujo-tit").textContent === titulo).getBoundingClientRect().top), v.titulo);
        ok(Math.abs(d - v.y) <= 2, `pc: termina uno de arriba y «${v.titulo}» no se mueve (${v.y} → ${d})`);
      }
      await a.en(() => [...document.querySelectorAll(".flujo-panel button")].find((b) => b.getAttribute("aria-label") === "Ordenar" || b.textContent === "Ordenar").click());
      await espera(400);
    }
    await a.workers(5, { 1: "pide", 2: "fallo", 3: "ok" });
    await a.foto("pc-mezcla");
  } finally {
    await a.cerrar();
  }
}

async function celular() {
  const a = await abrir(412, 915, true);
  try {
    await a.workers(1);
    // Se abre desde el menú de la cabecera del chat o tirando de ella.
    const medio = await a.en(() => {
      const r = document.querySelector(".migas-chat .ruta").getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    const toque = (type, x, y) => a.cdp("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const tirar = async (x, y0, y1, alPaso) => {
      await toque("touchStart", x, y0);
      for (let i = 1; i <= 16; i++) {
        await toque("touchMove", x, y0 + ((y1 - y0) * i) / 16);
        await espera(16);
        await alPaso?.();
      }
      await toque("touchEnd");
    };
    await tirar(medio.x, medio.y, medio.y + 500);
    await espera(900);
    const rodar = (y) => a.en((v) => void (document.querySelector(".flujo-rollo").scrollTop = v), y);
    for (const n of [1, 3, 6]) {
      await a.workers(n);
      await rodar(0);
      await espera(300);
      const m = await a.en(mirar);
      ok(m.pantallas === n && !m.pisan && m.alto >= 126 && m.columnas === 1, `celular, ${n}: ${JSON.stringify(m)}`);
      await a.foto(`celu-${n}-arriba`);
      if (!m.abajo) continue;
      await rodar(1e6);
      await a.foto(`celu-${n}-abajo`);
      await rodar(0);
      await espera(300);
    }
    // El GIF: el dedo desliza el mapa de seis.
    const cuadros = [];
    const guardar = async () => {
      const f = path.join(lienzo, `c${String(cuadros.length).padStart(3, "0")}.png`);
      writeFileSync(f, await a.png());
      cuadros.push(f);
    };
    await guardar();
    for (let i = 0; i < 3; i++) {
      await tirar(206, 720, 330, guardar);
      for (let j = 0; j < 4; j++) await guardar();
    }
    ok((await a.en(() => document.querySelector(".flujo-rollo").scrollTop)) > 300 && (await a.en(() => !!document.querySelector(".fcel[data-abierto]") && !document.querySelector(".flujo-cajon"))), "celular: el dedo desliza, sin cerrar el mapa ni abrir un detalle");
    execFileSync("magick", ["-delay", "8", ...cuadros, "-delay", "120", cuadros.at(-1), "-loop", "0", "-resize", "412x915", "-layers", "optimize", path.join(destino, "celu-deslizando.gif")]);
  } finally {
    await a.cerrar();
  }
}

/** Arriba del chat y flotando, y el tema claro. */
async function otros() {
  const a = await abrir(1366, 768, false, { HILOS_TEMA: "claro" });
  try {
    await a.en(() => document.querySelector(".migas [data-flujo]").click());
    await espera(500);
    await a.workers(3);
    await a.foto("pc-3-claro");
    for (const lugar of ["Arriba", "Flotando"]) {
      await a.en(() => document.querySelector("[data-elegir-lugar]").click());
      await espera(300);
      await a.en((l) => [...document.querySelectorAll('[role^="menuitem"], [role="option"]')].find((e) => e.textContent.startsWith(l)).click(), lugar);
      await espera(900);
      for (const n of [1, 6]) {
        await a.workers(n);
        const m = await a.en(mirar);
        ok(m.pantallas === n && !m.pisan && m.alto >= 126, `${lugar.toLowerCase()}, ${n}: ${JSON.stringify(m)}`);
        await a.foto(`pc-${lugar.toLowerCase()}-${n}`);
      }
    }
  } finally {
    await a.cerrar();
  }
}

for (const [nombre, corrida] of Object.entries({ pc, celular, otros })) if (!process.env.SOLO || process.env.SOLO === nombre) await corrida();
await esperarYBorrar(lienzo);
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
