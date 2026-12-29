#!/usr/bin/env node
// Mide el gesto de pasar entre la lista, el chat y Misión en el celular, con el dedo simulado (CDP, sin ventana): recorridos
// de pulgar (cortos, lentos, rápidos, en arco, diagonales), el scroll vertical de cada lugar, las cajas que se corren de costado,
// agarrar en el aire, el seguimiento 1 a 1 y los cuadros con la CPU frenada 4x. Alrededor de un minuto.
//   npm run build && node scripts/medir-filos.mjs
import { mkdirSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let puertos = 9300 + Math.floor(Math.random() * 500);

async function abrir(env, W = 412, H = 915) {
  const casa = mkdtempSync(path.join(os.tmpdir(), "trama-medir-filos-"));
  mkdirSync(path.join(casa, "estado"));
  const puerto = puertos++;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: "es", HILOS_FIXTURES: "1", HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(casa, "estado"), HILOS_PRUEBA_PERFIL: path.join(casa, "perfil"), HILOS_AGY: "/nonexistent/agy", ...env },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 200 && !url; i++) {
    try {
      url = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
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
    for (let i = 0; i < 160; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(50);
    }
    return null;
  };
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp("Page.reload");
  for (let i = 0; i < 10 && !(await hasta(() => !!document.querySelector(".app"))); i++);
  await espera(900);
  await en(() => document.querySelector(".app").classList.remove("pointer-events-none"));
  // Cada evento lleva la hora en que el dedo lo hizo, como en un teléfono: sin eso CDP le pone la hora en que la página lo atiende,
  // y con la página ocupada la velocidad medida sale falsa.
  const t = (type, x, y) => cdp("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }], timestamp: (performance.timeOrigin + performance.now()) / 1000 });
  const dedo = { apoyar: (x, y) => t("touchStart", x, y), mover: (x, y) => t("touchMove", x, y), levantar: () => t("touchEnd"), cancelar: () => t("touchCancel") };
  const tocar = async (x, y, ms = 0) => {
    await dedo.apoyar(x, y);
    if (ms) await espera(ms);
    await dedo.levantar();
  };
  const centro = (sel) =>
    en((sel) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
      const r = el?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    }, sel);
  const tocarSel = async (sel, ms) => {
    await en((sel) => document.querySelector(sel)?.scrollIntoView({ block: "nearest" }), sel);
    const c = await centro(sel);
    if (c) await tocar(c.x, c.y, ms);
    return !!c;
  };
  const lugar = () =>
    en(() => {
      const app = document.querySelector(".app");
      const h = document.querySelector(".app > .hilo").getBoundingClientRect().left;
      return { donde: !app.hasAttribute("data-oculta") ? "lista" : app.hasAttribute("data-mision") ? "mision" : "chat", h, mano: app.hasAttribute("data-arrastre"), hoja: !!document.querySelector(".hoja-cel[data-abierta]") };
    });
  const queda = async (donde) =>
    !!(await hasta(
      (donde) => {
        const app = document.querySelector(".app");
        const es = !app.hasAttribute("data-oculta") ? "lista" : app.hasAttribute("data-mision") ? "mision" : "chat";
        const h = document.querySelector(".app > .hilo").getBoundingClientRect().left;
        return es === donde && Math.abs(h - { lista: innerWidth, chat: 0, mision: -innerWidth }[donde]) < 0.5 && !app.hasAttribute("data-arrastre");
      },
      donde,
    ));
  /** Un recorrido del dedo: puntos {x,y} en `ms` de reloj (sin esperar 130 al soltar si `envion`). */
  const recorrer = async (puntos, ms, { soltar = true, envion = true } = {}) => {
    await dedo.apoyar(puntos[0].x, puntos[0].y);
    const t0 = performance.now();
    const enviados = [];
    for (let i = 1; i < puntos.length; i++) {
      const p = puntos[i];
      const at = (i / (puntos.length - 1)) * ms;
      const falta = at - (performance.now() - t0);
      if (falta > 0) await espera(falta);
      enviados.push(dedo.mover(p.x, p.y));
    }
    // Sin esperar respuestas: el dedo no espera a la página para levantarse.
    if (soltar) {
      if (!envion) await espera(130);
      enviados.push(dedo.levantar());
    }
    await Promise.all(enviados);
  };
  /** Recta de n pasos entre dos puntos, con arco opcional (dy extra en el medio). */
  const recta = (x0, y0, x1, y1, n = 16, arco = 0) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      return { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t + Math.sin(Math.PI * t) * arco };
    });
  return { W, H, cdp, en, hasta, dedo, tocar, tocarSel, centro, recorrer, recta, lugar, queda, cerrar: () => (ws.close(), app.kill()) };
}

const filas = [];
const fila = (categoria, caso, valor, ok) => filas.push({ categoria, caso, valor, ok });

// --- Recorridos del pulgar y scroll vertical -----------------------------------------------------------------------------------
async function gestos() {
  const a = await abrir({ HILOS_CAPTURA: "lista-celular", HILOS_VARIANTE: "tres" }, 412, 915);
  const { W, H } = a;
  try {
    await a.queda("lista");
    await a.tocarSel(".barra-cuerpo [data-lider]");
    await a.queda("chat");
    await espera(700);
    if (await a.en(() => !!document.querySelector(".hoja-cel[data-abierta]"))) {
      await a.en(() => history.back());
      await a.hasta(() => !document.querySelector(".hoja-cel[data-abierta]"));
      await a.queda("chat");
    }
    const y = H * 0.48;
    const volver = async () => {
      if ((await a.lugar()).donde !== "chat") {
        await a.en(() => history.back());
        await a.queda("chat");
      }
      await espera(120);
    };
    const casos = [
      { n: "corto lento (90 px, 300 ms)", dir: -1, puntos: a.recta(W * 0.65, y, W * 0.65 - 90, y, 14), ms: 300, quiere: "mision" },
      { n: "corto rápido (70 px, 100 ms)", dir: -1, puntos: a.recta(W * 0.65, y, W * 0.65 - 70, y, 7), ms: 100, quiere: "mision" },
      { n: "medio (140 px, 260 ms)", dir: -1, puntos: a.recta(W * 0.7, y, W * 0.7 - 140, y, 14), ms: 260, quiere: "mision" },
      { n: "largo lento (250 px, 700 ms)", dir: -1, puntos: a.recta(W * 0.85, y, W * 0.85 - 250, y, 24), ms: 700, quiere: "mision" },
      { n: "arco de pulgar (140 px, ±28 px, 280 ms)", dir: -1, puntos: a.recta(W * 0.7, y, W * 0.7 - 140, y, 16, 28), ms: 280, quiere: "mision" },
      { n: "arco que arranca hacia abajo (dy 12 px)", dir: -1, puntos: a.recta(W * 0.7, y, W * 0.7 - 140, y, 16).map((p, i, v) => ({ ...p, y: p.y + Math.sin((Math.PI * i) / (v.length - 1)) * 12 })), ms: 280, quiere: "mision" },
      { n: "toquecito rápido al costado (30 px, 60 ms) no cambia de lugar", dir: -1, puntos: a.recta(W * 0.6, y, W * 0.6 - 30, y, 4), ms: 60, quiere: "chat", sinScroll: true },
      { n: "diagonal vertical (dx −50, dy 180)", dir: -1, puntos: a.recta(W * 0.6, y + 60, W * 0.6 - 50, y + 240, 16), ms: 320, quiere: "chat" },
      { n: "vertical con deriva (dx −18, dy 200)", dir: -1, puntos: a.recta(W * 0.6, y + 80, W * 0.6 - 18, y - 120, 16), ms: 360, quiere: "chat" },
      { n: "diagonal de scroll (dx −60, dy 200)", dir: -1, puntos: a.recta(W * 0.6, y + 60, W * 0.6 - 60, y - 140, 16), ms: 340, quiere: "chat" },
      { n: "arranca 10 px al costado y sigue vertical", dir: -1, puntos: [...a.recta(W * 0.6, y + 50, W * 0.6 - 10, y + 50, 3), ...a.recta(W * 0.6 - 10, y + 50, W * 0.6 - 10, y - 150, 12).slice(1)], ms: 340, quiere: "chat" },
    ];
    for (const c of casos) {
      await volver();
      await a.en(() => (document.querySelector(".conv-zona").scrollTop = 300));
      const antes = await a.en(() => document.querySelector(".conv-zona").scrollTop);
      await a.recorrer(c.puntos, c.ms, { envion: true });
      await espera(450);
      const l = await a.lugar();
      const scroll = await a.en(() => document.querySelector(".conv-zona").scrollTop);
      fila("pulgar", c.n, `${l.donde}${l.donde === "chat" && scroll !== antes ? " + scroll" : ""}`, l.donde === c.quiere && (c.quiere !== "chat" || c.sinScroll || scroll !== antes));
      if (c.quiere === "chat" && !c.sinScroll) fila("scroll vertical", c.n, `scrollTop ${antes}→${scroll}`, Math.abs(scroll - antes) > 40);
    }
    await volver();
    // Calentado: abrir Misión por el filo y volver, para que el pulgar mida el gesto y no el primer montaje.
    await espera(400);
    await a.en(() => document.querySelector('.filo[data-lado="mision"]').click());
    await a.queda("mision");
    await a.en(() => history.back());
    await a.queda("chat");
    await espera(300);
    // Seguimiento 1 a 1: dedo lento hacia el costado, medir cuánto se corre el chat en cada paso ya tomado el gesto.
    await espera(400);
    await a.dedo.apoyar(W * 0.85, y);
    let peor = 0;
    let anterior = null;
    let desde = null;
    const x0 = W * 0.85;
    for (let i = 1; i <= 12; i++) {
      await a.dedo.mover(x0 - i * 12, y);
      await espera(30);
      const l = await a.lugar();
      // Los primeros 90 ms el panel todavía está alcanzando al dedo: se cuenta desde ahí.
      if (l.mano) desde ??= performance.now();
      if (l.mano && performance.now() - desde >= 130) {
        if (anterior !== null) peor = Math.max(peor, Math.abs(l.h - anterior + 12), Math.abs(l.h + i * 12));
        anterior = l.h;
      }
    }
    await a.dedo.cancelar();
    await a.queda("chat");
    fila("seguimiento", "1 a 1 con el dedo (desvío del dedo, en pasos de 12 px)", `${peor.toFixed(1)} px`, peor <= 1.5);
    // Agarrar en el aire lo que abre un filo (transición CSS de 220 ms).
    await espera(400);
    await a.en(() => document.querySelector('.filo[data-lado="mision"]').click());
    await espera(70);
    await a.dedo.apoyar(W * 0.5, y);
    // Dónde quedó al agarrarla (antes de apoyar seguía andando sola).
    const h1 = (await a.lugar()).h;
    await a.dedo.mover(W * 0.5 + 40, y);
    await espera(50);
    const l2 = await a.lugar();
    await a.dedo.levantar();
    await espera(350);
    fila("aire", "agarrar Misión abriéndose y correrla 40 px", `h ${h1.toFixed(0)}→${l2.h.toFixed(0)}, mano ${l2.mano}`, h1 < -5 && l2.mano && Math.abs(l2.h - Math.min(0, h1 + 40)) < 4);
    await volver();
    // Cada lugar conserva su scroll vertical.
    await a.en(() => (document.querySelector(".conv-zona").scrollTop = 420));
    const chatScroll = await a.en(() => document.querySelector(".conv-zona").scrollTop);
    await a.recorrer(a.recta(W * 0.9, y, W * 0.9 - 300, y, 16), 250);
    await espera(400);
    if ((await a.lugar()).donde === "mision") {
      await a.en(() => history.back());
      await a.queda("chat");
    }
    const chatVuelve = await a.en(() => document.querySelector(".conv-zona").scrollTop);
    fila("scroll guardado", "chat tras ir a Misión y volver", `${chatScroll}→${chatVuelve}`, Math.abs(chatVuelve - chatScroll) < 2);
    // Cuadros con la CPU frenada 4x: Misión dormida (fría) y ya despierta (caliente).
    const medirCuadros = async (puntos, ms) => {
      await volver();
      await a.en(() => {
        window.__cuadros = [];
        window.__mide = true;
        const tic = (t) => {
          window.__cuadros.push(t);
          if (window.__mide) requestAnimationFrame(tic);
        };
        requestAnimationFrame(tic);
      });
      const t0 = performance.now();
      await a.recorrer(puntos, ms, { envion: true });
      const tSuelta = performance.now() - t0;
      const llego = await a.queda("mision");
      await espera(350);
      const tTotal = performance.now() - t0;
      const r = await a.en(() => {
        window.__mide = false;
        const c = window.__cuadros;
        let peor = 0, largos = 0;
        for (let i = 1; i < c.length; i++) {
          const d = c[i] - c[i - 1];
          peor = Math.max(peor, d);
          if (d > 100) largos++;
        }
        return { n: c.length, peor, largos };
      });
      return { ...r, tSuelta, tTotal, llego };
    };
    await a.cdp("Emulation.setCPUThrottlingRate", { rate: 4 });
    // Dormida: se cerró y pasaron más de 4 s (o nunca se despertó del todo).
    await espera(4200);
    const c1 = await medirCuadros(a.recta(W * 0.9, y, W * 0.9 - 300, y, 16), 280);
    fila("cuadros CPU 4x", "Misión dormida: gesto de 300 px", `llegó ${c1.llego}, ${c1.n} cuadros, peor ${c1.peor.toFixed(0)} ms, >100 ms: ${c1.largos}, total ${c1.tTotal.toFixed(0)} ms`, c1.llego && c1.largos === 0 && c1.peor < 120);
    await a.en(() => history.back());
    await a.queda("chat");
    await espera(150);
    const c2 = await medirCuadros(a.recta(W * 0.65, y, W * 0.65 - 90, y, 12), 240);
    fila("cuadros CPU 4x", "Misión despierta: gesto corto (90 px)", `llegó ${c2.llego}, ${c2.n} cuadros, peor ${c2.peor.toFixed(0)} ms, >100 ms: ${c2.largos}, total ${c2.tTotal.toFixed(0)} ms`, c2.llego && c2.largos === 0 && c2.peor < 120);
    await a.cdp("Emulation.setCPUThrottlingRate", { rate: 1 });
    await volver();
    // Misión también conserva su scroll si se la corre y se vuelve.
    await espera(400);
    await a.en(() => document.querySelector('.filo[data-lado="mision"]').click());
    await a.queda("mision");
    const misionScroll = await a.en(() => {
      const z = [...document.querySelectorAll(".app > .cs *")].find((e) => e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY));
      if (!z) return null;
      z.setAttribute("data-medir-scroll-mision", "");
      z.scrollTop = 80;
      return z.scrollTop;
    });
    await a.en(() => history.back());
    await a.queda("chat");
    await espera(200);
    await a.en(() => document.querySelector('.filo[data-lado="mision"]')?.click());
    await a.queda("mision");
    const misionVuelve = await a.en(() => document.querySelector("[data-medir-scroll-mision]")?.scrollTop ?? null);
    fila("scroll guardado", "Misión tras ir al chat y volver", misionScroll === null ? "sin Misión con scroll" : `${misionScroll}→${misionVuelve}`, misionScroll === null || Math.abs(misionVuelve - misionScroll) < 2);
    await a.en(() => history.back());
    await a.queda("chat");
  } finally {
    a.cerrar();
  }
}

// --- Código y tablas, cuadros con la CPU frenada 4x -----------------------------------------------------------------------------
async function cajasYCuadros() {
  const a = await abrir({ HILOS_CAPTURA: "lider-formato" }, 412, 915);
  const { W, H } = a;
  try {
    await a.queda("chat");
    const y0 = H * 0.4;
    const caja = await a.en(() => {
      const el = [...document.querySelectorAll(".conv *")].find((e) => e.scrollWidth > e.clientWidth + 60 && /auto|scroll/.test(getComputedStyle(e).overflowX) && e.getBoundingClientRect().top > 80 && e.getBoundingClientRect().bottom < 700);
      if (!el) return null;
      el.setAttribute("data-medir-caja", "");
      const r = el.getBoundingClientRect();
      return { y: r.top + r.height / 2, max: el.scrollWidth - el.clientWidth, tipo: el.matches("pre") ? "codigo" : "tabla" };
    });
    const volver = async () => {
      if ((await a.lugar()).donde !== "chat") {
        await a.en(() => history.back());
        await a.queda("chat");
      }
      await espera(120);
    };
    if (!caja) {
      fila("cajas", "bloque de código o tabla ancho", "no encontrado", false);
    } else {
      await volver();
      await a.en(() => (document.querySelector("[data-medir-caja]").scrollLeft = 0));
      const antes0 = await a.en(() => document.querySelector("[data-medir-caja]").scrollLeft);
      await a.recorrer(a.recta(330, caja.y, 330 - 160, caja.y, 14), 280);
      await espera(350);
      const l0 = await a.lugar();
      const sc0 = await a.en(() => document.querySelector("[data-medir-caja]").scrollLeft);
      fila("cajas", `${caja.tipo} con lugar: el gesto lo corre y no cambia de lugar`, `${l0.donde}, scroll ${antes0}→${sc0}`, l0.donde === "chat" && sc0 > antes0 + 20);
      await volver();
      await a.en(() => (document.querySelector("[data-medir-caja]").scrollLeft = 1e5));
      await espera(100);
      const scMax = await a.en(() => document.querySelector("[data-medir-caja]").scrollLeft);
      await a.recorrer(a.recta(330, caja.y, 330 - 160, caja.y, 14), 280);
      await espera(400);
      const l1 = await a.lugar();
      fila("cajas", `${caja.tipo} ya en su final: el gesto pasa a Misión`, `${l1.donde} (scroll ${scMax})`, l1.donde === "mision");
      await volver();
      // La caja llega a su tope a mitad del gesto: ese dedo es de la caja (como en una app nativa) y el siguiente pasa.
      await a.en(() => { const e = document.querySelector("[data-medir-caja]"); e.scrollLeft = Math.max(0, e.scrollWidth - e.clientWidth - 8); });
      await a.recorrer(a.recta(330, caja.y, 330 - 220, caja.y, 22), 320);
      await espera(450);
      const l2 = await a.lugar();
      await volver();
      await a.recorrer(a.recta(330, caja.y, 330 - 160, caja.y, 14), 280);
      await espera(450);
      const l2b = await a.lugar();
      fila("cajas", `${caja.tipo} que llega a su tope: ese gesto la corre y el siguiente pasa`, `${l2.donde}, después ${l2b.donde}`, l2.donde === "chat" && l2b.donde === "mision");
      await volver();
      // Un envión corto sobre la caja sigue solo (inercia del navegador).
      await a.en(() => (document.querySelector("[data-medir-caja]").scrollLeft = 0));
      await a.recorrer(a.recta(300, caja.y, 300 - 60, caja.y, 6), 90);
      await espera(700);
      const inercia = await a.en(() => document.querySelector("[data-medir-caja]").scrollLeft);
      fila("cajas", `${caja.tipo}: un envión de 60 px sigue corriendo solo`, `scroll ${inercia} de ${caja.max}`, inercia > 80);
      await volver();
      await a.en(() => (document.querySelector("[data-medir-caja]").scrollLeft = 0));
      await a.recorrer(a.recta(110, caja.y, 110 + 160, caja.y, 14), 280);
      await espera(400);
      const l3 = await a.lugar();
      fila("cajas", `${caja.tipo} en su principio: gesto hacia la lista`, l3.donde, l3.donde === "lista");
      if (l3.donde === "lista") {
        await a.tocarSel(".barra-cuerpo [data-lider]");
        await a.queda("chat");
        await espera(300);
        if (await a.en(() => !!document.querySelector(".hoja-cel[data-abierta]"))) {
          await a.en(() => history.back());
          await a.hasta(() => !document.querySelector(".hoja-cel[data-abierta]"));
          await a.queda("chat");
        }
      }
    }
  } finally {
    a.cerrar();
  }
}

// --- Chat largo y lista larga: cuadros al llegar ---------------------------------------------------------------------------------
// "paginada" es un chat largo como llega de verdad (una tanda de mensajes); "larga", el peor caso: los 3000 dibujados.
async function chatLargo(variante, msgs) {
  const a = await abrir({ HILOS_CAPTURA: "lider-formato", HILOS_VARIANTE: variante }, 412, 915);
  const { W, H } = a;
  try {
    await a.queda("chat");
    await espera(500);
    const alto = await a.en(() => document.querySelector(".conv-zona").scrollHeight);
    fila("chat largo", `alto de la conversación (${msgs})`, `${alto} px`, alto > 2000);
    await a.cdp("Emulation.setCPUThrottlingRate", { rate: 4 });
    const y = H * 0.48;
    await a.en(() => {
      window.__cuadros = [];
      window.__mide = true;
      const tic = (t) => {
        window.__cuadros.push(t);
        if (window.__mide) requestAnimationFrame(tic);
      };
      requestAnimationFrame(tic);
    });
    const t0 = performance.now();
    await a.recorrer(a.recta(W * 0.65, y, W * 0.65 - 120, y, 14), 260);
    const tSuelta = performance.now() - t0;
    const llego = await a.queda("mision");
    await espera(350);
    const tTotal = performance.now() - t0;
    const r = await a.en(() => {
      window.__mide = false;
      const c = window.__cuadros;
      let peor = 0, largos = 0;
      for (let i = 1; i < c.length; i++) {
        const d = c[i] - c[i - 1];
        peor = Math.max(peor, d);
        if (d > 100) largos++;
      }
      return { n: c.length, peor, largos };
    });
    fila("cuadros CPU 4x", `chat largo (${msgs}) a Misión`, `llegó ${llego}, ${r.n} cuadros, peor ${r.peor.toFixed(0)} ms, >100 ms: ${r.largos}, total ${tTotal.toFixed(0)} ms (suelta ${tSuelta.toFixed(0)})`, llego && r.largos === 0 && r.peor < 120);
    await a.cdp("Emulation.setCPUThrottlingRate", { rate: 1 });
  } finally {
    a.cerrar();
  }
}

const solo = process.env.SOLO ?? "";
const tareas = [];
if (!solo || solo.includes("gestos")) tareas.push(gestos);
if (!solo || solo.includes("cajas")) tareas.push(cajasYCuadros);
if (!solo || solo.includes("largo")) tareas.push(() => chatLargo("paginada", "con páginas"), () => chatLargo("larga", "3000 msgs a la vez"));
for (const t of tareas) await t();
let seccion = "";
for (const f of filas) {
  if (f.categoria !== seccion) {
    seccion = f.categoria;
    console.log(`\n[${seccion}]`);
  }
  console.log(`${f.ok ? "ok   " : "FALLA"} ${f.caso}: ${f.valor}`);
}
console.log(`\n${filas.filter((f) => f.ok).length}/${filas.length} bien`);
