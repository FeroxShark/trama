#!/usr/bin/env node
// Mide el deslizamiento de una foto a otra en el visor, cuadro por cuadro, con toques reales por CDP (412×915 y 360×740, fotos chicas y
// de 12 megapíxeles): cuántos cuadros muestran dos fotos a la vez, cuántos ninguna, el salto de posición al soltar y el tiempo por cuadro.
//   npm run build && node scripts/medir-visor.mjs
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let puerto = 9300 + Math.floor(Math.random() * 500);

async function medir(W, H, grande) {
  const casa = mkdtempSync(path.join(os.tmpdir(), "trama-medir-visor-"));
  mkdirSync(path.join(casa, "estado"));
  const p = puerto++;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${p}`], {
    env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: "es", HILOS_FIXTURES: "1", HILOS_CAPTURA: "lider-imagenes", HILOS_VARIANTE: "galeria", HILOS_TAM: `${W} ${H}`, HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(casa, "estado"), HILOS_PRUEBA_PERFIL: path.join(casa, "perfil"), HILOS_AGY: "/nonexistent/agy" },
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
    const hasta = async (fn) => {
      for (let i = 0; i < 200; i++) {
        if (await en(fn).catch(() => null)) return true;
        await espera(50);
      }
      return false;
    };
    await cdp("Page.enable");
    await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
    await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: true });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await cdp("Page.reload");
    if (!(await hasta(() => !!document.querySelector(".yo button.miniatura img")))) throw new Error("el chat no apareció");
    await espera(900);
    // Un grupo propio de cuatro fotos distintas, de 12 megapíxeles o chicas, con el primer botón (el que sí abre el visor).
    await en(async (grande) => {
      document.querySelector(".app").classList.remove("pointer-events-none");
      const [w, h] = grande ? [4000, 3000] : [800, 600];
      const ruido = document.createElement("canvas");
      ruido.width = ruido.height = 256;
      const rg = ruido.getContext("2d");
      const px = rg.createImageData(256, 256);
      for (let i = 0; i < px.data.length; i += 4) (px.data[i] = px.data[i + 1] = px.data[i + 2] = Math.random() * 255), (px.data[i + 3] = 40);
      rg.putImageData(px, 0, 0);
      const fotos = [20, 130, 220, 300].map((tono, k) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g = c.getContext("2d");
        g.fillStyle = `hsl(${tono} 55% 45%)`;
        g.fillRect(0, 0, w, h);
        g.fillStyle = g.createPattern(ruido, "repeat");
        g.fillRect(0, 0, w, h);
        g.fillStyle = "#fff";
        g.font = `bold ${h / 3}px sans-serif`;
        g.fillText(String(k + 1), w * 0.4, h * 0.6);
        return c.toDataURL("image/jpeg", 0.9);
      });
      const b = document.querySelector(".yo button.miniatura");
      const grupo = b.parentElement;
      grupo.setAttribute("data-galeria", "");
      for (const otro of [...grupo.querySelectorAll("[data-foto]")]) if (otro !== b) otro.remove();
      b.querySelector("img").src = fotos[0];
      for (const src of fotos.slice(1)) {
        const x = b.cloneNode(true);
        x.querySelector("img").src = src;
        grupo.appendChild(x);
      }
      b.scrollIntoView({ block: "center" });
    }, grande);
    await espera(500);
    const toque = (type, puntos = []) => cdp("Input.dispatchTouchEvent", { type, touchPoints: puntos });
    const c = await en(() => {
      const r = document.querySelector(".yo button.miniatura").getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await toque("touchStart", [c]);
    await toque("touchEnd");
    if (!(await hasta(() => !!document.querySelector(".visor-img img")))) throw new Error("el visor no abrió");
    await espera(900);
    const deslizar = async () => {
      const y = H / 2;
      const x0 = W * 0.8;
      await toque("touchStart", [{ x: x0, y }]);
      for (let i = 1; i <= 14; i++) {
        await toque("touchMove", [{ x: x0 - (W * 0.6 * i) / 14, y }]);
        await espera(16);
      }
      await en(() => (window.__soltado = performance.now()));
      await toque("touchEnd");
    };
    // Uno para quedar en el medio; el segundo se mide.
    await deslizar();
    await espera(900);
    await en(() => {
      window.__cuadros = [];
      const ids = new Map();
      const paso = (t) => {
        const fotos = [...document.querySelectorAll(".visor-img img")].flatMap((i) => {
          const r = i.getBoundingClientRect();
          const visto = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
          if (visto < 1 || r.width < 60 || !i.complete || getComputedStyle(i).opacity === "0") return [];
          if (!ids.has(i)) ids.set(i, ids.size);
          return [{ id: ids.get(i), x: r.left + r.width / 2, src: i.src.slice(-60) }];
        });
        window.__cuadros.push({ t, ahora: performance.now(), fotos });
        if (window.__cuadros.length < 240) requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    });
    await espera(120);
    await deslizar();
    await espera(1200);
    const { cuadros, soltado } = await en(() => ({ cuadros: window.__cuadros, soltado: window.__soltado }));
    const dos = cuadros.filter((q) => q.fotos.length >= 2).length;
    const ninguna = cuadros.filter((q) => !q.fotos.length).length;
    // La posición de cada FOTO (por sus bytes, no por el elemento: si se desmonta y aparece en otro lado, es un salto).
    let salto = 0;
    let apariciones = 0;
    const antes = new Map();
    for (const [k, q] of cuadros.entries()) {
      for (const f of q.fotos) {
        const a = antes.get(f.src);
        if (q.ahora >= soltado - 40) {
          if (a && a.k === k - 1) salto = Math.max(salto, Math.abs(f.x - a.x));
          // Una foto que aparece de la nada metida más de un cuarto de pantalla (no entró por el costado).
          else if ((!a || a.k < k - 1) && Math.abs(f.x - W / 2) < W * 0.25) apariciones++;
        }
        antes.set(f.src, { k, x: f.x });
      }
    }
    const dts = cuadros.slice(1).map((q, k) => q.t - cuadros[k].t).sort((a, b) => a - b);
    const en_ = (f) => dts[Math.min(dts.length - 1, Math.floor(dts.length * f))]?.toFixed(1);
    console.log(
      `${W}×${H} ${grande ? "12 MP " : "chicas"}: cuadros ${cuadros.length}, con dos fotos ${dos}, sin foto ${ninguna}, apariciones de golpe ${apariciones}, ` +
        `salto máx al soltar ${salto.toFixed(0)} px, ms/cuadro mediana ${en_(0.5)} p95 ${en_(0.95)} máx ${en_(1)}`,
    );
  } finally {
    ws?.close();
    app.kill();
    await espera(300);
    rmSync(casa, { recursive: true, force: true });
  }
}

for (const [W, H] of [[412, 915], [360, 740]]) for (const grande of [false, true]) await medir(W, H, grande);
process.exit(0);
