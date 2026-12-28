#!/usr/bin/env node
// Prueba de ventana del hilo de pasos (src/hilo/HiloPasos.tsx, CDP, sin ventana, datos inventados: `lider-pasos`). En la PC y en el
// celular, en español y en inglés: lo que ya estaba aparece quieto, el paso que termina entra una sola vez con transform y opacity,
// quedan 4 a la vista, leyendo más arriba nada se mueve y sale «N pasos nuevos», terminado queda un renglón, el comando se ve al
// tocar el paso, «reducir movimiento» lo deja quieto y ningún texto queda cortado.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-pasos.mjs
//   FOTOS=<carpeta>: además deja el GIF del celular con un paso que entra.
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function abrir(idioma, variante) {
  const tmp = realpathSync(carpetaTemporal("trama-pasos-"));
  mkdirSync(path.join(tmp, "estado"));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, "c"), XDG_DATA_HOME: path.join(tmp, "d"), XDG_STATE_HOME: path.join(tmp, "s"), HILOS_PRUEBA: "200", HILOS_IDIOMA: idioma, HILOS_FIXTURES: "1", HILOS_CAPTURA: "lider-pasos", HILOS_VARIANTE: variante, HILOS_CAPTURA_MS: "200000", HILOS_STATE: path.join(tmp, "estado"), HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), HILOS_AGY: "/nonexistent/agy" },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 300 && !url; i++) {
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
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    pend.get(m.id)?.(m);
    pend.delete(m.id);
  });
  const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `Promise.resolve((${fn})(...${JSON.stringify(args)})).then((x) => (x instanceof Node ? true : x))`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (que, fn, ...args) => {
    for (let i = 0; i < 300; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(40);
    }
    throw new Error(`no llegó: ${que}`);
  };
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  const medida = async ([width, height], escala, mobile) => {
    await cdp("Emulation.setTouchEmulationEnabled", mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: escala, mobile });
  };
  const quieto = (si) => cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: si ? "reduce" : "no-preference" }] });
  const cargar = async (variante) => {
    const u = new URL(await en(() => location.href));
    u.searchParams.set("variante", variante);
    await en(() => (window.__vieja = true));
    await cdp("Page.navigate", { url: u.href });
    await hasta("el hilo", () => !window.__vieja && !!document.querySelector(".conv .hp") && !!document.querySelector(".compo > .caja"));
    await en(() => document.querySelector(".app").classList.remove("pointer-events-none"));
    await espera(900);
  };
  /** Un paso que llega y termina, por los mismos oyentes que el stream. */
  let k = 0;
  const paso = () =>
    en((k) => {
      const id = `toolu_prueba_${k}`;
      window.__turno({ tipo: "mensaje", mid: `prueba-${k}`, texto: "", herramientas: ["Bash"], modelo: "claude-opus-5-5", det: [{ nombre: "Bash", entrada: { command: "npm run cosa", description: `Probar la parte número ${k} del dictado` }, id }] });
      window.__turno({ tipo: "resultado", id, texto: "listo", error: false });
    }, ++k);
  const estado = () =>
    en(() => {
      const hp = [...document.querySelectorAll(".conv .hp")].at(-1);
      const anims = document.getAnimations().filter((a) => a.effect?.target?.closest?.(".hp"));
      const z = document.querySelector(".conv-zona");
      return {
        filas: hp.querySelectorAll(".hp-paso").length,
        antes: hp.querySelector(".hp-antes b")?.textContent ?? "",
        nuevas: hp.querySelectorAll(".hp-paso[data-nuevo]").length,
        anims: anims.length,
        infinitas: anims.filter((a) => a.effect.getTiming().iterations === Infinity).length,
        propiedades: [...new Set(anims.flatMap((a) => a.effect.getKeyframes().flatMap((f) => Object.keys(f))))].filter((p) => !["offset", "computedOffset", "easing", "composite"].includes(p)),
        pildora: document.querySelector(".hp-nuevos")?.textContent ?? "",
        falta: Math.round(z.scrollHeight - z.clientHeight - z.scrollTop),
        fin: Math.round(hp.querySelector(".hp-fin")?.getBoundingClientRect().height ?? 0),
      };
    });
  /** Ningún texto del hilo se sale de su caja ni lleva «…». */
  const cortados = () =>
    en(() => [...document.querySelectorAll(".conv .hp :is(.hp-frase, .hp-tit, .hp-res, .hp-antes b, .hp-pista)")].filter((e) => e.getClientRects().length && (e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 || getComputedStyle(e).textOverflow === "ellipsis")).map((e) => e.textContent));
  return { cdp, en, hasta, medida, quieto, cargar, paso, estado, cortados, cerrar: async () => (ws.close(), await cerrarElectron(app)) };
}

const VISTAS = { celu: [[412, 915], 2, true], pc: [[1920, 1080], 1, false] };
const app = await abrir("es", "5");
try {
  for (const [vista, medidas] of Object.entries(VISTAS)) {
    await app.medida(...medidas);
    await app.cargar("5");
    let e = await app.estado();
    ok(e.filas === 4 && e.antes === "1 paso antes" && !e.nuevas && !e.anims, `${vista}: lo que ya estaba aparece quieto, con 4 a la vista (${JSON.stringify(e)})`);
    await app.paso();
    await espera(60);
    e = await app.estado();
    ok(e.nuevas === 1 && e.anims > 0 && !e.infinitas && e.propiedades.every((p) => p === "transform" || p === "opacity"), `${vista}: el paso nuevo entra con ${e.propiedades} y sin nada infinito`);
    await espera(900);
    e = await app.estado();
    ok(e.filas === 4 && e.antes === "2 pasos antes" && !e.anims && !e.nuevas && e.falta < 8, `${vista}: termina quieto, abajo y con 4 (${JSON.stringify(e)})`);

    // Leyendo más arriba: con historia larga arriba, nada se mueve.
    await app.en(() => {
      document.querySelector(".conv").style.paddingTop = "1500px";
      const z = document.querySelector(".conv-zona");
      z.scrollTop = z.scrollHeight;
    });
    await espera(150);
    await app.en(() => (document.querySelector(".conv-zona").scrollTop -= 200));
    await espera(200);
    const donde = () => app.en(() => [...document.querySelectorAll(".hp .hp-paso")].slice(0, 4).map((x) => Math.round(x.getBoundingClientRect().top)).join());
    const antes = await donde();
    for (let i = 0; i < 3; i++) await app.paso();
    await espera(700);
    e = await app.estado();
    ok((await donde()) === antes && e.filas === 7 && e.pildora === "3 pasos nuevos", `${vista}: leyendo, lo que se mira no se mueve y avisa «${e.pildora}» (${e.filas} filas)`);
    await app.en(() => document.querySelector(".hp-nuevos").click());
    await espera(500);
    e = await app.estado();
    ok(e.filas === 4 && !e.pildora && e.falta < 8, `${vista}: al volver abajo se junta (${JSON.stringify(e)})`);

    // El comando, al tocar el paso.
    const frases = await app.en(() => [...document.querySelectorAll(".hp .hp-frase")].map((x) => x.textContent).join(" | "));
    ok(!/npm run/.test(frases), `${vista}: las frases no muestran el comando crudo`);
    await app.en(() => [...document.querySelectorAll(".hp .hp-b")].at(-1).click());
    ok(await app.hasta("el comando", () => document.querySelector(".hp .ll-cmd")?.textContent.includes("npm run cosa")), `${vista}: al tocar el paso se ve el comando`);
    ok(!(await app.cortados()).length, `${vista}: ningún texto cortado corriendo`);

    // Terminar leyendo arriba, a cualquier distancia: lo que se mira no se mueve, sale «Terminó» y el hilo se junta al volver.
    for (const lejos of [100, 200, 400, 700]) {
      await app.cargar("5");
      await app.en(() => {
        document.querySelector(".conv").style.paddingTop = "1500px";
        const z = document.querySelector(".conv-zona");
        z.scrollTop = z.scrollHeight;
      });
      await espera(150);
      await app.en((lejos) => (document.querySelector(".conv-zona").scrollTop -= lejos), lejos);
      await espera(200);
      await app.paso();
      await espera(500);
      // Se marca lo que está a la vista arriba de todo y lo primero del hilo: ninguno de los dos se puede correr.
      // El scroll y dónde cae en pantalla el pedido (está arriba del hilo: si se corre, se corrió todo).
      const mirado = () => app.en(() => `${Math.round(document.querySelector(".conv > .yo").getBoundingClientRect().top)} @${Math.round(document.querySelector(".conv-zona").scrollTop)}`);
      const antes = await mirado();
      // Como en la app: termina el turno y la escena del logo se va, así que la zona crece; además se relee la conversación.
      await app.en(() => (window.__turno({ tipo: "estado", ocupado: false, vivo: true }), window.__trabaja?.(null)));
      await espera(900);
      e = await app.estado();
      const despues = await mirado();
      ok(despues === antes && !e.fin && e.pildora === "Terminó", `${vista}: termina leyendo ${lejos} px arriba, nada se mueve (${antes} → ${despues}), «${e.pildora}», falta ${e.falta}`);
      await app.en(() => document.querySelector(".hp-nuevos")?.click());
      await espera(600);
      e = await app.estado();
      ok(e.fin > 0 && e.fin <= (vista === "pc" ? 56 : 130) && !e.filas && !e.pildora && !e.anims && e.falta < 8, `${vista}: de ${lejos} px, al volver queda un renglón de ${e.fin} px, abajo (falta ${e.falta}${e.fin ? "" : ` ${JSON.stringify(e)}`})`);
    }

    await app.cargar("60-terminado");
    e = await app.estado();
    ok(e.fin > 0 && !e.anims, `${vista}: un turno recargado aparece quieto`);
    ok(!(await app.cortados()).length, `${vista}: ningún texto cortado en el renglón`);
    await app.en(() => document.querySelector(".hp-fin").click());
    await espera(200);
    e = await app.estado();
    const alto = await app.en(() => Math.round(document.querySelector(".hp-todo").getBoundingClientRect().height));
    ok(e.filas >= 40 && alto <= 420 && !e.nuevas && !e.infinitas, `${vista}: abierto muestra la lista entera (${e.filas} nudos) con scroll propio (${alto} px) ${JSON.stringify(e)}`);
    ok(!(await app.cortados()).length, `${vista}: ningún texto cortado en la lista`);
  }

  await app.medida(...VISTAS.celu);
  await app.quieto(true);
  await app.cargar("5");
  await app.paso();
  await espera(60);
  const e = await app.estado();
  ok(!e.anims && e.filas === 4, `con movimiento reducido el paso aparece quieto (${JSON.stringify(e)})`);
  await app.quieto(false);

  if (fotos) {
    await app.cargar("5");
    await app.cdp("Animation.enable");
    await app.cdp("Animation.setPlaybackRate", { playbackRate: 0.12 });
    const cuadros = carpetaTemporal("trama-pasos-gif-");
    let i = 0;
    const foto = async () => writeFileSync(path.join(cuadros, `${String(i++).padStart(4, "0")}.png`), Buffer.from((await app.cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
    for (let j = 0; j < 6; j++) await foto();
    await app.paso();
    const t0 = Date.now();
    while (Date.now() - t0 < 4500) await foto();
    for (let j = 0; j < 8; j++) await foto();
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "12", "-i", path.join(cuadros, "%04d.png"), "-vf", "scale=412:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse", path.join(fotos, "celu-paso-entra.gif")]);
    console.log(`GIF: ${path.join(fotos, "celu-paso-entra.gif")} (${i} cuadros)`);
  }
} finally {
  await app.cerrar();
}

const en = await abrir("en", "60");
try {
  for (const [vista, medidas] of Object.entries(VISTAS)) {
    await en.medida(...medidas);
    await en.cargar("60");
    const antes = await en.en(() => document.querySelector(".hp-antes b")?.textContent);
    ok(antes === "56 steps earlier" && !(await en.cortados()).length, `${vista} en inglés, 60 pasos: «${antes}», sin textos cortados`);
  }
} finally {
  await en.cerrar();
}
process.exit(fallas ? 1 : 0);
