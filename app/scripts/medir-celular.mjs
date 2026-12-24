#!/usr/bin/env node
// Cuánto tarda Trama en abrir desde el celular (electron/remoto.ts): bytes que viajan y segundos hasta ver la lista, con un
// núcleo aislado, una lista sintética (579 hilos, ~2 MB) y Chrome sin ventana con la red limitada (10 Mbps y 100 ms). Nada toca
// el motor ni los datos de la persona. Entre el navegador y el servidor hay un relé que se puede dejar mudo: así muere una
// conexión cuando el celular duerme (nadie la cierra y `readyState` sigue en 1).
//   npm run build && node scripts/medir-celular.mjs [carpeta de otra app compilada, para comparar] [--pedidos]
import "./electron-aislado.mjs"; // primero: Chrome y el núcleo quedan sin la sesión de la persona
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { carpetaTemporal } from "./temporales.mjs";

const HILOS = 579;
const RED = { latency: 100, downloadThroughput: (10e6 / 8), uploadThroughput: (10e6 / 8) };
/** Lo que tarda `pa --hilos --json` con esa cantidad (medido el 23/12: 6 s). */
const PA_S = 6;
/** En vez de los 10 minutos: pasado esto sin conexión, el servidor da por ido al celular. */
const GRACIA_MS = 1500;
const HOST = "trama.test";

if (process.argv[2] === "--servir") {
  const app = process.argv[3];
  const de = (f) => import(pathToFileURL(path.join(app, "dist-electron", f)).href);
  const nucleo = await de("nucleo.js");
  const { crearRemoto } = await de("remoto.js");
  const { baseConsulta, crearConsulta } = await de("consulta.js");
  nucleo.armarNucleo();
  const remoto = crearRemoto({
    dist: path.join(app, "dist"),
    preload: path.join(app, "dist-electron", "preload.cjs"),
    nombres: [HOST],
    propias: [],
    entra: async (ip) => ip === "127.0.0.1",
    llamar: (canal, args, cliente, ip) => nucleo.llamarRemoto(canal, args, cliente, ip, { tailnet: true }),
    consulta: crearConsulta(baseConsulta(false), false),
    seFue: nucleo.soltarRemoto,
    changelog: "https://example.com/",
    graciaMs: process.argv[4]?.startsWith("11") ? GRACIA_MS : undefined,
  });
  nucleo.escuchar(remoto.difundir);
  nucleo.contarClientes(remoto.conectados);
  const s = await remoto.escuchar("127.0.0.1", 0);
  console.log(`PUERTO ${s.address().port}`);
  process.on("SIGTERM", () => process.exit(0));
  // Mientras el celular no estaba pasó algo (con un líder trabajando pasa siempre).
  process.on("SIGUSR2", () => remoto.difundir("eventos:ids", []));
} else if (process.argv[2] === "--caso") await medir(process.argv[3], process.argv[4]);
else {
  // Cada caso con su navegador, su servidor y su casa: corren a la vez.
  const app = path.resolve(process.argv.slice(2).find((a) => !a.startsWith("--")) ?? path.join(import.meta.dirname, ".."));
  const salidas = await Promise.all(["carga", "5", "5-muda", "11", "11-muda"].map((c) => new Promise((ok) => {
    const p = spawn(process.execPath, [import.meta.filename, "--caso", c, app, ...process.argv.filter((a) => a === "--pedidos")], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
    let t = "";
    p.stdout.on("data", (d) => (t += d)).on("end", () => ok(t));
  })));
  console.log(`${app}  (${HILOS} hilos; ${(RED.downloadThroughput * 8) / 1e6} Mbps, ${RED.latency} ms)`);
  if (process.argv.includes("--pedidos")) console.log(salidas.join("").replace(/^FILA.*\n/gm, ""));
  console.table(salidas.flatMap((t) => [...t.matchAll(/^FILA (.*)$/gm)].map((m) => JSON.parse(m[1]))));
}

/** Una lista como la de verdad: lo que pesa es el texto de las tareas (salen de los documentos del repo, para que comprima parecido). */
function lista() {
  const docs = path.resolve(import.meta.dirname, "../../docs/reglas");
  const texto = readdirSync(docs).filter((f) => f.endsWith(".md")).map((f) => readFileSync(path.join(docs, f), "utf8")).join("\n");
  let semilla = 7;
  const azar = (n) => (semilla = (semilla * 48271) % 2147483647) % n;
  const trozo = (n) => Array.from({ length: Math.ceil(n / 90) }, () => texto.substr(azar(texto.length - 90), 90)).join("");
  const ahora = Math.floor(Date.now() / 1000);
  const estados = ["integrado", "entregado", "listo", "murio"];
  return {
    version: 1,
    hilos: Array.from({ length: HILOS }, (_, i) => ({
      id: `20261220-${String(100000 + i)}-${10000 + i}`, proyecto: ["cosecha", "duna", "brote"][i % 3], tarea: trozo(2700), titulo: `Tarea sintética ${i}`, modelo: "claude-opus-5-5", effort: "medium",
      origen: "app", jefe: null, jefe_id: null, sigue_de: null, estado: i < 5 ? "trabajando" : estados[i % 4 === 0 ? 2 : i % 3], en_cola: false, inicio: ahora - i * 600, duracion_s: 300, puesto: "1", rama: `pa/x/${i}`, commits: i % 4,
      decision: null, decision_nada: null, resultado: trozo(180), archivado: null, leer: false, cache_ttl_s: 3600, cache_vence: ahora, cache_frio: null, cache_modelo: "claude-opus-5-5",
    })),
  };
}

async function medir(que, app) {
  const args = process.argv;
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const tmp = carpetaTemporal("trama-medir-cel-");
  const de = (...p) => path.join(tmp, ...p);
  for (const d of ["pa", "hilos", "sesiones", "tablero", "home", "claude"]) mkdirSync(de(d));
  const json = JSON.stringify(lista());
  writeFileSync(de("lista.json"), json);
  writeFileSync(de("hilos", "hilos.json"), json);
  writeFileSync(de("registry.json"), JSON.stringify({ projects: [] }));
  writeFileSync(de("pa.sh"), `#!/usr/bin/env bash\nif [ "$1" = --hilos ]; then sleep ${PA_S}; exec cat "${de("lista.json")}"; fi\nexec bash "${path.join(import.meta.dirname, "pa-falso.sh")}" "$@"\n`, { mode: 0o755 });
  const env = {
    ...process.env, HOME: de("home"), HILOS_PRUEBA: "1", HILOS_PA: de("pa.sh"), PA_FALSO_LOG: de("pa.log"), PA_STATE: de("pa"), HILOS_STATE: de("hilos"), PROYECTOS_REGISTRY: de("registry.json"),
    HILOS_SESIONES: de("sesiones"), HILOS_CLAUDE: path.join(import.meta.dirname, "claude-falso.mjs"), CLAUDE_CONFIG_DIR: de("claude"), HILOS_NPM: path.join(import.meta.dirname, "npm-falso.sh"), NPM_FALSO_LOG: de("npm.log"),
    HILOS_AGY: "/nonexistent/agy", HILOS_TABLERO: "/bin/false", TABLERO_DIR: de("tablero"), HILOS_HISTORIAL: "0", HILOS_TAILSCALE: "/bin/false", HILOS_IP: "/bin/false",
  };
  const procesos = [];
  try {
    const srv = spawn(process.execPath, [import.meta.filename, "--servir", app, que], { env, stdio: ["ignore", "pipe", args.includes("--pedidos") ? "inherit" : "ignore"], windowsHide: true });
    procesos.push(srv);
    const destino = await new Promise((ok, mal) => {
      let t = "";
      srv.stdout.on("data", (d) => ((t += d), /PUERTO (\d+)/.test(t) && ok(Number(/PUERTO (\d+)/.exec(t)[1]))));
      srv.on("exit", () => mal(new Error("el servidor no arrancó")));
    });

    // El relé: `dormir` deja mudas las conexiones de ahora del lado del navegador y las corta del lado del servidor.
    const pares = new Set();
    let durmiendo = false;
    const rele = net.createServer((a) => {
      const b = net.connect(destino, "127.0.0.1");
      const par = { a, b, mudo: durmiendo, avisos: false };
      pares.add(par);
      a.on("data", (d) => ((par.avisos ||= d.includes("GET /eventos")), par.mudo || b.write(d)));
      b.on("data", (d) => par.mudo || a.write(d));
      a.on("error", () => {}).on("close", () => (pares.delete(par), b.destroy()));
      b.on("error", () => {}).on("close", () => par.mudo || a.destroy());
      if (durmiendo) b.destroy();
    });
    await new Promise((r) => rele.listen(0, "127.0.0.1", r));
    const url = `http://${HOST}:${rele.address().port}/`;
    const dormir = (muda) => {
      durmiendo = true;
      for (const p of pares) (p.mudo = muda && p.avisos), p.b.destroy();
    };

    const chrome = ["google-chrome-stable", "chromium", "chromium-browser"].map((b) => path.join("/usr/bin", b)).find(existsSync);
    if (!chrome) throw new Error("no hay Chrome");
    const nav = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${de("chrome")}`, `--host-resolver-rules=MAP ${HOST} 127.0.0.1`, "--no-first-run", "--disable-gpu", "--window-size=412,915", "about:blank"], { env, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    procesos.push(nav);
    const cdpPuerto = await new Promise((ok) => {
      let t = "";
      nav.stderr.on("data", (d) => ((t += d), /127\.0\.0\.1:(\d+)\//.test(t) && ok(/127\.0\.0\.1:(\d+)\//.exec(t)[1])));
    });
    const wsUrl = (await (await fetch(`http://127.0.0.1:${cdpPuerto}/json/list`)).json()).find((t) => t.type === "page").webSocketDebuggerUrl;
    const ws = new WebSocket(wsUrl);
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    let n = 0;
    const pend = new Map();
    let bytes = 0;
    let t0 = 0;
    const pedidos = new Map();
    /** Lo pedido que todavía no llegó (sin los avisos, que quedan abiertos). */
    const enVuelo = new Set();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.id) return void (pend.get(m.id)?.(m.result), pend.delete(m.id));
      const p = m.params;
      if (m.method === "Network.requestWillBeSent") pedidos.set(p.requestId, { t: Date.now() - t0, que: p.request.url.replace(url, "/") + (p.request.postData ? ` ${p.request.postData.slice(0, 40)}` : "") });
      if (m.method === "Network.requestWillBeSent" && !/^\/eventos/.test(pedidos.get(p.requestId).que)) enVuelo.add(p.requestId);
      if (m.method === "Network.loadingFinished" || m.method === "Network.loadingFailed") enVuelo.delete(p.requestId);
      if (m.method === "Network.dataReceived" && /^\/eventos/.test(pedidos.get(p.requestId)?.que ?? "")) bytes += p.encodedDataLength;
      if (m.method === "Network.loadingFinished") {
        const x = pedidos.get(p.requestId);
        if (!/^\/eventos/.test(x?.que ?? "")) bytes += p.encodedDataLength;
        if (args.includes("--pedidos")) console.log(`   ${x?.t} → ${Date.now() - t0} ms  ${p.encodedDataLength} B  ${x?.que}`);
      }
    });
    const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
    const en = async (expression) => (await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
    await cdp("Network.enable");
    await cdp("Page.enable");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
    await cdp("Network.emulateNetworkConditions", { offline: false, ...RED });
    // La hora de reloj de la primera fila y de cada `hola`, en cada carga de la página.
    await cdp("Page.addScriptToEvaluateOnNewDocument", {
      source: `new MutationObserver((_, o) => { if (document.querySelector("[data-fila]")) { window.__fila = Date.now(); o.disconnect(); } }).observe(document, { childList: true, subtree: true });
        const E = window.EventSource; window.EventSource = class extends E { constructor(u) { super(u); this.addEventListener("hola", () => (window.__hola = Date.now())); } };`,
    });
    const hasta = async (expr, tope = 70_000) => {
      const fin = Date.now() + tope;
      while (Date.now() < fin) {
        const v = await en(expr);
        if (v) return v;
        await espera(50);
      }
      const foto = await cdp("Page.captureScreenshot");
      writeFileSync("/tmp/medir-celular.png", Buffer.from(foto.data, "base64"));
      throw new Error(`en vano: ${expr} (foto en /tmp/medir-celular.png)`);
    };
    const filas = [];
    /** Corre `accion` y mide hasta que `expr` da una hora; los bytes, hasta que la red queda quieta 3 s. */
    const caso = async (nombre, accion, expr) => {
      bytes = 0;
      t0 = Date.now();
      if (args.includes("--pedidos")) console.log(`== ${nombre}`);
      await accion();
      const s = ((await hasta(expr)) - t0) / 1000;
      const alVer = bytes;
      for (let antes = -1, quieta = 0, tope = Date.now() + 15_000; quieta < 4 && Date.now() < tope; quieta = bytes === antes && !enVuelo.size ? quieta + 1 : 0, antes = bytes) await espera(250);
      filas.push({ caso: nombre, "segundos hasta verla": Number(s.toFixed(2)), "bytes hasta verla": alVer, "bytes en total": bytes });
    };
    const nueva = `(window.__fila >= T0 ? window.__fila : 0)`;
    const ver = (accion, nombre) => caso(nombre, accion, nueva.replaceAll("T0", String(Date.now())));

    await ver(() => cdp("Page.navigate", { url }), "en frío");
    if (que === "carga") await ver(() => cdp("Page.navigate", { url }), "con caché");
    else {
      const [, minutos, muda] = /^(5|11)(-muda)?$/.exec(que);
      filas.length = 0;
      await en(`(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => window.__ido ? "hidden" : "visible" }); window.__ido = true; document.dispatchEvent(new Event("visibilitychange")); })()`);
      dormir(!!muda);
      await cdp("Page.setWebLifecycleState", { state: "frozen" }); // como el teléfono: dormida no corre nada
      await espera(200);
      srv.kill("SIGUSR2");
      await espera(minutos === "11" ? GRACIA_MS * 2 : GRACIA_MS / 3);
      durmiendo = false;
      const desde = Date.now() + (Number(minutos) * 60_000);
      // Al día otra vez: la página siguió y volvió a oír (su reloj va adelantado), o se recargó y volvió a pintar la lista (reloj nuevo).
      const listo = `(window.__ido === undefined ? window.__fila || 0 : window.__hola >= ${desde} ? window.__hola - ${Number(minutos) * 60_000} : 0)`;
      await caso(`vuelve a los ${minutos} min, ${muda ? "la conexión murió sin avisar" : "la conexión se cerró"}`, async () => (await cdp("Page.setWebLifecycleState", { state: "active" }), en(`const D = Date.now; Date.now = () => D() + ${Number(minutos) * 60_000}; window.__ido = false; document.dispatchEvent(new Event("visibilitychange"))`)), listo);
    }
    for (const f of filas) console.log(`FILA ${JSON.stringify(f)}`);
    ws.close();
  } finally {
    // Se espera a que bajen: el navegador escribe su perfil al irse y volvería a crear la carpeta ya borrada.
    await Promise.all(procesos.map((p) => new Promise((listo) => {
      if (p.exitCode !== null || p.signalCode) return listo();
      const tope = setTimeout(() => p.kill("SIGKILL"), 5000);
      p.once("exit", () => (clearTimeout(tope), listo()));
      p.kill();
    })));
    await espera(300); // sus hijos se van un momento después
  }
  process.exit(0);
}
