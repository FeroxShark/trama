#!/usr/bin/env node
// Prueba del fondo del celular (src/fondo.ts) en un teléfono de mentira: la app offscreen con fixtures, 412×915 a densidad 2, con el
// dedo y con el navegador de un teléfono (en la ventana de la PC el fondo no existe). Cinco partes, sin tocar nada de la persona:
//   solidez    cada deslizador por separado: mover uno cambia lo suyo (tinte del panel, piezas, barras, imagen) y deja igual lo de los otros
//              (color calculado); de fábrica todo es sólido e igual que sin fondo, y la muestra de Apariencia coincide con el chat
//   contraste  cada fondo, una foto muy clara y una muy contrastada × los deslizadores en sus extremos × oscuro y claro: el texto contra los
//              píxeles que tiene detrás en la captura (AA), en la lista, el chat y Ajustes. De acá sale PISO (src/fondo-puro.ts): con
//              CASOS=piezas:70,barras:70,todo:60 se prueba cualquier otro número
//   cuadros    con la CPU 4 veces más lenta: el arrastre de la lista y el scroll del chat contra «Sin fondo». Un gesto por corrida
//              con GESTO=scroll y GESTO=arrastre (algo más de dos minutos cada uno, con las mismas vueltas); de a una: compiten por la GPU
//   fotos      las capturas, en DIR (default /tmp/celu/fondo)
//   arranque   al recargar, lo elegido (foto, desenfoque y deslizadores) ya está en el primer cuadro, y «Sin fondo» no deja nada
//   npm run build && VENTANAS=4 node scripts/prueba-fondo.mjs [solidez|contraste|cuadros|arranque|fotos]   TEMAS=nord,claro  VISTAS=tablero,mision (las capturas de otros estados)  FOTO=<imagen para las capturas>
// Requiere ImageMagick (`magick`) y, para los cuadros, Chrome (`CHROME=<binario>`).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { ACENTOS, derivarAcento, VARS_ACENTO } from "../src/temas.ts";
import { DE_FABRICA, PISO } from "../src/fondo-puro.ts";

const raiz = path.resolve(import.meta.dirname, "..");
const solo = process.argv[2] ?? null;
const DIR = path.resolve(process.env.DIR ?? "/tmp/celu/fondo");
const TEMAS = (process.env.TEMAS ?? "grafito,claro").split(",");
const FONDOS = ["aurora", "horizonte", "marea", "crepusculo", "brasa", "bosque"];
/** Un caso, `deslizador:valor` y el resto de fábrica; `todo:60` baja a la vez las piezas y las barras, y `piso` es lo menos sólido que se puede. */
const caso = (c) => {
  const [k, n] = c.split(":");
  if (k === "piso") return { ...DE_FABRICA, piezas: PISO.piezas, barras: PISO.barras };
  if (k === "fabrica") return DE_FABRICA;
  return { ...DE_FABRICA, ...(k === "todo" ? { piezas: Number(n), barras: Number(n) } : { [k]: Number(n) }) };
};
const ANCHO = 412;
const ALTO = 915;
const UA = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
/** Mueve los deslizadores como la persona: `input` mientras se arrastra (React) y `change` al soltar. */
const correr = (ajustes) => {
  for (const [k, n] of Object.entries(ajustes)) {
    const c = document.querySelector(`[data-ajuste="${k}"] input`);
    if (!c || Number(c.value) === n) continue;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(c, String(n));
    c.dispatchEvent(new Event("input", { bubbles: true }));
    c.dispatchEvent(new Event("change", { bubbles: true }));
  }
};
/** Varias ventanas a la vez (VENTANAS, cuatro si no se dice): cada una con su perfil y su puerto. */
const enTandas = async (lista, hacer) => {
  const cola = [...lista];
  const turno = async () => {
    while (cola.length) await hacer(cola.shift());
  };
  await Promise.all(Array.from({ length: Math.min(Number(process.env.VENTANAS ?? 4), lista.length) }, turno));
};
/** Un puerto por ventana: al azar, dos ventanas a la vez podían pedir el mismo. */
let puertos = 9300 + Math.floor(Math.random() * 400);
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
  const puerto = puertos++;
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
  // El puerto contesta antes que la app: en la página en blanco de arranque `localStorage` da «Access is denied for this document».
  const lista = await hasta(() => {
    void localStorage.length;
    return /^(file|http):$/.test(location.protocol) && document.readyState === "complete" && !!document.querySelector(".app .hilo");
  });
  if (!lista) throw new Error("la página no terminó de abrir");
  const a = {
    cdp, en, hasta, eventos,
    /** Recarga con ese tema, fondo y ajustes: pasa por el camino de verdad (el script de index.html). */
    async poner(tema, fondo, ajustes = {}) {
      const url = await en((tema, fondo) => {
        const q = new URLSearchParams(location.search);
        q.set("tema", tema);
        window.__porRecargar = true;
        localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }));
        if (fondo) localStorage.setItem("trama.fondo", fondo);
        else localStorage.removeItem("trama.fondo");
        return `${location.origin === "null" ? "file://" : location.origin}${location.pathname}?${q}`;
      }, tema, fondo ? JSON.stringify({ id: fondo, ...DE_FABRICA, ...ajustes, v: 3 }) : null);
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
  // Quieto antes de leer: un renglón que late (lo que corre) daba la opacidad de ese instante.
  await a.en(() => {
    if (!document.getElementById("quieto")) document.head.insertAdjacentHTML("beforeend", '<style id="quieto">*,*::before,*::after{transition:none!important;animation:none!important}</style>');
    return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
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
  const VISTAS = process.env.VISTAS?.split(",").map((e) => [e === "lista" ? "lider" : e === "chat" ? "normal" : e, e]) ?? [["lider", "chat"], ["lider", "lista"], ["normal", "chat"], ["worker-vista", "chat"], ["worker-vista-vivo", "chat"], ["ajustes", "ajustes"]];
  // Con ACENTOS=todos, sobre las dos fotos (los dos extremos) se repite cada medición con los 8 acentos y uno propio oscuro.
  const acentos = process.env.ACENTOS === "todos" ? [null, ...ACENTOS.map((m) => m.hex), "#3a1fb8"] : [null];
  const acentuar = (a, hex) => a.en((nombres, vars) => {
    // Sin transiciones: el color se lee enseguida y a mitad de camino daba el del acento anterior.
    if (!document.getElementById("quieto")) document.head.insertAdjacentHTML("beforeend", '<style id="quieto">*,*::before,*::after{transition:none!important;animation:none!important}</style>');
    for (const n of nombres) document.documentElement.style.removeProperty(n);
    for (const [k, v] of vars) document.documentElement.style.setProperty(k, v);
  }, VARS_ACENTO, hex ? Object.entries(derivarAcento(hex)) : []);
  const mirar = async ([estado, vista, tema]) => {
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
      {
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
          // Los extremos y lo del medio: mientras una pieza se aclara sus letras cambian de tono, y el peor punto puede no ser el último.
          const casos = process.env.CASOS?.split(",") ?? ["ver:30", "fabrica", "todo:95", "todo:90", "todo:85", "piso"];
          await a.poner(tema, foto[fondo] ? "foto" : fondo, caso(casos[0]));
          await a.ir(vista);
          for (const paso of casos) {
            if (vista === "ajustes") {
              await mostrar("fondo");
              await a.en(correr, caso(paso));
            }
            // La prueba de arranque recorre los deslizadores; acá se miden los casos sin recargar toda la conversación, también por debajo del
            // piso. En una hoja con `!important`: la app repone lo elegido si alguien le cambia el `style` a la raíz.
            await a.en((c) => {
              document.getElementById("caso")?.remove();
              document.head.insertAdjacentHTML("beforeend", `<style id="caso">:root{${["ver", "piezas", "barras"].map((k) => `--f-${k}:${c[k]}%!important`).join(";")}}</style>`);
            }, caso(paso));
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
  };
  await enTandas(TEMAS.flatMap((tema) => VISTAS.map((v) => [...v, tema])), mirar);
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

// --- Solidez ---------------------------------------------------------------------------------------

/** Todo lo que pinta un fondo dentro del panel a la vista: su color calculado y si tiene algo sólido debajo antes de llegar al panel. */
const pintados = () => {
  const g = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const rgba = (c) => {
    g.clearRect(0, 0, 1, 1);
    g.fillStyle = c;
    g.fillRect(0, 0, 1, 1);
    const [r, v, a, o] = g.getImageData(0, 0, 1, 1).data;
    return [r, v, a, Math.round((o / 255) * 100) / 100];
  };
  const aLaVista = (e) => {
    const r = e.getBoundingClientRect();
    return r.width >= 8 && r.height >= 8 && r.right > 4 && r.left < innerWidth - 4 && r.bottom > 0 && r.top < innerHeight;
  };
  const nombre = (e) => `${e.tagName.toLowerCase()}${[...e.classList].map((c) => `.${c}`).join("")}`;
  /** De qué deslizador es: la cabecera y la caja de escribir, o todo lo demás. */
  const grupo = (e) => (e.closest(".hilo > .migas, .caja.pozo, .ap-migas") ? "barras" : "piezas");
  const panel = document.querySelector(".ap-chat")?.getClientRects().length ? document.querySelector(".ap-chat") : [...document.querySelectorAll(".app .hilo, .app .barra-cuerpo")].find(aLaVista);
  if (!panel) return null;
  const veces = new Map();
  const sale = [];
  const conFondo = [];
  for (const e of panel.querySelectorAll("*")) {
    if (e.closest("svg") || e.matches(".hoja-velo") || !aLaVista(e)) continue; // el velo de una hoja abierta oscurece a propósito
    const s = getComputedStyle(e);
    if (s.visibility === "hidden" || s.display === "none") continue;
    const c = rgba(s.backgroundColor);
    if (c[3] >= 0.02) conFondo.push([e, c]);
  }
  const solidas = conFondo.filter(([, c]) => c[3] >= 0.99).map(([e]) => e);
  // El bloque de la caja pinta su marco en `::before` (hilo/techo-caja.css): lo de adentro va sobre algo sólido aunque su fondo no se vea acá.
  solidas.push(...[...panel.querySelectorAll(".compo")].filter((e) => aLaVista(e) && rgba(getComputedStyle(e, "::before").backgroundColor)[3] >= 0.99));
  for (const [e, c] of conFondo) {
    // Algo sólido debajo: un ancestro, o una pieza sólida que lo contiene entero (el ícono de un proyecto va montado sobre su cápsula).
    const r = e.getBoundingClientRect();
    const sobreSolido = solidas.some((p) => {
      if (p === e || e.contains(p)) return false;
      if (p.contains(e)) return true;
      const q = p.getBoundingClientRect();
      return q.left <= r.left + 1 && q.top <= r.top + 1 && q.right >= r.right - 1 && q.bottom >= r.bottom - 1;
    });
    const n = nombre(e);
    veces.set(n, (veces.get(n) ?? 0) + 1);
    sale.push({ que: `${n}#${veces.get(n)}`, grupo: grupo(e), c: c.join(","), alfa: c[3], sobreSolido });
  }
  // Las letras que van sobre algo sólido: su color tampoco puede depender del paso.
  const letras = [];
  const todas = [];
  const de = { barras: [], piezas: [] };
  const w = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const e = n.parentElement;
    if (!n.textContent.trim() || e.closest("svg, script, style") || !aLaVista(e) || getComputedStyle(e).visibility === "hidden") continue;
    const r = e.getBoundingClientRect();
    const sobre = solidas.some((p) => {
      const q = p.getBoundingClientRect();
      return p.contains(e) || (q.left <= r.left + 1 && q.top <= r.top + 1 && q.right >= r.right - 1 && q.bottom >= r.bottom - 1);
    });
    const letra = `${nombre(e.closest("[class]") ?? e)} «${n.textContent.trim().slice(0, 18).replace(/\d/g, "0")}» ${rgba(getComputedStyle(e).color).join(",")}`;
    todas.push(letra);
    if (sobre) letras.push(letra);
    de[grupo(e)].push(letra);
  }
  // Y la palabra de guía de cada campo vacío («Escribile…», «Buscar hilos»).
  for (const e of panel.querySelectorAll("input[placeholder], textarea[placeholder]")) {
    if (!aLaVista(e)) continue;
    const s = getComputedStyle(e, "::placeholder");
    const letra = `${nombre(e)} guía «${e.placeholder.slice(0, 18)}» ${rgba(s.color).join(",")} ${s.opacity}`;
    todas.push(letra);
    letras.push(letra);
  }
  return { panel: nombre(panel), tinte: rgba(getComputedStyle(panel).backgroundColor), piezas: sale, letras, todas, de, imagen: getComputedStyle(document.getElementById("fondo-app") ?? document.body).backgroundImage };
};

/** Cada deslizador toca sólo lo suyo, y la muestra de Apariencia coincide con el chat. Se lee el color calculado, no la captura. */
async function solidez() {
  const PASOS = ["ver:30", "ver:60", "fabrica"];
  const TODOS = ["ver:0", ...PASOS];
  const SOLOS = { piezas: `piezas:${PISO.piezas}`, barras: "barras:20" };
  // Sin fondo, la conversación de un worker va sobre el panel, sin piezas: ahí se comparan entre sí los tres pasos con dibujo.
  const SUELTAS = ["normal", "worker-vista", "worker-vista-vivo", "worker-vista-hilo", "subagente-vista"];
  // Lo que tiene que estar en cada vista: sin esto la prueba pasaría con una pantalla vacía.
  const VISTAS = process.env.ESTADOS?.split(",").map((e) => [e, e === "ajustes" ? e : "chat", {}]) ?? [
    ["lider", "chat", { cabecera: "header.migas", globo: "div.el#1", propio: "div.yo#1", caja: "div.caja.pozo" }],
    ["lider-formato", "chat", { globo: "div.el#1" }],
    ["lider-tabla", "chat", {}],
    ["lider-cola", "chat", {}],
    ["lider-plan", "chat", {}],
    ["lider-debate", "chat", {}],
    ["normal", "chat", { cabecera: "header.migas", globo: "div.el#1" }],
    // La pantalla de un worker («el escenario») y, con la tira y el hilo de pasos, la de un subagente.
    ["worker-vista", "chat", { cabecera: "header.migas", pedido: "header.esc-pedido", escena: "section.esc-escena", linea: "section.esc-linea" }],
    ["worker-vista-vivo", "chat", { escena: "section.esc-escena", linea: "section.esc-linea" }],
    ["worker-vista-hilo", "chat", { escena: "section.esc-escena" }],
    ["subagente-vista", "chat", { pasos: "div.wk-lista" }],
    // Los chats quietos y los calientes: cada uno, el resumen, el buscador y los proyectos en su pieza.
    ["lista-celular", "lista", { resumen: "div.riel-res", buscador: "div.buscar-caja", proyectos: "div.riel-tira-proyectos", barra: "div.riel-nav-celular" }, "fria"],
    ["lista-celular", "lista", { barra: "div.riel-nav-celular" }, "tres"],
    ["lider", "lista", { barra: "div.riel-nav-celular", proyectos: "div.riel-tira-proyectos" }],
    ["ajustes", "ajustes", { cabecera: "div.ap-migas#1", globo: "div.el#1", propio: "div.yo#1" }],
  ];
  // Los contadores y los proyectos de la lista van sin caja; sólo con un fondo llevan su pieza (src/barra/lista-cajas.css).
  const SIN_CAJA = ["resumen", "proyectos"];
  const visto = {};
  const mirar = async ([estado, vista, deben, variante]) => {
    const a = await abrir(estado, variante ? { HILOS_VARIANTE: variante } : {});
    try {
      for (const tema of TEMAS) {
        const por = {};
        if (vista === "ajustes") {
          await a.poner(tema, "aurora");
          await a.ir(vista);
        }
        for (const paso of [...TODOS, ...Object.values(SOLOS), ...(vista === "ajustes" ? ["borroso:50"] : [])]) {
          if (vista === "ajustes") {
            await a.en(correr, caso(paso));
            // El desenfoque se hace al soltar: tarda un instante.
            if (paso.startsWith("borroso")) ok(await a.hasta(() => document.getElementById("fondo-app").style.backgroundImage.includes("blob:")), `${tema}: al soltar «Desenfocar», la imagen cambia por una ya hecha`);
          }
          else {
            await a.poner(tema, "aurora", caso(paso));
            await a.ir(vista);
          }
          await a.en(() => {
            if (!document.getElementById("quieto")) document.head.insertAdjacentHTML("beforeend", '<style id="quieto">*,*::before,*::after{transition:none!important;animation:none!important}</style>');
            return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          });
          por[paso] = await a.en(pintados);
          if (!por[paso]) throw new Error(`${estado}/${vista}: no hay panel a la vista`);
          // La regla de tiempo de un subagente: ninguna marca a la vista toca el total.
          if (estado === "subagente-vista") {
            const regla = await a.en(() => {
              const fin = document.querySelector(".wk-regla-fin")?.getBoundingClientRect();
              const marcas = [...document.querySelectorAll(".wk-marca")];
              const encima = marcas.filter((m) => getComputedStyle(m).visibility !== "hidden" && m.getBoundingClientRect().right + 2 > fin?.left);
              return fin?.width ? { marcas: marcas.length, encima: encima.map((m) => m.textContent) } : null;
            });
            ok(regla && !regla.encima.length, `${tema} ${estado} ${paso}: ninguna marca de la regla toca el total (${JSON.stringify(regla)})`);
          }
        }
        const donde = `${tema} ${estado}${variante ? ` ${variante}` : ""}/${vista}`;
        const de = (paso, clave) => por[paso].piezas.find((p) => p.que === clave || p.que.startsWith(`${clave}.`) || p.que.startsWith(`${clave}#`));
        for (const [que, clave] of Object.entries(deben)) {
          const sinCaja = SIN_CAJA.includes(que);
          if (sinCaja) ok(!de("ver:0", clave), `${donde}: ${que} sin fondo va sin caja`);
          const pasos = SUELTAS.includes(estado) || sinCaja ? PASOS : TODOS;
          const p = pasos.map((paso) => de(paso, clave));
          ok(p.every((x) => x?.alfa === 1) && new Set(p.map((x) => x?.c)).size === 1, `${donde}: ${que} sólido e igual en ${pasos.length === 4 ? "los cuatro valores de «Cuánto se ve»" : "los tres valores con dibujo"} (${p.map((x) => x?.c ?? "no está").join(" | ")})`);
          (visto[`${tema} ${que}`] ??= {})[`${estado}/${vista}`] = p[0]?.c;
        }
        // Nada a medio transparentar directamente sobre el dibujo: o es sólido, o va encima de algo sólido.
        for (const paso of PASOS) {
          const flojas = por[paso].piezas.filter((p) => !p.sobreSolido && p.alfa < 0.99);
          ok(!flojas.length, `${donde} ${paso}: ${por[paso].piezas.length} fondos pintados, ninguno translúcido sobre el dibujo${flojas.length ? ` | ${flojas.slice(0, 10).map((p) => `${p.que} ${p.c}`).join(" · ")}` : ""}`);
        }
        // Y ninguno cambia de color con el paso.
        const base = new Map(por.fabrica.piezas.map((p) => [p.que, p.c]));
        for (const paso of ["ver:30", "ver:60"]) {
          const otros = por[paso].piezas.filter((p) => base.get(p.que) !== p.c);
          ok(!otros.length && por[paso].piezas.length === base.size, `${donde}: de fábrica a «${paso}» no cambia el fondo de ninguna pieza${otros.length ? ` | ${otros.slice(0, 10).map((p) => `${p.que} ${base.get(p.que)} → ${p.c}`).join(" · ")}` : ""}`);
        }
        for (const paso of PASOS) {
          const otras = por[paso].letras.filter((l) => !por["ver:0"].todas.includes(l));
          ok(!otras.length, `${donde} ${paso}: ${por[paso].letras.length} textos sobre piezas, con el color de siempre${otras.length ? ` | ${otras.length} distintos: ${otras.slice(0, 12).join(" · ")}` : ""}`);
        }
        const alfas = TODOS.map((paso) => por[paso].tinte[3]);
        ok(alfas[0] === 1 && alfas[1] < 1 && alfas[1] - alfas[2] >= 0.15 && alfas[2] - alfas[3] >= 0.15, `${donde}: el tinte del panel sí cambia (${por["ver:0"].panel}: ${alfas.join(" > ")})`);
        // Las piezas y las barras: cada una cambia con lo suyo, y nada más cambia.
        for (const [suyo, clave] of Object.entries(SOLOS)) {
          const otro = suyo === "piezas" ? "barras" : "piezas";
          const [antes, con] = [por.fabrica, por[clave]];
          const color = (x, g) => x.piezas.filter((p) => p.grupo === g).map((p) => `${p.que} ${p.c}`);
          const distintos = (g) => color(con, g).filter((x, i) => x !== color(antes, g)[i]);
          const alfa = Math.min(1, ...con.piezas.filter((p, i) => p.grupo === suyo && antes.piezas[i]?.alfa === 1).map((p) => p.alfa));
          const hay = antes.piezas.some((p) => p.grupo === suyo && p.alfa === 1 && !p.sobreSolido);
          if (hay) ok(Math.abs(alfa - caso(clave)[suyo] / 100) < 0.02, `${donde} ${clave}: cambian ${distintos(suyo).length} fondos, hasta alfa ${alfa}`);
          const mal = [...distintos(otro), ...con.de[otro].filter((l) => !antes.de[otro].includes(l))];
          ok(!mal.length && String(con.tinte) === String(antes.tinte) && con.imagen === antes.imagen, `${donde} ${clave}: lo de «${otro}», el panel y el dibujo quedan igual${mal.length ? ` | ${mal.slice(0, 8).join(" · ")}` : ""}`);
          if (process.env.DEPURAR) console.log(`      siguen sólidas: ${con.piezas.filter((p) => p.grupo === suyo && p.alfa === 1).map((p) => p.que).join(" ")}`);
        }
        if (por["borroso:50"]) {
          const [x, y] = [por.fabrica, por["borroso:50"]];
          ok(x.imagen !== y.imagen && JSON.stringify([x.tinte, x.piezas, x.todas]) === JSON.stringify([y.tinte, y.piezas, y.todas]), `${donde}: «Desenfocar» cambia la imagen y ningún color`);
        }
        (visto[`${tema} tinte`] ??= {})[`${estado}/${vista}`] = alfas.slice(1).join(" ");
      }
    } finally {
      a.cerrar();
    }
  };
  /**
   * La «Ventana translúcida» de la computadora, con cada estilo de ventana: los globos de la muestra y el mensaje propio del chat, sólidos.
   * Salvo el mensaje propio en «Todo vidrio», que es un velo a propósito (estilos-ventana.css; su contraste lo mide tests/estilos-ventana.test.ts).
   */
  const deEscritorio = async () => {
    for (const [estado, sel] of [["ajustes", [".ap-migas", ".ap-conv > .el", ".ap-conv > .yo", ".ap-hizo", ".ap-caja"]], ["lider", [".conv > .yo"]]]) {
      const a = await abrir(estado);
      try {
        await a.poner("grafito", null);
        await a.ir(estado === "ajustes" ? "ajustes" : "chat");
        await a.cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        await espera(500);
        for (const [tema, estilo] of TEMAS.flatMap((t) => ["vidrio", "ventana", "islas"].map((e) => [t, e]))) {
          const alfas = await a.en((tema, estilo, sel) => {
            Object.assign(document.documentElement.dataset, { tema, estilo, vidrio: "si" });
            document.head.insertAdjacentHTML("beforeend", "<style>*{transition:none!important}</style>");
            return sel.map((s) => {
              const e = document.querySelector(s);
              return e?.getClientRects().length ? getComputedStyle(e).backgroundColor : "no está";
            });
          }, tema, estilo, sel);
          // Un color sin alfa: `rgb(r, g, b)` o `color(srgb r g b)`. El velo de «Todo vidrio» es el 45 % de un gris.
          const bien = (c, s) => (estilo === "vidrio" && s.endsWith("> .yo") ? /[/] 0\.45\)$/.test(c) : c !== "no está" && !/[/]|rgba|transparent/.test(c));
          ok(alfas.every((c, i) => bien(c, sel[i])), `${tema} ${estado} ${estilo}, ventana translúcida de la computadora: globos sólidos${estilo === "vidrio" ? " y el propio en su velo" : ""} (${sel.map((s, i) => `${s} ${alfas[i]}`).join(" · ")})`);
          if (process.env.DEPURAR_DIR) writeFileSync(path.join(process.env.DEPURAR_DIR, `vidrio-${estado}-${estilo}-${tema}.png`), await a.captura());
        }
      } finally {
        a.cerrar();
      }
    }
  };
  if (!process.env.ESTADOS) await deEscritorio();
  await enTandas(VISTAS, mirar);
  // La muestra y el chat de verdad, lo mismo.
  for (const [que, v] of Object.entries(visto)) {
    const [chat, muestra] = [v["lider/chat"], v["ajustes/ajustes"]];
    if (chat !== undefined && muestra !== undefined) ok(chat === muestra, `${que}: la muestra coincide con el chat (${muestra} y ${chat})`);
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
  if (!(await Promise.race([listo.then(() => true), espera(20_000).then(() => false)]))) throw new Error("Chrome no entregó la traza en 20 s");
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

const GESTOS = ["scroll", "arrastre"];

async function cuadros() {
  const gestos = GESTOS.filter((g) => !process.env.GESTO || g === process.env.GESTO);
  if (!gestos.length) throw new Error(`GESTO=${process.env.GESTO}: tiene que ser ${GESTOS.join(" o ")}`);
  const empezo = Date.now();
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
        await a.poner("grafito", fondo);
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
        for (const que of gestos) {
          const f = mide[que];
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
    console.log(`      ${gestos.join(" y ")}: ${Math.round((Date.now() - empezo) / 1000)} s`);
    for (const que of gestos) {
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
    const mios = { ver: 70, piezas: 90, barras: 95, borroso: 40 };
    await a.en(correr, mios);
    const puestos = () => a.en(() => ({ id: document.documentElement.dataset.fondo, ...Object.fromEntries(["ver", "piezas", "barras"].map((k) => [k, document.documentElement.style.getPropertyValue(`--f-${k}`)])) }));
    const v = await puestos();
    const guardado = await a.en(() => JSON.parse(localStorage.getItem("trama.fondo")));
    ok(JSON.stringify(v) === JSON.stringify({ id: "marea", ver: "70%", piezas: "90%", barras: "95%" }) && Object.entries(mios).every(([k, n]) => guardado[k] === n), `elegir otro fondo y mover los cuatro se ve al toque y queda guardado (${JSON.stringify(guardado)})`);
    const borrosa = () => a.hasta(() => document.getElementById("fondo-app")?.style.backgroundImage.includes("blob:"));
    ok(await borrosa(), "«Desenfocar»: la imagen ya hecha queda puesta");
    await espera(500);
    const recargar = async () => {
      await a.en(() => { window.__porRecargar = true; });
      await a.cdp("Page.reload");
      await a.hasta(() => !window.__porRecargar && !!document.querySelector(".app .hilo"));
      await espera(400);
    };
    await recargar();
    const nace = await a.en(() => window.__primero);
    ok(/blob/.test(nace?.capa), `al recargar, la imagen desenfocada está desde el primer cuadro (${JSON.stringify(nace)})`);
    ok(JSON.stringify(await puestos()) === JSON.stringify(v), "y los deslizadores siguen donde estaban");
    // Lo guardado con los cuatro pasos de antes.
    for (const [paso, ver] of [["nada", ""], ["poca", "28%"], ["media", "60%"], ["mucha", "100%"]]) {
      await a.en((paso) => localStorage.setItem("trama.fondo", JSON.stringify({ id: "marea", paso, v: 2 })), paso);
      await recargar();
      const p = await puestos();
      ok(p.ver === ver && (!ver || (p.piezas === "100%" && p.barras === "100%")), `lo guardado como «${paso}» se ve igual que antes (${JSON.stringify(p)})`);
    }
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
  const pasos = process.env.CASOS?.split(",") ?? ["fabrica"];
  // Un estado puede llevar su variante (`lista-celular:fria`), y «sin» entre los FONDOS es la foto sin fondo.
  await enTandas(vistas, async ([conVariante, nombre]) => {
    const [estado, variante] = conVariante.split(":");
    const vista = nombre.replace(":", "-");
    const a = await abrir(estado, variante ? { HILOS_VARIANTE: variante } : {});
    try {
      for (const tema of TEMAS) {
        if (fondos.includes("foto")) {
          await a.poner(tema, "aurora");
          await ponerFotoDirecta(a, paisaje);
        }
        for (const fondo of fondos) for (const paso of fondo === "sin" ? pasos.slice(0, 1) : pasos) {
          await a.poner(tema, fondo === "sin" ? null : fondo, caso(paso));
          await a.ir(vista);
          const cola = `${fondo}-${tema === "claro" ? "claro" : tema === "grafito" ? "oscuro" : tema}${fondo === "sin" ? "" : `-${paso.replace(":", "")}`}.png`;
          writeFileSync(path.join(DIR, `${vista}-${cola}`), await a.captura());
          if (vista === "ajustes" && fondo !== "sin") {
            // Con lugar para las pestañas, que quedan fijas arriba.
            await a.en(() => { document.querySelector(".ap-ajustes").style.scrollMarginTop = "4.5rem"; document.querySelector(".ap-ajustes").scrollIntoView({ block: "start" }); });
            await espera(400);
            writeFileSync(path.join(DIR, `deslizadores-${cola}`), await a.captura());
          }
        }
      }
    } finally {
      a.cerrar();
    }
  });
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
    return { tema: r.dataset.tema, acento: r.style.getPropertyValue("--acento"), letra: r.style.getPropertyValue("--letra"), sans: r.style.getPropertyValue("--font-sans"), mono: r.style.getPropertyValue("--font-mono"), fondo: r.dataset.fondo ?? "sin", paso: ["ver", "piezas", "barras"].map((k) => r.style.getPropertyValue(`--f-${k}`)).join(" ") };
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
    ok(paso0 === "100% 100% 100%" && (await a.en(() => document.querySelector(".ap-de-fabrica").disabled)), `un fondo recién elegido viene como en Telegram (${paso0})`);
    for (const [k, n] of [["ver", 40], ["piezas", 90], ["barras", 85]]) {
      await a.en(correr, { [k]: n });
      await espera(1100);
      const con = (await estado()).paso;
      ok(con !== paso0 && con.includes(`${n}%`), `${k}: se ve al toque (${con})`);
      await click(".ap-deshacer");
      ok((await estado()).paso === paso0, `${k}: deshacer lo devuelve`);
    }
    // Con el teclado, de a 5.
    await a.en(() => document.querySelector('[data-ajuste="ver"] input').focus());
    for (const type of ["keyDown", "keyUp"]) await a.cdp("Input.dispatchKeyEvent", { type, key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 });
    await espera(1100);
    ok((await estado()).paso === "95% 100% 100%", `teclado: una flecha baja 5 (${(await estado()).paso})`);
    const nombres = await a.en(() => [...document.querySelectorAll(".ap-rango")].map((c) => [c.getAttribute("aria-label"), c.getAttribute("aria-valuetext"), c.closest(".ap-trans").querySelector("output").textContent]));
    ok(nombres.length === 4 && nombres.every(([n, v, a]) => n && v && v === a), `lector de pantalla: nombre y número de cada uno (${JSON.stringify(nombres)})`);
    await a.en(correr, { ver: 60, borroso: 30 });
    await espera(1100);
    await click(".ap-de-fabrica");
    ok((await estado()).paso === paso0 && (await a.en(() => JSON.parse(localStorage.getItem("trama.fondo")).borroso === 0)), "«Volver a como viene» deja los cuatro de fábrica");
    await click(".ap-deshacer");
    ok((await estado()).paso === "60% 100% 100%", "y se puede deshacer");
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
    await a.poner(elegido.tema, "aurora", { ver: 60 });
    await a.ir("ajustes");
    const re = await estado();
    ok(re.tema === elegido.tema && re.fondo === "aurora", `al volver a abrir sigue lo elegido (${re.tema}, ${re.fondo})`);
    const clara = process.env.FOTO ?? foto.contraste;
    ok(await a.elegirFoto(clara), "la foto propia queda puesta");
    await foto1("foto-propia");
    await click(".ap-deshacer");
    ok((await estado()).fondo === "aurora", "deshacer saca la foto");

    const poneColor = (sel, hex) => a.en((sel, hex) => {
      const c = document.querySelector(sel);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(c, hex);
      c.dispatchEvent(new Event("input", { bubbles: true }));
    }, sel, hex);
    const hay = (sel) => a.en((sel) => !!document.querySelector(sel)?.getClientRects().length, sel);

    // Acento propio.
    await click('[data-pestana="color"]');
    const sinPropio = (await estado()).acento;
    await poneColor(".pn-acento-propio input", "#12ab34");
    await espera(1100);
    ok((await estado()).acento === "#12ab34" && (await hay(".pn-acento-propio[data-activo]")), "acento propio: se ve al toque y queda marcado");
    await click(".ap-deshacer");
    ok((await estado()).acento === sinPropio, "acento propio: deshacer lo devuelve");

    // «Mío»: guardar, volver a abrir, borrar con confirmación y deshacer.
    if (!(await hay(".pn-mio"))) await click('[data-opc="ajustes.temaMio"] .ap-fila');
    const temaAntes = (await estado()).tema;
    await poneColor('.pn-mio-campo input[aria-label="Fondo"]', "#101820");
    await poneColor('.pn-mio-campo input[aria-label="Acento"]', "#ff9900");
    await espera(300);
    await click(".pn-mio-acc button", 0);
    const conMio = await estado();
    ok(conMio.tema === "mio" && (await hay('[data-tema-id="mio"]')), `«Mío»: guardar lo pone y aparece entre los temas (${conMio.tema})`);
    await a.poner("mio", "aurora", { ver: 60 });
    await a.ir("ajustes");
    await click('[data-pestana="color"]');
    ok(await hay('[data-tema-id="mio"]'), "«Mío» sigue al volver a abrir");
    if (!(await hay(".pn-mio"))) await click('[data-opc="ajustes.temaMio"] .ap-fila');
    await click(".pn-mio-acc button", 1);
    ok(await hay(".pn-mio-conf"), "«Mío»: borrar pide confirmación");
    await click(".pn-mio-conf button", 0);
    ok(!(await hay('[data-tema-id="mio"]')) && (await estado()).tema !== "mio", "«Mío»: borrado, y el tema vuelve a uno de fábrica");
    await click(".ap-deshacer");
    ok((await hay('[data-tema-id="mio"]')) && (await estado()).tema === "mio", "«Mío»: deshacer lo devuelve");
    await click(`[data-tema-id="${temaAntes === "mio" ? "grafito" : temaAntes}"]`);

    // Los 48 px y lo que no se sale de costado, en las tres pestañas.
    for (const pestana of ["color", "fondo", "letra"]) {
      await click(`[data-pestana="${pestana}"]`);
      const mal = await a.en(() => [...document.querySelectorAll('.ap button, .ap input[type="range"], .ap [role="switch"]')].filter((b) => b.getClientRects().length && !b.closest("[inert]") && !b.classList.contains("apoyo-info")).map((b) => { const r = b.getBoundingClientRect(); return [b.className || b.textContent.trim(), Math.round(r.width), Math.round(r.height)]; }).filter(([, w, h]) => w < 48 || h < 48));
      ok(!mal.length, `blancos de 48 px (${pestana}) ${JSON.stringify(mal)}`);
      const sale = await a.en(() => { const p = document.querySelector(".ap-panel"); const d = p.getBoundingClientRect(); return p.scrollWidth <= p.clientWidth + 1 ? [] : [`${p.scrollWidth}/${p.clientWidth}`, ...[...p.querySelectorAll("*")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > d.right + 1).slice(0, 6).map((e) => `${e.tagName}.${e.className.baseVal ?? e.className} ${Math.round(e.getBoundingClientRect().right - d.right)}`)]; });
      ok(!sale.length, `${pestana}: nada se sale de costado ${sale.join(" · ")}`);
    }

    // «Listo»: vuelve a las categorías, lo elegido queda y ya no hay qué deshacer.
    const listo = await estado();
    await click(".ap-listo");
    ok(!(await hay(".ap")) && JSON.stringify(await estado()) === JSON.stringify(listo), "«Listo» vuelve a Ajustes sin perder nada");

    // El salto desde el buscador de Ajustes abre la pestaña de la fila.
    // Sin ventana a la vista no hay foco, y la lista de resultados sólo sale con el campo enfocado.
    await a.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
    for (const [texto, opc, pestana] of [["Fuente de código", "ajustes.mono", "letra"], ["Desenfocar", "ajustes.fondo", "fondo"], ["Tema personalizado", "ajustes.temaMio", "color"]]) {
      if (await hay(".ap")) await click(".ap-volver");
      await a.en((texto) => {
        const c = document.querySelector(".aj-busca-c");
        c.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(c, texto);
        c.dispatchEvent(new Event("input", { bubbles: true }));
      }, texto);
      await espera(400);
      await click(".aj-res-f");
      const donde = await a.en((opc) => {
        const f = document.querySelector(`[data-opc="${opc}"]`)?.getBoundingClientRect();
        const p = document.querySelector(".ap-panel")?.getBoundingClientRect();
        return { pestana: document.querySelector('.ap-pestanas [aria-selected="true"]')?.dataset.pestana, vista: !!f && !!p && f.height > 0 && f.top < p.bottom - 20 && f.bottom > p.top + 20 };
      }, opc);
      ok(donde.pestana === pestana && donde.vista, `buscador «${texto}»: abre ${donde.pestana} con la fila a la vista (${donde.vista})`);
    }
    ok(await a.en(() => document.querySelector(".ap-deshacer").disabled), "después de «Listo» no hay nada que deshacer");

    // Teléfono bajo: la muestra y dos filas de temas, y los selectores de letra con el panel ya desplazado.
    await a.cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 640, deviceScaleFactor: 2, mobile: true });
    await a.ir("ajustes");
    await click('[data-pestana="color"]');
    await a.en(() => { document.querySelector(".ap-panel").scrollTop = 0; });
    await espera(400);
    const bajo = await a.en(() => {
      const p = document.querySelector(".ap-panel").getBoundingClientRect();
      return { muestra: Math.round(document.querySelector(".ap-muestra").getBoundingClientRect().height), temas: [...document.querySelectorAll(".ap-temas button")].filter((b) => b.getBoundingClientRect().bottom <= Math.min(p.bottom, innerHeight) + 1).length };
    });
    ok(bajo.muestra >= 120 && bajo.temas >= 10, `360×640: muestra de ${bajo.muestra} px y ${bajo.temas} temas a la vista`);
    writeFileSync(path.join(DIR, "360.png"), await a.captura());
    await click('[data-pestana="letra"]');
    for (const opc of ["ajustes.fuente", "ajustes.mono"]) {
      await a.en(() => { document.querySelector(".ap-panel").scrollTop = 9999; });
      await espera(300);
      await click(`[data-opc="${opc}"] .pick > .pbtn`);
      const m = await a.en(() => {
        const op = [...document.querySelectorAll('[role="option"]')].filter((e) => e.getClientRects().length);
        let caja = op[0]?.closest('[role="listbox"]');
        const r = caja?.getBoundingClientRect();
        return { n: op.length, r: r ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null, ancho: innerWidth, alto: innerHeight };
      });
      ok(m.n > 1 && m.r && m.r[0] >= 0 && m.r[1] >= 0 && m.r[2] <= m.ancho && m.r[3] <= m.alto, `${opc}: el menú abre entero en la pantalla con el panel desplazado (${JSON.stringify(m)})`);
      writeFileSync(path.join(DIR, `menu-${opc.split(".")[1]}.png`), await a.captura());
      const previo = await estado();
      await a.en(() => [...document.querySelectorAll('[role="option"]')].filter((e) => e.getClientRects().length).find((e) => e.getAttribute("aria-selected") !== "true")?.click());
      await espera(1100);
      ok(JSON.stringify(await estado()) !== JSON.stringify(previo), `${opc}: lo elegido ahí se aplica`);
    }

    // La ventana de la computadora: translúcida (sólo ahí hay interruptor; el fondo del celular no existe).
    const { userAgent } = (await a.cdp("Browser.getVersion")).result;
    await a.cdp("Emulation.setUserAgentOverride", { userAgent });
    await a.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
    await a.cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await a.en(() => { const q = new URLSearchParams(location.search); q.set("vidrioaj", "si"); history.replaceState(null, "", `?${q}`); });
    await a.poner("grafito", null);
    if (!(await hay(".pn-main"))) await a.en(() => [...document.querySelectorAll(".riel button")].find((b) => /ajustes/i.test(b.getAttribute("aria-label") ?? b.dataset.tip ?? ""))?.click());
    await a.hasta(() => !!document.querySelector('.aj-it[data-cat="apariencia"]'));
    await click('.aj-it[data-cat="apariencia"]');
    await click('[data-pestana="fondo"]');
    const sw = '[data-opc="ajustes.vidrio"] [role="switch"]';
    const puesto = () => a.en((sw) => document.querySelector(sw)?.getAttribute("aria-checked"), sw);
    ok((await hay(sw)) && !(await hay('[data-opc="ajustes.fondo"]')), "computadora: está la ventana translúcida y no el fondo del celular");
    const v0 = await puesto();
    await click(sw);
    ok((await puesto()) !== v0, `ventana translúcida: cambia (${v0} → ${await puesto()})`);
    await click(".ap-deshacer");
    ok((await puesto()) === v0, "ventana translúcida: deshacer la devuelve");
  } finally {
    a.cerrar();
  }
}

if (solo === "apariencia") await aparienciaPrueba();
if (!solo || solo === "solidez") await solidez();
if (!solo || solo === "contraste") await contraste();
if (!solo || solo === "cuadros") await cuadros();
if (!solo || solo === "arranque") await arranque();
if (!solo || solo === "fotos") await fotos();
console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo ok");
process.exit(fallas ? 1 : 0);
