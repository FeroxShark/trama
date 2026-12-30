#!/usr/bin/env node
// Audio y video en los mensajes, en la app de verdad y con archivos generados con ffmpeg (tres videos de más de 60 MB). El
// `claude` falso repite lo que se le escribe, así el mensaje del agente trae `![…](ruta)` y rutas entre comillas invertidas.
// Por la web a 412 px con el dedo (el celular) y en la ventana de la PC a 1920×1080: se ven, suenan, avanza el tiempo, uno
// pausa al otro, el chat no se mueve, los videos no viajan enteros y una ruta `.md` se abre en el visor.
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-medio.mjs
//   CAPTURAS=<carpeta> cambia dónde quedan las fotos (por defecto ~/.local/state/trama/capturas-anim/42-audio-video)
import { spawn, execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const binario = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"].flatMap((b) => ["/usr/bin", "/usr/local/bin"].map((d) => path.join(d, b))).find(existsSync);
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};
try {
  execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
} catch {
  console.log("sin ffmpeg: no se prueba");
  process.exit(0);
}
if (!binario) {
  console.log("sin Chrome: no se prueba");
  process.exit(0);
}

const tmp = carpetaTemporal("trama-medio-v-");
for (const d of ["proy/atlas", "pa", "hilos", "sesiones", "tablero", "perfil-chrome", "m"]) mkdirSync(path.join(tmp, d), { recursive: true });
const m = (n) => path.join(tmp, "m", n);
const ffmpeg = (...a) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...a], { timeout: 180000 });
for (const [n, hz] of [["musica_A.mp3", 330], ["musica_B.mp3", 440], ["musica_C.mp3", 550]]) ffmpeg("-f", "lavfi", "-i", `sine=frequency=${hz}:duration=32`, m(n));
const video = (salida, tam, seg, kbps) =>
  ffmpeg("-f", "lavfi", "-i", `testsrc2=size=${tam}:rate=30`, "-f", "lavfi", "-i", "sine=frequency=300", "-t", String(seg), "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-b:v", `${kbps}k`, "-minrate", `${kbps}k`, "-maxrate", `${kbps}k`, "-bufsize", `${kbps}k`, "-x264-params", "nal-hrd=cbr", "-c:a", "aac", "-movflags", "+faststart", salida);
video(m("vertical_A.mp4"), "720x1280", 20, 26000);
copyFileSync(m("vertical_A.mp4"), m("vertical_B.mp4"));
copyFileSync(m("vertical_A.mp4"), m("vertical_C.mp4"));
video(m("ancho.mp4"), "1280x720", 8, 1500);
for (const n of ["celu_A.mp4", "celu_B.mp4"]) video(m(n), "720x1280", 6, 2000);
writeFileSync(m("roto.mp4"), "esto no es un video");
writeFileSync(path.join(tmp, "proy/atlas/notas.md"), "# Notas de la toma\n\nLa A es la que va.\n");
ok(statSync(m("vertical_A.mp4")).size > 60 * 1024 * 1024, `el video pesa ${(statSync(m("vertical_A.mp4")).size / 1048576).toFixed(0)} MB`);
writeFileSync(path.join(tmp, "registry.json"), JSON.stringify({ projects: [{ name: "Atlas", path: path.join(tmp, "proy/atlas"), desc: "" }] }));
writeFileSync(path.join(tmp, "settings.json"), "{}");
writeFileSync(path.join(tmp, "plan"), "max\n");
writeFileSync(path.join(tmp, "CLAUDE.md"), "");
const fotos = process.env.CAPTURAS ?? path.join(os.userInfo().homedir, ".local/state/trama/capturas-anim/42-audio-video");
mkdirSync(fotos, { recursive: true });

const puerto = 21000 + Math.floor(Math.random() * 5000);
const cdpApp = 9900 + Math.floor(Math.random() * 400);
const cdpCelu = 9400 + Math.floor(Math.random() * 400);
const falso = (n) => path.join(raiz, "scripts", n);
const app = lanzarElectron([raiz, `--remote-debugging-port=${cdpApp}`], {
  env: {
    ...process.env,
    TRAMA_LOCAL: "1",
    TRAMA_TOKEN: "0",
    TRAMA_PUERTO: String(puerto),
    HILOS_PRUEBA: "600",
    HILOS_FIXTURES: "0",
    HILOS_IDIOMA: "es",
    HILOS_TAM: "1920 1080",
    HILOS_PA: falso("pa-falso.sh"),
    PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
    PA_STATE: path.join(tmp, "pa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
    PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
    HILOS_SESIONES: path.join(tmp, "sesiones"),
    CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
    TRAMA_FALSO_TRANSCRIPT: "1",
    HILOS_CLAUDE: falso("claude-falso.mjs"),
    HILOS_CLAUDE_SETTINGS: path.join(tmp, "settings.json"),
    HILOS_CLAUDE_MD: path.join(tmp, "CLAUDE.md"),
    HILOS_PA_PLAN: path.join(tmp, "plan"),
    HILOS_NPM: falso("npm-falso.sh"),
    HILOS_AGY: "/nonexistent/agy",
    HILOS_TABLERO: "/bin/false",
    TABLERO_DIR: path.join(tmp, "tablero"),
    AVISO_CONTEXTO: "",
  },
  stdio: process.env.MEDIO_LOG ? "inherit" : "ignore",
});
const chrome = spawn(binario, ["--headless=new", `--remote-debugging-port=${cdpCelu}`, `--user-data-dir=${path.join(tmp, "perfil-chrome")}`, "--no-first-run", "--disable-gpu", "about:blank"], { stdio: "ignore" });

/** Una página por CDP: evaluar, esperar, tocar (dedo o mouse) y sacar la foto. */
async function pagina(cdp_, { ancho, alto, escala, dedo }) {
  let ws = null;
  for (let i = 0; i < 200 && !ws; i++) {
    ws = await fetch(`http://127.0.0.1:${cdp_}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page")?.webSocketDebuggerUrl, () => null);
    if (!ws) await espera(100);
  }
  const s = new WebSocket(ws);
  await new Promise((r) => s.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  const bajado = { total: 0, pedidos: new Set() };
  s.addEventListener("message", (e) => {
    const x = JSON.parse(e.data);
    if (x.method === "Network.requestWillBeSent" && x.params.request.url.includes("/medio?")) bajado.pedidos.add(x.params.requestId);
    if (x.method === "Network.dataReceived" && bajado.pedidos.has(x.params.requestId)) bajado.total += x.params.dataLength;
    if (x.id && pend.has(x.id)) pend.get(x.id)(x), pend.delete(x.id);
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
  /** Toca el `k`-ésimo elemento visible que dice `sel` (el último con -1). */
  const tocar = async (sel, k = 0) => {
    const p = await hasta((sel, k) => {
      const b = [...document.querySelectorAll(sel)].filter((b) => b.getClientRects().length).at(k);
      if (!b) return null;
      const r0 = b.getBoundingClientRect();
      if (r0.top < 60 || r0.bottom > innerHeight - 140) b.scrollIntoView({ block: "center" });
      const r = b.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    }, 10, sel, k);
    if (!p) return false;
    if (dedo) {
      await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
      await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 });
    await espera(300);
    return true;
  };
  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Network.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: escala, mobile: dedo });
  if (dedo) await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const foto = async (nombre) => {
    await espera(600);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, nombre), Buffer.from(r.result.data, "base64"));
  };
  /** Un chat nuevo y el primer mensaje; después, `mandar` a secas sigue en el mismo. */
  const mandar = async (texto) => {
    await tocar(".caja textarea");
    await cdp("Input.insertText", { text: texto });
    await espera(600);
    // La caja crece con el texto: si el toque cayó antes de que se acomodara, se toca de nuevo.
    for (let i = 0; i < 3; i++) {
      await tocar(".caja .prim");
      if (await hasta(() => (document.querySelector(".caja textarea")?.value ?? "") === "", 6)) break;
    }
    await espera(1500);
  };
  return { cdp, en, hasta, tocar, foto, mandar, bajado };
}

/** Los reproductores del último mensaje del agente que los tiene. */
const medios = () =>
  [...document.querySelectorAll(".conv .el audio, .conv .el video")].map((e) => ({ clase: e.tagName, pausado: e.paused, t: e.currentTime, dura: e.duration || 0, listo: e.readyState, src: e.getAttribute("src") ?? "", ancho: e.videoWidth ?? 0, alto: e.closest(".medio").getBoundingClientRect().height }));
const alFondo = () => {
  const z = document.querySelector(".conv").parentElement;
  return Math.round(z.scrollHeight - z.scrollTop - z.clientHeight);
};

async function recorrido(p, donde, capturas) {
  const lista = (prefijo, nombres) => nombres.map((n) => `![${prefijo} ${n.replace(/\.\w+$/, "").split("_")[1]}](${m(n)})`).join("\n\n");
  // --- Audios ---
  await p.mandar(`Tres músicas:\n\n${lista("Música", ["musica_A.mp3", "musica_B.mp3", "musica_C.mp3"])}`);
  ok(await p.hasta(() => [...document.querySelectorAll(".conv .el audio")].filter((a) => a.readyState >= 1).length === 3, 25), `${donde}: los tres audios saben cuánto duran`);
  ok((await p.en(medios)).every((x) => x.pausado), `${donde}: ninguno arranca solo`);
  await p.tocar(".conv .el .medio-audio .medio-play", 0);
  ok(await p.hasta(() => document.querySelectorAll(".conv .el audio")[0].currentTime > 0.5, 10), `${donde}: el audio A suena y avanza`);
  const antes = await p.en(alFondo);
  await p.tocar(".conv .el .medio-audio .medio-play", 1);
  ok(await p.hasta(() => { const a = document.querySelectorAll(".conv .el audio"); return a[0].paused && !a[1].paused && a[1].currentTime > 0.3; }, 10), `${donde}: el B pausa al A`);
  ok(Math.abs((await p.en(alFondo)) - antes) <= 2, `${donde}: reproducir no mueve el chat`);
  if (capturas.audios) await p.foto(capturas.audios);
}

try {
  let subio = false;
  for (let i = 0; i < 150 && !subio; i++) {
    subio = await fetch(`http://127.0.0.1:${puerto}/`).then(() => true, () => false);
    if (!subio) await espera(100);
  }
  if (!subio) throw new Error("la app no sirvió la ventana en 127.0.0.1");

  // ---------- El celular ----------
  const c = await pagina(cdpCelu, { ancho: 412, alto: 915, escala: 2, dedo: true });
  await c.cdp("Page.navigate", { url: `http://127.0.0.1:${puerto}/` });
  ok(await c.hasta(() => !!document.querySelector(".gl-dem, .gl-cab[data-carpeta]"), 30), "celular: llega la app");
  await c.tocar(".nueva");
  await recorrido(c, "celular", { audios: "celular-audios.png" });

  // --- Tres videos de 62 MB ---
  c.bajado.total = 0;
  await c.mandar(`Tres tomas verticales:\n\n![Toma A](${m("vertical_A.mp4")})\n\n![Toma B](${m("vertical_B.mp4")})\n\n![Toma C](${m("vertical_C.mp4")})`);
  ok(await c.hasta(() => document.querySelectorAll(".conv .el video").length === 3, 20), "celular: los tres videos están en el chat");
  ok(await c.hasta(() => [...document.querySelectorAll(".conv .el video")].at(-1).videoWidth === 720, 30), "celular: el video muestra su tapa");
  const v = (await c.en(medios)).filter((x) => x.clase === "VIDEO");
  ok(v.every((x) => x.pausado && x.alto <= 915), `celular: quietos y ninguno pasa de una pantalla (${v.map((x) => Math.round(x.alto)).join(", ")} px)`);
  await c.tocar(".conv .el .medio-tapa", -1);
  ok(await c.hasta(() => { const e = [...document.querySelectorAll(".conv .el video")].at(-1); return !e.paused && e.currentTime > 1; }, 15), "celular: el video de 62 MB se ve y avanza");
  ok((await c.en(medios)).filter((x) => !x.pausado).length === 1, "celular: el video pausa al audio");
  await c.foto("celular-video.png");
  await c.tocar(".conv .el .medio-video .medio-play", -1);
  const pesan = 3 * statSync(m("vertical_A.mp4")).size;
  ok(c.bajado.total > 0 && c.bajado.total < pesan / 2, `celular: bajó ${(c.bajado.total / 1048576).toFixed(0)} MB de ${(pesan / 1048576).toFixed(0)}`);
  await c.mandar(`![Recorrido apaisado](${m("ancho.mp4")})`);
  ok(await c.hasta(() => [...document.querySelectorAll(".conv .el video")].at(-1).videoWidth === 1280, 20), "celular: el video apaisado");
  await c.foto("celular-video-ancho.png");

  // --- Rutas entre comillas invertidas, y un .md que se abre ---
  await c.mandar(`Para elegir:\n\n- **A, dibujito animado:** \`${m("celu_A.mp4")}\`\n- **B, con piano:** \`${m("celu_B.mp4")}\`\n- Las notas: \`${path.join(tmp, "proy/atlas/notas.md")}\``);
  ok(await c.hasta(() => document.querySelectorAll(".conv li .medio-video[data-bajo]").length === 2, 20), "celular: las rutas sueltas tienen su reproductor");
  ok(await c.en(() => [...document.querySelectorAll(".conv li code")].some((x) => x.textContent === "celu_A.mp4")), "celular: la ruta larga queda como nombre corto");
  await c.tocar(".conv li .medio-tapa", 0);
  ok(await c.hasta(() => { const e = document.querySelector(".conv li video"); return !e.paused && e.currentTime > 0.5; }, 15), "celular: el de la ruta se reproduce");
  await c.foto("celular-rutas.png");
  await c.tocar(".conv li button.ruta-carpeta", -1);
  ok(await c.hasta(() => document.body.textContent.includes("La A es la que va."), 15), "celular: la ruta .md se abre en el visor");
  await c.en(() => history.back());
  await espera(800);

  // --- Lo que no se puede ---
  await c.mandar(`![La que borré](${m("no-esta.mp3")})\n\n![Formato roto](${m("roto.mp4")})`);
  ok(await c.hasta(() => !!document.querySelector('.conv .el .medio[data-motivo="falta"]') && !!document.querySelector('.conv .el .medio[data-motivo="formato"] a[download]'), 20), "celular: el cartel dice por qué y ofrece bajarlo");
  await c.foto("celular-falla.png");

  // ---------- La ventana de la PC (carga del disco) ----------
  const pc = await pagina(cdpApp, { ancho: 1920, alto: 1080, escala: 1, dedo: false });
  ok(await pc.hasta(() => !!document.querySelector(".gl-dem, .gl-cab[data-carpeta]"), 30), "PC: la ventana está");
  await pc.tocar(".nueva");
  await recorrido(pc, "PC", {});
  ok((await pc.en(medios)).some((x) => x.src.startsWith("trama-medio:")), "PC: usa el protocolo propio");
  await pc.mandar(`![Recorrido apaisado](${m("ancho.mp4")})`);
  await pc.hasta(() => [...document.querySelectorAll(".conv .el video")].at(-1)?.videoWidth === 1280, 20);
  await pc.tocar(".conv .el .medio-tapa", -1);
  ok(await pc.hasta(() => [...document.querySelectorAll(".conv .el video")].at(-1).currentTime > 0.5, 15), "PC: el video se ve y avanza");
  await pc.foto("pc-audio-video.png");
  await pc.en(() => (document.documentElement.dataset.tema = "claro"));
  await pc.foto("pc-claro.png");
} catch (e) {
  ok(false, `la prueba se cortó: ${e.stack ?? e}`);
} finally {
  app.kill();
  chrome.kill();
  await espera(300);
}
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
