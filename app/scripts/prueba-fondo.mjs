#!/usr/bin/env node
// Prueba del fondo del celular (src/fondo.ts) en un teléfono de mentira: la app offscreen con fixtures, 412×915 a densidad 2, con el
// dedo y con el navegador de un teléfono (en la ventana de la PC el fondo no existe). Cuatro partes, sin tocar nada de la persona:
//   contraste  cada fondo, una foto muy clara y una muy contrastada × tres transparencias × oscuro y claro: el texto contra los
//              píxeles que tiene detrás en la captura (AA), en la lista, el chat y Ajustes
//   cuadros    con la CPU 4 veces más lenta: el arrastre de la lista y el scroll del chat contra «Sin fondo»
//   fotos      las capturas, en DIR (default /tmp/celu/fondo)
//   arranque   al recargar con una foto puesta, la app aparece con el fondo ya pintado (sin un cuadro opaco) y «Sin fondo» no deja nada
//   npm run build && node scripts/prueba-fondo.mjs [contraste|cuadros|arranque|fotos]   TEMAS=nord,claro  VISTAS=tablero,mision (las capturas de otros estados)  FOTO=<imagen para las capturas>
// Requiere ImageMagick (`magick`) y, para los cuadros, Chrome (`CHROME=<binario>`).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { ACENTOS, derivarAcento, VARS_ACENTO } from "../src/temas.ts";

const raiz = path.resolve(import.meta.dirname, "..");
const solo = process.argv[2] ?? null;
const DIR = path.resolve(process.env.DIR ?? "/tmp/celu/fondo");
const TEMAS = (process.env.TEMAS ?? "grafito,claro").split(",");
const FONDOS = ["aurora", "horizonte", "marea", "crepusculo", "brasa", "bosque"];
const PASOS = ["poca", "media", "mucha"];
const ANCHO = 412;
const ALTO = 915;
const UA = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
/** Corre el deslizador de transparencia como la persona (React escucha el `input` del campo). `i` cuenta desde «Poca» con `deNada` en 1. */
const correr = (i) => {
  const c = document.querySelector(".ap-rango");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(c, String(i));
  c.dispatchEvent(new Event("input", { bubbles: true }));
};
let fallas = 0;
let medidas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

const taller = mkdtempSync(path.join(os.tmpdir(), "trama-fondo-"));
const foto = {
  clara: path.join(taller, "clara.jpg"),
  contraste: path.join(taller, "contraste.png"),
};
execFileSync("magick", ["-size", "1600x1200", "gradient:#ffffff-#dfe8f2", "-quality", "92", foto.clara]);
execFileSync("magick", ["-size", "6x8", "pattern:gray50", "-filter", "point", "-resize", "1200x1600!", foto.contraste]);

/** Chrome de verdad con la GPU, para los cuadros: la ventana offscreen de Electron dibuja por software y ya va a 10 por segundo sin fondo. */
async function chrome(puerto, perfil, consulta) {
  const dist = path.join(raiz, "dist");
  const tipos = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
  const srv = http.createServer((q, r) => {
    const f = path.join(dist, path.normalize(new URL(q.url, "http://x").pathname));
    if (!f.startsWith(dist) || !existsSync(f)) return void r.writeHead(404).end();
    r.writeHead(200, { "content-type": tipos[path.extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  srv.unref();
  return spawn(process.env.CHROME ?? "google-chrome-stable", ["--headless=new", "--no-first-run", "--disable-extensions", "--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", `--user-data-dir=${perfil}`, `--remote-debugging-port=${puerto}`, `--window-size=${ANCHO},${ALTO}`, `http://127.0.0.1:${srv.address().port}/index.html?${consulta}`], { stdio: "ignore" });
}

async function abrir(estado, extra = {}, navegador = null) {
  const tmp = mkdtempSync(path.join(taller, "app-"));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const app = navegador ? await chrome(puerto, path.join(tmp, "perfil"), navegador) : lanzarElectron([raiz, `--remote-debugging-port=${puerto}`, `--ozone-override-screen-size=${ANCHO * 2},${ALTO * 2}`], {
    env: { ...process.env, HILOS_CAPTURA: estado, HILOS_CAPTURA_MS: "900000", HILOS_PRUEBA: "900", HILOS_IDIOMA: "es", HILOS_STATE: path.join(tmp, "estado"), HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), PA_STATE: path.join(tmp, "pa"), HILOS_TABLERO: "/bin/false", HILOS_AGY: "/nonexistent/agy", ...extra },
    stdio: ["ignore", "ignore", process.env.DEPURAR ? "inherit" : "ignore"],
  });
  let cerrando = false;
  app.on("exit", (c, senal) => !cerrando && (console.log(`FALLA la app se cerró sola (${c ?? senal})`), process.exit(1)));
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
  const eventos = new Set();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id) pend.get(m.id)?.(m), pend.delete(m.id);
    else for (const f of eventos) f(m);
  });
  const cdp = (method, params = {}) =>
    new Promise((r) => {
      pend.set(++n, r);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, ...args) => {
    for (let i = 0; i < 100; i++) {
      if (await en(fn, ...args).catch(() => null)) return true;
      await espera(100);
    }
    return false;
  };
  await cdp("Page.enable");
  await cdp("DOM.enable");
  await cdp("Runtime.enable");
  eventos.add((m) => m.method === "Runtime.exceptionThrown" && console.log("      (error en la página)", m.params.exceptionDetails.exception?.description?.slice(0, 300) ?? m.params.exceptionDetails.text));
  await cdp("Emulation.setUserAgentOverride", { userAgent: UA });
  await cdp("Emulation.setDeviceMetricsOverride", { width: ANCHO, height: ALTO, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const a = {
    cdp, en, hasta, eventos,
    /** Recarga con ese tema, fondo y paso: pasa por el camino de verdad (el script de index.html). */
    async poner(tema, fondo, paso = "media") {
      const url = await en((tema, fondo) => {
        const q = new URLSearchParams(location.search);
        q.set("tema", tema);
        window.__porRecargar = true;
        localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }));
        if (fondo) localStorage.setItem("trama.fondo", fondo);
        else localStorage.removeItem("trama.fondo");
        return `${location.origin === "null" ? "file://" : location.origin}${location.pathname}?${q}`;
      }, tema, fondo ? JSON.stringify({ id: fondo, paso, v: 2 }) : null);
      // La app no deja navegar desde la página: se pide de afuera.
      await cdp("Page.navigate", { url });
      if (!(await hasta(() => !window.__porRecargar && document.readyState === "complete" && !!document.querySelector(".app .hilo")))) {
        throw new Error("la página no terminó de recargar");
      }
      await en(() => document.fonts.ready.then(() => true));
      await espera(400);
    },
    /** De lo abierto a la lista, o a Ajustes > General con la fila del fondo a la vista. */
    async ir(vista) {
      if (vista === "lista") {
        for (let i = 0; i < 20 && (await en(() => document.querySelector(".app").hasAttribute("data-oculta"))); i++) {
          await en(() => document.querySelector(".hilo .lado, .migas button")?.click());
          await espera(400);
        }
      }
      if (vista === "ajustes") {
        const esta = () => en(() => !!document.querySelector('.ap')?.getClientRects().length);
        if (!(await esta()) && !(await en(() => !!document.querySelector(".pn-main")?.getClientRects().length))) {
          await a.ir("lista");
          await en(() => [...document.querySelectorAll(".riel button")].find((b) => /ajustes/i.test(b.getAttribute("aria-label") ?? b.dataset.tip ?? ""))?.click());
          if (!(await hasta(() => !!document.querySelector(".pn-main")?.getClientRects().length))) throw new Error("no abrió Ajustes");
        }
        if (!(await esta())) {
          for (let i = 0; i < 3 && !(await en(() => !!document.querySelector('.aj-it[data-cat="apariencia"]')?.getClientRects().length)); i++) {
            await en(() => document.querySelector(".aj-volver, .pn-main .migas button")?.click());
            await espera(400);
          }
          await en(() => document.querySelector('.aj-it[data-cat="apariencia"]')?.click());
          if (!(await hasta(() => !!document.querySelector('.ap')?.getClientRects().length))) throw new Error("no abrió Apariencia");
        }
        await en(() => document.querySelector('[data-pestana="fondo"]')?.click());
        await en(() => document.querySelector('[data-opc="ajustes.fondo"]').scrollIntoView({ block: "start" }));
      }
      await espera(500);
    },
    async captura() {
      return Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64");
    },
    /** La foto por el camino de la persona: el campo de archivo de Ajustes. */
    async elegirFoto(archivo) {
      const raizDom = (await cdp("DOM.getDocument", { depth: 0 })).result.root.nodeId;
      const { nodeId } = (await cdp("DOM.querySelector", { nodeId: raizDom, selector: '[data-opc="ajustes.fondo"] input[type="file"]' })).result;
      await cdp("DOM.setFileInputFiles", { nodeId, files: [archivo] });
      await espera(200);
      const puesta = await hasta(() => document.documentElement.dataset.fondo === "foto" && document.getElementById("fondo-app")?.style.backgroundImage.includes("blob:") && !document.querySelector('.fondo-nota[role="status"]')?.textContent.includes("Preparando"));
      await espera(400);
      return puesta;
    },
    pesoFoto: () =>
      en(() => new Promise((r) => {
        const p = indexedDB.open("trama-fondo", 1);
        p.onsuccess = () => {
          const g = p.result.transaction("foto").objectStore("foto").get("actual");
          g.onsuccess = () => (p.result.close(), r(g.result ? { oscuro: g.result.oscuro.size, claro: g.result.claro.size, tipo: g.result.oscuro.type } : null));
        };
      })),
    cerrar: () => ((cerrando = true), ws.close(), app.kill()),
  };
  return a;
}

// --- Contraste -------------------------------------------------------------------------------------

/** Cada renglón de texto a la vista: dónde está, su color, su opacidad y si es grande. */
const textos = () => {
  const g = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const rgba = (c) => {
    g.clearRect(0, 0, 1, 1);
    g.fillStyle = c;
    g.fillRect(0, 0, 1, 1);
    const [r, v, a, o] = g.getImageData(0, 0, 1, 1).data;
    return [r, v, a, o / 255];
  };
  const sale = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const el = n.parentElement;
    if (!n.textContent.trim() || !el || el.closest("script, style, [aria-disabled='true'], [data-cero], [data-apagado], :disabled, .oculto")) continue;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden") continue;
    let opacidad = 1;
    for (let p = el; p; p = p.parentElement) opacidad *= Number(getComputedStyle(p).opacity);
    if (opacidad < 0.05) continue;
    // Lo que de verdad se ve: adentro de todas las cajas que recortan (un botón corrido debajo de la cabecera no cuenta).
    let [arr, aba] = [0, innerHeight];
    for (let p = el; p; p = p.parentElement)
      if (getComputedStyle(p).overflowY !== "visible") {
        const b = p.getBoundingClientRect();
        [arr, aba] = [Math.max(arr, b.top), Math.min(aba, b.bottom)];
      }
    const rango = document.createRange();
    rango.selectNodeContents(n);
    for (const r of rango.getClientRects()) {
      if (r.width < 3 || r.height < 5 || r.top < arr || r.left < 0 || r.bottom > aba || r.right > innerWidth) continue;
      const arriba = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!arriba || !(el.contains(arriba) || arriba.contains(el))) continue;
      const c = rgba(s.color);
      const px = parseFloat(s.fontSize);
      sale.push({ x: r.left, y: r.top, w: r.width, h: r.height, c, o: opacidad * c[3], grande: px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700), que: `${String(el.className.baseVal ?? el.className).split(" ")[0] || el.tagName.toLowerCase()} «${n.textContent.trim().slice(0, 22)}»` });
    }
  }
  return sale;
};
const lineal = Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
const luz = (r, g, b) => 0.2126 * lineal[Math.round(r)] + 0.7152 * lineal[Math.round(g)] + 0.0722 * lineal[Math.round(b)];

/** El contraste de cada texto contra lo que de verdad quedó pintado detrás (la captura con las letras transparentes): el 2 % peor. */
async function medir(a) {
  const lista = await a.en(textos);
  await a.en(() => {
    const s = document.createElement("style");
    s.id = "sin-letras";
    s.textContent = "*,*::before,*::after{transition:none!important;animation:none!important}body *{color:transparent!important;-webkit-text-fill-color:transparent!important;text-decoration-color:transparent!important}body svg{visibility:hidden!important}";
    document.head.append(s);
  });
  await espera(150);
  const png = await a.captura();
  await a.en(() => {
    const s = document.getElementById("sin-letras");
    // Al devolver el color, todavía se desactivan las transiciones: de otro modo la siguiente
    // medición puede tomar las letras a medio camino desde transparent.
    s.textContent = "*,*::before,*::after{transition:none!important;animation:none!important}";
    void document.body.offsetWidth;
    s.remove();
  });
  const px = execFileSync("magick", ["png:-", "-depth", "8", "rgb:-"], { input: png, maxBuffer: 1 << 28 });
  const W = ANCHO * 2;
  const mal = new Map();
  let peor = { r: 99, que: "" };
  for (const t of lista) {
    const rs = [];
    // La franja de las letras: la caja del renglón es más alta que un botón o una marca redonda y se llevaba lo de afuera.
    for (let y = Math.round((t.y + t.h * 0.25) * 2); y < Math.round((t.y + t.h * 0.75) * 2); y += 2)
      for (let x = Math.round(t.x * 2); x < Math.round((t.x + t.w) * 2); x += 3) {
        const i = (y * W + x) * 3;
        const f = [px[i], px[i + 1], px[i + 2]];
        const lf = luz(...f);
        const lt = luz(...f.map((v, k) => v + (t.c[k] - v) * t.o));
        rs.push((Math.max(lf, lt) + 0.05) / (Math.min(lf, lt) + 0.05));
      }
    rs.sort((p, q) => p - q);
    const r = rs[Math.floor(rs.length * 0.02)];
    if (!t.grande && r < peor.r) peor = { r, que: t.que };
    if (r < (t.grande ? 3 : 4.5)) mal.set(t.que, r.toFixed(2));
  }
  return { n: lista.length, mal, peor };
}

async function contraste() {
  const VISTAS = process.env.VISTAS?.split(",").map((e) => [e === "lista" ? "lider" : e === "chat" ? "normal" : e, e]) ?? [["lider", "chat"], ["lider", "lista"], ["normal", "chat"], ["ajustes", "ajustes"]];
  // Con ACENTOS=todos, sobre las dos fotos (los dos extremos) se repite cada medición con los 8 acentos y uno propio oscuro.
  const acentos = process.env.ACENTOS === "todos" ? [null, ...ACENTOS.map((m) => m.hex), "#3a1fb8"] : [null];
  const acentuar = (a, hex) => a.en((nombres, vars) => {
    // Sin transiciones: el color se lee enseguida y a mitad de camino daba el del acento anterior.
    if (!document.getElementById("quieto")) document.head.insertAdjacentHTML("beforeend", '<style id="quieto">*,*::before,*::after{transition:none!important}</style>');
    for (const n of nombres) document.documentElement.style.removeProperty(n);
    for (const [k, v] of vars) document.documentElement.style.setProperty(k, v);
  }, VARS_ACENTO, hex ? Object.entries(derivarAcento(hex)) : []);
  for (const [estado, vista] of VISTAS) {
    const a = await abrir(estado);
    // En Ajustes se miden las tres pestañas de Apariencia, no sólo la del fondo.
    const partes = vista === "ajustes" ? ["fondo", "color", "letra"] : [null];
    const mostrar = async (parte) => {
      if (!parte) return;
      await a.en((parte) => {
        document.querySelector(`[data-pestana="${parte}"]`).click();
        document.querySelector(".ap-panel").scrollTop = 0;
      }, parte);
      await espera(250);
    };
    try {
      // La foto se elige en Ajustes y queda en este perfil: en las otras vistas se abre Ajustes una vez para ponerla.
      for (const tema of TEMAS) {
        await a.poner(tema, null);
        await a.ir(vista);
        const base = new Map();
        for (const parte of partes) {
          await mostrar(parte);
          for (const hex of acentos) {
            await acentuar(a, hex);
            base.set(`${parte}${hex}`, (await medir(a)).mal);
          }
        }
        for (const fondo of process.env.FONDOS?.split(",") ?? [...FONDOS, "clara", "contraste"]) {
          if (foto[fondo]) {
            await a.poner(tema, "aurora");
            await ponerFotoDirecta(a, foto[fondo]);
          }
          const pasos = process.env.PASOS?.split(",") ?? PASOS;
          await a.poner(tema, foto[fondo] ? "foto" : fondo, pasos[0]);
          await a.ir(vista);
          for (const paso of pasos) {
            if (vista === "ajustes") {
              await mostrar("fondo");
              await a.en(correr, PASOS.indexOf(paso) + 1);
            } else {
              // La prueba de arranque recorre el selector real; acá medimos los tres tintes sin recargar toda la conversación.
              await a.en((paso) => { document.documentElement.dataset.fondoPaso = paso; }, paso);
            }
            for (const parte of partes) {
              await mostrar(parte);
              for (const hex of foto[fondo] ? acentos : [null]) {
                await acentuar(a, hex);
                await a.en(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
                const m = await medir(a);
                const sin = base.get(`${parte}${hex}`);
                const nuevas = [...m.mal].filter(([q, r]) => !sin.has(q) || r < sin.get(q) - 0.05);
                const bien = nuevas.length === 0;
                if (!bien || !process.env.CALLADO) ok(bien, `${tema} ${estado}/${vista}${parte ? `/${parte}` : ""} ${fondo} ${paso}${hex ? ` acento ${hex}` : ""}: ${m.n} textos, el peor ${m.peor.r.toFixed(2)} ${m.peor.que}${bien ? "" : ` | bajo AA: ${nuevas.slice(0, 8).map(([q, r]) => `${r} ${q}`).join(" · ")}`}`);
                medidas++;
              }
            }
          }
        }
        const ya = new Map();
        for (const [k, mal] of base) for (const [q, r] of mal) ya.set(q, `${r} ${q} (${k.replace("null", "").replace("null", "") || "tema"})`);
        if (ya.size) console.log(`      (ya estaban bajo AA sin fondo, ${tema} ${estado}/${vista}: ${[...ya.values()].join(" · ")})`);
        console.log(`      ${tema} ${estado}/${vista}: ${medidas} mediciones hasta acá, ${fallas} fallas`);
      }
    } finally {
      a.cerrar();
    }
  }
}

/** La foto, desde cualquier vista: abre el panel de Ajustes por su botón de la lista y usa el campo de archivo. */
async function ponerFotoDirecta(a, archivo) {
  if (!(await a.en(() => !!document.querySelector('[data-opc="ajustes.fondo"] input')))) {
    await a.ir("lista");
    await a.en(() => [...document.querySelectorAll(".riel button")].find((b) => /ajustes/i.test(b.getAttribute("aria-label") ?? b.dataset.tip ?? ""))?.click());
    await a.hasta(() => !!document.querySelector(".pn-main"));
    await espera(500);
    await a.ir("ajustes");
  }
  if (!(await a.elegirFoto(archivo))) {
    writeFileSync(path.join(taller, "no-quedo.png"), await a.captura());
    const que = await a.en(() => ({ url: location.href.slice(-160), listo: document.readyState, raiz: document.getElementById("root")?.innerHTML.length, ua: navigator.userAgent.slice(0, 40), fondo: document.documentElement.dataset.fondo, campo: !!document.querySelector('[data-opc="ajustes.fondo"] input'), aviso: document.querySelector(".fondo-pie")?.textContent, vista: document.querySelector(".hilo")?.textContent.slice(0, 80) }));
    throw new Error(`la foto no quedó puesta: ${JSON.stringify(que)} (${taller}/no-quedo.png)`);
  }
}

// --- Cuadros ---------------------------------------------------------------------------------------

async function traza(a, hacer) {
  const ev = [];
  let fin;
  const listo = new Promise((r) => (fin = r));
  const oye = (m) => {
    if (m.method === "Tracing.dataCollected") ev.push(...m.params.value);
    if (m.method === "Tracing.tracingComplete") fin();
  };
  a.eventos.add(oye);
  await a.cdp("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["devtools.timeline", "cc", "benchmark"] } });
  await a.en(() => {
    window.__cuadros = [];
    let antes = performance.now();
    const f = (t) => (window.__cuadros.push(t - antes), (antes = t), (window.__raf = requestAnimationFrame(f)));
    window.__raf = requestAnimationFrame(f);
  });
  await hacer();
  const raf = await a.en(() => (cancelAnimationFrame(window.__raf), window.__cuadros.slice(2)));
  await a.cdp("Tracing.end");
  await listo;
  a.eventos.delete(oye);
  if (process.env.TRAZA) writeFileSync(process.env.TRAZA, JSON.stringify(ev));
  // Cada cuadro del compositor (lo que de verdad llega a la pantalla, también cuando el hilo principal está ocupado).
  const estados = ev.filter((e) => e.name === "PipelineReporter" && e.ph === "b").map((e) => e.args?.chrome_frame_reporter ?? e.args?.frame_reporter ?? {});
  const dibujados = estados.filter((e) => /PRESENTED/.test(e.state)).length;
  const perdidos = estados.filter((e) => /DROPPED/.test(e.state) && e.affects_smoothness).length;
  const suma = (n) => ev.filter((e) => e.name === n).reduce((s, e) => s + (e.dur ?? 0), 0) / 1000;
  raf.sort((p, q) => p - q);
  return { dibujados, perdidos, lentos: raf.filter((x) => x > 25).length, p95: raf[Math.floor(raf.length * 0.95)] ?? 0, cuadros: raf.length, pintar: suma("Paint") + suma("RasterTask") };
}

async function cuadros() {
  const a = await abrir(null, {}, "captura=lider-formato&fixtures=1&idioma=es");
  try {
    await a.poner("grafito", "aurora");
    await ponerFotoDirecta(a, foto.contraste);
    const peso = await a.pesoFoto();
    ok(peso.oscuro + peso.claro <= 120_000, `lo guardado pesa ${((peso.oscuro + peso.claro) / 1000).toFixed(1)} KB (${peso.tipo}: ${peso.oscuro} + ${peso.claro} bytes)`);
    console.log(`      dibuja: ${await a.en(() => { const g = document.createElement("canvas").getContext("webgl"); return g ? g.getParameter(g.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? g.RENDERER) : "sin GPU"; })}`);
    const VUELTAS = Number(process.env.VUELTAS ?? 4);
    const junto = {};
    for (let v = 0; v <= VUELTAS; v++) {
      for (const fondo of [null, "aurora", "foto", null, "aurora", "foto"].slice(v % 3, (v % 3) + 3)) {
        await a.poner("grafito", fondo, "mucha");
        // En modo captura la app no atiende el puntero: acá hace falta el dedo.
        await a.en(() => document.head.insertAdjacentHTML("beforeend", "<style>.app{pointer-events:auto!important}</style>"));
        await a.cdp("Emulation.setCPUThrottlingRate", { rate: 4 });
        await espera(800);
        const toque = (type, x, y = 500) => a.cdp("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
        const mide = {
          scroll: async () => {
            for (let n = 0; n < 4; n++) {
              // Ida y vuelta, así no se queda sin conversación.
              const [de, sentido] = n % 2 ? [700, -1] : [250, 1];
              await toque("touchStart", 200, de);
              for (let i = 1; i <= 30; i++) {
                await toque("touchMove", 200, de + sentido * i * 15);
                await espera(16);
              }
              await toque("touchEnd");
              await espera(150);
            }
          },
          arrastre: async () => {
            for (const [de, hacia] of [[60, 380], [380, 60], [60, 380]]) {
              await toque("touchStart", de);
              for (let i = 1; i <= 30; i++) {
                await toque("touchMove", de + ((hacia - de) * i) / 30);
                await espera(16);
              }
              await toque("touchEnd", hacia);
              await espera(500);
            }
          },
        };
        for (const [que, f] of Object.entries(mide)) {
          const t0 = Date.now();
          const r = await traza(a, f);
          if (process.env.DEPURAR) writeFileSync(`/tmp/celu/d-${que}-${fondo}.png`, await a.captura());
          if (process.env.DEPURAR) console.log(`      ${v} ${que} ${fondo} ${Date.now() - t0} ms`, JSON.stringify(r));
          const k = `${que} ${fondo ?? "sin fondo"}`;
          // La primera vuelta calienta (compilar, texturas) y no cuenta.
          if (v > 0) (junto[k] ??= []).push(r);
        }
        await a.cdp("Emulation.setCPUThrottlingRate", { rate: 1 });
      }
    }
    for (const [k, rs] of Object.entries(junto)) ok(rs.every((r) => r.dibujados > 40), `${k}: de verdad se movió (${rs.map((r) => r.dibujados).join(", ")} cuadros dibujados)`);
    const tot = (k, c) => junto[k].reduce((s, r) => s + r[c], 0);
    for (const que of ["scroll", "arrastre"]) {
      for (const f of ["sin fondo", "aurora", "foto"]) {
        const k = `${que} ${f}`;
        const d = tot(k, "dibujados");
        const p = tot(k, "perdidos");
        console.log(`      ${k.padEnd(20)} dibujados ${d}, perdidos ${p}; rAF ${tot(k, "cuadros")} cuadros, ${tot(k, "lentos")} de más de 25 ms, p95 ${(tot(k, "p95") / VUELTAS).toFixed(1)} ms; pintar ${(tot(k, "pintar") / VUELTAS).toFixed(0)} ms`);
        if (f !== "sin fondo") {
          // Por vuelta y con la mediana: la máquina hace otras cosas. El margen es lo que «Sin fondo» varía contra sí mismo, con un piso de 3 puntos.
          const serie = (x, f) => junto[x].map(f).sort((p, q) => p - q);
          const medio = (l) => (l[Math.floor((l.length - 1) / 2)] + l[Math.ceil((l.length - 1) / 2)]) / 2;
          const b = `${que} sin fondo`;
          for (const [nombre, f] of [["perdidos", (r) => r.perdidos / (r.perdidos + r.dibujados)], ["lentos", (r) => r.lentos / r.cuadros]]) {
            const [con, sin] = [serie(k, f), serie(b, f)];
            const margen = Math.max(0.03, (sin[Math.floor(sin.length * 0.75)] - sin[Math.floor(sin.length * 0.25)]) / 2);
            const pct = (n) => `${(n * 100).toFixed(1)} %`;
            ok(medio(con) <= medio(sin) + margen, `${k}: ${nombre}, mediana ${pct(medio(con))} contra ${pct(medio(sin))} sin fondo (de ${pct(sin[0])} a ${pct(sin.at(-1))}; margen ${pct(margen)})`);
          }
        }
      }
    }
  } finally {
    a.cerrar();
  }
}

// --- Arranque --------------------------------------------------------------------------------------

async function arranque() {
  const a = await abrir("ajustes");
  try {
    const nada = () => ({ capa: !!document.getElementById("fondo-app"), datos: Object.keys(document.documentElement.dataset).filter((k) => /fondo|vidrio/.test(k)), guardado: localStorage.getItem("trama.fondo"), modulo: performance.getEntriesByType("resource").some((e) => /fondo-foto/.test(e.name)) });
    await a.poner("grafito", "aurora");
    const detalle = path.join(taller, "detalle.png");
    execFileSync("magick", ["-size", "1600x1600", "xc:gray", "-seed", "17", "+noise", "Random", detalle]);
    await ponerFotoDirecta(a, detalle);
    const peso = await a.pesoFoto();
    ok(peso.oscuro + peso.claro <= 120_000, `foto con detalle: ${peso.oscuro + peso.claro} bytes entre las dos versiones`);
    await a.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `new MutationObserver((_, m) => {
      const app = document.querySelector(".app");
      if (!app) return;
      m.disconnect();
      const capa = document.getElementById("fondo-app");
      window.__primero = { capa: capa ? getComputedStyle(capa).backgroundImage.slice(0, 9) : null, vidrio: document.documentElement.dataset.vidrio, tardo: Math.round(performance.now()) };
    }).observe(document, { childList: true, subtree: true });` });
    await a.poner("grafito", null);
    const primeroSin = await a.en(() => window.__primero);
    ok(primeroSin && !primeroSin.capa && !primeroSin.vidrio, `sin fondo la app nace sin capa (${JSON.stringify(primeroSin)})`);
    await a.poner("grafito", "aurora");
    const primeraEscena = await a.en(() => window.__primero);
    ok(primeraEscena?.capa?.startsWith("url(") && primeraEscena.vidrio === "si", `la escena nace con el fondo pintado (${JSON.stringify(primeraEscena)})`);
    await a.poner("grafito", "foto");
    const p = await a.en(() => window.__primero);
    ok(p?.capa?.startsWith("url(") && p.vidrio === "si", `con una foto, la app nace con el fondo pintado (${JSON.stringify(p)})`);
    await a.ir("ajustes");
    await a.en(() => document.querySelector('[data-fondo-id="marea"]').click());
    await a.en(correr, 3);
    const v = await a.en(() => [document.documentElement.dataset.fondo, document.documentElement.dataset.fondoPaso, localStorage.getItem("trama.fondo")]);
    ok(v[0] === "marea" && v[1] === "mucha" && v[2] === '{"id":"marea","paso":"mucha","v":2}', `elegir otro fondo y «Mucha» se ve al toque y queda guardado (${v.join(" ")})`);
    await a.cdp("Emulation.setDeviceMetricsOverride", { width: 1000, height: ALTO, deviceScaleFactor: 2, mobile: true });
    ok(await a.hasta(() => !document.getElementById("fondo-app") && !document.documentElement.dataset.fondo), "la vista ancha no lleva fondo");
    await a.cdp("Emulation.setDeviceMetricsOverride", { width: ANCHO, height: ALTO, deviceScaleFactor: 2, mobile: true });
    ok(await a.hasta(() => document.documentElement.dataset.fondo === "marea"), "al volver a la vista angosta recupera la elección");
    await a.en(() => document.querySelector('[data-fondo-id="sin"]').click());
    const s = await a.en(nada);
    ok(!s.capa && s.datos.length === 0 && s.guardado === null, "«Sin fondo» no deja capa, ni atributos, ni nada guardado");
    await a.poner("grafito", null);
    const r = await a.en(nada);
    ok(!r.capa && r.datos.length === 0, "y al recargar tampoco");
  } finally {
    a.cerrar();
  }
}

// --- Fotos -----------------------------------------------------------------------------------------

async function fotos() {
  mkdirSync(DIR, { recursive: true });
  const paisaje = process.env.FOTO ?? foto.contraste;
  const vistas = process.env.VISTAS?.split(",").map((e) => [e === "lista" ? "lider" : e === "chat" ? "normal" : e, e]) ?? [["lider", "lista"], ["normal", "chat"], ["ajustes", "ajustes"]];
  const fondos = process.env.FONDOS?.split(",") ?? ["aurora", "crepusculo", "foto"];
  const pasos = process.env.PASOS?.split(",") ?? [process.env.PASO ?? "media"];
  for (const [estado, vista] of vistas) {
    const a = await abrir(estado);
    try {
      for (const tema of TEMAS) {
        if (fondos.includes("foto")) {
          await a.poner(tema, "aurora");
          await ponerFotoDirecta(a, paisaje);
        }
        for (const fondo of fondos) for (const paso of pasos) {
          await a.poner(tema, fondo, paso);
          await a.ir(vista);
          writeFileSync(path.join(DIR, `${vista}-${fondo}-${tema === "claro" ? "claro" : tema === "grafito" ? "oscuro" : tema}-${paso}.png`), await a.captura());
        }
      }
    } finally {
      a.cerrar();
    }
  }
  console.log(`      capturas en ${DIR}`);
}

/** Ajustes > Apariencia: elegir, ver, deshacer, «antes», salir y volver a abrir; las capturas, en DIR. */
async function aparienciaPrueba() {
  mkdirSync(DIR, { recursive: true });
  const a = await abrir("ajustes");
  const click = async (sel, i = 0) => {
    const hay = await a.en((sel, i) => { const b = document.querySelectorAll(sel)[i]; b?.click(); return !!b; }, sel, i);
    if (!hay) ok(false, `no está ${sel} [${i}]`);
    await espera(1100);
  };
  const estado = () => a.en(() => {
    const r = document.documentElement;
    return { tema: r.dataset.tema, acento: r.style.getPropertyValue("--acento"), letra: r.style.getPropertyValue("--letra"), sans: r.style.getPropertyValue("--font-sans"), mono: r.style.getPropertyValue("--font-mono"), fondo: r.dataset.fondo ?? "sin", paso: r.dataset.fondoPaso ?? "" };
  });
  const foto1 = async (nombre) => {
    await a.en(() => { for (const e of document.querySelectorAll(".aj-cont, .conv-zona")) e.scrollTop = 0; });
    await espera(400);
    writeFileSync(path.join(DIR, `${nombre}.png`), await a.captura());
  };
  try {
    await a.poner("grafito", null);
    await a.ir("ajustes");
    const antes = await estado();
    ok(await a.en(() => document.querySelector(".ap-deshacer").disabled), "sin cambios no hay nada que deshacer");
    const probar = async (que, pestana, sel, i, campo) => {
      await click(`[data-pestana="${pestana}"]`);
      const previo = await estado();
      await click(sel, i);
      const nuevo = await estado();
      ok(nuevo[campo] !== previo[campo], `${que}: se ve al toque (${String(previo[campo]).slice(0, 20)} → ${String(nuevo[campo]).slice(0, 20)})`);
      await click(".ap-deshacer");
      ok((await estado())[campo] === previo[campo], `${que}: deshacer lo devuelve`);
      await click(sel, i);
    };
    await probar("tema", "color", '.ap-temas button[data-tema-id="tinta"]', 0, "tema");
    await probar("acento", "color", '.pn-muestra-btn[data-acento="agua"]', 0, "acento");
    await probar("fondo", "fondo", '[data-fondo-id="aurora"]', 0, "fondo");
    const paso0 = (await estado()).paso;
    await a.en(correr, 3);
    await espera(1100);
    ok((await estado()).paso === "mucha", `transparencia: se ve al toque (${paso0} → mucha)`);
    await click(".ap-deshacer");
    ok((await estado()).paso === paso0, "transparencia: deshacer la devuelve");
    await a.en(correr, 2);
    await probar("letra", "letra", ".pn-letra button", 2, "letra");
    for (const [opc, campo] of [["ajustes.fuente", "sans"], ["ajustes.mono", "mono"]]) {
      await click(`[data-opc="${opc}"] .pick > .pbtn`);
      const previo = await estado();
      await a.en(() => [...document.querySelectorAll('[role="option"], [role="menuitemradio"]')].filter((e) => e.getClientRects().length)[1]?.click());
      await espera(1100);
      ok((await estado())[campo] !== previo[campo], `${campo}: se ve al toque`);
    }
    const elegido = await estado();
    const apretar = (tipo) => a.en((tipo) => document.querySelector(".ap-antes").dispatchEvent(new KeyboardEvent(tipo, { key: " ", bubbles: true })), tipo);
    await apretar("keydown");
    await espera(400);
    const viendo = await estado();
    ok(viendo.tema === antes.tema && viendo.fondo === antes.fondo, `«antes» muestra lo de antes (${viendo.tema}, ${viendo.fondo})`);
    await apretar("keyup");
    await espera(400);
    ok(JSON.stringify(await estado()) === JSON.stringify(elegido), "al soltar vuelve lo elegido");
    const chicos = await a.en(() => [...document.querySelectorAll(".ap button")].filter((b) => b.getClientRects().length && !b.closest("[inert]") && !b.classList.contains("apoyo-info")).map((b) => [b.className || b.textContent.trim(), Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height)]).filter(([, w, h]) => w < 48 || h < 48));
    ok(!chicos.length, `blancos de 48 px (letra) ${JSON.stringify(chicos)}`);
    await foto1("letra");
    await click('[data-pestana="color"]');
    await foto1("color");
    await click('[data-opc="ajustes.temaMio"] .ap-fila');
    await a.en(() => document.querySelector('[data-opc="ajustes.temaMio"]').scrollIntoView({ block: "start" }));
    await espera(400);
    writeFileSync(path.join(DIR, "armar-el-mio.png"), await a.captura());
    await click('[data-pestana="fondo"]');
    await foto1("fondo");
    await a.en(() => history.back());
    await espera(600);
    ok(JSON.stringify(await estado()) === JSON.stringify(elegido), "el Atrás sin «Listo» no pierde nada");
    await a.poner(elegido.tema, "aurora", elegido.paso);
    await a.ir("ajustes");
    const re = await estado();
    ok(re.tema === elegido.tema && re.fondo === "aurora", `al volver a abrir sigue lo elegido (${re.tema}, ${re.fondo})`);
    const clara = process.env.FOTO ?? foto.contraste;
    ok(await a.elegirFoto(clara), "la foto propia queda puesta");
    await foto1("foto-propia");
    await click(".ap-deshacer");
    ok((await estado()).fondo === "aurora", "deshacer saca la foto");
  } finally {
    a.cerrar();
  }
}

if (solo === "apariencia") await aparienciaPrueba();
if (!solo || solo === "contraste") await contraste();
if (!solo || solo === "cuadros") await cuadros();
if (!solo || solo === "arranque") await arranque();
if (!solo || solo === "fotos") await fotos();
console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo ok");
process.exit(fallas ? 1 : 0);
