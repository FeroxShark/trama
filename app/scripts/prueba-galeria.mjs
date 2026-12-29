#!/usr/bin/env node
// Prueba de pasar de una foto a otra en el visor (CDP, sin ventana, fotos inventadas): la galería junta las de la persona y las del modelo en
// orden y arranca en la tocada; flecha, botón y dedo (la rueda no pasa de foto); los extremos; Esc y Atrás con el foco de vuelta; las sin mandar,
// solas; las de más arriba de lo cargado; y un chat de otra máquina. Las cuentas puras, en tests/galeria.test.ts.
//   npm run build && node scripts/prueba-galeria.mjs
//   FOTOS=<carpeta>   además deja las capturas (computadora y 412×915, claro y oscuro)
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

let puertos = 9300 + Math.floor(Math.random() * 500);
async function con({ variante = "galeria", tema = "oscuro", celular = false } = {}, probar) {
  const [W, H] = celular ? [412, 915] : [1280, 860];
  const casa = mkdtempSync(path.join(os.tmpdir(), "trama-galeria-"));
  mkdirSync(path.join(casa, "estado"));
  const puerto = puertos++;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: "es", HILOS_FIXTURES: "1", HILOS_CAPTURA: "lider-imagenes", HILOS_VARIANTE: variante, HILOS_TEMA: tema, HILOS_TAM: `${W} ${H}`, HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(casa, "estado"), HILOS_PRUEBA_PERFIL: path.join(casa, "perfil"), HILOS_AGY: "/nonexistent/agy" },
    stdio: "ignore",
  });
  let ws = null;
  try {
    let url = null;
    for (let i = 0; i < 200 && !url; i++) {
      try {
        const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
        url = ts.find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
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
      for (let i = 0; i < 160; i++) {
        const v = await en(fn, ...args).catch(() => null);
        if (v) return v;
        await espera(50);
      }
      return null;
    };
    await cdp("Page.enable");
    // Sin guías encima, y anotando qué fotos decodifica el visor (para ver que no las pide todas).
    await cdp("Page.addScriptToEvaluateOnNewDocument", {
      source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} })); window.__pedidas = new Set(); const d = HTMLImageElement.prototype.decode; HTMLImageElement.prototype.decode = function () { window.__pedidas.add(this.src); return d.call(this); };`,
    });
    await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: celular });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: celular, maxTouchPoints: 5 });
    await cdp("Page.reload");
    if (!(await hasta(() => !!document.querySelector(".yo button.miniatura img")))) throw new Error("el chat no apareció");
    await espera(900);
    await en(() => document.querySelector(".app").classList.remove("pointer-events-none"));

    const raton = (type, x, y, extra = {}) => cdp("Input.dispatchMouseEvent", { type, x, y, ...extra });
    const toque = (type, puntos = []) => cdp("Input.dispatchTouchEvent", { type, touchPoints: puntos });
    const clic = async (x, y) => {
      if (celular) {
        await toque("touchStart", [{ x, y }]);
        await toque("touchEnd");
      } else {
        await raton("mousePressed", x, y, { button: "left", clickCount: 1 });
        await raton("mouseReleased", x, y, { button: "left", clickCount: 1 });
      }
    };
    /** Toca el elemento número `k` de `sel` (negativo: desde el final), llevándolo antes a la vista. */
    const tocar = async (sel, k = 0) => {
      const c = await en(
        (sel, k) => {
          const el = [...document.querySelectorAll(sel)].at(k);
          if (!el) return null;
          el.scrollIntoView({ block: "center" });
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        },
        sel,
        k,
      );
      if (!c) return false;
      await espera(250);
      const d = await en(
        (sel, k) => {
          const r = [...document.querySelectorAll(sel)].at(k).getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        },
        sel,
        k,
      );
      await clic(d.x, d.y);
      return true;
    };
    const tecla = async (key, vk) => {
      await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code: key, windowsVirtualKeyCode: vk });
      await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: vk });
    };
    const rueda = (x, y, deltaY, ctrl = false) => raton("mouseWheel", x, y, { deltaX: 0, deltaY, modifiers: ctrl ? 2 : 0 });
    const deslizar = async (dx, y = H / 2) => {
      const x = W / 2 - dx / 2;
      await toque("touchStart", [{ x, y }]);
      for (let i = 1; i <= 8; i++) {
        await toque("touchMove", [{ x: x + (dx * i) / 8, y }]);
        await espera(16);
      }
      await toque("touchEnd");
      await espera(250);
    };
    const pellizcar = async (de, a) => {
      const dos = (d) => [{ x: W / 2 - d / 2, y: H / 2, id: 1 }, { x: W / 2 + d / 2, y: H / 2, id: 2 }];
      await toque("touchStart", dos(de));
      for (let i = 1; i <= 8; i++) await toque("touchMove", dos(de + ((a - de) * i) / 8));
      await toque("touchEnd");
      await espera(250);
    };
    /** Lo que muestra el visor, ya con la foto puesta y quieta. */
    const ver = async () => {
      await espera(60);
      await hasta(() => !document.querySelector(".visor-img") || (!!document.querySelector(".visor-img-hoja[data-actual] .visor-img-foto[data-lista]") && !document.querySelector(".visor-img[data-moviendo]")));
      await espera(120);
      return en(() => {
        const v = document.querySelector(".visor-img");
        if (!v) return null;
        const f = v.querySelector(".visor-img-hoja[data-actual] .visor-img-foto");
        const r = f?.getBoundingClientRect();
        const lado = (l) => v.querySelector(`.visor-img-nav[data-lado="${l}"]`);
        return {
          lugar: v.querySelector(".visor-img-lugar")?.textContent ?? null,
          src: f?.src ?? null,
          ancho: r?.width ?? 0,
          izq: r?.left ?? 0,
          anterior: lado("anterior")?.getAttribute("aria-disabled") ?? null,
          siguiente: lado("siguiente")?.getAttribute("aria-disabled") ?? null,
          guardar: !!v.querySelector('.visor-img-barra [data-accion="guardar"]'),
          dialogos: document.querySelectorAll('[role="dialog"].visor-img').length,
        };
      });
    };
    /** Lo que ofrece «más»: lo abre, lo lee y lo cierra. */
    const mas = async () => {
      await en(() => document.querySelector('.visor-img [data-accion="mas"]').click());
      await hasta(() => !!document.querySelector(".visor-img-menu"));
      const textos = await en(() => [...document.querySelectorAll(".visor-img-menu [role=menuitem]")].map((e) => e.textContent).join(" | "));
      await tecla("Escape", 27);
      await hasta(() => !document.querySelector(".visor-img-menu"));
      return { carpeta: textos.includes("Mostrar"), ruta: textos.includes("Copiar ruta"), girar: textos.includes("Girar a la derecha") };
    };
    const foto = async (nombre) => {
      if (!fotos) return;
      await espera(500);
      const r = await cdp("Page.captureScreenshot", { format: "png" });
      writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
    };
    await probar({ W, H, en, hasta, cdp, raton, tocar, tecla, rueda, deslizar, pellizcar, ver, mas, foto, clic, toque });
  } finally {
    ws?.close();
    app.kill();
    await espera(300);
    rmSync(casa, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

const PERSONA = ".yo button.miniatura";
const enfocada = (k) => (document.activeElement === document.querySelectorAll(".yo button.miniatura")[k] ? true : null);
const sinVisor = () => !document.querySelector(".visor-img");

// --- Computadora: flecha, botón, rueda (que no pasa) ---------------------------------------------------------------------------------------------------
for (const tema of ["oscuro", "claro"]) {
  await con({ tema }, async (a) => {
    await a.tocar(PERSONA, 2);
    let v = await a.ver();
    ok(v?.lugar === "4 de 8", `${tema}: tocar una foto de la persona abre la galería en ella (${v?.lugar})`);
    const persona = await a.mas();
    ok(v.anterior === "false" && v.siguiente === "false" && !persona.carpeta && !persona.ruta && v.guardar && persona.girar && v.dialogos === 1, `${tema}: el mismo visor, sin carpeta ni ruta (llegó sólo con sus bytes)`);
    const pedidas = await a.en(() => window.__pedidas.size);
    ok(pedidas <= 3, `${tema}: sólo pide la que se mira y sus vecinas (${pedidas} de 8)`);
    await a.foto(`computadora-${tema}-persona-en-el-medio`);
    if (tema === "claro") return;
    const cuarta = v.src;

    await a.tecla("ArrowRight", 39);
    v = await a.ver();
    ok(v.lugar === "5 de 8" && v.src !== cuarta, `flecha derecha: la siguiente (${v.lugar})`);
    await a.tecla("ArrowLeft", 37);
    v = await a.ver();
    ok(v.lugar === "4 de 8" && v.src === cuarta, `flecha izquierda: vuelve (${v.lugar})`);
    await a.tocar('.visor-img-nav[data-lado="siguiente"]');
    ok((await a.ver()).lugar === "5 de 8", "botón de al lado: la siguiente");
    await a.tocar('.visor-img-nav[data-lado="anterior"]');
    ok((await a.ver()).lugar === "4 de 8", "botón de al lado: la anterior");
    await a.tocar('.visor-img-nav[data-lado="anterior"]');
    v = await a.ver();
    let menu = await a.mas();
    ok(v.lugar === "3 de 8" && menu.carpeta && menu.ruta, `la anterior es la que mostró el modelo, con sus botones (${v.lugar})`);
    await a.tocar('.visor-img-nav[data-lado="siguiente"]');
    await a.ver();

    const entera = (await a.ver()).ancho;
    await a.rueda(640, 450, 120);
    v = await a.ver();
    ok(v.lugar === "4 de 8" && v.ancho === entera, `rueda con la foto entera: no hace nada (${v.lugar})`);
    await a.rueda(640, 450, -120, true);
    v = await a.ver();
    ok(v.lugar === "4 de 8" && v.ancho > entera * 1.1, `Ctrl + rueda agranda (${Math.round(entera)} → ${Math.round(v.ancho)})`);
    await a.tecla("0", 48);
    v = await a.ver();

    for (let i = 0; i < 4; i++) await a.tecla("ArrowRight", 39);
    v = await a.ver();
    ok(v.lugar === "8 de 8" && v.siguiente === "true" && v.anterior === "false", `en la última, siguiente apagado y no da la vuelta (${v.lugar})`);
    for (let i = 0; i < 9; i++) await a.tecla("ArrowLeft", 37);
    v = await a.ver();
    ok(v.lugar === "1 de 8" && v.anterior === "true", `en la primera, anterior apagado (${v.lugar})`);
    await a.tocar('.visor-img-nav[data-lado="anterior"]');
    await a.tecla("ArrowRight", 39);
    ok((await a.ver()).lugar === "2 de 8", "tocar el apagado no saca las flechas del teclado");

    await a.tecla("Escape", 27);
    ok((await a.hasta(sinVisor)) && (await a.hasta(enfocada, 2)), "Esc cierra y el foco vuelve a la miniatura tocada");

    await a.tocar(".conv [data-imagen-ruta]", 0);
    v = await a.ver();
    menu = await a.mas();
    ok(v.lugar === "3 de 8" && menu.carpeta, `desde una foto del modelo, la misma galería (${v.lugar})`);
    await a.tecla("ArrowLeft", 37);
    v = await a.ver();
    menu = await a.mas();
    ok(v.lugar === "2 de 8" && !menu.carpeta, "y se pasa a la de la persona");
    await a.tecla("Escape", 27);
    await a.hasta(sinVisor);

    await a.tocar(".caja .mini-ver", 0);
    v = await a.ver();
    ok(v && v.lugar === null && v.anterior === null, "la que está sin mandar se ve sola, sin las del chat");
    const solo = v.ancho;
    await a.rueda(640, 450, -120, true);
    v = await a.ver();
    ok(v.ancho > solo * 1.05, "con una sola, Ctrl + rueda agranda igual");
  });
}

// --- Celular: el dedo, los dos dedos y el Atrás ------------------------------------------------------------------------------------------
for (const tema of ["oscuro", "claro"]) {
  await con({ tema, celular: true }, async (a) => {
    await a.tocar(PERSONA, 2);
    let v = await a.ver();
    ok(v?.lugar === "4 de 8", `celular ${tema}: tocar la foto abre la galería (${v?.lugar})`);
    await a.foto(`celular-412x915-${tema}-persona-en-el-medio`);
    if (tema === "claro") return;

    await a.deslizar(-220);
    v = await a.ver();
    ok(v.lugar === "5 de 8", `deslizar a la izquierda: la siguiente (${v.lugar})`);
    await a.deslizar(220);
    ok((await a.ver()).lugar === "4 de 8", "a la derecha: la anterior");
    await a.tocar('.visor-img-nav[data-lado="siguiente"]');
    ok((await a.ver()).lugar === "5 de 8", "y con el botón");
    await a.tocar('.visor-img-nav[data-lado="anterior"]');
    v = await a.ver();

    const entera = v.ancho;
    await a.pellizcar(80, 260);
    v = await a.ver();
    ok(v.ancho > entera * 1.8 && v.lugar === "4 de 8", `dos dedos la agrandan sin cambiar de foto (${Math.round(entera)} → ${Math.round(v.ancho)})`);
    const izq = v.izq;
    await a.deslizar(-200);
    v = await a.ver();
    ok(v.lugar === "4 de 8" && v.izq < izq - 40, `agrandada, un dedo la corre (${Math.round(izq)} → ${Math.round(v.izq)}) y no cambia de foto`);
    await a.tocar('.visor-img [data-accion="ajustar"]');
    await a.ver();

    for (let i = 0; i < 4; i++) await a.deslizar(220);
    v = await a.ver();
    ok(v.lugar === "1 de 8" && v.anterior === "true", `el dedo no da la vuelta en la primera (${v.lugar})`);

    await a.en(() => history.back());
    ok((await a.hasta(sinVisor)) && (await a.en(() => document.querySelector(".app").hasAttribute("data-oculta"))), "el Atrás cierra el visor y el chat sigue");
    ok(await a.hasta(enfocada, 2), "con el foco en la miniatura tocada");
  });
}

// --- Más arriba de lo cargado ------------------------------------------------------------------------------------------------------------
await con({ variante: "galeria-larga" }, async (a) => {
  ok(await a.en(() => !!document.querySelector(".conv > .conv-mas")), "chat largo: hay mensajes sin cargar arriba");
  await a.tocar(PERSONA, -1);
  let v = await a.ver();
  ok(v?.lugar === "1 de 1" && v.anterior === "false", `en la primera cargada, anterior sigue prendido (${v?.lugar})`);
  await a.tecla("ArrowLeft", 37);
  await a.hasta(() => document.querySelector(".visor-img-lugar")?.textContent === "1 de 2");
  v = await a.ver();
  ok(v.lugar === "1 de 2" && v.anterior === "true" && v.siguiente === "false", `trae las de más arriba y pasa a ellas (${v.lugar})`);
});

// --- Un chat que corre en otra máquina ---------------------------------------------------------------------------------------------------
let remotos = 0;
for (const variante of ["galeria-dosmaq", "galeria-dosmaq-laptop"]) {
  await con({ variante }, async (a) => {
    await a.tocar(PERSONA, 2);
    let v = await a.ver();
    await a.tecla("ArrowLeft", 37);
    v = await a.ver();
    const menu = await a.mas();
    if (menu.carpeta) return; // En esta variante el chat es de acá.
    remotos++;
    ok(v.lugar === "3 de 8" && !!v.src && menu.ruta, `otra máquina: la foto del modelo se ve y se pasa igual, sin «mostrar en la carpeta» (${v.lugar})`);
  });
}
ok(remotos === 1, "una de las dos variantes tiene el chat en otra máquina");

console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
