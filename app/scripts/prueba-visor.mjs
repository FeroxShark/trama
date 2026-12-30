#!/usr/bin/env node
// Prueba del visor de imágenes: con la captura `lider-imagenes` (variante `visor`: abierto y con la imagen sin llegar) y por CDP, a 1280 px con
// mouse y a 360 px táctil: dice "Cargando imagen…", tiene su botón de cerrar (44 px con el dedo) y se cierra con el botón, con Esc y tocando afuera.
// Con la variante `galeria`, a 1366x768 y 412x915: copiar la imagen (botón y Ctrl+C) lo avisa sobre la foto sin tapar botones, y por http pelado
// (sin contexto seguro) dice que no se pudo.
// Todo son fixtures: nada toca `pa` ni datos de verdad.
//   npm run build && node scripts/prueba-visor.mjs        (FOTOS=<carpeta> deja capturas)
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { esperarYBorrar } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function app(ancho, alto, dedo, { variante = "visor", inseguro = false } = {}) {
  const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "hilos-visor-")));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const proc = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: {
      ...process.env,
      HILOS_PRUEBA: "60",
      HILOS_CAPTURA: "lider-imagenes",
      HILOS_CAPTURA_MS: "120000",
      HILOS_VARIANTE: variante,
      HILOS_IDIOMA: "es",
      HILOS_TAM: `${ancho} ${alto}`,
      HILOS_STATE: path.join(tmp, "hilos"),
      HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
      HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
      PA_STATE: path.join(tmp, "pa"),
      HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
      HILOS_TABLERO: "/bin/false",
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
  if (!url) throw new Error("la app no abrió el puerto de CDP");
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
    return r.result?.result?.value;
  };
  const hasta = async (fn, tope = 10, ...args) => {
    for (let i = 0; i < tope * 20; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(50);
    }
    return null;
  };
  await cdp("Page.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: dedo ? 2 : 1, mobile: dedo });
  if (dedo) await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  // Lo que ve un celular que entra por http pelado.
  if (inseguro) await cdp("Page.addScriptToEvaluateOnNewDocument", { source: "Object.defineProperty(window, 'isSecureContext', { get: () => false })" });
  await cdp("Page.reload");
  const cerrar = async () => {
    ws.close();
    proc.kill();
    await esperarYBorrar(tmp, proc);
  };
  const foto = async (nombre) => {
    if (!fotos) return;
    await espera(300);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  };
  return { cdp, en, hasta, cerrar, foto };
}

const visor = () =>
  document.querySelector(".visor-img")
    ? (() => {
        const b = document.querySelector(".visor-img [data-cerrar-visor]")?.getBoundingClientRect();
        const x = document.querySelector(".visor-img [data-cerrar-visor]");
        return {
          estado: document.querySelector(".visor-estado")?.textContent ?? null,
          ocupado: document.querySelector(".visor-img")?.getAttribute("aria-busy"),
          boton: !!b && b.width > 0,
          dentro: !!b && b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight,
          // Lo que se toca: el botón y su ::after, que crece hacia afuera (se comprueba pegándole 6 px afuera de cada lado).
          toque: b
            ? [[b.left - 6, b.top + b.height / 2], [b.right + 6, b.top + b.height / 2], [b.left + b.width / 2, b.top - 6], [b.left + b.width / 2, b.bottom + 6]].every(([x2, y2]) =>
                document.elementsFromPoint(x2, y2).includes(x),
              )
            : false,
          lado: b ? Math.min(b.width, b.height) : 0,
        };
      })()
    : null;

for (const [que, ancho, alto, dedo] of [
  ["1280 con mouse", 1280, 900, false],
  ["360 táctil", 360, 760, true],
]) {
  const a = await app(ancho, alto, dedo);
  try {
    ok(await a.hasta(() => !!document.querySelector(".visor-img"), 15), `${que}: el visor está abierto`);
    await espera(400);
    const v = await a.en(visor);
    ok(v?.estado === "Cargando imagen…" && v.ocupado === "true", `${que}: dice que está cargando: ${JSON.stringify(v?.estado)}`);
    ok(v?.boton && v.dentro, `${que}: el botón de cerrar está a la vista`);
    if (dedo) ok(v.toque || v.lado >= 44, `${que}: el botón se toca en 44 px o más (caja ${v.lado}, ::after ${v.toque})`);
    await a.foto(`visor-${ancho}`);
    // Con el botón.
    const c = await a.en(() => {
      const r = document.querySelector(".visor-img [data-cerrar-visor]").getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    if (dedo) {
      await a.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [c] });
      await a.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await a.cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...c, button: "left", clickCount: 1 });
      await a.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...c, button: "left", clickCount: 1 });
    }
    ok(await a.hasta(() => !document.querySelector(".visor-img"), 5), `${que}: el botón lo cierra`);
  } finally {
    await a.cerrar();
  }
}

// Esc, sólo con teclado.
{
  const a = await app(1280, 900, false);
  try {
    ok(await a.hasta(() => !!document.querySelector(".visor-img"), 15), "Esc: el visor está abierto");
    await espera(400);
    await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await a.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    ok(await a.hasta(() => !document.querySelector(".visor-img"), 5), "Esc lo cierra");
  } finally {
    await a.cerrar();
  }
}
// Copiar la imagen: se nota, y si no se pudo también.
const avisoCopia = () => {
  const a = document.querySelector(".copia-aviso[data-visto]");
  if (!a) return null;
  const r = a.getBoundingClientRect();
  const pisa = (e) => {
    const b = e.getBoundingClientRect();
    return b.width > 0 && !(r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom);
  };
  const f = document.querySelector(".visor-img-hoja[data-actual] img").getBoundingClientRect();
  a.style.pointerEvents = "auto";
  const arriba = a.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  a.style.pointerEvents = "";
  return {
    texto: a.textContent,
    miniatura: a.querySelector("img")?.getBoundingClientRect().width ?? 0,
    entero: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
    sobreLaFoto: r.left < f.right && r.right > f.left && r.top >= f.top && r.top < f.bottom,
    pisados: [...document.querySelectorAll(".visor-img button, .visor-img-zoom")].filter(pisa).length,
    arriba,
    cuantos: document.querySelectorAll(".copia-aviso").length,
    boton: document.querySelector('.visor-img [data-accion="copiar"]')?.getAttribute("data-tip"),
  };
};

for (const [nombre, ancho, alto, dedo, inseguro] of [
  ["pc", 1366, 768, false, false],
  ["celu", 412, 915, true, false],
  ["falla", 412, 915, true, true],
]) {
  const a = await app(ancho, alto, dedo, { variante: "galeria", inseguro });
  try {
    ok(await a.hasta(() => !!document.querySelector(".conv [data-foto], .conv button img"), 15), `${nombre}: hay fotos en el chat`);
    await a.en(() => [...document.querySelectorAll(".conv button")].find((b) => b.querySelector("img")).click());
    ok(await a.hasta(() => !!document.querySelector('.visor-img [data-accion="copiar"]') && !!document.querySelector(".visor-img-hoja[data-actual] img[data-lista]"), 10), `${nombre}: la foto abierta se puede copiar`);
    await espera(400);
    // Un clic o un toque de verdad: sin un gesto de la persona el navegador no deja copiar.
    const apretar = async () => {
      const c = await a.en(() => {
        const r = document.querySelector('.visor-img [data-accion="copiar"]').getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      if (dedo) {
        await a.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [c] });
        await a.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await a.cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...c, button: "left", clickCount: 1 });
        await a.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...c, button: "left", clickCount: 1 });
      }
      await a.hasta(() => !!document.querySelector(".copia-aviso[data-visto]"), 3);
    };
    await apretar();
    await a.foto(nombre);
    const v = await a.en(avisoCopia);
    ok(v?.entero && v.sobreLaFoto && v.arriba && v.pisados === 0, `${nombre}: el aviso se ve entero sobre la foto, sin tapar botones ni quedar tapado: ${JSON.stringify(v)}`);
    if (inseguro) ok(v?.texto.startsWith("No se pudo copiar la imagen") && v.miniatura === 0, `${nombre}: dice que no se pudo y qué hacer`);
    else ok(v?.texto === "Imagen copiada" && v.miniatura === 32 && v.boton === "Imagen copiada", `${nombre}: dice «Imagen copiada», con la miniatura y la tilde en el botón`);
    await espera(2600);
    ok(await a.en(() => !document.querySelector(".copia-aviso[data-visto]")), `${nombre}: se va solo`);
    // Ctrl+C con la foto abierta y nada seleccionado.
    await a.en(() => document.querySelector(".visor-img").focus());
    const tecla = { modifiers: 2, key: "c", code: "KeyC", windowsVirtualKeyCode: 67 };
    await a.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", ...tecla });
    await a.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...tecla });
    const esperado = inseguro ? "No se pudo copiar la imagen" : "Imagen copiada";
    ok(await a.hasta((t) => !!document.querySelector(".copia-aviso[data-visto]")?.textContent.startsWith(t), 3, esperado), `${nombre}: Ctrl+C avisa «${esperado}»`);
    await apretar();
    await espera(300);
    ok((await a.en(avisoCopia))?.cuantos === 1, `${nombre}: dos copias seguidas, un solo aviso`);
  } finally {
    await a.cerrar();
  }
}
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
