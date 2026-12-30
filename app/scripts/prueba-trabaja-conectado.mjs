#!/usr/bin/env node
// Prueba de punta a punta de la escena conectada al chat real (src/hilo/Lider.tsx, vivo.ts, trabajando.ts, LogoTrabaja.tsx) con
// `claude-falso.mjs`, por CDP y sin ventana (scripts/electron-aislado.mjs). Recorre un turno real (pensando, leyendo, escribiendo,
// corriendo, delegando y terminando), los cuatro momentos del boceto A (trabajando, sigue solo, listo y necesita respuesta) en
// español e inglés, en PC (1892×1052 a escala 1,25) y en celular (412 px, alto ≤ 112 px), persistencia al reabrir, charla corta sin
// trabajo, entrar a un chat ya trabajando sin volar desde la caja, scroll quieto y sin animaciones sin foco ni con movimiento reducido.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-trabaja-conectado.mjs
//   FOTOS=<carpeta>: dónde dejar las capturas y el GIF (default ~/.local/state/trama/capturas-trabaja/conectado del HOME, que la
//   guardia cambia por uno de prueba: para quedárselas, pasar la carpeta).
import { desplegarCarpetas } from "./desplegar-carpetas.mjs";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : path.join(os.homedir(), ".local/state/trama/capturas-trabaja/conectado");
mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** El chat queda dentro de un proyecto plegado de la barra: se despliega hasta poder tocarlo. */
// El chat queda dentro de un proyecto plegado (se llama como la carpeta de quien corre la prueba): se despliegan todos y se busca.
const abrirDeLaBarra = async (a, titulo) => {
  const tope = Date.now() + 15_000;
  const tocar = (t) => {
    const elegir = [...document.querySelectorAll("button, [role='menuitem'], [role='button']")].find((x) => x.textContent?.toLowerCase().includes(t));
    elegir?.click();
    return !!elegir;
  };
  while (Date.now() < tope) {
    if (await a.en(tocar, titulo)) return;
    await desplegarCarpetas(a.en);
    if (await a.en(tocar, titulo)) return;
    await espera(200);
  }
  await a.hasta(`«${titulo}» en la barra`, tocar, titulo);
};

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
    await foto("falla").catch(() => {});
    throw new Error(`no llegó: ${que} · ${await en(() => JSON.stringify({ lt: document.querySelector(".compo .lt")?.outerHTML.slice(0, 600), msgs: document.querySelector(".conv")?.innerText.slice(-600), ls: Object.keys(localStorage) }))}`);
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
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(data, "base64"));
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
  const medir = () =>
    en(() => {
      const r1 = (x) => Math.round(x * 10) / 10;
      const c = document.querySelector(".compo > .caja")?.getBoundingClientRect();
      const p = document.querySelector(".compo > .lt-panel")?.getBoundingClientRect();
      const z = document.querySelector(".conv-zona");
      const lt = document.querySelector(".compo .lt");
      return {
        estado: lt?.dataset.estado ?? null,
        fase: lt?.dataset.fase ?? null,
        plegada: lt?.hasAttribute("data-plegada") ?? false,
        escena: p ? r1(p.height) : 0,
        caja: c ? [c.left, c.top, c.width, c.height].map(r1).join() : null,
        alFondo: z ? z.scrollHeight - z.scrollTop - z.clientHeight < 12 : true,
        enChat: document.querySelectorAll(".conv [class^='lt']").length,
        titulo: document.querySelector(".lt-post-tit, .lt-t")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
        sub: document.querySelector(".lt-post-sub")?.textContent?.trim() ?? "",
        hechos: [...document.querySelectorAll(".lt-hechos li")].map((x) => x.textContent.trim()),
        preg: document.querySelector(".lt-dec-preg")?.textContent?.trim() ?? "",
        ops: document.querySelectorAll(".lt-dec-op").length,
        medallon: !!document.querySelector(".lt-medallon"),
        cortado: [...document.querySelectorAll(".lt-post-tit")].some((x) => x.scrollWidth > x.clientWidth + 1),
        logoOp: document.querySelector(".caja .mm-logo") ? getComputedStyle(document.querySelector(".caja .mm-logo")).opacity : null,
      };
    });

  // Esperar que la app arranque y cierre bienvenida si la hay.
  await hasta("app lista", () => document.querySelector(".app"));
  await en(() => localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} })));
  await espera(500);
  await en(() => {
    const salt = [...document.querySelectorAll("button")].find((b) => /saltar|omitir|skip|empezar|cerrar/i.test(b.textContent ?? ""));
    if (document.querySelector(".bv")) salt?.click();
  });

  return { cdp, en, hasta, medida, quieto, foto, tecla, nuevoChat, mandar, medir, tmp, cerrar: async () => (ws.close(), await cerrarElectron(app)) };
}

async function correrVista({ idioma, celu, grabarGif = false }) {
  const tag = `${celu ? "celu" : "pc"}-${idioma}`;
  let a = await abrirApp({ idioma, tam: celu ? "412 915" : "1514 842", escala: celu ? "2" : "1.25", escenaMs: 1800 });
  const framesDir = grabarGif ? path.join(a.tmp, "gif-frames") : null;
  if (framesDir) mkdirSync(framesDir, { recursive: true });
  let frameN = 0;
  let grabando = false;
  const capturarFrame = async () => {
    if (!framesDir || !grabando) return;
    const data = (await a.cdp("Page.captureScreenshot", { format: "png" })).result.data;
    writeFileSync(path.join(framesDir, `f-${String(++frameN).padStart(4, "0")}.png`), Buffer.from(data, "base64"));
  };
  try {
    await a.medida(celu ? [412, 915] : [1514, 842], celu ? 2 : 1.25, celu);
    await espera(300);

    // 1. Charla corta sin herramientas ni workers: NO sale «Listo, ya está todo».
    await a.nuevoChat();
    await a.mandar("hola");
    await a.hasta("eco hola", () => document.body.innerText.includes("eco: hola"));
    await espera(600);
    const corta = await a.medir();
    ok(corta.estado === null, `${tag}: charla corta sin herramientas no muestra el panel (${corta.estado})`);

    // 2. Turno completo real con claude-falso: pensando -> leyendo -> escribiendo -> corriendo -> delegando -> termino (Listo, ya está todo).
    await a.nuevoChat();
    await a.mandar("hola");
    await a.hasta("chat creado", () => document.body.innerText.includes("eco: hola"));
    await espera(300);
    const cajaInicial = (await a.medir()).caja;
    const vistos = new Set();
    const altosTrabajando = new Set();
    const cajas = new Set([cajaInicial]);
    let alFondoSiempre = true;
    const fotosEstados = new Set();
    // La captura sale con el estado ya asentado (ni a mitad de vuelo ni con el título anterior yéndose).
    let estadoDesde = { estado: null, t: 0 };

    grabando = grabarGif;
    await a.mandar("escena completa");

    // Observar cada estado real mientras corre el turno.
    const t0 = Date.now();
    while (Date.now() - t0 < 40_000) {
      const m = await a.medir();
      if (m.caja) cajas.add(m.caja);
      // Un pedido por CDP puede caer entre que entra un mensaje y el cuadro que lo acomoda: eso nadie lo ve. Vale lo que quedó dibujado.
      if (!m.alFondo) {
        const falta = await a.en(() => new Promise((r) => requestAnimationFrame(() => setTimeout(() => {
          const z = document.querySelector(".conv-zona");
          r(z ? Math.round(z.scrollHeight - z.scrollTop - z.clientHeight) : 0);
        }))));
        console.log(`      ${tag}, ${m.estado}: sin seguir el final entre dos cuadros; dibujado, faltan ${falta} px`);
        if (falta >= 12) alFondoSiempre = false;
      }
      if (m.estado) {
        vistos.add(m.estado);
        if (m.estado !== estadoDesde.estado) estadoDesde = { estado: m.estado, t: Date.now() };
        if (m.estado !== "termino" && m.estado !== "sigue" && m.estado !== "esperando" && m.escena > 0) {
          altosTrabajando.add(m.escena);
        }
        if (!fotosEstados.has(m.estado) && (m.estado === "termino" ? m.medallon : m.escena > 40 && Date.now() - estadoDesde.t >= 700)) {
          fotosEstados.add(m.estado);
          if (m.estado === "termino") await espera(700);
          await a.foto(`${tag}-${m.estado === "termino" ? "listo" : m.estado}`);
        }
      }
      if (grabando) await capturarFrame();
      if (m.estado === "termino" && m.medallon) break;
      await espera(110);
    }
    if (grabando) {
      for (let k = 0; k < 5; k++) {
        await espera(160);
        await capturarFrame();
      }
      grabando = false;
    }

    const esperados = ["pensando", "leyendo", "escribiendo", "corriendo", "delegando", "termino"];
    ok(esperados.every((e) => vistos.has(e)), `${tag}: pasó por todas las escenas (${[...vistos].join(" → ")})`);
    const fin = await a.medir();
    ok(fin.enChat === 0, `${tag}: la escena nunca va adentro de la conversación`);
    ok(cajas.size === 1, `${tag}: la caja no se movió ni un píxel (${[...cajas].join(" | ")})`);
    ok(alFondoSiempre, `${tag}: el chat pegado al final siguió al final`);
    const esperadoListo = idioma === "es" ? "Listo, ya está todo" : "All done";
    ok(fin.estado === "termino" && fin.medallon && fin.titulo === esperadoListo && !fin.cortado, `${tag}: terminó con tilde y «${fin.titulo}»`);
    ok(fin.hechos.length === (celu ? 2 : 3), `${tag}: muestra ${fin.hechos.length} hechos de la lista (${fin.hechos.join(" / ")})`);
    ok(fin.logoOp === "1", `${tag}: el logo volvió a la caja`);
    const tope = celu ? 112 : 170;
    ok(fin.escena <= tope && [...altosTrabajando].every((h) => h <= tope), `${tag}: alto <= ${tope} px (trabajando: ${[...altosTrabajando].join(",")}, listo: ${fin.escena})`);

    // Plegar «Listo, ya está todo» a un renglón y volver a abrir.
    await a.en(() => document.querySelector("[data-lt-plegar]")?.click());
    await a.hasta("listo plegado", () => document.querySelector('.lt[data-estado="termino"][data-plegada]'));
    await espera(250);
    const pleg = await a.medir();
    ok(pleg.escena <= 46, `${tag}: «Listo, ya está todo» se pliega a un renglón (${pleg.escena} px)`);
    if (!celu && idioma === "es") await a.foto(`${tag}-listo-plegado`);
    await a.en(() => document.querySelector("[data-lt-plegar]")?.click());
    await a.hasta("listo desplegado", () => document.querySelector('.lt[data-estado="termino"] .lt-medallon'));

    // 3. Persistencia al reabrir el chat (recarga de la ventana).
    if (idioma === "es") {
      await a.cdp("Page.reload");
      await espera(800);
      // El chat queda dentro de un proyecto plegado de la barra: se despliegan hasta encontrarlo.
      await abrirDeLaBarra(a, "escena completa");
      await a.hasta("listo tras recargar", () => document.querySelector('.lt[data-estado="termino"] .lt-medallon'));
      await espera(300);
      const tras = await a.medir();
      const sinMorph = await a.en(() => !document.querySelector(".lt-emb[data-morph]"));
      ok(tras.estado === "termino" && tras.hechos.length === (celu ? 2 : 3) && sinMorph, `${tag}: al reabrir queda fijo «Listo, ya está todo» sin repetir morph`);
    }

    // Y cerrando Trama entera: se vuelve a abrir con el mismo estado, sin proceso del líder vivo.
    if (idioma === "es") {
      const carpeta = a.tmp;
      await a.cerrar();
      a = await abrirApp({ idioma, tam: celu ? "412 915" : "1514 842", escala: celu ? "2" : "1.25", escenaMs: 850, carpeta });
      await a.medida(celu ? [412, 915] : [1514, 842], celu ? 2 : 1.25, celu);
      await abrirDeLaBarra(a, "escena completa");
      await a.hasta("listo tras reiniciar Trama", () => document.querySelector('.lt[data-estado="termino"] .lt-medallon'));
      await espera(300);
      const tras = await a.medir();
      ok(tras.titulo === esperadoListo && tras.hechos.length === (celu ? 2 : 3), `${tag}: al cerrar y reabrir Trama sigue «${tras.titulo}» con ${tras.hechos.length} hechos`);
      await a.foto(`${tag}-listo-reabierto`);
    }

    // 4. Momento 2: Contestó pero sigue solo (tarea de fondo).
    await a.nuevoChat();
    await a.mandar("dejá de fondo");
    await a.hasta("sigue solo", () => document.querySelector('.lt[data-estado="sigue"] .lt-post-tit'));
    await espera(350);
    const sig = await a.medir();
    const esperadoSigue = idioma === "es" ? "Falta 1, sigo solo" : "1 left, on my own";
    ok(sig.titulo === esperadoSigue && !sig.cortado && sig.escena <= tope, `${tag}: sigue solo «${sig.titulo}» (${sig.escena} px, sub: «${sig.sub}»)`);
    await a.foto(`${tag}-sigue`);

    // 5. Momento 4: Terminó y necesita tu respuesta (pregunta en texto, sin botones inventados).
    await a.nuevoChat();
    await a.mandar("preguntá al final");
    await a.hasta("necesita respuesta", () => document.querySelector('.lt[data-estado="esperando"] .lt-post-tit'));
    await espera(350);
    const nec = await a.medir();
    const esperadoNec = idioma === "es" ? "Necesita tu respuesta" : "Needs your reply";
    ok(nec.titulo === esperadoNec && !nec.cortado && /publico/i.test(nec.preg) && nec.ops === 0 && nec.escena <= tope, `${tag}: necesita respuesta «${nec.titulo}» (${nec.ops} botones, ${nec.escena} px)`);
    await a.foto(`${tag}-necesita`);

    // 6. Entrar a un chat ya trabajando (sin volar desde la caja) + sin foco quieto + reducir movimiento.
    if (!celu && idioma === "es") {
      await a.nuevoChat();
      await a.mandar("turno lento");
      await a.hasta("trabajando lento", () => document.querySelector('.lt[data-fase="fuera"]'));
      const sidLento = await a.en(() => document.querySelector('.cal-abrir[aria-current="true"]')?.dataset.lider ?? null);
      // Abrir otro chat y volver mientras sigue trabajando.
      await a.nuevoChat();
      await espera(350);
      if (sidLento) {
        let volo = false;
        await a.en((sid) => {
          window.__volo = false;
          const mo = new MutationObserver(() => {
            if (document.querySelector(".lt-viaja")) window.__volo = true;
          });
          mo.observe(document.body, { childList: true, subtree: true });
          window.__pararMo = () => mo.disconnect();
          document.querySelector(`.cal-abrir[data-lider="${sid}"]`)?.click();
        }, sidLento);
        await a.hasta("vuelta a trabajando", () => document.querySelector('.lt[data-fase="fuera"]'));
        await espera(250);
        volo = await a.en(() => (window.__pararMo?.(), window.__volo));
        ok(!volo, `${tag}: entrar a un chat que ya trabaja muestra la escena de una, sin volar desde la caja`);
      }

      // Con foco la luz recorre la palabra (animación web, id `lt-luz`); más abajo, sin foco, no queda ninguna.
      const luces = await a.en(() => {
        window.dispatchEvent(new Event("focus"));
        return document.querySelector(".lt-panel")?.getAnimations({ subtree: true }).filter((x) => x.id === "lt-luz" && x.playState === "running").length ?? 0;
      });
      ok(luces > 3, `${tag}: con foco la luz recorre la palabra (${luces} letras)`);

      // Sin foco: ninguna animación infinita corriendo.
      await a.cdp("Emulation.setFocusEmulationEnabled", { enabled: false });
      // Sin ventana a la vista, apagar el foco emulado no dispara `blur`: se manda el que mandaría el sistema.
      await a.en(() => {
        document.hasFocus = () => false;
        window.dispatchEvent(new Event("blur"));
      });
      await espera(300);
      const sinFoco = await a.en(() => ({
        marca: document.documentElement.hasAttribute("data-sin-foco"),
        corren: document.querySelector(".lt-panel")?.getAnimations({ subtree: true }).filter((x) => x.playState === "running" && x.effect?.getComputedTiming().iterations === Infinity).length ?? 0,
      }));
      ok(sinFoco.marca && sinFoco.corren === 0, `${tag}: sin foco no corre ninguna animación infinita (${JSON.stringify(sinFoco)})`);
      await a.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
      await a.en(() => {
        delete document.hasFocus;
        window.dispatchEvent(new Event("focus"));
      });

      // Reducir movimiento: nada animado.
      await a.quieto(true);
      await espera(200);
      const reducido = await a.en(() => document.querySelector(".lt-panel")?.getAnimations({ subtree: true }).filter((x) => x.playState === "running").length ?? 0);
      ok(reducido === 0, `${tag}: con «reducir movimiento» nada se mueve (${reducido})`);
      await a.quieto(false);
    }

    // Armar el GIF del turno entero en PC.
    if (framesDir && frameN > 5) {
      const gif = path.join(fotos, "turno-pc.gif");
      execFileSync(
        "ffmpeg",
        [
          "-y",
          "-framerate",
          "5",
          "-i",
          path.join(framesDir, "f-%04d.png"),
          "-vf",
          "scale=946:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer",
          gif,
        ],
        { stdio: "ignore", windowsHide: true },
      );
      ok(true, `${tag}: GIF del turno entero guardado (${frameN} cuadros → ${gif})`);
    }
  } finally {
    await a.cerrar();
  }
}

// ---------- el celular de verdad ----------
// La página que abre el celular (remoto.ts en modo local, con su puente y sus avisos por red) en un Chrome a 412 px táctil, mientras
// el pedido se manda desde el celular o desde la PC. Cada etapa del turno queda quieta hasta que se la suelta (claude-falso).

/** Un Chrome sin ventana con la página del celular. */
async function abrirCelular(url, tmp, fotos) {
  const chrome = ["/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
  if (!chrome) return null;
  const puerto = 10_000 + Math.floor(Math.random() * 600);
  const nav = spawn(chrome, ["--headless=new", `--remote-debugging-port=${puerto}`, `--user-data-dir=${path.join(tmp, "chrome")}`, "--no-first-run", "--disable-gpu", "about:blank"], { stdio: "ignore", windowsHide: true });
  let wsUrl = null;
  for (let i = 0; i < 150 && !wsUrl; i++) {
    try {
      wsUrl = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!wsUrl) await espera(100);
  }
  const ws = new WebSocket(wsUrl);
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
    const r = await cdp("Runtime.evaluate", { expression: `Promise.resolve((${fn})(...${JSON.stringify(args)}))`, awaitPromise: true, returnByValue: true });
    return r.result?.result?.value;
  };
  /** `true` si se cumple antes de ~8 s. */
  const llega = async (fn, ...args) => {
    for (let i = 0; i < 160; i++) {
      if (await en(fn, ...args).catch(() => false)) return true;
      await espera(50);
    }
    return false;
  };
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  const foto = async (nombre) => writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  const escena = () =>
    en(() => {
      const lt = document.querySelector(".compo .lt");
      const img = lt?.querySelector(".lt-cuerpo .lt-sw:not([data-sale]) .lt-foto img");
      return {
        estado: lt?.dataset.estado ?? null,
        que: lt?.querySelector(".lt-tit .lt-sw:not([data-sale]) .lt-que, .lt-tit > .lt-t .lt-que")?.textContent ?? lt?.querySelector(".lt-que")?.textContent ?? "",
        cuerpo: lt?.querySelector(".lt-cuerpo .lt-sw:not([data-sale])")?.textContent ?? "",
        imagen: !!img && img.complete && img.naturalWidth > 0,
      };
    });
  /** Espera la escena que cumpla `vale` y devuelve la última vista. */
  const ver = async (vale) => {
    let x = null;
    for (let i = 0; i < 160; i++) {
      x = await escena().catch(() => null);
      if (x && vale(x)) return { ...x, ok: true };
      await espera(50);
    }
    return { ...x, ok: false };
  };
  return { cdp, en, llega, foto, ver, escena, ir: () => cdp("Page.navigate", { url }), cerrar: () => (ws.close(), nav.kill()) };
}

async function correrCelularDeVerdad() {
  const tag = "celular por red";
  const tmp = realpathSync(carpetaTemporal("trama-celu-"));
  const etapas = path.join(tmp, "etapas");
  const imagen = path.join(tmp, "proy", "demo-tienda", "captura.png");
  mkdirSync(etapas, { recursive: true });
  mkdirSync(path.dirname(imagen), { recursive: true });
  writeFileSync(imagen, readFileSync(path.join(raiz, "build/icon.png")));
  const puerto = 21_000 + Math.floor(Math.random() * 600);
  const soltar = (k) => writeFileSync(path.join(etapas, String(k)), "");
  const fotos2 = path.resolve(process.env.FOTOS_ENTRAR ?? path.join(fotos, "../entrar"));
  mkdirSync(fotos2, { recursive: true });

  const pc = await abrirApp({ carpeta: tmp, env: { TRAMA_LOCAL: "1", TRAMA_PUERTO: String(puerto), TRAMA_TOKEN: "0", TRAMA_FALSO_ETAPAS: etapas, TRAMA_FALSO_IMAGEN: imagen } });
  let celu = null;
  try {
    celu = await abrirCelular(`http://127.0.0.1:${puerto}/`, tmp, fotos2);
    if (!celu) return console.log("      (sin Chrome: el celular por red no se prueba)");
    /** Las capturas, con el cambio de escena ya terminado. */
    const reposo = () => espera(900);
    const quieta = (x) => ["esperando", "termino", "sigue", null].includes(x.estado);

    await pc.nuevoChat();
    await pc.mandar("medí la conexión y preguntá al final");
    await pc.hasta("la pregunta en la PC", () => document.querySelector(".compo .lt")?.dataset.estado === "esperando");
    const sid = await pc.en(() => document.querySelector("[data-lider]")?.dataset.lider ?? null);

    await celu.ir();
    const abrir = () =>
      celu.llega((sid) => {
        if (document.querySelector(".compo .lt")) return true;
        document.querySelector(`[data-lider="${sid}"]`)?.click();
        if (!document.querySelector(`[data-lider="${sid}"]`)) document.querySelectorAll(".gl-dem[aria-expanded='false'], .gl-cab[aria-expanded='false']").forEach((b) => b.click());
        return false;
      }, sid);
    ok(await abrir(), `${tag}: se abre el chat de la PC`);
    ok((await celu.ver((x) => x.estado === "esperando")).ok, `${tag}: el turno que terminó preguntando dice «Necesita tu respuesta»`);

    // (a) Otro pedido, desde la PC, con el celular mirando la pregunta.
    await pc.mandar("ahora un turno por etapas");
    let x = await celu.ver((x) => x.estado === "leyendo" && x.cuerpo.includes("abrirCarrito"));
    ok(x.ok, `${tag}: después de una pregunta, el pedido nuevo muestra lo que lee (${x.estado} · ${x.que})`);
    ok(await celu.llega(() => [...document.querySelectorAll(".conv .yo, .conv [data-rol='user'], .conv")].some((x) => x.textContent.includes("ahora un turno por etapas"))), `${tag}: el pedido mandado desde la PC aparece en el chat del celular`);
    ok(!(await celu.escena()).que.includes("3/3"), `${tag}: la escena no arrastra las tareas del turno anterior`);
    await reposo();
    await celu.foto("celu-leyendo");

    // (c) Entrar a mitad: la página se recarga mientras escribe un archivo.
    soltar(1);
    await celu.ver((x) => x.estado === "escribiendo" && x.cuerpo.includes("pagar("));
    await celu.ir();
    ok(await abrir(), `${tag}: recargada a mitad del turno, vuelve al chat`);
    x = await celu.ver((x) => x.estado === "escribiendo" && x.cuerpo.includes("calcularEnvio"));
    ok(x.ok, `${tag}: al entrar a mitad se ve el código que está escribiendo (${x.estado} · ${x.que})`);
    await reposo();
    await celu.foto("celu-escribiendo");

    // Pasar por otro chat (uno nuevo) y volver.
    await celu.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "n", modifiers: 2 });
    await celu.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "n", modifiers: 2 });
    await celu.llega(() => !document.querySelector(".compo .lt"));
    await celu.llega((sid) => {
      if (document.querySelector(".compo .lt")) return true;
      const fila = document.querySelector(`[data-lider="${sid}"]`);
      if (fila) fila.click();
      else document.querySelector(".volver, [data-volver]")?.click();
      return false;
    }, sid);
    x = await celu.ver((x) => x.estado === "escribiendo" && x.cuerpo.includes("calcularEnvio"));
    ok(x.ok, `${tag}: después de pasar por otro chat sigue la escena del que trabaja (${x.estado} · ${x.que})`);

    // (e) Segundo plano: la pestaña se congela, el turno avanza y vuelve.
    await celu.cdp("Page.setWebLifecycleState", { state: "frozen" });
    soltar(2);
    await espera(1500);
    await celu.cdp("Page.setWebLifecycleState", { state: "active" });
    x = await celu.ver((x) => x.estado === "corriendo" && x.que.includes("Medir de nuevo"));
    ok(x.ok, `${tag}: al volver de segundo plano se pone al día, y un «sleep» es correr, no pedir respuesta (${x.estado} · ${x.que})`);

    // Entrar de cero mientras sólo espera al reloj.
    await celu.ir();
    await abrir();
    x = await celu.ver((x) => x.estado === "corriendo" && x.que.includes("Medir de nuevo"));
    ok(x.ok && !quieta(x), `${tag}: al entrar mientras espera, se ve el comando en curso (${x.estado} · ${x.que})`);
    await reposo();
    await celu.foto("celu-corriendo");

    // La imagen que mira, en vivo y al entrar.
    soltar(3);
    x = await celu.ver((x) => x.estado === "mirando" && x.imagen);
    ok(x.ok, `${tag}: la imagen que mira se ve en el celular (${x.estado} · ${x.que})`);
    await celu.ir();
    await abrir();
    x = await celu.ver((x) => x.estado === "mirando" && x.imagen);
    ok(x.ok, `${tag}: al entrar mientras la mira, también se ve (${x.estado} · ${x.que})`);
    await reposo();
    await celu.foto("celu-imagen");

    // Termina con el celular congelado: al volver no queda «trabajando».
    await celu.cdp("Page.setWebLifecycleState", { state: "frozen" });
    soltar(4);
    await espera(2500);
    await celu.cdp("Page.setWebLifecycleState", { state: "active" });
    ok(await celu.llega(() => !document.querySelector(".caja .stop, .caja [aria-label='Parar']") && !["leyendo", "mirando", "pensando", "escribiendo", "corriendo"].includes(document.querySelector(".compo .lt")?.dataset.estado)), `${tag}: el turno que terminó congelado no queda trabajando`);
  } finally {
    celu?.cerrar();
    await pc.cerrar();
  }
}

// Las reacciones con los datos del chat de verdad: el comando que falla y después sale, el ritmo de los tokens y la caja.
async function correrReacciones() {
  const a = await abrirApp({ escenaMs: 900 });
  try {
    await a.medida([1514, 842], 1.25, false);
    await a.nuevoChat();
    await a.mandar("hola");
    await a.hasta("chat creado", () => document.body.innerText.includes("eco: hola"));
    await espera(300);
    const caja = (await a.medir()).caja;
    await a.mandar("fallá y arreglalo");
    const nota = (tipo) => a.hasta(`la nota «${tipo}»`, (t) => document.querySelector(`.compo .lt-nota[data-tipo="${t}"]`)?.textContent, tipo);
    const falla = await nota("fallo");
    ok(falla === "Falló una pruebaProbar el carrito", `reacciones: el comando que falla se dice («${falla}»)`);
    const escribir = (txt) =>
      a.en((txt) => {
        const ta = document.querySelector(".caja-zona textarea");
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, txt);
        ta.dispatchEvent(new Event("input", { bubbles: true }));
      }, txt);
    await escribir("y que ande sin internet");
    const mira = await nota("escucha");
    ok(mira === "Te mirasi lo mandás, va después de este paso", `reacciones: escribiendo en la caja («${mira}»)`);
    await a.foto("reacciones-escribiendo");
    await escribir("");
    await nota("fallo");
    const rapido = await a.hasta("va rápido", () => document.querySelector(".compo .lt-rapido")?.textContent);
    ok(rapido === "va rápido", `reacciones: el ritmo sale de los tokens («${rapido}»)`);
    const pasa = await nota("pasa");
    ok(pasa === "Ahora sí, la prueba pasóProbar el carrito", `reacciones: cuando sale («${pasa}»)`);
    await a.foto("reacciones-ahora-si");
    ok((await a.medir()).caja === caja, `reacciones: la caja no se movió`);
  } finally {
    await a.cerrar();
  }
}

// De mano en mano (manos.ts) con un envío y un turno de verdad: el mensaje sale de la caja y entra al logo, y lo escrito va al
// hilo de pasos. Cada copia se va sola antes del segundo, y ni la conversación ni la caja esperan por ella.
async function correrManos(celu) {
  const tag = `manos, ${celu ? "celu" : "pc"}`;
  const escala = process.env.FOTOS ? 1 : celu ? 2 : 1.25;
  const a = await abrirApp({ escenaMs: 1800, tam: celu ? "412 915" : "1514 842", escala: String(escala) });
  try {
    await a.medida(celu ? [412, 915] : [1514, 842], escala, celu);
    await a.nuevoChat();
    await a.mandar("hola");
    await a.hasta("chat creado", () => document.body.innerText.includes("eco: hola"));
    await espera(600);
    await a.en(() => {
      window.__papeles = [];
      new MutationObserver((ms) => {
        for (const m of ms) {
          for (const n of m.addedNodes) if (n.classList?.contains("lt-papel")) window.__papeles.push({ n, clase: n.classList[1], texto: n.textContent, entro: performance.now(), mensaje: !![...document.querySelectorAll(".conv .yo")].pop()?.textContent.includes(n.textContent) });
          for (const n of m.removedNodes) for (const p of window.__papeles) if (p.n === n) p.salio = performance.now();
        }
      }).observe(document.body, { childList: true });
    });
    const caja = (await a.medir()).caja;
    // Con FOTOS, el celular se filma entero mientras dura el turno.
    const filmar = celu && process.env.FOTOS;
    const cuadros = filmar ? path.join(a.tmp, "manos") : null;
    if (cuadros) mkdirSync(cuadros, { recursive: true });
    let filmando = !!cuadros;
    let n = 0;
    const desde = Date.now();
    const filme = (async () => {
      while (filmando) {
        const data = (await a.cdp("Page.captureScreenshot", { format: "png" })).result.data;
        writeFileSync(path.join(cuadros, `${String(++n).padStart(4, "0")}.png`), Buffer.from(data, "base64"));
        await espera(25);
      }
    })();
    await a.en(() => {
      window.__titulos = new Set();
      window.__mira = setInterval(() => document.querySelectorAll(".compo .lt .lt-que").forEach((x) => window.__titulos.add(x.textContent)), 100);
    });
    await a.mandar("escena completa");
    const papeles = () => a.en(() => window.__papeles.map((p) => ({ clase: p.clase, texto: p.texto, ms: p.salio ? Math.round(p.salio - p.entro) : null, mensaje: p.mensaje })));
    await a.hasta("el mensaje viajó", () => window.__papeles.some((p) => p.clase === "lt-papel-mensaje" && p.salio));
    await a.foto(`manos-${celu ? "celu" : "pc"}-mensaje`);
    await a.hasta("terminó", () => document.querySelector('.lt[data-estado="termino"]'));
    await espera(700);
    if (filmar) {
      filmando = false;
      await filme;
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(n / ((Date.now() - desde) / 1000)), "-i", path.join(cuadros, "%04d.png"), "-vf", "fps=14,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse", path.join(fotos, "celu-manos.gif")]);
    }
    const titulos = await a.en(() => (clearInterval(window.__mira), [...window.__titulos]));
    ok(titulos.some((x) => /2\/3.*Probar el carrito/.test(x)) && !titulos.some((x) => /·\s*·/.test(x)), `${tag}: con la cuenta de tareas, el título lleva un solo punto (${titulos.filter((x) => /\/3/.test(x)).join(" | ")})`);
    const todos = await papeles();
    const mensajes = todos.filter((p) => p.clase === "lt-papel-mensaje");
    ok(mensajes.length === 1 && mensajes[0].texto === "escena completa" && mensajes[0].mensaje, `${tag}: una sola copia del mensaje, con el mensaje ya en la conversación (${JSON.stringify(mensajes)})`);
    const pasos = todos.filter((p) => p.clase === "lt-papel-paso");
    ok(pasos.length >= 1, `${tag}: lo escrito va al hilo de pasos (${pasos.map((p) => p.texto).join(", ")})`);
    ok(todos.every((p) => p.ms !== null && p.ms <= 1100), `${tag}: ninguna copia dura más de un segundo ni se queda (${todos.map((p) => p.ms).join(", ")} ms)`);
    ok((await a.medir()).caja === caja, `${tag}: la caja no se movió`);
    if (!celu) return;
    // Con el teclado abierto: la copia entra al logo de arriba y todo el viaje queda dentro de lo que se ve.
    await a.medida([412, 560], escala, true);
    await espera(600);
    await a.en(() => {
      window.__viaje = null;
      new MutationObserver((ms) => {
        for (const n of ms.flatMap((m) => [...m.addedNodes])) {
          if (!n.classList?.contains("lt-papel-mensaje")) continue;
          const cuadros = n.getAnimations()[0].effect.getKeyframes().map((k) => k.transform.match(/-?[\d.]+/g).map(Number));
          const dentro = cuadros.every(([x, y, s]) => x + (n.offsetWidth * (1 - s)) / 2 >= 0 && x + (n.offsetWidth * (1 + s)) / 2 <= innerWidth && y + (n.offsetHeight * (1 - s)) / 2 >= 0 && y + (n.offsetHeight * (1 + s)) / 2 <= innerHeight);
          const [x, y] = cuadros.at(-1);
          const r = document.querySelector(".lch-cabecera")?.getBoundingClientRect();
          window.__viaje = { dentro, alLogoDeArriba: !!r && Math.hypot(x + n.offsetWidth / 2 - r.x - r.width / 2, y + n.offsetHeight / 2 - r.y - r.height / 2) < 3, fin: [Math.round(x + n.offsetWidth / 2), Math.round(y + n.offsetHeight / 2)], cab: r ? [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)] : null, plegada: !!document.querySelector(".lt[data-plegada]"), ventana: innerHeight };
        }
      }).observe(document.body, { childList: true });
    });
    await a.mandar("turno lento");
    const viaje = await a.hasta("viajó con el teclado", () => window.__viaje);
    ok(viaje.dentro && viaje.alLogoDeArriba, `${tag}, con el teclado abierto: entra al logo de arriba y el viaje se ve entero (${JSON.stringify(viaje)})`);
  } finally {
    await a.cerrar();
  }
}

// «Te necesita» (idea 3): pregunta de verdad con el Claude falso, la tarjeta sale del logo, al tocar una opción la copia vuela al
// logo y la respuesta sale en el mismo instante; volver al chat la muestra quieta; en el celular escribiendo no se abre encima.
async function correrNecesita(celu) {
  const tag = `necesita, ${celu ? "celu" : "pc"}`;
  const dir = process.env.FOTOS_NECESITA ? path.resolve(process.env.FOTOS_NECESITA) : null;
  if (dir) mkdirSync(dir, { recursive: true });
  const escala = dir ? 1 : celu ? 2 : 1.25;
  const a = await abrirApp({ escenaMs: 950, tam: celu ? "412 915" : "1514 842", escala: String(escala) });
  try {
    await a.medida(celu ? [412, 915] : [1514, 842], escala, celu);
    await a.nuevoChat();
    await a.mandar("hola");
    await a.hasta("chat creado", () => document.body.innerText.includes("eco: hola"));
    await espera(350);

    // Filmar el celular en la corrida completa si se pidieron capturas.
    const filmar = celu && !!dir;
    const cuadros = filmar ? path.join(a.tmp, "necesita-gif") : null;
    if (cuadros) mkdirSync(cuadros, { recursive: true });
    let filmando = !!cuadros;
    let n = 0;
    const desde = Date.now();
    const filme = (async () => {
      while (filmando) {
        const data = (await a.cdp("Page.captureScreenshot", { format: "png" })).result.data;
        writeFileSync(path.join(cuadros, `${String(++n).padStart(4, "0")}.png`), Buffer.from(data, "base64"));
        await espera(55);
      }
    })();

    // Observa la copia voladora y cuánto tarda la respuesta real en entrar al chat (después del IPC, antes de que termine el vuelo de 440 ms).
    await a.en(() => {
      window.__vuelosOp = [];
      window.__respMs = null;
      new MutationObserver((ms) => {
        for (const m of ms) {
          for (const nd of m.addedNodes) {
            if (nd.classList?.contains("lt-papel-opcion")) {
              window.__vuelosOp.push({ nd, texto: nd.textContent, entro: performance.now() });
            }
          }
          for (const nd of m.removedNodes) {
            for (const v of window.__vuelosOp) if (v.nd === nd) v.salio = performance.now();
          }
        }
      }).observe(document.body, { childList: true });
      const conv = document.querySelector(".conv");
      if (conv) {
        new MutationObserver(() => {
          if (window.__clicMs && window.__respMs === null && document.querySelector("[data-pregunta-resp]")) {
            window.__respMs = Math.round((performance.now() - window.__clicMs) * 10) / 10;
          }
        }).observe(conv, { childList: true, subtree: true });
      }
    });

    const cajaAntes = (await a.medir()).caja;
    await a.mandar("escena pregunta");
    await a.hasta("logo trabajando antes de preguntar", () => document.querySelector('.lt[data-fase="fuera"]'));
    await a.hasta("pregunta en Te necesita", () => document.querySelector(".lt-necesita[data-necesita] .pide.tp[data-escena]"));
    await espera(500);

    const estadoNec = await a.en(() => ({
      titulo: document.querySelector(".lt-nec-tit b")?.textContent?.trim() ?? "",
      sub: document.querySelector(".lt-nec-sub")?.textContent?.trim() ?? "",
      mano: !!document.querySelector(".lt-nec-badge svg"),
      pregunta: document.querySelector(".lt-nec-zona .tp-q")?.textContent?.trim() ?? "",
      ops: [...document.querySelectorAll(".lt-nec-zona .tp-op")].map((b) => b.textContent.trim()),
      campo: !!document.querySelector(".lt-nec-zona .tp-campo"),
      logoOp: document.querySelector(".caja .mm-logo") ? getComputedStyle(document.querySelector(".caja .mm-logo")).opacity : null,
      desborda: document.documentElement.scrollWidth > innerWidth,
    }));
    ok(
      estadoNec.titulo === "Te necesita" && estadoNec.sub === "Esperando tu elección" && estadoNec.mano && estadoNec.ops.length === 2 && estadoNec.campo,
      `${tag}: logo en «Te necesita» con mano, opciones (${estadoNec.ops.join(" / ")}) y campo propio`,
    );
    ok(estadoNec.logoOp === "0" && !estadoNec.desborda, `${tag}: el logo está afuera al lado de la pregunta y sin desborde`);
    if (dir && !celu) {
      const png = (await a.cdp("Page.captureScreenshot", { format: "png" })).result.data;
      writeFileSync(path.join(dir, "pc-necesita.png"), Buffer.from(png, "base64"));
    }

    // Tocar la primera opción: la respuesta sale en el mismo instante y la copia chica vuela al logo.
    await a.en(() => {
      const btn = document.querySelector(".lt-nec-zona .tp-op");
      window.__clicMs = performance.now();
      btn.click();
    });
    // Con el dedo, tocar la opción sólo la marca: sale con «Enviar».
    if (celu) {
      await a.hasta("Enviar prendido", () => { const b = document.querySelector(".lt-nec-zona .tp-enviar[data-marca]"); return !!b && !b.disabled; });
      ok((await a.en(() => window.__respMs)) === null, `${tag}: marcar la opción no la manda`);
      await a.en(() => { window.__clicMs = performance.now(); document.querySelector(".lt-nec-zona .tp-enviar[data-marca]").click(); });
    }
    await a.hasta("opción voló al logo", () => window.__vuelosOp.some((v) => v.salio));
    const vueloInfo = await a.en(() => ({
      respMs: window.__respMs,
      vuelos: window.__vuelosOp.map((v) => ({ texto: v.texto, ms: v.salio ? Math.round(v.salio - v.entro) : null })),
    }));
    ok(
      vueloInfo.respMs !== null && vueloInfo.respMs < 200 && vueloInfo.vuelos[0]?.ms && vueloInfo.respMs < vueloInfo.vuelos[0].ms,
      `${tag}: la respuesta salió en el mismo instante (${vueloInfo.respMs} ms, mucho antes del vuelo de ${vueloInfo.vuelos[0]?.ms} ms)`,
    );
    ok(
      vueloInfo.vuelos.length === 1 && vueloInfo.vuelos[0].texto.includes("Abajo") && vueloInfo.vuelos[0].ms <= 1000,
      `${tag}: la copia chica voló al logo (${JSON.stringify(vueloInfo.vuelos)})`,
    );

    await a.hasta("terminó después de contestar", () => document.body.innerText.includes("Listo, quedó el botón"));
    await espera(350);
    if (filmar) {
      filmando = false;
      await filme;
      const fps = Math.max(6, Math.min(18, n / Math.max(0.5, (Date.now() - desde) / 1000)));
      execFileSync("ffmpeg", [
        "-y",
        "-loglevel",
        "error",
        "-framerate",
        String(fps),
        "-i",
        path.join(cuadros, "%04d.png"),
        "-vf",
        "fps=12,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse",
        path.join(dir, "celu-necesita.gif"),
      ]);
      ok(true, `${tag}: GIF del celular guardado (${n} cuadros → ${path.join(dir, "celu-necesita.gif")})`);
    }

    const enHilo = await a.en(() => ({
      preguntas: document.querySelectorAll("[data-pregunta-hilo]").length,
      resps: [...document.querySelectorAll("[data-pregunta-resp]")].map((x) => x.textContent.trim()),
      elegida: [...document.querySelectorAll(".pq-hilo-op[data-elegida]")].map((x) => x.textContent.trim()),
    }));
    ok(enHilo.preguntas === 1 && enHilo.resps.some((r) => /Abajo/.test(r)) && enHilo.elegida.length === 1, `${tag}: quedó dicho en el chat qué se eligió (${JSON.stringify(enHilo)})`);
    ok((await a.medir()).caja === cajaAntes, `${tag}: la caja no se movió`);

    // Volver a un chat con la pregunta ya abierta la muestra quieta, sin repetir la entrada.
    await a.nuevoChat();
    await a.mandar("una pregunta sola");
    await a.hasta("pregunta abierta", () => document.querySelector(".lt-necesita[data-necesita]"));
    await espera(500);
    const sidPreg = await a.en(() => document.querySelector('.cal-abrir[aria-current="true"]')?.dataset.lider ?? null);
    if (sidPreg) {
      await a.nuevoChat();
      await espera(250);
      await a.en((sid) => {
        window.__repitioEntrada = false;
        const mo = new MutationObserver(() => {
          if (document.querySelector(".lt-nec-onda")) window.__repitioEntrada = true;
        });
        mo.observe(document.body, { childList: true, subtree: true });
        window.__finMoNec = () => mo.disconnect();
        const b = document.querySelector(`.cal-abrir[data-lider="${sid}"]`);
        if (b) b.click();
        else document.querySelectorAll(".gl-dem[aria-expanded='false'], .gl-cab[aria-expanded='false']").forEach((x) => x.click());
      }, sidPreg);
      await a.hasta("vuelta al chat con pregunta", (sid) => {
        if (document.querySelector(".lt-necesita[data-necesita]")) return true;
        document.querySelector(`.cal-abrir[data-lider="${sid}"]`)?.click();
        return false;
      }, sidPreg);
      await espera(300);
      const repitio = await a.en(() => (window.__finMoNec?.(), window.__repitioEntrada));
      ok(!repitio, `${tag}: al volver al chat con la pregunta puesta queda quieta, sin repetir la entrada`);
    }

    // En el celular: escribiendo en la caja, una pregunta que llega queda plegada y no tapa ni saca el foco.
    if (celu) {
      await a.nuevoChat();
      await a.mandar("tres preguntas en un rato");
      await a.hasta("chat de tres preguntas montado", () => document.body.innerText.includes("tres preguntas en un rato"));
      await espera(200);
      await a.en(() => {
        const ta = document.querySelector(".caja-zona textarea");
        ta.focus();
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, "esto va a medias");
        ta.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await a.hasta("pregunta llegó plegada en el celular", () => document.querySelector(".lt-necesita[data-plegada]"));
      const escribiendo = await a.en(() => ({
        plegada: !!document.querySelector(".lt-necesita[data-plegada]"),
        abierta: !!document.querySelector(".lt-necesita[data-necesita]"),
        foco: document.activeElement?.matches(".caja-zona textarea"),
        valor: document.querySelector(".caja-zona textarea")?.value ?? "",
      }));
      ok(
        escribiendo.plegada && !escribiendo.abierta && escribiendo.foco && escribiendo.valor === "esto va a medias",
        `${tag}: escribiendo, la pregunta queda plegada en un renglón sin tapar ni sacar el foco`,
      );
      if (dir) {
        const png = (await a.cdp("Page.captureScreenshot", { format: "png" })).result.data;
        writeFileSync(path.join(dir, "celu-plegada-escribiendo.png"), Buffer.from(png, "base64"));
      }
      // Tocar el renglón plegado la despliega entera.
      await a.en(() => document.querySelector(".lt-necesita[data-plegada] [data-lt-plegar]")?.click());
      await a.hasta("desplegada al tocar", () => document.querySelector(".lt-necesita[data-necesita] .pide.tp"));
      ok(true, `${tag}: tocar el renglón plegado despliega la pregunta`);
    } else {
      // En PC: si el lector subió a leer arriba, la llegada de una pregunta no le mueve la lectura.
      await a.nuevoChat();
      await a.mandar("hola");
      await a.hasta("chat creado", () => document.body.innerText.includes("eco: hola"));
      await a.en(() => {
        document.querySelector(".conv").style.paddingTop = "1600px";
        const z = document.querySelector(".conv-zona");
        z.scrollTop = 200;
        z.dispatchEvent(new Event("scroll"));
        window.__topAntes = z.scrollTop;
      });
      await espera(150);
      await a.mandar("una pregunta sola");
      await a.en(() => {
        const z = document.querySelector(".conv-zona");
        z.scrollTop = 200;
        z.dispatchEvent(new Event("scroll"));
        window.__topAntes = z.scrollTop;
      });
      await a.hasta("pregunta arriba del chat", () => document.querySelector(".lt-necesita[data-necesita]"));
      await espera(350);
      const scrollDespues = await a.en(() => ({ antes: window.__topAntes, despues: document.querySelector(".conv-zona").scrollTop }));
      ok(Math.abs(scrollDespues.despues - scrollDespues.antes) <= 2, `${tag}: leyendo arriba, la llegada de la pregunta no mueve el chat (${scrollDespues.antes} → ${scrollDespues.despues})`);
    }
  } finally {
    await a.cerrar();
  }
}

// Lo que se hace por la consola se ve como lo que es: leer, escribir y repartir, en PC y celular, con captura de cada gesto y GIF.
async function correrComandos(celu) {
  const tag = `comandos-${celu ? "celu" : "pc"}`;
  const tmp = realpathSync(carpetaTemporal("trama-comandos-"));
  const hilos = path.join(tmp, "hilos-falsos.json");
  const pa = path.join(tmp, "pa-comandos.sh");
  writeFileSync(pa, `#!/usr/bin/env bash\nif [[ " $* " == *" --hilos "* && -f '${hilos}' ]]; then cat '${hilos}'; else exec '${path.join(raiz, "scripts/pa-falso.sh")}' "$@"; fi\n`, { mode: 0o755 });
  const a = await abrirApp({ tam: celu ? "412 915" : "1514 842", escala: "1", escenaMs: 2400, carpeta: tmp, env: { HILOS_PA: pa, TRAMA_FALSO_HILOS: hilos } });
  const cuadros = celu ? path.join(tmp, "cuadros") : null;
  if (cuadros) mkdirSync(cuadros, { recursive: true });
  try {
    await a.medida(celu ? [412, 915] : [1514, 842], 1, celu);
    await a.nuevoChat();
    await a.mandar("hola");
    await a.hasta("chat creado", () => document.body.innerText.includes("eco: hola"));
    await espera(300);
    await a.mandar("escena comandos");
    const vistos = [];
    const sacadas = new Set();
    let desde = { estado: null, t: 0 };
    let equipo = false;
    let n = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 30_000) {
      const m = await a.en(() => {
        const lt = document.querySelector(".compo .lt");
        return { estado: lt?.dataset.estado ?? null, texto: lt?.textContent ?? "", equipo: !!document.querySelector(".franja, .eqc, .flujo-nodo") };
      });
      if (m.estado) {
        if (m.estado !== desde.estado) (desde = { estado: m.estado, t: Date.now() }), vistos.push({ estado: m.estado, texto: m.texto });
        else vistos.at(-1).texto = m.texto;
        equipo ||= m.equipo;
        const nombre = m.equipo ? "equipo" : m.estado;
        if (!sacadas.has(nombre) && Date.now() - desde.t >= 800) sacadas.add(nombre), await a.foto(`${tag}-${nombre}`);
      }
      if (cuadros) writeFileSync(path.join(cuadros, `f-${String(++n).padStart(4, "0")}.png`), Buffer.from((await a.cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
      if (m.estado === "termino" || m.estado === "sigue") break;
      await espera(110);
    }
    const orden = vistos.map((v) => v.estado);
    const con = (estado, texto) => vistos.some((v) => v.estado === estado && v.texto.includes(texto));
    ok(con("leyendo", "carrito.ts"), `${tag}: \`sed -n\` se ve leyendo el archivo (${orden.join(" → ")})`);
    ok(con("escribiendo", "guardado.ts") && con("escribiendo", "leerGuardado"), `${tag}: \`cat > f <<'E'\` se ve escribiendo, con sus renglones`);
    ok(con("delegando", "demo-tienda"), `${tag}: el heredoc seguido de \`pa\` se ve repartiendo`);
    ok(equipo, `${tag}: el equipo se ve arriba (cabecera o franja), o en el mapa si está abierto`);
    // El primer comando puede verse «corriendo» mientras el modelo lo escribe (todavía no hay texto ni nada antes que sostener).
    ok(orden.includes("leyendo") && !orden.slice(orden.indexOf("leyendo")).includes("corriendo"), `${tag}: desde la primera lectura nada se ve como «corriendo un comando»`);
  } finally {
    if (cuadros) {
      try {
        execFileSync("ffmpeg", ["-y", "-framerate", "6", "-i", path.join(cuadros, "f-%04d.png"), "-vf", "split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse", path.join(fotos, `${tag}.gif`)], { stdio: "ignore", windowsHide: true });
      } catch (e) {
        console.log(`sin GIF: ${e.message}`);
      }
    }
    await a.cerrar();
  }
}
if (process.env.SOLO_COMANDOS) {
  await correrComandos(false);
  await correrComandos(true);
  console.log(fallas ? `${fallas} falla(s)` : "todo ok");
  process.exit(fallas ? 1 : 0);
}

// MEDIR_MANDAR=1: cuánto pasa desde tocar «mandar» hasta que el mensaje está pintado, en 10 envíos.
if (process.env.MEDIR_MANDAR) {
  const a = await abrirApp({ escenaMs: 100 });
  const ms = [];
  try {
    await a.medida([1514, 842], 1.25, false);
    await a.nuevoChat();
    await a.mandar("hola");
    await a.hasta("chat creado", () => document.body.innerText.includes("eco: hola"));
    for (let i = 0; i < 10; i++) {
      await espera(1500);
      await a.en((txt) => {
        const ta = document.querySelector(".caja-zona textarea");
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, txt);
        ta.dispatchEvent(new Event("input", { bubbles: true }));
      }, `hola ${i}`);
      await espera(150);
      ms.push(
        await a.en(
          (txt) =>
            new Promise((listo) => {
              let t0 = 0;
              const mira = new MutationObserver(() => {
                if (![...document.querySelectorAll(".conv .yo")].pop()?.textContent.includes(txt)) return;
                mira.disconnect();
                // Pintado: el primer mensaje después del cuadro en que entró.
                requestAnimationFrame(() => {
                  const c = new MessageChannel();
                  c.port1.onmessage = () => listo(Math.round((performance.now() - t0) * 10) / 10);
                  c.port2.postMessage(0);
                });
              });
              mira.observe(document.querySelector(".conv"), { childList: true, subtree: true });
              t0 = performance.now();
              document.querySelector(".caja-zona button.prim:not(:disabled)").click();
            }),
          `hola ${i}`,
        ),
      );
      await a.hasta("eco", (t) => document.body.innerText.includes(`eco: ${t}`), `hola ${i}`);
    }
  } finally {
    await a.cerrar();
  }
  const o = [...ms].sort((x, y) => x - y);
  console.log(`mandar → pintado (ms): ${ms.join(" ")} · mediana ${(o[4] + o[5]) / 2}`);
  process.exit(0);
}
if (process.env.SOLO_NECESITA) {
  await correrNecesita(false);
  await correrNecesita(true);
  console.log(fallas ? `${fallas} falla(s)` : "todo ok");
  process.exit(fallas ? 1 : 0);
}
if (!process.env.SOLO_MANOS) await correrCelularDeVerdad();
if (!process.env.SOLO_CELULAR) {
  await correrNecesita(false);
  await correrNecesita(true);
  await correrManos(false);
  await correrManos(true);
  if (process.env.SOLO_MANOS) process.exit(fallas ? 1 : 0);
  await correrComandos(false);
  await correrComandos(true);
  await correrReacciones();
  await correrVista({ idioma: "es", celu: false, grabarGif: true });
  await correrVista({ idioma: "es", celu: true });
  await correrVista({ idioma: "en", celu: false });
  await correrVista({ idioma: "en", celu: true });
}
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
