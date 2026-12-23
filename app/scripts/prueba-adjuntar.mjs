#!/usr/bin/env node
// Prueba de adjuntar desde el celular con el dedo (CDP, sin ventana, datos inventados): el clip abre la hoja, cada opción abre su selector en el
// mismo toque, las miniaturas (una, varias, una que falla y su reintento), el visor con dos dedos y el Atrás, las imágenes del chat a todo el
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
  const hoja = async (si) => !!(await hasta((si) => !!document.querySelector(".hoja-cel[data-abierta]") === si, si));
  /** Toca el clip y espera a que la hoja esté quieta y ya tome toques. */
  const abrirHoja = async () => {
    await tocarSel(".caja .clip");
    const si = await hoja(true);
    await espera(650);
    return si;
  };
  const foto = async (nombre) => {
    if (fotos) writeFileSync(path.join(fotos, nombre), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  };
  return { cdp, en, hasta, centro, tocar, tocarSel, arrastrar, pellizcar, poner, abierto, selectores, hoja, abrirHoja, foto, atras: () => en(() => history.back()), cerrar: () => (ws.close(), app.kill()) };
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

// --- El recorrido ----------------------------------------------------------------------------------------------------------------------------
await con({ HILOS_CAPTURA: "lider", HILOS_TEMA: "oscuro" }, {}, async (a) => {
  ok(await a.abrirHoja(), "tocar el clip abre la hoja");
  const ops = await a.en(() => [...document.querySelectorAll(".adj-op")].map((b) => ({ n: b.querySelector("b").textContent, w: b.offsetWidth, h: b.offsetHeight })));
  ok(ops.map((x) => x.n).join() === "Fotos,Cámara,Archivos" && ops.every((x) => x.w >= 100 && x.h >= 100), `tres opciones grandes: ${ops.map((x) => `${x.n} ${x.w}×${x.h}`).join(", ")}`);
  ok(a.selectores.length === 0, "abrir la hoja todavía no abre ningún selector");

  await a.tocarSel('.adj-op[data-op="fotos"]');
  let s = await a.abierto(0);
  ok(s?.cual === "fotos" && s.accept === "image/*" && s.capture === null && s.modo === "selectMultiple", `Fotos abre en el mismo toque: ${JSON.stringify(s)}`);
  ok(await a.hoja(false), "la hoja se cierra al elegir la opción (y por lo tanto queda cerrada si se cancela)");
  ok((await a.en(fichas)) === 0, "cancelar el selector no adjunta nada");

  await a.abrirHoja();
  await a.tocarSel('.adj-op[data-op="camara"]');
  s = await a.abierto(1);
  ok(s?.cual === "camara" && s.accept === "image/*" && s.capture === "environment" && s.modo === "selectSingle", `Cámara: ${JSON.stringify(s)}`);
  await a.hoja(false);

  // Sin el explorador directo (iPhone, o Trama sin https) va el input sin `accept`.
  await a.en(() => (window.showOpenFilePicker = undefined));
  await a.abrirHoja();
  await a.tocarSel('.adj-op[data-op="archivos"]');
  s = await a.abierto(2);
  ok(s?.cual === "archivos" && s.accept === null && s.capture === null && s.modo === "selectMultiple", `Archivos sin explorador directo: ${JSON.stringify(s)}`);
  await a.hoja(false);

  // Con él (Chrome de Android), sin pasar por el menú de cámara.
  await a.en(() => {
    window.__directo = [];
    window.showOpenFilePicker = async (o) => {
      window.__directo.push({ ...o, gesto: navigator.userActivation.isActive });
      throw new DOMException("cancelado", "AbortError");
    };
  });
  await a.abrirHoja();
  await a.tocarSel('.adj-op[data-op="archivos"]');
  await a.hoja(false);
  await espera(200);
  const directo = await a.en(() => window.__directo);
  ok(directo.length === 1 && directo[0].multiple === true && directo[0].gesto === true && a.selectores.length === 3, `Archivos con explorador directo, dentro del toque y sin input: ${JSON.stringify(directo)}; cancelar no hace nada`);

  // La hoja también se cierra sin elegir: tocando afuera y con el Atrás.
  await a.abrirHoja();
  await a.tocar(200, 120);
  ok(await a.hoja(false), "tocar afuera cierra la hoja");
  await a.abrirHoja();
  await a.atras();
  ok((await a.hoja(false)) && (await a.en(() => document.querySelector(".app").hasAttribute("data-oculta"))), "el Atrás cierra la hoja y el chat sigue");

  // Una, con el texto ya escrito.
  await espera(300);
  await a.en(escribir, "Mirá cómo quedó");
  await a.poner("fotos", [IMAGENES[0]]);
  ok(await a.hasta(hay, 1), "una foto queda en la caja");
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

  // Lenta: se ve al instante, dice que la prepara y no se puede mandar sin ella.
  await a.en(() => {
    window.__bitmap = window.createImageBitmap;
    window.createImageBitmap = async (...p) => (await new Promise((r) => (window.__seguir = r)), window.__bitmap(...p));
  });
  await a.poner("fotos", [IMAGENES[1]]);
  ok(await a.hasta(() => !!document.querySelector('.adj-ficha[data-estado="preparando"] img')), "la miniatura aparece al instante, antes de estar lista");
  ok(await a.en(() => document.querySelector(".adj-espera")?.textContent === "Preparando…" && document.querySelector(".caja .prim").disabled), "dice «Preparando…» y Mandar espera");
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
  await a.tocarSel(".adj-otra");
  ok(await a.hasta(hay, 2), "Reintentar la suma");
  await sacarTodo(a);

  // HEIC: se dice en el momento y no entra como archivo.
  await a.poner("archivos", [HEIC]);
  const heic = await a.hasta(() => document.querySelector(".adj-motivo")?.textContent);
  ok(/HEIC/.test(heic ?? "") && (await a.en(() => !document.querySelector(".adj-otra, .adj-ficha img, .adj-ficha:not([data-estado])"))), `una HEIC se rechaza con el motivo («${heic}»), sin reintento ni archivo`);
  await sacarTodo(a);

  // Mientras la hoja baja, la caja ya se puede tocar.
  await a.abrirHoja();
  const clip = await a.centro(".caja .clip");
  await a.atras();
  await a.hoja(false);
  const debajo = await a.en(({ x, y }) => ({ clip: !!document.elementFromPoint(x, y)?.closest(".clip"), bajando: !!document.querySelector(".hoja-cel:not([data-abierta])") }), clip);
  ok(debajo.clip && debajo.bajando, `bajando, la hoja no tapa el clip ${JSON.stringify(debajo)}`);
});

// --- Una hoja a la vez: la del clip y «Cómo va» ------------------------------------------------------------------------------------------
await con({ HILOS_CAPTURA: "lider-estado", HILOS_VARIANTE: "abierta", HILOS_TEMA: "oscuro" }, {}, async (a) => {
  ok(await a.hoja(true), "«Cómo va» abierta, con la caja a la vista");
  await espera(900);
  await a.tocarSel(".caja .clip");
  await a.hasta(() => !!document.querySelector(".hoja-cel[data-abierta] .adj-ops"));
  await espera(700);
  const n = await a.en(() => ({ abiertas: document.querySelectorAll(".hoja-cel[data-abierta]").length, clip: !!document.querySelector(".hoja-cel[data-abierta] .adj-ops"), puestas: document.querySelectorAll(".hoja-cel").length, capa: history.state?.tramaCapa }));
  ok(n.abiertas === 1 && n.clip && n.puestas === 1 && n.capa === "hoja", `tocar el clip baja «Cómo va»: queda una sola hoja ${JSON.stringify(n)}`);
  await a.atras();
  ok((await a.hoja(false)) && (await a.en(() => document.querySelector(".app").hasAttribute("data-oculta"))), "un Atrás la cierra y el chat sigue");
});

// --- Las capturas, y que la imagen del chat ocupe el ancho ---------------------------------------------------------------------------------
for (const tema of ["oscuro", "claro"]) {
  await con({ HILOS_CAPTURA: "lider-nuevo", HILOS_TEMA: tema }, {}, async (a) => {
    ok((await a.abrirHoja()) && (await a.en(() => document.querySelectorAll(".hoja-cel[data-abierta]").length === 1)), `${tema}: en un chat nuevo el clip abre la hoja`);
    await a.foto(`chat-nuevo-hoja-412x915-${tema}.png`);
  });
  const nombre = (que) => `fotos-${que}-412x915-${tema}.png`;
  await con({ HILOS_CAPTURA: "lider", HILOS_TEMA: tema }, {}, async (a) => {
    // La hoja con «Pegar imagen»: un portapapeles de mentira con una imagen.
    await a.en(() => {
      Object.defineProperty(navigator, "permissions", { value: { query: async () => ({ state: "granted" }) }, configurable: true });
      Object.defineProperty(navigator, "clipboard", { value: { read: async () => [{ types: ["image/png"], getType: async () => new Blob(["x"], { type: "image/png" }) }] }, configurable: true });
    });
    await a.abrirHoja();
    ok(await a.hasta(() => document.querySelector(".adj-pegar")?.offsetHeight >= 44), `${tema}: con una imagen en el portapapeles aparece «Pegar imagen»`);
    await a.foto(nombre("1-hoja"));
    await a.atras();
    await a.hoja(false);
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

// --- En la computadora, como siempre ------------------------------------------------------------------------------------------------------
await con({ HILOS_CAPTURA: "lider-imagenes", HILOS_TEMA: "oscuro" }, { W: 1280, H: 800, celular: false }, async (a) => {
  const c = await a.centro(".caja .clip");
  await a.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: c.x, y: c.y, button: "left", clickCount: 1 });
  await a.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: c.x, y: c.y, button: "left", clickCount: 1 });
  const s = await a.abierto(0);
  ok(s?.cual === "escritorio" && s.accept === null && s.capture === null && s.modo === "selectMultiple", `computadora: el clip abre el selector de siempre ${JSON.stringify(s)}`);
  ok(await a.en(() => !document.querySelector(".hoja-cel, .adj-tira") && document.querySelectorAll('input[type="file"][data-adjuntar]').length === 1 && !!document.querySelector(".caja .adjuntos .miniatura")), "computadora: sin hoja ni tira, las miniaturas de siempre");
});

console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
