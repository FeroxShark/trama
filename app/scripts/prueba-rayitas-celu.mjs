#!/usr/bin/env node
// Las rayitas en el celular (412 px, forma A con dial y renglón fijado arriba) y en la PC, con un chat de 300 mensajes y
// 6 decisiones (una sin contestar, con fotos en las opciones), en español e inglés, oscuro y claro, manejado con toques
// de verdad por CDP (sin ventana ni datos reales).
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-rayitas-celu.mjs
//   FOTOS=<carpeta>   deja capturas a ESCALA=1 y cuadros del celular (si también se pasa GIF=<ruta>, arma el GIF).
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal, esperarYBorrar } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
const gif = process.env.GIF ? path.resolve(process.env.GIF) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
if (gif) mkdirSync(path.dirname(gif), { recursive: true });

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

let puertos = 9350 + Math.floor(Math.random() * 500);

async function abrir({ ancho, alto, mobile, idioma = "es", tema = "oscuro", variante = "rayitas-decisiones", captura = "lider-formato" }) {
  const tmp = carpetaTemporal("hilos-rayitas-celu-");
  const puerto = puertos++;
  const base = { ...process.env };
  for (const k of ["ELECTRON_RUN_AS_NODE", "HILOS_MOTOR", "TRAMA_UNIDAD"]) delete base[k];
  const proc = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: {
      ...base,
      HILOS_PRUEBA: "240",
      HILOS_CAPTURA: captura,
      HILOS_CAPTURA_MS: "240000",
      HILOS_VARIANTE: variante,
      HILOS_IDIOMA: idioma,
      HILOS_TEMA: tema,
      HILOS_ESCALA: "1",
      HILOS_TAM: `${ancho} ${alto}`,
      HILOS_STATE: path.join(tmp, "hilos"),
      HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
      HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
      PA_STATE: path.join(tmp, "pa"),
      HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
      HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
      HILOS_AGY: "/nonexistent/agy",
      HILOS_TABLERO: "/bin/false",
    },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 150 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      url = ts.find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) {
    proc.kill();
    throw new Error("la app no abrió el puerto de CDP");
  }
  const ws = new WebSocket(url);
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
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, tope = 80, ...args) => {
    for (let i = 0; i < tope; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(50);
    }
    return null;
  };
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile });
  if (mobile) await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp("Page.reload");
  await hasta(() => !!document.querySelector(".conv > .yo"), 120);
  await espera(900);
  await en(() => document.querySelector(".app")?.classList.remove("pointer-events-none"));
  // FRENO=<n>: el procesador n veces más lento, para ver acá lo que pasa en un teléfono flojo o en la máquina de las pruebas.
  if (Number(process.env.FRENO) > 1) await cdp("Emulation.setCPUThrottlingRate", { rate: Number(process.env.FRENO) });

  const t = (type, x, y) =>
    cdp("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined ? [] : [{ x: Math.round(x), y: Math.round(y) }],
      timestamp: (performance.timeOrigin + performance.now()) / 1000,
    });
  const dedo = {
    apoyar: (x, y) => t("touchStart", x, y),
    mover: (x, y) => t("touchMove", x, y),
    levantar: () => t("touchEnd"),
  };
  const tocar = async (x, y, ms = 0) => {
    await dedo.apoyar(x, y);
    if (ms) await espera(ms);
    await dedo.levantar();
  };
  const raton = (type, x, y, mas = {}) => cdp("Input.dispatchMouseEvent", { type, x, y, button: "none", ...mas });
  const clic = async (x, y) => {
    await raton("mouseMoved", x, y);
    await raton("mousePressed", x, y, { button: "left", clickCount: 1 });
    await raton("mouseReleased", x, y, { button: "left", clickCount: 1 });
  };
  const capturaPng = async (archivo) => {
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(archivo, Buffer.from(r.result.data, "base64"));
  };
  const foto = async (nombre) => {
    if (!fotos) return;
    await espera(280);
    await capturaPng(path.join(fotos, `${nombre}.png`));
  };
  const cerrar = async () => {
    ws.close();
    proc.kill();
    await esperarYBorrar(tmp, proc);
  };
  return { cdp, en, hasta, dedo, tocar, raton, clic, foto, capturaPng, cerrar };
}

/** Estado de las rayitas y decisiones en pantalla. */
const info = () => {
  const ray = document.querySelector(".ray");
  const z = document.querySelector(".conv-zona");
  const zr = z?.getBoundingClientRect();
  const rr = ray?.getBoundingClientRect();
  const decs = [...document.querySelectorAll(".ray-d")].map((e) => {
    const r = e.getBoundingClientRect();
    return { n: Number(e.dataset.n), estado: e.dataset.estado, label: e.getAttribute("aria-label"), x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const tar = document.querySelector(".ray-tarjeta");
  const tr = tar?.getBoundingClientRect();
  const fij = document.querySelector(".ray-fijada");
  const fr = fij?.getBoundingClientRect();
  const vta = document.querySelector(".ray-vuelta");
  const vr = vta?.getBoundingClientRect();
  const dial = document.querySelector(".ray-dial");
  const fotosTar = tar ? [...tar.querySelectorAll("img")].map((im) => ({ ok: im.complete && im.naturalWidth > 0, w: im.naturalWidth })) : [];
  const ir = tar?.querySelector(".ray-ir")?.getBoundingClientRect();
  const cargados = document.querySelectorAll(".conv > .yo").length;
  const pisaTexto = rr && ray.hasAttribute("data-movil")
    ? [...document.querySelectorAll(".conv > .yo, .conv > .el")].some((c) => {
        const cr = c.getBoundingClientRect();
        if (!cr.width || cr.bottom < zr.top || cr.top > zr.bottom) return false;
        const cs = getComputedStyle(c);
        const derTexto = cr.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
        return derTexto > rr.left + 1;
      })
    : false;
  return {
    hay: !!ray,
    movil: !!ray?.hasAttribute("data-movil"),
    pointerEvents: ray ? getComputedStyle(ray).pointerEvents : null,
    decs,
    espera: decs.filter((d) => d.estado === "espera").length,
    elegidas: decs.filter((d) => d.estado === "elegida").length,
    cuenta: document.querySelector(".ray-pie span")?.textContent ?? null,
    cargados,
    scrollTop: Math.round(z?.scrollTop ?? 0),
    alFondo: z ? z.scrollHeight - z.scrollTop - z.clientHeight < 6 : false,
    pisaTexto,
    desborde: document.documentElement.scrollWidth > innerWidth,
    fijada: fij ? { texto: fij.textContent, alto: Math.round(fr.height), x: fr.left + fr.width / 2, y: fr.top + fr.height / 2, cabe: fr.left >= 0 && fr.right <= innerWidth } : null,
    dial: dial ? { paradas: dial.querySelectorAll(".ray-g").length } : null,
    tarjeta: tar
      ? {
          corta: tar.hasAttribute("data-corta"),
          estado: tar.dataset.estado,
          texto: tar.textContent,
          elegidasDom: tar.querySelectorAll(".vd-op[data-elegida]").length,
          fotos: fotosTar,
          ir: ir ? { alto: Math.round(ir.height), x: ir.left + ir.width / 2, y: ir.top + ir.height / 2 } : null,
          cabe: tr.left >= 0 && tr.right <= innerWidth && tr.top >= 0 && tr.bottom <= innerHeight,
        }
      : null,
    vuelta: vta ? { texto: vta.textContent, alto: Math.round(vr.height), x: vr.left + vr.width / 2, y: vr.top + vr.height / 2 } : null,
    zona: zr ? { left: zr.left, right: zr.right, top: zr.top, bottom: zr.bottom, height: zr.height } : null,
  };
};

// --- 1. Celular 412×915, oscuro, español (con GIF opcional) ---
const cuadrosDir = gif ? carpetaTemporal("trama-rayitas-gif-") : null;
let cuadroN = 0;
const grabarCuadro = async (a, repetir = 1) => {
  if (!cuadrosDir) return;
  const f0 = path.join(cuadrosDir, `f-${String(cuadroN++).padStart(3, "0")}.png`);
  await a.capturaPng(f0);
  for (let i = 1; i < repetir; i++) {
    const fi = path.join(cuadrosDir, `f-${String(cuadroN++).padStart(3, "0")}.png`);
    execFileSync("cp", [f0, fi]);
  }
};

const a = await abrir({ ancho: 412, alto: 915, mobile: true, idioma: "es", tema: "oscuro" });
try {
  const listo = await a.hasta(() => document.querySelectorAll(".ray-d").length === 6 && !!document.querySelector(".ray-fijada"), 100);
  ok(!!listo, "celu 412: aparecen las 6 decisiones en la barra derecha y el renglón fijado arriba");
  let st = await a.en(info);
  ok(st.movil && st.pointerEvents === "none" && !st.pisaTexto && !st.desborde, `celu 412: barra derecha no tapa texto ni desborda (pisa=${st.pisaTexto}, desborde=${st.desborde})`);
  ok(st.espera === 1 && st.elegidas === 5 && st.cargados < 60, `celu 412: 1 rombo que espera y 5 ya elegidas con sólo ${st.cargados} mensajes cargados`);
  ok(st.fijada && st.fijada.alto >= 44 && st.fijada.cabe && /Te espera una decisión/.test(st.fijada.texto), `celu 412: renglón fijado arriba mide ${st.fijada?.alto} px y cabe`);
  await a.foto("celu-reposo-oscuro");
  await grabarCuadro(a, 6);

  // Apoyar en el borde derecho y correr, sin esperar: la barra lleva el chat desde el primer movimiento y dice dónde estás.
  const scrollAntes = st.scrollTop;
  const yScroll0 = Math.round(st.zona.top + st.zona.height * 0.4);
  // Se suelta lejos de toda decisión: encima de una se abre su tarjeta, y unos pocos píxeles de diferencia alcanzan para caer ahí.
  const lejosDeTodas = (y) => Math.min(...st.decs.map((d) => Math.abs(d.y - y)));
  const recorrido = Array.from({ length: 21 }, (_, i) => 140 + i * 5).reduce((m, d) => (lejosDeTodas(yScroll0 + d) > lejosDeTodas(yScroll0 + m) ? d : m));
  ok(lejosDeTodas(yScroll0 + recorrido) > 20, `celu 412: hay dónde soltar lejos de las decisiones (a ${Math.round(lejosDeTodas(yScroll0 + recorrido))} px)`);
  await a.dedo.apoyar(398, yScroll0);
  for (let i = 1; i <= 10; i++) {
    await a.dedo.mover(398, yScroll0 + (i * recorrido) / 10);
    await espera(16);
  }
  await espera(60);
  st = await a.en(info);
  ok(!!st.dial && st.tarjeta?.corta && st.tarjeta.texto.length > 8, `celu 412: correr el dedo sin esperar ya lleva la barra (scroll ${scrollAntes} → ${st.scrollTop}, «${st.tarjeta?.texto.slice(0, 40)}»)`);
  await a.dedo.levantar();
  await a.hasta(() => !document.querySelector(".ray-dial"), 40);
  await a.hasta(() => !document.querySelector(".ray-tarjeta"), 60);
  // Deslizamiento horizontal inmediato desde el borde derecho: tampoco abre el dial (y si trajo Misión, volvemos al chat).
  await a.dedo.apoyar(396, yScroll0);
  for (let i = 1; i <= 8; i++) {
    await a.dedo.mover(396 - i * 18, yScroll0);
    await espera(16);
  }
  await a.dedo.levantar();
  await espera(350);
  // En una máquina lenta la vista previa del paso anterior puede estar todavía yéndose, y Misión tardar en entrar.
  await a.hasta(() => !document.querySelector(".ray-dial") && !document.querySelector(".ray-tarjeta") && !document.getAnimations().some((x) => x.playState === "running" && Number.isFinite(x.effect?.getComputedTiming().endTime)), 40);
  st = await a.en(info);
  ok(!st.dial && !st.tarjeta, "celu 412: deslizar de costado desde el borde no abre el dial ni la tarjeta");
  if (await a.en(() => document.querySelector(".app")?.hasAttribute("data-mision"))) {
    await a.en(() => history.back());
    await a.hasta(() => !document.querySelector(".app")?.hasAttribute("data-mision"), 40);
    await espera(350);
  }
  // Lo mismo con la ventana ocupada justo al apoyar (un teléfono lento): el dedo se movió enseguida, así que no estuvo quieto.
  await a.dedo.apoyar(396, yScroll0);
  const ocupada = a.en(() => {
    const fin = performance.now() + 400;
    while (performance.now() < fin);
  });
  const corrida = [];
  for (let i = 1; i <= 8; i++) {
    corrida.push(a.dedo.mover(396 - i * 18, yScroll0));
    await espera(12);
  }
  await ocupada;
  await Promise.all(corrida);
  const dialOcupada = await a.en(() => !!document.querySelector(".ray-dial"));
  await a.dedo.levantar();
  await espera(350);
  st = await a.en(info);
  ok(!dialOcupada && !st.tarjeta, "celu 412: con la ventana ocupada, deslizar de costado tampoco abre el dial ni la tarjeta");
  await a.hasta(() => !document.getAnimations().some((x) => x.playState === "running" && Number.isFinite(x.effect?.getComputedTiming().endTime)), 40);
  if (await a.en(() => document.querySelector(".app")?.hasAttribute("data-mision"))) {
    await a.en(() => history.back());
    await a.hasta(() => !document.querySelector(".app")?.hasAttribute("data-mision"), 40);
    await espera(350);
  }
  // Volver al fondo para el resto de la prueba.
  await a.en(() => {
    const z = document.querySelector(".conv-zona");
    z.scrollTop = z.scrollHeight;
  });
  await espera(200);

  // Apoyar el dedo un instante -> se abre el dial; correr en vertical -> muestra cada parada; soltar sobre la portada (con fotos, sin cargar) -> tarjeta entera.
  st = await a.en(info);
  const decPortada = st.decs.find((d) => /portada/i.test(d.label));
  ok(!!decPortada, "celu 412: está la marca de la decisión de portada (no cargada)");
  const xDedo = 398;
  const yInicio = Math.round(st.zona.bottom - 50);
  await a.dedo.apoyar(xDedo, yInicio);
  await espera(220);
  const dialAbrio = await a.hasta(() => !!document.querySelector(".ray-dial") && !!document.querySelector(".ray-tarjeta[data-corta]"), 40);
  st = await a.en(info);
  ok(!!dialAbrio && st.dial.paradas > 3 && st.tarjeta?.corta && st.tarjeta.cabe, `celu 412: al apoyar se abre el dial (${st.dial?.paradas} paradas) con la vista previa`);
  await grabarCuadro(a, 4);
  const scrollDial0 = st.scrollTop;

  // Correr el dedo en vertical hasta la decisión de portada (no cargada) pasando por la que espera.
  for (let i = 1; i <= 12; i++) {
    const yy = yInicio + ((decPortada.y - yInicio) * i) / 12;
    await a.dedo.mover(xDedo, yy);
    await espera(45);
    if (i === 3 || i === 7 || i === 11) await grabarCuadro(a, 2);
  }
  await a.foto("celu-dial-oscuro");
  await grabarCuadro(a, 4);
  st = await a.en(info);
  ok(st.scrollTop < scrollDial0 - 200, `celu 412: el chat se mueve con el dedo (${scrollDial0} → ${st.scrollTop})`);
  ok(/portada/i.test(st.tarjeta?.texto ?? ""), `celu 412: en la parada de portada la vista previa muestra la pregunta`);

  // Soltar sobre la decisión -> queda la tarjeta entera con las 3 opciones con fotos y la elegida marcada.
  await a.dedo.levantar();
  await a.hasta(() => {
    const tar = document.querySelector(".ray-tarjeta:not([data-corta])");
    if (!tar || tar.getAnimations().length > 0) return false;
    const imgs = [...tar.querySelectorAll("img")];
    return imgs.length === 3 && imgs.every((im) => im.complete && im.naturalWidth > 0);
  }, 80);
  st = await a.en(info);
  ok(
    !st.dial &&
      st.tarjeta &&
      !st.tarjeta.corta &&
      st.tarjeta.cabe &&
      st.tarjeta.fotos.length === 3 &&
      st.tarjeta.fotos.every((f) => f.ok) &&
      st.tarjeta.elegidasDom === 1 &&
      /Elegiste La azul/.test(st.tarjeta.texto) &&
      st.tarjeta.ir?.alto >= 44,
    `celu 412: al soltar en la decisión se ven las 3 fotos, la elegida y «Ir al mensaje» (${st.tarjeta?.fotos.length} fotos, botón ${st.tarjeta?.ir?.alto} px)`,
  );
  await a.foto("celu-decision-elegida-oscuro");
  await grabarCuadro(a, 8);

  // Tocar «Ir al mensaje» -> carga lo anterior sin saltos y llega a esa decisión.
  await a.tocar(st.tarjeta.ir.x, st.tarjeta.ir.y);
  const llegoPortada = await a.hasta(() => {
    const z = document.querySelector(".conv-zona");
    const zr = z.getBoundingClientRect();
    return [...document.querySelectorAll(".pq-hilo")].some((el) => {
      if (!/portada/i.test(el.textContent)) return false;
      const r = el.getBoundingClientRect();
      return r.top >= zr.top - 10 && r.top <= zr.top + 140;
    });
  }, 100);
  ok(!!llegoPortada, "celu 412: «Ir al mensaje» en una decisión sin cargar la trae y cae justo en ella");
  const enSuLugar = () => {
    const z = document.querySelector(".conv-zona");
    const zr = z.getBoundingClientRect();
    const fij = document.querySelector(".ray-fijada")?.getBoundingClientRect();
    return [...document.querySelectorAll(".pq-hilo")].some((el) => {
      const r = el.getBoundingClientRect();
      return /portada/i.test(el.textContent) && r.top >= (fij ? fij.bottom : zr.top) && r.top - zr.top < 110;
    });
  };
  // Primero que termine de llegar (lento, tarda más) y recién ahí medir que no se mueva.
  await a.hasta(enSuLugar, 60);
  await espera(400);
  const sigueAhi = await a.en(enSuLugar);
  ok(sigueAhi, "celu 412: a los 400 ms sigue quieta en esa decisión, sin saltos y sin que la tape el renglón fijado");
  await grabarCuadro(a, 6);

  // Botón «Volver donde estabas» vuelve al fondo.
  st = await a.en(info);
  ok(!!st.vuelta && st.vuelta.alto >= 44, `celu 412: aparece «Volver donde estabas» (${st.vuelta?.alto} px)`);
  if (st.vuelta) {
    await a.tocar(st.vuelta.x, st.vuelta.y);
    await espera(250);
    st = await a.en(info);
    ok(st.alFondo && !st.vuelta, "celu 412: tocar «Volver donde estabas» devuelve al fondo");
    await grabarCuadro(a, 5);
  }

  // Tocar el renglón fijado arriba -> lleva a la decisión pendiente y muestra sus 3 fotos y opciones.
  await a.hasta(() => !!document.querySelector(".ray-fijada"), 40);
  st = await a.en(info);
  ok(!!st.fijada, "celu 412: al volver al fondo vuelve el renglón fijado de la decisión que espera");
  if (st.fijada) {
    await a.tocar(st.fijada.x, st.fijada.y);
    await a.hasta(() => {
      const tar = document.querySelector('.ray-tarjeta[data-estado="espera"]:not([data-corta])');
      if (!tar) return false;
      const imgs = [...tar.querySelectorAll("img")];
      return imgs.length === 3 && imgs.every((im) => im.complete && im.naturalWidth > 0);
    }, 80);
    st = await a.en(info);
    ok(
      st.tarjeta?.estado === "espera" &&
        st.tarjeta.fotos.length === 3 &&
        st.tarjeta.fotos.every((f) => f.ok) &&
        /avisos/i.test(st.tarjeta.texto) &&
        !st.fijada,
      "celu 412: tocar el renglón fijado lleva a la decisión que espera con sus 3 fotos y esconde el renglón",
    );
    await a.foto("celu-decision-espera-oscuro");
    await grabarCuadro(a, 8);
    // Atrás cierra la tarjeta sin salir del chat.
    await a.en(() => history.back());
    await a.hasta(() => !document.querySelector(".ray-tarjeta"), 40);
    ok(await a.en(() => !document.querySelector(".ray-tarjeta") && !!document.querySelector(".conv-zona")), "celu 412: Atrás cierra la tarjeta de decisión sin cerrar el chat");
  }

  // Apoyar, mover sobre un mensaje común (lejos de los rombos de decisión) y soltar -> va directo ahí.
  st = await a.en(info);
  const yLibre = (() => {
    for (let y = Math.round(st.zona.top + 80); y < st.zona.bottom - 80; y += 16) {
      if (st.decs.every((d) => Math.abs(d.y - y) > 28)) return y;
    }
    return Math.round(st.zona.top + 30);
  })();
  await a.dedo.apoyar(xDedo, yLibre);
  await espera(220);
  await a.hasta(() => !!document.querySelector(".ray-dial"), 40);
  await a.dedo.mover(xDedo, yLibre - 4);
  await espera(100);
  const textoMsg = await a.en(() => document.querySelector(".ray-tarjeta[data-corta]")?.textContent ?? "");
  await a.dedo.levantar();
  await a.hasta(() => !document.querySelector(".ray-dial"), 40);
  await espera(400);
  st = await a.en(info);
  ok(!st.tarjeta && !st.alFondo && /Pedido \d+/.test(textoMsg), `celu 412: soltar en un mensaje va directo ahí («${textoMsg.slice(0, 32)}»)`);
} finally {
  await a.cerrar();
}

// Armar el GIF del celular con Pillow si se pidió.
if (gif && cuadrosDir) {
  execFileSync(
    "python3",
    [
      "-c",
      `
import glob, sys
from PIL import Image
files = sorted(glob.glob(sys.argv[1] + "/*.png"))
imgs = [Image.open(f).convert("P", palette=Image.ADAPTIVE, colors=128) for f in files]
imgs[0].save(sys.argv[2], save_all=True, append_images=imgs[1:], duration=180, loop=0, optimize=True)
print(f"GIF {sys.argv[2]}: {len(imgs)} cuadros")
`,
      cuadrosDir,
      gif,
    ],
    { stdio: "inherit" },
  );
  rmSync(cuadrosDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

// SOLO=1: nada más que el celular en español, para repetir rápido lo de los gestos.
if (process.env.SOLO === "1") {
  console.log(fallas ? `${fallas} fallas` : "todo bien");
  process.exit(fallas ? 1 : 0);
}

// --- 2. Celular 412×915, claro, inglés ---
const b = await abrir({ ancho: 412, alto: 915, mobile: true, idioma: "en", tema: "claro" });
try {
  await b.hasta(() => document.querySelectorAll(".ray-d").length === 6 && !!document.querySelector(".ray-fijada"), 100);
  let st = await b.en(info);
  ok(st.fijada && /A decision is waiting for you/.test(st.fijada.texto) && !st.desborde, "celu claro en: renglón fijado en inglés y sin desborde");
  const decPortada = st.decs.find((d) => /portada/i.test(d.label));
  await b.tocar(398, decPortada.y);
  await b.hasta(() => !!document.querySelector(".ray-tarjeta:not([data-corta]) img"), 80);
  await espera(250);
  st = await b.en(info);
  ok(st.tarjeta && /You chose La azul/.test(st.tarjeta.texto) && /Go to message/.test(st.tarjeta.texto) && st.tarjeta.cabe, "celu claro en: tarjeta en inglés con «You chose» y «Go to message»");
  await b.foto("celu-claro-en");
} finally {
  await b.cerrar();
}

// --- 3. PC 1600×950, oscuro, español ---
const c = await abrir({ ancho: 1600, alto: 950, mobile: false, idioma: "es", tema: "oscuro" });
try {
  await c.hasta(() => document.querySelectorAll(".ray-d").length === 6 && !!document.querySelector(".ray-fijada"), 100);
  let st = await c.en(info);
  ok(!st.movil && st.cuenta === "306 / 306" && st.espera === 1 && st.elegidas === 5 && st.cargados < 60, `PC oscuro es: 306 paradas (6 decisiones, ${st.cargados} cargados)`);
  const decPortada = st.decs.find((d) => /portada/i.test(d.label));
  await c.clic(decPortada.x, decPortada.y);
  await c.hasta(() => {
    const tar = document.querySelector(".ray-tarjeta:not([data-corta])");
    if (!tar) return false;
    const imgs = [...tar.querySelectorAll("img")];
    return imgs.length === 3 && imgs.every((im) => im.complete && im.naturalWidth > 0);
  }, 80);
  st = await c.en(info);
  ok(st.tarjeta && st.tarjeta.fotos.length === 3 && st.tarjeta.elegidasDom === 1 && /Elegiste La azul/.test(st.tarjeta.texto) && st.tarjeta.cabe, "PC oscuro es: clic en decisión abre la tarjeta con las 3 fotos y la elegida");
  await c.foto("pc-oscuro-es");
  await c.clic(st.tarjeta.ir.x, st.tarjeta.ir.y);
  const llego = await c.hasta(() => [...document.querySelectorAll(".pq-hilo")].some((el) => /portada/i.test(el.textContent) && el.getBoundingClientRect().top < 240), 100);
  ok(!!llego, "PC oscuro es: «Ir al mensaje» trae lo no cargado y cae en la decisión");
} finally {
  await c.cerrar();
}

// --- 4. PC 1600×950, claro, inglés ---
const d = await abrir({ ancho: 1600, alto: 950, mobile: false, idioma: "en", tema: "claro" });
try {
  await d.hasta(() => document.querySelectorAll(".ray-d").length === 6 && !!document.querySelector(".ray-fijada"), 100);
  let st = await d.en(info);
  ok(st.fijada && /A decision is waiting for you/.test(st.fijada.texto), "PC claro en: renglón fijado en inglés");
  const decEspera = st.decs.find((x) => x.estado === "espera");
  await d.clic(decEspera.x, decEspera.y);
  await d.hasta(() => {
    const tar = document.querySelector(".ray-tarjeta:not([data-corta])");
    if (!tar) return false;
    const imgs = [...tar.querySelectorAll("img")];
    return imgs.length === 3 && imgs.every((im) => im.complete && im.naturalWidth > 0);
  }, 80);
  st = await d.en(info);
  ok(st.tarjeta && /Waiting for you/.test(st.tarjeta.texto) && /Go to message/.test(st.tarjeta.texto) && st.tarjeta.fotos.length === 3, "PC claro en: tarjeta de decisión pendiente en inglés con sus 3 fotos");
  await d.foto("pc-claro-en");
} finally {
  await d.cerrar();
}

// --- 5. Celular, pregunta abierta en vivo (preguntada abajo, en la caja) ---
const e = await abrir({ ancho: 412, alto: 915, mobile: true, captura: "lider-preguntas", variante: "" });
try {
  await e.hasta(() => !!document.querySelector(".ray-d") && !!document.querySelector(".caja-zona .tp[data-escena]"), 100);
  let st = await e.en(info);
  ok(!st.fijada, "celu 412 en vivo: con la pregunta a la vista en la caja no se repite el renglón fijado");
  // La marca cae sobre un renglón de comando y a la altura de la manija del panel: igual abre la decisión.
  const marca = st.decs.find((x) => x.estado === "espera");
  if (marca) await e.tocar(marca.x, marca.y);
  await e.hasta(() => !!document.querySelector(".ray-tarjeta:not([data-corta]) .tp"), 40);
  st = await e.en(info);
  const mision = await e.en(() => !!document.querySelector(".app")?.hasAttribute("data-mision"));
  ok(st.tarjeta && /Marcá una opción/.test(st.tarjeta.texto) && st.tarjeta.cabe && !mision, "celu 412 en vivo: tocar la marca abre la pregunta para contestarla ahí, sin abrir Misión");
} finally {
  await e.cerrar();
}

// --- 6. Celular, 3000 mensajes (unos 20 MB) de los que sólo se leyó la cola, con la red frenada ---
const f = await abrir({ ancho: 412, alto: 915, mobile: true, variante: "rayitas-3000" });
try {
  const desde = Date.now();
  const marcas = () => document.querySelectorAll(".ray .ray-i").length > 60;
  const antesDeLlegar = !(await f.en(marcas));
  ok(!!(await f.hasta(marcas, 200)), `celu 3000: la barra representa el chat entero aunque se haya leído sólo la cola (${antesDeLlegar ? `${Date.now() - desde} ms más desde que se mira` : "ya estaba lista"})`);
  let st = await f.en(info);
  const cargados = st.cargados;
  const y0 = Math.round(st.zona.bottom - 40);
  const y1 = Math.round(st.zona.top + st.zona.height * 0.35);
  // Desde bien adentro (x=364): en Android el borde es del Atrás.
  await f.dedo.apoyar(364, y0);
  for (let i = 1; i <= 10; i++) {
    await f.dedo.mover(364, y0 + ((y1 - y0) * i) / 10);
    await espera(16);
  }
  await espera(80);
  st = await f.en(info);
  const dicho = /Pedido (\d+)/.exec(st.tarjeta?.texto ?? "")?.[1];
  ok(!!dicho && Number(dicho) < 500 && /\d\d:\d\d/.test(st.tarjeta.texto) && st.cargados === cargados, `celu 3000: en un tramo sin cargar se lee el mensaje y la fecha («${st.tarjeta?.texto.slice(0, 60)}»)`);
  await f.foto("celu-3000-dedo");
  await f.dedo.levantar();
  const t0 = Date.now();
  const lugar = (n) => {
    const z = document.querySelector(".conv-zona").getBoundingClientRect();
    const e = [...document.querySelectorAll(".conv > .yo")].find((x) => x.textContent.includes(`Pedido ${n}:`));
    return e ? Math.round(e.getBoundingClientRect().top - z.top) : null;
  };
  await f.hasta((n) => [...document.querySelectorAll(".conv > .yo")].some((x) => x.textContent.includes(`Pedido ${n}:`)), 400, dicho);
  const tardo = Date.now() - t0;
  // Que termine de acomodarse lo recién traído (en una máquina lenta tarda más): tres medidas iguales seguidas, con tope.
  let a1 = await f.en(lugar, dicho);
  for (let i = 0, iguales = 0; i < 30 && iguales < 3; i++) {
    await espera(50);
    const ahora = await f.en(lugar, dicho);
    iguales = ahora === a1 ? iguales + 1 : 0;
    a1 = ahora;
  }
  await espera(700);
  const a2 = await f.en(lugar, dicho);
  ok(a1 !== null && a1 >= 0 && a1 < 160 && Math.abs(a1 - a2) <= 2, `celu 3000: al soltar trae el tramo (${tardo} ms) y queda en el Pedido ${dicho}, sin saltar después (${a1} → ${a2} px)`);
  await f.foto("celu-3000-llego");
  // De costado, desde la misma franja, sigue abriendo Misión.
  const ym = Math.round(st.zona.top + st.zona.height * 0.6);
  await f.dedo.apoyar(364, ym);
  for (let i = 1; i <= 12; i++) {
    await f.dedo.mover(364 - i * 24, ym + i);
    await espera(16);
  }
  await f.dedo.levantar();
  ok(!!(await f.hasta(() => document.querySelector(".app")?.hasAttribute("data-mision"), 40)), "celu 3000: deslizar de costado desde la franja de la barra sigue abriendo el costado");
} finally {
  await f.cerrar();
}

// --- 7. Medición de agarres en el celular (distancias × quieto/inercia × recto/torcido × texto/código) y toques en el borde ---
const g = await abrir({ ancho: 412, alto: 915, mobile: true, idioma: "es", tema: "oscuro" });
try {
  await g.hasta(() => document.querySelectorAll(".ray-d").length === 6, 100);
  // Inyectar un bloque de código realista (`.codigo > pre` ancho y alto) en el medio de lo cargado para medir agarres sobre código.
  await g.en(() => {
    const els = [...document.querySelectorAll(".conv > .el")];
    const medio = els[Math.floor(els.length / 2)];
    if (!medio) return;
    const caja = document.createElement("div");
    caja.className = "codigo";
    caja.dataset.pruebaCodigo = "1";
    const h = document.createElement("div");
    h.className = "codigo-h";
    h.innerHTML = "<span>ts</span>";
    const pre = document.createElement("pre");
    const linea = "export function calcularTramo(indice: number, acumulado: number, limiteMaximo: number): number { return Math.min(limiteMaximo, indice * 16 + acumulado); }";
    pre.textContent = Array.from({ length: 18 }, (_, i) => `// línea ${String(i + 1).padStart(2, "0")}\n${linea}`).join("\n");
    caja.append(h, pre);
    medio.append(caja);
  });

  const distancias = [4, 14, 24, 40, 52];
  const escenarios = [
    { nombre: "quieto/recto/texto", inercia: false, torcido: false, codigo: false },
    { nombre: "quieto/torcido/texto", inercia: false, torcido: true, codigo: false },
    { nombre: "inercia/recto/texto", inercia: true, torcido: false, codigo: false },
    { nombre: "inercia/torcido/texto", inercia: true, torcido: true, codigo: false },
    { nombre: "quieto/recto/codigo", inercia: false, torcido: false, codigo: true },
    { nombre: "quieto/torcido/codigo", inercia: false, torcido: true, codigo: true },
    { nombre: "inercia/recto/codigo", inercia: true, torcido: false, codigo: true },
    { nombre: "inercia/torcido/codigo", inercia: true, torcido: true, codigo: true },
  ];

  const limpiarEstado = async () => {
    await g.en(() => {
      document.querySelector(".ray-cerrar")?.click();
    });
    if (await g.en(() => document.querySelector(".app")?.hasAttribute("data-mision"))) {
      await g.en(() => history.back());
      await g.hasta(() => !document.querySelector(".app")?.hasAttribute("data-mision"), 40);
      await espera(260);
    }
    await g.hasta(() => !document.querySelector(".ray-dial") && !document.querySelector(".ray-tarjeta"), 30);
  };

  const envion = async (x, y0) => {
    const t0 = Date.now() / 1000;
    const mandar = (type, xx, yy, dt) =>
      g.cdp("Input.dispatchTouchEvent", {
        type,
        touchPoints: xx === undefined ? [] : [{ x: Math.round(xx), y: Math.round(yy), id: 0 }],
        timestamp: t0 + dt,
      });
    await mandar("touchStart", x, y0, 0);
    for (let i = 1; i <= 6; i++) await mandar("touchMove", x, y0 + i * 55, i * 0.01);
    await mandar("touchEnd", undefined, undefined, 0.065);
  };

  const prepararZona = async (codigo, inercia) => {
    await limpiarEstado();
    const pos = await g.en((esCod, conInercia) => {
      const z = document.querySelector(".conv-zona");
      const zr = z.getBoundingClientRect();
      if (esCod) {
        const pre = document.querySelector('[data-prueba-codigo="1"] pre');
        const pr = pre.getBoundingClientRect();
        // Si viene un envión hacia arriba (dedo baja), dejar el código un poco más abajo para que siga bajo el dedo durante la inercia.
        const objetivo = zr.top + zr.height * (conInercia ? 0.2 : 0.5) - pr.height / 2;
        z.scrollTop += pr.top - objetivo;
      } else {
        z.scrollTop = Math.round((z.scrollHeight - z.clientHeight) * 0.8);
      }
      const r2 = z.getBoundingClientRect();
      const pre2 = esCod ? document.querySelector('[data-prueba-codigo="1"] pre')?.getBoundingClientRect() : null;
      return {
        right: r2.right,
        top: r2.top,
        bottom: r2.bottom,
        height: r2.height,
        scrollTop: z.scrollTop,
        yPre: pre2 ? Math.max(r2.top + 80, Math.min(r2.bottom - 80, (pre2.top + pre2.bottom) / 2)) : null,
      };
    }, codigo, inercia);
    await espera(40);
    return pos;
  };

  const resultados = [];
  let inerciasVistas = 0;
  let inerciasTotales = 0;

  for (const esc of escenarios) {
    for (const d of distancias) {
      const pos = await prepararZona(esc.codigo, esc.inercia);
      let y0 = esc.codigo && pos.yPre ? Math.round(pos.yPre) : Math.round(pos.top + pos.height * 0.58);
      if (esc.inercia) {
        inerciasTotales++;
        // Envión rápido en el centro del chat para dejarlo andando por inercia.
        await envion(160, Math.round(pos.top + pos.height * 0.28));
        const s0 = await g.en(() => document.querySelector(".conv-zona").scrollTop);
        await espera(30);
        const s1 = await g.en(() => {
          const z = document.querySelector(".conv-zona");
          const zr = z.getBoundingClientRect();
          const pre = document.querySelector('[data-prueba-codigo="1"] pre')?.getBoundingClientRect();
          return {
            st: z.scrollTop,
            yPre: pre ? Math.max(zr.top + 140, Math.min(zr.bottom - 60, (pre.top + pre.bottom) / 2)) : null,
          };
        });
        if (Math.abs(s1.st - s0) >= 4) inerciasVistas++;
        if (esc.codigo && s1.yPre) y0 = Math.round(s1.yPre);
      }

      const x0 = Math.round(pos.right - d);
      await g.dedo.apoyar(x0, y0);
      if (esc.torcido) {
        // Primeros 8 px más de costado que hacia abajo, después vertical.
        await g.dedo.mover(x0 - 4, y0 - 2);
        await espera(16);
        await g.dedo.mover(x0 - 8, y0 - 4);
        await espera(16);
        for (let i = 1; i <= 10; i++) {
          await g.dedo.mover(x0 - 8, y0 - 4 - i * 14);
          await espera(16);
        }
      } else {
        // Arranca con pasos chicos (como un dedo real a 60/120 Hz) y sigue vertical.
        await g.dedo.mover(x0, y0 - 2);
        await espera(12);
        await g.dedo.mover(x0, y0 - 6);
        await espera(12);
        for (let i = 1; i <= 10; i++) {
          await g.dedo.mover(x0, y0 - 6 - i * 14);
          await espera(16);
        }
      }
      await espera(50);
      const agarro = await g.en(() => !!document.querySelector(".ray-dial") && !document.querySelector(".app")?.hasAttribute("data-mision"));
      await g.dedo.levantar();
      await espera(140);
      resultados.push({ esc: esc.nombre, d, agarro });
    }
  }

  console.log(`--- Medición de agarres (inercia activa en ${inerciasVistas}/${inerciasTotales}) ---`);
  for (const d of distancias) {
    const deD = resultados.filter((r) => r.d === d);
    const n = deD.filter((r) => r.agarro).length;
    const fallados = deD.filter((r) => !r.agarro).map((r) => r.esc);
    console.log(`  a ${String(d).padStart(2, " ")} px: ${n}/${deD.length}${fallados.length ? ` (falló: ${fallados.join(", ")})` : ""}`);
  }
  const margen = resultados.filter((r) => r.d <= 24);
  const adentro = resultados.filter((r) => r.d > 24);
  const okMargen = margen.filter((r) => r.agarro).length;
  const okAdentro = adentro.filter((r) => r.agarro).length;
  console.log(`  TOTAL margen (4,14,24): ${okMargen}/${margen.length} | adentro (40,52): ${okAdentro}/${adentro.length} | general: ${okMargen + okAdentro}/${resultados.length}`);
  ok(okMargen === margen.length, `celu 412 agarres: en el margen (4, 14 y 24 px) agarran todos (${okMargen}/${margen.length})`);

  // Toque corto en el margen derecho con la barra a la vista: lejos de la pestaña NO abre Misión; en la pestaña SÍ; deslizar SÍ.
  await limpiarEstado();
  const stBorde = await g.en(info);
  const yLejos = (() => {
    const medio = (stBorde.zona.top + stBorde.zona.bottom) / 2;
    for (let y = Math.round(stBorde.zona.top + 80); y < stBorde.zona.bottom - 80; y += 16) {
      if (Math.abs(y - medio) > 90 && stBorde.decs.every((dec) => Math.abs(dec.y - y) > 30)) return y;
    }
    return Math.round(stBorde.zona.top + 80);
  })();
  await g.tocar(Math.round(stBorde.zona.right - 8), yLejos, 30);
  await espera(250);
  const abrioLejos = await g.en(() => !!document.querySelector(".app")?.hasAttribute("data-mision"));
  ok(!abrioLejos, "celu 412 borde: toque corto en el margen derecho lejos de la pestaña no abre Misión cuando está la barra");
  if (abrioLejos) await limpiarEstado();

  // Toque corto a la altura de la pestaña (lejos de una decisión) sigue abriendo Misión.
  const yPestana = (() => {
    const medio = Math.round((stBorde.zona.top + stBorde.zona.bottom) / 2);
    for (const off of [0, -24, 24, -36, 36]) {
      if (stBorde.decs.every((dec) => Math.abs(dec.y - (medio + off)) > 22)) return medio + off;
    }
    return medio;
  })();
  await g.tocar(Math.round(stBorde.zona.right - 10), yPestana, 30);
  const abrioPestana = !!(await g.hasta(() => document.querySelector(".app")?.hasAttribute("data-mision"), 40));
  ok(abrioPestana, "celu 412 borde: tocar la pestaña derecha sigue abriendo Misión");
  await limpiarEstado();

  // Deslizar de costado desde el margen derecho (a 8 px del borde) sigue abriendo Misión.
  const xDes = Math.round(stBorde.zona.right - 8);
  await g.dedo.apoyar(xDes, yLejos);
  for (let i = 1; i <= 10; i++) {
    await g.dedo.mover(xDes - i * 24, yLejos);
    await espera(16);
  }
  await g.dedo.levantar();
  const abrioDesl = !!(await g.hasta(() => document.querySelector(".app")?.hasAttribute("data-mision"), 40));
  ok(abrioDesl, "celu 412 borde: deslizar de costado desde el margen derecho (8 px) sigue abriendo Misión");
  await limpiarEstado();
} finally {
  await g.cerrar();
}

// --- 8. Chat corto sin barra: toque en el margen derecho lejos de la pestaña sigue abriendo Misión ---
const h = await abrir({ ancho: 412, alto: 915, mobile: true, captura: "lider-formato", variante: "" });
try {
  await espera(300);
  const stCorto = await h.en(info);
  ok(!stCorto.hay, "celu 412 chat corto: no aparece la barra de rayitas");
  const yLejos = Math.round(stCorto.zona.top + 80);
  await h.tocar(Math.round(stCorto.zona.right - 8), yLejos, 30);
  const abrioCorto = !!(await h.hasta(() => document.querySelector(".app")?.hasAttribute("data-mision"), 40));
  ok(abrioCorto, "celu 412 chat corto: sin barra, tocar el margen derecho lejos de la pestaña sigue abriendo Misión");
} finally {
  await h.cerrar();
}

console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
