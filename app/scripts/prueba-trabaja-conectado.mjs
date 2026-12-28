#!/usr/bin/env node
// Prueba de punta a punta de la escena conectada al chat real (src/hilo/Lider.tsx, vivo.ts, trabajando.ts, LogoTrabaja.tsx) con
// `claude-falso.mjs`, por CDP y sin ventana (scripts/electron-aislado.mjs). Recorre un turno real (pensando, leyendo, escribiendo,
// corriendo, delegando y terminando), los cuatro momentos del boceto A (trabajando, sigue solo, listo y necesita respuesta) en
// español e inglés, en PC (1892×1052 a escala 1,25) y en celular (412 px, alto ≤ 112 px), persistencia al reabrir, charla corta sin
// trabajo, entrar a un chat ya trabajando sin volar desde la caja, scroll quieto y sin animaciones sin foco ni con movimiento reducido.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-trabaja-conectado.mjs
//   FOTOS=<carpeta>: dónde dejar las capturas y el GIF (default ~/.local/state/trama/capturas-trabaja/conectado del HOME, que la
//   guardia cambia por uno de prueba: para quedárselas, pasar la carpeta).
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : path.join(os.homedir(), ".local/state/trama/capturas-trabaja/conectado");
mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** El chat queda dentro de un proyecto plegado de la barra: se despliega hasta poder tocarlo. */
const abrirDeLaBarra = (a, titulo) =>
  a.hasta(
    `«${titulo}» en la barra`,
    (t) => {
      const elegir = [...document.querySelectorAll("button, [role='menuitem'], [role='button']")].find((x) => x.textContent?.toLowerCase().includes(t));
      if (elegir) return elegir.click(), true;
      [...document.querySelectorAll("button")].find((x) => /^fe/i.test(x.textContent ?? ""))?.click();
      return false;
    },
    titulo,
  );

let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function abrirApp({ idioma = "es", tam = "1514 842", escala = "1.25", escenaMs = 900, lentoMs = 12000, carpeta = null } = {}) {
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
      if (!m.alFondo) alFondoSiempre = false;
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

await correrVista({ idioma: "es", celu: false, grabarGif: true });
await correrVista({ idioma: "es", celu: true });
await correrVista({ idioma: "en", celu: false });
await correrVista({ idioma: "en", celu: true });
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
