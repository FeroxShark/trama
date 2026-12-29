#!/usr/bin/env node
// Ajustes > Modelos desde el celular, de punta a punta: un Chrome sin ventana a 412×915 y con el dedo, contra un motor de prueba
// servido como se lo sirve al celular (todo pedido cuenta como de la tailnet; es el de scripts/motor-actualizar-falso.mjs). Cambia
// cada cosa del dibujo del equipo, las reglas y los modelos permitidos, mira lo que queda en `modelos.json` y en las reglas, que
// otra ventana abierta lo muestre sin recargar, que un cambio de la PC no se pise, y que sin conexión o si falla se diga.
// Todo contra carpetas de prueba: no toca el `modelos.json` de la persona.
//   npm run build && node scripts/prueba-modelos-celu.mjs
//   FOTOS=<carpeta>  además deja capturas          IDIOMA=en  en inglés
import "./electron-aislado.mjs"; // primero: saca la pantalla, el D-Bus y el audio de la sesión antes de abrir nada
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const idioma = process.env.IDIOMA === "en" ? "en" : "es";
const CHROME = process.env.CHROME ?? "google-chrome-stable";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

const tmp = mkdtempSync(path.join(os.tmpdir(), "trama-mdl-celu-"));
const de = (...p) => path.join(tmp, ...p);
for (const d of ["home/.config/trama", "hilos", "pa", "sesiones", "proy/atlas", "f", "chrome"]) mkdirSync(de(d), { recursive: true });
writeFileSync(de("registry.json"), JSON.stringify({ projects: [{ name: "Atlas Web", path: de("proy", "atlas"), desc: "La web", tests: "npm test" }] }));
writeFileSync(de("settings.json"), "{}");
writeFileSync(de("plan"), "max\n");
writeFileSync(de("CLAUDE.md"), "");
const RUTA = de("home", ".config", "trama", "modelos.json");
const REGLAS = de("home", ".config", "trama", "reglas-lider.json");
const poner = (x) => writeFileSync(RUTA, JSON.stringify(x, null, 2) + "\n");
const json = (r) => {
  try {
    return JSON.parse(readFileSync(r, "utf8"));
  } catch {
    return {};
  }
};
const leer = () => json(RUTA);
poner({ version: 1, lider: { modelo: "claude-opus-5-5", effort: "high" }, desconocido: { a: 1 } });

// El `reparto` de mentira: una tabla corta para «Modelos para workers».
const fila = (id, nombre, familia, calidad) => ({ id, nombre, proveedor: "claude", familia, calidad, origen: "aa", aa_fecha: "2026-12-01", calidad_por_effort: { low: calidad - 8, medium: calidad - 4, high: calidad }, cupo_libre: 80 });
writeFileSync(de("tabla.json"), JSON.stringify({ version: 1, modelos: [fila("claude-opus-5-5", "Opus 5.5", "opus", 60), fila("claude-sonnet-5-5", "Sonnet 5.5", "sonnet", 50), fila("claude-haiku-5-5", "Haiku 5.5", "haiku", 40)] }));
writeFileSync(de("reparto"), `#!/bin/sh\ncat '${de("tabla.json")}'\n`);
chmodSync(de("reparto"), 0o755);

const azar = (base) => base + Math.floor(Math.random() * 600);
const puerto = azar(24000);
const cdpPuerto = azar(25000);
const entorno = {
  ...process.env,
  HOME: de("home"),
  XDG_CONFIG_HOME: de("home", ".config"),
  XDG_DATA_HOME: de("home", ".local", "share"),
  XDG_STATE_HOME: de("home", ".local", "state"),
  XDG_CACHE_HOME: de("home", ".cache"),
  PUERTO: String(puerto),
  CARPETA: de("f"),
  CLAVE_BUENA: "la-buena",
  TRAMA_MODELOS: RUTA,
  TRAMA_RELEASES_URL: "http://127.0.0.1:1/",
  HILOS_STATE: de("hilos"),
  PA_STATE: de("pa"),
  HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
  PA_FALSO_LOG: de("pa-falso.log"),
  PROYECTOS_REGISTRY: de("registry.json"),
  HILOS_SESIONES: de("sesiones"),
  HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
  HILOS_CLAUDE_SETTINGS: de("settings.json"),
  HILOS_CLAUDE_MD: de("CLAUDE.md"),
  HILOS_PA_PLAN: de("plan"),
  HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
  HILOS_AGY: "/nonexistent/agy",
  HILOS_OPENCODE: path.join(raiz, "scripts/falsos/opencode"),
  HILOS_TABLERO: "/bin/false",
  HILOS_IDIOMA: idioma,
  HILOS_REPARTO: de("reparto"),
};
delete entorno.CLAUDE_CONFIG_DIR;
delete entorno.TRAMA_LOCAL;

let motor = null;
let chrome = null;
let salidaMotor = "";
try {
  motor = spawn(process.execPath, [path.join(raiz, "scripts/motor-actualizar-falso.mjs")], { env: entorno, stdio: ["ignore", "pipe", "pipe"] });
  motor.stderr.on("data", (d) => (salidaMotor += d));
  await new Promise((r, x) => {
    motor.stdout.on("data", (d) => String(d).includes("listo") && r());
    motor.on("exit", (c) => x(new Error(`el motor de prueba salió (${c}): ${salidaMotor.slice(-2000)}`)));
  });
  chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${cdpPuerto}`, `--user-data-dir=${de("chrome")}`, "--no-first-run", "--no-default-browser-check", "--password-store=basic", "--hide-scrollbars", "about:blank"], { env: entorno, stdio: "ignore" });

  const destinos = async () => (await (await fetch(`http://127.0.0.1:${cdpPuerto}/json/list`)).json()).filter((t) => t.type === "page");
  const url = `http://127.0.0.1:${puerto}/?idioma=${idioma}`;

  /** Otra ventana (no una pestaña: la de fondo quedaría frenada). */
  const ventanaNueva = async () => {
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${cdpPuerto}/json/version`)).json();
    const ws = new WebSocket(webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    const id = await new Promise((r) => {
      ws.addEventListener("message", (e) => r(JSON.parse(e.data).result?.targetId), { once: true });
      ws.send(JSON.stringify({ id: 1, method: "Target.createTarget", params: { url: "about:blank", newWindow: true } }));
    });
    ws.close();
    return (await destinos()).find((t) => t.id === id) ?? null;
  };

  /** Una ventana del navegador, como celular. */
  const abrir = async (nueva) => {
    let destino = null;
    for (let i = 0; i < 100 && !destino; i++) {
      try {
        destino = nueva ? await ventanaNueva() : ((await destinos())[0] ?? null);
      } catch {}
      if (!destino) await espera(100);
    }
    if (!destino) throw new Error("Chrome no abrió el puerto de CDP");
    const ws = new WebSocket(destino.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    let n = 0;
    const pend = new Map();
    const errores = [];
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.method === "Runtime.exceptionThrown") errores.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      if (m.id && pend.has(m.id)) pend.get(m.id)(m), pend.delete(m.id);
    });
    const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
    const en = async (fn, ...args) => {
      const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
      return r.result?.result?.value;
    };
    const hasta = async (fn, que, ...args) => {
      for (let i = 0; i < 80; i++) {
        const v = await en(fn, ...args).catch(() => null);
        if (v) return v;
        await espera(100);
      }
      ok(false, `no llegó: ${que}`);
      console.log(`      en pantalla: ${await en(() => document.body.innerText.slice(0, 500)).catch(() => "?")}`);
      return null;
    };
    /** Toca con el dedo el primero a la vista; `cual` es la posición entre los que coinciden (-1: el último). */
    const tocar = async (sel, cual = 0) => {
      const p = await hasta(
        (sel, cual) => {
          const el = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length && !e.disabled).at(cual);
          if (!el) return null;
          el.scrollIntoView({ block: "center" });
          const r = el.getBoundingClientRect();
          const p = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          // Recién cuando dejó de moverse: al guardar se va la barra de abajo y todo se corre.
          const antes = window.__tocar;
          window.__tocar = { el, ...p };
          if (antes?.el !== el || Math.abs(antes.x - p.x) >= 1 || Math.abs(antes.y - p.y) >= 1) return null;
          window.__tocar = null;
          return p;
        },
        `algo para tocar en ${sel}`,
        sel,
        cual,
      );
      if (!p) return;
      await espera(60);
      await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
      await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await espera(350);
    };
    const foto = async (nombre) => {
      if (!fotos) return;
      await espera(500);
      const r = await cdp("Page.captureScreenshot", { format: "png" });
      writeFileSync(path.join(fotos, `${nombre}-${idioma}.png`), Buffer.from(r.result.data, "base64"));
    };

    await cdp("Runtime.enable");
    await cdp("Page.enable");
    await cdp("Network.enable");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", "no");` });
    await cdp("Page.navigate", { url });

    // A Ajustes > Modelos, como la persona.
    await hasta(() => !!document.querySelector("#root button, button"), "la pantalla");
    await espera(1500);
    // La guía de un navegador nuevo tapa lo de abajo: se desactiva.
    await en(() => [...document.querySelectorAll("button")].find((b) => /Desactivar guías|Turn off guides|Disable guides/i.test(b.textContent))?.click());
    await espera(400);
    await en(() => [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && /^(Ajustes|Settings)$/.test((b.getAttribute("aria-label") ?? b.textContent).trim()))?.click());
    await hasta(() => !!document.querySelector('.aj-it[data-cat="modelos"]'), "la lista de Ajustes");
    await tocar('.aj-it[data-cat="modelos"]');
    await hasta(() => !!document.querySelector(".orq-equipo .orq-estilo"), "el dibujo del equipo");
    return { cdp, en, hasta, tocar, foto, errores };
  };

  const c = await abrir(false);
  const { en, hasta, tocar, foto, cdp } = c;
  /** Guardar de la barra de abajo, y esperar a que el archivo diga lo esperado. */
  const guardar = async (que, listo) => {
    await tocar(".pn-barra [data-primario]");
    const desde = Date.now();
    let bien = false;
    for (let i = 0; i < 100 && !(bien = listo()); i++) await espera(100);
    ok(bien, que);
    if (Date.now() - desde > 2000) console.log(`      tardó ${Date.now() - desde} ms`);
    if (!bien) console.log(`      modelos: ${JSON.stringify(leer())}\n      reglas: ${JSON.stringify(json(REGLAS))}\n      barra: ${await en(() => document.querySelector(".pn-barra")?.innerText ?? "(no hay)")}`);
    await hasta(() => !document.querySelector(".pn-barra"), "la barra se va al guardar");
  };
  const cerrarHoja = async () => {
    if (await en(() => !!document.querySelector("dialog.orq-hoja[open]"))) await tocar("dialog.orq-hoja .orq-hoja-cab .orq-texto-b");
  };
  /** Lo que se ve: nada más ancho que la pantalla y los renglones del tamaño del dedo. */
  const medidas = async (donde, sel) => {
    const r = await en(
      (sel) => ({
        ancho: document.documentElement.scrollWidth,
        chicos: [...document.querySelectorAll(sel)].filter((b) => b.getClientRects().length && b.getBoundingClientRect().height < 43.5).map((b) => `${b.className}:${Math.round(b.getBoundingClientRect().height)}`),
        teclado: /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? ""),
      }),
      sel,
    );
    ok(r.ancho <= 412 && r.chicos.length === 0 && !r.teclado, `${donde}: entra a lo ancho, renglones de 44 px y sin teclado (${r.ancho} px, chicos: ${JSON.stringify(r.chicos.slice(0, 6))}, campo enfocado: ${r.teclado})`);
  };

  ok(await en(() => [...document.querySelectorAll(".orq-equipo button")].every((b) => !b.disabled)), "en el dibujo nada está apagado");
  await medidas("dibujo", ".orq-equipo button");
  await foto("1-dibujo");

  // --- La forma de trabajo ------------------------------------------------------------------------------------------
  await tocar(".orq-estilo", 2);
  await guardar("la forma de trabajo queda guardada", () => leer().orquestacion?.estilo === "equipo");
  await hasta(() => !!document.querySelector("[data-modelos] .pn-guardado"), "dice que guardó");
  ok(true, "dice que guardó");
  await foto("2-guardado");
  await tocar(".orq-estilo", 0);
  await guardar("«Hacelo vos» queda guardado", () => leer().orquestacion?.estilo === "solo");
  await tocar(".orq-estilo", 1);
  await guardar("«Equilibrado» queda guardado", () => (leer().orquestacion?.estilo ?? "equilibrado") === "equilibrado");

  // --- El modelo de su chat y el esfuerzo -----------------------------------------------------------------------------
  await tocar(".orq-chat");
  await hasta(() => !!document.querySelector("dialog.orq-hoja[open]"), "la hoja del chat");
  await medidas("hoja del chat", "dialog.orq-hoja button");
  await foto("3-hoja-chat");
  // La fila 0 es «Que elija Trama»; se toca un modelo que no sea el elegido.
  await tocar('dialog.orq-hoja .el-chip[aria-pressed="false"]:not([data-sin-conectar])', 0);
  await tocar("dialog.orq-hoja .el-fila[data-activo] .el-usar");
  await cerrarHoja();
  await guardar("el modelo y el esfuerzo del chat quedan guardados", () => !!leer().lider && (leer().lider.modelo !== "claude-opus-5-5" || leer().lider.effort !== "high"));

  // --- Una tarea, y «Que elija Trama» -----------------------------------------------------------------------------------
  const tarea = async (tipo, cual) => {
    await tocar(`.orq-equipo li[data-tipo="${tipo}"] .orq-tarea`);
    await hasta(() => !!document.querySelector("dialog.orq-hoja[open]"), `la hoja de ${tipo}`);
    await tocar('dialog.orq-hoja .el-chip:not([data-sin-conectar])', cual);
    await tocar("dialog.orq-hoja .el-fila[data-activo] .el-usar");
    await cerrarHoja();
  };
  await tarea("debug", 2);
  await guardar("el modelo de una tarea queda guardado", () => leer().workers?.debug?.fijo === true);
  await tocar('.orq-equipo li[data-tipo="debug"] .orq-tarea');
  await tocar("dialog.orq-hoja .el-trama");
  await cerrarHoja();
  await guardar("«Que elija Trama» saca la elección", () => !leer().workers?.debug);

  // --- Cuándo reparte y cuántos a la vez --------------------------------------------------------------------------------
  await tocar(".orq-link", 0);
  await medidas("hoja de cuándo", "dialog.orq-hoja button");
  await foto("4-cuando");
  await tocar('dialog.orq-hoja .orq-fila[aria-pressed="false"]', 0);
  await cerrarHoja();
  await guardar("cuándo reparte queda guardado", () => !!leer().orquestacion?.cuando);
  await tocar(".orq-link", 1);
  await medidas("hoja de cuántos", "dialog.orq-hoja button");
  await tocar('dialog.orq-hoja .orq-numero[aria-pressed="false"]', -1);
  await guardar("cuántos a la vez queda guardado", () => typeof leer().orquestacion?.ayudantes === "number");

  // --- Agregar una tarea y quitarla ---------------------------------------------------------------------------------------
  await tocar(".orq-agregar");
  await tocar("dialog.orq-hoja .orq-fila", 0);
  const antesW = Object.keys(leer().workers ?? {});
  const nueva = await en(() => [...document.querySelectorAll(".orq-equipo li[data-tipo]")].at(-1).dataset.tipo);
  await tarea(nueva, 1);
  await guardar(`la tarea agregada (${nueva}) queda guardada`, () => !antesW.includes(nueva) && !!leer().workers?.[nueva]);
  await tocar(`.orq-equipo li[data-tipo="${nueva}"] .orq-tarea`);
  await tocar("dialog.orq-hoja .el-trama");
  await guardar("y se quita", () => !leer().workers?.[nueva]);
  ok(await en((t) => !document.querySelector(`.orq-equipo li[data-tipo="${t}"]`), nueva), "deja de estar en el dibujo");

  // --- Las reglas -----------------------------------------------------------------------------------------------------------
  await tocar(".orq-plegable h2 button", 0);
  await medidas("reglas", ".orq-reglas .orq-regla-fila, .orq-reglas .orq-texto-b");
  await tocar(".orq-reglas .orq-regla-fila [role=switch], .orq-reglas .orq-regla-fila button:not(.orq-regla-nom)", 0);
  await guardar("apagar una regla queda guardado", () => json(REGLAS).fabrica?.cache?.activa === false);
  await tocar(".orq-reglas > .orq-texto-b");
  await en(() => document.querySelector("#orq-regla-titulo").focus());
  await cdp("Input.insertText", { text: "Corto" });
  await en(() => document.querySelector("#orq-regla-texto").focus());
  await cdp("Input.insertText", { text: "Responder corto" });
  await tocar(".orq-form [data-primario]");
  await guardar("sumar una regla propia queda guardado", () => json(REGLAS).mias?.[0]?.texto === "Responder corto");
  await tocar(".orq-reglas .orq-regla-nom", -1);
  await en(() => {
    const t = [...document.querySelectorAll(".orq-reglas textarea")].at(-1);
    t.focus();
    t.select();
  });
  await cdp("Input.insertText", { text: "Responder en verso" });
  await guardar("editarla queda guardado", () => json(REGLAS).mias?.[0]?.texto === "Responder en verso");
  await tocar(".orq-reglas .orq-regla-nom", 1);
  await tocar(".orq-reglas .orq-regla-fila [role=switch], .orq-reglas .orq-regla-fila button:not(.orq-regla-nom)", 1);
  await guardar("la de avances se apaga", () => leer().avances_vivo === false);
  await foto("5-reglas");

  // --- Los modelos permitidos ---------------------------------------------------------------------------------------------
  await tocar(".orq-plegable h2 button", -1);
  const hayFilas = await hasta(() => !!document.querySelector(".wk-fila"), "la lista de modelos");
  if (hayFilas) {
    await tocar(".wk-fila [role=switch], .wk-fila > button", 0);
    await guardar("apagar un modelo queda guardado", () => (leer().excluir ?? []).length === 1);
    // Los botones de esfuerzo sólo existen con datos de Artificial Analysis, y este motor de prueba puede no tenerlos.
    if (await en(() => !!document.querySelector(".wk-fila:not([data-off]) .wk-chip"))) {
      await tocar(".wk-fila:not([data-off]) .wk-chip", 0);
      await guardar("sacar un esfuerzo queda guardado", () => Object.keys(leer().efforts_permitidos ?? {}).length === 1);
    } else console.log("salteo sacar un esfuerzo: sin datos de Artificial Analysis no hay botones de esfuerzo");
    await en(() => document.querySelector(".wk-fila").scrollIntoView({ block: "start" }));
    await foto("6-permitidos");
  }
  await en(() => [...document.querySelectorAll("[data-modelos] .pn-solo-pc")].find((e) => e.getClientRects().length)?.scrollIntoView({ block: "center" }));
  await foto("8-solo-pc");
  ok(leer().desconocido?.a === 1, "lo que Trama no conoce sigue en el archivo");

  // --- La otra ventana abierta lo muestra sin recargar -----------------------------------------------------------------------
  const otra = await abrir(true);
  await otra.en(() => (window.__sinRecargar = true));
  await cdp("Page.bringToFront");
  await en(() => scrollTo(0, 0));
  await tocar(".orq-estilo", 2);
  await guardar("guardado con otra ventana abierta", () => leer().orquestacion?.estilo === "equipo");
  await otra.cdp("Page.bringToFront");
  ok(
    !!(await otra.hasta(() => document.querySelectorAll(".orq-estilo")[2]?.getAttribute("aria-pressed") === "true", "la otra ventana muestra el cambio")) && (await otra.en(() => window.__sinRecargar === true)),
    "la otra ventana abierta lo muestra sin recargar",
  );
  await cdp("Page.bringToFront");

  // --- La PC cambió algo mientras tanto: no se pisa ---------------------------------------------------------------------------
  poner({ ...leer(), permitir_max: true, sin_cupo: "otro" });
  await tocar(".orq-estilo", 0);
  await guardar("guarda lo tocado y deja lo que cambió la PC", () => leer().orquestacion?.estilo === "solo" && leer().permitir_max === true && leer().sin_cupo === "otro");

  // --- Sin conexión y con falla ---------------------------------------------------------------------------------------------------
  await tocar(".orq-estilo", 2);
  await cdp("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await espera(600);
  ok(
    await en(() => !!document.querySelector("[data-modelos] .orq [role=alert]") && document.querySelector(".pn-barra [data-primario]")?.disabled === true),
    "sin conexión lo dice y no deja guardar",
  );
  await en(() => scrollTo(0, 0));
  await foto("9-sin-conexion");
  await cdp("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await hasta(() => document.querySelector(".pn-barra [data-primario]")?.disabled === false, "vuelve la conexión");
  const bueno = readFileSync(RUTA, "utf8");
  writeFileSync(RUTA, "{roto");
  await tocar(".pn-barra [data-primario]");
  await hasta(() => !!document.querySelector(".pn-barra-error"), "el motivo de la falla");
  ok(
    await en(() => !!document.querySelector(".pn-barra-error")?.textContent.trim() && document.querySelectorAll(".orq-estilo")[2].getAttribute("aria-pressed") === "true"),
    "si falla dice por qué y no pierde lo elegido",
  );
  await foto("10-falla");
  writeFileSync(RUTA, bueno);
  await guardar("al reintentar, guarda", () => leer().orquestacion?.estilo === "equipo");

  // --- Lo que sigue siendo sólo de la PC, con su cartel al lado -----------------------------------------------------------
  for (const [cat, nombre] of [["locales", "11-locales"], ["cupos", "12-cupos"]]) {
    // Desde cero, como al principio: así no depende de cuántos pasos atrás haya hasta la lista de Ajustes.
    await cdp("Page.navigate", { url });
    await espera(2000);
    const aLaVista = (c) => !!document.querySelector(`.aj-it[data-cat="${c}"]`)?.getClientRects().length;
    await hasta(() => {
      const b = [...document.querySelectorAll("button")].find((b) => b.getClientRects().length && /^(Ajustes|Settings)$/.test((b.getAttribute("aria-label") ?? b.textContent).trim()));
      // Al recargar, el celular reabre lo que estaba abierto: con Ajustes ya abierto, tocar el botón lo cerraría.
      if (b && b.getAttribute("aria-pressed") !== "true") b.click();
      return !!b;
    }, "el botón de Ajustes");
    // Ajustes se baja al abrirlo: ir atrás antes de que esté saca de Ajustes en vez de volver a la lista de categorías.
    await hasta(() => [...document.querySelectorAll(".aj-it, .pn-ajustes [data-modelos]")].some((e) => e.getClientRects().length), "Ajustes abierto");
    await espera(400);
    if (!(await en(aLaVista, cat))) await en(() => history.back());
    await hasta(aLaVista, `la categoría ${cat} en la lista`, cat);
    await tocar(`.aj-it[data-cat="${cat}"]`);
    await espera(800);
    ok(await en(() => [...document.querySelectorAll("[data-modelos] .pn-solo-pc")].some((e) => e.getClientRects().length)), `${cat}: lo de la PC tiene su cartel`);
    await foto(nombre);
  }

  ok(c.errores.length === 0 && otra.errores.length === 0, `sin errores en la página (${JSON.stringify([...c.errores, ...otra.errores].slice(0, 3))})`);
} catch (e) {
  console.error(e);
  console.error(salidaMotor.slice(-2000));
  fallas++;
} finally {
  chrome?.kill("SIGKILL");
  motor?.kill("SIGKILL");
  await espera(300);
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
console.log(fallas ? `\n${fallas} fallas` : "\ntodo bien");
process.exit(fallas ? 1 : 0);
