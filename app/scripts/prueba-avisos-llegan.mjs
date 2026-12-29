#!/usr/bin/env node
// Prueba de ventana de cómo llegan los avisos al chat (src/hilo/avisos-llegada.ts; CDP, sin ventana, datos inventados:
// `lider-trabajando` + `turno`). En el celular y en la PC: lo que ya estaba aparece quieto; un aviso que llega vuela al logo y queda
// como renglón una sola vez, sólo con transform y opacity y sin nada infinito; volver al chat no lo repite; leyendo más arriba nada
// se mueve y sale «1 aviso nuevo»; varios juntos; sin logo a la vista o con movimiento reducido aparece quieto.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-avisos-llegan.mjs
//   FOTOS=<carpeta>: además deja la captura de la PC, la del celular y el GIF del celular con los cinco avisos.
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

const tmp = realpathSync(carpetaTemporal("trama-avisos-"));
mkdirSync(path.join(tmp, "estado"));
const puerto = 9300 + Math.floor(Math.random() * 600);
const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
  env: { ...process.env, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, "c"), XDG_DATA_HOME: path.join(tmp, "d"), XDG_STATE_HOME: path.join(tmp, "s"), HILOS_PRUEBA: "200", HILOS_IDIOMA: "es", HILOS_FIXTURES: "1", HILOS_CAPTURA: "lider-trabajando", HILOS_VARIANTE: "turno", HILOS_CAPTURA_MS: "200000", HILOS_STATE: path.join(tmp, "estado"), HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), HILOS_AGY: "/nonexistent/agy" },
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
const oyentes = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.method) oyentes.get(m.method)?.(m.params);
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
await cdp("Runtime.enable");
const errores = [];
oyentes.set("Runtime.exceptionThrown", (p) => errores.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
const VISTAS = { celu: [[412, 915], 1, true], pc: [[1600, 1000], 1, false] };
const medida = async ([width, height], escala, mobile) => {
  await cdp("Emulation.setTouchEmulationEnabled", mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
  await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: escala, mobile });
};
const quieto = (si) => cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: si ? "reduce" : "no-preference" }] });
const cargar = async () => {
  const u = await en(() => location.href);
  await en(() => (window.__vieja = true));
  await cdp("Page.navigate", { url: u });
  await hasta("el chat con el logo", () => !window.__vieja && typeof window.__llega === "function" && !!document.querySelector('.compo .lt[data-fase="fuera"] [data-lt-agarra]'));
  await en(() => document.querySelector(".app").classList.remove("pointer-events-none"));
  await espera(1200);
  await en(() => {
    const z = document.querySelector(".conv-zona");
    z.scrollTop = z.scrollHeight;
  });
  await espera(200);
};

// ---------- los cinco avisos, por donde entra lo que sale de la cola ----------
const tarea = (que, estado) => `<task-notification>\n<task-id>${que.length}${estado}</task-id>\n<status>${estado}</status>\n<summary>Background command "${que}" ${estado}</summary>\n</task-notification>`;
const aviso = (filas) => `[Aviso automático de Trama] Terminaron los ${filas.length} workers que lanzaste, 0 con falla:\n${filas.map(([t, id, dicho]) => `- «${t}» (${id}): ${dicho}.`).join("\n")}\nRevisá cada uno con \`pa --hilo <id>\`.`;
// Corridas de los datos inventados: así cada ayudante trae el logo de su modelo.
const uno = `[Aviso automático de Trama] Worker «Revisar los textos» terminó. Id: 20261003-104001-49820. Revisalo.`;
const CINCO = {
  ok: [tarea("Armar la app", "completed")],
  mal: [tarea("Probar en el celu", "failed")],
  ayudante: [uno],
  mensaje: ["Ya podés sumar el botón.", { sid: "11111111-2222-3333-4444-555555555555", nombre: "cobros" }],
  varios: [aviso([["Elegir las fotos", "20261003-101412-48213", "terminó"], ["Traducir al inglés", "20261003-104001-49820", "terminó"], ["Achicar las fotos", "20261003-103905-49650", "falló"]])],
};
const llega = (k) => en((texto, de) => window.__llega(texto, de ?? undefined), ...CINCO[k]);
const estado = () =>
  en(() => {
    const z = document.querySelector(".conv-zona");
    const lugares = [...document.querySelectorAll(".conv > .av-lugar")];
    const anims = document.getAnimations().filter((a) => a.effect?.target?.closest?.(".av-lugar, .av-ficha, .av-gesto, .av-llevo, .lt-reacciona") && a.effect.target.matches(".av-lugar, .av-lugar *, .av-ficha, .av-ficha *, .av-gesto, .av-llevo, .lt-reacciona"));
    const propias = anims.filter((a) => !a.animationName && !a.transitionProperty);
    return {
      lugares: lugares.length,
      fichas: document.querySelectorAll(".av-ficha").length,
      anims: propias.length,
      infinitas: propias.filter((a) => a.effect.getComputedTiming().iterations === Infinity).length,
      propiedades: [...new Set(propias.flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !["offset", "easing", "composite", "computedOffset"].includes(p)))))].sort(),
      falta: Math.round(z.scrollHeight - z.scrollTop - z.clientHeight),
      scroll: Math.round(z.scrollTop),
      esperando: document.querySelectorAll(".av-lugar[data-llega]").length,
      gesto: document.querySelectorAll(".av-gesto").length,
      voz: [...document.querySelectorAll("[data-av-voz] p")].map((p) => p.textContent),
      nuevos: document.querySelector("[data-avisos-nuevos]")?.textContent ?? null,
      visible: lugares.every((l) => getComputedStyle(l).opacity === "1"),
      opacidades: lugares.map((l) => `${getComputedStyle(l).opacity} ${l.getAnimations({ subtree: false }).map((a) => a.animationName ?? a.transitionProperty).join()}`),
    };
  });
const foto = async (nombre) => writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
/** Abre otro chat de la lista y vuelve a éste. */
async function irAOtroChatYVolver(vista) {
  const sid = await en(() => document.querySelector("[data-lider][aria-current]")?.dataset.lider);
  if (!sid) throw new Error(`${vista}: no hay un chat marcado en la lista`);
  await en((sid) => [...document.querySelectorAll("[data-lider]")].find((b) => b.dataset.lider !== sid).click(), sid);
  await hasta("el otro chat", () => !document.querySelector(".conv > .av-lugar"));
  await espera(500);
  await en((sid) => document.querySelector(`[data-lider="${sid}"]`).click(), sid);
  await hasta("la vuelta", () => !!document.querySelector(".conv > .av-lugar"));
  await espera(500);
}
const quietos = (e) => !e.fichas && !e.anims && !e.gesto && !e.esperando && e.visible;

try {
  for (const [vista, medidas] of Object.entries(VISTAS)) {
    await medida(...medidas);
    await cargar();
    let e = await estado();
    ok(quietos(e) && !e.nuevos, `${vista}: al abrir, todo quieto (${JSON.stringify(e)})`);

    await llega("ok");
    await espera(250);
    e = await estado();
    ok(e.lugares === 1 && e.fichas === 1 && e.anims > 3, `${vista}: el aviso que llega vuela al logo (${e.fichas} ficha, ${e.anims} animaciones)`);
    ok(!e.infinitas && e.propiedades.every((p) => p === "transform" || p === "opacity"), `${vista}: sólo ${e.propiedades} y nada infinito`);
    await espera(1500);
    e = await estado();
    ok(quietos(e) && e.falta < 8, `${vista}: termina quieto y abajo (${JSON.stringify(e)})`);
    ok(e.voz.length === 1 && /Terminó: Armar la app/.test(e.voz[0]), `${vista}: el lector de pantalla lo dice una vez («${e.voz[0]}»)`);

    for (const k of ["mal", "ayudante", "mensaje"]) {
      await llega(k);
      await espera(250);
      const durante = await estado();
      await espera(1500);
      e = await estado();
      ok(durante.fichas === 1 && quietos(e) && e.falta < 8, `${vista}, ${k}: vuela y queda (${durante.fichas}; ${JSON.stringify(e)})`);
    }
    await llega("varios");
    await espera(500);
    e = await estado();
    const numero = await en(() => document.querySelector(".av-llevo")?.textContent ?? null);
    ok(e.fichas === 1 && numero === "3", `${vista}: tres juntos, un solo vuelo (${e.fichas} ficha) que dice ${numero}`);
    await espera(1500);
    e = await estado();
    ok(quietos(e) && e.falta < 8 && e.lugares === 5 && e.voz.length === 3, `${vista}: los cinco quedan quietos (${JSON.stringify(e)})`);
    const filas = await en(() => [...document.querySelectorAll(".conv .av-fila")].map((f) => f.querySelector(".av-tx").textContent + (f.querySelector(".av-chapa svg") ? "" : " SIN ÍCONO")));
    ok(filas.length === 7 && !filas.some((f) => /SIN ÍCONO/.test(f)), `${vista}: 7 renglones con ícono y palabra: ${filas.join(" | ")}`);
    const botones = await en(() => [...document.querySelectorAll(".conv .av-botones button")].map((b) => b.textContent));
    ok(botones.filter((b) => b === "Abrir").length === 5 && botones.includes("Relanzar"), `${vista}: conservan sus botones (${botones.join(", ")})`);
    const cortados = await en(() => [...document.querySelectorAll(".conv .av-lugar :is(.av-pal, .av-tit, .sis-aviso-e, button)")].filter((x) => x.getClientRects().length && x.clientWidth > 1 && x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent));
    const alto = await en(() => {
      const l = [...document.querySelectorAll(".conv > .av-lugar")];
      return Math.round(l.at(-1).getBoundingClientRect().bottom - l[0].getBoundingClientRect().top);
    });
    ok(!cortados.length, `${vista}: ningún texto fijo cortado; los cinco ocupan ${alto} px ${cortados.join()}`);
    if (fotos) writeFileSync(path.join(fotos, `${vista}-cinco.png`), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));

    // Desplegar el resultado de una tarea.
    await en(() => document.querySelector(".conv .av-d > summary").click());
    ok(await hasta("el crudo", () => document.querySelector(".conv .av-d pre")?.textContent.includes("task-notification")), `${vista}: al tocar la tarea se ve el resultado entero`);
    await en(() => document.querySelector(".conv .av-d > summary").click());

    // Volver al chat: se va a otro y vuelve; los avisos están, quietos.
    await irAOtroChatYVolver(vista);
    e = await estado();
    ok(e.lugares === 5 && quietos(e) && !e.voz.slice(3).length, `${vista}: al volver al chat no se repite nada (${JSON.stringify(e)})`);

    // Leyendo más arriba: nada se mueve.
    await cargar();
    await en(() => (document.querySelector(".conv-zona").scrollTop -= 300));
    await espera(250);
    const antes = (await estado()).scroll;
    await llega("mal");
    await espera(400);
    e = await estado();
    ok(e.scroll === antes && !e.fichas && !e.anims && e.nuevos === "1 aviso nuevo", `${vista}: leyendo arriba no se mueve (${antes} → ${e.scroll}) y avisa «${e.nuevos}»`);
    await llega("ok");
    await espera(400);
    e = await estado();
    ok(e.scroll === antes && e.nuevos === "2 avisos nuevos", `${vista}: con otro, «${e.nuevos}»`);
    await en(() => document.querySelector("[data-avisos-nuevos]").click());
    await espera(400);
    e = await estado();
    ok(!e.nuevos && e.falta < 8 && quietos(e), `${vista}: al bajar se va la cápsula y están quietos (${JSON.stringify(e)})`);

    // Sin mirar (la ventana de fondo): llegan nueve y no hay desfile; una sola cápsula, dicha una vez.
    await cargar();
    await en(() => ((window.__foco = document.hasFocus.bind(document)), (document.hasFocus = () => false)));
    await en((textos) => textos.forEach((x) => window.__llega(x)), Array.from({ length: 9 }, (_, i) => tarea(`Tarea número ${i + 1}`, "completed")));
    await espera(900);
    e = await estado();
    ok(e.lugares === 9 && quietos(e), `${vista}: sin mirar, los nueve quedan quietos (${e.lugares}, ${e.fichas} fichas, ${e.anims} animaciones)`);
    ok(e.nuevos === "9 avisos nuevos" && e.voz.length === 1 && e.voz[0] === "9 avisos nuevos", `${vista}: una sola cápsula y dicho una vez («${e.nuevos}», ${JSON.stringify(e.voz)})`);
    if (fotos) await foto(`${vista}-sin-ver`);
    await en(() => ((document.hasFocus = window.__foco), window.dispatchEvent(new Event("focus"))));
    await espera(300);
    e = await estado();
    ok(e.nuevos === "9 avisos nuevos" && !e.anims, `${vista}: al volver a mirar sigue la cápsula y nada se mueve («${e.nuevos}»)`);
    await en(() => document.querySelector("[data-avisos-nuevos]").click());
    await espera(500);
    e = await estado();
    const [arriba, altoZona] = await en(() => [Math.round(document.querySelector(".conv > .av-lugar").getBoundingClientRect().top - document.querySelector(".conv-zona").getBoundingClientRect().top), document.querySelector(".conv-zona").clientHeight]);
    ok(!e.nuevos && arriba >= 0 && arriba < altoZona, `${vista}: la cápsula lleva al primero (a ${arriba} px del borde) y se va`);

    // Con otro chat abierto: al volver, lo mismo.
    await cargar();
    await en(() => window.dispatchEvent(new Event("focus")));
    const sid = await en(() => document.querySelector("[data-lider][aria-current]")?.dataset.lider);
    await en((sid) => [...document.querySelectorAll("[data-lider]")].find((b) => b.dataset.lider !== sid).click(), sid);
    await espera(5600);
    await en((textos) => textos.forEach((x) => window.__llega(x)), Array.from({ length: 9 }, (_, i) => tarea(`Paso número ${i + 1}`, "completed")));
    await espera(300);
    await en((sid) => document.querySelector(`[data-lider="${sid}"]`).click(), sid);
    await hasta("la vuelta", () => !!document.querySelector(".conv > .av-lugar"));
    await espera(900);
    e = await estado();
    ok(quietos(e) && e.nuevos === "9 avisos nuevos", `${vista}: al entrar al chat, quietos y una cápsula («${e.nuevos}», ${e.lugares} lugares)`);
    await en(() => document.querySelector(".conv-zona").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    await espera(200);
    e = await estado();
    ok(!e.nuevos, `${vista}: al usar la conversación con ellos a la vista, la cápsula se va`);

    // Movimiento reducido.
    await quieto(true);
    await cargar();
    await llega("varios");
    await espera(700);
    e = await estado();
    ok(quietos(e) && e.lugares === 1 && e.falta < 8 && e.voz.length === 1, `${vista}: con movimiento reducido aparece quieto y se dice (${JSON.stringify(e)})`);
    await quieto(false);

    // Sin logo a la vista (la escena plegada): el renglón aparece quieto en su lugar.
    await cargar();
    await en(() => document.querySelector('[data-lt-plegar][aria-expanded="true"]').click());
    await hasta("la escena plegada", () => !!document.querySelector(".compo .lt[data-plegada]"));
    await espera(600);
    await llega("ok");
    await espera(400);
    e = await estado();
    ok(quietos(e) && e.lugares === 1 && e.falta < 8, `${vista}: con la escena plegada aparece quieto (${JSON.stringify(e)})`);
    await en(() => document.querySelector('[data-lt-plegar][aria-expanded="false"]')?.click());
  }
  if (fotos) {
    // El GIF del celular, sacado de la app: los cinco, uno atrás del otro. El mensaje es de otro chat de la lista (trae su modelo).
    await medida(...VISTAS.celu);
    await cargar();
    const otro = await en(() => [...document.querySelectorAll("[data-lider]:not([aria-current])")].at(-1)?.dataset.lider);
    if (otro) CINCO.mensaje = [CINCO.mensaje[0], { sid: otro, nombre: "cobros" }];
    const dir = carpetaTemporal("trama-avisos-gif-");
    const cuadros = [];
    // Capturas en tiempo real, con la hora de cada una (el screencast no respeta el tamaño emulado).
    let filmando = true;
    const filmar = (async () => {
      while (filmando) {
        const t = Date.now() / 1000;
        const data = (await cdp("Page.captureScreenshot", { format: "png" })).result.data;
        const f = path.join(dir, `${String(cuadros.length).padStart(4, "0")}.png`);
        writeFileSync(f, Buffer.from(data, "base64"));
        cuadros.push({ f, t });
      }
    })();
    await espera(500);
    const salidas = [];
    for (const k of Object.keys(CINCO)) {
      salidas.push(Date.now() / 1000 - cuadros[0].t);
      await llega(k);
      await espera(1700);
    }
    filmando = false;
    await filmar;
    const lista = cuadros.map((c, i) => `file '${c.f}'\nduration ${Math.max(0.02, (cuadros[i + 1]?.t ?? c.t + 1.5) - c.t).toFixed(3)}`).join("\n");
    writeFileSync(path.join(dir, "lista.txt"), `${lista}\nfile '${cuadros.at(-1).f}'\n`);
    const gif = path.join(fotos, "celu-cinco-llegan.gif");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "lista.txt"), "-vf", "fps=20,split[a][b];[a]palettegen[p];[b][p]paletteuse", gif]);
    console.log(`GIF: ${gif} (${cuadros.length} cuadros)`);
    // Una tira con los cuadros del primer vuelo y del grupo, para mirarlos uno por uno.
    for (const [que, desde] of [["vuelo", salidas[0]], ["mensaje", salidas[3]], ["grupo", salidas[4]]])
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", desde.toFixed(2), "-t", "1.45", "-i", gif, "-vf", "fps=8.4,crop=412:520:0:300,scale=300:-1,tile=4x3", "-frames:v", "1", path.join(fotos, `tira-${que}.png`)]);
  }
  ok(!errores.length, `sin errores en la página ${errores.slice(0, 2).join(" | ")}`);
} catch (e) {
  console.log(`FALLA ${e.message}`);
  fallas++;
} finally {
  ws.close();
  await cerrarElectron(app);
}
process.exit(fallas ? 1 : 0);
