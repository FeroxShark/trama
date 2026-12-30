#!/usr/bin/env node
// Lo que se escribe desde el celular sale en orden: «hola mundo» letra por letra en las cajas de texto, como las
// escribe un teclado de Android (composición, tecla 229), con uno sin predicción (cada letra se confirma sola) y con teclas
// comunes, y una palabra metida en el medio deja el cursor donde estaba. Además anota si la página toca el valor, el cursor o el
// foco mientras se escribe: así se ve de dónde sale una letra que entra adelante de la anterior.
// Abre la app offscreen con el `pa` y el `claude` falsos, sirviendo en 127.0.0.1 (el camino del navegador del celular, no la
// ventana), y un Chrome sin ventana de 412 px y con el dedo. Después recorre con fixtures las cajas de los demás paneles.
// No prueba el teclado de verdad: eso es sólo en un teléfono. Sin Chrome, avisa y sale bien.
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-escribir-celular.mjs
//   CONTROL=1   la página lleva el cursor al inicio tras cada letra (lo que se reportó): tiene que fallar
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { abrirDemas } from "./desplegar-carpetas.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const binario = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"].flatMap((b) => ["/usr/bin", "/usr/local/bin"].map((d) => path.join(d, b))).find(existsSync);
if (!binario) {
  console.log("sin Chrome: no se prueba");
  process.exit(0);
}
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const azar = (base) => base + Math.floor(Math.random() * 900);
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-escribir-"));
for (const d of ["proy/atlas", "pa", "hilos", "sesiones", "tablero"]) mkdirSync(path.join(tmp, d), { recursive: true });
writeFileSync(path.join(tmp, "registry.json"), JSON.stringify({ projects: [{ name: "Atlas Web", path: path.join(tmp, "proy/atlas"), desc: "La web" }] }));
writeFileSync(path.join(tmp, "settings.json"), "{}");
writeFileSync(path.join(tmp, "plan"), "max\n");
writeFileSync(path.join(tmp, "CLAUDE.md"), "");

/** La app, que además sirve la página en 127.0.0.1 (modo local). */
const puerto = azar(21000);
const app = lanzarElectron([raiz], {
  env: {
    ...process.env,
    TRAMA_LOCAL: "1",
    TRAMA_TOKEN: "0",
    TRAMA_PUERTO: String(puerto),
    HILOS_PRUEBA: "600",
    HILOS_FIXTURES: "0",
    HILOS_IDIOMA: "es",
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
    TABLERO_DIR: path.join(tmp, "tablero"),
    AVISO_CONTEXTO: "",
    TRAMA_FALSO_TOKEN_MS: "60", // un turno que llega despacio: la caja se dibuja muchas veces mientras se escribe
  },
  stdio: "ignore",
});
const url = `http://localhost:${puerto}/`;
const cdpPuerto = azar(10000);
const nav = spawn(binario, ["--headless=new", `--remote-debugging-port=${cdpPuerto}`, `--user-data-dir=${path.join(tmp, "chrome")}`, "--no-first-run", "--disable-gpu", "about:blank"], { stdio: "ignore" });

/** En la página, antes que Trama: sin guías y con el registro de quién toca la caja enfocada. */
const vigia = (control) => {
  localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }));
  window.__toques = [];
  const anotar = (que) => window.__mira && window.__toques.push(que);
  for (const C of [HTMLTextAreaElement, HTMLInputElement]) {
    const d = Object.getOwnPropertyDescriptor(C.prototype, "value");
    Object.defineProperty(C.prototype, "value", { ...d, set(v) { if (this === document.activeElement) anotar(`valor «${v}»`); d.set.call(this, v); } });
    const poner = C.prototype.setSelectionRange;
    C.prototype.setSelectionRange = function (a, b, x) { anotar(`cursor ${a}-${b}`); return poner.call(this, a, b, x); };
  }
  addEventListener("focusout", () => anotar("pierde el foco"), true);
  if (control) addEventListener("input", (e) => e.target.setSelectionRange?.(0, 0));
};

try {
  let ws = null;
  for (let i = 0; i < 150 && !ws; i++) {
    try {
      ws = (await (await fetch(`http://127.0.0.1:${cdpPuerto}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!ws) await espera(100);
  }
  if (!ws) throw new Error("Chrome no abrió el puerto de CDP");
  for (let i = 0; i < 150; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) break;
    await espera(100);
  }
  const s = new WebSocket(ws);
  await new Promise((r) => s.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  s.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    pend.get(m.id)?.(m);
    pend.delete(m.id);
  });
  const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), s.send(JSON.stringify({ id: n, method, params }))));
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, que, ...args) => {
    for (let i = 0; i < 100; i++) {
      if (await en(fn, ...args).catch(() => null)) return true;
      await espera(100);
    }
    console.log(`      (se esperó en vano: ${que})`);
    return false;
  };
  const pantalla = (alto) => cdp("Emulation.setDeviceMetricsOverride", { width: 412, height: alto, deviceScaleFactor: 2, mobile: true });
  const tocar = async (sel) => {
    const p = await en((sel) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
      if (!el) return null;
      el.scrollIntoView({ block: "nearest" });
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    }, sel);
    if (!p) return false;
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await espera(80);
    return true;
  };

  // --- Los tres teclados ---
  /** Los teclados de Android mandan la 229 («sin identificar») por cada toque; la letra llega por la composición. */
  const con229 = async (fn) => {
    const t = { key: "Unidentified", windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 };
    await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", ...t });
    await fn();
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...t });
  };
  const CADA = 40;
  const teclados = {
    composición: async (texto) => {
      for (const [i, palabra] of texto.split(" ").entries()) {
        if (i) await con229(() => cdp("Input.insertText", { text: " " }));
        for (let k = 1; k <= palabra.length; k++) {
          await con229(() => cdp("Input.imeSetComposition", { text: palabra.slice(0, k), selectionStart: k, selectionEnd: k }));
          await espera(CADA);
        }
        await cdp("Input.insertText", { text: palabra });
      }
    },
    "sin predicción": async (texto) => {
      for (const x of texto) {
        await con229(() => cdp("Input.insertText", { text: x }));
        await espera(CADA);
      }
    },
    teclas: async (texto) => {
      for (const x of texto) {
        await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: x, text: x, unmodifiedText: x, windowsVirtualKeyCode: x.toUpperCase().charCodeAt(0) });
        await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: x });
        await espera(CADA);
      }
    },
  };
  const mirar = () => en(() => {
    window.__toques.length = 0;
    window.__mira = true;
  });
  const estado = () => en(() => {
    window.__mira = false;
    const e = document.activeElement;
    return { v: e.value ?? null, c: e.selectionStart ?? null, toques: window.__toques.slice(0, 6) };
  });
  const vaciar = () => en(() => {
    document.activeElement.select?.();
    document.execCommand("delete");
  });
  /** Con la caja enfocada y vacía: escribe «hola mundo» y después «que» en el medio. */
  const escribir = async (donde, cuales = Object.keys(teclados)) => {
    for (const cual of cuales) {
      await vaciar();
      await mirar();
      await teclados[cual]("hola mundo");
      await espera(60);
      const a = await estado();
      ok(a.v === "hola mundo" && a.c === 10 && !a.toques.length, `${donde}, ${cual}: sale en orden${a.v === "hola mundo" && !a.toques.length ? "" : ` (${JSON.stringify(a)})`}`);
      await en(() => document.activeElement.setSelectionRange?.(4, 4));
      await mirar();
      await teclados[cual]("que");
      await espera(60);
      const b = await estado();
      ok(b.v === "holaque mundo" && b.c === 7 && !b.toques.length, `${donde}, ${cual}: en el medio, el cursor queda ahí${b.v === "holaque mundo" && !b.toques.length ? "" : ` (${JSON.stringify(b)})`}`);
    }
    await vaciar();
  };

  await cdp("Page.enable");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await pantalla(800);
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(${vigia})(${process.env.CONTROL === "1"})` });
  await cdp("Page.navigate", { url });

  // --- 1. El chat, con la app andando ---
  const CAJA = ".caja textarea";
  // En la lista por carpetas lo quieto llega plegado: se espera a que estén los proyectos, no cada fila.
  await hasta(() => !!document.querySelector(".gl-dem"), "la lista");
  await abrirDemas(en);
  ok(await hasta(() => document.querySelectorAll(".gl-cab[data-carpeta]").length >= 3, "proyectos"), "llegan los proyectos de pa-falso");
  ok(await en(() => matchMedia("(pointer: coarse)").matches && innerWidth === 412), "la página se cree un celular");
  await tocar(".buscar input");
  await escribir("Buscar hilos");
  await tocar(".nueva");
  await hasta(() => !!document.querySelector(".caja textarea"), "la caja");
  await espera(400);
  await tocar(CAJA);
  await escribir("chat nuevo");
  await pantalla(460);
  await escribir("chat nuevo con el teclado abierto");
  await teclados.composición("novela larga");
  await tocar(".caja .prim");
  await hasta(() => !!document.querySelector(".conv .yo"), "el mensaje");
  await espera(600);
  await tocar(CAJA);
  await escribir("chat con un turno llegando");
  // Un borrador que vuelve tras recargar la página: se sigue escribiendo al final.
  await teclados.composición("hola");
  await cdp("Page.reload");
  await hasta(() => document.querySelector(".caja textarea")?.value === "hola", "el borrador");
  await espera(400);
  await en(() => document.querySelector(".caja textarea").focus());
  await teclados.composición("mundo");
  const vuelto = await estado();
  ok(vuelto.v === "holamundo" && vuelto.c === 9, `borrador recuperado: sigue al final (${vuelto.v})`);

  // --- 2. Las demás cajas, con fixtures (la misma página, con la query de cada captura) ---
  await pantalla(800);
  const { crearRemoto } = await import(path.join(raiz, "dist-electron/remoto.js"));
  const { identidadDe } = await import(path.join(raiz, "dist-electron/identidad.js"));
  const yo = identidadDe({ version: 1, esta: "pc", maquinas: [] });
  let consulta = {};
  const remoto = crearRemoto({
    dist: path.join(raiz, "dist"),
    preload: path.join(raiz, "dist-electron/preload.cjs"),
    nombres: ["127.0.0.1"],
    propias: ["127.0.0.1"],
    entra: async () => true,
    llamar: async () => null,
    consulta: () => consulta,
    identidad: () => yo,
    seFue: () => {},
    changelog: "",
  });
  const servidor = await remoto.escuchar("127.0.0.1", 0);
  const casos = [
    ["lider-preguntas", ".tp-campo"],
    ["lider-editar", ".am-editor textarea"],
    ["lider-cola", CAJA],
    ["lider-terminal", CAJA],
    ["guia-modelo", ".mc-busca input"],
    ["programar", ".pr-campo"],
    ["historial", 'input[type="search"]'],
    ["reporte", ".rep-texto"],
    ["tablero", ".tb-buscar input"],
    ["tablero-nuevo-proyecto", ".pq-otro"],
    ["ramas-lanzar", ".lz-texto"],
    ["guia-ajustes", ".aj-busca-c"],
  ];
  for (const [captura, sel] of casos) {
    consulta = { fixtures: "1", idioma: "es", plataforma: "win32", captura };
    await cdp("Page.navigate", { url: `http://127.0.0.1:${servidor.address().port}/` });
    const esta = await hasta((sel) => [...document.querySelectorAll(sel)].some((e) => e.getClientRects().length), sel, sel);
    // Esta captura abre una guía, y su globo toma el foco al aparecer: se escribe después, no en el medio.
    if (captura === "guia-ajustes") await hasta(() => !!document.querySelector(".tour-globo")?.contains(document.activeElement), "la guía");
    await espera(600);
    const foco = esta && (await en((sel) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
      el?.focus();
      return !!el && document.activeElement === el;
    }, sel));
    ok(foco, `${captura}: la caja está y toma el foco`);
    if (foco) await escribir(captura, ["composición"]);
  }
  // --- 3. «Mover a proyecto…»: tocar su buscador abre el teclado (la ventana mide menos) y el menú sigue ahí, entero a la vista ---
  consulta = { fixtures: "1", idioma: "es", plataforma: "win32", captura: "mover-menu" };
  await cdp("Page.navigate", { url: `http://127.0.0.1:${servidor.address().port}/` });
  const BUSCA = ".cmenu .cmenu-buscar";
  ok(await hasta((sel) => !!document.querySelector(sel), BUSCA, BUSCA), "mover a proyecto: el menú tiene buscador");
  await espera(400);
  const menu = () => en((sel) => {
    const r = document.querySelector(".cmenu")?.getBoundingClientRect();
    return r ? { foco: document.activeElement === document.querySelector(sel), entra: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, caja: [r.left, r.top, r.right, r.bottom].map(Math.round), ventana: [innerWidth, innerHeight] } : null;
  }, BUSCA);
  await tocar(BUSCA);
  await pantalla(460);
  await espera(300);
  const abierto = await menu();
  ok(abierto?.foco && abierto.entra, `mover a proyecto: con el teclado abierto el menú sigue y entra entero (${JSON.stringify(abierto)})`);
  if (abierto) {
    await escribir("mover a proyecto", ["composición"]);
    // Vaciado el buscador vuelven los proyectos, y se tienen que poder tocar.
    ok(await hasta(() => {
      const ops = [...document.querySelectorAll(".cmenu .cmenu-op[data-accion]:not([data-fijo])")].map((e) => e.getBoundingClientRect());
      const v = ops.find((r) => r.height && r.top + r.height / 2 < document.querySelector(".cmenu").getBoundingClientRect().bottom);
      return !!v && !!document.elementFromPoint(v.left + v.width / 2, v.top + v.height / 2)?.closest(".cmenu-op");
    }, "proyectos en el menú"), "mover a proyecto: vaciado el buscador, los proyectos se ven y se tocan");
    await espera(400);
    if (process.env.CAPTURA) writeFileSync(process.env.CAPTURA, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
    await pantalla(800);
    await espera(300);
    ok((await menu())?.entra, "mover a proyecto: al bajar el teclado el menú sigue");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 800, height: 412, deviceScaleFactor: 2, mobile: true });
    await espera(300);
    ok(!(await menu()), "mover a proyecto: girar el teléfono lo cierra");
  }
  // Abierto con el dedo cerca del borde derecho, el segundo nivel es más ancho que el primero: no se sale.
  await pantalla(800);
  await espera(300);
  await en(() => {
    const el = [...document.querySelectorAll("[data-lider]")].find((e) => e.getClientRects().length);
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 395, clientY: r.top + 10 }));
  });
  ok(await hasta(() => !!document.querySelector('.cmenu [data-accion="mover"]'), "el menú de la fila"), "mover a proyecto: el menú de la fila ofrece moverlo");
  await espera(250);
  await tocar('.cmenu [data-accion="mover"]');
  await hasta((sel) => !!document.querySelector(sel), BUSCA, BUSCA);
  await espera(250);
  const borde = await menu();
  ok(borde?.entra && borde.caja[2] <= 412 - 7, `mover a proyecto: contra el borde derecho no se sale (${JSON.stringify(borde)})`);
  servidor.closeAllConnections();
  servidor.close();
  s.close();
} catch (e) {
  console.log(`FALLA ${e?.stack ?? e}`);
  fallas++;
} finally {
  nav.kill();
  app.kill();
}
console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo ok");
process.exit(fallas ? 1 : 0);
