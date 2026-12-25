#!/usr/bin/env node
// Contestar desde «Tablero» adentro de Misión, en un celular de mentira (412×915, con el dedo): tocar una foto la agranda y no contesta, se
// escribe otra respuesta, «Deshacer» vuelve atrás, nada se sale de costado, y «sugerida» se lee (4,5:1 contra lo que de verdad quedó pintado) en
// oscuro, claro y con un fondo elegido, también con el botón apretado. Datos inventados: no toca el tablero ni `pa`.
//   npm run build && node scripts/prueba-mision-tablero.mjs      FOTOS=<archivo.png> deja las capturas una al lado de la otra
// Requiere ImageMagick (`magick`).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const [ANCHO, ALTO] = [412, 915];
const taller = mkdtempSync(path.join(os.tmpdir(), "trama-mision-tablero-"));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};
let puertos = 9300 + Math.floor(Math.random() * 500);

async function abrir(variante) {
  const tmp = mkdtempSync(path.join(taller, "app-"));
  const puerto = puertos++;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`, `--ozone-override-screen-size=${ANCHO * 2},${ALTO * 2}`], {
    env: { ...process.env, HILOS_CAPTURA: "mision", HILOS_VARIANTE: variante, HILOS_TACTIL: "1", HILOS_CAPTURA_MS: "200000", HILOS_PRUEBA: "200", HILOS_IDIOMA: "es", HILOS_STATE: path.join(tmp, "estado"), HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), PA_STATE: path.join(tmp, "pa"), HILOS_TABLERO: "/bin/false", HILOS_AGY: "/nonexistent/agy" },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 150 && !url; i++) {
    try {
      url = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) throw new Error("la app no abrió el puerto de CDP");
  const ws = new WebSocket(url);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id) pend.get(m.id)?.(m), pend.delete(m.id);
  });
  const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, ...args) => {
    for (let i = 0; i < 80; i++) {
      if (await en(fn, ...args).catch(() => null)) return true;
      await espera(100);
    }
    return false;
  };
  for (const d of ["Page", "DOM", "CSS", "Runtime"]) await cdp(`${d}.enable`);
  await cdp("Emulation.setDeviceMetricsOverride", { width: ANCHO, height: ALTO, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await hasta(() => location.protocol === "file:" && document.readyState === "complete" && !!document.querySelector(".app"));
  const a = {
    cdp, en, hasta,
    /** Recarga con ese tema y ese fondo, y entra a Misión > Tablero. */
    async poner(tema, fondo) {
      const url = await en((tema, fondo) => {
        const q = new URLSearchParams(location.search);
        q.set("tema", tema);
        window.__vieja = true;
        localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }));
        if (fondo) localStorage.setItem("trama.fondo", JSON.stringify({ id: fondo, paso: "mucha", v: 2 }));
        else localStorage.removeItem("trama.fondo");
        return `file://${location.pathname}?${q}`;
      }, tema, fondo);
      await cdp("Page.navigate", { url });
      await hasta(() => !window.__vieja && document.readyState === "complete" && !!document.querySelector(".app"));
      for (let i = 0; i < 40 && !(await en(() => !!document.querySelector(".ms .panel-tablero .ptab-card"))); i++) {
        await en(() => {
          // La Misión espera dormida al costado del chat: hasta traerla, sus botones existen pero están afuera de la pantalla.
          const visible = (e) => !!e && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().left >= 0 && e.getBoundingClientRect().right <= innerWidth;
          const panel = document.querySelector(".ms")?.getBoundingClientRect();
          if (!panel || panel.left > 1) return document.querySelector('.filo[data-lado="mision"]')?.click();
          const b = [...document.querySelectorAll(".ms button")].find((x) => visible(x) && x.matches(".ms-link") && /tablero/i.test(x.textContent));
          // Las otras preguntas están adentro de «Tu turno», que arranca plegado.
          const turno = [...document.querySelectorAll('.ms [aria-expanded="false"]')].find((x) => visible(x) && /tu turno/i.test(`${x.textContent} ${x.getAttribute("aria-label")} ${x.closest("section, header")?.textContent}`));
          (b ?? turno)?.click();
        });
        await espera(400);
      }
      if (!(await en(() => !!document.querySelector(".ms .panel-tablero .ptab-card")))) {
        const f = path.join(os.tmpdir(), "mision-tablero-falla.png");
        writeFileSync(f, await a.captura());
        throw new Error(`no se llegó al Tablero de Misión (${f}): ${await en(() => [...document.querySelectorAll(".ms button")].map((b) => `${b.className}«${b.textContent}»${b.getAttribute("aria-expanded") ?? ""}`).join(" "))}`);
      }
      await en(() => document.fonts.ready.then(() => true));
      await hasta(() => !document.querySelector('.fp-marco[data-estado="cargando"]') || document.querySelectorAll('.fp-marco[data-estado="lista"]').length > 0);
      await espera(600);
    },
    async tocar(sel, n = 0) {
      await en((sel, n) => document.querySelectorAll(sel)[n].scrollIntoView({ block: "center" }), sel, n);
      await espera(250);
      const p = await en((sel, n) => {
        const r = document.querySelectorAll(sel)[n].getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, sel, n);
      // Lo que de verdad está arriba en ese punto: si algo lo tapa, el toque no llega y la prueba lo dice.
      const tapa = await en((sel, n, p) => {
        const e = document.elementFromPoint(p.x, p.y);
        return document.querySelectorAll(sel)[n].contains(e) ? null : `${e?.tagName}.${e?.getAttribute("class")} en ${Math.round(p.x)},${Math.round(p.y)}`;
      }, sel, n, p);
      if (tapa) ok(false, `${sel} está tapado por ${tapa}`);
      for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 });
      await espera(400);
    },
    captura: async () => Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"),
    async forzar(estados) {
      const raizDom = (await cdp("DOM.getDocument", { depth: 0 })).result.root.nodeId;
      const { nodeId } = (await cdp("DOM.querySelector", { nodeId: raizDom, selector: ".ptab-op[data-sugerida]" })).result;
      await cdp("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: estados });
      await espera(350);
    },
    cerrar: () => (ws.close(), app.kill()),
  };
  return a;
}

const lin = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const luz = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
/** El color de la letra de «sugerida» contra los píxeles que tiene detrás (con la letra escondida): el peor. */
async function contraste(a) {
  const d = await a.en(() => {
    const e = document.querySelector(".ptab-sug");
    e.scrollIntoView({ block: "center" });
    const g = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d");
    g.fillStyle = getComputedStyle(e).color;
    g.fillRect(0, 0, 1, 1);
    e.style.setProperty("color", "transparent", "important");
    const r = e.getBoundingClientRect();
    return { c: [...g.getImageData(0, 0, 1, 1).data].slice(0, 3), x: r.x, y: r.y, w: r.width, h: r.height };
  });
  await espera(150);
  const png = await a.captura();
  await a.en(() => document.querySelector(".ptab-sug").style.removeProperty("color"));
  const caja = `${Math.round(d.w * 2 - 24)}x${Math.round(d.h)}+${Math.round(d.x * 2 + 12)}+${Math.round(d.y * 2 + d.h / 2)}`;
  const px = execFileSync("magick", ["png:-", "-crop", caja, "+repage", "-depth", "8", "rgb:-"], { input: png, maxBuffer: 1 << 26 });
  let peor = 99;
  for (let i = 0; i < px.length; i += 3) {
    const [x, y] = [luz(d.c), luz([px[i], px[i + 1], px[i + 2]])];
    peor = Math.min(peor, (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05));
  }
  return peor;
}

const capturas = [];
const guardar = async (a, nombre) => {
  const f = path.join(taller, `${nombre}.png`);
  writeFileSync(f, await a.captura());
  capturas.push(f);
};

async function comoSeUsa() {
  const a = await abrir("fotos");
  try {
    for (const [tema, fondo] of [["grafito", null], ["claro", null], ["grafito", "aurora"], ["claro", "aurora"]]) {
      await a.poner(tema, fondo);
      const que = `${tema}${fondo ? ` con fondo ${fondo}` : ""}`;
      if (!fondo) await guardar(a, `1-${tema}`);
      const suelto = await contraste(a);
      await a.forzar(["hover", "active", "focus", "focus-visible"]);
      const apretado = await contraste(a);
      await a.forzar([]);
      ok(suelto >= 4.5 && apretado >= 4.5, `${que}: «sugerida» da ${suelto.toFixed(1)}:1 y, apretado, ${apretado.toFixed(1)}:1`);
      ok(await a.en(() => { const s = document.querySelector(".ptab-scroll"); return s.scrollWidth <= s.clientWidth; }), `${que}: nada se sale de costado`);
    }
    await a.poner("grafito", null);
    ok(await a.en(() => document.querySelectorAll('.ptab-card .fp-marco[data-estado="lista"]').length > 0), "las fotos de las opciones se ven");
    const aire = await a.en(() => {
      const c = [...document.querySelectorAll(".ptab-cab")].find((x) => x.querySelector(".ptab-estado"));
      return c ? c.querySelector(".ptab-estado").getBoundingClientRect().top - c.querySelector(".ptab-tit").getBoundingClientRect().bottom : 0;
    });
    ok(aire <= 4, `entre el título y el proyecto quedan ${aire.toFixed(0)} px`);
    const chicos = await a.en(() => [...document.querySelectorAll(".ptab-otra :is(textarea, button), .ptab-op")].filter((e) => e.getBoundingClientRect().height < 43.5).length);
    ok(chicos === 0, "todo lo que contesta mide 44 px o más");
    await a.tocar(".fp-ver");
    ok(await a.hasta(() => [...document.querySelectorAll('[role="dialog"]')].some((d) => d.getClientRects().length && d.querySelector("img"))), "tocar la foto la agranda");
    ok(await a.en(() => !document.querySelector(".ptab-hecha")), "y no contesta");
    const grande = await a.en(() => {
      const d = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.getClientRects().length && d.querySelector("img"));
      const r = d?.getBoundingClientRect();
      return r ? [r.width, r.height] : [0, 0];
    });
    ok(grande[0] >= ANCHO - 40 && grande[1] >= ALTO / 2, `la foto grande usa la pantalla (${grande.map(Math.round).join("×")})`);
  } finally {
    a.cerrar();
  }
}

async function contestar() {
  const a = await abrir("fotos");
  try {
    for (const tema of ["grafito", "claro"]) {
      await a.poner(tema, null);
      const cuantas = () => a.en(() => document.querySelectorAll(".ptab-otra").length);
      const antes = await cuantas();
      await a.tocar(".ptab-otra textarea");
      ok(await a.en(() => document.activeElement?.matches(".ptab-otra textarea")), `${tema}: el campo toma el foco`);
      await a.cdp("Input.insertText", { text: "Mejor las dos, pero la semana que viene" });
      await espera(200);
      await a.tocar(".ptab-mandar");
      ok(await a.hasta(() => /semana que viene/.test(document.querySelector(".ptab-hecha")?.textContent ?? "")), `${tema}: lo escrito se mandó y se puede deshacer`);
      ok((await cuantas()) === antes - 1, `${tema}: la contestada sale de la lista`);
      const barra = await a.en(() => { const r = document.querySelector(".ptab-deshacer").getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth && r.height >= 43.5; });
      ok(barra, `${tema}: «Deshacer» entra entero en la pantalla`);
      await guardar(a, `2-${tema}`);
      await a.tocar(".ptab-deshacer");
      ok(await a.hasta((n) => !document.querySelector(".ptab-hecha") && document.querySelectorAll(".ptab-otra").length === n, antes), `${tema}: «Deshacer» la trae de vuelta`);
      ok(await a.en(() => [...document.querySelectorAll(".ptab-otra textarea")].some((x) => /semana que viene/.test(x.value))), `${tema}: con lo que se había escrito`);
    }
  } finally {
    a.cerrar();
  }
}

await Promise.all([comoSeUsa, contestar].map((f) => f().catch((e) => ok(false, `${f.name}: ${e.message}`))));
if (process.env.FOTOS) {
  const sale = path.resolve(process.env.FOTOS);
  mkdirSync(path.dirname(sale), { recursive: true });
  execFileSync("magick", [...capturas.sort(), "-bordercolor", "#808080", "-border", "4", "+append", sale]);
  console.log(`capturas: ${sale}`);
}
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
