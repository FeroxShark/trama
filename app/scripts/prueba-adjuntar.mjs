#!/usr/bin/env node
// Prueba de adjuntar desde el celular con el dedo (CDP, sin ventana, datos inventados): el clip abre el menú (la caja se abre), cada opción abre su selector en el
// mismo toque, las cinco maneras de cerrarlo, el editor de un mensaje, 412×915 y 360×640, las miniaturas (una, varias, una que falla y su reintento), el visor con dos dedos y el Atrás, las imágenes del chat a todo el
// ancho, y que en la computadora el clip siga igual. Las cuentas puras están en tests/adjuntar.test.ts.
//   npm run build && node scripts/prueba-adjuntar.mjs
//   FOTOS=<carpeta>   además deja las capturas (412×915, claro y oscuro)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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

// Las «fotos»: paisajes dibujados (ImageMagick), y una rota para la falla.
const carpeta = mkdtempSync(path.join(os.tmpdir(), "trama-adjuntar-fotos-"));
const paisaje = (nombre, cielo, suelo, sol) => {
  const f = path.join(carpeta, nombre);
  execFileSync("magick", ["-size", "1200x900", `gradient:${cielo}`, "-fill", sol, "-draw", "circle 860,260 860,360", "-fill", suelo, "-draw", "polygon 0,900 0,620 340,430 620,640 880,500 1200,700 1200,900", "-quality", "85", f]);
  return f;
};
const IMAGENES = [
  paisaje("playa.jpg", "#4a90c8-#f3d7a4", "#c8a165", "#fff3c4"),
  paisaje("cerro.jpg", "#2d5f8b-#a9d0e8", "#3f7a4a", "#ffe08a"),
  paisaje("atardecer.jpg", "#5b3a72-#f29a5c", "#2b1f33", "#ffd27a"),
  paisaje("nieve.jpg", "#7fa8c9-#e6f0f7", "#f4f7fa", "#fffdf0"),
  paisaje("desierto.jpg", "#e07b4f-#f6d28b", "#a8552e", "#fff0b8"),
];
const ROTA = path.join(carpeta, "IMG_2041.jpg");
writeFileSync(ROTA, "esto no es una imagen");
const HEIC = path.join(carpeta, "IMG_3310.heic");
writeFileSync(HEIC, "ftypheic");
const NOTAS = path.join(carpeta, "presupuesto de la obra.pdf");
writeFileSync(NOTAS, "%PDF-1.4");

let puertos = 9300 + Math.floor(Math.random() * 500);
async function abrir(env, { W = 412, H = 915, celular = true } = {}) {
  const casa = mkdtempSync(path.join(os.tmpdir(), "trama-adjuntar-"));
  mkdirSync(path.join(casa, "estado"));
  const puerto = puertos++;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: "es", HILOS_FIXTURES: "1", HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(casa, "estado"), HILOS_PRUEBA_PERFIL: path.join(casa, "perfil"), HILOS_AGY: "/nonexistent/agy", ...env },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 200 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      url = ts.find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) throw new Error("la app no abrió");
  const ws = new WebSocket(url);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  const selectores = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Page.fileChooserOpened") selectores.push(m.params);
    pend.get(m.id)?.(m);
    pend.delete(m.id);
  });
  const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true, userGesture: false });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, ...args) => {
    for (let i = 0; i < (args[0] === 400 ? 400 : 80); i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(50);
    }
    return null;
  };
  await cdp("Page.enable");
  await cdp("DOM.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: celular ? 2 : 1, mobile: celular });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: celular, maxTouchPoints: 5 });
  await cdp("Page.reload");
  if (!(await hasta(() => !!document.querySelector(".app .caja .clip"), 400))) throw new Error("la caja no apareció");
  await espera(900);
  await en(() => document.querySelector(".app").classList.remove("pointer-events-none"));
  await cdp("Page.setInterceptFileChooserDialog", { enabled: true });

  const toque = (type, puntos = []) => cdp("Input.dispatchTouchEvent", { type, touchPoints: puntos });
  const centro = (sel) =>
    en((sel) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
      const r = el?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height } : null;
    }, sel);
  const tocar = async (x, y) => {
    await toque("touchStart", [{ x, y }]);
    await toque("touchEnd");
  };
  const tocarSel = async (sel) => {
    const c = await centro(sel);
    if (c) await tocar(c.x, c.y);
    return !!c;
  };
  const arrastrar = async (x, y, dx) => {
    await toque("touchStart", [{ x, y }]);
    for (let i = 1; i <= 12; i++) {
      await toque("touchMove", [{ x: x + (dx * i) / 12, y }]);
      await espera(16);
    }
    // Quieto antes de soltar: sin envión.
    await espera(130);
    await toque("touchEnd");
  };
  const pellizcar = async (x, y, de, a) => {
    const dos = (d) => [{ x: x - d / 2, y, id: 1 }, { x: x + d / 2, y, id: 2 }];
    await toque("touchStart", dos(de));
    for (let i = 1; i <= 8; i++) await toque("touchMove", dos(de + ((a - de) * i) / 8));
    await toque("touchEnd");
  };
  const poner = async (cual, archivos) => {
    const doc = (await cdp("DOM.getDocument", { depth: -1 })).result.root.nodeId;
    const nodeId = (await cdp("DOM.querySelector", { nodeId: doc, selector: `input[data-adjuntar="${cual}"]` })).result.nodeId;
    await cdp("DOM.setFileInputFiles", { nodeId, files: archivos });
  };
  /** Qué `<input>` abrió el selector que interceptó el navegador. */
  const abierto = async (desde) => {
    for (let i = 0; i < 40 && selectores.length <= desde; i++) await espera(50);
    const s = selectores[desde];
    if (!s) return null;
    // Se contesta «nada elegido», como al cancelar: con uno sin contestar, el navegador no abre el siguiente.
    await cdp("DOM.setFileInputFiles", { backendNodeId: s.backendNodeId, files: [] });
    const at = (await cdp("DOM.describeNode", { backendNodeId: s.backendNodeId })).result.node.attributes;
    const o = {};
    for (let i = 0; i < at.length; i += 2) o[at[i]] = at[i + 1];
    return { modo: s.mode, cual: o["data-adjuntar"], accept: o.accept ?? null, capture: o.capture ?? null };
  };
  /** El menú del clip: abierto, o cerrado y ya sacado. */
  const menu = async (si) => !!(await hasta((si) => (si ? !!document.querySelector(".adj-menu[data-abierto]") : !document.querySelector(".adj-menu")), si));
  /** Toca el clip y espera a que el menú esté quieto. */
  const abrirMenu = async (clip = ".caja .clip") => {
    await tocarSel(clip);
    const si = await menu(true);
    await espera(500);
    return si;
  };
  const foto = async (nombre) => {
    if (fotos) writeFileSync(path.join(fotos, nombre), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  };
  return { cdp, en, hasta, centro, tocar, tocarSel, toque, arrastrar, pellizcar, poner, abierto, selectores, menu, abrirMenu, foto, atras: () => en(() => history.back()), cerrar: () => (ws.close(), app.kill()) };
}

const con = async (env, opciones, fn) => {
  let a;
  try {
    a = await abrir(env, opciones);
    await fn(a);
  } catch (e) {
    ok(false, `${env.HILOS_CAPTURA}: ${e.stack?.split("\n").slice(0, 3).join(" ")}`);
  } finally {
    a?.cerrar();
  }
};

const fichas = () => document.querySelectorAll(".adj-ficha:not([data-estado])").length;
const hay = (n) => document.querySelectorAll(".adj-ficha:not([data-estado])").length === n;
const escribir = (texto) => {
  const c = document.querySelector(".caja textarea");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(c, texto);
  c.dispatchEvent(new Event("input", { bubbles: true }));
};
const sacarTodo = async (a) => {
  for (let i = 0; i < 12 && (await a.en(() => !!document.querySelector(".adj-x"))); i++) {
    await a.en(() => document.querySelector(".adj-x").click());
    await espera(60);
  }
};

// Lo que mide cada blanco del menú y del clip, y si entra entero en la pantalla.
const medidas = () =>
  [...document.querySelectorAll(".adj-op, [data-adj-clip]")]
    .filter((b) => b.getClientRects().length)
    .map((b) => {
      const r = b.getBoundingClientRect();
      return { n: b.querySelector("b")?.textContent ?? "clip", w: Math.round(r.width), h: Math.round(r.height), dentro: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
    });

// --- El recorrido ----------------------------------------------------------------------------------------------------------------------------
await con({ HILOS_CAPTURA: "lider", HILOS_TEMA: "oscuro" }, {}, async (a) => {
  await a.en(escribir, "Mirá cómo quedó");
  await a.en(() => document.querySelector(".caja textarea").focus());
  const antes = await a.en(() => Math.round(document.querySelector(".caja").getBoundingClientRect().top));
  ok(await a.abrirMenu(), "tocar el clip abre el menú");
  const ops = await a.en(medidas);
  ok(ops.map((x) => x.n).join() === "clip,Fotos y videos,Cámara,Archivos" || ops.map((x) => x.n).join() === "Fotos y videos,Cámara,Archivos,clip", `las tres opciones: ${ops.map((x) => `${x.n} ${x.w}×${x.h}`).join(", ")}`);
  ok(ops.every((x) => x.w >= 48 && x.h >= 48 && x.dentro), "blancos de 48 px o más, enteros en la pantalla");
  const est = await a.en(() => ({ foco: document.activeElement.tagName, texto: document.querySelector(".caja textarea").value, caja: Math.round(document.querySelector(".caja").getBoundingClientRect().top), exp: document.querySelector(".caja .clip").getAttribute("aria-expanded"), nombre: document.querySelector(".caja .clip").getAttribute("aria-label") }));
  ok(est.foco === "TEXTAREA" && est.texto === "Mirá cómo quedó" && est.caja === antes, `el texto, el teclado y la caja quedan como estaban ${JSON.stringify(est)}`);
  ok(est.exp === "true" && est.nombre === "Cerrar", "el clip es la cruz y lo dice");
  ok(a.selectores.length === 0, "abrir el menú todavía no abre ningún selector");

  await a.tocarSel('.adj-op[data-op="fotos"]');
  let s = await a.abierto(0);
  ok(s?.cual === "fotos" && s.accept === "image/*,video/*" && s.capture === null && s.modo === "selectMultiple", `Fotos abre en el mismo toque: ${JSON.stringify(s)}`);
  ok(await a.menu(false), "el menú se cierra al elegir la opción (y por lo tanto queda cerrado si se cancela)");
  ok((await a.en(fichas)) === 0, "cancelar el selector no adjunta nada");

  await a.abrirMenu();
  await a.tocarSel('.adj-op[data-op="camara"]');
  s = await a.abierto(1);
  ok(s?.cual === "camara" && s.accept === "image/*" && s.capture === "environment" && s.modo === "selectSingle", `Cámara: ${JSON.stringify(s)}`);
  await a.menu(false);

  // Sin el explorador directo (iPhone, o Trama sin https) va el input sin `accept`.
  await a.en(() => (window.showOpenFilePicker = undefined));
  await a.abrirMenu();
  await a.tocarSel('.adj-op[data-op="archivos"]');
  s = await a.abierto(2);
  ok(s?.cual === "archivos" && s.accept === null && s.capture === null && s.modo === "selectMultiple", `Archivos sin explorador directo: ${JSON.stringify(s)}`);
  await a.menu(false);

  // Con él (Chrome de Android), sin pasar por el menú de cámara.
  await a.en(() => {
    window.__directo = [];
    window.showOpenFilePicker = async (o) => {
      window.__directo.push({ ...o, gesto: navigator.userActivation.isActive });
      throw new DOMException("cancelado", "AbortError");
    };
  });
  await a.abrirMenu();
  await a.tocarSel('.adj-op[data-op="archivos"]');
  await a.menu(false);
  await espera(200);
  const directo = await a.en(() => window.__directo);
  ok(directo.length === 1 && directo[0].multiple === true && directo[0].gesto === true && a.selectores.length === 3, `Archivos con explorador directo, dentro del toque y sin input: ${JSON.stringify(directo)}; cancelar no hace nada`);

  // Las cinco maneras de cerrar sin elegir: la cruz, tocando afuera, el Atrás, arrastrando y Esc.
  const sigue = () => a.en(() => document.querySelector(".app").hasAttribute("data-oculta") && document.querySelector(".caja textarea").value === "Mirá cómo quedó" && history.state?.tramaCapa !== "hoja");
  const cierra = async (como, hacer) => {
    await a.abrirMenu();
    await hacer();
    const si = await a.menu(false);
    await espera(100);
    ok(si && (await sigue()), `${como} cierra el menú; el chat y el texto siguen`);
  };
  await cierra("la cruz", () => a.tocarSel(".caja .clip"));
  await cierra("tocar afuera", () => a.tocar(200, 200));
  await cierra("el Atrás", () => a.atras());
  const arrastre = async (dy) => {
    const c = await a.centro('.adj-op[data-op="fotos"]');
    await a.toque("touchStart", [{ x: c.x, y: c.y }]);
    for (let i = 1; i <= 8; i++) {
      await a.toque("touchMove", [{ x: c.x, y: c.y + (dy * i) / 8 }]);
      await espera(16);
    }
    const tiro = await a.en(() => new DOMMatrix(getComputedStyle(document.querySelector(".adj-cuerpo")).transform).m42);
    await espera(130);
    await a.toque("touchEnd");
    return tiro;
  };
  await cierra("arrastrarlo para abajo", async () => ok(Math.abs((await arrastre(130)) - 130) < 12, "arrastrando sigue al dedo"));
  await a.abrirMenu();
  await arrastre(30);
  await espera(400);
  ok((await a.en(() => !!document.querySelector(".adj-menu[data-abierto]") && !document.querySelector("[data-apretada], [data-elegida]") && new DOMMatrix(getComputedStyle(document.querySelector(".adj-cuerpo")).transform).m42 === 0)) && a.selectores.length === 3, "un arrastre corto vuelve a su lugar sin elegir nada");
  await a.tocarSel(".caja .clip");
  await a.menu(false);
  await cierra("Esc", () => a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }));

  // La respuesta llega al apoyar, y el menú se puede dar vuelta a mitad de camino.
  await a.abrirMenu();
  const c = await a.centro('.adj-op[data-op="camara"]');
  await a.toque("touchStart", [{ x: c.x, y: c.y }]);
  ok(await a.en(() => document.querySelector('.adj-op[data-op="camara"]').hasAttribute("data-apretada")), "al apoyar el dedo ya responde");
  await a.toque("touchCancel");
  await a.tocarSel(".caja .clip");
  await a.menu(false);
  const medio = await a.en(async () => {
    const clip = document.querySelector(".caja .clip");
    const y = () => new DOMMatrix(getComputedStyle(document.querySelector(".adj-cuerpo")).transform).m42;
    const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
    clip.click();
    await esperar(80);
    const abriendo = y();
    clip.click();
    await esperar(0);
    const alCortar = y();
    await esperar(80);
    const volviendo = y();
    clip.click();
    await esperar(0);
    const alRetomar = y();
    await esperar(80);
    return { abriendo, alCortar, volviendo, alRetomar, abriendoOtra: y(), cerrado: document.querySelector(".adj-cuerpo").offsetHeight - 28 };
  });
  const sinSalto = (x, y) => Math.abs(x - y) < medio.cerrado * 0.3;
  ok(
    medio.abriendo > 0 && medio.abriendo < medio.cerrado && sinSalto(medio.abriendo, medio.alCortar) && medio.volviendo > medio.alCortar && medio.volviendo <= medio.cerrado && sinSalto(medio.volviendo, medio.alRetomar) && medio.abriendoOtra < medio.alRetomar,
    `cortado a la mitad sigue desde ahí ${JSON.stringify(Object.fromEntries(Object.entries(medio).map(([k, v]) => [k, Math.round(v)])))}`,
  );
  await espera(500);

  // Con el teclado (o el lector de pantalla) el foco entra al menú y vuelve al clip.
  await a.tocarSel(".caja .clip");
  await a.menu(false);
  await a.en(() => document.querySelector(".caja .clip").click());
  await a.menu(true);
  ok(await a.hasta(() => document.activeElement?.matches('.adj-op[data-op="fotos"]')), "sin el dedo, el foco va a la primera opción");
  await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await a.menu(false);
  ok(await a.en(() => document.activeElement?.matches(".caja .clip")), "y al cerrar vuelve al clip");

  // Una, con el texto ya escrito.
  await espera(300);
  await a.en(escribir, "Mirá cómo quedó");
  await a.poner("fotos", [IMAGENES[0]]);
  ok(await a.hasta(hay, 1), "una foto queda en la caja");
  await espera(400);
  const x = await a.centro(".adj-x");
  const f = await a.centro(".adj-ficha");
  ok(x.w >= 44 && x.h >= 44 && f.w >= 90, `miniatura de ${f.w}×${f.h} con × de ${x.w}×${x.h} de toque`);
  await espera(300);

  // Varias: la tira se desliza y la caja no se ensancha.
  const ancho = await a.en(() => document.querySelector(".caja").getBoundingClientRect().width);
  await a.poner("fotos", IMAGENES.slice(1));
  await a.poner("archivos", [NOTAS]);
  ok(await a.hasta(hay, 6), "varias fotos y un archivo entran juntos");
  const tira = await a.en(() => {
    const t = document.querySelector(".adj-tira");
    return { sw: t.scrollWidth, cw: t.clientWidth, caja: document.querySelector(".caja").getBoundingClientRect().width, pagina: document.documentElement.scrollWidth, iw: innerWidth };
  });
  ok(tira.sw > tira.cw && Math.abs(tira.caja - ancho) < 1 && tira.pagina <= tira.iw, `la tira se desliza (${tira.sw} en ${tira.cw}) sin ensanchar la caja (${tira.caja})`);
  // Deslizar la tira de costado no se lleva el chat.
  // La ventana escondida no desplaza de forma nativa debajo de unos 550 px (ni una caja cualquiera puesta ahí): la tira se sube para probarla.
  await a.en(() => (document.querySelector(".adj-tira").style.cssText = "position:fixed;left:8px;top:300px;width:382px;z-index:999"));
  await espera(300);
  const t = await a.centro(".adj-tira");
  await a.arrastrar(t.x + 120, t.y, -220);
  await espera(400);
  const corrida = await a.en(() => ({ px: document.querySelector(".adj-tira").scrollLeft, chat: document.querySelector(".app").hasAttribute("data-oculta") }));
  ok(corrida.px > 20 && corrida.chat, `el dedo desliza la tira (${corrida.px} px) y no cambia de pantalla`);
  await a.en(() => {
    const t = document.querySelector(".adj-tira");
    t.scrollLeft = 0;
    t.style.cssText = "";
  });
  await espera(200);

  // Tocarla la agranda; con dos dedos, más; el Atrás cierra el visor.
  await a.tocarSel(".adj-ver");
  ok(await a.hasta(() => !!document.querySelector(".visor-img-hoja[data-actual] .visor-img-foto[data-lista]")), "tocar la miniatura la agranda");
  await espera(400);
  const ancho0 = () => document.querySelector(".visor-img-hoja[data-actual] .visor-img-foto").getBoundingClientRect().width;
  const entera = await a.en(ancho0);
  await a.pellizcar(206, 500, 80, 240);
  await espera(300);
  const grande = await a.en(ancho0);
  ok(grande > entera * 2, `dos dedos la agrandan (${Math.round(entera)} → ${Math.round(grande)})`);
  await a.tocar(206, 500);
  ok(await a.hasta(() => !!document.querySelector(".visor-img[data-limpio]")), "un toque esconde la barra, sin cerrar");
  ok(Math.abs((await a.en(ancho0)) - grande) < 1, "y sin cambiar el tamaño");
  await a.tocar(206, 500);
  await a.tocar(206, 500);
  await espera(600);
  const vuelta = await a.en(ancho0);
  ok(Math.abs(vuelta - entera) < 1, `dos toques la vuelven a entera (${Math.round(vuelta)})`);
  await a.atras();
  ok(await a.hasta(() => !document.querySelector(".visor-img") && document.querySelector(".app").hasAttribute("data-oculta")), "el Atrás cierra la imagen y el chat sigue");

  await sacarTodo(a);
  ok((await a.en(fichas)) === 0, "la × saca cada una");

  // Lenta: se ve al instante y dice que la prepara; Mandar no la espera (prueba-enviar-ya.mjs).
  await a.en(() => {
    window.__bitmap = window.createImageBitmap;
    window.createImageBitmap = async (...p) => (await new Promise((r) => (window.__seguir = r)), window.__bitmap(...p));
  });
  await a.poner("fotos", [IMAGENES[1]]);
  ok(await a.hasta(() => !!document.querySelector('.adj-ficha[data-estado="preparando"] img')), "la miniatura aparece al instante, antes de estar lista");
  ok(await a.en(() => document.querySelector(".adj-espera")?.textContent === "Preparando…" && !document.querySelector(".caja .prim").disabled), "dice «Preparando…» y Mandar no espera");
  await a.en(() => window.__seguir());
  ok((await a.hasta(hay, 1)) && (await a.en(() => !document.querySelector(".caja .prim").disabled)), "al terminar queda en la caja y se puede mandar");
  await sacarTodo(a);

  // Falla y reintento, sin perder el texto ni las otras.
  await a.en(() => {
    let una = true;
    window.createImageBitmap = async (...p) => (una ? ((una = false), Promise.reject(new Error("x"))) : window.__bitmap(...p));
  });
  await a.poner("fotos", [IMAGENES[2], IMAGENES[3]]);
  await a.hasta(() => !!document.querySelector('.adj-ficha[data-estado="falla"]') && document.querySelectorAll(".adj-ficha:not([data-estado])").length === 1);
  const falla = await a.en(() => ({ dice: document.querySelector(".adj-falla")?.textContent, motivo: document.querySelector(".adj-motivo")?.textContent, texto: document.querySelector(".caja textarea").value, alto: document.querySelector(".adj-otra")?.offsetHeight }));
  ok(falla.dice === "Falló" && /No se pudo leer/.test(falla.motivo) && falla.texto === "Mirá cómo quedó" && falla.alto >= 44, `la que falla lo dice («${falla.dice}», ${falla.motivo}) y el texto y la otra siguen`);
  // La falla llega mientras la tira todavía entra creciendo (260 ms): tocar antes le erra al botón, que sigue subiendo.
  await espera(400);
  await a.tocarSel(".adj-otra");
  ok(await a.hasta(hay, 2), "Reintentar la suma");
  await sacarTodo(a);

  // HEIC: se dice en el momento y no entra como archivo.
  await a.poner("archivos", [HEIC]);
  const heic = await a.hasta(() => document.querySelector(".adj-motivo")?.textContent);
  ok(/HEIC/.test(heic ?? "") && (await a.en(() => !document.querySelector(".adj-otra, .adj-ficha img, .adj-ficha:not([data-estado])"))), `una HEIC se rechaza con el motivo («${heic}»), sin reintento ni archivo`);
  await sacarTodo(a);

});

// --- Una cosa a la vez: el menú del clip y «Cómo va» ----------------------------------------------------------------------------------------
await con({ HILOS_CAPTURA: "lider-estado", HILOS_VARIANTE: "abierta", HILOS_TEMA: "oscuro" }, {}, async (a) => {
  ok(!!(await a.hasta(() => !!document.querySelector(".hoja-cel[data-abierta]"))), "«Cómo va» abierta, con la caja a la vista");
  await espera(900);
  await a.abrirMenu();
  await espera(300);
  const n = await a.en(() => ({ hoja: document.querySelectorAll(".hoja-cel[data-abierta]").length, menu: !!document.querySelector(".adj-menu[data-abierto]"), capa: history.state?.tramaCapa }));
  ok(n.hoja === 0 && n.menu && n.capa === "hoja", `tocar el clip baja «Cómo va»: queda sólo el menú ${JSON.stringify(n)}`);
  await a.atras();
  ok((await a.menu(false)) && (await a.en(() => document.querySelector(".app").hasAttribute("data-oculta"))), "un Atrás lo cierra y el chat sigue");
});

// --- El editor de un mensaje, y el teléfono chico --------------------------------------------------------------------------------------------
for (const [W, H] of [[412, 915], [360, 640]]) {
  await con({ HILOS_CAPTURA: "lider", HILOS_TEMA: "oscuro" }, { W, H }, async (a) => {
    ok(await a.abrirMenu(), `${W}×${H}: el menú abre`);
    const m = await a.en(medidas);
    ok(m.every((x) => x.w >= 48 && x.h >= 48 && x.dentro), `${W}×${H}: blancos ${m.map((x) => `${x.w}×${x.h}`).join(" ")}`);
    await a.foto(`menu-${W}x${H}.png`);
  });
  await con({ HILOS_CAPTURA: "lider-editar", HILOS_TEMA: "oscuro" }, { W, H }, async (a) => {
    const editor = ".am-editor [data-adj-clip]";
    await a.hasta(() => !!document.querySelector(".am-editor [data-adj-clip]"));
    await a.en(() => document.querySelector(".am-editor").scrollIntoView({ block: "end" }));
    await espera(300);
    const texto = await a.en(() => document.querySelector(".am-editor textarea").value);
    ok(await a.abrirMenu(editor), `${W}×${H} editor: el clip abre el menú`);
    const m = await a.en(medidas);
    ok(m.length >= 4 && m.every((x) => x.w >= 48 && x.h >= 48), `${W}×${H} editor: blancos ${m.map((x) => `${x.n} ${x.w}×${x.h}`).join(" ")}`);
    // Que no lo recorte la conversación (`content-visibility`): lo que se toca en cada opción es ella.
    const tapado = await a.en(() => [...document.querySelectorAll(".am-editor .adj-op")].filter((b) => { const r = b.getBoundingClientRect(); return !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).length);
    ok(tapado === 0, `${W}×${H} editor: nada tapa las opciones (${tapado})`);
    await a.foto(`editor-${W}x${H}.png`);
    const desde = a.selectores.length;
    await a.tocarSel('.am-editor .adj-op[data-op="fotos"]');
    ok((await a.abierto(desde))?.cual === "fotos" && (await a.menu(false)), `${W}×${H} editor: Fotos abre y el menú se cierra`);
    for (const como of ["la cruz", "tocar afuera", "el Atrás", "Esc", "arrastrar"]) {
      await a.abrirMenu(editor);
      if (como === "la cruz") await a.tocarSel(editor);
      else if (como === "tocar afuera") await a.tocar(W / 2, 90);
      else if (como === "el Atrás") await a.atras();
      else if (como === "Esc") await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      else {
        const c = await a.centro('.am-editor .adj-op[data-op="camara"]');
        const s = await a.en(() => (document.querySelector(".adj-ventana").dataset.lado === "abajo" ? -1 : 1));
        await a.toque("touchStart", [{ x: c.x, y: c.y }]);
        for (let i = 1; i <= 8; i++) await a.toque("touchMove", [{ x: c.x, y: c.y + s * 16 * i }]);
        await espera(130);
        await a.toque("touchEnd");
      }
      const si = await a.menu(false);
      await espera(100);
      ok(si && (await a.en((t) => document.querySelector(".am-editor textarea")?.value === t, texto)), `${W}×${H} editor: ${como} cierra el menú y la edición sigue`);
    }
  });
}

// --- Las capturas, y que la imagen del chat ocupe el ancho ---------------------------------------------------------------------------------
for (const tema of ["oscuro", "claro"]) {
  await con({ HILOS_CAPTURA: "lider-nuevo", HILOS_TEMA: tema }, {}, async (a) => {
    ok((await a.abrirMenu()) && (await a.en(() => document.querySelectorAll(".adj-menu[data-abierto]").length === 1)), `${tema}: en un chat nuevo el clip abre el menú`);
    await a.foto(`chat-nuevo-menu-412x915-${tema}.png`);
  });
  const nombre = (que) => `fotos-${que}-412x915-${tema}.png`;
  await con({ HILOS_CAPTURA: "lider", HILOS_TEMA: tema }, {}, async (a) => {
    // El menú con «Pegar imagen»: un portapapeles de mentira con una imagen.
    await a.en(() => {
      Object.defineProperty(navigator, "permissions", { value: { query: async () => ({ state: "granted" }) }, configurable: true });
      Object.defineProperty(navigator, "clipboard", { value: { read: async () => [{ types: ["image/png"], getType: async () => new Blob(["x"], { type: "image/png" }) }] }, configurable: true });
    });
    await a.abrirMenu();
    ok(await a.hasta(() => document.querySelector('.adj-op[data-op="pegar"]')?.offsetHeight >= 48), `${tema}: con una imagen en el portapapeles aparece «Pegar imagen»`);
    await a.foto(nombre("1-menu"));
    await a.tocarSel('.adj-op[data-op="pegar"]');
    ok((await a.menu(false)) && (await a.hasta(() => !!document.querySelector(".adj-ficha"))), `${tema}: «Pegar imagen» la trae a la caja`);
    await espera(400);
    await sacarTodo(a);
    await espera(400);
    await a.en(escribir, "Mirá cómo quedó");
    await a.poner("fotos", [IMAGENES[0]]);
    await a.hasta(hay, 1);
    await espera(400);
    await a.foto(nombre("2-una"));
    await a.poner("fotos", IMAGENES.slice(1));
    await a.hasta(hay, 5);
    await espera(400);
    await a.foto(nombre("3-varias"));
    await sacarTodo(a);
    await a.poner("fotos", [ROTA, IMAGENES[0], IMAGENES[1]]);
    ok(await a.hasta(() => !!document.querySelector('.adj-ficha[data-estado="falla"] .adj-otra') && document.querySelectorAll(".adj-ficha:not([data-estado])").length === 2), `${tema}: una rota entre dos buenas`);
    // La que falló, a la vista: queda al final de la tira.
    await a.en(() => (document.querySelector(".adj-tira").scrollLeft = 9999));
    await espera(400);
    await a.foto(nombre("4-falla"));
  });
}

await con({ HILOS_CAPTURA: "lider-imagenes", HILOS_VARIANTE: "cuadrada", HILOS_TEMA: "oscuro" }, {}, async (a) => {
  await a.hasta(() => [...document.querySelectorAll('.img-local[data-estado="lista"] img')].some((i) => i.naturalWidth > 900));
  await espera(500);
  const m = await a.en(() => {
    const img = [...document.querySelectorAll('.img-local[data-estado="lista"] img')].find((i) => i.naturalWidth > 900);
    const p = img.closest("p") ?? img.closest(".img-local").parentElement;
    const yo = [...document.querySelectorAll(".yo button.miniatura img")].at(-1);
    return { img: img.getBoundingClientRect().width, hay: p.getBoundingClientRect().width, natural: img.naturalWidth, yo: yo?.getBoundingClientRect().width, globo: yo?.closest(".yo").clientWidth };
  });
  ok(m.img >= Math.min(m.hay, m.natural) - 4, `la imagen del chat ocupa el ancho (${Math.round(m.img)} de ${Math.round(m.hay)}, natural ${m.natural})`);
  ok(m.yo > m.globo * 0.85, `las de la persona, todo el globo (${Math.round(m.yo)} de ${m.globo})`);
  const cual = () => [...document.querySelectorAll('.img-local[data-estado="lista"]')].find((b) => b.querySelector("img").naturalWidth > 900);
  await a.en(`() => (${cual})().scrollIntoView({ block: "center" })`);
  await espera(300);
  await a.foto("imagenes-chat-412x915-oscuro.png");
  const r = await a.en(`() => { const r = (${cual})().getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }`);
  await a.tocar(r.x, r.y);
  if (await a.hasta(() => !!document.querySelector(".visor-img-hoja[data-actual] .visor-img-foto[data-lista]"))) {
    await espera(400);
    const antes = await a.en(() => document.querySelector(".visor-img-hoja[data-actual] .visor-img-foto").getBoundingClientRect().width);
    await a.pellizcar(206, 480, 80, 240);
    await espera(200);
    const despues = await a.en(() => document.querySelector(".visor-img-hoja[data-actual] .visor-img-foto")?.getBoundingClientRect().width);
    ok(despues > antes * 1.8, `la del chat se agranda con dos dedos (${Math.round(antes)} → ${Math.round(despues ?? 0)})`);
  } else ok(false, "tocar la imagen del chat la abre");
});

// --- Fotos y un texto largo: los botones quedan adentro de la caja --------------------------------------------------------------------------
for (const [W, H, celular] of [[412, 915, true], [360, 640, true], [412, 520, true], [1280, 600, false]])
  await con({ HILOS_CAPTURA: "lider-trabajando", HILOS_VARIANTE: "borrador-largo", HILOS_TEMA: "oscuro" }, { W, H, celular }, async (a) => {
    await a.hasta(() => !!document.querySelector(".caja .barra-c[data-alta]") && !!document.querySelector(".caja :is(.adj-ficha, .adjuntos .miniatura)"));
    await espera(400);
    const m = await a.en(() => {
      const caja = document.querySelector(".caja.pozo").getBoundingClientRect();
      const texto = document.querySelector(".caja.pozo textarea");
      const botones = [...document.querySelectorAll(".caja.pozo .barra-c :is(.clip, .prim, .dic-b)")].filter((b) => b.getClientRects().length).map((b) => b.getBoundingClientRect());
      return { caja: caja.bottom, alto: innerHeight, n: botones.length, abajo: Math.max(...botones.map((b) => b.bottom)), arriba: Math.min(...botones.map((b) => b.top)), texto: texto.getBoundingClientRect().bottom, renglones: texto.clientHeight / parseFloat(getComputedStyle(texto).lineHeight), sigue: texto.scrollHeight > texto.clientHeight };
    });
    ok(m.n >= 2 && m.abajo <= m.caja && m.caja <= m.alto && m.texto <= m.arriba + 1 && m.renglones >= 2 && m.sigue, `${W}×${H}: con fotos y un texto largo los botones quedan adentro de la caja (${JSON.stringify(m)})`);
  });

// --- En la computadora, como siempre ------------------------------------------------------------------------------------------------------
await con({ HILOS_CAPTURA: "lider-imagenes", HILOS_TEMA: "oscuro" }, { W: 1280, H: 800, celular: false }, async (a) => {
  const c = await a.centro(".caja .clip");
  await a.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: c.x, y: c.y, button: "left", clickCount: 1 });
  await a.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: c.x, y: c.y, button: "left", clickCount: 1 });
  const s = await a.abierto(0);
  ok(s?.cual === "escritorio" && s.accept === null && s.capture === null && s.modo === "selectMultiple", `computadora: el clip abre el selector de siempre ${JSON.stringify(s)}`);
  ok(await a.en(() => !document.querySelector(".hoja-cel, .adj-tira, .adj-menu") && document.querySelectorAll('input[type="file"][data-adjuntar]').length === 1 && !!document.querySelector(".caja .adjuntos .miniatura")), "computadora: sin menú ni tira, las miniaturas de siempre");
});

console.log(fallas ? `${fallas} fallas` : "todo bien");
// --- En la computadora: Enter con un adjunto que todavía se prepara -----------------------------------------------------------------------------
// La preparación se frena a mano (`createImageBitmap` no contesta hasta `soltar`): como una foto enorme.
const frenarPreparacion = () => {
  const real = window.createImageBitmap;
  window.__frenadas = [];
  window.createImageBitmap = (...a) => new Promise((ok, mal) => window.__frenadas.push(() => real(...a).then(ok, mal)));
};
const soltar = () => window.__frenadas.splice(0).forEach((f) => f());
const enter = async (a, sel = ".caja textarea") => {
  await a.en((sel) => document.querySelector(sel).focus(), sel);
  const tecla = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
  await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...tecla });
  await a.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...tecla });
};
/** El mensaje del chat con ese texto: cuántas imágenes lleva, o `null` si no salió. */
const salio = (texto) => {
  const m = [...document.querySelectorAll(".conv .yo:not([data-editando], .salida-globo)")].find((e) => e.textContent.includes(texto));
  return m ? { imagenes: m.querySelectorAll("img").length } : null;
};
/** El mensaje con ese texto que todavía no salió: en qué está y la línea de abajo. */
const sinSalir = (texto) => {
  const g = [...document.querySelectorAll(".conv .salida-globo")].find((e) => e.textContent.includes(texto));
  return g ? { estado: g.dataset.estado, dice: document.querySelector(`[data-salida-pie="${g.dataset.salida}"]`)?.textContent ?? "" } : null;
};
const enLaCaja = () => document.querySelector(".caja textarea").value;
const preparandose = () => window.__frenadas.length > 0;
const escritorio = { W: 1280, H: 800, celular: false };

await con({ HILOS_CAPTURA: "lider", HILOS_TEMA: "oscuro" }, escritorio, async (a) => {
  await a.en(frenarPreparacion);
  await a.en(escribir, "Va con la foto");
  await a.poner("escritorio", [IMAGENES[0]]);
  ok(!!(await a.hasta(preparandose)), "computadora: la foto queda preparándose");
  await enter(a);
  await espera(300);
  const g = await a.en(sinSalir, "Va con la foto");
  ok(g?.estado === "cargando" && (await a.en(enLaCaja)) === "" && !(await a.en(salio, "Va con la foto")), `Enter con la foto a medias: el globo aparece y la caja queda libre (${JSON.stringify(g)})`);
  await a.en(escribir, "Sigo escribiendo");
  await a.en(soltar);
  const m = await a.hasta(salio, "Va con la foto");
  ok(m?.imagenes === 1, `al terminar sale solo, con la foto (${JSON.stringify(m)})`);
  ok((await a.en(enLaCaja)) === "Sigo escribiendo" && !(await a.en(sinSalir, "Va con la foto")), "lo que se escribió después sigue en la caja");

  await a.en(escribir, "Va con la rota");
  await a.poner("escritorio", [ROTA]);
  await a.hasta(preparandose);
  await enter(a);
  await a.en(soltar);
  await espera(600);
  const r = await a.en(sinSalir, "Va con la rota");
  ok(r?.estado === "falla" && /no salió/i.test(r.dice) && !(await a.en(salio, "Va con la rota")), `si la foto falla no sale, y el globo lo dice (${JSON.stringify(r)})`);
  await a.en(() => [...document.querySelectorAll(".salida-acciones button")].find((b) => b.textContent === "Cancelar").click());
  await espera(200);
  ok((await a.en(enLaCaja)) === "Va con la rota" && !(await a.en(sinSalir, "Va con la rota")), "Cancelar lo devuelve a la caja");
});

await con({ HILOS_CAPTURA: "lider-editar", HILOS_TEMA: "oscuro" }, escritorio, async (a) => {
  // En esta captura todos los pedidos se abren editando. Se usa el segundo: el primero no se puede editar (no hay de dónde seguir) y ahí no saldría nada.
  const listo = await a.hasta(() => {
    const [primero, segundo] = document.querySelectorAll(".am-editor");
    if (!segundo) return false;
    primero.querySelector('input[data-adjuntar="escritorio"]').removeAttribute("data-adjuntar");
    segundo.id = "editor-de-prueba";
    window.__editor = segundo;
    return true;
  });
  ok(!!listo, "computadora: el editor abierto");
  const antes = await a.en(() => window.__editor.querySelectorAll(".miniatura").length);
  const texto = await a.en(() => window.__editor.querySelector("textarea").value);
  await a.en(frenarPreparacion);
  await a.poner("escritorio", [IMAGENES[2]]);
  await a.hasta(preparandose);
  await enter(a, "#editor-de-prueba textarea");
  await espera(400);
  ok((await a.en(() => !window.__editor.isConnected)) && !!(await a.en(sinSalir, texto)), "Enter en el editor con la foto a medias: se cierra y el mensaje espera en su globo");
  await a.en(soltar);
  ok(!!(await a.hasta((t) => ![...document.querySelectorAll(".conv .salida-globo")].some((e) => e.textContent.includes(t)), texto)), "al terminar se manda solo");
  // Con el globo en el medio, el mensaje editado es un nodo nuevo y en esta captura todo pedido nace abierto para editar: se cuenta también así.
  // Y se espera a que lo en vivo se suelte (2 s), para ver que entró una sola vez.
  await espera(3000);
  const dichos = await a.en((t) => [...document.querySelectorAll(".conv .yo:not(.salida-globo)")].filter((e) => e.textContent.includes(t)).map((e) => e.querySelectorAll("img").length), texto);
  ok(dichos.length === 1 && dichos[0] === antes + 1, `con la foto nueva y una sola vez (${antes} antes, ${JSON.stringify(dichos)} ahora)`);
});

process.exit(fallas ? 1 : 0);
