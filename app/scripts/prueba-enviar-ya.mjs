#!/usr/bin/env node
// Enviar con adjuntos a medio cargar (CDP, sin ventana, datos inventados), en el celular (412 px) y en la computadora: el globo aparece al
// toque, la caja queda libre, lo de atrás espera, se cambia de chat y vuelve, y sale un solo mensaje con todo. La lógica: tests/salida.test.ts.
// Al final, un video de 60 MB con un achicador de mentira: achica, sube y sale una vez; Cancelar lo pausa (tests/adjuntar-video.test.ts).
//   npm run build && node scripts/prueba-enviar-ya.mjs
//   FOTOS=<carpeta>   además deja las capturas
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
const carpeta = mkdtempSync(path.join(os.tmpdir(), "trama-enviar-ya-fotos-"));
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
  const casa = mkdtempSync(path.join(os.tmpdir(), "trama-enviar-ya-"));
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
const VIDEO = path.join(carpeta, "obra.mp4");
writeFileSync(VIDEO, "video de mentira".repeat(2000));
// La red frenada: ni la foto termina de prepararse ni el video de leerse hasta `soltar`.
const frenar = () => {
  window.__frenadas = [];
  const bitmap = window.createImageBitmap;
  window.createImageBitmap = (...a) => new Promise((ok, mal) => window.__frenadas.push(() => bitmap(...a).then(ok, mal)));
  const leer = Blob.prototype.arrayBuffer;
  Blob.prototype.arrayBuffer = function () {
    return this.name?.endsWith(".mp4") ? new Promise((ok, mal) => window.__frenadas.push(() => leer.call(this).then(ok, mal))) : leer.call(this);
  };
};
const soltar = () => window.__frenadas.splice(0).forEach((f) => f());
const globos = () => [...document.querySelectorAll(".salida-globo")].map((g) => ({ estado: g.dataset.estado, texto: g.textContent, pie: document.querySelector(`[data-salida-pie="${g.dataset.salida}"]`)?.textContent ?? "" }));
/** Toca Enviar y mide hasta que el globo está en la página. */
const enviar = async () => {
  const t0 = performance.now();
  document.querySelector(".caja .prim").click();
  while (!document.querySelector(".salida-globo") && performance.now() - t0 < 2000) await new Promise((r) => setTimeout(r, 5));
  return Math.round(performance.now() - t0);
};
const chats = () => [...document.querySelectorAll("[data-lider]")].map((e) => e.getAttribute("data-lider"));

for (const [nombre, opciones] of [["celu", {}], ["pc", { W: 1920, H: 1080, celular: false }]])
  await con({ HILOS_CAPTURA: "lider", HILOS_TEMA: "oscuro" }, opciones, async (a) => {
    const cual = nombre === "pc" ? "escritorio" : "fotos";
    await a.en(frenar);
    await a.poner(cual, [IMAGENES[0]]);
    await a.poner(nombre === "pc" ? "escritorio" : "archivos", [VIDEO]);
    await a.hasta(() => window.__frenadas.length >= 2);
    await a.en(escribir, "Mirá cómo quedó la obra");
    await espera(200);
    const ms = await a.en(enviar);
    ok(ms < 150, `${nombre}: el globo aparece en ${ms} ms`);
    await espera(400);
    let g = await a.en(globos);
    ok(g.length === 1 && g[0].estado === "cargando" && (await a.en(() => document.querySelector(".caja textarea").value === "")), `${nombre}: un globo cargando y la caja libre ${JSON.stringify(g)}`);
    await a.foto(nombre === "pc" ? "pc.png" : "celu-cargando.png");
    await a.en(escribir, "Y te paso lo que falta");
    await a.en(() => document.querySelector(".caja .prim").click());
    await espera(400);
    g = await a.en(globos);
    ok(g.length === 2 && /En espera/.test(g[1].pie), `${nombre}: el texto de atrás espera su turno`);
    if (nombre === "celu") await a.foto("celu-espera.png");
    // Irse a otro chat y volver.
    const [aca, otro] = await a.en(() => [document.querySelector('[data-lider][aria-current="true"]')?.getAttribute("data-lider"), [...document.querySelectorAll("[data-lider]:not([aria-current])")][0]?.getAttribute("data-lider")]);
    if (aca && otro) {
      await a.en((id) => document.querySelector(`[data-lider="${id}"]`).click(), otro);
      await espera(600);
      ok((await a.en(globos)).length === 0 && (await a.en(() => !!document.querySelector("[data-sin-salir]"))), `${nombre}: en otro chat no se ve el globo y la lista marca «sin salir»`);
      await a.en((id) => document.querySelector(`[data-lider="${id}"]`).click(), aca);
      await espera(600);
      ok((await a.en(globos)).length === 2, `${nombre}: al volver siguen los dos`);
    } else console.log(`     ${nombre}: sin lista de chats a la vista; no se probó cambiar de chat (${(await a.en(chats)).length})`);
    for (let i = 0; i < 20 && (await a.en(globos)).length; i++) {
      await a.en(soltar);
      await espera(200);
    }
    const dichos = await a.en(() => [...document.querySelectorAll(".conv .yo:not(.salida-globo)")].filter((e) => e.textContent.includes("Mirá cómo quedó la obra")).map((e) => ({ fotos: e.querySelectorAll("img").length, video: e.textContent.includes("obra.mp4") })));
    ok(dichos.length === 1 && dichos[0].fotos === 1 && dichos[0].video, `${nombre}: sale un solo mensaje con todo ${JSON.stringify(dichos)}`);
  });

await con({ HILOS_CAPTURA: "lider", HILOS_TEMA: "oscuro" }, {}, async (a) => {
  await a.en(frenar);
  await a.poner("fotos", [IMAGENES[1], IMAGENES[2], IMAGENES[3]]);
  await a.poner("archivos", [VIDEO]);
  await a.en(escribir, "Tres fotos y el video");
  await espera(200);
  await a.en(enviar);
  await espera(500);
  await a.foto("celu-varios.png");
  ok(/Cargando \d de 4/.test((await a.en(globos))[0]?.pie ?? ""), "varios: dice cuántos van");
});
await con({ HILOS_CAPTURA: "lider", HILOS_TEMA: "oscuro" }, {}, async (a) => {
  await a.en(frenar);
  await a.poner("fotos", [ROTA]);
  await a.en(escribir, "Mirá esta");
  await espera(200);
  await a.en(enviar);
  await a.en(soltar);
  await espera(600);
  await a.foto("celu-falla.png");
  ok((await a.en(globos))[0]?.estado === "falla", "la que falla lo dice en su globo");
  const caja = await a.en(() => [...document.querySelectorAll(".salida-rota")].map((e) => ({ w: e.offsetWidth, h: e.offsetHeight, texto: e.textContent, icono: !!e.querySelector("svg") })));
  ok(caja.length === 1 && caja[0].h >= 60 && caja[0].w >= 80 && caja[0].icono && caja[0].texto.includes("IMG_2041"), `la foto que no se lee es un recuadro con ícono y nombre ${JSON.stringify(caja)}`);
});

// Un video que no entra: el achicador y la subida son de mentira y los mueve la prueba.
const GRANDE = path.join(carpeta, "recorrida por la obra.mp4");
writeFileSync(GRANDE, Buffer.alloc(60 * 1024 * 1024));
const deMentira = () => {
  const MB = 1024 * 1024;
  window.__video = { veces: 0, cortes: 0 };
  window.tramaAchicadorDePrueba = (f, o) =>
    new Promise((ok, mal) => {
      window.__video.veces++;
      window.__video.avance = (parte) => o.avance({ hecho: parte, total: 1 });
      window.__video.listo = () => ok(new File([new Uint8Array(18 * MB)], f.name.replace(/\.\w+$/, ".mp4"), { type: "video/mp4" }));
      window.__video.mal = (motivo) => mal(Object.assign(new Error(motivo), { name: "ErrorVideo", motivo }));
      o.senal.addEventListener("abort", () => (window.__video.cortes++, window.__video.mal("cortado")));
    });
  window.tramaSubidaDePrueba = (bytes, control) =>
    new Promise((ok) => {
      window.__video.subir = (mb) => control?.avance?.(mb * MB, bytes);
      window.__video.subido = ok;
    });
};
const pie = () => document.querySelector("[data-salida-pie] [role]")?.textContent ?? "";
const conPie = (texto) => (document.querySelector("[data-salida-pie] [role]")?.textContent ?? "").includes(texto);
const hayVideo = (paso) => !!window.__video?.[paso];
const videoEn = (paso, x) => window.__video[paso](x);

await con({ HILOS_CAPTURA: "lider", HILOS_TEMA: "oscuro" }, {}, async (a) => {
  await a.en(deMentira);
  await a.poner("archivos", [GRANDE]);
  await a.hasta(hayVideo, "avance");
  await a.en(escribir, "La recorrida de hoy");
  await espera(300);
  // Los cuadros del recorrido, con cuánto dura cada uno en el video de muestra (centésimas de segundo).
  let k = 0;
  const cuadro = async (cs) => fotos && (await a.foto(`gif-${String(++k).padStart(2, "0")}-${cs}.png`));
  await cuadro(140);
  if (fotos) writeFileSync(path.join(fotos, "enviar.json"), JSON.stringify(await a.centro(".caja .prim")));
  await a.en(enviar);
  await espera(600);
  for (const parte of [0.04, 0.17, 0.4, 0.66, 0.88]) {
    await a.en(videoEn, "avance", parte);
    await espera(250);
    if (parte === 0.4) {
      ok((await a.en(pie)).includes("Achicando el video… 40 %"), `video: dice que achica (${await a.en(pie)})`);
      await a.foto("celu-achicando.png");
    }
    await cuadro(parte === 0.4 ? 130 : 80);
  }
  await a.en(videoEn, "listo");
  await a.hasta(hayVideo, "subir");
  for (const mb of [0, 3, 8, 13, 17]) {
    await a.en(videoEn, "subir", mb);
    await espera(250);
    if (mb === 3) {
      ok((await a.en(pie)).includes("Subiendo… 3 de 18 MB"), `video: después dice que sube (${await a.en(pie)})`);
      await a.foto("celu-subiendo.png");
    }
    await cuadro(mb === 3 ? 130 : 70);
  }
  await a.en(videoEn, "subido");
  // El chat de muestra tarda un momento en juntar el eco del mensaje con el de la conversación.
  await espera(3200);
  await cuadro(220);
  const sale = () => [...document.querySelectorAll(".conv .yo:not(.salida-globo)")].filter((e) => e.textContent.includes("La recorrida de hoy")).length;
  ok((await a.en(globos)).length === 0 && (await a.en(sale)) === 1, "video: sale una sola vez");
});

await con({ HILOS_CAPTURA: "lider", HILOS_TEMA: "oscuro" }, {}, async (a) => {
  await a.en(deMentira);
  await a.poner("archivos", [GRANDE]);
  await a.hasta(hayVideo, "avance");
  await a.en(videoEn, "avance", 0.4);
  await espera(300);
  ok(await a.hasta(() => document.querySelector(".adj-ficha .adj-espera")?.textContent.includes("Achicando el video… 40 %")), "video en la caja: dice que achica");
  await a.foto("caja-achicando.png");
  await a.en(escribir, "La recorrida de hoy");
  await a.en(enviar);
  await espera(400);
  await a.en(() => [...document.querySelectorAll(".salida-acciones button")].find((b) => b.textContent === "Cancelar").click());
  await espera(600);
  const caja = () => ({ cortes: window.__video.cortes, ficha: document.querySelector('.adj-ficha[data-estado="pausa"]')?.textContent ?? "", motivo: !!document.querySelector(".adj-motivo") });
  const c = await a.en(caja);
  ok(c.cortes === 1 && c.ficha.includes("En pausa") && c.ficha.includes("Seguir") && !c.motivo, `video: Cancelar lo corta y queda en pausa ${JSON.stringify(c)}`);
  await a.foto("caja-pausa.png");
  await a.en(enviar);
  ok(await a.hasta(() => window.__video.veces === 2), "video: Enviar lo arranca de nuevo");
  await a.en(videoEn, "mal", "sin-soporte");
  ok(await a.hasta(conPie, "Este aparato no puede achicar este video"), `video: el motivo, en palabras (${await a.en(pie)})`);
  await espera(1200);
  await a.foto("celu-motivo.png");
});

console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
