#!/usr/bin/env node
// Una pregunta con fotos en «Te necesita», con las medidas que la rompían: una foto muy ancha de la pregunta (1440x364), una muy alta por opción
// (1440x2934) y el contexto desplegado. Mide que nada de la bandeja se monte sobre el campo, lo que corre ni la caja, que a todas las opciones se
// llegue deslizando con el dedo, que tocar una foto sólo la agrande, que tocar la opción la marque y «Enviar» la mande, y que el lugar de una foto que tarda no salte. En 412 y 360 px, con el teclado del
// celular abierto y en la PC; con 2 a 4 opciones, con y sin fotos. Datos de muestra: no toca nada de la persona.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-pregunta-fotos.mjs
// También las formas: paradas, acostadas y mezcladas, a 360, 412 (un renglón por opción) y PC, en español y en inglés; contestar en la caja pliega la bandeja; y sin medida el acomodo cambia una sola vez.
// Y con foto sólo en algunas: ninguna opción se estira, y en la PC la foto va al costado de la que se mira.
// El caso real (`laminas-3`): tres láminas 1:5,6 y foto general; las opciones se ven sin deslizar y un texto de 12 renglones se lee entero.
// En la PC (1920, 1366 y 1100 de ancho) con 2 a 4 opciones, verticales, apaisadas, mezcladas y una sin foto: los nombres enteros, en orden
// A, B, C, sin deslizar.
//   SOLO=caso         sólo el caso real (con FOTOS deja celu-*.png y pc*.png)
//   SOLO=pc           sólo las medidas de nombres (con VER=1 las imprime)
//   SOLO=larga        sólo la tanda del título larguísimo, deslizada con el dedo (con FOTOS deja larga-*.png)
//   PARTE=1/2         corre una de cada dos (las partes, a la vez)
//   FOTOS=<carpeta>   además deja las capturas despues-*.png (con ANTES=1, sólo antes-*.png)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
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
// Las fotos de las muestras con forma: GIF de verdad si están en esta máquina (la guardia cambia HOME, así que se busca el de la cuenta);
// si no, las inventadas de la misma medida.
const capturas = [homedir(), userInfo().homedir].map((h) => path.join(h, ".local/state/trama/capturas-anim")).find((c) => existsSync(c));
const deVerdad = {};
const poner = (ruta, archivo) => {
  const f = capturas && path.join(capturas, archivo);
  if (f && existsSync(f)) deVerdad[`/muestra/fotos/${ruta}.png`] = { tipo: "image/gif", datos: readFileSync(f).toString("base64") };
};
for (const [k, tono] of [210, 25, 140].entries()) poner(`444x768-${tono}`, `27-menus/bandeja-${"abc"[k]}.gif`);
for (const [k, tono] of [210, 25, 140, 300].entries()) poner(`898x838-${tono}`, `29-flow/flow-${[1, 2, 3, 5][k]}.gif`);
/** Las láminas del caso real, dibujadas en la página: título, dibujo y bloques, para que se vea qué recorta la miniatura. */
function pintarLaminas() {
  const hoja = (ruta, ancho, alto, titulo, tono) => {
    const c = document.createElement("canvas");
    c.width = ancho;
    c.height = alto;
    const g = c.getContext("2d");
    const caja = (y, h, luz) => {
      g.fillStyle = `hsl(${tono} 45% ${luz}%)`;
      g.fillRect(0, y, ancho, h);
    };
    caja(0, alto, 92);
    caja(0, alto * 0.17, 30);
    g.fillStyle = "white";
    g.font = `700 ${ancho / 10}px sans-serif`;
    g.fillText(titulo, ancho * 0.06, ancho * 0.14);
    g.beginPath();
    g.ellipse(ancho / 2, ancho * 0.55, ancho * 0.24, ancho * 0.3, 0, 0, 7);
    g.fill();
    g.fillStyle = `hsl(${tono} 45% 20%)`;
    for (const x of [0.4, 0.6]) g.fillRect(ancho * x - 8, ancho * 0.46, 16, 22);
    for (let k = 1; k < 6; k++) {
      caja(alto * 0.17 * k, alto * 0.15, k % 2 ? 84 : 36);
      g.fillStyle = `hsl(${tono} 45% ${k % 2 ? 40 : 88}%)`;
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.arc(ancho * (0.2 + 0.3 * i), alto * (0.17 * k + 0.075), ancho * 0.11, 0, 7);
        g.fill();
      }
    }
    window.__fotosPrueba[ruta] = { tipo: "image/png", datos: c.toDataURL("image/png").split(",")[1] };
  };
  for (const [titulo, tono] of [["B. Manta", 180], ["A. Aleta", 215], ["C. Zanco", 340], ["D. Farol", 40]]) hoja(`/muestra/fotos/400x2240-${tono}.png`, 400, 2240, titulo, tono);
  hoja("/muestra/fotos/540x1160-220.png", 540, 1160, "¿Cuál es?", 220);
}
console.log(`fotos de verdad: ${Object.keys(deVerdad).length} de 7`);
let puertos = 10200 + Math.floor(Math.random() * 500);

async function abrir(variante, { ancho, alto, mobile }, idioma = "es") {
  const tmp = carpetaTemporal("hilos-pregunta-fotos-");
  const puerto = puertos++;
  const base = { ...process.env };
  for (const k of ["ELECTRON_RUN_AS_NODE", "HILOS_MOTOR", "TRAMA_UNIDAD"]) delete base[k];
  const proc = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: {
      ...base,
      HILOS_PRUEBA: "120",
      HILOS_CAPTURA: "lider-preguntas",
      HILOS_CAPTURA_MS: "120000",
      HILOS_VARIANTE: variante,
      HILOS_IDIOMA: idioma,
      HILOS_TEMA: "oscuro",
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
  for (let i = 0; i < 200 && !url; i++) {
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
    pend.get(m.id)?.(m);
    pend.delete(m.id);
  });
  const cdp = (method, params = {}) =>
    new Promise((r) => {
      pend.set(++n, r);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, ...args) => {
    for (let i = 0; i < 160; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(50);
    }
    return null;
  };
  /** Hasta que la bandeja mida lo mismo en seis cuadros seguidos. */
  const quieta = () =>
    en(async () => {
      let antes = "";
      for (let i = 0, iguales = 0; i < 180 && iguales < 6; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const ahora = [...document.querySelectorAll(".compo, .lt-nec-zona, .lt-nec-zona *, .conv")].map((e) => e.getBoundingClientRect()).map((r) => `${r.x.toFixed(1)},${r.y.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)}`).join(";");
        iguales = ahora === antes ? iguales + 1 : 0;
        antes = ahora;
      }
    });
  const pantalla = async (w, h, celular) => {
    await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: celular });
    await quieta();
  };
  await cdp("Page.enable");
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} })); window.__fotosPrueba = ${JSON.stringify(deVerdad)}; if (${JSON.stringify(variante.startsWith("laminas"))}) document.addEventListener("DOMContentLoaded", ${pintarLaminas})` });
  await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile });
  if (mobile) await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp("Page.reload");
  await hasta(() => !!document.querySelector(".lt-nec-zona .tp-op"));
  await en(() => document.querySelector(".app")?.classList.remove("pointer-events-none"));
  const t = (type, x, y) => cdp("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
  const tocar = async (x, y) => {
    await t("touchStart", x, y);
    await t("touchEnd");
    await espera(120);
  };
  const arrastrar = async (x, y, dy) => {
    await t("touchStart", x, y);
    for (let i = 1; i <= 10; i++) {
      await t("touchMove", x, y + (dy * i) / 10);
      await espera(16);
    }
    await t("touchEnd");
    await espera(250);
  };
  const foto = async (nombre) => {
    if (!fotos) return;
    await quieta();
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  };
  const cerrar = () => {
    ws.close();
    proc.kill();
  };
  const raton = (type, x, y, extra = {}) => cdp("Input.dispatchMouseEvent", { type, x, y, ...extra });
  const clic = async (x, y) => {
    await raton("mouseMoved", x, y);
    await raton("mousePressed", x, y, { button: "left", clickCount: 1 });
    await raton("mouseReleased", x, y, { button: "left", clickCount: 1 });
    await espera(120);
  };
  const rueda = async (x, y, dy) => {
    await raton("mouseMoved", x, y);
    await raton("mouseWheel", x, y, { deltaX: 0, deltaY: dy });
    await espera(300);
  };
  const escribir = (text) => cdp("Input.insertText", { text });
  return { en, hasta, quieta, pantalla, tocar, arrastrar, clic, rueda, escribir, foto, cerrar };
}

/** Todo lo de la bandeja que se ve de verdad (recortado por lo que lo contiene), contra el campo, lo que corre y la caja. */
const medir = () => {
  const zona = document.querySelector(".lt-nec-zona");
  const rect = (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left, y: r.top, x2: r.right, y2: r.bottom };
  };
  const visto = (e) => {
    const r = rect(e);
    for (let p = e.parentElement; p; p = p.parentElement) {
      if (getComputedStyle(p).overflowY === "visible") continue;
      const c = rect(p);
      r.x = Math.max(r.x, c.x);
      r.y = Math.max(r.y, c.y);
      r.x2 = Math.min(r.x2, c.x2);
      r.y2 = Math.min(r.y2, c.y2);
    }
    return r.x2 - r.x > 1 && r.y2 - r.y > 1 ? r : null;
  };
  const campo = zona.querySelector(".tp-campo-fila");
  const caja = document.querySelector(".compo .caja");
  const fijos = [["el campo", campo], ["lo que corre", document.querySelector(".compo > .techo")], ["la caja", caja]].filter(([, e]) => e);
  const encima = [];
  for (const e of zona.querySelectorAll(".tp-q, .tp-ctx, .tp-mas, .fp-unica, .fp-marco, .tp-op")) {
    const v = visto(e);
    if (!v) continue;
    for (const [que, f] of fijos) {
      const r = rect(f);
      if (v.x < r.x2 - 1 && v.x2 > r.x + 1 && v.y < r.y2 - 1 && v.y2 > r.y + 1) encima.push(`${e.className.split(" ").at(-1)} sobre ${que}`);
    }
  }
  const libre = (e) => {
    const r = rect(e);
    const el = document.elementFromPoint((r.x + r.x2) / 2, (r.y + r.y2) / 2);
    return r.y >= 0 && r.y2 <= innerHeight + 0.5 && r.x >= 0 && r.x2 <= innerWidth + 0.5 && !!el && (e === el || e.contains(el));
  };
  // Una grilla sobre todo el campo (lejos de las puntas redondas, que no son del campo).
  const entero = (e) => {
    const r = rect(e);
    const radio = Math.min(parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, (r.y2 - r.y) / 2, (r.x2 - r.x) / 2);
    const margen = Math.max(2, radio);
    for (let i = 0; i <= 12; i++)
      for (let j = 0; j <= 4; j++) {
        const x = r.x + margen + ((r.x2 - r.x - 2 * margen) * i) / 12;
        const y = r.y + 2 + ((r.y2 - r.y - 4) * j) / 4;
        if (document.elementFromPoint(x, y) !== e) return false;
      }
    return libre(e);
  };
  return { encima: [...new Set(encima)], campo: entero(campo.querySelector("textarea")), caja: entero(caja.querySelector("textarea")), ancho: document.documentElement.scrollWidth <= innerWidth };
};

/** Las opciones a las que no se llega: se desliza lo que se desliza y el botón entero tiene que quedar a la vista y tocable. */
const inalcanzables = () => {
  const malas = [];
  for (const op of document.querySelectorAll(".lt-nec-zona .tp-op")) {
    let caja = op.parentElement;
    while (caja && !(/auto|scroll/.test(getComputedStyle(caja).overflowY) && caja.scrollHeight > caja.clientHeight + 1)) caja = caja.parentElement;
    if (caja && caja.closest(".lt-nec-zona")) caja.scrollTop += op.getBoundingClientRect().bottom - caja.getBoundingClientRect().bottom + 4;
    const r = op.getBoundingClientRect();
    // El principio y el final del botón (si es más alto que lo que se ve, alcanza con el final).
    const toca = (y) => op.contains(document.elementFromPoint((r.left + r.right) / 2, y));
    const alto = caja?.closest(".lt-nec-zona") ? caja.clientHeight : innerHeight;
    if (!toca(r.bottom - 4) || (r.height < alto - 8 && !toca(r.top + 4))) malas.push(op.textContent.slice(0, 1));
  }
  return malas;
};
const arriba = () => {
  for (const e of document.querySelectorAll(".lt-nec-zona *")) if (e.scrollTop) e.scrollTop = 0;
};
const desplegar = async (a) => {
  await a.en(() => document.querySelector('.lt-nec-zona .tp-mas[aria-expanded="false"]')?.click());
  await a.quieta();
};

async function revisar(a, donde) {
  await a.en(arriba);
  const m = await a.en(medir);
  ok(!m.encima.length, `${donde}: nada se monta sobre el campo ni la caja${m.encima.length ? ` (${m.encima.join(", ")})` : ""}`);
  ok(m.campo && m.caja && m.ancho, `${donde}: el campo y la caja, enteros a la vista${m.campo ? "" : " (falta el campo)"}${m.caja ? "" : " (falta la caja)"}${m.ancho ? "" : " (se sale de ancho)"}`);
  const pie = await a.en(() => document.querySelector(".lt-nec-zona .tp-pie").getBoundingClientRect().height);
  ok(pie < 130, `${donde}: el campo no se estira (${Math.round(pie)} px)`);
  const malas = await a.en(inalcanzables);
  ok(!malas.length, `${donde}: se llega a todas las opciones${malas.length ? ` (no se llega a ${malas.join(", ")})` : ""}`);
  const f = await a.en(medir);
  ok(!f.encima.length && f.campo && f.caja, `${donde}: y deslizada hasta el final sigue todo en su lugar`);
  await a.en(arriba);
}
const CELU = { ancho: 412, alto: 915, mobile: true };
const listas = (a) => a.hasta(() => [...document.querySelectorAll(".lt-nec-zona .fp-marco")].filter((m) => m.dataset.estado === "lista").length >= 1);

async function conFotos(n) {
  const a = await abrir(`fotos-${n}`, CELU);
  try {
    await listas(a);
    await desplegar(a);
    const que = `${n} con fotos`;
    if (process.env.ANTES) {
      if (n === 3) await a.foto("antes");
      return;
    }
    await revisar(a, `${que}, 412`);
    if (n === 3) {
      const anchos = await a.en(() => {
        const g = [...document.querySelectorAll(".conv > .el")].at(-1);
        const con = (html) => {
          const s = document.createElement("span");
          s.innerHTML = html;
          g.append(s);
          const w = g.getBoundingClientRect().width;
          s.remove();
          return Math.round(w);
        };
        return [con('<span class="img-local" data-estado="cargando">…</span>'), con('<button class="img-local"><img alt=""></button>')];
      });
      ok(anchos[0] === anchos[1], `el globo con una imagen mide lo mismo antes y después de que llegue (${anchos.join(" y ")} px)`);
      await a.foto("despues-412");
      const p = await a.en(() => {
        const r = document.querySelector(".lt-nec-zona .fp-unica").getBoundingClientRect();
        return { x: (r.left + r.right) / 2, y: r.top + 10 };
      });
      const sobra = await a.en(() => { const r = document.querySelector(".lt-nec-zona .tp-rollo"); return r.scrollHeight - r.clientHeight; });
      await a.arrastrar(p.x, p.y, -160);
      if (sobra > 60) ok(await a.en(() => document.querySelector(".lt-nec-zona .tp-rollo").scrollTop > 40), `${que}: se desliza con el dedo, también desde una foto`);
      ok(await a.en(() => new Set([...document.querySelectorAll(".lt-nec-zona .fp-op > .fp-marco")].map((e) => Math.round(e.getBoundingClientRect().width))).size === 1), `${que}: las fotos de las opciones, todas del mismo ancho`);
      const malas = await a.en(recortadas);
      ok(!malas.length, `${que}: las fotos de las opciones, enteras y sin franjas${malas.length ? ` (${malas.join(", ")})` : ""}`);
    }
    await a.pantalla(360, 740, true);
    await revisar(a, `${que}, 360`);
    if (n === 3) await a.foto("despues-360");
    // El teclado: se toca el campo propio y la ventana mide menos.
    for (const [w, alto, bajo] of [[360, 740, 420], [412, 915, 560]]) {
      await a.pantalla(w, alto, true);
      await a.en(() => document.querySelector(".lt-nec-zona .tp-campo").focus());
      await a.pantalla(w, bajo, true);
      await revisar(a, `${que}, ${w} con teclado`);
      if (n === 3 && w === 412) await a.foto("despues-teclado");
      if (w === 360) await a.en(() => document.activeElement.blur());
    }
    if (n === 3) {
      // Con el teclado abierto, tocar una opción la marca: no se pliega bajo el dedo.
      const p = await a.en(() => {
        const op = document.querySelectorAll(".lt-nec-zona .tp-op")[1];
        op.scrollIntoView({ block: "nearest" });
        const r = op.getBoundingClientRect();
        return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
      });
      await a.tocar(p.x, p.y);
      ok(await a.hasta(() => document.querySelectorAll(".lt-nec-zona .tp-op")[1]?.getAttribute("aria-pressed") === "true"), `${que}: con el teclado abierto, tocar una opción la marca`);
    }
  } finally {
    a.cerrar();
  }
}

async function enPc() {
  const a = await abrir("fotos-3", { ancho: 1920, alto: 1080, mobile: false });
  try {
    await listas(a);
    await desplegar(a);
    await revisar(a, "3 con fotos, PC");
    await a.foto("despues-pc");
    await a.pantalla(1100, 620, false);
    await revisar(a, "3 con fotos, PC con la ventana baja");
  } finally {
    a.cerrar();
  }
}

async function sinFotos() {
  const a = await abrir("sinfotos-4", CELU);
  try {
    await desplegar(a);
    await revisar(a, "4 sin fotos, 412");
    await a.pantalla(360, 740, true);
    await revisar(a, "4 sin fotos, 360");
  } finally {
    a.cerrar();
  }
}

async function lentas() {
  const a = await abrir("fotos-3-lentas", CELU);
  const lugares = () => [...document.querySelectorAll(".lt-nec-zona :is(.fp-marco, .tp-op, .tp-campo)")].map((e) => e.getBoundingClientRect()).map((r) => `${Math.round(r.top)}+${Math.round(r.height)}`).join(" ");
  try {
    await a.quieta();
    ok(await a.en(() => [...document.querySelectorAll(".lt-nec-zona .fp-marco")].every((e) => e.dataset.estado === "cargando")), "fotos que tardan: el lugar está reservado");
    const antes = await a.en(lugares);
    await listas(a);
    await a.quieta();
    const despues = await a.en(lugares);
    ok(antes === despues, `fotos que tardan: al llegar no salta nada${antes === despues ? "" : ` (${antes} → ${despues})`}`);
    // Plegar y volver a abrir no las vuelve a pedir: antes el lugar quedaba vacío otra vez.
    await a.en(() => document.querySelector(".lt-nec-plegar").click());
    await a.hasta(() => !!document.querySelector(".lt[data-plegada]"));
    await a.en(() => document.querySelector(".lt-plegar").click());
    await a.hasta(() => !!document.querySelector(".lt-nec-zona .fp-marco"));
    ok(await a.en(() => document.querySelector(".lt-nec-zona .fp-marco").dataset.estado === "lista"), "fotos ya vistas: al volver a abrir la bandeja están en el acto");
  } finally {
    a.cerrar();
  }
}

/** Las fotos de opción que no se ven enteras: recortadas sin ser una lámina, o (con lugar de sobra) con franjas. */
function recortadas() {
  return [...document.querySelectorAll(".lt-nec-zona .fp-op > .fp-marco:not([data-alta])")].flatMap((m, k) => {
    const i = m.querySelector("img");
    if (!i?.naturalWidth) return [`${k + 1}: sin foto`];
    const r = i.getBoundingClientRect();
    const de = i.naturalWidth / i.naturalHeight;
    const entera = getComputedStyle(i).objectFit === "contain";
    const franjas = innerWidth > 600 && Math.abs(r.width / r.height - de) / de > 0.03;
    return !entera || franjas || r.width < 40 ? [`${k + 1}: ${Math.round(r.width)}×${Math.round(r.height)}`] : [];
  });
}

/** Cómo quedaron las opciones: cuántas por fila, y si cada foto se puede tocar (44 px) sin montarse sobre su botón. */
function acomodo() {
  const ops = [...document.querySelectorAll(".lt-nec-zona .fp-op")];
  const tops = ops.map((o) => Math.round(o.getBoundingClientRect().top));
  const cruzan = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
  return {
    porFila: tops.filter((t) => t === tops[0]).length,
    chicos: ops.flatMap((o) => {
      const r = o.querySelector(".fp-ver").getBoundingClientRect();
      return r.width >= 43.5 && r.height >= 43.5 ? [] : [`${Math.round(r.width)}×${Math.round(r.height)}`];
    }),
    tapan: ops.filter((o) => cruzan(o.querySelector(".fp-ver").getBoundingClientRect(), o.querySelector(".tp-op").getBoundingClientRect())).length,
  };
}

/** Las marcadas, por su número, y si la bandeja sigue sin mandar. */
const marcadas = () => [...document.querySelectorAll('.lt-nec-zona .tp-op[aria-pressed="true"]')].map((b) => b.dataset.num).join(",");
const sinMandar = () => !!document.querySelector(".lt-nec-zona .tp-op") && !document.querySelector(".tp-enviado");
const cerrarVisor = async (a) => {
  await a.en(() => document.querySelector("[data-cerrar-visor]")?.click());
  await a.hasta(() => !document.querySelector(".visor-img-escena"));
  await a.quieta();
};

/** El punto a tocar de la n-ésima opción (`que`: su foto, su texto o su botón de agrandar), traído a la vista, y qué hay ahí. */
function punto(n, que) {
  const e = document.querySelectorAll(".lt-nec-zona .fp-op")[n].querySelector(que);
  e.scrollIntoView({ block: "center" });
  const r = e.getBoundingClientRect();
  const rollo = e.closest(".tp-rollo").getBoundingClientRect();
  const x = (r.left + r.right) / 2;
  // El medio de lo que se ve: una foto puede ser más alta que lo que se desliza.
  const y = (Math.max(r.top, rollo.top) + Math.min(r.bottom, rollo.bottom)) / 2;
  return { x, y, ahi: e.contains(document.elementFromPoint(x, y)) };
}

const PANTALLAS = { 360: { ancho: 360, alto: 740, mobile: true }, 412: CELU, pc: { ancho: 1440, alto: 900, mobile: false } };

/** Un caso con forma: acomodo, fotos enteras, tocar (la foto agranda, el texto marca) y el campo y la caja. */
async function conForma(variante, donde, idioma, { porFila, nombre }) {
  const a = await abrir(variante, PANTALLAS[donde], idioma);
  const que = `${variante}, ${donde}, ${idioma}`;
  const cuantas = () => [...document.querySelectorAll(".lt-nec-zona .fp-op > .fp-marco")].every((m) => m.dataset.estado === "lista");
  try {
    ok(await a.hasta(cuantas), `${que}: llegan las fotos`);
    await a.quieta();
    await revisar(a, que);
    const malas = await a.en(recortadas);
    ok(!malas.length, `${que}: fotos enteras y sin franjas${malas.length ? ` (${malas.join(", ")})` : ""}`);
    const m = await a.en(acomodo);
    ok(m.porFila === porFila, `${que}: ${porFila} por fila (hay ${m.porFila})`);
    ok(!m.chicos.length && !m.tapan, `${que}: la foto se toca cómodo (44 px) y no tapa su botón${m.chicos.length ? ` (${m.chicos.join(", ")})` : ""}${m.tapan ? ` (tapa en ${m.tapan})` : ""}`);
    if (nombre) await a.foto(nombre);
    const dedo = async (n, q) => {
      const p = await a.en(punto, n, q);
      await a.tocar(p.x, p.y);
      return p;
    };
    for (const n of [0, 1]) {
      const p = await dedo(n, ".fp-ver");
      ok(p.ahi && !!(await a.hasta(() => !!document.querySelector(".visor-img-escena"))), `${que}: tocar la foto de la ${n + 1} la agranda${p.ahi ? "" : " (hay algo encima)"}`);
      await cerrarVisor(a);
      ok((await a.en(marcadas)) === "" && (await a.en(sinMandar)), `${que}: y no elige ni manda`);
    }
    await dedo(1, ".tp-op");
    ok(!!(await a.hasta(() => document.querySelectorAll(".lt-nec-zona .tp-op")[1]?.getAttribute("aria-pressed") === "true")) && (await a.en(sinMandar)), `${que}: tocar el nombre la marca sin mandar`);
  } finally {
    a.cerrar();
  }
}

/** Las opciones que miden más del doble de lo que ocupa lo que tienen adentro (su texto y su foto): cajas vacías estiradas. */
function vacias() {
  return [...document.querySelectorAll(".lt-nec-zona .tp-ops > *")].flatMap((op, k) => {
    const partes = [...op.querySelectorAll(".tp-op-nombre, .tp-op-detalle, .fp-marco"), ...(op.matches(".tp-op") ? [op] : op.querySelectorAll(".tp-op")).values()].filter((e) => !e.matches(".tp-op")).map((e) => e.getBoundingClientRect()).filter((r) => r.height);
    const alto = Math.max(...partes.map((r) => r.bottom)) - Math.min(...partes.map((r) => r.top));
    const b = op.querySelector(".tp-op") ?? op;
    const c = getComputedStyle(b);
    // El renglón más chico que se toca cómodo (44 px) nunca cuenta como caja vacía.
    const justo = Math.max(44, alto + parseFloat(c.paddingTop) + parseFloat(c.paddingBottom));
    const mide = op.getBoundingClientRect().height;
    return mide > justo * 2 ? [`${k + 1}: mide ${Math.round(mide)} y ocupa ${Math.round(justo)}`] : [];
  });
}

/** Foto sólo en algunas opciones: ninguna se estira para emparejar, la foto se ve entera y tocarla sólo la agranda, y en la PC el campo es un
 *  renglón más de la lista y la foto del costado sigue al mouse y al teclado sin mover nada. */
async function enAlgunas(variante, donde, idioma, nombre) {
  const a = await abrir(variante, PANTALLAS[donde], idioma);
  const que = `${variante}, ${donde}, ${idioma}`;
  const pc = donde === "pc";
  try {
    ok(await a.hasta(() => { const m = [...document.querySelectorAll(".lt-nec-zona .fp-marco")]; return m.length && m.every((e) => e.dataset.estado === "lista"); }), `${que}: llega la foto`);
    await a.quieta();
    await revisar(a, que);
    const v = await a.en(vacias);
    ok(!v.length, `${que}: ninguna opción mide más del doble de lo que ocupa${v.length ? ` (${v.join(", ")})` : ""}`);
    const malas = await a.en(() => [...document.querySelectorAll(".lt-nec-zona .fp-marco img")].flatMap((i) => {
      const r = i.getBoundingClientRect();
      const de = i.naturalWidth / i.naturalHeight;
      // En el celular la caja de la miniatura no copia la proporción: alcanza con que no recorte.
      const franjas = innerWidth > 600 && Math.abs(r.width / r.height - de) / de > 0.03;
      return getComputedStyle(i).objectFit !== "contain" || franjas || r.width < 40 ? [`${Math.round(r.width)}×${Math.round(r.height)}`] : [];
    }));
    ok(!malas.length, `${que}: la foto, entera y sin franjas${malas.length ? ` (${malas.join(", ")})` : ""}`);
    if (nombre) await a.foto(nombre);
    await a.en(() => window.addEventListener("click", (e) => {
      const op = e.target.closest?.(".tp-op");
      if (!op) return;
      window.__tocado = op.dataset.num;
      e.stopPropagation();
    }, true));
    if (pc) {
      const lista = await a.en(() => {
        const r = (s) => document.querySelector(`.lt-nec-zona ${s}`).getBoundingClientRect();
        return { altoOp: r(".tp-op").height, altoCampo: r(".tp-campo-fila").height, foto: r(".fp-vista-una[data-mirada] img").height };
      });
      ok(Math.abs(lista.altoOp - lista.altoCampo) < 6, `${que}: el campo mide de alto lo mismo que una opción (${Math.round(lista.altoOp)} y ${Math.round(lista.altoCampo)})`);
      ok(lista.foto > 180, `${que}: la foto se lee (${Math.round(lista.foto)} px de alto)`);
      const antes = await a.en(() => JSON.stringify([...document.querySelectorAll(".lt-nec-zona .tp-op, .lt-nec-zona .tp-pie")].map((e) => e.getBoundingClientRect())));
      const miradas = await a.en(async () => {
        const vistas = [];
        for (const b of document.querySelectorAll(".lt-nec-zona .tp-op")) {
          b.focus();
          await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
          vistas.push(document.querySelector(".fp-vista-una[data-mirada]").dataset.de);
        }
        return vistas;
      });
      await a.quieta();
      const dos = variante.startsWith("alguna");
      ok(miradas.at(-1) === String(miradas.length) && miradas[0] === (dos ? "1" : String(miradas.length)), `${que}: al costado se ve la de la opción que se mira (${miradas.join(", ")})`);
      ok(antes === (await a.en(() => JSON.stringify([...document.querySelectorAll(".lt-nec-zona .tp-op, .lt-nec-zona .tp-pie")].map((e) => e.getBoundingClientRect())))), `${que}: al cambiar de foto no se mueve nada`);
      await a.en(() => document.querySelectorAll(".lt-nec-zona .tp-op")[0].dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true })));
      ok((await a.en(() => window.__tocado)) === "2", `${que}: el número elige con el foco en las opciones`);
    }
    const base = pc ? ".fp-vista-una[data-mirada]" : ".lt-nec-zona .fp-op[data-elige]";
    const p = await a.en((sel) => {
      const e = document.querySelector(sel);
      e.scrollIntoView({ block: "nearest" });
      const r = e.getBoundingClientRect();
      return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
    }, `${base} .fp-ver`);
    await a.en(() => (window.__tocado = null));
    await a.tocar(p.x, p.y);
    ok(!!(await a.hasta(() => !!document.querySelector(".visor-img-escena"))) && (await a.en(() => window.__tocado === null)), `${que}: tocar la foto la agranda y no elige`);
  } finally {
    a.cerrar();
  }
}

/** Dos preguntas a la vez, con y sin teclado: el campo y la caja reciben el toque en todo su largo. */
async function dosPreguntas(donde, idioma, nombre) {
  const a = await abrir("paradas-3-dos", PANTALLAS[donde], idioma);
  const que = `dos preguntas, ${donde}, ${idioma}`;
  try {
    await listas(a);
    await a.quieta();
    await revisar(a, que);
    if (nombre) await a.foto(nombre);
    const { ancho } = PANTALLAS[donde];
    await a.en(() => document.querySelector(".lt-nec-zona .tp-campo").focus());
    await a.pantalla(ancho, donde === "360" ? 420 : 560, true);
    await revisar(a, `${que}, con teclado`);
    if (nombre) await a.foto(`${nombre}-teclado`);
    await a.en(() => document.activeElement.blur());
    await a.pantalla(ancho, PANTALLAS[donde].alto, true);
    await escribirEnLaCaja(a, "La A, pero con la foto más grande");
    await a.quieta();
    ok(await a.en(() => !!document.querySelector(".lt-nec-plegar")), `${que}: con dos abiertas, mandar no pliega la bandeja`);
  } finally {
    a.cerrar();
  }
}

/** Escribe en la caja del chat y toca mandar, como la persona. */
async function escribirEnLaCaja(a, texto) {
  await a.en((t) => {
    const c = document.querySelector(".compo .caja textarea");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(c, t);
    c.dispatchEvent(new Event("input", { bubbles: true }));
  }, texto);
  await a.quieta();
  const p = await a.en(() => {
    const r = document.querySelector(".caja-zona button.prim:not(:disabled)")?.getBoundingClientRect();
    return r ? { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 } : null;
  });
  ok(!!p, "el botón de mandar está");
  if (p) await a.tocar(p.x, p.y);
  await a.quieta();
}

/** Contestar en la caja con UNA pregunta abierta: la bandeja se pliega, sigue plegada y se puede volver a abrir. */
async function enElChat(donde) {
  const a = await abrir("paradas-3", PANTALLAS[donde]);
  const que = `contestar en la caja, ${donde}`;
  try {
    await listas(a);
    await a.quieta();
    await escribirEnLaCaja(a, "La A, la de la foto grande");
    ok(await a.en(() => document.querySelector(".compo .caja textarea").value === ""), `${que}: el mensaje salió`);
    ok(await a.hasta(() => !document.querySelector(".lt-nec-zona")), `${que}: la bandeja se pliega al mandar`);
    await a.quieta();
    const plegar = await a.en(() => {
      const b = document.querySelector(".lt-necesita .lt-plegar");
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + 40, y: (r.top + r.bottom) / 2 };
    });
    if (plegar) {
      await a.tocar(plegar.x, plegar.y);
      await a.quieta();
      ok(await a.en(() => !!document.querySelector(".lt-nec-zona .tp-op")), `${que}: tocando el renglón vuelve y se queda abierta`);
    }
  } finally {
    a.cerrar();
  }
}

/** Sin medida en los datos: se miden antes de mostrarlas y el acomodo cambia una sola vez. */
async function sinMedida() {
  const a = await abrir("paradas-3-sinmedida-lentas", CELU);
  try {
    await a.en(() => {
      window.__formas = [];
      const anotar = () => {
        const g = document.querySelector(".lt-nec-zona [data-fotos]");
        const f = g ? (g.dataset.forma ?? "midiendo") : null;
        if (f && window.__formas.at(-1) !== f) window.__formas.push(f);
        if (document.querySelector('.lt-nec-zona [data-midiendo] .fp-marco img:not([style*="hidden"])') && getComputedStyle(document.querySelector(".lt-nec-zona [data-midiendo] .fp-marco img")).visibility !== "hidden") window.__antes = true;
        requestAnimationFrame(anotar);
      };
      anotar();
    });
    ok(await a.hasta(() => !!document.querySelector('.lt-nec-zona [data-forma="paradas"]')), "sin medida: al medirlas se acomodan como paradas");
    await a.quieta();
    const formas = await a.en(() => window.__formas);
    ok(formas.join(">") === "midiendo>paradas" && !(await a.en(() => window.__antes)), `sin medida: el acomodo cambia una sola vez y antes de mostrarlas (${formas.join(">")})`);
    const malas = await a.en(recortadas);
    ok(!malas.length, `sin medida: enteras${malas.length ? ` (${malas.join(", ")})` : ""}`);
  } finally {
    a.cerrar();
  }
}

/** Lo que hay que ver al abrir sin deslizar nada: la pregunta, cada opción con su letra y su nombre, y el campo. */
const aLaVista = () => {
  const rollo = document.querySelector(".lt-nec-zona .tp-rollo");
  const entero = (e) => {
    const r = e.getBoundingClientRect();
    return [r.top + 3, r.bottom - 3].every((y) => e.contains(document.elementFromPoint(r.left + r.width / 2, y)));
  };
  return {
    deslizado: rollo.scrollTop,
    opciones: [...document.querySelectorAll(".lt-nec-zona .tp-op")].filter(entero).length,
    nombres: [...document.querySelectorAll(".lt-nec-zona .tp-op")].map((b) => b.textContent.slice(0, 7)).join(" | "),
    pregunta: entero(document.querySelector(".lt-nec-zona .tp-q")),
    campo: entero(document.querySelector(".lt-nec-zona .tp-campo")),
  };
};
const DOCE = Array.from({ length: 12 }, (_, k) => `Renglón ${k + 1}: con la cara de la manta`).join("\n");
const escribirEnElCampo = (a, texto) =>
  a.en((t) => {
    const c = document.querySelector(".lt-nec-zona .tp-campo");
    c.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(c, t);
    c.dispatchEvent(new Event("input", { bubbles: true }));
  }, texto);
const tocarEn = async (a, selector, n = 0) => {
  const p = await a.en((s, k) => {
    const e = document.querySelectorAll(s)[k];
    e.scrollIntoView({ block: "nearest" });
    const r = e.getBoundingClientRect();
    return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, ahi: e.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)) };
  }, selector, n);
  await a.tocar(p.x, p.y);
  await a.quieta();
  return p;
};
const llegaron = () => {
  const m = [...document.querySelectorAll(".lt-nec-zona .fp-marco")];
  return m.length > 0 && m.every((e) => e.dataset.estado === "lista");
};

/** El nombre de cada opción, renglón por renglón, contra lo que de verdad se ve: entero, partido por un borde o fuera. También «sugerida» y
 *  «Elegida», y las letras en el orden en que salen. */
const nombresVistos = () => {
  const rollo = document.querySelector(".lt-nec-zona .tp-rollo");
  const corte = (e) => {
    const c = { x: 0, y: 0, x2: innerWidth, y2: innerHeight };
    for (let p = e; p; p = p.parentElement) {
      if (getComputedStyle(p).overflowY === "visible" && getComputedStyle(p).overflowX === "visible") continue;
      const r = p.getBoundingClientRect();
      c.x = Math.max(c.x, r.left);
      c.y = Math.max(c.y, r.top);
      c.x2 = Math.min(c.x2, r.right);
      c.y2 = Math.min(c.y2, r.bottom);
    }
    return c;
  };
  const fuera = [];
  const partidos = [];
  let renglones = 0;
  const ops = [...document.querySelectorAll(".lt-nec-zona .tp-op")];
  for (const [k, op] of ops.entries()) {
    const nombre = op.querySelector(".tp-op-nombre");
    const c = corte(nombre);
    const textos = document.createTreeWalker(nombre, NodeFilter.SHOW_TEXT);
    const altos = new Set();
    for (let t = textos.nextNode(); t; t = textos.nextNode()) {
      const rango = document.createRange();
      rango.selectNodeContents(t);
      for (const r of rango.getClientRects()) {
        if (!r.width) continue;
        altos.add(Math.round(r.top));
        const entero = r.top >= c.y - 0.5 && r.bottom <= c.y2 + 0.5 && r.left >= c.x - 0.5 && r.right <= c.x2 + 0.5 && op.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        if (entero) continue;
        fuera.push(`${k + 1} «${t.textContent.slice(0, 12)}»`);
        if (r.top < c.y2 - 1 && r.bottom > c.y2 + 1) partidos.push(`${k + 1} «${t.textContent.slice(0, 12)}»`);
      }
    }
    renglones = Math.max(renglones, altos.size);
  }
  return {
    fuera: [...new Set(fuera)],
    partidos: [...new Set(partidos)],
    renglones,
    sobra: rollo.scrollHeight - rollo.clientHeight,
    letras: ops.map((o) => o.querySelector(".tp-letra")?.textContent ?? "").join(""),
    sugeridas: document.querySelectorAll(".lt-nec-zona .tp-sug").length,
    elegidas: document.querySelectorAll(".lt-nec-zona .tp-elegida").length,
    fotos: [...document.querySelectorAll(".lt-nec-zona .fp-op .fp-ver")].map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.width), Math.round(r.height)]),
    ancho: Math.round((document.querySelector(".lt-nec-zona .tp-ops").getBoundingClientRect().width / rollo.getBoundingClientRect().width) * 100),
  };
};

const TAMANOS = [[1920, 1080], [1366, 768], [1100, 700]];
/** En la PC, con 2 a 4 opciones: los nombres enteros al abrir, sin deslizar, en orden y con «sugerida» y «Elegida» a la vista. */
async function nombresEnPc(variante, cuantas) {
  const a = await abrir(variante, { ancho: 1920, alto: 1080, mobile: false });
  try {
    await a.hasta(llegaron);
    for (const marcada of [false, true]) {
      if (marcada) {
        await a.en(() => [...document.querySelectorAll(".lt-nec-zona .tp-op")].at(-1).click());
        await a.hasta(() => !!document.querySelector(".lt-nec-zona .tp-elegida"));
      }
      for (const [w, h] of TAMANOS) {
        await a.pantalla(w, h, false);
        await a.en(arriba);
        const v = await a.en(nombresVistos);
        const que = `${variante}, ${w}×${h}${marcada ? ", marcada" : ""}`;
        if (process.env.VER) {
          console.log(que, JSON.stringify(v));
          await a.foto(`nombres-${variante}-${w}${marcada ? "-marcada" : ""}`);
        }
        // La única que puede no entrar entera: cuatro en la pantalla más baja. Se desliza, sin dejar un renglón por la mitad.
        const justa = cuantas === 4 && h <= 700;
        ok(justa ? !v.partidos.length : !v.fuera.length && v.sobra <= 1, `${que}: ${justa ? "ningún renglón cortado a la mitad" : "los nombres enteros, sin deslizar"}${v.fuera.length ? ` (se corta ${v.fuera.join(", ")})` : ""}${v.sobra > 1 ? ` (sobran ${v.sobra} px)` : ""}`);
        ok(v.letras === "ABCD".slice(0, cuantas) && v.sugeridas === 1 && v.elegidas === (marcada ? 1 : 0), `${que}: en orden ${v.letras}, con «sugerida»${marcada ? " y «Elegida»" : ""}`);
      }
    }
  } finally {
    a.cerrar();
  }
}

/** Cuatro en el celular: cada nombre entero a la vista, deslizando hasta él. */
async function cuatroEnCelu() {
  const a = await abrir("laminas-4", CELU);
  try {
    await a.hasta(llegaron);
    await a.quieta();
    const v = await a.en(nombresVistos);
    ok(!v.fuera.length && v.letras === "ABCD", `4 en el celular, 412×915: los nombres enteros y en orden ${v.letras}${v.fuera.length ? ` (se corta ${v.fuera.join(", ")})` : ""}`);
    await a.foto("celu-4");
  } finally {
    a.cerrar();
  }
}

/** Tres láminas 1:5,6 y la foto general, en el celular. */
async function casoReal(donde) {
  const a = await abrir("laminas-3", PANTALLAS[donde]);
  const que = `el caso real, ${donde}`;
  try {
    ok(await a.hasta(llegaron), `${que}: llegan las fotos`);
    await a.quieta();
    const v = await a.en(aLaVista);
    ok(v.opciones === 3 && v.pregunta && v.campo && v.deslizado === 0, `${que}: sin deslizar se ven la pregunta, las 3 opciones y el campo (${v.opciones} opciones: ${v.nombres}; pregunta ${v.pregunta}, campo ${v.campo})`);
    await a.foto(donde === "360" ? "celu-360" : "celu-abierta");
    if (donde === "360") return;
    await tocarEn(a, ".lt-nec-zona .fp-op .fp-ver", 0);
    ok(!!(await a.hasta(() => !!document.querySelector(".fp-pie-visor"))) && (await a.en(marcadas)) === "" && (await a.en(sinMandar)), `${que}: tocar la foto sólo la agranda`);
    const pie = () => document.querySelector(".fp-pie-visor p")?.textContent;
    ok((await a.en(pie)) === "A, Aleta · 1 de 3", `${que}: en grande dice de qué opción es (${await a.en(pie)})`);
    await a.hasta(() => !document.querySelector('.visor-img[aria-busy="true"]'));
    await a.foto("celu-grande");
    await a.en(() => document.querySelector('.visor-img-nav[data-lado="siguiente"]').click());
    ok(!!(await a.hasta(() => document.querySelector(".fp-pie-visor p")?.textContent.startsWith("B, Manta"))), `${que}: se pasa a la siguiente`);
    await tocarEn(a, ".fp-pie-visor button");
    ok(!!(await a.hasta(() => !document.querySelector(".visor-img-escena"))) && (await a.en(marcadas)) === "2" && (await a.en(sinMandar)), `${que}: «Elegir ésta» cierra y la marca, sin mandar`);
    await tocarEn(a, ".lt-nec-zona .tp-op", 0);
    ok((await a.en(marcadas)) === "1" && (await a.en(sinMandar)), `${que}: tocar otra cambia la marca, sin mandar`);
    await tocarEn(a, ".lt-nec-zona .tp-op", 0);
    ok((await a.en(marcadas)) === "", `${que}: tocar la misma la saca`);
    await tocarEn(a, ".lt-nec-zona .tp-op", 0);
    const boton = () => document.querySelector(".lt-nec-zona .tp-enviar").textContent.trim();
    ok((await a.en(boton)) === "Enviar: A, Aleta", `${que}: el botón dice qué manda (${await a.en(boton)})`);
    await a.foto("celu-marcada");

    await escribirEnElCampo(a, DOCE);
    await a.quieta();
    const t = await a.en(() => {
      const c = document.querySelector(".lt-nec-zona .tp-campo");
      c.select();
      const r = c.getBoundingClientRect();
      return { alto: r.height, adentro: c.scrollHeight - c.clientHeight, seleccionado: c.selectionEnd - c.selectionStart === c.value.length, visible: c === document.elementFromPoint(r.left + 20, r.top + 8) && r.bottom <= innerHeight, tope: innerHeight * 0.4, boton: document.querySelector(".lt-nec-zona .tp-enviar").getBoundingClientRect().bottom <= innerHeight };
    });
    ok(t.alto <= t.tope + 2 && t.adentro <= 2 && t.visible && t.boton, `${que}: 12 renglones se leen enteros (${Math.round(t.alto)} px de ${Math.round(t.tope)}, sobran ${t.adentro})`);
    ok(t.seleccionado, `${que}: se selecciona todo`);
    await a.foto("celu-escribiendo");
    await tocarEn(a, ".lt-nec-zona .tp-campo-x");
    ok((await a.en(() => document.querySelector(".lt-nec-zona .tp-campo").value)) === "", `${que}: la cruz borra todo`);
    await tocarEn(a, ".lt-nec-zona .tp-campo-nota button");
    ok((await a.en(() => document.querySelector(".lt-nec-zona .tp-campo").value)) === DOCE, `${que}: «Deshacer» lo trae de vuelta`);
    await tocarEn(a, ".lt-nec-zona .tp-campo-x");
    await a.en(() => document.activeElement.blur());
    await a.quieta();
    ok((await a.en(marcadas)) === "1" && (await a.en(sinMandar)), `${que}: borrado el texto, vuelve la marca`);
    await tocarEn(a, ".lt-nec-zona .tp-enviar");
    const dicho = await a.hasta(() => document.querySelector(".tp-enviado span")?.textContent);
    ok(dicho === "Enviaste: A, Aleta", `${que}: «Enviar» manda la marcada y lo dice (${dicho})`);
  } finally {
    a.cerrar();
  }
}

/** El caso real con dos preguntas, en la PC, y opciones sólo de texto en las dos. */
async function capturasRestantes(variante, donde, nombre) {
  const enPc = donde.startsWith("pc");
  const a = await abrir(variante, enPc ? { ancho: donde === "pc" ? 1920 : 1366, alto: donde === "pc" ? 1080 : 768, mobile: false } : PANTALLAS[donde]);
  try {
    await a.hasta(() => !!document.querySelector(".lt-nec-zona .tp-op"));
    if (variante.startsWith("laminas")) await a.hasta(llegaron);
    await a.quieta();
    await a.foto(nombre);
    if (variante.startsWith("cortas")) {
      const marca = await a.en(() => !!document.querySelector(".lt-nec-zona .tp[data-marca]"));
      ok(marca === !enPc, `sólo texto, ${donde}: ${enPc ? "un clic contesta, como antes" : "tocar marca"}`);
    } else ok((await a.en(() => !!document.querySelector(".lt-nec-zona .tp-enviar"))), `el caso real, ${donde}: está «Enviar»`);
  } finally {
    a.cerrar();
  }
}

/** Las formas, en las tres pantallas. Con `ANTES=1` sólo se sacan las fotos de cómo estaba. */
const FORMAS = [
  ["paradas-3", { 360: 1, 412: 1, pc: 3 }],
  ["paradas-4", { 360: 1, 412: 1, pc: 2 }],
  ["paradas-2", { 360: 1, 412: 1, pc: 2 }],
  ["acostadas-4", { 360: 1, 412: 1, pc: 4 }],
  ["mezcla-3", { 360: 1, 412: 1, pc: 3 }],
];
const antes = async (variante, donde) => {
  const a = await abrir(variante, PANTALLAS[donde]);
  try {
    await listas(a);
    await espera(600);
    await a.foto(`antes-${variante}-${donde}`);
  } finally {
    a.cerrar();
  }
};
const formas = FORMAS.flatMap(([v, filas]) => ["360", "412", "pc"].map((d) => () => conForma(v, d, d === "360" ? "en" : "es", { porFila: filas[d], nombre: `despues-${v}-${d}` })));
const casos = process.env.ANTES
  ? FORMAS.flatMap(([v]) => ["360", "412", "pc"].map((d) => () => antes(v, d))).concat(() => antes("paradas-3-dos", "412"))
  : [
      ...[2, 3, 4].map((n) => () => conFotos(n)),
      enPc,
      sinFotos,
      ...formas,
      () => enAlgunas("una-3", "pc", "es", "despues-una-3-pc"),
      () => enAlgunas("alguna-4", "pc", "en", "despues-alguna-4-pc"),
      () => enAlgunas("una-3", "412", "es", "despues-una-3-412"),
      () => enAlgunas("alguna-4", "360", "en"),
      () => dosPreguntas("412", "en", "despues-dos-412"),
      () => dosPreguntas("360", "es", "despues-dos-360"),
      () => enElChat("412"),
      () => enElChat("pc"),
    ];
/** La tanda del título de ~330 letras (`tanda-larga`): en el celular se desliza con el título en un solo rollo, y la última opción y el campo
 *  quedan enteros arriba de la caja y se tocan. Con el dedo de verdad, desde el título, una opción y el fondo; las cuatro preguntas. */
async function larga() {
  const a = await abrir("tanda-larga", CELU);
  const estado = () => {
    const rollo = document.querySelector(".lt-nec-zona .tp-rollo");
    const q = document.querySelector(".lt-nec-zona .tp-q");
    const carta = document.querySelector(".lt-nec-zona .tp").getBoundingClientRect();
    const rr = rollo.getBoundingClientRect();
    const tope = document.querySelector(".compo .caja").getBoundingClientRect().top;
    const campo = document.querySelector(".lt-nec-zona .tp-campo").getBoundingClientRect();
    const ultima = [...document.querySelectorAll(".lt-nec-zona .tp-op")].at(-1);
    const u = ultima.getBoundingClientRect();
    const en = (el, x, y) => el.contains(document.elementFromPoint(x, y));
    return {
      largo: q.textContent.length > 60,
      ancho: Math.round(q.getBoundingClientRect().width),
      carta: Math.round(carta.width),
      // Deslizados chicos adentro del rollo, o el título recortado con el suyo.
      anidados: [q, ...rollo.querySelectorAll("*")].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).map((e) => e.className),
      sobra: rollo.scrollHeight - rollo.clientHeight,
      corrido: Math.round(rollo.scrollTop),
      alto: Math.round(rr.height),
      ultima: u.top >= rr.top - 1 && u.bottom <= rr.bottom + 1 && u.bottom <= tope && en(ultima, u.left + u.width / 2, u.top + 3) && en(ultima, u.left + u.width / 2, u.bottom - 3),
      campo: campo.bottom <= tope + 1 && campo.top >= rr.bottom - 1 && en(document.querySelector(".lt-nec-zona .tp-campo"), campo.left + campo.width / 2, campo.top + campo.height / 2),
      n: document.querySelector(".lt-nec-zona .tp-n")?.textContent ?? "",
    };
  };
  /** Dónde apoyar el dedo, sobre lo que se ve del rollo: el título, una opción o el fondo (el margen de al lado). */
  const apoyo = (que) => {
    const rollo = document.querySelector(".lt-nec-zona .tp-rollo");
    const r = rollo.getBoundingClientRect();
    const carta = document.querySelector(".lt-nec-zona .tp").getBoundingClientRect();
    const e = que === "titulo" ? rollo.querySelector(".tp-q") : que === "opcion" ? rollo.querySelector(".tp-op") : null;
    if (!e) return que === "fondo" ? { x: carta.left + 3, y: r.bottom - 12 } : null;
    const c = e.getBoundingClientRect();
    const y = Math.min(c.bottom, r.bottom) - 8;
    return y > Math.max(c.top, r.top) && e.contains(document.elementFromPoint(c.left + c.width / 2, y)) ? { x: c.left + c.width / 2, y } : null;
  };
  const tocarEl = async (sel, i = 0) => {
    const p = await a.en((sel, i) => {
      const r = [...document.querySelectorAll(sel)].at(i).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, sel, i);
    await a.tocar(p.x, p.y);
    await a.quieta();
  };
  const hastaAbajo = async () => {
    for (let i = 0; i < 14; i++) {
      const e = await a.en(estado);
      if (e.corrido >= e.sobra - 1) return e;
      const p = (await a.en(apoyo, "opcion")) ?? (await a.en(apoyo, "titulo")) ?? (await a.en(apoyo, "fondo"));
      if (!p) return e;
      await a.arrastrar(p.x, p.y, -Math.min(200, p.y - 60));
      await a.quieta();
    }
    return a.en(estado);
  };
  /** Abre el teclado como en el teléfono: se toca el campo y la ventana mide menos. */
  const conTeclado = async () => {
    await a.pantalla(412, 915, true);
    await desplegada();
    await tocarEl(".lt-nec-zona .tp-campo");
    await a.pantalla(412, 560, true);
    await a.quieta();
  };
  const tanda = async (donde, foto, teclado = false) => {
    for (let k = 1; k <= 4; k++) {
      const que = `larga ${k} de 4, ${donde}`;
      await a.en(arriba);
      await a.quieta();
      const e = await a.en(estado);
      ok(e.n.startsWith(`${k} `), `${que}: es la pregunta ${k} (${e.n})`);
      if (e.largo) ok(e.ancho >= e.carta * 0.9, `${que}: la navegación no le saca ancho al título (${e.ancho} de ${e.carta} px)`);
      ok(!e.anidados.length, `${que}: un solo deslizado${e.anidados.length ? ` (también ${e.anidados.join(", ")})` : ""}`);
      ok(e.alto >= 80, `${que}: queda lugar para leer (${e.alto} px)`);
      if (k === 1) {
        if (foto) await a.foto(`${foto}-arriba`);
        for (const desde of ["titulo", "opcion", "fondo"]) {
          await a.en(arriba);
          await a.quieta();
          const p = await a.en(apoyo, desde);
          // La opción puede quedar toda abajo del título: se prueba desde ella ya deslizado.
          if (!p && desde === "opcion") await a.en(() => (document.querySelector(".lt-nec-zona .tp-rollo").scrollTop = 1e4));
          const q = p ?? (await a.en(apoyo, desde));
          const antes = (await a.en(estado)).corrido;
          if (q) await a.arrastrar(q.x, q.y, antes > 40 ? 100 : -100);
          await a.quieta();
          const despues = (await a.en(estado)).corrido;
          ok(e.sobra < 1 || (!!q && Math.abs(despues - antes) > Math.min(20, e.sobra - 1)), `${que}: arrastrar desde ${desde} desliza (${antes} → ${despues} de ${e.sobra})`);
        }
        await a.en(arriba);
        await a.quieta();
      }
      const f = await hastaAbajo();
      ok(f.corrido >= f.sobra - 1, `${que}: con el dedo se llega hasta abajo (${f.corrido} de ${f.sobra})`);
      ok(f.ultima, `${que}: la última opción, entera arriba de la caja y tocable`);
      ok(f.campo, `${que}: el campo propio, entero arriba de la caja y tocable`);
      if (k === 1 && foto) await a.foto(`${foto}-abajo`);
      if (k === 4) break;
      await tocarEl(".lt-nec-zona .tp-nav-btn:last-child");
      // Lo recién aparecido ignora el toque un instante: si no pasó, se toca otra vez.
      if (!(await a.hasta((k) => document.querySelector(".lt-nec-zona .tp-n")?.textContent.startsWith(`${k} `), k + 1))) await tocarEl(".lt-nec-zona .tp-nav-btn:last-child");
      // Al pasar de pregunta el foco se va del campo y el teléfono cierra el teclado: se lo vuelve a abrir.
      if (teclado) await conTeclado();
    }
  };
  // En una pantalla baja la bandeja arranca plegada: se abre tocándola, como la persona.
  const desplegada = async () => {
    await a.quieta();
    if (await a.en(() => !!document.querySelector(".lt-nec-zona .tp-rollo"))) return;
    await tocarEl(".lt-necesita[data-plegada] .lt-plegar");
    ok(await a.hasta(() => !!document.querySelector(".lt-nec-zona .tp-rollo")), "larga: la bandeja plegada se abre de un toque");
    await a.quieta();
  };
  const volver = async () => {
    for (let i = 0; i < 8 && !(await a.en(() => document.querySelector(".lt-nec-zona .tp-n")?.textContent.startsWith("1 "))); i++) await tocarEl(".lt-nec-zona .tp-nav-btn", 0);
  };
  try {
    await a.quieta();
    await tanda("412x915", "larga-412");
    await volver();
    // 660 y no 640: hasta 40rem de alto Trama lo toma como teclado abierto y deja la bandeja plegada.
    await a.pantalla(360, 660, true);
    await desplegada();
    await tanda("360x660", "larga-360");
    await volver();
    await conTeclado();
    await tanda("412x915 con teclado", "larga-teclado", true);
    // En la última, tocar de verdad la última opción la marca.
    await hastaAbajo();
    await tocarEl(".lt-nec-zona .tp-op", -1);
    ok(await a.hasta(() => [...document.querySelectorAll(".lt-nec-zona .tp-op")].at(-1)?.getAttribute("aria-pressed") === "true"), "larga: tocar la última opción la marca");
    await volver();
    await a.pantalla(412, 915, true);
    await a.pantalla(360, 640, true);
    await desplegada();
    await volver();
    await tanda("360x640", "larga-640");
    await volver();
    // Escribiendo en la caja con el teclado abierto se pliega sola; de un toque se abre, y lo escrito queda.
    await a.pantalla(412, 915, true);
    await desplegada();
    await a.en(() => document.activeElement?.blur());
    await tocarEl(".compo .caja textarea");
    await a.escribir("un borrador");
    await a.pantalla(412, 560, true);
    ok(await a.hasta(() => !!document.querySelector(".lt-necesita[data-plegada] .lt-plegar")), "larga: al escribir en la caja se pliega, y el renglón se puede tocar");
    await tocarEl(".lt-necesita[data-plegada] .lt-plegar");
    ok(await a.hasta(() => !!document.querySelector(".lt-nec-zona .tp-op")), "larga: con el teclado de la caja abierto, un toque la abre");
    ok(await a.en(() => document.querySelector(".compo .caja textarea").value === "un borrador" && document.activeElement !== document.querySelector(".compo .caja textarea")), "larga: la caja suelta el foco sin perder lo escrito");
    await conTeclado();
    await a.pantalla(412, 560, true);
    await a.pantalla(1100, 700, false);
    await desplegada();
    await revisar(a, "larga, PC 1100x700");
    await a.foto("larga-pc-1100");
  } catch (e) {
    await a.foto("larga-cortada");
    throw e;
  } finally {
    a.cerrar();
  }
}

/** La misma tanda en la PC (y la portátil con la escala de Windows al 125 y 150 %, y una ventana angosta): se abre, la rueda mueve el
 *  rollo desde el título y desde una opción, y se llega a todas las opciones, al campo y a «Enviar» enteros. */
async function largaPc() {
  const a = await abrir("tanda-larga", { ancho: 1366, alto: 768, mobile: false });
  const clicEn = async (sel, i = 0) => {
    const p = await a.en((sel, i) => {
      const r = [...document.querySelectorAll(sel)].at(i).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, sel, i);
    await a.clic(p.x, p.y);
    await a.quieta();
  };
  const estado = () => {
    const rollo = document.querySelector(".lt-nec-zona .tp-rollo");
    const q = document.querySelector(".lt-nec-zona .tp-q");
    const rr = rollo.getBoundingClientRect();
    const tope = document.querySelector(".compo .caja").getBoundingClientRect().top;
    const entero = (e, dentro) => {
      if (!e) return false;
      const r = e.getBoundingClientRect();
      const en = (y) => e.contains(document.elementFromPoint(r.left + r.width / 2, y));
      // Un botón apagado no toma el puntero: ahí vale que lo que haya encima sea su propio pie.
      const libre = e.disabled ? e.parentElement.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) : en(r.top + 3) && en(r.bottom - 3);
      return r.bottom <= (dentro ? rr.bottom + 1 : tope + 1) && r.top >= (dentro ? rr.top - 1 : 0) && libre;
    };
    const ops = [...document.querySelectorAll(".lt-nec-zona .tp-op")];
    const vistas = ops.reduce((s, o) => s + Math.max(0, Math.min(o.getBoundingClientRect().bottom, rr.bottom) - Math.max(o.getBoundingClientRect().top, rr.top)) / o.getBoundingClientRect().height, 0);
    return {
      anidado: q.scrollHeight > q.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(q).overflowY),
      vistas: Math.round(vistas * 10) / 10,
      opciones: ops.length,
      sobra: rollo.scrollHeight - rollo.clientHeight,
      corrido: Math.round(rollo.scrollTop),
      alto: Math.round(rr.height),
      ultima: entero(ops.at(-1), true),
      campo: entero(document.querySelector(".lt-nec-zona .tp-campo")),
      // «Enviar» está cuando se marca (o la tanda junta respuestas); si no, elegir ya manda.
      enviar: !document.querySelector(".lt-nec-zona .tp-enviar") || entero(document.querySelector(".lt-nec-zona .tp-enviar")),
      hayEnviar: !!document.querySelector(".lt-nec-zona .tp-enviar"),
    };
  };
  const sobre = (sel) => {
    const rr = document.querySelector(".lt-nec-zona .tp-rollo").getBoundingClientRect();
    const e = document.querySelector(sel);
    const c = e?.getBoundingClientRect();
    if (!c) return null;
    const arriba = Math.max(c.top, rr.top);
    const abajo = Math.min(c.bottom, rr.bottom);
    return abajo - arriba > 6 ? { x: c.left + Math.min(c.width / 2, 80), y: (arriba + abajo) / 2 } : null;
  };
  try {
    await a.quieta();
    for (const [w, h] of [[1366, 768], [1280, 680], [1093, 614], [911, 512], [520, 600]]) {
      await a.pantalla(w, h, false);
      if (!(await a.en(() => !!document.querySelector(".lt-nec-zona .tp-rollo")))) {
        await clicEn(".lt-necesita[data-plegada] .lt-plegar");
        ok(await a.hasta(() => !!document.querySelector(".lt-nec-zona .tp-rollo")), `larga, ${w}x${h}: plegada, un clic la abre`);
        await a.quieta();
      }
      for (let k = 1; k <= 4; k++) {
        const que = `larga ${k} de 4, ${w}x${h}`;
        await a.en(arriba);
        await a.quieta();
        const e = await a.en(estado);
        ok(!e.anidado, `${que}: el título no tiene un deslizado propio`);
        const cortadas = await a.en(() =>
          [...document.querySelectorAll(".lt-nec-zona .tp-op")]
            .filter((o) => {
              const caja = o.getBoundingClientRect().bottom;
              return o.scrollHeight > o.clientHeight + 1 || [...o.children].some((h) => h.getBoundingClientRect().bottom > caja + 0.5);
            })
            .map((o) => `${o.textContent.trim().slice(0, 20)}: ${o.scrollHeight} de ${o.clientHeight}`),
        );
        ok(!cortadas.length, `${que}: el texto de cada opción entra en su caja${cortadas.length ? ` (${cortadas.join("; ")})` : ""}`);
        ok(e.sobra < 1 || e.vistas >= Math.min(1.5, e.opciones) || e.alto >= 120, `${que}: queda lugar para las opciones (${e.vistas} a la vista, ${e.alto} px)`);
        if (e.sobra > 1)
          for (const [nombre, sel] of [["el título", ".lt-nec-zona .tp-q"], ["una opción", ".lt-nec-zona .tp-op"]]) {
            await a.en(arriba);
            let p = await a.en(sobre, sel);
            if (!p) {
              await a.en(() => (document.querySelector(".lt-nec-zona .tp-rollo").scrollTop = 1e4));
              p = await a.en(sobre, sel);
            }
            // El título puede ir fuera del rollo (PC): la rueda arriba suyo no tiene nada que mover ahí.
            if (!p) continue;
            const antes = (await a.en(estado)).corrido;
            await a.rueda(p.x, p.y, antes > 20 ? -120 : 120);
            const despues = (await a.en(estado)).corrido;
            ok(antes !== despues, `${que}: la rueda sobre ${nombre} mueve el rollo (${antes} → ${despues})`);
          }
        const p = await a.en(() => {
          const r = document.querySelector(".lt-nec-zona .tp-rollo").getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
        for (let i = 0; i < 8; i++) await a.rueda(p.x, p.y, 200);
        const f = await a.en(estado);
        ok(f.ultima && f.campo && f.enviar, `${que}: última opción y campo enteros${f.hayEnviar ? ", y «Enviar» también" : " (sin «Enviar»: elegir ya manda)"} (${[f.ultima, f.campo, f.enviar]})`);
        const malas = await a.en(inalcanzables);
        ok(!malas.length, `${que}: se llega a todas las opciones${malas.length ? ` (no a ${malas.join(", ")})` : ""}`);
        if (k === 1) {
          await a.en(arriba);
          await a.foto(`larga-pc-${w}x${h}`);
        }
        if (k < 4) await clicEn(".lt-nec-zona .tp-nav-btn", -1);
      }
      for (let k = 4; k > 1; k--) await clicEn(".lt-nec-zona .tp-nav-btn", 0);
    }
  } catch (e) {
    await a.foto("larga-pc-cortada");
    throw e;
  } finally {
    a.cerrar();
  }
}

/** Las láminas de 2 a 4, una sin foto, las de nombre largo, apaisadas y mezcladas. */
const PC_NOMBRES = [["laminas-2", 2], ["laminas-3", 3], ["laminas-4", 4], ["laminas-3-falta", 3], ["acostadas-3", 3], ["acostadas-4", 4], ["mezcla-2", 2], ["mezcla-4", 4], ["fotos-4", 4]];
const delPc = PC_NOMBRES.map(([v, n]) => () => nombresEnPc(v, n));
const delCaso = [() => casoReal("412"), () => casoReal("360"), cuatroEnCelu, () => capturasRestantes("laminas-3", "pc", "pc"), () => capturasRestantes("laminas-3", "pc-1366", "pc-1366"), () => capturasRestantes("laminas-4", "pc", "pc-4"), () => capturasRestantes("cortas-4", "412", "celu-texto"), () => capturasRestantes("cortas-4", "pc", "pc-texto")];
if (process.env.SOLO === "caso") casos.splice(0, casos.length, ...delCaso);
else if (process.env.SOLO === "pc") casos.splice(0, casos.length, ...delPc);
else if (process.env.SOLO === "larga") casos.splice(0, casos.length, larga, largaPc);
else if (!process.env.ANTES) casos.push(...delPc, ...delCaso, larga, largaPc);
if (!process.env.ANTES && !process.env.SOLO && !process.env.PARTE?.match(/^[^1]/)) for (const caso of [lentas, sinMedida]) await caso().catch((e) => ok(false, `se cortó: ${e?.message ?? e}`));
// De a cuatro ventanas: todas juntas no entran en la máquina.
// `PARTE=1/3` corre sólo uno de cada tres casos: las partes se pueden correr a la vez.
const [parte, partes] = (process.env.PARTE ?? "1/1").split("/").map(Number);
const cola = casos.filter((_, k) => k % partes === parte - 1);
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let caso = cola.shift(); caso; caso = cola.shift()) await caso().catch((e) => ok(false, `se cortó: ${e?.message ?? e}`));
}));
console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo ok");
process.exit(fallas ? 1 : 0);
