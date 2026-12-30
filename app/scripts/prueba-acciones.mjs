#!/usr/bin/env node
// Prueba de punta a punta de las acciones con el `pa` y el `claude` falsos: abre
// la app offscreen (HILOS_PRUEBA, sin ventana), la maneja por CDP como lo haría
// el usuario (Ctrl+N, escribir, elegir en los selectores, clics, Esc) y verifica el
// argv que anotaron scripts/pa-falso.sh y scripts/claude-falso.mjs. Desde B12:
// Ctrl+N abre un líder, el worker se lee nomás (Parar, Pasárselo a un líder) y
// los gatillos del claude falso dan los avisos en línea. El Archivar de un líder de
// terminal (esconderlo sin tocar su proceso) lo cubre tests/arbol.test.ts. Nada
// toca `pa` de verdad: PA_STATE, HILOS_STATE, el perfil de Chromium y el
// registry son temporales.
//   npm run build && node scripts/prueba-acciones.mjs
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { abrirDemas, desplegarCarpetas } from "./desplegar-carpetas.mjs";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-acciones-"));
// HOME y XDG vacíos en /tmp, como manda CLAUDE.md (prueba-todas ya lo hace). Si la app ve el HOME de verdad,
// electron/aislar.ts le da otro: el líder en `~` tiene que correr donde corre esta prueba (`os.homedir()`).
const casa = path.join(tmp, "casa");
mkdirSync(casa);
Object.assign(process.env, {
  HOME: casa,
  XDG_CONFIG_HOME: path.join(casa, ".config"),
  XDG_DATA_HOME: path.join(casa, ".local/share"),
  XDG_CACHE_HOME: path.join(casa, ".cache"),
  XDG_STATE_HOME: path.join(casa, ".local/state"),
});
const log = path.join(tmp, "pa-falso.log");
const logClaude = path.join(tmp, "claude-falso.log");
const logNpm = path.join(tmp, "npm-falso.log");
const logAislar = path.join(tmp, "aislar.log");
/** Las rutas del usuario que tocó la app (electron/aislar.ts, sale con 97). */
const tocadas = () => {
  try {
    return readFileSync(logAislar, "utf8").trim();
  } catch {
    return "";
  }
};
const puerto = 9300 + Math.floor(Math.random() * 600);
// "Atlas Web" vive en la carpeta atlas: `pa --hilos` dice "atlas", `pa <proy>` necesita "Atlas Web".
for (const d of ["atlas", "brote", "viejo"]) mkdirSync(path.join(tmp, "proy", d), { recursive: true });
// El PA_STATE de mentira existe desde antes: la app mira su eventos.jsonl desde que arranca.
mkdirSync(path.join(tmp, "pa"));
// Un statusline de mentira (de una sesión que no vive: sólo da el uso del plan). 5 h sin color (74 %) y la
// semana en ámbar (93 %, desde 80), con el reinicio más largo de escribir ("se reinicia en 23 h 50 min").
mkdirSync(path.join(tmp, "pa", "statusline"));
{
  const ahora = Math.floor(Date.now() / 1000);
  const rate_limits = {
    five_hour: { used_percentage: 74, resets_at: ahora + 4 * 3600 },
    seven_day: { used_percentage: 93, resets_at: ahora + 23 * 3600 + 50 * 60 },
  };
  writeFileSync(path.join(tmp, "pa", "statusline", "s-uso-falso.json"), JSON.stringify({ version: 1, ts: ahora, rate_limits }));
}
writeFileSync(
  path.join(tmp, "registry.json"),
  JSON.stringify({
    projects: [
      { name: "Atlas Web", path: path.join(tmp, "proy", "atlas"), desc: "La web", tests: "npm test" },
      { name: "brote", path: path.join(tmp, "proy", "brote"), desc: "El jardín" },
      // Retirado con reemplazo: no se ofrece como carpeta de un líder nuevo.
      { name: "viejo", path: path.join(tmp, "proy", "viejo"), estado: "retirado", reemplazado_por: "Atlas Web" },
    ],
  }),
);

// El umbral del anillo de contexto (B16): un settings.json de mentira, nunca el de ~/.claude.
const settings = path.join(tmp, "settings.json");
writeFileSync(settings, JSON.stringify({ autoCompactWindow: 200_000 }));
// El del relevo de un líder: el plan de `pa` de mentira (max: 200 mil), sin AVISO_CONTEXTO.
const plan = path.join(tmp, "plan");
writeFileSync(plan, "max\n");

// El líder "ana-prueba" es este mismo proceso: una sesión interactiva viva
// (pid y arranque reales) en la carpeta de brote. Lanzó 33333 y 44444.
const sesiones = path.join(tmp, "sesiones");
mkdirSync(sesiones);
const arranque = Number(readFileSync("/proc/self/stat", "utf8").split(") ").at(-1).split(" ")[19]);
writeFileSync(
  path.join(sesiones, `${process.pid}.json`),
  JSON.stringify({
    pid: process.pid,
    sessionId: "s-falso-lider",
    cwd: path.join(tmp, "proy", "brote"),
    kind: "interactive",
    entrypoint: "cli",
    name: "ana-prueba",
    startedAt: Date.now() - 60_000,
    updatedAt: Date.now(),
    procStart: arranque,
  }),
);

const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
  env: {
    ...process.env,
    HILOS_PRUEBA: "90",
    HILOS_FIXTURES: "0",
    HILOS_TAM: "1280 800", // en la ventana de fábrica (900×640) la lista de hilos queda plegada
    HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
    PA_FALSO_LOG: log,
    // B22: 13131 choca con main (80, se actualiza y entra), 14141 da tests rojos.
    PA_FALSO_INTEGRAR: "13131:80,14141:93",
    PA_STATE: path.join(tmp, "pa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_AISLAR_LOG: logAislar,
    HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
    PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
    HILOS_SESIONES: sesiones,
    HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
    HILOS_CLAUDE_SETTINGS: settings,
    HILOS_PA_PLAN: plan,
    AVISO_CONTEXTO: "",
    TRAMA_FALSO_LOG: logClaude,
    HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
    HILOS_AGY: "/nonexistent/agy", // sin agy instalado: el aviso de agy no sale ni toca la red
    NPM_FALSO_LOG: logNpm,
  },
  stdio: process.env.PRUEBA_VERBOSO ? "inherit" : "ignore",
});

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
// Si la app se cierra sola (HILOS_PRUEBA: 90 s) o se cae, el CDP no contesta nunca más y el script
// terminaba mudo (código 13, "unsettled top-level await"): que diga qué pasó y falle.
app.on("exit", (codigo, senal) => {
  if (cerrando) return;
  console.log(`FALLA la app se cerró sola a mitad de la prueba (código ${codigo}, señal ${senal})`);
  if (tocadas()) console.log(`La app tocó datos del usuario:\n${tocadas()}`);
  process.exit(1);
});
let cerrando = false;
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function conectar() {
  for (let i = 0; i < 150; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      const p = ts.find((t) => t.type === "page");
      if (p) return p.webSocketDebuggerUrl;
    } catch {}
    await espera(100);
  }
  throw new Error("la app no abrió el puerto de CDP");
}

const ws = new WebSocket(await conectar());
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

/** Corre `fn` en la página (se manda como texto) y devuelve lo que devuelva. */
async function en(fn, ...args) {
  const r = await cdp("Runtime.evaluate", {
    expression: `(${fn})(...${JSON.stringify(args)})`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
  return r.result?.result?.value;
}

/** Espera hasta que `fn` devuelva algo verdadero (tope 15 s). */
async function hasta(fn, que, ...args) {
  for (let i = 0; i < 150; i++) {
    const v = await en(fn, ...args).catch(() => null);
    if (v) return v;
    await espera(100);
  }
  console.log(`      (se esperó en vano: ${que})`);
  return null;
}

const lineas = () => {
  try {
    return readFileSync(log, "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
};
/** Lo que no es leer (`--hilos`, `--hilo`). */
const acciones = () => lineas().filter((l) => !/ --hilos?( |$)/.test(l));
async function nuevas(desde) {
  for (let i = 0; i < 80 && acciones().length === desde; i++) await espera(100);
  return acciones().slice(desde).join("\n");
}

const VK = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, Tab: 9, Home: 36, End: 35 };
async function tecla(key, modifiers = 0) {
  const k = { key, modifiers, code: key.length === 1 ? `Key${key.toUpperCase()}` : key };
  k.windowsVirtualKeyCode = key.length === 1 ? key.toUpperCase().charCodeAt(0) : VK[key];
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", ...k });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...k });
}
const CTRL = 2;
const SHIFT = 8;

/** Escribir en un campo de React: el setter nativo y un evento input. */
const escribir = (sel, texto) =>
  en(
    (sel, texto) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      el.focus();
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, texto);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    },
    sel,
    texto,
  );

/** Clic en el primer `sel` que contenga `texto` (si se da). */
const clic = (sel, texto = null) =>
  en(
    (sel, texto) => {
      const el = [...document.querySelectorAll(sel)].find((e) => texto === null || `${e.textContent} ${e.getAttribute("aria-label") ?? ""}`.includes(texto));
      if (!el || el.disabled) return false;
      el.click();
      return true;
    },
    sel,
    texto,
  );

/** Abre el selector número `i` de `zona` y elige la opción que dice `opcion`. */
async function elegir(zona, i, opcion) {
  await en((zona, i) => document.querySelectorAll(`${zona} .pick > .pbtn`)[i]?.click(), zona, i);
  await hasta(() => !!document.querySelector('[role="option"]'), "menú abierto");
  const elegida = await clic('[role="option"]', opcion);
  // Si el menú sigue abierto, se cierra con Esc para que el próximo selector abra limpio.
  if (await en(() => !!document.querySelector('[role="option"]'))) {
    await tecla("Escape");
    await hasta(() => !document.querySelector('[role="option"]'), "menú cerrado");
  }
  return elegida;
}

/** Lo frío de cada proyecto nace plegado: abre las carpetas que queden cerradas (lo elegido se recuerda; un proyecto nuevo nace plegado). */
const desplegar = () => desplegarCarpetas(en);

try {
  await hasta(() => !!document.querySelector(".gl-dem"), "carpetas");
  await abrirDemas(en);
  ok(await hasta(() => !!document.querySelector('.gl-cab[aria-expanded="false"]'), "carpetas"), "llegan los proyectos, con lo frío plegado");
  await desplegar();
  // Sueltos quedan el que trabaja y el que espera una respuesta.
  const SUELTOS = ["20261003-100300-44444", "20261003-100400-55555"];
  const llegaron = await hasta((ids) => ids.every((id) => !!document.querySelector(`[data-fila="${id}"]`)), "filas", SUELTOS);
  if (!llegaron) console.log("      a la vista:", await en(() => [...document.querySelectorAll("[data-fila]")].map((f) => f.dataset.fila)));
  ok(llegaron, "llegan las filas de pa-falso --hilos");
  // Los dos muertos de «cauce» no van sueltos: se juntan en el renglón plegado de su proyecto (`src/barra/sin-terminar.ts`).
  const MUERTOS = ["20261003-100600-88888", "20261003-100700-99999"];
  const plegado = () => [...document.querySelectorAll('.st-tog[aria-expanded="false"]')].some((b) => /\b2\b/.test(b.textContent ?? ""));
  ok(await hasta(plegado, "renglón de lo que no terminó"), "los dos que murieron van juntos en un renglón plegado");
  ok(await en((ids) => ids.every((id) => !document.querySelector(`[data-fila="${id}"]`)), MUERTOS), "y no ocupan una fila cada uno");

  // En una ventana angosta de escritorio Chats se desmonta al pasar a tira.
  const enfocaFiltro = async (zona) => {
    await tecla("f", CTRL);
    return hasta((sel) => document.activeElement?.matches(sel) && document.querySelectorAll(".lista").length === 1, "buscador enfocado", zona);
  };
  ok(await enfocaFiltro("[data-marco] .buscar input"), "Ctrl+F enfoca el buscador de la columna única");
  await tecla("Escape");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 620, height: 800, deviceScaleFactor: 1, mobile: false });
  const tira = () => !!document.querySelector('[data-forzado-tira] [data-panel="chats"]') && !document.querySelector(".lista");
  ok(await hasta(tira, "tira de Chats"), "con poco ancho Chats queda en la tira");
  ok(await enfocaFiltro(".acople-cajon .buscar input"), "Ctrl+F abre el cajón de Chats y enfoca el buscador");
  await tecla("Escape");
  ok(await hasta(tira, "cajón cerrado"), "Escape vuelve a la tira");
  ok(await enfocaFiltro(".acople-cajon .buscar input"), "Ctrl+F vuelve a abrir y enfocar el cajón");
  await cdp("Emulation.clearDeviceMetricsOverride");
  ok(await hasta(() => !!document.querySelector("[data-marco] .lista") && !document.querySelector(".acople-cajon"), "columna restaurada"), "al agrandar vuelve la columna");
  ok(await enfocaFiltro("[data-marco] .buscar input"), "Ctrl+F sigue andando al volver del cajón");
  await tecla("Escape");

  // --- El árbol: el líder vivo con su worker vivo; lo que terminó se esconde solo (B15) ---
  ok(
    await hasta(
      // Con un worker vivo corre: vive en «Calientes» (isla) y no en la lista de su proyecto.
      () => document.querySelector('[data-lider="s-falso-lider"]')?.textContent.includes("ana-prueba"),
      "líder",
    ),
    "el líder vivo aparece con su nombre",
  );
  const cuelgan = (ids) => ids.every((id) => !!document.querySelector(`[data-fila="${id}"]`)?.closest(".arbol, .cal-isla, .lp-fila")?.querySelector("[data-lider]"));
  const sinFila = (ids) => ids.every((id) => !document.querySelector(`[data-fila="${id}"]`));
  const TERMINADOS = ["20261003-100200-33333", "20261003-100500-77777"];
  // Lo terminado no se lista ni se cuenta en la barra (sin pliegue ni "N terminados"): sólo aparece buscando.
  // `buscar` escribe en el buscador de la barra; "" lo limpia y vuelve la barra normal.
  const buscar = (q) => escribir(".buscar input", q);
  const pliegues = () => document.querySelectorAll(".mini-pliegue").length;
  // Con `hasta`: al aparecer el líder, las filas que estaban como huérfanas salen animadas y un rato hay dos.
  ok(await hasta(cuelgan, "worker bajo el líder", ["20261003-100300-44444"]), "su worker vivo cuelga de él");
  const workerCaliente = '.cal-w[data-fila="20261003-100300-44444"] .cal-wbtn';
  await en((sel) => document.querySelector(sel)?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })), workerCaliente);
  ok(await hasta(() => !!document.querySelector("#tip[data-visible]"), "globo del worker"), "el worker muestra su globo al pasar el mouse");
  ok(await en(() => {
    const tip = document.querySelector("#tip[data-visible]");
    if (!tip) return false;
    const estilo = getComputedStyle(tip);
    const altoTexto = tip.clientHeight - parseFloat(estilo.paddingTop) - parseFloat(estilo.paddingBottom);
    const { left, right } = tip.getBoundingClientRect();
    const [titulo, objetivo] = tip.textContent.split("\n");
    return titulo === "Sigue trabajando" && objetivo.length <= 140 && objetivo.endsWith("…")
      && !/Título:|Objetivo:|El detalle completo|pa\/brote\//.test(tip.textContent)
      && altoTexto / parseFloat(estilo.lineHeight) <= 6.05 && left >= 0 && right <= innerWidth;
  }), "el globo del worker entra en seis renglones y recorta el encargo");
  await tecla("Escape");
  ok(await hasta(sinFila, "terminados sin fila", TERMINADOS), "los que terminaron bajo el líder no tienen fila");
  ok((await en(pliegues)) === 0, "no hay pliegue de terminados ni «N terminados»");
  ok(await en(sinFila, ["20261003-100100-22222", "20261003-100000-11111", "20261003-100400-66666"]), "lo terminado sin líder tampoco tiene fila");
  // Buscando al líder aparecen sus terminados, bajo él.
  await buscar("ana-prueba");
  ok(await hasta(cuelgan, "desplegados", TERMINADOS), "buscando al líder, sus terminados aparecen bajo él");
  await buscar("");
  ok(await hasta(sinFila, "plegados", TERMINADOS), "limpiada la búsqueda, vuelven a esconderse");
  // Las terminadas sin líder (ramas con commits sin integrar) también salen buscando; lo que sigue usa la búsqueda abierta.
  await buscar("cauce");
  ok(
    await hasta(() => !!document.querySelector('[data-fila="20261003-100400-66666"]'), "rama a la vista"),
    "buscando su carpeta aparecen las terminadas sin líder, entre ellas la rama con commits sin integrar",
  );
  // --- Clic derecho (B20): el menú de la fila, renombrar en línea y el de la carpeta ---
  const F6 = '[data-fila="20261003-100400-66666"]';
  const derecho = (sel) =>
    en((sel) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 5 }));
      return true;
    }, sel);
  const opciones = () => en(() => [...document.querySelectorAll('[role="menu"] [data-accion]')].map((e) => e.dataset.accion));
  ok(await derecho(`${F6} .wbtn`), "clic derecho en una fila terminada con rama");
  ok(await hasta(() => !!document.activeElement?.closest('[role="menu"]'), "menú"), "abre el menú con el foco adentro");
  const ops6 = (await opciones()).join(" ");
  ok(ops6.includes("renombrar") && ops6.includes("copiar") && ops6.includes("borrar") && ops6.includes("descartar") && !ops6.includes("parar"), `acciones de la fila: ${ops6}`);
  await tecla("ArrowDown");
  ok(await en(() => document.activeElement?.dataset.accion !== undefined && document.activeElement !== document.querySelector('[role="menu"] [role="menuitem"]')), "↓ mueve el foco");
  await clic('[role="menu"] [data-accion="renombrar"]');
  ok(await hasta(() => document.activeElement?.classList.contains("renombre"), "campo"), "Renombrar abre el campo en línea, con el foco");
  ok(await en(() => !document.querySelector('[role="menu"]')), "y cierra el menú");
  await escribir("input.renombre", "Título de Ana");
  await tecla("Enter");
  ok(await hasta((s) => document.querySelector(`${s} .l1 .t`)?.textContent === "Título de Ana", "título", F6), "Enter guarda: la fila muestra el título nuevo");
  const nombresJson = () => {
    try {
      return JSON.parse(readFileSync(path.join(tmp, "hilos", "nombres.json"), "utf8"));
    } catch {
      return null;
    }
  };
  for (let i = 0; i < 30 && nombresJson()?.titulos?.["20261003-100400-66666"] !== "Título de Ana"; i++) await espera(100);
  ok(nombresJson()?.titulos?.["20261003-100400-66666"] === "Título de Ana", `nombres.json lo guarda: ${JSON.stringify(nombresJson())}`);
  await derecho(`${F6} .wbtn`);
  await hasta(() => !!document.querySelector('[role="menu"] [data-accion="renombrar"]'), "menú otra vez");
  await clic('[role="menu"] [data-accion="renombrar"]');
  await hasta(() => document.activeElement?.classList.contains("renombre"), "campo otra vez");
  await escribir("input.renombre", "otra cosa");
  await tecla("Escape");
  ok(await hasta(() => !document.querySelector("input.renombre"), "sin campo"), "Esc cancela");
  ok(await en((s) => document.querySelector(`${s} .l1 .t`)?.textContent === "Título de Ana", F6), "y deja el título como estaba");
  await derecho(`${F6} .wbtn`);
  await hasta(() => !!document.querySelector('[role="menu"] [data-accion="renombrar"]'), "menú, tercera");
  ok(await clic('[role="menu"] [data-accion="renombrar"]'), "Renombrar otra vez");
  await hasta(() => document.activeElement?.classList.contains("renombre"), "campo, tercera");
  await escribir("input.renombre", "");
  await tecla("Enter");
  ok(await hasta((s) => document.querySelector(`${s} .l1 .t`)?.textContent === "Rama para descartar", "original", F6), "vacío vuelve a la tarea de pa");
  // La carpeta se ordena a mano sólo sin buscar: se limpia la búsqueda.
  await buscar("");
  ok(await hasta(() => !document.querySelector('[data-fila="20261003-100400-66666"]'), "sin búsqueda"), "limpiada la búsqueda vuelve la barra normal");
  // El menú de proyecto sale con el clic derecho en su encabezado.
  ok(await en(() => document.querySelectorAll(".lista .proy-cab").length === 0), "con «Todos» no hay cabeceras de proyecto");
  ok(await derecho('.gl-cab[data-carpeta="cauce"]'), "clic derecho en la ficha del proyecto");
  await hasta(() => !!document.querySelector('[role="menu"] [data-accion]'), "menú de carpeta");
  const opsC = (await opciones()).join(" ");
  // Subir y Bajar salen sólo si hay un vecino de ese lado en su misma parte de la lista («Calientes» o «Demás proyectos»).
  const mueveC = await en(() => {
    const parte = [...document.querySelector('.gl-proy[data-proyecto="cauce"]').closest(".gl").querySelectorAll(".gl-proy")].map((g) => g.dataset.proyecto).filter((p) => p !== "general");
    const i = parte.indexOf("cauce");
    return [i > 0 ? "subir " : "", i < parte.length - 1 ? "bajar " : ""].join("");
  });
  // De fábrica el orden de la barra es por prioridad: la carpeta ofrece "Orden fijo"; Subir / Bajar siguen (lo caliente sale de su carpeta, el resto se acomoda igual).
  ok(opsC === `nueva filtrar ocultar limpiar ${mueveC}prioridad renombrar logo`, `la carpeta ofrece Nueva tarea aquí, Ver sólo este proyecto, Ocultar terminados, Limpiar chats, Subir o Bajar si tiene adónde («${mueveC.trim()}»), Orden fijo (de fábrica, por prioridad), Renombrar y Logo: ${opsC}`);
  await tecla("Escape");
  // Un proyecto del registry sí se puede borrar (cauce no está en el registry: arriba no se ofrece).
  ok(await derecho('.gl-cab[data-carpeta="atlas"]'), "clic derecho en una ficha del registry");
  await hasta(() => !!document.querySelector('[role="menu"] [data-accion]'), "menú de carpeta del registry");
  const opsReg = await opciones();
  ok(opsReg.at(-1) === "borrarProyecto", `una carpeta del registry ofrece Borrar proyecto al final: ${opsReg.join(" ")}`);
  await tecla("Escape");
  ok(await hasta(() => !document.querySelector('[role="menu"]'), "cerrado"), "Esc cierra el menú");
  // --- Claude Code nuevo: el falso dice 2.1.287, el npm falso 2.1.300 -------------------
  ok(await hasta(() => document.querySelector(".avc-b")?.textContent === "Claude Code 2.1.300 available", "aviso"), "el pie avisa Claude Code 2.1.300");
  await en(() => document.querySelector(".avc-b").click());
  ok(
    await hasta(() => document.querySelector(".avc-g .avc-v")?.textContent.replace(/\s+/g, "") === "2.1.287→2.1.300", "globito"),
    "el globito dice instalada → nueva",
  );
  // B23: Actualizar corre `claude update` (el falso pasa a 2.1.300) y dice qué sigue, en el mismo globito.
  ok(await clic(".avc-u", "Update"), "Update en el globito");
  ok(await hasta(() => document.querySelector(".avc-ok")?.textContent.includes("2.1.300"), "actualizado"), "dice que quedó en 2.1.300, ahí mismo");
  ok(await en(() => !document.querySelector(".avc-d")), "actualizado, ya no hay Dismiss");
  await tecla("Escape");
  // Sólo el de Claude Code: en el pie puede quedar otro aviso (el de la limpieza semanal, que espera un sí o un no).
  ok(await hasta(() => !document.querySelector('.avc[data-cual="claude"]'), "sin aviso"), "cerrado, el aviso se va del pie");
  const cv = JSON.parse(readFileSync(path.join(tmp, "hilos", "claude-version.json"), "utf8"));
  ok(cv.instalada === "2.1.300" && cv.chequeado > 0, `claude-version.json: ${JSON.stringify(cv)}`);
  ok(readFileSync(logNpm, "utf8").trim().split("\n").length === 1, "a npm se le preguntó una sola vez");
  // --- Idioma: arranca en inglés (no hay nada guardado); Ajustes lo pasa a español al toque ---
  // Ese chat suelto espera una decisión: vive en «Calientes» y su estado dice «Needs you» / «Te necesita».
  const fila55 = () => document.querySelector('[data-fila="20261003-100400-55555"] .cal-est')?.textContent ?? "";
  const relojes = () => [...document.querySelectorAll("[data-fila] .cuando, .lp-cuando, .gl-quietos .gl-mas, .lista [data-fila] .dw-tiempo")].map((f) => f.textContent).join("|");
  ok((await en(fila55)) === "Needs you", "sin idioma guardado arranca en inglés (estado «Needs you»)");
  // El reloj de la fila dice «N m» / «yesterday» / «running N m», sin «hace» ni «ago».
  const relojesEn = await en(relojes);
  ok(/\d [mhd]\b|\byesterday\b/.test(relojesEn) && !/\bhace\b|\bayer\b|\bcorre\b/.test(relojesEn), `el reloj de las filas habla en inglés: ${relojesEn}`);
  ok(await clic(".pie button", "Settings"), "el pie abre Settings");
  // Ajustes tiene categorías a la izquierda: idioma, letra, fuentes y mensajes viven en General.
  // Ajustes se carga aparte (lazy): su navegación puede tardar un instante en estar.
  await hasta(() => !!document.querySelector('.aj-it[data-cat="general"]'), "categorías de Ajustes");
  ok(await clic('.aj-it[data-cat="general"]'), "Ajustes > General");
  ok(await hasta(() => !!document.querySelector('[data-opc="ajustes.idioma"] .pick > .pbtn'), "selector de idioma"), "Settings tiene el selector de idioma");
  // B21: cambiar de idioma no mueve nada. Con los datos ya llegados (la nota), la geometría de Ajustes, del uso y del pie.
  ok(await hasta(() => !!document.querySelector(".pn-nota") && document.querySelectorAll(".pn-dato").length >= 8, "datos de Ajustes"), "Settings trae sus datos");
  const geometria = () =>
    [".pn-nota", ".pn-sec", ".pn-dato", ".pn-nom", ".pn-que", ".pn-h", ".pn .pbtn", ".pn-volver", ".usos", ".uso", ".releer", ".pie button", ".buscar, .busca"]
      // Sólo lo que se ve: lo de una categoría oculta mide 0×0, no se mueve, y si sus datos llegan entre las dos fotos correría la comparación.
      .flatMap((s) => [...document.querySelectorAll(s)].flatMap((e) => {
        const r = e.getBoundingClientRect();
        // La fila de Ajustes a la que pertenece (`data-opc`), para que una falla diga cuál se movió.
        const opc = e.closest("[data-opc]")?.getAttribute("data-opc") ?? "";
        // El nombre de una fila mide lo que su texto (lleva el ⓘ al lado): de él se mira dónde está y su alto, no el ancho.
        const ancho = s === ".pn-nom" ? "" : r.width.toFixed(1);
        return r.width || r.height ? [`${s}${opc ? ` [${opc}]` : ""} ${r.x.toFixed(1)},${r.y.toFixed(1)} ${ancho}×${r.height.toFixed(1)}`] : [];
      }))
      .join("\n");
  await espera(300); // que termine la entrada del panel (transform)
  const geoEn = await en(geometria);
  ok(await elegir('[data-opc="ajustes.idioma"]', 0, "Español"), "se elige Español");
  ok(await hasta(() => document.querySelector('.aj-it[data-cat="modelos"] .aj-it-n')?.textContent === "Modelos", "categorías en español"), "el panel cambia a español sin reiniciar");
  await espera(100);
  const geoEs = await en(geometria);
  const distintas = geoEn.split("\n").flatMap((l, i) => (l === geoEs.split("\n")[i] ? [] : [`${l} → ${geoEs.split("\n")[i]}`]));
  ok(geoEn.split("\n").length > 30 && geoEs.split("\n").length === geoEn.split("\n").length && distintas.length === 0, `ES ↔ EN no mueve nada (${geoEn.split("\n").length} cajas): ${distintas.slice(0, 6).join(" | ")}`);
  ok((await en(fila55)) === "Te necesita", "la barra cambia al toque (estado «Te necesita»)");
  // Repinta en español: «N m» / «ayer» / «corre N m», sin el «ago» ni el «running» del inglés.
  const relojesEs = await hasta(() => {
    const r = [...document.querySelectorAll("[data-fila] .cuando, .lp-cuando, .gl-quietos .gl-mas, .lista [data-fila] .dw-tiempo")].map((f) => f.textContent).join("|");
    return /\d [mhd]\b|\bayer\b/.test(r) && !/\bago\b|\byesterday\b|\brunning\b/.test(r) ? r : null;
  }, "el reloj repinta en español");
  ok(!!relojesEs, `el reloj repinta en español: ${relojesEs}`);
  let prefsIdioma = null;
  for (let i = 0; i < 30 && prefsIdioma !== "es"; i++) {
    try {
      prefsIdioma = JSON.parse(readFileSync(path.join(tmp, "hilos", "preferencias.json"), "utf8")).idioma;
    } catch {}
    if (prefsIdioma !== "es") await espera(100);
  }
  ok(prefsIdioma === "es", `preferencias.json guarda el idioma: ${prefsIdioma}`);

  // --- Tamaño de letra y fuentes (B14): Ajustes y Ctrl+= / Ctrl+- / Ctrl+0; al toque y a preferencias.json ---
  const letraDe = () => ({
    letra: document.documentElement.style.getPropertyValue("--letra"),
    rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
    texto: parseFloat(getComputedStyle(document.querySelector(".app")).fontSize),
    ancho: innerWidth,
    marcado: document.querySelector('.pn-letra [aria-checked="true"]')?.textContent,
  });
  const prefsCon = async (listo) => {
    let p = null;
    for (let i = 0; i < 30; i++) {
      try {
        p = JSON.parse(readFileSync(path.join(tmp, "hilos", "preferencias.json"), "utf8"));
      } catch {}
      if (p && listo(p)) break;
      await espera(100);
    }
    return p;
  };
  const cerca = (a, b) => Math.abs(a - b) < 0.01;
  const l13 = await en(letraDe);
  ok(l13.letra === "13" && l13.rem === 16 && l13.texto === 13 && l13.marcado === "13", `sin nada guardado, letra de 13 px: ${JSON.stringify(l13)}`);
  await tecla("=", CTRL);
  const l14 = await en(letraDe);
  ok(l14.letra === "14" && cerca(l14.texto, 14) && cerca(l14.rem, (16 * 14) / 13), `Ctrl+= agranda la letra a 14 px al toque: ${JSON.stringify(l14)}`);
  ok(l14.ancho === l13.ancho, "Ctrl+= no es el zoom de Chromium (la ventana mide lo mismo en px de CSS)");
  ok(l14.marcado === "14", "Ajustes marca el 14");
  ok((await prefsCon((p) => p.letra === 14))?.letra === 14, "preferencias.json guarda la letra de Ctrl+=");
  ok(await clic(".pn-letra button", "17"), "Ajustes: se elige 17");
  const l17 = await en(letraDe);
  ok(l17.letra === "17" && cerca(l17.texto, 17), `el botón de Ajustes la lleva a 17 px: ${JSON.stringify(l17)}`);
  await tecla("-", CTRL);
  ok((await en(letraDe)).letra === "16", "Ctrl+- la achica un paso (16)");
  for (let i = 0; i < 4; i++) await tecla("=", CTRL);
  ok((await en(letraDe)).letra === "18", "Ctrl+= no pasa de 18");
  ok((await prefsCon((p) => p.letra === 18))?.letra === 18, "preferencias.json guarda 18");
  // B24: el riel (marca arriba, uso por motor abajo) entra con la letra más grande, y también con la barra en su mínimo.
  // El uso es un solo botón que abre el detalle (`.vuelo`) con cuándo vuelve cada ventana.
  const cabecera = () => {
    // 2 px de margen: el borde del panel se los come al ancho fijo de `.uso-ancho` (14rem) y caen en su relleno.
    const entra = (e) => e.scrollWidth <= e.clientWidth + 2;
    // El detalle (`.vuelo`) sale a la derecha del riel a propósito (acople) y suma a su scrollWidth: del riel se mide lo que va
    // en su flujo (sus hijos menos el detalle), y el detalle tiene que entrar entero en la ventana.
    const rielEntra = (r) => {
      const caja = r.getBoundingClientRect();
      return [...r.querySelectorAll("*")].filter((e) => !e.closest(".vuelo") && !e.closest(".riel-proys")).every((e) => e.getBoundingClientRect().right <= caja.right + 2);
    };
    const cajas = [...document.querySelectorAll(".top, .cupos-riel, .uso-riel, .vuelo, .ps-medidor, .ps-m-nota")];
    const desbordaRiel = [...document.querySelectorAll(".riel")].filter((r) => !rielEntra(r)).map((e) => e.className);
    const vueloFuera = [...document.querySelectorAll(".vuelo")].filter((e) => e.getBoundingClientRect().right > innerWidth).map((e) => e.className);
    // El bloque es una fila de medidores (un botón `.med` por suscripción, con la ventana más usada); las dos ventanas de Claude están en el panel, abierto.
    const claude = [...document.querySelectorAll(".cupos-riel .med")].find((c) => c.querySelector(".med-nombre")?.textContent === "Claude");
    const cifras = [...document.querySelectorAll('.vuelo [data-proveedor="claude"] .ps-medidor')];
    return {
      usos: cifras.length,
      tira: claude?.querySelector(".med-n")?.textContent ?? "",
      logo: !!document.querySelector(".riel-logo svg"),
      botones: [...document.querySelectorAll(".cupos-riel button.med")].filter((c) => c.querySelector(".med-nombre")?.textContent === "Claude").length,
      desborda: [...desbordaRiel, ...vueloFuera, ...cajas.filter((e) => !entra(e)).map((e) => e.className)],
      texto: [...document.querySelectorAll(".ps-m-nota")].map((e) => e.textContent).join(" | "),
      niveles: cifras.map((e) => e.dataset.nivel ?? "ok").join(","),
    };
  };
  // El ancho del riel cambia con una transición (la letra, el divisor): se mide cuando terminó.
  const rielQuieto = () => hasta(() => !document.querySelector(".riel")?.getAnimations().length, "riel quieto");
  const teclaTirador = (key, n = 1) =>
    en((key, n) => {
      for (let i = 0; i < n; i++) document.querySelector(".acople-divisor").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    }, key, n);
  ok(await clic(".cupos-riel .med"), "el medidor de Claude abre el detalle de cupos");
  ok(await hasta(() => document.querySelectorAll(".vuelo .ps-m-nota").length >= 2, "detalle de cupos"), "el detalle trae las dos ventanas");
  await rielQuieto();
  let cab = await en(cabecera);
  ok(cab.logo && cab.usos === 2 && cab.botones === 1 && cab.tira === "93 %", `el riel trae la marca y Claude en un botón, con la ventana más usada, y el panel las dos: ${JSON.stringify(cab)}`);
  // La regla: verde con tilde si va bien, ámbar desde 80 %, rojo sólo sin cupo. Van en orden de ventana: 5 h primero, después la semanal. 74 % en 5 h va bien; 93 % en la semanal va en ámbar.
  ok(cab.niveles === "ok,ambar", `74 % en 5 h va bien y 93 % en la semana en ámbar: ${cab.niveles}`);
  ok(!cab.desborda.length && /^vuelve (hoy|mañana) \d\d:\d\d \| queda poco, vuelve (hoy|mañana) \d\d:\d\d$/.test(cab.texto), `a 18 px el uso entra entero: ${JSON.stringify(cab)}`);
  await teclaTirador("ArrowLeft", 40); // el divisor de la zona izquierda del acople (el `.tirador` es sólo del modo angosto)
  await espera(100);
  await rielQuieto();
  cab = await en(cabecera);
  ok(!cab.desborda.length && cab.usos === 2, `con la barra en su mínimo no desborda: ${JSON.stringify(cab)}`);
  // Sin cupo (100 %): rojo, con la palabra «sin cupo». Un statusline más nuevo gana (el ts más alto); el de 5 h sigue bien.
  {
    const ahora = Math.floor(Date.now() / 1000);
    const limite = (pct, reinicia) => ({ used_percentage: pct, resets_at: ahora + reinicia });
    writeFileSync(
      path.join(tmp, "pa", "statusline", "s-uso-agotado.json"),
      JSON.stringify({ version: 1, ts: ahora, rate_limits: { five_hour: limite(74, 4 * 3600), seven_day: limite(100, 23 * 3600 + 50 * 60) } }),
    );
    ok(await hasta(() => document.querySelectorAll('.cupos-riel .med .med-n[data-nivel="rojo"]').length === 1, "semana sin cupo"), "100 % sin cupo va en rojo");
    cab = await en(cabecera);
    ok(cab.niveles === "ok,rojo" && /sin cupo, vuelve (hoy|mañana) \d\d:\d\d$/.test(cab.texto), `sin cupo: rojo y con la palabra: ${cab.niveles} · ${cab.texto}`);
    ok(!cab.desborda.length, `sin cupo tampoco desborda con la barra en su mínimo: ${JSON.stringify(cab.desborda)}`);
  }
  await teclaTirador("ArrowRight", 40);
  await tecla("Escape");
  ok(await hasta(() => !document.querySelector(".vuelo"), "detalle cerrado"), "Esc cierra el detalle de cupos");
  await tecla("0", CTRL);
  const l0 = await en(letraDe);
  ok(l0.letra === "13" && l0.rem === 16, `Ctrl+0 vuelve al default: ${JSON.stringify(l0)}`);
  for (let i = 0; i < 4; i++) await tecla("-", CTRL);
  ok((await en(letraDe)).letra === "11", "Ctrl+- achica la letra y no baja de 11");
  await tecla("0", CTRL);
  ok((await en(letraDe)).letra === "13", "Ctrl+0 vuelve al default desde la más chica");
  const familias = () => ({
    sans: getComputedStyle(document.querySelector(".app")).fontFamily,
    mono: getComputedStyle(document.documentElement).getPropertyValue("--font-mono"),
    botones: ["ajustes.fuente", "ajustes.mono"].map((o) => document.querySelector(`[data-opc="${o}"] .pick > .pbtn`).innerText.trim()),
  });
  // Las fuentes viven en Ajustes > Apariencia > Letra: se entra como la persona (oculta, `innerText` junta los nombres reservados).
  ok(await clic('.aj-it[data-cat="apariencia"]'), "Ajustes > Apariencia");
  ok(await clic('.ap-pestanas button[data-pestana="letra"]'), "pestaña Letra");
  const f0 = await en(familias);
  ok(/^"?IBM Plex Sans"?,/.test(f0.sans) && /^"?IBM Plex Mono"?,/.test(f0.mono), `default: IBM Plex Sans e IBM Plex Mono: ${JSON.stringify(f0)}`);
  await en(() => document.querySelector('[data-opc="ajustes.fuente"] .pick > .pbtn')?.click());
  await hasta(() => !!document.querySelector('[role="option"]'), "menú de fuentes");
  const ops = await en(() => [...document.querySelectorAll('[role="option"] .on1 span[style]')].map((o) => [o.textContent, o.style.fontFamily.split(",")[0].replaceAll('"', "")]));
  ok(ops.length === 6 && ops.slice(0, 5).every(([nombre, fam]) => nombre === fam), `cada fuente del menú va escrita en ella misma: ${JSON.stringify(ops)}`);
  ok(await clic('[role="option"]', "Geist"), "se elige Geist");
  ok(await elegir('[data-opc="ajustes.mono"]', 0, "Geist Mono"), "código: se elige Geist Mono");
  const f1 = await en(familias);
  ok(/^"?Geist"?,/.test(f1.sans), `la interfaz pasa a Geist al toque: ${f1.sans}`);
  ok(/^"?Geist Mono"?,/.test(f1.mono), `lo mono pasa a Geist Mono al toque: ${f1.mono}`);
  ok(f1.botones.join("|") === "Geist|Geist Mono", `los selectores muestran lo elegido: ${f1.botones}`);
  ok(await en(() => document.fonts.load('13px "Geist"').then((f) => f.length > 0)), "Geist carga del paquete (sin red)");
  const pApar = await prefsCon((p) => p.fuente === "geist" && p.mono === "geist-mono");
  ok(pApar?.fuente === "geist" && pApar?.mono === "geist-mono" && pApar?.letra === 13, `preferencias.json guarda letra y fuentes: ${JSON.stringify(pApar)}`);
  ok(pApar?.idioma === "es", "guardar la letra y las fuentes no pisa el idioma");
  // De vuelta al default (Inter y JetBrains Mono): lo que sigue de la prueba corre con él.
  ok(await elegir('[data-opc="ajustes.fuente"]', 0, "Inter"), "vuelve Inter");
  ok(await elegir('[data-opc="ajustes.mono"]', 0, "JetBrains Mono"), "vuelve JetBrains Mono");
  ok((await prefsCon((p) => p.fuente === "inter" && p.mono === "jetbrains"))?.mono === "jetbrains", "preferencias.json vuelve al default");
  ok(await clic('.aj-it[data-cat="general"]'), "vuelta a Ajustes > General");
  // --- Mensajes tiernos (B17): prendidos por default; Ajustes los apaga al toque y a preferencias.json ---
  // B17 (CONVENCIONES.md, «Frase tierna»): el worker que corre lleva su frase en la fila, antes del tiempo y en una sola línea (28 px).
  // Sin buscar, el worker que corre vive en la isla de «Calientes» de su líder, que lo dice en palabras (sin frase tierna: es a propósito).
  // La fila de la lista, la que lleva la frase, sale buscando al líder (buscando no hay «Calientes»).
  await buscar("ana-prueba");
  ok(
    await hasta(() => {
      const f = document.querySelector(".arbol [data-fila] .tierno-fila");
      const fila = f?.closest("[data-fila]");
      const c = fila?.querySelector(".cuando");
      return !!f && !!c && f.textContent.trim() !== "" && !f.textContent.includes("*") && !!(f.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING) && fila.querySelector(".fila").getBoundingClientRect().height <= 30;
    }, "la fila de un worker que corre lleva su frase tierna"),
    "la fila de un worker que corre lleva su frase tierna, antes del tiempo y en una línea (B17)",
  );
  await buscar("");
  ok(await elegir('[data-opc="ajustes.tiernos"]', 0, "Apagados"), "se apagan los mensajes tiernos");
  let prefsTiernos;
  for (let i = 0; i < 30 && prefsTiernos !== false; i++) {
    try {
      prefsTiernos = JSON.parse(readFileSync(path.join(tmp, "hilos", "preferencias.json"), "utf8")).tiernos;
    } catch {}
    if (prefsTiernos !== false) await espera(100);
  }
  ok(prefsTiernos === false, `preferencias.json guarda tiernos: ${prefsTiernos}`);
  ok(await elegir('[data-opc="ajustes.tiernos"]', 0, "Prendidos"), "se vuelven a prender");
  ok((await prefsCon((p) => p.tiernos !== false))?.tiernos !== false, "preferencias.json los vuelve a prender");
  await tecla("Escape");
  ok(await hasta(() => !document.querySelector(".pn"), "sin panel"), "Esc cierra Ajustes");

  ok(
    await hasta(() => document.querySelector('[data-fila="20261003-100400-55555"] .cal-est')?.textContent === "Te necesita", "«Te necesita» en su fila"),
    "lo de la app que pregunta lleva su estado «Te necesita»",
  );

  // --- Ctrl+N abre un LÍDER (los workers los lanza él); Opus/high por default ---------
  await tecla("n", CTRL);
  ok(await hasta(() => document.querySelector(".migas .ruta b")?.textContent.includes("Nuevo líder"), "Nuevo líder"), "Ctrl+N abre un líder nuevo");
  ok(await en(() => !document.querySelector(".nueva-zona") && !document.querySelector(".combo")), "no hay Nueva tarea de worker ni elegir proyecto");
  const zonaLider = ".caja-zona .barra-c";
  ok(await hasta((z) => !!document.querySelector(`${z} .cm-boton .cm-n`) && !!document.querySelector(`${z} .cm-boton .cm-e`), "selectores", zonaLider), "la caja del líder dice modelo y esfuerzo");
  /** Un modelo del catálogo: el botón de la caja, «Todos los modelos» y la opción. */
  const elegirModelo = async (nombre) => {
    await espera(250); // el botón ignora el rebote de los 200 ms siguientes a cerrarse
    if (!(await clic(`${zonaLider} .cm-boton`)) || !(await hasta(() => !!document.querySelector(".cm-pop .cm-todos"), "menú"))) return false;
    await clic(".cm-pop .cm-todos");
    await hasta(() => !!document.querySelector('.cm-pop .cm-lista [role="option"]'), "catálogo");
    return (await clic('.cm-pop .cm-lista [role="option"]', nombre)) && (await hasta((n) => !document.querySelector(".cm-pop") && document.querySelector(".cm-boton .cm-n").textContent.includes(n), "modelo", nombre));
  };
  // Esfuerzo por modelo: Sonnet en medium, Opus vuelve a high, Sonnet vuelve a medium.
  const effortBtn = (z) => document.querySelector(`${z} .cm-e`).textContent;
  ok((await en(effortBtn, zonaLider)) === "high", "Opus arranca en high (default de la tabla)");
  ok(await elegirModelo("Sonnet"), "se elige Sonnet");
  // El menú abre con el foco en la perilla del esfuerzo, en el nivel puesto.
  await espera(250);
  await clic(`${zonaLider} .cm-boton`);
  ok(await hasta(() => document.activeElement?.matches('.cm-pop [role="slider"][aria-valuetext="high"]'), "menú con foco"), "el menú abre con el foco en la perilla, en high (el puesto)");
  ok(await en(() => [...document.querySelectorAll('.cm-pop [role="radio"][data-permiso]')].map((x) => x.dataset.permiso).sort().join() === "acceptEdits,bypassPermissions,default,plan"), "los cuatro permisos están a la vista en el primer nivel");
  await tecla("ArrowLeft");
  ok(await hasta((z) => document.querySelector('.cm-pop [role="slider"]')?.getAttribute("aria-valuetext") === "medium" && document.querySelector(`${z} .cm-e`).textContent === "medium", "esfuerzo medium", zonaLider), "la flecha baja a medium (Sonnet)");
  await clic(".cm-pop .cm-todos");
  ok(await hasta(() => !!document.querySelector(".cm-pop .cm-lista"), "catálogo"), "«Todos los modelos» abre el catálogo");
  await clic(".cm-pop .cm-volver");
  ok(await hasta(() => !document.querySelector(".cm-lista") && !!document.querySelector(".cm-perilla"), "vuelve"), "«Volver» lleva al menú");
  await clic('.cm-pop [data-permiso="plan"]');
  ok(await hasta(() => document.querySelector('.caja-zona [data-aviso="permiso"] b')?.textContent === "Modo plan", "plan"), "elegir Modo plan en el menú lo deja escrito arriba de la caja");
  await tecla("Escape");
  ok(await hasta(() => !document.querySelector(".cm-pop"), "menú cerrado"), "Esc cierra el menú");
  ok(await hasta(() => document.activeElement?.matches(".cm-boton"), "foco"), "y el foco vuelve al botón del modelo");
  await clic('.caja-zona [data-aviso="permiso"] .cm-vinc');
  ok(await hasta(() => !document.querySelector('.caja-zona [data-aviso="permiso"]'), "volver"), "«Volver a Sin preguntar» lo saca");
  ok(await elegirModelo("Opus"), "se vuelve a Opus");
  ok((await en(effortBtn, zonaLider)) === "high", "Opus vuelve con high");
  ok(await elegirModelo("Sonnet"), "otra vez Sonnet");
  ok((await en(effortBtn, zonaLider)) === "medium", "Sonnet recuerda medium");
  ok(await elegirModelo("Haiku"), "el selector ofrece Haiku (la app no prohíbe)");
  ok(await elegirModelo("Opus"), "Opus para lanzar");
  let prefs = null;
  for (let i = 0; i < 30 && prefs?.effort?.["claude-sonnet-5-6"] !== "medium"; i++) {
    try {
      prefs = JSON.parse(readFileSync(path.join(tmp, "hilos", "preferencias.json"), "utf8"));
    } catch {}
    if (prefs?.effort?.["claude-sonnet-5-6"] !== "medium") await espera(100);
  }
  ok(prefs?.effort?.["claude-sonnet-5-6"] === "medium", `preferencias.json guarda el esfuerzo por modelo: ${JSON.stringify(prefs)}`);
  ok(prefs?.idioma === "es", `guardar el esfuerzo no pisa el idioma: ${JSON.stringify(prefs)}`);
  ok(await clic(".pie button", "Ramas"), "con el pie se sale del líder nuevo");
  await tecla("Escape");
  ok(await hasta(() => !document.querySelector(".pn"), "sin panel"), "Esc cierra Ramas");

  // --- Worker de sólo lectura: sin caja; trabajando, Parar ----------------------------
  await clic('[data-fila="20261003-100300-44444"] .wbtn');
  ok(await hasta(() => !!document.querySelector(".caja-zona.solo-lectura .pie-worker"), "pie del worker"), "worker trabajando: pie de sólo lectura");
  ok(await en(() => !document.querySelector(".caja-zona textarea")), "el worker no tiene caja de texto");
  // B16: el anillo de contexto del worker, con el usage de `pa --hilo` (84.622 de 200.000).
  const anilloW = await hasta(() => document.querySelector(".caja-zona.solo-lectura .meta .ctx")?.dataset.pct, "anillo del worker");
  ok(anilloW === "42", `el worker muestra su anillo de contexto: ${anilloW} %`);
  ok(
    await hasta(() => document.querySelectorAll(".conv .yo, .conv .el").length > 0, "conversación"),
    "la conversación de pa --hilo se pinta",
  );
  ok(lineas().some((l) => l.endsWith(" --hilo 20261003-100300-44444 --json --tope 0 -n 50")), "pa --hilo <id> --json --tope 0 -n 50");
  let desde = acciones().length;
  ok(await clic(".pie-worker [data-parar]", "Parar"), "hay Parar, al medio del pie");
  let a = await nuevas(desde);
  ok(a.endsWith(" --parar 20261003-100300-44444"), `Parar → ${a.replace(/^\S+ /, "")}`);

  // --- Terminado: ni caja ni pie; con su botón de cerrar si no tiene líder ------------------
  await buscar("atlas");
  ok(await hasta(() => !!document.querySelector('[data-fila="20261003-100000-11111"]'), "11111 buscando"), "buscando su carpeta aparece el terminado 11111");
  await clic('[data-fila="20261003-100000-11111"] .wbtn');
  ok(await hasta(() => document.querySelector(".migas .ruta b")?.textContent.includes("Cerrar con rama"), "vista 11111"), "se abre el worker terminado");
  ok(
    // Espera (no mira una sola vez): la vista del worker terminado puede tardar un render en cambiar el pie.
    await hasta(() => !document.querySelector(".caja-zona textarea") && !document.querySelector(".pie-worker [data-parar]") && !!document.querySelector(".pie-worker[data-fin] .estado"), "pie de terminado"),
    "terminado: ni caja ni Parar; el pie dice cómo terminó",
  );

  // --- Te necesita sin líder: "Pasárselo a un líder" abre uno con la DECISION entera -----
  await clic('[data-fila="20261003-100400-55555"] .wbtn');
  ok(await hasta(() => !!document.querySelector(".pie-worker [data-pasar]"), "Pasárselo"), "Te necesita: hay Pasárselo a un líder");
  ok(await en(() => !document.querySelector(".caja-zona textarea:not(.tp-campo)")), "y no hay caja para responderle");
  ok(await clic(".pie-worker [data-pasar]"), "clic en Pasárselo");
  ok(
    await hasta(
      (xs) => xs.every((x) => document.querySelector(".caja-zona textarea")?.value.includes(x)),
      "pregunta de Pasárselo",
      ["- Id de la corrida: 20261003-100400-55555", "DECISION que me dejó:", "Explicame en criollo qué necesita de mí y seguilo vos."],
    ),
    "abre Nuevo líder con la caja llena (id, DECISION, pedido)",
  );
  ok(await en(() => document.querySelector(".migas .ruta b")?.textContent.includes("Nuevo líder")), "es un líder nuevo");
  ok(lineas().some((l) => l.endsWith(" --hilo 20261003-100400-55555 --json --tope 0 -n 6")), "el main leyó el final entero con pa --hilo -n 6");

  // --- Integrar / Archivar: sólo lo que no cuelga de un líder; con rama integra -----------------------
  await buscar("ana-prueba");
  ok(await hasta(cuelgan, "desplegados", TERMINADOS), "buscando al líder aparecen sus terminados");
  for (const id of TERMINADOS)
    ok(await en((id) => !document.querySelector(`[data-fila="${id}"] [data-cerrar]`), id), `${id.slice(-5)} (de un líder) no tiene Integrar ni Archivar propio`);
  await buscar("atlas");
  ok(await hasta(() => !!document.querySelector('[data-fila="20261003-100000-11111"]'), "11111 buscando"), "buscando su carpeta vuelve 11111");
  desde = acciones().length;
  ok(await clic('[data-fila="20261003-100000-11111"] [data-cerrar="integrar"]', "Integrar"), "11111 (con rama) tiene Integrar");
  a = await nuevas(desde);
  ok(a.endsWith(" Atlas\\ Web --integrar 20261003-100000-11111 --tests"), `Integrar 11111 → ${a.replace(/^\S+ /, "")}`);

  // --- Lo que murió no se integra a ciegas: sin commits, Quitar descarta; con commits, Integrar o Quitar --
  // (cauce no está en el registry: sin `tests`, Integrar va sin --tests)
  await buscar("cauce");
  ok(await hasta(() => !!document.querySelector('[data-fila="20261003-100600-88888"]') && !!document.querySelector('[data-fila="20261003-100700-99999"]'), "cauce buscando"), "buscando su carpeta aparecen 88888 y 99999");
  ok(await en(() => !document.querySelector('[data-fila="20261003-100600-88888"] [data-cerrar]')), "88888 (murió) no tiene Integrar ni Archivar");
  desde = acciones().length;
  ok(await clic('[data-fila="20261003-100600-88888"] [data-quitar]', "Quitar"), "88888 (sin commits) tiene Quitar");
  a = await nuevas(desde);
  ok(a.endsWith(" --descartar 20261003-100600-88888"), `Quitar 88888 → ${a.replace(/^\S+ /, "")}`);
  ok(await en(() => !!document.querySelector('[data-fila="20261003-100700-99999"] [data-integrar]')), "99999 (con commits) tiene Integrar");
  ok(await clic('[data-fila="20261003-100700-99999"] [data-quitar]', "Quitar"), "99999 tiene Quitar");
  ok(await hasta(() => document.querySelector('[data-fila="20261003-100700-99999"] [data-quitar]')?.textContent.includes("¿Quitar?"), "confirmación"), "con commits, Quitar pide un segundo clic");
  ok(!acciones().slice(desde + 1).some((l) => l.includes("99999")), "el primer clic de Quitar no llama a pa");
  desde = acciones().length;
  ok(await clic('[data-fila="20261003-100700-99999"] [data-integrar]', "Integrar"), "Integrar 99999");
  a = await nuevas(desde);
  ok(a.endsWith(" cauce --integrar 20261003-100700-99999"), `Integrar sin tests en el registry → ${a.replace(/^\S+ /, "")}`);

  // --- Ramas: Integrar también le pasa a pa el nombre del registry, no la carpeta ------
  await buscar("");
  ok(await clic(".pie button", "Ramas"), "el pie abre Ramas");
  const filaRama = '.pn-rama:has(.pn-tarea[data-id="20261003-100400-55555"])';
  ok(await hasta((s) => !!document.querySelector(s), "fila de la rama", filaRama), "Ramas lista la rama de atlas");
  desde = acciones().length;
  ok(await clic(`${filaRama} .pn-acc .mini`, "Integrar"), "la rama tiene Integrar");
  a = await nuevas(desde);
  ok(a.endsWith(" Atlas\\ Web --integrar 20261003-100400-55555 --tests"), `Integrar desde Ramas → ${a.replace(/^\S+ /, "")}`);
  await tecla("Escape");
  ok(await hasta(() => !document.querySelector(".pn"), "sin panel"), "Esc cierra Ramas");

  // --- Nuevo líder (claude falso: contesta "eco: …") ------------------------------------
  // La carpeta personal aparece con el primer líder que viva ahí. En orden fijo va primera (prueba-orden).
  const usuario = os.userInfo().username;
  ok(await en((u) => ![...document.querySelectorAll(".proy")].some((p) => p.getAttribute("aria-label") === u) && !document.querySelector(".lista-plana .lp-fila[data-proyecto='general']"), usuario), "sin líderes en el home, no hay chats de su carpeta");
  await tecla("N", CTRL | SHIFT);
  ok(await hasta(() => document.querySelector(".migas .ruta b")?.textContent.includes("Nuevo líder"), "chat nuevo"), "Ctrl+Shift+N también abre un líder nuevo");
  // Lo que pasa por los avisos (el de reintento se va apenas llega la respuesta).
  await en(() => {
    window.__avisos = [];
    new MutationObserver((ms) => {
      for (const m of ms)
        for (const n of m.addedNodes)
          if (n instanceof Element) for (const a of [n, ...n.querySelectorAll(".aviso")]) if (a.matches(".aviso")) window.__avisos.push(a.textContent);
    }).observe(document.body, { childList: true, subtree: true });
  });
  const mandar = async (t) => {
    await escribir(".caja-zona textarea", t);
    return clic('.caja-zona button[aria-label="Mandar"]');
  };
  // Libre: la caja no espera el envío y no hay Parar (mientras responde se puede escribir, no mandar).
  const libre = () =>
    hasta(() => !!document.querySelector(".caja-zona textarea:not([readonly])") && !document.querySelector(".caja-zona .caja-parar"), "libre");
  const chip = () => en(() => document.querySelector('.caja-zona [data-aviso="permiso"] b')?.textContent ?? "");
  ok((await chip()) === "", `un líder nuevo arranca en «Sin preguntar», sin aviso arriba: ${await chip()}`);
  // La carpeta arranca en "Auto" aunque la barra venga mirando un proyecto (carpeta-nueva.ts): atlas ya se miró más arriba.
  const carpetaCaja = () => en(() => document.querySelector(".caja-zona .caja-carpeta")?.textContent ?? "");
  ok(/la carpeta que corresponda/.test(await carpetaCaja()), `la carpeta de un líder nuevo arranca en Auto: ${await carpetaCaja()}`);
  // Elegir una carpeta a mano manda: el selector la cambia a atlas (el retirado de más abajo del registry no se ofrece) y Auto ya no la pisa.
  await en(() => document.querySelector(".caja-zona .caja-carpeta .pick > .pbtn")?.click());
  await hasta(() => !!document.querySelector('[role="option"]'), "carpetas");
  ok(!(await en(() => [...document.querySelectorAll('[role="option"]')].some((o) => o.textContent.includes("viejo")))), "un proyecto retirado no se ofrece en el selector de carpeta");
  ok(await clic('[role="option"]', "Atlas Web"), "se elige la carpeta de atlas");
  ok(await hasta(() => /Atlas/.test(document.querySelector(".caja-zona .caja-carpeta")?.textContent ?? ""), "carpeta atlas"), "la carpeta elegida a mano queda en el selector");
  // B13: Enter manda (Shift+Enter no).
  await escribir(".caja-zona textarea", "usá una herramienta");
  await tecla("Enter", SHIFT);
  await espera(200);
  ok(await en(() => document.querySelector(".migas .ruta b")?.textContent.includes("Nuevo líder")), "Shift+Enter no manda");
  await tecla("Enter");
  const eco = (t) => [...document.querySelectorAll(".conv .el")].some((e) => e.textContent.includes(`eco: ${t}`));
  ok(await hasta(eco, "eco", "usá una herramienta"), "la respuesta llega por el stream");
  // La herramienta va colapsada en "Trabajó …", como en la vista de hilo: una línea por llamada (B19).
  ok(await hasta(() => {
    const b = document.querySelector(".conv .trabajo [data-linea-pasos]");
    if (!b) return false;
    if (b.getAttribute("aria-expanded") !== "true") b.click();
    return true;
  }, "pasos del líder"), "se despliega el trabajo del líder");
  ok(
    await hasta(() => {
      document.querySelector(".conv .trabajo .hp-b[aria-expanded=false]")?.click();
      const l = document.querySelector(".conv .trabajo .ll");
      return l?.querySelector(".ll-n")?.textContent === "Bash" && l.querySelector(".ll-r")?.textContent === "ls -la ~";
    }, "Bash"),
    "la herramienta, en su línea",
  );
  // Abierta de entrada (B26: el Bash se abre solo): el comando entero y el final de lo que devolvió (el tool_result del stream).
  ok(
    await hasta(
      () => document.querySelector(".conv .ll-cmd")?.textContent.includes("ls -la ~") && document.querySelector(".conv .ll-res")?.textContent === "ok",
      "comando y resultado",
    ),
    "la llamada abierta: comando y resultado",
  );
  ok(await libre(), "al terminar la caja vuelve");
  ok(await mandar("otra cosa"), "Mandar 2");
  ok(await hasta(eco, "eco 2", "otra cosa"), "el segundo mensaje va al mismo proceso");
  const delLog = () => readFileSync(logClaude, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  // `claude auth status` (cuentas de los cupos) y la medición de cuándo compacta (`electron/compacta-real.ts`, sin mensajes) los corre
  // la app sola: no son el arranque de un líder.
  const arranques = () => delLog().filter((l) => l.args && l.args[0] !== "auth" && !l.args.includes("trama-compacta"));
  const controles = () => delLog().filter((l) => l.control);
  let arr = arranques();
  ok(arr.length === 1, `un solo arranque (${arr.length})`);
  const [c] = arr;
  const ar = c?.args ?? [];
  ok(
    ["-p", "--dangerously-skip-permissions", "--verbose", "--include-partial-messages"].every((f) => ar.includes(f)) &&
      ar[ar.indexOf("--model") + 1] === "claude-opus-5-6" &&
      ar[ar.indexOf("--effort") + 1] === "high" &&
      /^trama-[0-9a-f]{4}$/.test(ar[ar.indexOf("--name") + 1]),
    `argv del líder: ${ar.join(" ")}`,
  );
  // Lo elegido a mano manda: el líder corre en atlas aunque el mensaje no lo nombre.
  ok(c?.cwd === path.join(tmp, "proy", "atlas"), `el líder corre en la carpeta elegida a mano (${c?.cwd})`);
  ok(!c?.env.some((k) => /^(CLAUDE|ANTHROPIC_)/.test(k)), "sin variables CLAUDE*/ANTHROPIC_*");
  const sid = ar[ar.indexOf("--session-id") + 1];
  // El claude de verdad deja el transcript de la sesión en ~/.claude/projects/<carpeta>/<sid>.jsonl; el falso no. Sin él, Retomar
  // (que relanza ya al líder, ocioso) arrancaría de cero con `--session-id` en vez de retomar con `--resume`.
  {
    const dir = path.join(process.env.HOME, ".claude", "projects", c.cwd.replace(/[^A-Za-z0-9]/g, "-"));
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${sid}.jsonl`), "");
  }
  const guardados = JSON.parse(readFileSync(path.join(tmp, "hilos", "lideres.json"), "utf8"));
  ok(JSON.stringify(guardados).includes(sid), "lideres.json lo guarda");

  // --- El líder que se está viendo queda a la vista: su carpeta se abre sola al cambiar de carpeta ---
  const marcado = (s) => !!document.querySelector(`[data-lider="${s}"][aria-current="true"]`);
  const enCarpeta = (s, c) => {
    const filas = document.querySelectorAll(`[data-lider="${s}"]`);
    return filas.length === 1 && filas[0].closest(".lp-fila")?.dataset.proyecto === c;
  };
  // En cada vuelta se hace el paso que toque (abrir el menú, «Mover», el destino), buscando y tocando de una: la barra puede
  // repintar la fila y cerrar el menú en el medio (pasaba de a ratos, también en CI).
  const moverA = (clave) =>
    hasta(
      (s, c) => {
        const item = (a) => document.querySelector(`[role="menu"] [data-accion="${a}"]`);
        const destino = item(c);
        if (destino) return destino.click(), true;
        const mover = item("mover");
        if (mover) return mover.click(), false;
        const fila = document.querySelector(`[data-lider="${s}"]`);
        const r = fila?.getBoundingClientRect();
        fila?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 5 }));
        return false;
      },
      "mover el líder",
      sid,
      clave,
    );
  ok(await hasta(marcado, "líder marcado", sid), "el líder abierto está marcado en la barra");
  // Nació en la carpeta de atlas: en la barra queda en atlas (el líder real no salta al home al reemplazar al fantasma).
  ok(await hasta((s, c) => document.querySelector(`[data-lider="${s}"]`)?.closest(".lp-fila")?.dataset.proyecto === c, "líder en atlas", sid, "atlas"), "el líder que nace en un proyecto se queda en ese proyecto (la isla «Anteriores» dice cuál)");
  const casa = "atlas";
  ok(await moverA("a:general"), "se mueve el primer líder a la carpeta personal");
  ok(await hasta((u, s) => document.querySelector(`[data-lider="${s}"]`)?.closest(".lp-fila")?.closest(".gl-proy")?.querySelector(".gl-nom")?.textContent === u, "carpeta personal", usuario, sid), "el chat queda en la carpeta personal, con el nombre del usuario");
  ok(await moverA("a:atlas") && await hasta(enCarpeta, "de vuelta en atlas", sid, casa), "el líder vuelve a atlas");
  ok(await moverA("a:cauce") && await hasta(enCarpeta, "en cauce", sid, "cauce"), "el líder se mueve a cauce y la isla lo muestra con ese proyecto");
  ok(await moverA(`a:${casa}`) && await hasta(enCarpeta, "de vuelta", sid, casa), "el líder vuelve a su proyecto");
  await hasta(marcado, "líder otra vez a la vista", sid);
  ok(await en(marcado, sid), "y sigue marcado en la barra");

  // --- El anillo de contexto (B16): el usage del stream contra el umbral del relevo (plan max) ---
  const anillo = () => {
    const b = document.querySelector(".migas .ctx");
    return b ? { pct: Number(b.dataset.pct), nivel: b.dataset.nivel, dice: b.getAttribute("aria-label"), abierto: b.getAttribute("aria-expanded") } : null;
  };
  const an = await hasta(() => {
    const b = document.querySelector(".migas .ctx");
    return Number(b?.dataset.pct) > 0 ? b.dataset.pct : null;
  }, "anillo con algo");
  const a1 = await en(anillo);
  ok(a1 && a1.pct >= 30 && a1.pct <= 40 && a1.nivel === "normal", `el anillo se llena con el usage del turno (${an} % de 200.000): ${JSON.stringify(a1)}`);
  ok(a1?.dice === `${a1?.pct}% del contexto`, `y lo dice: ${a1?.dice}`);
  ok(await clic(".migas .ctx"), "clic en el anillo");
  const det = await hasta(() => document.querySelector(".ctx-det")?.textContent, "detalle del anillo");
  ok(
    !!det &&
      det.includes("Contexto") &&
      /Usado\d+(\.\d{3})* \/ 200\.000/.test(det) &&
      det.includes("Para que compacte solo") &&
      det.includes("Ventana de Opus") &&
      det.includes("1.000.000") &&
      det.includes("Caché leída") &&
      det.includes("Compactaciones"),
    `el detalle dice lo usado contra el umbral, cuánto falta para que compacte solo, la ventana y el desglose: ${det}`,
  );
  await tecla("Escape");
  ok(await hasta(() => !document.querySelector(".ctx-det"), "detalle cerrado"), "Esc cierra el detalle");
  ok(await en(() => !!document.querySelector(".caja-zona textarea")), "y el chat sigue ahí (el Esc no llegó a la barra)");
  ok(await clic(".migas .ctx"), "se abre otra vez");
  ok(await hasta(() => !!document.querySelector(".ctx-det"), "detalle"), "abre");
  ok(await clic(".ctx-w .fondo"), "clic afuera");
  ok(await hasta(() => !document.querySelector(".ctx-det"), "detalle cerrado"), "clic afuera lo cierra");

  // --- Avisos en línea (gatillos del claude falso) -------------------------------------
  ok(await libre(), "libre para el reintento");
  ok(await mandar("probá el reintento"), "Mandar reintento");
  ok(await hasta(eco, "eco reintento", "probá el reintento"), "después del reintento contesta igual");
  const vistos = () => window.__avisos;
  ok((await en(vistos)).some((t) => t.startsWith("API saturada: reintenta (1/10) en")), `aviso de reintento: ${JSON.stringify(await en(vistos))}`);
  ok(await hasta(() => !document.querySelector(".avisos"), "sin reintento"), "el reintento se va al llegar la respuesta");

  ok(await libre(), "libre para el límite");
  ok(await mandar("llegué al límite"), "Mandar límite");
  const enAvisos = () => [...document.querySelectorAll(".avisos .aviso")].map((a) => [a.textContent, a.dataset.tono]);
  ok(await hasta(() => document.querySelector(".avisos .aviso")?.textContent.includes("Límite de 5 horas"), "límite"), "aviso del tope de 5 h");
  ok(await libre(), "después del límite la caja vuelve");
  const lim = await en(enAvisos);
  ok(lim.length === 1 && lim[0][1] === "grave" && /llegaste al tope · se reinicia/.test(lim[0][0]), `una sola línea, en rojo: ${JSON.stringify(lim)}`);

  const avisoCupo = '.caja-zona .cq[data-cupo="sin"]';
  ok(await hasta((sel) => !!document.querySelector(sel), "tarjeta de cupo", avisoCupo), "el cupo agotado aparece arriba de la caja");
  ok(await en(() => !!document.querySelector(".cm-boton[data-agotada] .pbtn-cupo")), "el modelo de la caja lleva la marca de cupo agotado");
  const borradorCupo = "guardá este pedido hasta que pueda seguir";
  await escribir(".caja-zona textarea", borradorCupo);
  await tecla("Enter");
  const guardado = (t) => document.querySelector(".caja-zona textarea")?.value === t
    && !document.querySelector("[data-camino-cola], [data-fila-cola]") && !document.querySelector(".conv")?.textContent.includes(t);
  ok(await hasta(guardado, "borrador después de Enter", borradorCupo), "Enter conserva el borrador fuera de la cola y la conversación");
  await clic('.caja-zona button[aria-label="Mandar"]');
  ok(await en(guardado, borradorCupo), "el botón Mandar también conserva el borrador");
  await clic(".cq-prim");
  ok(await hasta(() => !!document.querySelector('.seg[role="dialog"]'), "selector para seguir"), "el botón principal abre el selector para seguir");
  await tecla("Escape");
  ok(await hasta(() => !document.querySelector(".seg"), "cerró el selector"), "se puede volver al borrador sin cambiar de modelo");

  // El servicio de prueba publica una ventana nueva para que los casos siguientes puedan seguir con el mismo chat.
  {
    const ahora = Math.floor(Date.now() / 1000);
    writeFileSync(path.join(tmp, "pa", "statusline", "s-uso-renovado.json"), JSON.stringify({ version: 1, ts: ahora, rate_limits: {
      five_hour: { used_percentage: 0, resets_at: ahora + 5 * 3600 },
      seven_day: { used_percentage: 0, resets_at: ahora + 7 * 86400 },
    } }));
  }
  ok(await hasta((sel) => !document.querySelector(sel), "se renovó el cupo", avisoCupo), "la caja vuelve a mandar al renovarse el cupo");
  ok(await mandar("morite"), "Mandar morite");
  ok(
    await hasta(() => document.querySelector(".avisos .aviso")?.textContent === "El proceso salió con código 1: Error: socket hang up", "salio"),
    `el proceso que se muere avisa con código y stderr: ${JSON.stringify(await en(enAvisos))}`,
  );
  // Lo mataron: Murió, sin caja; Retomar lo pasa a la app y recién ahí hay caja (no es "dormido").
  ok(await hasta(() => document.querySelector(".lider-linea .c-fallo")?.textContent === "Murió", "Murió"), "el líder queda Murió");
  ok(await en(() => !document.querySelector(".caja-zona textarea") && !!document.querySelector('.caja[data-caido="murio"] [data-retomar-lider]')), "sin caja: Retomar");
  ok(await clic('.caja[data-caido="murio"] [data-retomar-lider]'), "clic en Retomar");
  ok(await libre(), "y se le puede escribir");
  ok(await mandar("volvé"), "Mandar después de morir");
  ok(await hasta(eco, "eco resume", "volvé"), "escribirle lo retoma");
  arr = arranques();
  const r2 = arr[1]?.args ?? [];
  ok(arr.length === 2 && r2[r2.indexOf("--resume") + 1] === sid && !r2.includes("--name"), `retoma con --resume: ${r2.join(" ")}`);

  // --- La cola: mientras responde, Enter encola; sale sola, de a uno, al terminar el turno ----
  ok(await libre(), "libre para la cola");
  ok(await mandar("despacio, pensalo"), "Mandar algo lento");
  ok(await hasta(() => !!document.querySelector(".caja-zona .caja-parar"), "Parar"), "respondiendo: hay Parar");
  ok(await en(() => !document.querySelector('.caja-zona button[aria-label="Mandar"]')), "sin nada escrito, Parar ocupa el lugar de Mandar");
  await escribir(".caja-zona textarea", "primero en cola");
  ok(await hasta(() => !!document.querySelector('.caja-zona button[aria-label="Mandar"]:not(:disabled)') && !!document.querySelector(".caja-zona .caja-parar:not(:disabled)"), "Mandar y Parar"), "con texto, Mandar vuelve y Parar queda al lado");
  await tecla("Enter");
  ok(await mandar("segundo en cola"), "Mandar mientras responde");
  await escribir(".caja-zona textarea", "tercero en cola");
  await tecla("Enter");
  const enCola = () => [...document.querySelectorAll("[data-bandeja] [data-fila-cola]")].map((e) => e.textContent);
  const c1 = await en(enCola);
  ok(c1.length === 3 && ["primero", "segundo", "tercero"].every((t, i) => c1[i].includes(`${t} en cola`)), `los tres quedan en cola, en orden: ${JSON.stringify(c1)}`);
  ok(await en(() => document.querySelector(".caja-zona textarea").value === ""), "y la caja queda vacía");
  const sacar = () => {
    const b = [...document.querySelectorAll("[data-bandeja] [data-fila-cola]")].find((e) => e.textContent.includes("segundo"))?.querySelector("[data-borrar-cola]");
    b?.click();
    return !!b;
  };
  ok(await en(sacar), "sacar uno de la cola");
  ok(await hasta(() => [...document.querySelectorAll("[data-bandeja] [data-fila-cola]")].length === 2, "quedan dos"), "quedan dos");
  // Editar en su lugar: mientras el editor está abierto no sale, y lo que sale es lo editado.
  ok(await en((t) => { const b = [...document.querySelectorAll("[data-bandeja] [data-fila-cola]")].find((e) => e.textContent.includes(t))?.querySelector("[data-editar-cola]"); b?.click(); return !!b; }, "tercero en cola"), "editar uno de la cola");
  ok(await hasta(() => !!document.querySelector("[data-bandeja] .band-campo"), "editor de la cola"), "se edita en su lugar");
  await escribir("[data-bandeja] .band-campo", "tercero en cola, editado");
  await tecla("Enter");
  ok(await hasta((t) => [...document.querySelectorAll("[data-bandeja] [data-fila-cola]")].some((e) => e.textContent.includes(t)) && !document.querySelector("[data-bandeja] .band-campo"), "editado", "tercero en cola, editado"), "queda editado en la bandeja");
  ok(await hasta(eco, "eco lento", "despacio, pensalo"), "contesta lo lento");
  // Lo que quedó en la cola sale JUNTO, en un solo mensaje (juntar, electron/cola.ts), no uno por turno.
  const ecoJunto = () => [...document.querySelectorAll(".conv .el")].some((e) => /Mensaje 1 de 2:\s*primero en cola[\s\S]*Mensaje 2 de 2:\s*tercero en cola/.test(e.textContent));
  ok(await hasta(ecoJunto, "eco junto"), "al terminar sale lo de la cola junto, en un solo mensaje");
  const yoN = (t) => [...document.querySelectorAll(".conv .yo")].filter((e) => e.textContent.includes(t)).length;
  // Antes de SOLTAR_MS (el falso no escribe transcript: después la tanda se suelta y no queda nada).
  const yos = await en(() => [...document.querySelectorAll(".conv .yo")].map((e) => e.textContent).slice(-6));
  ok((await en(yoN, "primero en cola")) === 1 && (await en(yoN, "tercero en cola")) === 1, `cada mensaje de la cola se ve una vez: ${JSON.stringify(yos)}`);
  ok(await libre(), "libre después de la cola");
  ok(await hasta(() => !document.querySelector("[data-bandeja]"), "cola vacía"), "la cola queda vacía");
  ok(!(await en(eco, "segundo en cola")), "lo que se sacó no sale");
  ok(arranques().length === 2, "todo por el mismo proceso");

  // --- B13: modos, comandos con "/", plan y permisos -----------------------------------
  const modoGuardado = () => JSON.parse(readFileSync(path.join(tmp, "hilos", "lideres.json"), "utf8")).lideres.find((l) => l.sid === sid)?.modo;
  const guardadoEs = async (m) => {
    for (let i = 0; i < 50 && modoGuardado() !== m; i++) await espera(100);
    return modoGuardado() === m;
  };
  ok(await libre(), "libre para los modos");
  await en(() => document.querySelector(".caja-zona textarea").focus());
  await tecla("Tab", SHIFT);
  ok(await hasta(() => document.querySelector('.caja-zona [data-aviso="permiso"] b')?.textContent === "Preguntar todo", "default"), "Shift+Tab: bypass → default");
  ok(await guardadoEs("default"), `set_permission_mode llega al claude y vuelve por el stream (lideres.json: ${modoGuardado()})`);
  await tecla("Tab", SHIFT);
  ok(await hasta(() => document.querySelector('.caja-zona [data-aviso="permiso"] b')?.textContent === "Aceptar ediciones", "accept"), "Shift+Tab: default → accept edits");
  await escribir(".caja-zona textarea", "/");
  ok(await hasta(() => document.querySelectorAll(".menu-cmd .cmd").length > 8, "menú"), "'/' abre el menú de comandos");
  const filas = await en(() => [...document.querySelectorAll(".menu-cmd .cmd-n")].map((e) => e.textContent));
  ok(filas[0] === "/plan" && filas.includes("/review") && filas.includes("/falso-skill") && !filas.includes("/doctor"), `con los de la sesión, sin los de terminal: ${filas.join(" ")}`);
  // B23: End va a la última fila y el menú la trae a la vista; la flecha abajo da la vuelta a la primera.
  const visible = () => {
    const m = document.querySelector(".menu-cmd").getBoundingClientRect();
    const f = document.querySelector('.menu-cmd [aria-selected="true"]').getBoundingClientRect();
    return f.top >= m.top - 1 && f.bottom <= m.bottom + 1;
  };
  await tecla("End");
  ok(await hasta(() => document.querySelector(".menu-cmd").lastElementChild.getAttribute("aria-selected") === "true", "End"), "End elige la última fila");
  ok(await hasta(visible, "a la vista"), "y la deja a la vista");
  await tecla("ArrowDown");
  ok(await hasta(() => document.querySelector(".menu-cmd").firstElementChild.getAttribute("aria-selected") === "true", "vuelta"), "abajo desde la última vuelve a la primera");
  ok(await hasta(visible, "a la vista"), "a la vista también");
  await tecla("Escape");
  ok(await hasta(() => !document.querySelector(".menu-cmd"), "sin menú"), "Esc cierra el menú");
  // B23: /output-style abre su segundo nivel (lo que listó el CLI, el actual marcado) y se aplica en vivo.
  await escribir(".caja-zona textarea", "/output-style ");
  ok(await hasta(() => [...document.querySelectorAll(".menu-cmd .cmd")].some((e) => e.textContent.includes("Concise")), "estilos"), "/output-style lista los estilos del CLI");
  ok(await en(() => document.querySelector('.menu-cmd [aria-current="true"]')?.textContent.includes("default")), "con el actual marcado");
  await escribir(".caja-zona textarea", "/output-style con");
  await tecla("Enter");
  ok(await hasta(() => !!document.querySelector(".caja-nota"), "nota"), "elegido: una nota en la caja");
  const estiloLlego = () => delLog().some((l) => l.control === "update_settings" && l.settings?.outputStyle === "Concise" && l.source === "localSettings");
  for (let i = 0; i < 50 && !estiloLlego(); i++) await espera(100);
  ok(estiloLlego(), "update_settings localSettings llega al claude");
  const estiloGuardado = () => {
    try {
      return JSON.parse(readFileSync(path.join(tmp, "hilos", "comandos.json"), "utf8")).estilos?.actual;
    } catch {
      return null;
    }
  };
  for (let i = 0; i < 30 && estiloGuardado() !== "Concise"; i++) await espera(100);
  ok(estiloGuardado() === "Concise", `comandos.json recuerda el estilo puesto: ${estiloGuardado()}`);
  ok(await en(() => document.querySelector(".caja-zona textarea").value === ""), "y no se manda como texto");
  await escribir(".caja-zona textarea", "/pla");
  await tecla("ArrowDown");
  await tecla("ArrowUp");
  await tecla("Enter");
  ok(await hasta(() => document.querySelector('.caja-zona [data-aviso="permiso"] b')?.textContent === "Modo plan", "plan"), "/pla + Enter elige /plan");
  ok(await en(() => document.querySelector(".caja-zona textarea").value === ""), "y no se manda como texto");
  ok(await guardadoEs("plan"), "el líder queda en plan");

  ok(await mandar("armá el settle en lote"), "Mandar en plan mode");
  ok(await hasta(() => document.querySelector(".pide[data-plan] h4")?.textContent === "Plan falso", "plan"), "ExitPlanMode: el plan, con su título");
  ok(await clic(".pide button", "Seguir planeando"), "Seguir planeando");
  ok(await hasta(() => !!document.querySelector(".pide-nota textarea"), "nota"), "abre el campo para decir qué cambiar");
  await escribir(".pide-nota textarea", "agregá un test");
  await tecla("Enter");
  const dijo = (t) => [...document.querySelectorAll(".conv .el")].some((e) => e.textContent.includes(t));
  ok(await hasta(dijo, "sigo planeando", "sigo planeando: agregá un test"), "Enter en la nota la manda: el líder sigue planeando");
  ok((await chip()) === "Modo plan", "sigue en plan");
  ok(await libre(), "libre después de seguir planeando");
  ok(await mandar("con el test"), "Mandar otra vez en plan");
  ok(await hasta(() => !!document.querySelector(".pide[data-plan]"), "plan 2"), "otro plan");
  ok(await clic(".pide button", "Aprobar"), "Aprobar");
  ok(await hasta(dijo, "aprobado", "plan aprobado: con el test"), "aprobado: sigue y lo hace");
  ok(await hasta(() => !document.querySelector('.caja-zona [data-aviso="permiso"]'), "bypass"), "aprobar vuelve a bypass");
  // Programar: sin texto, desde el menú del modelo; escribiendo, el reloj de la barra.
  ok(await en(() => !document.querySelector(".caja-zona .pr-boton")), "sin nada escrito el reloj no está");
  await clic(".caja-zona .cm-boton");
  await hasta(() => !!document.querySelector(".cm-pop .cm-prog"), "menú");
  await clic(".cm-pop .cm-prog");
  ok(await hasta(() => !document.querySelector(".cm-pop") && !!document.querySelector(".pr-globo"), "programar"), "«Programar o posponer…» del menú abre el globo");
  await tecla("Escape");
  ok(await hasta(() => !document.querySelector(".pr-globo"), "globo cerrado"), "Esc lo cierra");
  await escribir(".caja-zona textarea", "para después");
  ok(await hasta(() => !!document.querySelector(".caja-zona .pr-boton"), "reloj"), "con texto aparece el reloj");
  await escribir(".caja-zona textarea", "");
  ok(await guardadoEs("bypassPermissions"), "y el líder queda en bypass");

  ok(await libre(), "libre para /model");
  await escribir(".caja-zona textarea", "/default");
  await tecla("Enter");
  ok(await guardadoEs("default"), "/default");
  await escribir(".caja-zona textarea", "/model sonnet");
  await tecla("Enter");
  ok(await hasta(() => document.querySelector(".caja-zona .cm-boton .cm-n")?.textContent.includes("Sonnet"), "Sonnet"), "/model sonnet cambia el selector");
  await escribir(".caja-zona textarea", "/effort low");
  await tecla("Enter");
  ok(await hasta(() => document.querySelector(".caja-zona .cm-boton .cm-e")?.textContent === "low", "low"), "/effort low cambia el esfuerzo");
  await escribir(".caja-zona textarea", "/model zzz-raro");
  await tecla("Enter");
  ok(await hasta(() => document.querySelector(".caja-error")?.textContent.includes("zzz-raro"), "error"), "/model con algo raro: error en línea");
  ok(await mandar("usá la herramienta"), "Mandar con otro modelo, en default");
  ok(await hasta(() => document.querySelector(".pide-t")?.textContent.includes("Bash"), "permiso"), "en default, el Bash pide permiso");
  arr = arranques();
  const ctl = controles();
  ok(
    arr.length === 2 &&
      ctl.some((c) => c.control === "set_model" && c.model === "claude-sonnet-5-6") &&
      ctl.some((c) => c.control === "apply_flag_settings" && c.settings?.effortLevel === "low"),
    `otro modelo y esfuerzo van en vivo (set_model, apply_flag_settings), sin relanzar: ${arr.length} arranques, ${JSON.stringify(ctl)}`,
  );
  ok(await clic(".pide button", "Permitir"), "Permitir");
  ok(await hasta(dijo, "eco permitido", "eco: usá la herramienta"), "permitido: lo hace");

  ok(await libre(), "libre para /clear");
  await escribir(".caja-zona textarea", "/clear");
  await tecla("Enter");
  ok(await hasta(() => document.querySelector(".migas .ruta b")?.textContent.includes("Nuevo líder"), "nuevo"), "/clear abre un líder nuevo, limpio");

  // --- Archivar el líder de la app: quieto y sin workers, lo cierra y lo saca ------------
  ok(await libre(), "quieto");
  // /clear deja al líder sin seleccionar: frío, vive adentro de su carpeta.
  await desplegar();
  ok(await hasta((s) => !!document.querySelector(`.lp-chat:has([data-lider="${s}"]) [data-settle-lider]`), "Archivar del líder", sid), "el líder quieto tiene Archivar");
  ok(
    await en(() => !document.querySelector('.lp-chat:has([data-lider="s-falso-lider"]) :is([data-settle-lider], [data-cerrar-lider])')),
    "el de terminal con un worker trabajando no tiene Archivar ni Cerrar",
  );
  const sigue = () => JSON.stringify(JSON.parse(readFileSync(path.join(tmp, "hilos", "lideres.json"), "utf8"))).includes(sid);
  await en((s) => document.querySelector(`.lp-chat:has([data-lider="${s}"]) [data-settle-lider]`).click(), sid);
  ok(await hasta((s) => !!document.querySelector(`.lp-chat:has([data-lider="${s}"]) .settle-conf`), "confirmación", sid), "Archivar un líder de la app pide un segundo clic");
  await espera(300);
  ok(sigue(), "con un solo clic el líder sigue en lideres.json");
  await en((s) => document.querySelector(`.lp-chat:has([data-lider="${s}"]) [data-settle-lider]`).click(), sid);
  const fuera = () => !JSON.stringify(JSON.parse(readFileSync(path.join(tmp, "hilos", "lideres.json"), "utf8"))).includes(sid);
  for (let i = 0; i < 50 && !fuera(); i++) await espera(100);
  ok(fuera(), "Archivar lo saca de lideres.json");
  ok(readFileSync(path.join(tmp, "hilos", "trama.log"), "utf8").includes(`archivar: `) && readFileSync(path.join(tmp, "hilos", "trama.log"), "utf8").includes(`(${sid})`), "y deja su rastro en trama.log");
  ok(await hasta((s) => !document.querySelector(`[data-lider="${s}"]`), "fuera de la barra", sid), "y de la barra");

  // --- Ramas (B22): integrar solo lo seguro, el analista y Retomar -----------------------
  ok(await clic(".pie button", "Ramas"), "Ramas para lo de B22");
  ok(await hasta(() => document.querySelector(".pn-llave")?.getAttribute("aria-pressed") === "true", "llave"), "Integrar solo lo seguro arranca prendido");
  // Aparecen 12121, 13131 y 14141 (atlas, listas con DECISION: nada): un evento hace releer.
  // Sus ramas existen de verdad y no traen nada sensible: si no se puede mirar qué cambia una rama, no entra sola (cli/pa/sensible.ts).
  {
    const repo = path.join(tmp, "proy", "atlas");
    const git = (...args) => execFileSync("git", ["-c", "user.name=Prueba", "-c", "user.email=prueba@localhost", "-c", "commit.gpgsign=false", ...args], { cwd: repo, stdio: "pipe" });
    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "base");
    for (const id of ["20261003-100800-12121", "20261003-100900-13131", "20261003-101000-14141"]) {
      git("checkout", "-q", "-b", `pa/atlas/${id}`, "main");
      writeFileSync(path.join(repo, `${id}.ts`), "export const listo = true;\n");
      git("add", `${id}.ts`);
      git("commit", "-q", "-m", id);
    }
    git("checkout", "-q", "main");
  }
  writeFileSync(path.join(tmp, "pa", "seguras"), "");
  appendFileSync(path.join(tmp, "pa", "eventos.jsonl"), `{"version":1,"ts":${Math.floor(Date.now() / 1000)},"tipo":"fin","id":"20261003-101000-14141","proyecto":"atlas"}\n`);
  const integrarAuto = (id) => lineas().filter((l) => l.includes(" PA_AUTO=1 ") && l.endsWith(` Atlas\\ Web --integrar ${id} --tests`));
  const autoListo = () => integrarAuto("20261003-100800-12121").length >= 1 && integrarAuto("20261003-100900-13131").length >= 2 && integrarAuto("20261003-101000-14141").length >= 1;
  for (let i = 0; i < 300 && !autoListo(); i++) await espera(100);
  ok(integrarAuto("20261003-100800-12121").length === 1, "la segura se integra sola: PA_AUTO=1 pa Atlas\\ Web --integrar 12121 --tests");
  const de13 = lineas().filter((l) => l.includes("20261003-100900-13131") && !/ --hilos?( |$)/.test(l));
  ok(
    de13.length === 3 && de13[0].includes("--integrar") && de13[1].endsWith(" Atlas\\ Web --actualizar 20261003-100900-13131 --async") && de13[1].includes(" PA_AUTO=1 ") && de13[2].includes("--integrar"),
    `con 80: --actualizar --async y un reintento: ${de13.map((l) => l.replace(/^\S+ /, "")).join(" | ")}`,
  );
  ok(integrarAuto("20261003-101000-14141").length === 1, "con tests rojos (93) se intenta una sola vez");
  ok(!lineas().some((l) => l.includes(" PA_AUTO=1 ") && /--integrar 2026\S+-(11111|55555|66666|99999)\b/.test(l)), "lo que no es seguro no se integra solo");
  let autoJson = null;
  for (let i = 0; i < 50; i++) {
    try {
      autoJson = JSON.parse(readFileSync(path.join(tmp, "hilos", "auto.json"), "utf8"));
    } catch {}
    if (autoJson?.integradas?.length === 2 && autoJson?.fallas?.length === 1) break;
    await espera(100);
  }
  ok(
    autoJson?.integradas?.map((x) => x.id).sort().join() === "20261003-100800-12121,20261003-100900-13131" &&
      autoJson?.fallas?.[0]?.id === "20261003-101000-14141" && autoJson?.fallas?.[0]?.rc === 93,
    `auto.json recuerda las integradas solas y la que falló: ${JSON.stringify(autoJson)}`,
  );
  ok(await hasta(() => document.querySelector(".pn-sola")?.textContent.startsWith("Integrado solo: "), "Integrado solo"), "Ramas dice \"Integrado solo: …\"");
  ok(
    await hasta(() => !!document.querySelector('.pn-rama:has(.pn-tarea[data-id="20261003-101000-14141"]) .pn-error'), "error de 14141"),
    "la que falló queda en Ramas con el error corto",
  );

  // El analista: un líder de la app en ~, con el brief; los veredictos van al lado de cada rama.
  const antesAn = arranques().length;
  ok(await clic(".pn-analista-btn", "Analizar ramas"), "Analizar ramas");
  // Analizar abre el paso previo: hasta Lanzar no sale ningún líder.
  ok(await hasta(() => !!document.querySelector(".lz-caja"), "paso previo"), "Analizar abre el paso previo (modelo, esfuerzo, texto)");
  await espera(400);
  ok(arranques().length === antesAn, "sin Lanzar no se lanzó ningún líder");
  ok(await clic(".lz-caja .btn2[data-primario]"), "Lanzar");
  ok(await hasta(() => document.querySelectorAll(".pn-veredicto").length > 0, "veredictos"), "los veredictos del analista aparecen al lado de las ramas");
  const anArr = arranques();
  ok(anArr.length === antesAn + 1 && anArr.at(-1).cwd === os.homedir(), `el analista es un líder nuevo en ~ (${anArr.length - antesAn})`);
  ok(
    await en(() => [...document.querySelectorAll(".pn-rama:has(.pn-veredicto)")].every((r) => r.querySelectorAll(".pn-acc .pn-primario, .pn-acc .mini").length >= 1)),
    "cada veredicto trae su botón",
  );
  ok(
    await en(() => !!document.querySelector('.pn-rama:has(.pn-tarea[data-id="20261003-101000-14141"]) .pn-veredicto')),
    "el brief lleva las ramas sin integrar (también la que falló sola)",
  );

  // Se le puede seguir hablando: lo del usuario se ve, el brief y el json no.
  await escribir(".pn-analista-chat textarea", "y la de cauce?");
  await tecla("Enter");
  ok(
    await hasta(() => [...document.querySelectorAll(".pn-analista-chat .conv .yo")].some((e) => e.textContent.includes("y la de cauce?")) && [...document.querySelectorAll(".pn-analista-chat .conv .el")].some((e) => e.textContent.includes("eco: y la de cauce?")), "seguir charlando"),
    "al analista se le sigue hablando (lo del usuario se ve)",
  );
  ok(await en(() => ![...document.querySelectorAll(".pn-analista-chat .conv")].some((c) => c.textContent.includes("Sos el analista") || c.textContent.includes('"veredicto"'))), "en el chat no se ven el brief ni el json");
  // Retomar desde el veredicto: abre un líder con el prompt de retomar (el falso lo devuelve con "eco: ").
  const idR = await en(() => document.querySelector('.pn-rama:has(.pn-veredicto[data-veredicto="retomar"]) .pn-tarea')?.dataset.id);
  ok(!!idR, `algún veredicto dice retomar: ${idR}`);
  const antesR = arranques().length;
  ok(await clic(`.pn-rama:has(.pn-tarea[data-id="${idR}"]) .pn-primario`, "Retomar"), "el veredicto retomar trae Retomar");
  ok(await hasta(() => !!document.querySelector(".lz-caja"), "paso previo"), "Retomar abre el paso previo");
  await espera(400);
  ok(arranques().length === antesR, "sin Lanzar, Retomar no lanzó nada");
  ok(await clic(".lz-caja .btn2[data-primario]"), "Lanzar"); // Enter con el default lo cubre prueba-lanzar.mjs
  ok(
    await hasta((id) => [...document.querySelectorAll(".conv .el")].some((e) => e.textContent.includes(`--seguir --id ${id}`)), "prompt de retomar", idR),
    "Retomar abre un líder con el prompt (mirar la rama, --seguir)",
  );
  ok(arranques().length === antesR + 1, "Retomar lanza un líder nuevo");

  // --- Carpeta Auto de punta a punta: el mensaje nombra un proyecto del registry y el líder corre en su carpeta ---
  const antesAuto = arranques().length;
  await tecla("N", CTRL | SHIFT);
  ok(await hasta(() => document.querySelector(".migas .ruta b")?.textContent.includes("Nuevo líder"), "chat nuevo"), "se abre otro líder nuevo");
  ok(/la carpeta que corresponda/.test(await en(() => document.querySelector(".caja-zona .caja-carpeta")?.textContent ?? "")), "vuelve a arrancar en Auto (lo elegido a mano no se arrastra)");
  ok(await mandar("revisá el build de brote"), "Mandar nombrando un proyecto");
  ok(await hasta(() => [...document.querySelectorAll(".conv .el")].some((e) => e.textContent.includes("eco: revisá el build de brote")), "eco auto"), "contesta");
  const delAuto = arranques().slice(antesAuto);
  ok(delAuto.length === 1 && delAuto[0].cwd === path.join(tmp, "proy", "brote"), `Auto: el líder corre en la carpeta del proyecto que nombra el mensaje (${delAuto[0]?.cwd})`);
} catch (e) {
  ok(false, String(e?.stack ?? e));
} finally {
  cerrando = true;
  ws.close();
  app.kill();
  ok(!tocadas(), `la app no tocó datos del usuario${tocadas() ? `:\n${tocadas()}` : ""}`);
  console.log(`log: ${log}`);
  console.log(fallas ? `${fallas} fallas` : "todo ok");
  process.exit(fallas ? 1 : 0);
}
