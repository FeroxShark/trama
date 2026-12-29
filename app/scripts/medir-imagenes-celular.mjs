#!/usr/bin/env node
// Cuánto tardan en verse las imágenes de un chat desde el celular: motor aislado con el control de permisos de verdad, Chrome sin
// ventana a 412 px y la red frenada por CDP desde que se toca el chat. Un chat por tipo de imagen y uno con todas juntas; de cada uno,
// la primera vez, al volver al chat y después de recargar la página (otra vez desde la lista). Segundos y bytes que viajan.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/medir-imagenes-celular.mjs [carpeta de otra app compilada]
// `--red mala` (0,5 Mbps y 300 ms; sin él, 1,5 Mbps y 150 ms). `--foto <carpeta>`: una captura de cada caso. `--rpc`: cada pedido.
import "./electron-aislado.mjs"; // primero: Chrome y el motor quedan sin la sesión de la persona
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { carpetaTemporal } from "./temporales.mjs";

const REDES = { normal: { mbps: 1.5, latency: 150 }, mala: { mbps: 0.5, latency: 300 } };
const TOPE_S = 40;
const args = process.argv;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

if (args[2] === "--servir") {
  const app = args[3];
  const de = (f) => import(pathToFileURL(path.join(app, "dist-electron", f)).href);
  const nucleo = await de("nucleo.js");
  const { crearRemoto } = await de("remoto.js");
  const { baseConsulta, crearConsulta } = await de("consulta.js");
  nucleo.armarNucleo();
  const remoto = crearRemoto({
    dist: path.join(app, "dist"), preload: path.join(app, "dist-electron", "preload.cjs"), nombres: ["localhost"], propias: [], entra: async (ip) => ip === "127.0.0.1",
    llamar: (canal, a, cliente, ip) => nucleo.llamarRemoto(canal, a, cliente, ip, { tailnet: true }),
    consulta: crearConsulta(baseConsulta(false), false), seFue: nucleo.soltarRemoto, changelog: "https://example.com/",
  });
  nucleo.escuchar(remoto.difundir);
  nucleo.contarClientes(remoto.conectados);
  console.log(`PUERTO ${(await remoto.escuchar("127.0.0.1", 0)).address().port}`);
  process.on("SIGTERM", () => process.exit(0));
} else await medir();

async function medir() {
  const opcion = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
  const red = REDES[opcion("--red") ?? "normal"];
  const fotos = opcion("--foto");
  const app = path.resolve(args.slice(2).find((a, i, l) => !a.startsWith("--") && !["--red", "--foto"].includes(l[i - 1])) ?? path.join(import.meta.dirname, ".."));
  const tmp = carpetaTemporal("trama-medir-img-");
  const de = (...p) => path.join(tmp, ...p);
  for (const d of ["pa", "hilos", "sesiones", "tablero", "home", "claude", "img", "proy"]) mkdirSync(de(d));

  // Imágenes parecidas a las de verdad: una captura con ruido suave, una foto de cámara, un WebP y una animación.
  const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { timeout: 60_000 });
  const mandel = (t) => `mandelbrot=size=${t}:rate=12`;
  ff("-f", "lavfi", "-i", mandel("1600x900"), "-frames:v", "1", "-vf", "noise=alls=2:allf=t", de("img", "captura.png"));
  ff("-f", "lavfi", "-i", mandel("4032x3024"), "-frames:v", "1", "-vf", "noise=alls=8:allf=t", "-q:v", "4", de("img", "camara.jpg"));
  ff("-f", "lavfi", "-i", mandel("1600x1200"), "-frames:v", "1", "-vf", "noise=alls=8:allf=t", "-c:v", "libwebp", "-quality", "90", de("img", "foto.webp"));
  ff("-f", "lavfi", "-i", "testsrc2=size=640x400:rate=12:duration=2.5", "-vf", "noise=alls=9:allf=t,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=bayer", de("img", "animacion.gif"));
  ff("-i", de("img", "captura.png"), de("img", "pregunta.png"));
  const img = (n) => de("img", n);
  const copias = ["1", "2", "3"].flatMap((k) => ["captura.png", "camara.jpg", "animacion.gif"].map((n) => (execFileSync("cp", [img(n), img(`${k}-${n}`)]), img(`${k}-${n}`))));

  const chats = {
    "PNG": [img("captura.png")], "JPEG de cámara": [img("camara.jpg")], "WebP": [img("foto.webp")], "GIF": [img("animacion.gif")], "foto de una pregunta": [img("pregunta.png")], "nueve juntas": copias,
  };
  const ahora = Math.floor(Date.now() / 1000);
  const lideres = [];
  const sids = {};
  const chat = (nombre, texto) => {
    const sid = (sids[nombre] = randomUUID());
    const dir = de("claude", "projects", de("proy").replace(/[^A-Za-z0-9]/g, "-"));
    mkdirSync(dir, { recursive: true });
    let padre = null;
    const linea = (o) => {
      const uuid = randomUUID();
      const t = JSON.stringify({ sessionId: sid, cwd: de("proy"), version: "2.0.0", isSidechain: false, userType: "external", ...o, uuid, parentUuid: padre, timestamp: new Date().toISOString() });
      padre = uuid;
      return t + "\n";
    };
    writeFileSync(path.join(dir, `${sid}.jsonl`), linea({ type: "user", message: { role: "user", content: "mostrame" } }) + linea({ type: "assistant", message: { id: `m_${randomUUID()}`, model: "claude-opus-5-6", role: "assistant", content: [{ type: "text", text: texto }], usage: { input_tokens: 10, output_tokens: 10 } } }));
    lideres.push({ sid, nombre, modelo: "claude-opus-5-6", effort: "high", creado: ahora - 3600, ultimo: ahora - lideres.length, cache_ttl_s: 3600, modo: "default", cwd: de("proy") });
  };
  for (const [n, rutas] of Object.entries(chats)) chat(n, n.startsWith("foto de") ? "Mirá la pregunta.\n\nPIE" : `${rutas.map((r) => `![x](${r})`).join("\n\n")}\n\nPIE`);
  chat("descanso", "Sin imágenes.\n\nPIE");
  const hoy = new Date().toISOString();
  writeFileSync(de("tablero", "vista.json"), JSON.stringify({ version: 1, columnas: { "espera-dueno": [{ id: 7, columna: "espera-dueno", proyecto: "Atlas", titulo: "Elegir", titulo_simple: "¿Cuál te gusta?", detalle: "", prueba: "", tipo: "pregunta", contexto: "", origen: "medir", clave: "", creado: hoy, tocado: hoy, opciones: [{ id: "1", texto: "Ésta" }, { id: "2", texto: "Otra" }], imagen: { ruta: img("pregunta.png"), ancho: 1600, alto: 900 } }] } }));
  writeFileSync(de("hilos", "lideres.json"), JSON.stringify({ version: 1, lideres }));
  writeFileSync(de("registry.json"), JSON.stringify({ projects: [{ name: "Atlas", path: de("proy"), desc: "" }] }));

  const env = {
    ...process.env, HOME: de("home"), HILOS_PRUEBA: "1", HILOS_PA: path.join(import.meta.dirname, "pa-falso.sh"), PA_FALSO_LOG: de("pa.log"), PA_STATE: de("pa"), HILOS_STATE: de("hilos"), PROYECTOS_REGISTRY: de("registry.json"), HILOS_IDIOMA: "es",
    HILOS_SESIONES: de("sesiones"), HILOS_CLAUDE: path.join(import.meta.dirname, "claude-falso.mjs"), CLAUDE_CONFIG_DIR: de("claude"), HILOS_NPM: path.join(import.meta.dirname, "npm-falso.sh"), NPM_FALSO_LOG: de("npm.log"),
    HILOS_AGY: "/nonexistent/agy", HILOS_TABLERO: "/bin/false", TABLERO_DIR: de("tablero"), HILOS_TAILSCALE: "/bin/false", HILOS_IP: "/bin/false",
  };
  const procesos = [];
  const lee = (p, flujo, re) => new Promise((ok, mal) => {
    let t = "";
    p[flujo].on("data", (d) => ((t += d), re.test(t) && ok(re.exec(t)[1])));
    p.on("exit", () => mal(new Error(`no arrancó: ${t.slice(-400)}`)));
  });
  try {
    const srv = spawn(process.execPath, [import.meta.filename, "--servir", app], { env, stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
    procesos.push(srv);
    const url = `http://localhost:${await lee(srv, "stdout", /PUERTO (\d+)/)}/`;
    const chrome = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"].map((b) => path.join("/usr/bin", b)).find(existsSync);
    if (!chrome) throw new Error("no hay Chrome");
    const nav = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${de("chrome")}`, "--no-first-run", "--disable-gpu", "about:blank"], { env, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    procesos.push(nav);
    const cdpUrl = await lee(nav, "stderr", /(ws:\/\/\S+)\s/);

    const ws = new WebSocket(cdpUrl);
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    let n = 0;
    const pend = new Map();
    const oyentes = new Map();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.id) return void (pend.get(m.id)?.(m.result ?? m), pend.delete(m.id));
      oyentes.get(m.sessionId)?.(m);
    });
    const mandar = (method, params = {}, sessionId) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params, sessionId }))));

    /** Un celular aparte (su propio guardado) para cada caso: corren todos a la vez, cada uno con su red. */
    async function celular(nombre) {
      const { browserContextId } = await mandar("Target.createBrowserContext");
      const { targetId } = await mandar("Target.createTarget", { url: "about:blank", browserContextId });
      const { sessionId } = await mandar("Target.attachToTarget", { targetId, flatten: true });
      const cdp = (m, p) => mandar(m, p, sessionId);
      const en = async (x) => (await cdp("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true }))?.result?.value;
      let bytes = 0;
      const vuelo = new Map();
      oyentes.set(sessionId, ({ method, params: p }) => {
        if (method === "Network.requestWillBeSent" && /imagen:leer|archivo:ver/.test(p.request.postData ?? "")) vuelo.set(p.requestId, { que: p.request.postData, t: Date.now(), b: 0 });
        const x = vuelo.get(p?.requestId);
        if (!x) return;
        // Lo que ya bajó de una respuesta que sigue viajando también cuenta.
        if (method === "Network.dataReceived") (x.b += p.encodedDataLength), (bytes += p.encodedDataLength);
        if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
          if (args.includes("--rpc")) console.log(`   ${nombre}: ${Date.now() - x.t} ms ${x.b} B ${x.que.slice(0, 190)}`);
          vuelo.delete(p.requestId);
        }
      });
      await cdp("Network.enable", { maxPostDataSize: 4096 });
      await cdp("Page.enable");
      await cdp("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true });
      await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
      const frenar = (si) => cdp("Network.emulateNetworkConditions", { offline: false, latency: si ? red.latency : 0, downloadThroughput: si ? (red.mbps * 1e6) / 8 : -1, uploadThroughput: si ? (red.mbps * 1e6) / 8 : -1 });
      const hasta = async (x, tope) => {
        for (const fin = Date.now() + tope; Date.now() < fin; await espera(25)) {
          const v = await en(x);
          if (v) return v;
        }
        return null;
      };
      const fila = `document.querySelector('[data-lider="${sids[nombre]}"]')`;
      const entrar = async () => {
        await frenar(false);
        await cdp("Page.navigate", { url });
        if (!(await hasta(`!!${fila}`, 30_000))) throw new Error(`${nombre}: no apareció la lista`);
        await espera(1500); // lo del arranque, afuera de la medida
      };
      const esPregunta = nombre.startsWith("foto de");
      // Se ve: la primera imagen que está en pantalla, decodificada. Todas: las que están en pantalla.
      const IMGS = `[...document.querySelectorAll('.img-local, .fp-marco')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; })`;
      const LISTA = `((e) => { const i = e.querySelector('img'); return !!i && i.complete && i.naturalWidth > 0; })`;
      const ver = async () => {
        bytes = 0;
        await frenar(true);
        const t0 = Date.now();
        const s = () => Number(((Date.now() - t0) / 1000).toFixed(2));
        if (esPregunta) await en(`location.hash = "", (document.querySelector('[data-medir-tablero], button[aria-label^="Tablero"], .pie-tablero') ?? [...document.querySelectorAll("button")].find((b) => /tablero|esperan|pregunta/i.test(b.getAttribute("aria-label") ?? b.textContent)))?.click()`);
        else await en(`${fila}.click()`);
        const r = {};
        const tope = () => t0 + TOPE_S * 1000 - Date.now();
        r.primera = (await hasta(`((l) => l.length > 0 && l.some(${LISTA}))(${IMGS})`, tope())) ? s() : `> ${TOPE_S}`;
        r.pantalla = (await hasta(`((l) => l.length > 0 && l.every(${LISTA}))(${IMGS})`, tope())) ? s() : `> ${TOPE_S}`;
        if (/GIF/.test(nombre)) r.seMueve = (await hasta(`[...document.querySelectorAll('.img-local img')].some((i) => i.complete && i.naturalWidth && (i.src.startsWith("data:image/gif") || i.dataset.mueve === ""))`, tope())) ? s() : `> ${TOPE_S}`;
        for (let quieta = 0; quieta < 4 && tope() > 0; quieta = vuelo.size ? 0 : quieta + 1) await espera(150);
        r.kB = Math.round(bytes / 1000);
        r.termino = vuelo.size ? `> ${TOPE_S}` : "sí";
        if (fotos) {
          mkdirSync(fotos, { recursive: true });
          writeFileSync(path.join(fotos, `${nombre.replace(/\W+/g, "-")}-${Date.now()}.png`), Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
        }
        return r;
      };
      const filas = [];
      const sumar = (vez, r) => filas.push({ caso: nombre, vez, "primera (s)": r.primera, "pantalla (s)": r.pantalla, "se mueve (s)": r.seMueve ?? "", kB: r.kB, "terminó": r.termino });
      await entrar();
      sumar("primera vez", await ver());
      if (!esPregunta) {
        await frenar(false);
        await en(`history.back()`);
        await hasta(`!!${fila}`, 3000);
        await en(`document.querySelector('[data-lider="${sids.descanso}"]').click()`);
        await espera(1200);
        await en(`history.back()`);
        await espera(500);
        sumar("volver", await ver());
      }
      // La página recuerda el chat abierto: se deja en otro, para que las imágenes se pidan con la red ya frenada.
      if (!esPregunta) {
        await frenar(false);
        await en(`history.back()`);
        await hasta(`!!${fila}`, 3000);
        await en(`document.querySelector('[data-lider="${sids.descanso}"]').click()`);
        await espera(1200);
      }
      await entrar();
      if (!(await en(`!!${fila}?.getClientRects().length`))) await en(`history.back()`), await espera(500);
      sumar("recargar", await ver());
      return filas;
    }
    const filas = (await Promise.all(Object.keys(chats).map((c) => celular(c).catch((e) => [{ caso: c, vez: String(e.message) }])))).flat();
    console.log(`${app}  ${red.mbps} Mbps, ${red.latency} ms · ${["captura.png", "camara.jpg", "foto.webp", "animacion.gif"].map((f) => `${f} ${Math.round(statSync(img(f)).size / 1000)} kB`).join(", ")}`);
    console.table(filas);
    ws.close();
  } finally {
    await Promise.all(procesos.map((p) => new Promise((listo) => {
      if (p.exitCode !== null || p.signalCode) return listo();
      const tope = setTimeout(() => p.kill("SIGKILL"), 5000);
      p.once("exit", () => (clearTimeout(tope), listo()));
      p.kill();
    })));
    await espera(300);
  }
  process.exit(0);
}
