#!/usr/bin/env node
// El Recorrido con chats de verdad (un `claude` falso), de punta a punta: un chat que pregunta y otro que terminó con dos imágenes.
// En la computadora se abre solo y muestra los dos; la respuesta propia llega al chat; lo visto no vuelve al recargar. En el
// celular (412 px) no se abre solo: está la tarjeta con «Ver».
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-recorrido-real.mjs
//   Capturas: ~/.local/state/trama/capturas-recorrido/real-{pc,celu}.png (CAPTURAS=<carpeta> las cambia).
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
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
if (!binario) {
  console.log("sin Chrome: no se prueba");
  process.exit(0);
}

const tmp = carpetaTemporal("trama-recorrido-real-");
for (const d of ["proy/atlas", "pa", "hilos", "sesiones", "tablero", "perfil-chrome", "fotos"]) mkdirSync(path.join(tmp, d), { recursive: true });
const capturas = process.env.CAPTURAS || path.join(os.userInfo().homedir, ".local/state/trama/capturas-recorrido");
mkdirSync(capturas, { recursive: true });
// Dos pantallas dibujadas: la de antes y la de ahora.
const antes = path.join(tmp, "fotos/antes.png");
const ahora = path.join(tmp, "fotos/ahora.png");
for (const [f, fondo, boton] of [[antes, "#dcd6c8", "#8d1f2d"], [ahora, "#eef0f4", "#2459d6"]])
  execFileSync("convert", ["-size", "640x800", `xc:${fondo}`, "-fill", "#ffffff", "-draw", "roundrectangle 40,60 600,520 16,16", "-fill", boton, "-draw", "roundrectangle 40,600 600,700 24,24", f], { timeout: 30000, stdio: "ignore" });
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
    // Como el real, deja la conversación en disco: sin eso el chat se vacía al releerla y no hay nada que tocar.
    CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
    TRAMA_FALSO_TRANSCRIPT: "1",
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
  const centro = (sel, texto) =>
    en((s, t) => {
      const b = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length && (t == null || x.textContent.includes(t)));
      if (!b) return null;
      b.scrollIntoView({ block: "center" });
      const r = b.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    }, sel, texto ?? null);
  /**
   * El centro cuando dejó de moverse, que es cuando lo aprieta una persona: la caja que creció se desliza 240 ms (caja-suave.ts) y los
   * avisos de la barra aparecen después de la ventana y corren el «+». Apretado antes, se soltaba sobre otra cosa y no había clic.
   */
  const quieto = async (sel, texto) => {
    let antes = null;
    for (let i = 0; i < 40; i++) {
      const p = await centro(sel, texto);
      const anima = await en(() => document.getAnimations().some((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity && a.effect?.target?.matches(".compo")));
      if (p && !anima && p.x === antes?.x && p.y === antes.y) return p;
      antes = p;
      await espera(250);
    }
    return null;
  };
  const clic = async (sel, texto) => {
    const p = await hasta((s, t) => [...document.querySelectorAll(s)].some((x) => x.getClientRects().length && (t == null || x.textContent.includes(t))), 10, sel, texto ?? null) && (await quieto(sel, texto));
    if (!p) return false;
    for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 });
    await espera(150);
    return true;
  };
  const tecla = async (key, code, vk) => {
    for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, ...(type === "keyDown" && key === "Enter" ? { text: "\r" } : {}) });
  };
  const foto = async (nombre) => {
    await espera(700);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(capturas, nombre), Buffer.from(r.result.data, "base64"));
  };
  const cargar = async () => {
    await cdp("Page.navigate", { url: `http://127.0.0.1:${puerto}/` });
    return hasta(() => document.readyState === "complete" && document.querySelectorAll(".gl-cab[data-carpeta], .nueva").length > 0, 20);
  };
  /** Qué hay en la ventana, para saber en qué paso quedó un chat que no salió. */
  const mira = () => en(() => ({ boton: document.querySelector("[data-ac=loQuePaso]")?.textContent, titulo: document.querySelector(".ruta-tit")?.textContent, caja: document.querySelector(".caja textarea")?.value, foco: document.activeElement?.tagName, hilo: document.querySelector(".hilo")?.textContent.slice(0, 200) }));
  // Con la máquina cargada la pantalla nueva tarda: cada paso espera al anterior. Si un mensaje no sale, falla acá y no se manda de nuevo.
  const nuevoChat = async (texto) => {
    await clic(".nueva");
    await hasta(() => !document.querySelector(".hilo .yo") && document.querySelector(".caja textarea")?.value === "", 20);
    await clic(".caja textarea");
    await hasta(() => document.activeElement?.matches(".caja textarea"), 10);
    await cdp("Input.insertText", { text: texto });
    const escrito = await hasta((t) => document.querySelector(".caja textarea")?.value === t && !document.querySelector(".caja .prim")?.disabled, 10, texto);
    await clic(".caja .prim");
    const salio = await hasta((t) => document.querySelector(".ruta-tit") && document.querySelector(".hilo")?.textContent.includes(t) && !document.querySelector(".caja textarea")?.value, 30, texto.slice(0, 12));
    ok(escrito && salio, `sale el mensaje «${texto.slice(0, 20)}…»`);
    if (!escrito || !salio) console.log("      ", JSON.stringify(await mira()));
  };

  await cdp("Page.enable");
  await cdp("Runtime.enable");
  // FRENO=4: la página cuatro veces más lenta, para repetir acá lo que pasa en el CI.
  if (process.env.FRENO) await cdp("Emulation.setCPUThrottlingRate", { rate: Number(process.env.FRENO) });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1360, height: 860, deviceScaleFactor: 1, mobile: false });
  ok(await cargar(), "la app carga");
  ok(!(await en(() => !!document.querySelector(".rc"))), "sin nada nuevo no se abre");
  ok(await en(() => Number(localStorage.getItem("trama.recorrido.desde")) > 0), "la primera carga guarda desde cuándo cuenta: lo que se crea después entra");

  await nuevoChat(`despacio terminó el carrito: antes pedía un formulario; ahora se ve el total. ![antes](${antes}) ![ahora](${ahora})`);
  await clic(".nueva");
  await nuevoChat("una pregunta sola en un rato");
  await clic(".nueva");
  ok(await hasta(() => /Lo que pasó · 2/.test(document.querySelector("[data-ac=loQuePaso]")?.textContent ?? ""), 40), "el botón de la barra dice «Lo que pasó · 2»");
  if (fallas) console.log("      ", JSON.stringify(await mira()));

  // --- computadora: se abre sola al entrar ---
  ok(await cargar(), "recarga");
  ok(await hasta(() => !!document.querySelector(".rc-centro .rc[data-paso='0']"), 15), "al entrar, el Recorrido se abre solo en el centro");
  ok(await hasta(() => !!document.querySelector(".rc-op") && /color/.test(document.querySelector(".rc-preg")?.textContent ?? ""), 10), "la primera parada es la pregunta, con sus opciones");
  ok(await en(() => /de 2/.test(document.querySelector(".rc-n")?.textContent ?? "")), "son dos paradas");
  await clic(".rc-otro textarea");
  await cdp("Input.insertText", { text: "verde oscuro" });
  await tecla("Enter", "Enter", 13);
  ok(await hasta(() => document.querySelector(".rc-dije b")?.textContent === "verde oscuro", 5), "la respuesta propia queda dicha");
  ok(await hasta(() => document.querySelector(".rc").dataset.paso === "1" && document.querySelectorAll(".rc-parada img").length === 2, 15), "la segunda parada es el chat que terminó, con sus dos imágenes");
  ok(await en(() => /Antes/.test(document.querySelector(".rc-parada").textContent) && /Ahora/.test(document.querySelector(".rc-parada").textContent)), "rotuladas Antes y Ahora");
  await foto("real-pc.png");
  await clic(".rc-foto");
  ok(await hasta(() => !!document.querySelector(".visor-img img"), 5), "la imagen se agranda");
  await tecla("Escape", "Escape", 27);
  await hasta(() => !document.querySelector(".visor-img"), 5);

  // La respuesta llegó al chat: se abre desde su parada.
  await clic("[data-ac=antes]");
  await clic("[data-ac=abrir]");
  ok(await hasta(() => !document.querySelector(".rc") && /respuestas:.*verde oscuro/.test(document.querySelector(".hilo")?.textContent ?? ""), 15), "la respuesta propia llegó al chat");
  await clic(".nueva");

  ok(await cargar(), "recarga");
  await espera(2000);
  ok(!(await en(() => !!document.querySelector(".rc"))), "lo visto y lo contestado no vuelve a abrirse");
  ok(!(await en(() => !!document.querySelector("[data-ac=loQuePaso]"))), "ni queda en el botón");

  // --- celular: nunca solo ---
  await en(() => localStorage.removeItem("trama.recorrido.vistos"));
  await cdp("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  ok(await cargar(), "recarga a 412 px");
  ok(await hasta(() => !!document.querySelector(".rc-tarjeta"), 10), "está la tarjeta arriba de la lista");
  await espera(2000);
  ok(!(await en(() => !!document.querySelector(".rc"))), "en el celular no se abre solo");
  const tocar = async (p) => {
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  // Arranca donde quedó (un chat): a la lista se va como la persona, con la flecha de la cabecera.
  const tapada = () => {
    const c = document.querySelector(".rc-tarjeta");
    if (!c) return false;
    const r = c.getBoundingClientRect();
    return !c.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  };
  if (await en(tapada)) await tocar(await centro("button.lado"));
  ok(await hasta(() => {
    const c = document.querySelector(".rc-tarjeta");
    const r = c?.getBoundingClientRect();
    return !!r && c.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  }, 5), "la lista está a la vista, con la tarjeta arriba de todo");
  await foto("real-celu.png");
  await tocar(await centro("[data-ac=verLoQuePaso]"));
  ok(await hasta(() => !!document.querySelector(".rc-hoja-celular .rc .rc-parada"), 10), "«Ver» lo abre");
  await foto("real-celu-abierto.png");
} finally {
  chrome.kill();
  app.kill();
  await espera(200);
}

console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
