#!/usr/bin/env node
// Los modos en el logo del botón del modelo (src/hilo/ModosLogo.tsx), con la app compilada (fixtures), clics reales y por CDP:
// prender y apagar Ultracode y Fast, los dos juntos, el modo plan, un modelo que no puede, un rechazo del motor, un chat nuevo,
// Fast de ChatGPT, dictado con modos prendidos y movimiento reducido; en la computadora y en 412 px, es y en, oscuro y claro.
//   npm run build && node scripts/prueba-modos-logo.mjs
//   FOTOS=<carpeta>: las capturas y los cuadros de los GIF.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const FOTOS = process.env.FOTOS ?? "";
if (FOTOS) mkdirSync(FOTOS, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};
let puerto = 9500 + Math.floor(Math.random() * 250);

async function abrir(idioma) {
  const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-modos-")));
  mkdirSync(path.join(tmp, "estado"));
  const p = puerto++;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${p}`], {
    env: { ...process.env, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, "c"), XDG_DATA_HOME: path.join(tmp, "d"), XDG_STATE_HOME: path.join(tmp, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: idioma, HILOS_FIXTURES: "1", HILOS_CAPTURA: "lider-dictado", HILOS_VARIANTE: "libre", HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(tmp, "estado"), HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), HILOS_AGY: "/nonexistent/agy" },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 300 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${p}/json/list`)).json();
      url = ts.find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) throw new Error("la app no abrió");
  const ws = new WebSocket(url);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    const error = m.method === "Runtime.exceptionThrown" ? m.params.exceptionDetails.exception?.description : null;
    if (error) ok(false, `error en la página: ${error.slice(0, 300)}`);
    pend.get(m.id)?.(m);
    pend.delete(m.id);
  });
  const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, ...args) => {
    for (let i = 0; i < 100; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(50);
    }
    return null;
  };
  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });

  const a = {
    cdp,
    en,
    hasta,
    celular: false,
    /** `pc` o `cel` (412 px, con dedo). */
    async medida(cual) {
      a.celular = cual === "cel";
      await cdp("Emulation.setTouchEmulationEnabled", { enabled: a.celular, maxTouchPoints: a.celular ? 5 : 1 });
      await cdp("Emulation.setDeviceMetricsOverride", { width: a.celular ? 412 : 1280, height: a.celular ? 860 : 800, deviceScaleFactor: 1, mobile: a.celular });
    },
    async cargar(captura, variante = "libre") {
      const u = new URL(await en(() => location.href));
      u.searchParams.set("captura", captura);
      u.searchParams.set("variante", variante);
      await en(() => (window.__vieja = true));
      await cdp("Page.navigate", { url: u.href });
      if (!(await hasta(() => !window.__vieja && !!document.querySelector(".caja-zona .caja.pozo .cm-boton")))) throw new Error(`no apareció la caja (${captura} ${variante})`);
      await espera(700);
    },
    clic: (sel) => en((s) => (document.querySelector(s) ? (document.querySelector(s).click(), true) : false), sel),
    menuAbierto: () => en(() => !!document.querySelector(".cm-cuerpo")),
    async abrirMenu() {
      await a.clic(".caja-zona .cm-boton");
      await hasta(() => !!document.querySelector(".cm-cuerpo"));
      // La hoja del celular no toma toques mientras sube.
      await espera(650);
    },
    async cerrarMenu() {
      for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await hasta(() => !document.querySelector(".cm-cuerpo"));
      await espera(150);
    },
    /** Toca un interruptor o un permiso con el menú y lo cierra. */
    async tocar(sel) {
      await a.abrirMenu();
      const hay = await a.clic(sel);
      await espera(250);
      await a.cerrarMenu();
      return hay;
    },
    /** Lo que se ve en el botón del modelo. */
    ver: () =>
      en(() => {
        const caja = document.querySelector(".caja-zona .caja.pozo");
        const ml = caja.querySelector(".ml");
        const r = (e) => e.getBoundingClientRect();
        const seVe = (e) => {
          if (!e.getClientRects().length || getComputedStyle(e).visibility === "hidden") return false;
          for (let x = e; x && x !== caja; x = x.parentElement) if (getComputedStyle(x).opacity === "0") return false;
          return true;
        };
        const chips = [...caja.querySelectorAll(".ml-palabra")];
        return {
          gestos: ml?.dataset.gestos ?? "",
          entra: ml?.dataset.entra ?? "",
          palabras: chips.map((c) => c.textContent),
          permiso: caja.querySelector('[data-aviso="permiso"]')?.textContent ?? "",
          iconos: chips.every((c) => !!c.querySelector("svg")),
          adentro: chips.every((c) => r(c).left >= 0 && r(c).right <= innerWidth && r(c).width > 0),
          sinPisarse: chips.every((c, i) => !i || r(c).left >= r(chips[i - 1]).right),
          // Las palabras, enteras adentro del botón del modelo (no pisan el borde de la caja ni lo de al lado).
          enElBoton: chips.every((c) => {
            const b = r(c.closest(".cm-boton"));
            return r(c).top >= b.top && r(c).bottom <= b.bottom && r(c).left >= b.left && r(c).right <= b.right;
          }),
          // El ancho del logo del modelo: entero es el que se reconoce.
          anchoLogo: Math.round(caja.querySelector(".ml-centro .mm-logo")?.getBoundingClientRect().width ?? 0),
          alto: Math.round(r(caja).height),
          campo: Math.round(r(caja.querySelector("textarea")).width),
          // Logos y piezas del gesto que de verdad se ven en el botón.
          logos: [...caja.querySelectorAll(".cm-casa .mm-logo")].filter(seVe).length,
          piezas: [...caja.querySelectorAll(".ml-estela, .ml-plan, .ml-socio")].filter(seVe).length,
        };
      }),
    tema: (t) => en((x) => document.documentElement.setAttribute("data-tema", x), t),
    /** Foto de la caja con lo que tiene arriba, ampliada para mirarla. */
    async foto(nombre) {
      if (!FOTOS) return;
      const c = await en(() => {
        const r = document.querySelector(".caja-zona .caja.pozo").getBoundingClientRect();
        return { x: r.left, y: r.top - 24, width: r.width, height: r.height + 30 };
      });
      const x = a.celular ? c.x : c.x + Math.max(0, c.width - 412);
      const png = await cdp("Page.captureScreenshot", { format: "png", clip: { x, y: c.y, width: Math.min(c.width, 412), height: c.height, scale: 2 } });
      writeFileSync(path.join(FOTOS, `${nombre}.png`), Buffer.from(png.result.data, "base64"));
    },
    async pantalla(nombre) {
      if (!FOTOS) return;
      const png = await cdp("Page.captureScreenshot", { format: "png" });
      writeFileSync(path.join(FOTOS, `${nombre}.png`), Buffer.from(png.result.data, "base64"));
    },
    async cerrar() {
      ws.close();
      await cerrarElectron(app);
    },
  };
  await a.medida("pc");
  if (!(await hasta(() => !!document.querySelector(".app")))) throw new Error("la app no pintó");
  return a;
}

const ULTRA = '.cm-tog[data-tipo="ultracode"]';
const FAST = '.cm-tog[data-tipo="fast"]';
const PLAN = '[data-permiso="plan"]';

for (const idioma of ["es", "en"]) {
  const a = await abrir(idioma);
  const plan = idioma === "es" ? "Modo plan" : "Plan mode";
  try {
    for (const donde of ["pc", "cel"]) {
      const que = `${idioma} ${donde}`;
      await a.medida(donde);
      await a.cargar("lider-avisos");
      const antes = await a.ver();
      ok(antes.gestos === "" && !antes.palabras.length && antes.logos === 1, `${que}: sin modos, el logo solo`);
      await a.foto(`${que}-0-nada`.replace(" ", "-"));

      // Con el menú abierto (en el celular, la hoja tapa la caja) no arranca nada todavía.
      await a.abrirMenu();
      await a.clic(ULTRA);
      await espera(300);
      if (donde === "cel") ok((await a.ver()).gestos === "", `${que}: con la hoja abierta la animación espera`);
      await a.cerrarMenu();
      let v = await a.ver();
      ok(v.gestos === "equipo" && v.palabras.join() === "Ultracode" && v.iconos, `${que}: Ultracode, equipo con su palabra e ícono (${v.gestos}; ${v.palabras})`);
      ok(v.entra === "ultracode", `${que}: entra al cerrar el menú (${v.entra})`);
      ok(v.logos === 3, `${que}: tres logos (${v.logos})`);
      ok(v.alto === antes.alto && v.campo >= antes.campo - 2, `${que}: la caja no cambia de alto ni se achica el campo (${antes.alto}→${v.alto}, ${antes.campo}→${v.campo})`);
      await espera(600);
      await a.foto(`${idioma}-${donde}-1-ultracode`);

      await a.tocar(ULTRA);
      await a.tocar(FAST);
      v = await a.ver();
      ok(v.gestos === "estela" && v.palabras.join() === "Fast" && v.logos === 1 && v.piezas === 1, `${que}: Fast, cola de cometa (${v.gestos}; ${v.palabras})`);
      await espera(600);
      await a.foto(`${idioma}-${donde}-2-fast`);

      await a.tocar(ULTRA);
      v = await a.ver();
      ok(v.gestos === "equipo estela" && v.palabras.join() === "Ultracode,Fast" && v.adentro && v.sinPisarse && v.enElBoton && v.anchoLogo >= 11 && v.alto === antes.alto && v.campo >= antes.campo - 2, `${que}: los dos juntos, sin pisarse (${v.gestos}; ${v.palabras})`);
      await espera(600);
      await a.foto(`${idioma}-${donde}-3-los-dos`);
      await a.tema("claro");
      await espera(250);
      await a.foto(`${idioma}-${donde}-3-los-dos-claro`);
      await a.tema("grafito");

      await a.tocar(ULTRA);
      await a.tocar(FAST);
      v = await a.ver();
      ok(v.gestos === "" && !v.palabras.length && v.logos === 1 && v.piezas === 0 && v.alto === antes.alto, `${que}: al apagar vuelve como estaba`);

      await a.tocar(PLAN);
      await espera(500);
      v = await a.ver();
      ok(v.gestos === "plan" && !v.palabras.length && v.permiso.includes(plan) && v.piezas === 1, `${que}: modo plan, la lista (${v.gestos}; ${v.permiso})`);
      await a.foto(`${idioma}-${donde}-4-plan`);
      await a.tema("claro");
      await espera(250);
      await a.foto(`${idioma}-${donde}-4-plan-claro`);
      await a.tema("grafito");
      await a.tocar(ULTRA);
      await a.tocar(FAST);
      v = await a.ver();
      ok(v.palabras.join() === "Ultracode,Fast" && v.permiso.includes(plan) && v.piezas === 3 && v.adentro && v.sinPisarse, `${que}: los tres a la vez: equipo y lista, sin estela (${v.palabras}; ${v.piezas})`);
      await a.foto(`${idioma}-${donde}-5-todo`);

      // Un modelo que no puede: Fast prendido se apaga al elegirlo y el interruptor dice por qué.
      await a.cargar("lider-avisos");
      await a.tocar(FAST);
      await a.abrirMenu();
      await a.clic(".cm-todos");
      await espera(800);
      const elegido = await a.en(() => {
        const b = [...document.querySelectorAll('.cm-cuerpo button:not([disabled])')].find((x) => /Sonnet/.test(x.textContent));
        b?.click();
        return b?.textContent ?? null;
      });
      await espera(400);
      await a.clic('[role="alertdialog"] .prim, [role="dialog"][aria-modal="true"] .prim');
      await espera(500);
      if (await a.menuAbierto()) await a.cerrarMenu();
      v = await a.ver();
      ok(!!elegido && v.gestos === "" && !v.palabras.length, `${que}: con un Sonnet, Fast no queda (${elegido?.slice(0, 20)}; ${v.gestos})`);
      await a.abrirMenu();
      await a.clic(FAST);
      await espera(300);
      const no = await a.en((s) => ({ apagado: document.querySelector(s)?.getAttribute("aria-disabled"), icono: !!document.querySelector(`${s} svg`), aviso: document.querySelector(".esf-aviso")?.textContent ?? "" }), FAST);
      ok(no.apagado === "true" && no.icono && /Fast: /.test(no.aviso), `${que}: dice por qué (${no.aviso})`);
      await a.pantalla(`${idioma}-${donde}-6-no-puede`);
      await a.cerrarMenu();

      // El motor lo rechaza: no queda prendido y se lee el motivo.
      await a.cargar("lider-avisos", "rechazo-motor");
      await a.abrirMenu();
      await a.clic(ULTRA);
      await espera(400);
      const r = await a.en(() => ({ aviso: document.querySelector(".esf-aviso")?.textContent ?? "", prendido: document.querySelector('.cm-tog[data-tipo="ultracode"]')?.getAttribute("aria-pressed") }));
      ok(r.prendido === "false" && r.aviso.includes("Ultracode is not available"), `${que}: rechazo del motor con su motivo (${r.aviso})`);
      await a.pantalla(`${idioma}-${donde}-7-rechazo`);
      await a.cerrarMenu();
      v = await a.ver();
      ok(v.gestos === "" && !v.palabras.length, `${que}: y el logo no hace nada`);

      // Chat nuevo, de Claude y de ChatGPT.
      await a.cargar("lider-nuevo");
      await a.tocar(ULTRA);
      await a.tocar(FAST);
      v = await a.ver();
      ok(v.gestos === "equipo estela" && v.adentro, `${que}: en un chat nuevo se ven los dos (${v.gestos})`);
      await a.foto(`${idioma}-${donde}-8-nuevo`);
      await a.cargar("lider-nuevo", "solo-chatgpt");
      await a.abrirMenu();
      const botones = await a.en(() => [...document.querySelectorAll(".cm-tog")].map((b) => b.dataset.tipo).join());
      ok(botones === "fast", `${que}: en ChatGPT el único interruptor es Fast (${botones})`);
      await a.pantalla(`${idioma}-${donde}-9-chatgpt-menu`);
      await a.clic(FAST);
      await espera(250);
      await a.cerrarMenu();
      v = await a.ver();
      ok(v.gestos === "estela" && v.palabras.join() === "Fast", `${que}: Fast de ChatGPT, la cola (${v.gestos})`);
      await espera(600);
      await a.foto(`${idioma}-${donde}-9-chatgpt-fast`);

      // Dictando, el logo se va a la caja: en el botón no queda ni logo ni gesto, sólo las palabras.
      await a.cargar("lider-dictado", "grabando");
      await a.tocar(ULTRA);
      await a.tocar(FAST);
      await espera(500);
      v = await a.ver();
      ok(v.logos === 0 && v.piezas === 0 && v.palabras.length === 2 && v.sinPisarse, `${que}: dictando no hay dos logos (${v.logos} logos, ${v.piezas} piezas)`);
      await a.foto(`${idioma}-${donde}-10-dictando`);
    }

    await a.medida("cel");
    await a.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await a.cargar("lider-avisos");
    await a.tocar(ULTRA);
    await a.tocar(FAST);
    const andando = await a.en(() => document.querySelector(".caja-zona .ml").getAnimations({ subtree: true }).filter((x) => x.playState === "running").length);
    ok(andando === 0 && (await a.ver()).gestos === "equipo estela", `${idioma}: con movimiento reducido, puesto y quieto (${andando})`);
    await a.cdp("Emulation.setEmulatedMedia", { features: [] });

    // Los cuadros de los GIF (celular, en español): prender, mirar y apagar.
    if (FOTOS && idioma === "es") {
      for (const [gif, sel] of [["ultracode", ULTRA], ["fast", FAST], ["plan", PLAN]]) {
        await a.cargar("lider-avisos");
        let k = 0;
        const cuadro = () => a.foto(`gif-${gif}-${String(k++).padStart(3, "0")}`);
        for (let i = 0; i < 4; i++) await cuadro();
        await a.abrirMenu();
        await a.clic(sel);
        await espera(200);
        await a.cerrarMenu();
        for (let i = 0; i < 30; i++) await cuadro();
      }
    }
  } finally {
    await a.cerrar();
  }
}
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
