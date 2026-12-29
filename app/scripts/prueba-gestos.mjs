#!/usr/bin/env node
// Prueba de los gestos del visor con toques y mouse reales por CDP (412×915, 360×740 y 1920×1080): la tira que sigue al dedo, agarrarla a
// mitad de camino, pellizco, doble toque, impulso, borde que pasa a la otra, tirar para cerrar, imágenes largas, rueda, arrastre, doble clic,
// flechas y botones. Las cuentas puras, en tests/visor-zoom.test.ts.
//   npm run build && node scripts/prueba-gestos.mjs
//   FOTOS=<carpeta>   además deja las capturas (1920×1080 y celular, claro y oscuro)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

let puerto = 9300 + Math.floor(Math.random() * 500);
async function con({ W, H, dedo, tema = "oscuro", captura = "lider-imagenes", variante = "galeria", quieto = false, sinPdf = false }, probar) {
  const casa = mkdtempSync(path.join(os.tmpdir(), "trama-gestos-"));
  mkdirSync(path.join(casa, "estado"));
  const p = puerto++;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${p}`], {
    env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: "es", HILOS_FIXTURES: "1", HILOS_CAPTURA: captura, HILOS_VARIANTE: variante, HILOS_TEMA: tema, HILOS_TAM: `${W} ${H}`, HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(casa, "estado"), HILOS_PRUEBA_PERFIL: path.join(casa, "perfil"), HILOS_AGY: "/nonexistent/agy" },
    stdio: "ignore",
  });
  let ws = null;
  try {
    let url = null;
    for (let i = 0; i < 200 && !url; i++) {
      try {
        url = (await (await fetch(`http://127.0.0.1:${p}/json/list`)).json()).find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
      } catch {}
      if (!url) await espera(100);
    }
    if (!url) throw new Error("la app no abrió");
    ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    let n = 0;
    const pend = new Map();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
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
      for (let i = 0; i < 200; i++) {
        const v = await en(fn, ...args).catch(() => null);
        if (v) return v;
        await espera(50);
      }
      return null;
    };
    await cdp("Page.enable");
    await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
    // Como el Chrome de Android, que no trae visor de PDF.
    if (sinPdf) await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(Navigator.prototype, "pdfViewerEnabled", { get: () => false })` });
    await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: !!dedo });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: !!dedo, maxTouchPoints: 5 });
    if (quieto) await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await cdp("Page.reload");

    const toque = (type, puntos = []) => cdp("Input.dispatchTouchEvent", { type, touchPoints: puntos });
    const raton = (type, x, y, extra = {}) => cdp("Input.dispatchMouseEvent", { type, x, y, ...extra });
    const tocar = async (x, y) => {
      await toque("touchStart", [{ x, y }]);
      await toque("touchEnd");
    };
    const clic = async (x, y, clickCount = 1) => {
      await raton("mousePressed", x, y, { button: "left", buttons: 1, clickCount });
      await raton("mouseReleased", x, y, { button: "left", clickCount });
    };
    /** Un dedo de (x,y) a (x+dx,y+dy). `quietoAlFinal`: frena antes de soltar (sin envión). `soltar` falso lo deja apoyado. */
    const arrastrar = async (x, y, dx, dy, { pasos = 10, quietoAlFinal = false, soltar = true } = {}) => {
      await toque("touchStart", [{ x, y }]);
      for (let i = 1; i <= pasos; i++) {
        await toque("touchMove", [{ x: x + (dx * i) / pasos, y: y + (dy * i) / pasos }]);
        await espera(16);
      }
      if (quietoAlFinal) await espera(130);
      if (soltar) await toque("touchEnd");
    };
    const pellizcar = async (de, a, x = W / 2, y = H / 2) => {
      const dos = (d) => [{ x: x - d / 2, y, id: 1 }, { x: x + d / 2, y, id: 2 }];
      await toque("touchStart", dos(de));
      for (let i = 1; i <= 10; i++) await toque("touchMove", dos(de + ((a - de) * i) / 10));
      await toque("touchEnd");
    };
    const tecla = async (key, vk) => {
      await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code: key, windowsVirtualKeyCode: vk });
      await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: vk });
    };
    const rueda = (x, y, deltaY, ctrl = false) => raton("mouseWheel", x, y, { deltaX: 0, deltaY, modifiers: ctrl ? 2 : 0 });
    /** La foto que se mira y el estado del visor, ya quieto. */
    const ver = async () => {
      await espera(80);
      await hasta(() => !document.querySelector(".visor-img") || (!!document.querySelector(".visor-img-hoja[data-actual] .visor-img-foto[data-lista]") && !document.querySelector(".visor-img[data-moviendo]")));
      await espera(60);
      return en(leer);
    };
    const leer = () => {
      const v = document.querySelector(".visor-img");
      if (!v) return null;
      const f = v.querySelector(".visor-img-hoja[data-actual] .visor-img-foto");
      const r = f?.getBoundingClientRect();
      return {
        lugar: v.querySelector(".visor-img-lugar")?.textContent ?? null,
        x: r?.left ?? 0,
        y: r?.top ?? 0,
        w: r?.width ?? 0,
        h: r?.height ?? 0,
        natural: f ? `${f.naturalWidth}x${f.naturalHeight}` : "",
        limpio: v.hasAttribute("data-limpio"),
        sigue: v.querySelector(".visor-img-escena")?.dataset.sigue ?? "",
        pct: v.querySelector(".visor-img-pct")?.textContent ?? "",
        barra: v.querySelector(".visor-img-barra").getBoundingClientRect().bottom,
      };
    };
    /** Cuántas fotos se ven ahora (con algo adentro de la pantalla). */
    const visibles = () => en(() => [...document.querySelectorAll(".visor-img-foto")].filter((i) => ((r) => r.right > 4 && r.left < innerWidth - 4 && i.complete)(i.getBoundingClientRect())).length);
    const captura_ = async (nombre) => {
      if (!fotos) return;
      await espera(450);
      const r = await cdp("Page.captureScreenshot", { format: "png" });
      writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
    };
    await probar({ W, H, cdp, en, hasta, toque, raton, tocar, clic, arrastrar, pellizcar, tecla, rueda, ver, leer, visibles, captura: captura_ });
  } finally {
    ws?.close();
    app.kill();
    await espera(300);
    rmSync(casa, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

/** Deja en el chat un grupo propio de fotos inventadas (dibujadas en la página) y abre la primera. */
async function galeria(a, dedo) {
  await a.hasta(() => !!document.querySelector(".yo button.miniatura img"));
  await espera(900);
  await a.en(() => {
    document.querySelector(".app").classList.remove("pointer-events-none");
    const dibujo = (w, h, tono, nombre) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d");
      g.fillStyle = `hsl(${tono} 40% 90%)`;
      g.fillRect(0, 0, w, h);
      const paso = Math.min(w, h) / 9;
      g.font = `600 ${paso * 0.42}px sans-serif`;
      g.textBaseline = "middle";
      // Renglones numerados: se ve por dónde se va en una larga y si el texto se lee.
      for (let y = 0, k = 1; y < h; y += paso, k++) {
        for (let x = 0; x < w; x += Math.max(w / Math.max(1, Math.round(w / h)), paso * 6)) {
          g.fillStyle = `hsl(${tono} 55% ${k % 2 ? 36 : 46}%)`;
          g.fillRect(x + paso * 0.2, y + paso * 0.15, paso * 5, paso * 0.7);
          g.fillStyle = "#fff";
          g.fillText(`${nombre} · renglón ${k}`, x + paso * 0.45, y + paso * 0.5);
        }
      }
      return c.toDataURL("image/jpeg", 0.9);
    };
    const srcs = [dibujo(1600, 1200, 210, "Foto A"), dibujo(4000, 3000, 140, "Foto B"), dibujo(1080, 9000, 20, "Página"), dibujo(1080, 2400, 280, "Captura"), dibujo(6000, 1200, 50, "Panorama"), dibujo(1600, 1200, 330, "Foto C")];
    const b = document.querySelector(".yo button.miniatura");
    const grupo = b.parentElement;
    grupo.setAttribute("data-galeria", "");
    for (const otro of [...grupo.querySelectorAll("[data-foto]")]) if (otro !== b) otro.remove();
    b.querySelector("img").src = srcs[0];
    for (const src of srcs.slice(1)) {
      const x = b.cloneNode(true);
      x.querySelector("img").src = src;
      grupo.appendChild(x);
    }
    b.scrollIntoView({ block: "center" });
  });
  await espera(400);
  const c = await a.en(() => {
    const r = document.querySelector(".yo button.miniatura").getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (dedo) await a.tocar(c.x, c.y);
  else await a.clic(c.x, c.y);
  return a.ver();
}

const cerca = (a, b, t = 2) => Math.abs(a - b) <= t;

// --- El dedo ------------------------------------------------------------------------------------------------------------
for (const [W, H] of [[412, 915], [360, 740]]) {
  const q = `${W}×${H}`;
  await con({ W, H, dedo: true }, async (a) => {
    const cx = W / 2;
    const cy = H / 2;
    let v = await galeria(a, true);
    ok(v?.lugar === "1 de 6" && cerca(v.w, W), `${q}: abre entera a todo el ancho (${v?.lugar}, ${Math.round(v?.w)} px)`);
    await a.captura(`celular-${W}-oscuro-foto`);

    // Mientras se arrastra se ven las dos.
    await a.arrastrar(W * 0.85, cy, -W * 0.5, 0, { soltar: false, quietoAlFinal: true });
    const medio = await a.en(a.leer);
    ok((await a.visibles()) === 2 && cerca(medio.x, v.x - W * 0.5, 14), `${q}: arrastrando se ven las dos y la foto sigue al dedo (${Math.round(medio.x)} px)`);
    await a.captura(`celular-${W}-oscuro-deslizando`);
    await a.toque("touchEnd");
    v = await a.ver();
    ok(v.lugar === "2 de 6" && cerca(v.x, 0), `${q}: al soltar termina el recorrido (${v.lugar})`);

    // Extremo: resistencia.
    await a.arrastrar(W * 0.1, cy, W * 0.75, 0);
    v = await a.ver();
    await a.arrastrar(W * 0.1, cy, W * 0.6, 0, { soltar: false, quietoAlFinal: true });
    const tope = await a.en(a.leer);
    ok(v.lugar === "1 de 6" && tope.x > 20 && tope.x < W * 0.4, `${q}: en la primera cede poco (${Math.round(tope.x)} de ${Math.round(W * 0.6)} px)`);
    await a.toque("touchEnd");
    v = await a.ver();
    ok(v.lugar === "1 de 6" && cerca(v.x, 0), `${q}: y vuelve`);

    // Agarrarla a mitad de camino: se queda bajo el dedo.
    await a.arrastrar(W * 0.85, cy, -W * 0.45, 0);
    await espera(40);
    await a.toque("touchStart", [{ x: cx, y: cy }]);
    const agarrada = await a.en(a.leer);
    await espera(200);
    const sostenida = await a.en(a.leer);
    ok(agarrada.x > 3 && cerca(agarrada.x, sostenida.x, 1), `${q}: agarrada a mitad de la animación se queda quieta (${Math.round(agarrada.x)} → ${Math.round(sostenida.x)} px)`);
    await a.toque("touchEnd");
    v = await a.ver();
    ok(v.lugar === "2 de 6" && cerca(v.x, 0) && !v.limpio, `${q}: soltarla sin mover la deja llegar, sin contar como toque (${v.lugar})`);
    await a.arrastrar(W * 0.85, cy, -W * 0.45, 0, { pasos: 5 });
    await a.arrastrar(W * 0.85, cy, -W * 0.45, 0, { pasos: 5 });
    v = await a.ver();
    ok(v.lugar === "4 de 6", `${q}: dos tirones seguidos pasan dos (${v.lugar})`);
    ok(cerca(v.w / v.h, 1080 / 2400, 0.01) && v.h < H && v.sigue === "", `${q}: una captura de celular entera abre entera (${Math.round(v.w)}×${Math.round(v.h)})`);
    await a.arrastrar(W * 0.15, cy, W * 0.6, 0);
    v = await a.ver();

    // La larga: a todo el ancho y desde arriba; se recorre como una página.
    ok(v.lugar === "3 de 6" && cerca(v.w, W) && cerca(v.y, v.barra, 14) && v.sigue === "alta", `${q}: 1080×9000 abre al ancho y desde arriba (${Math.round(v.w)} px, arriba ${Math.round(v.y)}, barra ${Math.round(v.barra)})`);
    await a.captura(`celular-${W}-oscuro-larga`);
    const arriba = v.y;
    await a.arrastrar(cx, H * 0.75, 0, -H * 0.4, { pasos: 6 });
    const soltada = await a.en(a.leer);
    v = await a.ver();
    ok(v.lugar === "3 de 6" && v.y < arriba - H * 0.35, `${q}: el dedo la recorre (${Math.round(arriba)} → ${Math.round(v.y)})`);
    ok(v.y < soltada.y - 30, `${q}: y sigue con impulso después de soltar (${Math.round(soltada.y)} → ${Math.round(v.y)})`);
    await a.tocar(cx, cy);
    ok(await a.hasta(() => document.querySelector(".visor-img").hasAttribute("data-limpio")), `${q}: un toque esconde la barra`);
    const igual = await a.ver();
    ok(cerca(igual.w, v.w) && cerca(igual.y, v.y), `${q}: sin cerrar ni mover nada`);
    await a.tocar(cx, cy);
    ok(await a.hasta(() => !document.querySelector(".visor-img").hasAttribute("data-limpio")), `${q}: otro la trae`);
    await espera(350);
    await a.en(() => document.querySelector('.visor-img [data-accion="ajustar"]').click());
    v = await a.ver();
    ok(v.h <= H && v.w < W * 0.6 && v.sigue === "", `${q}: «Ajustar» la muestra entera (${Math.round(v.w)}×${Math.round(v.h)})`);
    await a.arrastrar(W * 0.85, cy, -W * 0.6, 0);
    v = await a.ver();
    ok(v.lugar === "4 de 6", `${q}: desde la larga se pasa de costado (${v.lugar})`);
    await a.arrastrar(W * 0.85, cy, -W * 0.6, 0);
    v = await a.ver();
    ok(v.lugar === "5 de 6" && v.w > W * 1.5 && cerca(v.x, 0, 3) && v.sigue === "ancha", `${q}: la panorámica abre desde la izquierda y sigue (${Math.round(v.w)} px)`);
    await a.captura(`celular-${W}-oscuro-panoramica`);
    await a.arrastrar(W * 0.85, cy, -W * 0.6, 0, { quietoAlFinal: true });
    v = await a.ver();
    ok(v.lugar === "5 de 6" && v.x < -W * 0.4, `${q}: el dedo la recorre de costado sin cambiar de foto (${Math.round(v.x)})`);

    // Doble toque y pellizco, en la foto B.
    await a.en(() => document.querySelector('.visor-img-nav[data-lado="anterior"]').click());
    for (let i = 0; i < 3; i++) {
      await a.ver();
      await a.en(() => document.querySelector('.visor-img-nav[data-lado="anterior"]').click());
    }
    let casa = await a.ver();
    ok(casa.lugar === "1 de 6", `${q}: los botones de al lado pasan (${casa.lugar})`);
    await a.en(() => document.querySelector('.visor-img-nav[data-lado="siguiente"]').click());
    casa = await a.ver();
    const punto = { x: W * 0.25, y: casa.y + casa.h * 0.3 };
    await a.tocar(punto.x, punto.y);
    await a.tocar(punto.x, punto.y);
    v = await a.ver();
    const antes = (punto.x - casa.x) / casa.w;
    const despues = (punto.x - v.x) / v.w;
    ok(v.w > casa.w * 2 && cerca(antes, despues, 0.03) && !v.limpio, `${q}: dos toques agrandan en ese punto (${Math.round(casa.w)} → ${Math.round(v.w)})`);
    await a.tocar(punto.x, punto.y);
    await a.tocar(punto.x, punto.y);
    v = await a.ver();
    ok(cerca(v.w, casa.w) && cerca(v.x, casa.x), `${q}: otros dos la vuelven`);
    await a.pellizcar(60, W * 0.8);
    v = await a.ver();
    ok(v.w > casa.w * 3 && v.lugar === "2 de 6", `${q}: el pellizco agranda (${v.pct})`);
    await a.tocar(punto.x, punto.y);
    await a.tocar(punto.x, punto.y);
    await a.ver();
    // Achicar de más: rebota hasta entera.
    await a.toque("touchStart", [{ x: cx - 150, y: cy, id: 1 }, { x: cx + 150, y: cy, id: 2 }]);
    for (let i = 1; i <= 8; i++) await a.toque("touchMove", [{ x: cx - 150 + i * 15, y: cy, id: 1 }, { x: cx + 150 - i * 15, y: cy, id: 2 }]);
    const chica = await a.en(a.leer);
    await a.toque("touchEnd");
    v = await a.ver();
    ok(chica.w < casa.w * 0.95 && chica.w > casa.w * 0.4 && cerca(v.w, casa.w), `${q}: achicarla de más cede y rebota (${Math.round(chica.w)} → ${Math.round(v.w)})`);
    // Agrandar de más.
    await a.pellizcar(10, W * 0.9);
    await a.ver();
    await a.pellizcar(10, W * 0.9);
    v = await a.ver();
    ok(cerca(v.w, 4000 * 8, 40), `${q}: el tope de agrandar es 800 % (${v.pct})`);
    await a.en(() => document.querySelector('.visor-img [data-accion="ajustar"]').click());
    await a.ver();

    // Contra el borde, seguir deslizando pasa a la otra.
    await a.pellizcar(100, 200);
    v = await a.ver();
    let vueltas = 0;
    let movidas = 0;
    while ((await a.ver()).lugar === "2 de 6" && vueltas < 6) {
      const x = (await a.en(a.leer)).x;
      await a.arrastrar(W * 0.9, cy, -W * 0.7, 0, { quietoAlFinal: true });
      if ((await a.ver()).x < x - 10) movidas++;
      vueltas++;
    }
    v = await a.ver();
    ok(v.lugar === "3 de 6" && vueltas >= 2 && movidas >= 1, `${q}: agrandada, primero se corre y en el borde pasa (${v.lugar} tras ${vueltas} tirones)`);

    // Tirar para cerrar.
    await a.arrastrar(W * 0.15, cy, W * 0.6, 0);
    v = await a.ver();
    ok(v.lugar === "2 de 6" && cerca(v.w, casa.w), `${q}: al volver está como abre (${Math.round(v.w)} px)`);
    await a.arrastrar(cx, cy, 0, 60, { quietoAlFinal: true, soltar: false });
    const tirando = await a.en(a.leer);
    ok(tirando.y > v.y + 25 && tirando.w < v.w, `${q}: tirando hacia abajo acompaña al dedo (${Math.round(v.y)} → ${Math.round(tirando.y)})`);
    await a.toque("touchEnd");
    const vuelta = await a.ver();
    ok(!!vuelta && cerca(vuelta.y, v.y), `${q}: un tirón corto vuelve`);
    await a.arrastrar(cx, H * 0.3, 0, H * 0.35);
    ok(await a.hasta(() => !document.querySelector(".visor-img")), `${q}: uno largo la cierra`);
    const lados = await (async () => {
      await galeria(a, true);
      return a.en(() => [...document.querySelectorAll(".visor-img button")].filter((b) => b.getClientRects().length).map((b) => ((r) => Math.min(r.width, r.height))(b.getBoundingClientRect())));
    })();
    ok(lados.length >= 7 && lados.every((l) => l >= 40), `${q}: los ${lados.length} botones miden 40 px o más (mínimo ${Math.min(...lados)})`);
  });
}

// --- La computadora -----------------------------------------------------------------------------------------------------
await con({ W: 1920, H: 1080 }, async (a) => {
  let v = await galeria(a, false);
  await a.captura("computadora-oscuro-foto");
  const foto = v.w;
  await a.rueda(960, 540, 200);
  v = await a.ver();
  ok(v.lugar === "1 de 6" && cerca(v.w, foto), "computadora: la rueda con la foto entera no hace nada");
  const p = { x: 820, y: 460 };
  // Primero hasta que sobre para los dos lados (antes se queda centrada); desde ahí, lo que está bajo el puntero no se mueve.
  for (let i = 0; i < 3; i++) await a.rueda(960, 534, -120, true);
  let g = await a.ver();
  const antes = { x: (p.x - g.x) / g.w, y: (p.y - g.y) / g.h };
  await a.rueda(p.x, p.y, -120, true);
  g = await a.ver();
  ok(g.w > foto * 1.5 && cerca((p.x - g.x) / g.w, antes.x, 0.005) && cerca((p.y - g.y) / g.h, antes.y, 0.005), `computadora: Ctrl + rueda agranda hacia el puntero (${g.pct})`);
  await a.raton("mousePressed", 960, 540, { button: "left", buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 8; i++) await a.raton("mouseMoved", 960 - i * 20, 540 - i * 10, { button: "left", buttons: 1 });
  await a.raton("mouseReleased", 800, 460, { button: "left", clickCount: 1 });
  v = await a.ver();
  ok(v.lugar === "1 de 6" && v.x < g.x - 50, `computadora: arrastrar la mueve (${Math.round(g.x)} → ${Math.round(v.x)})`);
  await a.clic(960, 540, 1);
  await a.clic(960, 540, 2);
  v = await a.ver();
  ok(cerca(v.w, foto), `computadora: doble clic vuelve a ajustada (${Math.round(v.w)})`);
  await espera(600);
  await a.clic(960, 540, 1);
  await a.clic(960, 540, 2);
  v = await a.ver();
  ok(v.w > foto * 1.2, `computadora: y otro la agranda (${v.pct})`);
  await a.tecla("0", 48);
  await a.ver();

  // Los botones pasan con la misma transición.
  await a.en(() => document.querySelector('.visor-img-nav[data-lado="siguiente"]').click());
  await espera(70);
  ok((await a.visibles()) === 2, "computadora: con el botón se ven las dos mientras pasa");
  v = await a.ver();
  ok(v.lugar === "2 de 6", `computadora: botón siguiente (${v.lugar})`);
  await a.tecla("ArrowRight", 39);
  v = await a.ver();
  ok(v.lugar === "3 de 6" && cerca(v.w, 1080, 2) && v.sigue === "alta" && cerca(v.y, v.barra, 14), `computadora: 1080×9000 abre a tamaño real y desde arriba (${Math.round(v.w)} px)`);
  await a.captura("computadora-oscuro-larga");
  await a.rueda(960, 540, 600);
  const corrida = await a.ver();
  ok(cerca(corrida.y, v.y - 600, 2) && cerca(corrida.w, v.w), `computadora: la rueda la recorre (${Math.round(v.y)} → ${Math.round(corrida.y)})`);
  await a.tecla("PageDown", 34);
  v = await a.ver();
  ok(v.y < corrida.y - 500, "computadora: Av Pág también");
  await a.en(() => document.querySelector('.visor-img [data-accion="ajustar"]').click());
  v = await a.ver();
  ok(v.h < 1080 && v.w < 200, `computadora: «Ajustar» la muestra entera (${Math.round(v.w)}×${Math.round(v.h)})`);
  await a.tecla("ArrowLeft", 37);
  v = await a.ver();
  const lados = await a.en(() => [...document.querySelectorAll(".visor-img button")].filter((b) => b.getClientRects().length).map((b) => ((r) => Math.min(r.width, r.height))(b.getBoundingClientRect())));
  ok(lados.every((l) => l >= 40), `computadora: los ${lados.length} botones miden 40 px o más (mínimo ${Math.min(...lados)})`);
  await a.en(() => document.querySelector('.visor-img [data-accion="mas"]').click());
  await a.hasta(() => !!document.querySelector(".visor-img-menu"));
  await a.captura("computadora-oscuro-menu");
  await a.tecla("Escape", 27);
  ok(await a.hasta(() => !document.querySelector(".visor-img-menu") && !!document.querySelector(".visor-img")), "computadora: Esc cierra el menú y no el visor");
  await a.clic(150, 540);
  ok(await a.hasta(() => !document.querySelector(".visor-img")), "computadora: un clic al lado de la foto cierra");
});

// --- Movimiento reducido --------------------------------------------------------------------------------------------------
await con({ W: 412, H: 915, dedo: true, quieto: true }, async (a) => {
  await galeria(a, true);
  await a.arrastrar(340, 450, -250, 0);
  await espera(30);
  const v = await a.en(a.leer);
  ok(v.lugar === "2 de 6" && cerca(v.x, 0), "movimiento reducido: el dedo pasa igual, sin animación al soltar");
});

// --- Un PDF donde el navegador no lo dibuja ------------------------------------------------------------------------------
await con({ W: 360, H: 740, dedo: true, sinPdf: true, captura: "herramientas-resultados", variante: "archivo-pdf" }, async (a) => {
  ok(!!(await a.hasta(() => !!document.querySelector(".arch-sin"))), "sin visor de PDF no queda un recuadro vacío: dice que no se ve");
  const b = await a.en(() => [...document.querySelectorAll(".arch-sin a")].map((x) => ({ texto: x.textContent, alto: x.getBoundingClientRect().height, href: x.href.slice(0, 5), baja: x.download })));
  ok(b.length === 2 && b[0].texto === "Abrir PDF" && b[1].texto === "Descargar" && b[1].baja.endsWith(".pdf") && b.every((x) => x.alto >= 44 && x.href === "blob:"), `y ofrece abrirlo o descargarlo (${b.map((x) => x.texto).join(", ")})`);
  await a.captura("celular-360-oscuro-pdf-sin-visor");
});

// --- Capturas en claro, y los documentos -----------------------------------------------------------------------------------
if (fotos) {
  const video = path.join(os.tmpdir(), `trama-gestos-${process.pid}.webm`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=10", "-t", "2", "-c:v", "libvpx", video]);
  const datos = readFileSync(video).toString("base64");
  rmSync(video, { force: true });
  for (const [de, W, H, dedo] of [["computadora", 1920, 1080, false], ["celular-412", 412, 915, true]]) {
    await con({ W, H, dedo, tema: "claro" }, async (a) => {
      await galeria(a, dedo);
      await a.captura(`${de}-claro-foto`);
      if (dedo) {
        await a.arrastrar(W * 0.85, H / 2, -W * 0.5, 0, { soltar: false, quietoAlFinal: true });
        await a.captura(`${de}-claro-deslizando`);
        await a.toque("touchEnd");
      } else await a.en(() => document.querySelector('.visor-img-nav[data-lado="siguiente"]').click());
      await a.ver();
      await a.en(() => document.querySelector('.visor-img-nav[data-lado="siguiente"]').click());
      await a.ver();
      await a.captura(`${de}-claro-larga`);
    });
    for (const tema of ["oscuro", "claro"]) {
      for (const tipo of ["texto", "pdf", "md", "video"]) {
        await con({ W, H, dedo, tema, captura: "herramientas-resultados", variante: `archivo-${tipo}` }, async (a) => {
          ok(!!(await a.hasta(() => !!document.querySelector('.visor-img:not([data-tipo="imagen"]) .arch-c > :not(.visor-estado)'))), `${de} ${tema}: ${tipo} abre en el mismo marco`);
          if (tipo === "video") await a.en((d) => (document.querySelector(".arch-video").src = `data:video/webm;base64,${d}`), datos);
          await espera(900);
          await a.captura(`${de}-${tema}-${tipo}`);
        });
      }
    }
  }
}

console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
