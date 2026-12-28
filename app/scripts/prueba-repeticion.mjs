#!/usr/bin/env node
// Prueba de ventana de la repetición de un turno (src/hilo/Repeticion.tsx) con `claude-falso.mjs` («escena repetición»), por CDP y
// sin ventana: el botón está en la despedida y en el hilo ya junto y nunca arranca solo; los momentos son los del turno; todo lo que
// avanza solo dura menos de 12 s; se pausa, se adelanta y se cierra con el dedo y con el teclado; con movimiento reducido son
// cuadros fijos; el chat y la caja no se mueven. PC y celular (412 px), en español y en inglés.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-repeticion.mjs
//   FOTOS=<carpeta>: además deja las capturas de cada momento y el GIF del celular.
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

async function abrirApp({ idioma = "es", tam = "1514 842", escala = "1.25", escenaMs = 900, lentoMs = 12000, carpeta = null, env = {} } = {}) {
  // Con `carpeta`, es la misma Trama abierta otra vez: mismo HOME, estado y perfil.
  const tmp = carpeta ?? realpathSync(carpetaTemporal("trama-conectado-"));
  const casa = path.join(tmp, "casa");
  mkdirSync(casa, { recursive: true });
  mkdirSync(path.join(tmp, "pa"), { recursive: true });
  mkdirSync(path.join(tmp, "proy", "demo-tienda"), { recursive: true });
  const registry = path.join(tmp, "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "demo-tienda", path: path.join(tmp, "proy", "demo-tienda"), desc: "Tienda demo" }] }));
  const settings = path.join(tmp, "settings.json");
  writeFileSync(settings, JSON.stringify({ autoCompactWindow: 200_000 }));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const base = { ...process.env };
  for (const k of ["ELECTRON_RUN_AS_NODE", "HILOS_MOTOR", "TRAMA_UNIDAD", "CLAUDE_CONFIG_DIR", "PA_STATE", "PROYECTOS_REGISTRY", "TABLERO_DIR", "TABLERO_VISTA"]) delete base[k];

  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: {
      ...base,
      HOME: casa,
      XDG_CONFIG_HOME: path.join(casa, ".config"),
      XDG_DATA_HOME: path.join(casa, ".local/share"),
      XDG_CACHE_HOME: path.join(casa, ".cache"),
      XDG_STATE_HOME: path.join(casa, ".local/state"),
      CLAUDE_CONFIG_DIR: path.join(casa, ".claude"),
      HILOS_PRUEBA: "240",
      HILOS_FIXTURES: "0",
      HILOS_IDIOMA: idioma,
      HILOS_TAM: tam,
      HILOS_ESCALA: escala,
      HILOS_STATE: path.join(tmp, "estado"),
      HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
      HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
      PA_STATE: path.join(tmp, "pa"),
      PROYECTOS_REGISTRY: registry,
      HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
      HILOS_CLAUDE_SETTINGS: settings,
      HILOS_AGY: "/nonexistent/agy",
      HILOS_TABLERO: "/bin/false",
      TRAMA_FALSO_TRANSCRIPT: "1",
      TRAMA_FALSO_ESCENA_MS: String(escenaMs),
      TRAMA_FALSO_LENTO_MS: String(lentoMs),
      ...env,
    },
    stdio: process.env.VERBOSO ? "inherit" : "ignore",
  });

  let url = null;
  for (let i = 0; i < 300 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      url = ts.find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) {
    await cerrarElectron(app);
    throw new Error("la app no abrió");
  }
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
    for (let i = 0; i < 400; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(50);
    }
    throw new Error(`no llegó: ${que} · ${await en(() => (document.querySelector(".rep")?.outerHTML ?? document.querySelector(".compo .lt")?.outerHTML ?? "").slice(0, 600))}`);
  };
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });

  const medida = async ([width, height], scale, mobile) => {
    await cdp("Emulation.setTouchEmulationEnabled", mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile });
  };
  const quieto = (si) => cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: si ? "reduce" : "no-preference" }] });
  const foto = async (nombre) => {
    const data = (await cdp("Page.captureScreenshot", { format: "png" })).result.data;
    if (fotos) writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(data, "base64"));
    return data;
  };
  const tecla = async (key, modifiers = 0) => {
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key, modifiers });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, modifiers });
  };
  const nuevoChat = async () => {
    await tecla("n", 2);
    await hasta("caja nueva", () => document.querySelector(".caja-zona textarea:not([readonly])"));
  };
  const mandar = async (texto) => {
    await en((txt) => {
      const ta = document.querySelector(".caja-zona textarea");
      ta.focus();
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      set.call(ta, txt);
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }, texto);
    await espera(80);
    await en(() => {
      const b = document.querySelector('.caja-zona button.prim:not(:disabled)');
      if (b) b.click();
    });
  };
  // Esperar que la app arranque y cierre bienvenida si la hay.
  await hasta("app lista", () => document.querySelector(".app"));
  await en(() => localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} })));
  await espera(500);
  await en(() => {
    const salt = [...document.querySelectorAll("button")].find((b) => /saltar|omitir|skip|empezar|cerrar/i.test(b.textContent ?? ""));
    if (document.querySelector(".bv")) salt?.click();
  });

  return { cdp, en, hasta, medida, quieto, foto, tecla, nuevoChat, mandar, tmp, cerrar: async () => (ws.close(), await cerrarElectron(app)) };
}

/** Lo que se ve de la repetición ahora. */
const leer = () => {
  const d = document.querySelector(".rep");
  if (!d) return null;
  const e = d.querySelector(".rep-escena");
  const textos = [...d.querySelectorAll("p, li, small, figcaption, .rep-donde, .rep-cual span, .rep-nombre-tramo, .rep-cifra span")].filter((x) => !x.closest(".rep-vuela") && !x.classList.contains("rep-oculto"));
  const narra = d.querySelector(".rep-narra");
  const logo = d.querySelector(".rep-logo .lt-logo");
  const cuenta = (s) => e.querySelectorAll(s).length;
  return {
    donde: `${d.dataset.donde}`,
    tipo: e.dataset.tipo,
    texto: `${e.innerText} ${narra.innerText}`.replace(/\s+/g, " ").trim(),
    botones: [...d.querySelectorAll(".rep-pie button")].map((b) => b.getAttribute("aria-label")),
    medidas: [...d.querySelectorAll("button")].map((b) => Math.min(b.offsetWidth, b.offsetHeight)),
    nombres: [...d.querySelectorAll(".rep-nombre-tramo")].map((x) => x.textContent),
    logo: logo ? { mov: d.querySelector(".rep-gesto").className.match(/gm-(\w+)/)?.[1] ?? "quieto", rayos: logo.hasAttribute("data-rayos"), cara: d.querySelector(".rep-logo .lt-cara")?.dataset.cara ?? null } : null,
    marca: d.querySelector(".rep-marca")?.dataset.estado ?? null,
    papeles: cuenta("li.rep-papel"),
    imagenes: [...e.querySelectorAll("img")].filter((i) => i.complete && i.naturalWidth > 0).length,
    lineas: [...e.querySelectorAll(".rep-lineas")].map((x) => x.textContent),
    tildes: cuenta(".rep-tildes i"),
    grande: e.querySelector(".rep-grande")?.hasAttribute("data-mal") ?? null,
    cortados: textos.filter((x) => x.clientWidth && (x.scrollWidth > x.clientWidth + 1 || getComputedStyle(x).textOverflow === "ellipsis")).map((x) => x.textContent),
    // Por el lugar de cada parte (`offsetTop` no cuenta los vuelos, que son `transform`).
    afuera: e.lastElementChild.offsetTop + e.lastElementChild.offsetHeight - e.firstElementChild.offsetTop - e.clientHeight,
    alto: Math.round(d.getBoundingClientRect().height),
    dentro: d.getBoundingClientRect().left >= 0 && d.getBoundingClientRect().right <= innerWidth && d.getBoundingClientRect().bottom <= innerHeight,
    foco: d.contains(document.activeElement),
  };
};
const chat = () => {
  const r = (s) => {
    const x = document.querySelector(s)?.getBoundingClientRect();
    return x ? [x.left, x.top, x.width, x.height].map(Math.round).join() : null;
  };
  return { caja: r(".compo > .caja"), panel: r(".compo > .lt-panel"), arriba: document.querySelector(".conv-zona")?.scrollTop };
};
const tocar = (sel, texto) =>
  [...document.querySelectorAll(sel)].find((b) => !texto || (b.getAttribute("aria-label") ?? b.textContent).includes(texto))?.click() ?? null;

async function vista({ idioma, celu }) {
  const tag = `${celu ? "celu" : "pc"}-${idioma}`;
  const [boton, otra, pausar, seguir, siguiente] = idioma === "es" ? ["Ver cómo lo hizo", "Otra vez", "Pausar", "Seguir", "Siguiente"] : ["See how it did it", "Again", "Pause", "Resume", "Next"];
  const a = await abrirApp({ idioma, tam: celu ? "412 915" : "1514 842", escala: "1" });
  try {
    await a.medida(celu ? [412, 915] : [1514, 842], 1, celu);
    await espera(300);
    await a.nuevoChat();
    await a.mandar("hola");
    await a.hasta("chat creado", () => document.body.innerText.includes("eco: hola"));
    await espera(400);
    ok((await a.en(() => document.querySelectorAll(".rep-boton").length)) === 0, `${tag}: un turno sin pasos no ofrece repetición`);
    await a.mandar("escena repetición");
    await a.hasta("la despedida", () => document.querySelector(".compo .lt[data-estado='termino'] .rep-boton"));
    await espera(1500);
    const hay = await a.en(() => ({ despedida: document.querySelector(".compo .lt .rep-boton")?.textContent, hilo: document.querySelectorAll(".conv .hp .rep-boton").length, abierta: !!document.querySelector(".rep"), panel: document.querySelector(".compo .lt-post")?.getBoundingClientRect().height ?? 0 }));
    ok(hay.despedida === boton && hay.hilo === 1, `${tag}: el botón está en la despedida («${hay.despedida}») y en el hilo junto (${hay.hilo})`);
    ok(!hay.abierta, `${tag}: no arranca sola`);
    ok(!celu || hay.panel <= 112.5, `${tag}: la despedida con el botón mide ${Math.round(hay.panel)} px`);
    await a.foto(`despedida-${tag}`);

    // De corrido: se mide cuánto tarda en llegar a «cómo quedó».
    const antes = await a.en(chat);
    const t0 = Date.now();
    await a.en(tocar, ".compo .lt .rep-boton");
    const momentos = [];
    let ultimo = "";
    while (Date.now() - t0 < 16_000) {
      const v = await a.en(leer);
      if (v && v.donde !== ultimo) {
        ultimo = v.donde;
        // La captura, con la entrada ya asentada.
        await espera(v.tipo === "comparo" ? 100 : 500);
        momentos.push((await a.en(leer)) ?? v);
        await a.foto(`${tag}-${momentos.length}-${v.tipo}`);
      }
      if (v?.tipo === "quedo") break;
      await espera(60);
    }
    const tardo = Date.now() - t0;
    for (const m of momentos) console.log(`      ${m.donde} · ${m.tipo} · ${m.texto}`);
    const tipos = momentos.map((m) => m.tipo).join();
    ok(tipos === "leyo,miro,busco,cambio,probo,miro,comparo,quedo", `${tag}: los momentos del turno, en orden: ${tipos}`);
    ok(tardo < 12_000, `${tag}: llega a cómo quedó en ${(tardo / 1000).toFixed(1)} s`);
    const de = (t) => momentos.find((m) => m.tipo === t)?.texto ?? "";
    ok(de("leyo").includes("7") && de("cambio").includes("2") && de("probo").includes("12"), `${tag}: 7 archivos leídos, 2 cambiados y 12 pruebas`);
    ok(momentos.every((m) => !m.cortados.length), `${tag}: ningún texto cortado ${JSON.stringify(momentos.flatMap((m) => m.cortados))}`);
    ok(momentos.every((m) => m.dentro && m.afuera <= 1), `${tag}: entra entera, sin desplazar (${momentos.map((m) => m.afuera)})`);
    ok(new Set(momentos.map((m) => m.alto)).size === 1, `${tag}: la tarjeta no cambia de alto (${momentos[0]?.alto} px)`);
    ok(momentos.every((m) => m.foco), `${tag}: el foco queda adentro`);
    const durante = await a.en(chat);
    ok(JSON.stringify(durante) === JSON.stringify(antes), `${tag}: el chat y la caja no se movieron ${JSON.stringify(antes)} ${JSON.stringify(durante)}`);
    const uno = (t) => momentos.find((m) => m.tipo === t);
    ok(momentos.slice(0, -1).every((m) => m.logo?.rayos) && momentos.map((m) => m.logo?.mov ?? m.marca).join() === "lee,lee,busca,escribe,corre,lee,lee,bien", `${tag}: el logo del modelo del turno hace cada gesto y termina en tilde (${momentos.map((m) => m.logo?.mov ?? m.marca)})`);
    ok(uno("leyo").papeles === 7 && uno("miro").imagenes === 1, `${tag}: un papel por archivo y la imagen de verdad (${uno("leyo").papeles}, ${uno("miro").imagenes})`);
    ok(uno("cambio").lineas.join() === "+1−1,+1−1" && uno("probo").tildes === 12, `${tag}: líneas puestas y sacadas, y una tilde por prueba (${uno("cambio").lineas}, ${uno("probo").tildes})`);
    ok(uno("quedo").imagenes === 1 && !momentos[0].nombres.length, `${tag}: cómo quedó lleva la imagen; con ${momentos.length} momentos la barra no lleva nombres`);
    ok(momentos.every((m) => m.medidas.every((x) => x >= 44)), `${tag}: controles y cruz de 44 px (${momentos[0].medidas})`);
    const fin = await a.en(leer);
    ok(fin.botones.includes(otra), `${tag}: al final se puede ver otra vez (${fin.botones})`);

    // Con el dedo: otra vez, pausar, adelantar tocando el cuadro, volver y cerrar.
    await a.en(tocar, ".rep-pie button", otra);
    await a.en(tocar, ".rep-pie button", pausar);
    const quieta = await a.en(leer);
    await espera(3000);
    ok((await a.en(leer)).donde === quieta.donde, `${tag}: en pausa no avanza (${quieta.donde})`);
    await a.en(tocar, ".rep-escena");
    const sig = await a.en(leer);
    ok(sig.donde !== quieta.donde && sig.botones.includes(seguir) && (sig.logo?.mov ?? "quieto") === "quieto", `${tag}: un toque en el cuadro adelanta y sigue en pausa (${sig.donde})`);
    await a.en(tocar, ".rep-pie button", siguiente);
    await a.en(tocar, ".rep-pie button", seguir);
    await a.en(tocar, ".rep-cab button");
    ok((await a.en(leer)) === null, `${tag}: la cruz cierra`);

    // Con el teclado, desde el botón del hilo.
    await a.en(() => document.querySelector(".conv .hp .rep-boton").focus());
    await a.en(tocar, ".conv .hp .rep-boton");
    await a.hasta("abierta", () => document.querySelector(".rep"));
    await a.tecla("ArrowRight");
    await a.tecla("ArrowRight");
    await a.tecla("ArrowLeft");
    const k = await a.en(leer);
    ok(k.donde === "2", `${tag}: las flechas adelantan y vuelven (${k.donde})`);
    for (let i = 0; i < 8; i++) await a.tecla("Tab");
    ok((await a.en(leer)).foco, `${tag}: Tab no se sale`);
    await a.tecla("Escape");
    ok((await a.en(leer)) === null && (await a.en(() => document.activeElement?.classList.contains("rep-boton"))), `${tag}: Esc cierra y el foco vuelve al botón`);

    // Tocar afuera cierra.
    await a.en(tocar, ".conv .hp .rep-boton");
    await a.en(tocar, ".rep-velo");
    ok((await a.en(leer)) === null, `${tag}: tocar afuera cierra`);

    // Movimiento reducido: cuadros fijos con «Siguiente».
    await a.quieto(true);
    await espera(200);
    await a.en(tocar, ".conv .hp .rep-boton");
    const r0 = await a.en(leer);
    await espera(3000);
    const r1 = await a.en(leer);
    const anims = await a.en(() => document.getAnimations().filter((x) => x.effect?.target?.closest(".rep-velo") && x.playState === "running").length);
    ok(r1.donde === r0.donde && anims === 0 && r0.botones.includes(siguiente) && !r0.botones.includes(pausar), `${tag}: quieto no avanza ni anima (${r0.botones}, ${anims} animaciones)`);
    for (let i = 0; i < 6; i++) await a.en(tocar, ".rep-pie button", siguiente);
    const lado = await a.en(() => document.querySelectorAll(".rep-lado img").length);
    await a.foto(`${tag}-quieto-comparo`);
    ok(lado === 2, `${tag}: quieto, el antes y el ahora van lado a lado`);
    await a.tecla("Escape");
    await a.quieto(false);
    await espera(300); // que la app se entere: si no, el GIF sale quieto en el primer cuadro

    // El GIF del celular, de la app compilada.
    if (fotos && celu && idioma === "es") {
      const cuadros = path.join(a.tmp, "cuadros");
      mkdirSync(cuadros, { recursive: true });
      await a.en(tocar, ".compo .lt .rep-boton");
      const t = Date.now();
      let i = 0;
      while (Date.now() - t < 11_500) {
        const data = await a.foto("cuadro");
        const n = Math.max(i + 1, Math.round((Date.now() - t) / 100));
        while (i < n) writeFileSync(path.join(cuadros, `${String(++i).padStart(4, "0")}.png`), Buffer.from(data, "base64"));
      }
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "10", "-i", path.join(cuadros, "%04d.png"), "-vf", "split[a][b];[a]palettegen[p];[b][p]paletteuse", path.join(fotos, "celu-repeticion.gif")]);
      console.log(`GIF: ${path.join(fotos, "celu-repeticion.gif")} (${i} cuadros)`);
    }
  } finally {
    await a.cerrar();
  }
}

/** El turno corto (la barra con nombres, como el boceto) y el que falló (muchos archivos y muchas pruebas). */
async function cortos({ ancho, alto, celu }) {
  const tag = `${celu ? "celu" : "pc"}${ancho}`;
  const a = await abrirApp({ tam: `${ancho} ${alto}`, escala: "1" });
  try {
    await a.medida([ancho, alto], 1, celu);
    await espera(300);
    for (const [pedido, nombre] of [["repaso corto", "corto"], ["repaso fallado", "fallado"]]) {
      await a.nuevoChat();
      await a.mandar(pedido);
      await a.hasta("la despedida", () => document.querySelector(".compo .lt[data-estado='termino'] .rep-boton"));
      await espera(800);
      await a.en(tocar, ".compo .lt .rep-boton");
      const momentos = [];
      let ultimo = "";
      const t0 = Date.now();
      while (Date.now() - t0 < 16_000) {
        const v = await a.en(leer);
        if (v && v.donde !== ultimo) {
          ultimo = v.donde;
          await espera(1100);
          momentos.push((await a.en(leer)) ?? v);
          await a.foto(`${tag}-${nombre}-${momentos.length}-${v.tipo}`);
        }
        if (v?.tipo === "quedo") break;
        await espera(60);
      }
      for (const m of momentos) console.log(`      ${m.donde} · ${m.tipo} · ${m.texto}`);
      ok(momentos.every((m) => !m.cortados.length && m.dentro && m.afuera <= 1), `${tag} ${nombre}: nada cortado ni afuera ${JSON.stringify(momentos.flatMap((m) => m.cortados))} (${momentos.map((m) => m.afuera)})`);
      const uno = (t) => momentos.find((m) => m.tipo === t);
      if (nombre === "corto") {
        ok(momentos[0].nombres.join() === "Leyó,Cambió,Probó,Quedó", `${tag}: la barra lleva los nombres (${momentos[0].nombres})`);
        ok(uno("cambio").lineas.join() === "+12−3,+1−1", `${tag}: ${uno("cambio").lineas}`);
      } else {
        ok(uno("leyo").papeles === 9 && uno("leyo").texto.includes("y 6 más"), `${tag}: con muchos archivos, 8 y «y 6 más» (${uno("leyo").papeles})`);
        ok(uno("probo").grande === true && uno("probo").texto.includes("2 pruebas mal") && uno("quedo").marca === "mal", `${tag}: lo que falló se ve con cruz y palabra (${uno("quedo").marca})`);
      }
      await a.tecla("Escape");
      await espera(200);
    }
  } finally {
    await a.cerrar();
  }
}

for (const celu of [false, true]) for (const idioma of ["es", "en"]) await vista({ idioma, celu });
await cortos({ ancho: 1514, alto: 842, celu: false });
await cortos({ ancho: 412, alto: 915, celu: true });
await cortos({ ancho: 360, alto: 740, celu: true });
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
