#!/usr/bin/env node
// Prueba de punta a punta de la tarjeta de actividad del chat (src/hilo/Actividad.tsx, dirección C): abre la app offscreen
// (HILOS_PRUEBA) con el claude falso y un líder nuevo, y mira la tarjeta mientras trabaja. "muchos pasos" (un Bash cada 1,5 s)
// da el tipo comando con su detalle y, abriéndola, los pasos de atrás; "novela", escribiendo; con "preguntame" manda la pregunta.
// Comprueba que la señal de vida existe y se mueve (la gira latido-compositor.ts, ninguna otra animación sin fin), que la
// tarjeta desaparece al terminar el turno y que el latido se apaga solo. Nada toca `pa` ni a Claude de verdad.
//   npm run build && node scripts/prueba-actividad.mjs        (FOTOS=<carpeta> deja capturas)
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "hilos-actividad-")));
const puerto = 9300 + Math.floor(Math.random() * 600);
const falso = path.join(raiz, "scripts/claude-falso.mjs");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
mkdirSync(path.join(tmp, "pa"));
mkdirSync(path.join(tmp, "sesiones"));
mkdirSync(path.join(tmp, "claude", "projects", "-prueba"), { recursive: true });
writeFileSync(path.join(tmp, "registry.json"), JSON.stringify({ projects: [] }));

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
  env: {
    ...process.env,
    HILOS_PRUEBA: "90",
    HILOS_FIXTURES: "0",
    HILOS_IDIOMA: "es",
    HILOS_TIERNOS: "0",
    HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
    PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
    PA_FALSO_N: "0",
    PA_STATE: path.join(tmp, "pa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
    PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
    HILOS_SESIONES: path.join(tmp, "sesiones"),
    HILOS_CLAUDE: falso,
    CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
    TRAMA_FALSO_LOG: path.join(tmp, "claude-falso.log"),
    TRAMA_FALSO_PASOS: "4",
    TRAMA_FALSO_PASO_MS: "1500",
    TRAMA_FALSO_TOKEN_MS: "40",
    HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
    HILOS_AGY: "/nonexistent/agy", // sin agy instalado: el aviso de agy no sale ni toca la red
    NPM_FALSO_LOG: path.join(tmp, "npm-falso.log"),
    HILOS_HYPRCTL: "/bin/false",
    HILOS_KITTEN: "/bin/false",
  },
  stdio: "ignore",
});

async function conectar() {
  for (let i = 0; i < 150; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      const p = ts.find((t) => t.type === "page");
      if (p) return p.webSocketDebuggerUrl;
    } catch {}
    await espera(100);
  }
  throw new Error("la app no abrió el puerto de CDP");
}

const ws = new WebSocket(await conectar());
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let n = 0;
const pend = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  }
});
const cdp = (method, params = {}) =>
  new Promise((r) => {
    const id = ++n;
    pend.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
async function en(fn, ...args) {
  const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
  return r.result?.result?.value;
}
async function hasta(fn, tope, ...args) {
  for (let i = 0; i < tope * 20; i++) {
    const v = await en(fn, ...args).catch(() => null);
    if (v) return v;
    await espera(50);
  }
  return null;
}
async function tecla(key, vk, modifiers = 0) {
  const k = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: vk, modifiers };
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", ...k });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...k });
}
async function foto(nombre) {
  if (!fotos) return;
  const r = await cdp("Page.captureScreenshot", { format: "png" });
  writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
}
async function mandar(texto) {
  await en(() => document.querySelector(".caja-zona textarea")?.focus());
  await cdp("Input.insertText", { text: texto });
  await tecla("Enter", 13);
}
/**
 * La tarjeta de la conversación abierta, o `null`. Es un renglón junto a la caja (verbo, reloj y detalle) que se abre tocándolo:
 * la descripción, el comando entero, los pasos de atrás y el modelo sólo están en el cuerpo, con la tarjeta abierta.
 */
const tarjeta = () =>
  en(() => {
    const tv = document.querySelector(".techo");
    if (!tv) return null;
    const z = [...document.querySelectorAll(".conv-zona")].find((x) => x.getClientRects().length);
    const renglon = tv.querySelector("[data-linea-pasos]");
    const senal = tv.querySelector(".tv-senal");
    const animadas = [tv, ...tv.querySelectorAll("*")].flatMap((e) => e.getAnimations());
    const detalle = tv.querySelector(".tv-detalle");
    return {
      tipo: tv.dataset.t,
      verbo: tv.querySelector(".tv-accion")?.textContent ?? "",
      linea: detalle?.textContent ?? "",
      tip: detalle?.dataset.tip ?? "",
      titulo: tv.querySelector(".tv-det[data-fija] .tv-dt")?.textContent ?? "",
      detalle: tv.querySelector(".tv-det:not([data-fija]) .tv-dt")?.textContent ?? "",
      abierto: renglon?.getAttribute("aria-expanded") === "true",
      alto: tv.getBoundingClientRect().height,
      pasos: [...tv.querySelectorAll(".tv-pasos li")].map((l) => l.textContent),
      reloj: tv.querySelector(".tv-tiempo")?.textContent ?? "",
      parar: [...tv.querySelectorAll("button")].filter((b) => /^(Parar|Stop)$/.test(b.textContent.trim())).length,
      paradas: [...document.querySelectorAll("button")].filter((b) => /^(Parar|Stop)$/.test((b.textContent.trim() || b.getAttribute("aria-label")) ?? "") && b.offsetParent).length,
      escritos: /En curso|In progress|Working|Trabajando/.test(tv.textContent),
      pastilla: !!document.querySelector("[data-pildora-trabajando]"),
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
      senal: senal ? { w: senal.getBoundingClientRect().width, h: senal.getBoundingClientRect().height } : null,
      // Lo que mueve el compositor (latido-compositor.ts) va con su id; cualquier otra animación sin fin es una colada.
      piezas: animadas.filter((a) => a.id === "latido-compositor").length,
      infinitas: animadas.filter((a) => a.id !== "latido-compositor" && a.effect?.getComputedTiming().iterations === Infinity).length,
      ancho: tv.getBoundingClientRect().width,
      zona: z?.clientWidth ?? 0,
    };
  });
/** Abre o cierra la tarjeta tocando su renglón (queda así para el próximo turno). */
const tocarRenglon = () => en(() => document.querySelector(".techo [data-linea-pasos]")?.click());
/** Espera una tarjeta que cumpla `ok` (hasta `seg` s) y la devuelve. */
async function esperar(cumple, seg) {
  let c = null;
  for (let i = 0; i < seg * 10; i++) {
    c = await tarjeta();
    if (c && cumple(c)) return c;
    await espera(100);
  }
  return c && cumple(c) ? c : null;
}
const huellaSenal = () => en(() => [...document.querySelectorAll(".techo .tv-aro")].map((e) => getComputedStyle(e).transform).join("|"));
const libre = () => hasta(() => !document.querySelector(".techo") && !!document.querySelector(".caja-zona textarea:not([readonly])"), 20);

try {
  ok(await hasta(() => !!document.querySelector(".barra, .pie") && document.querySelectorAll(".pie button").length >= 4, 15), "la app abrió");
  await tecla("N", 78, 2);
  if (!(await hasta(() => !!document.querySelector(".caja-zona textarea"), 3))) await tecla("N", 78, 2);
  ok(await hasta(() => !!document.querySelector(".caja-zona textarea"), 8), "Ctrl+N abre un líder nuevo");
  ok((await tarjeta()) === null, "en reposo no hay tarjeta");

  // --- Comando: el Bash de "muchos pasos", con los pasos de atrás -------------------------
  await mandar("muchos pasos");
  ok(!!(await esperar(() => true, 15)), "al responder aparece la tarjeta");
  // Cerrada: un renglón con qué hace, el reloj y lo concreto.
  const c = await esperar((x) => x.tipo === "comando" && x.reloj !== "" && /echo paso/.test(x.linea), 15);
  ok(c?.tipo === "comando", `tipo comando mientras corre el Bash: ${c?.tipo}`);
  ok(/^Corri(endo|ó)/.test(c?.verbo ?? ""), `dice qué pasa con el comando: «${c?.verbo}»`);
  ok(/^echo paso \d$/.test(c?.linea ?? "") && /^Paso \d+ de \d+ · echo paso \d$/.test(c?.tip ?? ""), `el renglón dice el comando, y su globito la descripción: «${c?.linea}» «${c?.tip}»`);
  ok(/^\d+ s$/.test(c?.reloj ?? ""), `el tiempo corre: «${c?.reloj}»`);
  ok(c?.escritos === false, "un solo estado: ni «En curso» ni «Trabajando» escritos");
  ok(c?.parar === 0 && c?.paradas === 1, `un solo Parar a la vista, el de la caja: ${c?.parar} en la tarjeta, ${c?.paradas} en pantalla`);
  ok(c?.pastilla === false, "la cabecera no repite la pastilla de trabajando");
  ok(!!c && c.abierto === false && c.alto < 110, `la tarjeta es baja: ${c?.alto} px`);
  ok(!!c?.senal && Math.abs(c.senal.w - 1.375 * c.rem) < 0.5 && c.senal.h === c.senal.w, `la señal de vida mide 1,375 rem (letra ${c?.rem} px): ${JSON.stringify(c?.senal)}`);
  ok(!!c && c.ancho <= c.zona, `la tarjeta cabe en la conversación: ${c?.ancho} ≤ ${c?.zona}`);
  await foto("comando");
  // La señal se mueve: el compositor gira el arco, y ninguna otra animación corre sin fin.
  const antes = await huellaSenal();
  await espera(500);
  const despues = await huellaSenal();
  ok(!!antes && !!despues && antes !== despues, "la señal se mueve (latido-compositor.ts gira el arco)");
  const c2 = await tarjeta();
  ok(!!c2 && c2.piezas > 0 && c2.infinitas === 0, `${c2?.piezas} piezas del compositor y ${c2?.infinitas} otras animaciones sin fin`);
  // Abierta: la descripción, lo concreto y los pasos de atrás.
  await tocarRenglon();
  const a = await esperar((x) => x.tipo === "comando" && x.abierto && x.pasos.length >= 2, 15);
  ok(/^Paso \d+ de \d+$/.test(a?.titulo ?? ""), `la descripción del comando: «${a?.titulo}»`);
  ok(/paso/i.test(a?.detalle ?? ""), `abierta tiene lo concreto: «${a?.detalle}»`);
  ok(a?.pasos.length === 2 && a.pasos.every((p) => p.startsWith("Corrió")), `los dos pasos de atrás: ${JSON.stringify(a?.pasos)}`);
  // Tokens y pasos, en el tooltip del modelo.
  await en(() => document.querySelector(".tv-modelo")?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
  ok(await hasta(() => /paso/.test(document.querySelector("#tip[data-visible]")?.textContent ?? ""), 2), "el modelo dice tokens y pasos en el tooltip");
  await foto("comando-tooltip");
  await tocarRenglon();
  ok(await libre(), "terminó el turno y la tarjeta se fue");
  const chip = await en(() => [...document.querySelectorAll(".conv-zona .trabajo")].at(-1)?.textContent ?? "");
  ok(/^4 pasos en \d.*Corrió 4 comandos$/.test(chip), `se pliega a una línea: «${chip}»`);
  // Sin tarjeta no queda ninguna señal (el latido deja de girarla).
  ok(await en(() => document.querySelectorAll(".tv-senal, .tv-aro").length === 0), "sin tarjeta no queda ninguna señal en pantalla");

  // --- Comando largo: el renglón lo recorta, y abriendo la tarjeta se lee entero (nunca con "…") -------
  await mandar("comando largo");
  const l = await esperar((x) => x.tipo === "comando" && /npm run prueba/.test(x.linea), 15);
  ok(!!l && l.abierto === false && l.detalle === "" && l.alto < 110, `lo muy largo está plegado: ${l?.alto} px`);
  await foto("comando-largo");
  await tocarRenglon();
  const abierto = await esperar((x) => x.tipo === "comando" && x.abierto && x.alto > (l?.alto ?? 0) + 40, 3);
  ok(!!abierto, `tocar el renglón despliega el comando: ${abierto?.alto} px`);
  ok(!!abierto && abierto.detalle.length > 200 && /--tope 120 /.test(abierto.detalle) && /echo listo-\d+$/.test(abierto.detalle) && !abierto.detalle.includes("…"), `el comando largo entero, sin «…»: ${abierto?.detalle.length ?? 0} caracteres`);
  ok(abierto?.titulo === "Prueba larga de la tarjeta", `el comando largo con su descripción: «${abierto?.titulo}»`);
  await foto("comando-largo-abierto");
  await tocarRenglon();
  ok(await libre(), "terminó el comando largo y la tarjeta se fue");

  // --- Escribiendo: la respuesta larga ---------------------------------------------------
  await mandar("novela");
  const e = await esperar((x) => x.tipo === "escribiendo", 15);
  ok(e?.verbo === "Escribiendo la respuesta", `escribiendo la respuesta: «${e?.verbo}»`);
  await foto("escribiendo");
  ok(await libre(), "terminó la novela y la tarjeta se fue");

  // --- Te necesita: una pregunta sin contestar ------------------------------------------
  await mandar("preguntame");
  // La pregunta se ve entera en el chat y manda: la tarjeta de actividad le deja el lugar.
  const p = await hasta(() => {
    const q = document.querySelector('[data-guia="preguntas-chat"]');
    return q?.getClientRects().length && !document.querySelector(".techo") ? q.textContent : null;
  }, 15);
  ok(/¿Qué color\?/.test(p ?? ""), `la pregunta sin contestar manda: «${(p ?? "").slice(0, 80)}»`);
} finally {
  app.kill();
}
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
