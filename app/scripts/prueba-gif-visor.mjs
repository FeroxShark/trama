#!/usr/bin/env node
// El GIF en el navegador del celular (la ventana remota por HTTP, 412 px, con el dedo), de punta a punta: la persona pega un
// GIF de dos cuadros (más de 1 MB) en la caja y el modelo nombra otro con `![x](/ruta/a.gif)` (el `claude` falso lo repite).
// Después, en el chat y en el visor: el src es image/gif con todos los cuadros; Descargar baja un .gif con los mismos bytes;
// sin `navigator.share` está Descargar y no queda hueco; con `navigator.share` simulado aparece Compartir y recibe un File
// image/gif con esos bytes. Corre la app en modo local (127.0.0.1, `TRAMA_LOCAL=1`) y la página en un Chrome sin ventana.
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-gif-visor.mjs
//   CAPTURA=<archivo.png> cambia dónde queda la captura (por defecto ~/.local/state/trama/capturas-gif/visor-412.png)
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (b) => createHash("sha256").update(b).digest("hex").slice(0, 12);
const binario = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"].flatMap((b) => ["/usr/bin", "/usr/local/bin"].map((d) => path.join(d, b))).find(existsSync);
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};
if (!binario) {
  console.log("sin Chrome: no se prueba");
  process.exit(0);
}

const tmp = carpetaTemporal("trama-gif-visor-");
const dirs = ["proy/atlas", "pa", "hilos", "sesiones", "tablero", "descargas", "perfil-chrome", "modelo"];
for (const d of dirs) mkdirSync(path.join(tmp, d), { recursive: true });
const descargas = path.join(tmp, "descargas");
// Dos GIF de dos cuadros, de más de 1 MB cada uno: el de la persona (se pega) y el del modelo (se nombra en su texto).
const gifModelo = path.join(tmp, "modelo", "a.gif");
const gifPersona = path.join(tmp, "b.gif");
for (const f of [gifModelo, gifPersona]) execFileSync("convert", ["-size", "1200x1200", "-delay", "30", "-loop", "0", "plasma:red-blue", "plasma:green-yellow", f], { timeout: 60000, stdio: "ignore" });
const esperado = { modelo: readFileSync(gifModelo), persona: readFileSync(gifPersona) };
writeFileSync(path.join(tmp, "registry.json"), JSON.stringify({ projects: [{ name: "Atlas", path: path.join(tmp, "proy/atlas"), desc: "" }] }));
writeFileSync(path.join(tmp, "settings.json"), "{}");
writeFileSync(path.join(tmp, "plan"), "max\n");
writeFileSync(path.join(tmp, "CLAUDE.md"), "");

const puerto = 21000 + Math.floor(Math.random() * 5000);
const app = lanzarElectron([raiz], {
  env: {
    ...process.env,
    TRAMA_LOCAL: "1",
    TRAMA_TOKEN: "0",
    TRAMA_PUERTO: String(puerto),
    HILOS_PRUEBA: "600",
    HILOS_FIXTURES: "0",
    HILOS_IDIOMA: "es",
    HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
    PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
    PA_STATE: path.join(tmp, "pa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
    PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
    HILOS_SESIONES: path.join(tmp, "sesiones"),
    HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
    HILOS_CLAUDE_SETTINGS: path.join(tmp, "settings.json"),
    HILOS_CLAUDE_MD: path.join(tmp, "CLAUDE.md"),
    HILOS_PA_PLAN: path.join(tmp, "plan"),
    HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
    HILOS_AGY: "/nonexistent/agy",
    HILOS_TABLERO: "/bin/false",
    TABLERO_DIR: path.join(tmp, "tablero"),
    AVISO_CONTEXTO: "",
  },
  stdio: "ignore",
});

const cdpPuerto = 9400 + Math.floor(Math.random() * 500);
const chrome = spawn(binario, ["--headless=new", `--remote-debugging-port=${cdpPuerto}`, `--user-data-dir=${path.join(tmp, "perfil-chrome")}`, "--no-first-run", "--disable-gpu", "about:blank"], { stdio: "ignore" });

try {
  let subio = false;
  for (let i = 0; i < 150 && !subio; i++) {
    subio = await fetch(`http://127.0.0.1:${puerto}/`).then(() => true, () => false);
    if (!subio) await espera(100);
  }
  if (!subio) throw new Error("la app no sirvió la ventana en 127.0.0.1");

  let ws = null;
  for (let i = 0; i < 150 && !ws; i++) {
    try {
      ws = (await (await fetch(`http://127.0.0.1:${cdpPuerto}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!ws) await espera(100);
  }
  if (!ws) throw new Error("Chrome no abrió el puerto de CDP");
  const s = new WebSocket(ws);
  await new Promise((r) => s.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  s.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) {
      pend.get(m.id)(m);
      pend.delete(m.id);
    }
  });
  const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), s.send(JSON.stringify({ id: n, method, params }))));
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, tope = 10, ...args) => {
    for (let i = 0; i < tope * 10; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(100);
    }
    return null;
  };
  /** Un toque con el dedo sobre el elemento que devuelve `fn` (o sobre el centro que devuelve `fn`). */
  const tocar = async (fn, ...args) => {
    const p = await en(fn, ...args);
    if (!p) return false;
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await espera(200);
    return true;
  };
  const centroDe = (sel, texto) =>
    [...document.querySelectorAll(sel)]
      .filter((b) => b.getClientRects().length && (texto == null || b.textContent.trim().startsWith(texto) || b.getAttribute("aria-label")?.startsWith(texto)))
      .map((b) => {
        b.scrollIntoView({ block: "center" });
        const r = b.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })[0] ?? null;

  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp("Page.setDownloadBehavior", { behavior: "allow", downloadPath: descargas });
  await cdp("Page.navigate", { url: `http://127.0.0.1:${puerto}/` });
  ok(await hasta(() => document.querySelectorAll(".gl-cab[data-carpeta]").length >= 1, 30), "llegan los proyectos");

  // --- 1. Un chat nuevo: la persona pega el GIF y después el modelo nombra el suyo ---
  await tocar(centroDe, ".nueva");
  ok(await hasta(() => !!document.querySelector(".caja textarea"), 15), "la caja del chat nuevo está");
  const pegar = (b64) => {
    const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([u], "b.gif", { type: "image/gif" }));
    const ta = document.querySelector(".caja textarea");
    ta.focus();
    ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    return true;
  };
  await en(pegar, readFileSync(gifPersona).toString("base64"));
  ok(await hasta(() => !!document.querySelector(".caja img[src^='data:image/gif'], .caja .miniatura img, .caja .miniatura"), 15), "el GIF pegado aparece en la caja");
  await cdp("Input.insertText", { text: "Mirá este GIF." });
  await tocar(centroDe, ".caja .prim");
  ok(await hasta(() => document.querySelectorAll('img[src^="data:image/gif"]').length >= 1, 20), "el GIF de la persona está en el chat");
  // El modelo lo nombra: el `claude` falso lo repite y el chat lo dibuja con el original del disco.
  ok(await hasta(() => !document.querySelector(".caja .miniatura") && (document.querySelector(".caja textarea")?.value ?? "") === "", 20), "la caja queda vacía tras mandar el GIF");
  await tocar(centroDe, ".caja textarea");
  await cdp("Input.insertText", { text: `![x](${gifModelo})` });
  await tocar(centroDe, ".caja .prim");
  // Cada GIF se reconoce por la cola de su base64 (el del modelo llega después, cuando el chat lo lee del disco).
  const cola = Object.fromEntries(Object.entries(esperado).map(([k, b]) => [k, b.toString("base64").slice(-96)]));
  const dos = await hasta((colas) => [...document.querySelectorAll('img[src^="data:image/gif"]')].some((i) => i.getAttribute("src").endsWith(colas.modelo)), 60, cola);
  ok(!!dos, "el GIF que nombra el modelo está en el chat");
  // Los src del chat: image/gif, con todos los cuadros.
  const srcs = await en(() => [...document.querySelectorAll('img[src^="data:image/gif"]')].map((i) => i.getAttribute("src")));
  const bytesDe = (src) => Buffer.from(src.slice(src.indexOf(",") + 1), "base64");
  const quien = {};
  for (const que of Object.keys(esperado)) {
    quien[que] = srcs.findIndex((src) => src.endsWith(cola[que]));
    const b = quien[que] >= 0 ? bytesDe(srcs[quien[que]]) : Buffer.alloc(0);
    ok(b.equals(esperado[que]), `chat, ${que}: el src es image/gif con todos los cuadros (sha ${sha(b)} vs ${sha(esperado[que])})`);
  }

  // --- 2. Sin navigator.share: Descargar, y ningún hueco ---
  await en(() => {
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: undefined });
    return true;
  });
  const visorDe = async (que, i) => {
    // `i`: el lugar en el chat; la imagen del visor se reconoce por su cola de base64 (así no se confunde con la otra).
    // Un toque a veces cae antes de que el chat termine de acomodarse: se repite hasta que abre.
    let abierto = null;
    for (let intento = 0; intento < 3 && !abierto; intento++) {
      await tocar((i) => {
        // Sólo las del chat: las del visor también llevan data:image/gif y mueven los lugares al abrirse.
        const img = [...document.querySelectorAll('img[src^="data:image/gif"]')].filter((im) => !im.closest(".visor-img"))[i];
        const b = img?.closest("button") ?? img;
        if (!b) return null;
        b.scrollIntoView({ block: "center" });
        const r = b.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      }, i);
      abierto = await hasta((c) => [...document.querySelectorAll('.visor-img img[src^="data:image/gif"]')].some((im) => im.getAttribute("src").endsWith(c)), 3, cola[que]);
      if (!abierto) {
        // Si el toque no abrió (a veces el chat todavía se acomoda), el mismo punto con el mouse: el clic que el navegador manda.
        const p = await en(() => {
          const img = [...document.querySelectorAll('img[src^="data:image/gif"]')].filter((im) => !im.closest(".visor-img"))[0];
          const b = img?.closest("button") ?? img;
          if (!b) return null;
          const r = b.getBoundingClientRect();
          return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
        });
        if (p) {
          await cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...p, button: "left", clickCount: 1 });
          await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...p, button: "left", clickCount: 1 });
        }
        abierto = await hasta((c) => [...document.querySelectorAll('.visor-img img[src^="data:image/gif"]')].some((im) => im.getAttribute("src").endsWith(c)), 3, cola[que]);
      }
    }
    if (!abierto && process.env.GIF_DEBUG) console.log(JSON.stringify(await en(() => ({ visor: [...document.querySelectorAll(".visor-img img")].map((im) => im.getAttribute("src")?.slice(0, 30) + "…" + (im.getAttribute("src") ?? "").slice(-12)), tocado: document.querySelectorAll(".visor-img").length }))));
    ok(!!abierto, `${que}: el visor abre con el GIF`);
    return !!abierto;
  };
  const etiquetasVisor = () => [...document.querySelectorAll(".visor-img button")].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim() || b.getAttribute("aria-label"));
  const cerrarVisor = async () => {
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await hasta(() => !document.querySelector(".visor-img"), 5);
  };

  for (const [que, i] of Object.entries(quien)) {
    if (!(await visorDe(`${que} (sin share)`, i))) continue;
    const vsrc = await en((c) => [...document.querySelectorAll('.visor-img img[src^="data:image/gif"]')].map((im) => im.getAttribute("src")).find((src) => src.endsWith(c)) ?? null, cola[que]);
    const vb = vsrc ? bytesDe(vsrc) : Buffer.alloc(0);
    ok(vb.equals(esperado[que]), `${que}: el visor trae image/gif con los mismos bytes (sha ${sha(vb)})`);
    const acciones = await en(etiquetasVisor);
    ok(acciones?.some((t) => /^Guardar/.test(t)), `${que}: el visor muestra Descargar (acciones: ${JSON.stringify(acciones)})`);
    ok(!acciones?.some((t) => /Copiar|Compartir/.test(t)), `${que}: sin share no hay Compartir ni Copiar`);
    const antes = new Set(readdirSync(descargas));
    await tocar(centroDe, ".visor-img button", "Guardar");
    let baja = null;
    for (let k = 0; k < 60 && !baja; k++) {
      baja = readdirSync(descargas).find((f) => !antes.has(f) && !f.endsWith(".crdownload")) ?? null;
      if (!baja) await espera(100);
    }
    const bajado = baja ? readFileSync(path.join(descargas, baja)) : Buffer.alloc(0);
    ok(!!baja && baja.endsWith(".gif"), `${que}: Descargar baja un .gif (${baja ?? "ninguno"})`);
    ok(bajado.equals(esperado[que]), `${que}: los bytes bajados son los del original (sha ${sha(bajado)} vs ${sha(esperado[que])})`);
    if (que === "modelo") {
      const png = await cdp("Page.captureScreenshot", { format: "png" });
      const dest = process.env.CAPTURA ?? path.join(os.homedir(), ".local/state/trama/capturas-gif/visor-412.png");
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, Buffer.from(png.result.data, "base64"));
      console.log(`      captura: ${dest}`);
    }
    await cerrarVisor();
  }

  // --- 3. Con navigator.share simulado: Compartir con el archivo original ---
  await en(() => {
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    Object.defineProperty(navigator, "share", { configurable: true, value: async (d) => { window.__share = d.files[0]; } });
    return true;
  });
  if (await visorDe("persona (con share)", quien.persona)) {
    const acciones = await en(etiquetasVisor);
    ok(acciones?.some((t) => /Compartir/.test(t)), `con share: aparece Compartir (acciones: ${JSON.stringify(acciones)})`);
    await tocar(centroDe, ".visor-img button", "Compartir");
    const datos = await hasta(() => {
      const f = window.__share;
      if (!f) return null;
      return new Promise((r) => {
        const fr = new FileReader();
        fr.onload = () => r({ tipo: f.type, nombre: f.name, b64: String(fr.result).split(",")[1] });
        fr.readAsDataURL(f);
      });
    }, 5);
    ok(datos?.tipo === "image/gif", `con share: recibe un File image/gif (${datos?.tipo}, ${datos?.nombre})`);
    ok(datos && Buffer.from(datos.b64, "base64").equals(esperado.persona), `con share: el File tiene los mismos bytes (sha ${datos ? sha(Buffer.from(datos.b64, "base64")) : "-"} vs ${sha(esperado.persona)})`);
  }
} finally {
  chrome.kill();
  app.kill();
  await espera(200);
}

console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
