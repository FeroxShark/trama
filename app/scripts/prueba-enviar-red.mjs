#!/usr/bin/env node
// Enviar con adjuntos por el camino de verdad: la web del celular (412×915) servida por la app, los archivos subiendo en partes por una red
// frenada y un `claude` falso que anota lo que le llega. Cada caso en su chat y su perfil, todos a la vez: (a) Enviar en el acto y un texto
// atrás, (b) cambiar de chat, (c) recargar, (d) cortar la red 5 s, (e) Cancelar y
// (g) un video de verdad de más de 25 MB, que se achica en la página. Se compara contra lo que recibió el agente: en orden, una
// sola vez y con los archivos enteros. La lógica suelta: tests/salida.test.ts. Sin red ni Chrome de por medio: prueba-enviar-ya.mjs.
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-enviar-red.mjs
//   FOTOS=<carpeta>   además deja las capturas        SOLO=a,d   corre sólo esos casos
import { spawn, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal, esperarYBorrar } from "./temporales.mjs";
import { abrirDemas } from "./desplegar-carpetas.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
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
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
/** Lo que sube el celular: con esto los ~8 MB del video (en base64) tardan unos 9 s. */
const SUBIDA = 1_200_000;
/** Lo que dura el corte del caso (d). */
const CORTE_MS = 5000;

const tmp = carpetaTemporal("trama-enviar-red-");
for (const d of ["proy/atlas", "pa", "hilos", "sesiones", "tablero", "perfil-chrome", "m"]) mkdirSync(path.join(tmp, d), { recursive: true });
// La foto es ruido (no comprime: unos 8 MB) y el video, bytes al azar: la app no lo mira por dentro.
const FOTO = path.join(tmp, "m/obra.jpg");
const VIDEO = path.join(tmp, "m/recorrida.mp4");
execFileSync("convert", ["-size", "4000x3000", "xc:gray50", "+noise", "Random", "-quality", "90", FOTO], { timeout: 60000, stdio: "ignore" });
writeFileSync(VIDEO, randomBytes(8 * 1024 * 1024));
const GRANDE = path.join(tmp, "m/cumple.mp4");
if (!process.env.SOLO || process.env.SOLO.split(",").includes("g")) {
  // 20 s de 1080p con ruido y sonido: unos 30 MB, por encima del tope de un adjunto.
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=30:d=20", "-f", "lavfi", "-i", "sine=f=440:d=20", "-vf", "noise=alls=20:allf=t+u", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-b:v", "13000k", "-minrate", "13000k", "-maxrate", "13000k", "-bufsize", "13000k", "-c:a", "aac", "-shortest", GRANDE], { timeout: 60000, stdio: "ignore" });
}
const huella = (b) => createHash("sha256").update(b).digest("hex");
const HUELLA_VIDEO = huella(readFileSync(VIDEO));
const DICHO = path.join(tmp, "dicho.jsonl");
writeFileSync(DICHO, "");
writeFileSync(path.join(tmp, "registry.json"), JSON.stringify({ projects: [{ name: "Atlas", path: path.join(tmp, "proy/atlas"), desc: "" }] }));
writeFileSync(path.join(tmp, "settings.json"), "{}");
writeFileSync(path.join(tmp, "plan"), "max\n");
writeFileSync(path.join(tmp, "CLAUDE.md"), "");

const puerto = 21000 + Math.floor(Math.random() * 5000);
const cdpPuerto = 9400 + Math.floor(Math.random() * 500);
const falso = (n) => path.join(raiz, "scripts", n);
const app = lanzarElectron([raiz], {
  env: {
    ...process.env,
    TRAMA_LOCAL: "1",
    TRAMA_TOKEN: "0",
    TRAMA_PUERTO: String(puerto),
    HILOS_PRUEBA: "240",
    HILOS_FIXTURES: "0",
    HILOS_IDIOMA: "es",
    HILOS_PA: falso("pa-falso.sh"),
    PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
    PA_STATE: path.join(tmp, "pa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
    PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
    HILOS_SESIONES: path.join(tmp, "sesiones"),
    CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
    TRAMA_FALSO_TRANSCRIPT: "1",
    TRAMA_FALSO_DICHO: DICHO,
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
  stdio: process.env.RED_LOG ? "inherit" : "ignore",
});
const chrome = spawn(binario, ["--headless=new", `--remote-debugging-port=${cdpPuerto}`, `--user-data-dir=${path.join(tmp, "perfil-chrome")}`, "--no-first-run", "--disable-gpu", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "about:blank"], { stdio: "ignore" });

/** Espera a que `fn` devuelva algo (acá, no en la página); si no llega, falla diciendo qué. */
async function llega(fn, que, tope = 30) {
  const fin = Date.now() + tope * 1000;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > fin) throw new Error(`no llegó: ${que}`);
    await espera(50);
  }
}

// --- Lo que recibió el agente ------------------------------------------------------------------------------------------------------------
const lineas = (f) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const dichos = () => lineas(DICHO);
const delChat = (sid) => dichos().filter((d) => d.sid === sid).map((d) => d.texto);
/** Las imágenes que entraron en la conversación de ese chat (el transcript guarda los bloques enteros). */
function imagenesDelChat(sid) {
  const base = path.join(tmp, "claude/projects");
  const f = readdirSync(base).map((d) => path.join(base, d, `${sid}.jsonl`)).find(existsSync);
  return f ? lineas(f).flatMap((l) => (l.type === "user" && Array.isArray(l.message?.content) ? l.message.content.filter((b) => b.type === "image") : [])) : [];
}
const veces = (texto, parte) => texto.split(parte).length - 1;
const RUTA = /Archivo adjunto \(leelo con Read\): (\S+)/g;

/** El mensaje con adjuntos: entró una vez, con el video entero y, si llevaba foto, la que preparó la página. */
function comparar(caso, sid, texto, { foto }) {
  const todo = delChat(sid).join("\n");
  ok(veces(todo, texto) === 1, `(${caso}) el mensaje llegó una sola vez (${veces(todo, texto)})`);
  const rutas = [...todo.matchAll(RUTA)].map((m) => m[1]);
  const v = rutas.length === 1 && existsSync(rutas[0]) ? readFileSync(rutas[0]) : null;
  ok(!!v && v.length === statSync(VIDEO).size && huella(v) === HUELLA_VIDEO, `(${caso}) el video llegó una vez y entero (${rutas.length} rutas, ${v?.length ?? 0} de ${statSync(VIDEO).size} bytes, huella ${v ? huella(v).slice(0, 12) : "-"})`);
  const imgs = imagenesDelChat(sid);
  if (!foto) return ok(imgs.length === 0, `(${caso}) sin fotos de más (${imgs.length})`);
  const b = imgs.length === 1 ? Buffer.from(imgs[0].source.data, "base64") : null;
  ok(!!b && b.length === foto.bytes && huella(b) === foto.huella, `(${caso}) la foto llegó una vez y entera (${imgs.length} imágenes, ${b?.length ?? 0} de ${foto.bytes} bytes, huella ${b ? huella(b).slice(0, 12) : "-"})`);
}

// --- Las páginas -------------------------------------------------------------------------------------------------------------------------
async function conectar(url, alAviso = () => {}) {
  const s = new WebSocket(url);
  await new Promise((r, mal) => (s.addEventListener("open", r, { once: true }), s.addEventListener("error", mal, { once: true })));
  let n = 0;
  const pend = new Map();
  s.addEventListener("message", (e) => {
    const x = JSON.parse(e.data);
    if (x.method) alAviso(x);
    pend.get(x.id)?.(x);
    pend.delete(x.id);
  });
  return (method, params = {}) => new Promise((r) => (pend.set(++n, r), s.send(JSON.stringify({ id: n, method, params }))));
}

/** Un celular aparte: su perfil (así su bandeja guardada no se mezcla con la de otro) y su red. */
async function celular(navegador) {
  const { browserContextId } = (await navegador("Target.createBrowserContext")).result;
  const { targetId } = (await navegador("Target.createTarget", { url: "about:blank", browserContextId, newWindow: true })).result;
  // Las partes de los archivos que la app ya recibió: lo único que sube con XHR (electron/remoto-cliente.ts).
  const partes = { hechas: 0, pedidos: new Set() };
  const cdp = await conectar(`ws://127.0.0.1:${cdpPuerto}/devtools/page/${targetId}`, (x) => {
    if (x.method === "Network.requestWillBeSent" && x.params.type === "XHR" && x.params.request.url.endsWith("/rpc")) partes.pedidos.add(x.params.requestId);
    if (x.method === "Network.loadingFinished" && partes.pedidos.has(x.params.requestId)) partes.hechas++;
  });
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = (fn, que, tope = 30, ...args) => llega(() => en(fn, ...args).catch(() => null), que, tope);
  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Network.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const red = (cortada = false, subida = SUBIDA) => cdp("Network.emulateNetworkConditions", { offline: cortada, latency: 20, downloadThroughput: -1, uploadThroughput: subida });
  const cargada = () => hasta(() => !!document.querySelector(".gl-dem, .gl-cab[data-carpeta]"), "la app en el celular");
  const escribir = (texto) =>
    en((texto) => {
      const c = document.querySelector(".caja textarea");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(c, texto);
      c.dispatchEvent(new Event("input", { bubbles: true }));
    }, texto);
  const enviar = () => hasta(() => { const b = document.querySelector(".caja .prim"); if (!b || b.disabled) return false; b.click(); return true; }, "el botón de enviar");
  /** Un chat nuevo con su primer mensaje; devuelve su id cuando el agente lo recibió y contestó. */
  const chatNuevo = async (texto) => {
    await hasta(() => { const b = [...document.querySelectorAll(".nueva")].find((b) => b.getClientRects().length); b?.click(); return !!b; }, "el botón de chat nuevo");
    await hasta(() => !!document.querySelector(".caja textarea"), "la caja");
    await escribir(texto);
    await enviar();
    const { sid } = await llega(() => dichos().find((d) => d.texto.includes(texto)), `el primer mensaje de «${texto}»`);
    await hasta((t) => [...document.querySelectorAll(".conv .el")].some((e) => e.textContent.includes(`eco: ${t}`)), `la respuesta a «${texto}»`, 30, texto);
    return sid;
  };
  /** En el celular el chat tapa la lista: con uno adelante (la caja está abajo de la pantalla), Atrás vuelve. */
  const aLaLista = async () => {
    const enUnChat = () => !!document.elementFromPoint(innerWidth / 2, innerHeight - 40)?.closest(".caja");
    // En una máquina lenta el chat puede estar todavía entrando: si sigue adelante, se vuelve a pedir.
    for (let i = 0; i < 4 && (await en(enUnChat)); i++) {
      await en(() => history.back());
      await llega(async () => !(await en(enUnChat)), "que el chat se vaya", 2).catch(() => null);
    }
    await hasta(() => !document.elementFromPoint(innerWidth / 2, innerHeight - 40)?.closest(".caja") && !!document.querySelector('.gl-dem, .gl-cab[data-carpeta="general"]'), "la lista de chats", 10);
  };
  /** Como en el teléfono: en la lista se abre el grupo de los chats sin proyecto y se toca el chat. */
  const desplegar = async (sid) => {
    if (await en((sid) => !!document.querySelector(`[data-lider="${sid}"]`), sid)) return;
    await abrirDemas(en);
    await en((sid) => {
      const grupo = document.querySelector('.gl-cab[data-carpeta="general"]');
      if (!document.querySelector(`[data-lider="${sid}"]`) && grupo.getAttribute("aria-expanded") === "false") grupo.click();
    }, sid);
  };
  const abrirChat = async (sid) => {
    await aLaLista();
    await desplegar(sid);
    await hasta((sid) => { const f = document.querySelector(`[data-lider="${sid}"]`); f?.click(); return !!f; }, `el chat ${sid} en la lista`, 10, sid);
    await hasta(() => !!document.elementFromPoint(innerWidth / 2, innerHeight - 40)?.closest(".caja"), "el chat abierto", 10);
    await hasta((sid) => document.querySelector(`[data-lider="${sid}"]`)?.getAttribute("aria-current") === "true", "el chat abierto", 10, sid);
  };
  const poner = async (cual, archivos) => {
    const doc = (await cdp("DOM.getDocument", { depth: -1 })).result.root.nodeId;
    const { nodeId } = (await cdp("DOM.querySelector", { nodeId: doc, selector: `input[data-adjuntar="${cual}"]` })).result;
    await cdp("DOM.setFileInputFiles", { nodeId, files: archivos });
  };
  /** Elige la foto y el video (o sólo el video), escribe y toca Enviar en el acto. */
  const mandarConAdjuntos = async (texto, { conFoto = true } = {}) => {
    await red();
    if (conFoto) await poner("fotos", [FOTO]);
    await poner("archivos", [VIDEO]);
    await hasta((n) => document.querySelectorAll(".adj-ficha").length === n, "las fichas en la caja", 30, conFoto ? 2 : 1);
    await escribir(texto);
    await enviar();
    await hasta(() => !!document.querySelector(".salida-globo"), "el globo");
  };
  const globos = () => en(() => [...document.querySelectorAll(".salida-globo")].map((g) => ({ estado: g.dataset.estado, texto: g.textContent, pie: document.querySelector(`[data-salida-pie="${g.dataset.salida}"]`)?.textContent ?? "" })));
  /** A mitad de la carga: ya entraron `n` partes del video y todavía no salió. */
  const aMitad = async (n = 2) => {
    const desde = partes.hechas;
    await llega(() => partes.hechas >= desde + n, `${n} partes subidas`);
  };
  const salio = async (sid, texto) => {
    await llega(() => delChat(sid).some((t) => t.includes(texto)), `«${texto}» al agente`, 45);
    await hasta(() => !document.querySelector(".salida-globo"), "el globo se va");
  };
  const enElChat = (texto) => en((t) => [...document.querySelectorAll(".conv .yo:not(.salida-globo)")].filter((e) => e.textContent.includes(t)).length, texto);
  const foto = async (nombre) => {
    if (fotos) writeFileSync(path.join(fotos, nombre), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  };
  const abrir = async () => {
    await cdp("Page.navigate", { url: `http://127.0.0.1:${puerto}/` });
    await cargada();
  };
  const recargar = async () => {
    // La marca se va con la página de antes: así no se confunde con la nueva.
    await en(() => (window.__vieja = true));
    await cdp("Page.reload");
    await hasta(() => !window.__vieja, "la recarga");
    await cargada();
  };
  return { cdp, en, hasta, red, abrir, recargar, chatNuevo, aLaLista, desplegar, abrirChat, poner, escribir, enviar, mandarConAdjuntos, globos, aMitad, salio, enElChat, foto, partes };
}

/** Lo que la app hace con la foto antes de mandarla (src/hilo/adjuntos.ts, `prepararImagen`): a 2000 px de lado y JPEG 0,85. */
async function fotoPreparada(c) {
  await c.en(() => { const i = document.createElement("input"); i.type = "file"; i.id = "referencia"; document.body.append(i); });
  const doc = (await c.cdp("DOM.getDocument", { depth: -1 })).result.root.nodeId;
  const { nodeId } = (await c.cdp("DOM.querySelector", { nodeId: doc, selector: "#referencia" })).result;
  await c.cdp("DOM.setFileInputFiles", { nodeId, files: [FOTO] });
  const datos = await c.en(async () => {
    const i = document.getElementById("referencia");
    const bm = await createImageBitmap(i.files[0], { imageOrientation: "from-image" });
    const lienzo = document.createElement("canvas");
    const k = 2000 / Math.max(bm.width, bm.height);
    lienzo.width = Math.round(bm.width * k);
    lienzo.height = Math.round(bm.height * k);
    lienzo.getContext("2d").drawImage(bm, 0, 0, lienzo.width, lienzo.height);
    const b = await new Promise((ok) => lienzo.toBlob(ok, "image/jpeg", 0.85));
    i.remove();
    return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.readAsDataURL(b); });
  });
  const b = Buffer.from(datos, "base64");
  return { bytes: b.length, huella: huella(b) };
}

// --- Los casos ---------------------------------------------------------------------------------------------------------------------------
const casos = {
  async a(c) {
    const sid = await c.chatNuevo("caso a: hola");
    // Con un solo adjunto el pie dice cuánto va en MB; con varios, «Cargando 1 de 2».
    await c.mandarConAdjuntos("caso a: mirá la recorrida", { conFoto: false });
    await c.escribir("caso a: y esto va atrás");
    await c.enviar();
    const g = await c.hasta(() => { const l = document.querySelectorAll(".salida-globo"); return l.length === 2 ? [...l].map((x) => document.querySelector(`[data-salida-pie="${x.dataset.salida}"]`).textContent) : null; }, "los dos globos");
    ok(/En espera/.test(g[1]), `(a) el texto de atrás espera su turno (${g[1]})`);
    const mb = () => c.en(() => /([\d.,]+) de ([\d.,]+) MB/.exec(document.querySelector(".salida-pie")?.textContent ?? "")?.slice(1).map((n) => Number(n.replace(",", "."))) ?? null);
    const antes = await llega(async () => { const v = await mb(); return v && v[0] > 0 ? v : null; }, "los MB en el globo");
    await c.foto("a-cargando.png");
    const despues = await llega(async () => { const v = await mb(); return v && v[0] > antes[0] ? v : null; }, "que los MB avancen");
    ok(antes[1] === 8 && despues[0] < 8, `(a) el globo dice cuánto va: ${antes[0]} y después ${despues[0]} de ${antes[1]} MB`);
    await c.salio(sid, "caso a: y esto va atrás");
    const todo = delChat(sid).join("\n");
    ok(todo.indexOf("mirá la recorrida") < todo.indexOf("y esto va atrás") && veces(todo, "y esto va atrás") === 1, "(a) llegan los dos, en orden, y el texto una sola vez");
    comparar("a", sid, "caso a: mirá la recorrida", { foto: null });
  },

  async b(c, foto) {
    const otro = await c.chatNuevo("caso b: otro chat");
    const sid = await c.chatNuevo("caso b: hola");
    await c.mandarConAdjuntos("caso b: foto y video");
    await c.aMitad();
    // Más despacio mientras se pasea por los chats: en una máquina lenta la carga terminaba antes de poder mirarla.
    await c.red(false, SUBIDA / 8);
    await c.abrirChat(otro);
    ok((await c.globos()).length === 0, "(b) en otro chat no se ve el globo");
    // La fila se lee en la lista.
    await c.aLaLista();
    // Plegado, el grupo sólo muestra el chat abierto: la fila que se busca puede no estar.
    await c.desplegar(sid);
    ok(await c.hasta((sid) => document.querySelector(`[data-lider="${sid}"] [data-sin-salir]`)?.textContent === "sin salir", "(b) la marca «sin salir»", 5, sid).catch(() => false), "(b) la lista marca «sin salir» en su chat");
    await c.foto("b-lista.png");
    await c.abrirChat(otro);
    await c.aMitad(1);
    ok(delChat(sid).length === 1, "(b) todavía no salió");
    await c.abrirChat(sid);
    const g = await c.globos();
    ok(g.length === 1 && g[0].estado === "cargando", `(b) al volver sigue cargando ${JSON.stringify(g.map((x) => x.estado))}`);
    // Y se va otra vez: tiene que salir sin que se lo mire.
    await c.abrirChat(otro);
    await c.red();
    await llega(() => delChat(sid).some((t) => t.includes("foto y video")), "(b) que salga sin mirarlo", 45);
    await c.abrirChat(sid);
    await c.hasta(() => !document.querySelector(".salida-globo") && [...document.querySelectorAll(".conv .yo")].some((e) => e.textContent.includes("foto y video")), "(b) el mensaje en el chat");
    ok((await c.enElChat("caso b: foto y video")) === 1, "(b) en el chat está una sola vez");
    ok(delChat(otro).length === 1, "(b) al otro chat no le llegó nada");
    comparar("b", sid, "caso b: foto y video", { foto });
  },

  async c(c, foto) {
    const sid = await c.chatNuevo("caso c: hola");
    await c.mandarConAdjuntos("caso c: foto y video");
    await c.aMitad();
    ok(delChat(sid).length === 1, "(c) se recarga antes de que salga");
    await c.recargar();
    await c.abrirChat(sid);
    await c.hasta(() => !!document.querySelector(".salida-globo"), "(c) el globo vuelve");
    const g = await c.globos();
    ok(g.length === 1 && /Se cerró la página/.test(g[0].pie), `(c) vuelve y dice que empezó de nuevo (${g[0]?.pie})`);
    ok(await c.en(() => document.querySelector(".caja textarea").value === "" && !document.querySelector(".adj-ficha")), "(c) la caja queda libre");
    await c.foto("c-retomado.png");
    await c.salio(sid, "caso c: foto y video");
    // Una segunda recarga, ya entregado: no queda nada por retomar.
    await c.recargar();
    await c.abrirChat(sid);
    await c.hasta(() => [...document.querySelectorAll(".conv .yo")].some((e) => e.textContent.includes("foto y video")), "(c) el mensaje en el chat");
    ok((await c.globos()).length === 0 && (await c.enElChat("caso c: foto y video")) === 1, "(c) tras recargar otra vez está una sola vez y sin globo");
    comparar("c", sid, "caso c: foto y video", { foto });
  },

  async d(c, foto) {
    const sid = await c.chatNuevo("caso d: hola");
    await c.mandarConAdjuntos("caso d: foto y video");
    await c.aMitad();
    await c.red(true);
    const corte = Date.now();
    ok(delChat(sid).length === 1, "(d) se corta antes de que salga");
    await c.hasta(() => document.querySelector(".salida-globo")?.dataset.estado === "conexion", "(d) que diga que espera conexión", 8);
    ok(/Esperando conexión/.test((await c.globos())[0].pie), "(d) sin red dice «Esperando conexión»");
    await c.foto("d-sin-red.png");
    // El corte dura lo que dice el caso: no es una espera a que pase algo.
    await espera(Math.max(0, corte + CORTE_MS - Date.now()));
    await c.red();
    await c.salio(sid, "caso d: foto y video");
    comparar("d", sid, "caso d: foto y video", { foto });
  },

  async e(c) {
    const sid = await c.chatNuevo("caso e: hola");
    await c.mandarConAdjuntos("caso e: esto no va");
    await c.aMitad();
    await c.hasta(() => { const b = [...document.querySelectorAll(".salida-acciones button")].find((b) => b.textContent === "Cancelar"); b?.click(); return !!b; }, "(e) el botón Cancelar");
    await c.hasta(() => !document.querySelector(".salida-globo"), "(e) el globo se va");
    ok((await c.en(() => document.querySelector(".caja textarea").value)) === "caso e: esto no va", "(e) lo escrito vuelve a la caja");
    // La subida sigue en la caja: recién con las dos fichas listas se sabe que no salió nada solo.
    await c.hasta(() => document.querySelectorAll(".adj-ficha:not([data-estado])").length === 2, "(e) las dos fichas listas en la caja", 45);
    ok((await c.globos()).length === 0 && delChat(sid).length === 1 && imagenesDelChat(sid).length === 0, `(e) al agente no le llegó nada (${delChat(sid).length - 1} mensajes de más)`);
    await c.recargar();
    await c.abrirChat(sid);
    ok((await c.globos()).length === 0 && delChat(sid).length === 1, "(e) tras recargar tampoco sale");
  },

  async g(c) {
    const sid = await c.chatNuevo("caso g: hola");
    await c.red(false, SUBIDA * 3);
    await c.poner("fotos", [GRANDE]);
    await c.hasta(() => document.querySelectorAll(".adj-ficha").length === 1, "(g) la ficha del video");
    await c.escribir("caso g: el cumple");
    await c.enviar();
    await c.hasta(() => /Achicando/.test(document.querySelector("[data-salida-pie]")?.textContent ?? ""), "(g) que diga que achica");
    await c.foto("g-achicando.png");
    // En cada cuadro: si el globo de salida y el mensaje ya mandado se ven a la vez, el mensaje se lee dos veces; si no está ninguno, parpadea.
    await c.en(() => {
      window.__doble = 0;
      window.__hueco = 0;
      window.__vistos = [];
      let antes = performance.now();
      const mirar = (t) => {
        const estan = [...document.querySelectorAll(".conv .yo")].filter((e) => e.textContent.includes("el cumple") && e.getClientRects().length);
        if (estan.length > 1) window.__doble += t - antes;
        if (!estan.length) window.__hueco += t - antes;
        const cuales = estan.map((e) => `${e.className} ${e.dataset.estado ?? ""}`.trim()).join(" + ");
        if (window.__vistos.at(-1)?.[1] !== cuales) window.__vistos.push([Math.round(t), cuales]);
        antes = t;
        requestAnimationFrame(mirar);
      };
      requestAnimationFrame(mirar);
    });
    await c.hasta(() => /Subiendo/.test(document.querySelector("[data-salida-pie]")?.textContent ?? ""), "(g) que diga que sube", 90);
    await c.foto("g-subiendo.png");
    await llega(() => delChat(sid).some((t) => t.includes("el cumple")), "(g) el video al agente", 60);
    await c.hasta(() => !document.querySelector(".salida-globo"), "(g) el globo se va");
    await c.hasta(() => [...document.querySelectorAll(".conv .yo")].some((e) => e.textContent.includes("el cumple")), "(g) el mensaje en el chat");
    await c.foto("g-llego.png");
    const { doble, hueco, vistos } = await c.en(() => ({ doble: Math.round(window.__doble), hueco: Math.round(window.__hueco), vistos: JSON.stringify(window.__vistos) }));
    ok(doble < 100, `(g) al salir, el mensaje no se ve dos veces (${doble} ms)${doble ? ` ${vistos}` : ""}`);
    ok(!hueco, `(g) al salir, el mensaje no desaparece (${hueco} ms)${hueco ? ` ${vistos}` : ""}`);
    const rutas = [...delChat(sid).join("\n").matchAll(RUTA)].map((m) => m[1]);
    const mb = (f) => statSync(f).size / 1048576;
    ok(rutas.length === 1 && mb(GRANDE) > 25 && mb(rutas[0]) <= 25, `(g) llegó un solo video y entra en el tope (${mb(GRANDE).toFixed(1)} → ${rutas.map((r) => mb(r).toFixed(1)).join(", ")} MB)`);
    const sonda = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name:format=duration", "-of", "json", rutas[0]], { encoding: "utf8" }));
    ok(Math.abs(Number(sonda.format.duration) - 20) < 0.5 && sonda.streams.some((x) => x.codec_type === "audio"), `(g) dura lo mismo y tiene sonido (${Number(sonda.format.duration).toFixed(1)} s, ${sonda.streams.map((x) => x.codec_name).join(" + ")})`);
  },
};

try {
  await llega(() => fetch(`http://127.0.0.1:${puerto}/`).then(() => true, () => false), "la app sirviendo en 127.0.0.1", 20);
  const version = await llega(() => fetch(`http://127.0.0.1:${cdpPuerto}/json/version`).then((r) => r.json(), () => null), "el puerto de Chrome", 20);
  const navegador = await conectar(version.webSocketDebuggerUrl);
  const elegidos = process.env.SOLO?.split(",") ?? Object.keys(casos);
  const primero = await celular(navegador);
  await primero.abrir();
  const foto = await fotoPreparada(primero);
  console.log(`     foto de ${(statSync(FOTO).size / 1048576).toFixed(1)} MB (sale de ${(foto.bytes / 1048576).toFixed(1)} MB) y video de ${(statSync(VIDEO).size / 1048576).toFixed(1)} MB`);
  await Promise.all(
    elegidos.map(async (nombre, i) => {
      let c;
      try {
        c = i ? await celular(navegador) : primero;
        if (i) await c.abrir();
        const t0 = Date.now();
        await casos[nombre](c, foto);
        console.log(`     (${nombre}) ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      } catch (e) {
        ok(false, `(${nombre}) se cortó: ${e.stack?.split("\n").slice(0, 3).join(" ")}`);
        console.log(`     (${nombre}) lista: ${JSON.stringify(await c?.en(() => [...document.querySelectorAll("[data-lider]")].map((e) => [e.getAttribute("data-lider").slice(0, 8), e.className, e.getClientRects().length, e.getAttribute("aria-current"), e.textContent.slice(0, 30)])).catch(() => null))}`);
        console.log(`     (${nombre}) partes: ${c?.partes.hechas}; globos: ${JSON.stringify(await c?.globos().catch(() => null))}`);
        console.log(`     (${nombre}) al agente: ${JSON.stringify(dichos().filter((d) => d.texto.includes(`caso ${nombre}`)).map((d) => d.texto.slice(0, 200)))}`);
        await c?.foto(`${nombre}-falla.png`).catch(() => {});
      }
    }),
  );
} catch (e) {
  ok(false, `la prueba se cortó: ${e.stack ?? e}`);
} finally {
  app.kill();
  chrome.kill();
  await esperarYBorrar(tmp, [app, chrome]);
}
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
