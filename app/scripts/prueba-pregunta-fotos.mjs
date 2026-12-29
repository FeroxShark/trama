#!/usr/bin/env node
// Una pregunta con fotos en «Te necesita», con las medidas que la rompían: una foto muy ancha de la pregunta (1440x364), una muy alta por opción
// (1440x2934) y el contexto desplegado. Mide que nada de la bandeja se monte sobre el campo, lo que corre ni la caja, que a todas las opciones se
// llegue deslizando con el dedo, que se elijan tocándolas y que el lugar de una foto que tarda no salte. En 412 y 360 px, con el teclado del
// celular abierto y en la PC; con 2 a 4 opciones, con y sin fotos. Datos de muestra: no toca nada de la persona.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-pregunta-fotos.mjs
// También las formas: paradas (de a tres o de a dos, enteras), acostadas y mezcladas, a 360, 412 y PC, en español y en inglés; tocar la foto
// o el texto elige; contestar en la caja pliega la bandeja; y sin medida el acomodo cambia una sola vez.
// Y con foto sólo en algunas: ninguna opción se estira, y en la PC la foto va al costado de la que se mira.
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
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} })); window.__fotosPrueba = ${JSON.stringify(deVerdad)}` });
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
  return { en, hasta, quieta, pantalla, tocar, arrastrar, foto, cerrar };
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
  return { encima: [...new Set(encima)], campo: entero(campo.querySelector("input")), caja: entero(caja.querySelector("textarea")), ancho: document.documentElement.scrollWidth <= innerWidth };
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
  ok(pie < 100, `${donde}: el campo no se estira (${Math.round(pie)} px)`);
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
      await a.arrastrar(p.x, p.y, -160);
      ok(await a.en(() => [...document.querySelectorAll(".lt-nec-zona *")].some((e) => e.scrollTop > 60)), `${que}: se desliza con el dedo, también desde una foto`);
      ok(await a.en(() => new Set([...document.querySelectorAll(".lt-nec-zona .fp-op > .fp-marco")].map((e) => Math.round(e.getBoundingClientRect().height))).size === 1), `${que}: las fotos de las opciones, todas del mismo alto`);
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
      // Con el teclado abierto, tocar una opción la elige: no se pliega bajo el dedo.
      const p = await a.en(() => {
        const op = document.querySelectorAll(".lt-nec-zona .tp-op")[1];
        op.scrollIntoView({ block: "nearest" });
        const r = op.getBoundingClientRect();
        return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
      });
      await a.en(() => document.addEventListener("click", (e) => (window.__tocada = e.target.closest?.(".tp-op")?.textContent ?? null), true));
      await a.tocar(p.x, p.y);
      ok(/^A/.test((await a.en(() => window.__tocada)) ?? ""), `${que}: con el teclado abierto, tocar una opción la elige`);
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

/** Las fotos de opción que no se ven enteras: se recortan, o el marco tiene otra proporción que la foto (franjas). */
function recortadas() {
  return [...document.querySelectorAll(".lt-nec-zona .fp-op > .fp-marco")].flatMap((m, k) => {
    const i = m.querySelector("img");
    if (!i?.naturalWidth) return [`${k + 1}: sin foto`];
    const r = i.getBoundingClientRect();
    const de = i.naturalWidth / i.naturalHeight;
    const dif = Math.abs(r.width / r.height - de) / de;
    return dif > 0.03 || r.width < 40 ? [`${k + 1}: ${Math.round(r.width)}×${Math.round(r.height)}`] : [];
  });
}

/** Cómo quedaron las opciones: cuántas por fila, y si cada botón de agrandar mide 44 px y no se monta sobre su foto ni sobre su texto. */
function acomodo() {
  const ops = [...document.querySelectorAll(".lt-nec-zona .fp-op")];
  const tops = ops.map((o) => Math.round(o.getBoundingClientRect().top));
  const cruzan = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
  return {
    porFila: tops.filter((t) => t === tops[0]).length,
    chicos: ops.flatMap((o) => {
      const r = o.querySelector(".fp-agrandar").getBoundingClientRect();
      return r.width >= 43.5 && r.height >= 43.5 ? [] : [`${Math.round(r.width)}×${Math.round(r.height)}`];
    }),
    tapan: ops.filter((o) => [".fp-marco", ".tp-op"].some((s) => cruzan(o.querySelector(".fp-agrandar").getBoundingClientRect(), o.querySelector(s).getBoundingClientRect()))).length,
  };
}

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

/** Un caso con forma: acomodo, fotos enteras, tocar (la foto y el texto eligen, agrandar sólo agranda) y el campo y la caja. */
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
    ok(!m.chicos.length && !m.tapan, `${que}: agrandar mide 44 px y no tapa nada${m.chicos.length ? ` (${m.chicos.join(", ")})` : ""}${m.tapan ? ` (tapa en ${m.tapan})` : ""}`);
    if (nombre) await a.foto(nombre);
    await a.en(() => document.addEventListener("click", (e) => (window.__tocado = e.target.closest?.(".tp-op")?.textContent ?? window.__tocado), true));
    const dedo = async (n, q) => {
      const p = await a.en(punto, n, q);
      await a.en(() => (window.__tocado = null));
      await a.tocar(p.x, p.y);
      return p;
    };
    // Con una sola pregunta, tocar la contesta: se prueba frenando el clic antes de que llegue a la app.
    await a.en(() => window.addEventListener("click", (e) => {
      const op = e.target.closest?.(".tp-op");
      if (!op) return;
      window.__tocado = op.textContent;
      e.stopPropagation();
    }, true));
    for (const [n, q, como] of [[0, ".fp-marco", "la foto"], [1, ".fp-marco", "la foto"], [1, ".tp-op", "el texto"]]) {
      const p = await dedo(n, q);
      const t = await a.en(() => window.__tocado);
      ok(p.ahi && t?.startsWith("AB"[n]), `${que}: tocar ${como} de la ${"AB"[n]} la elige${p.ahi ? "" : " (hay algo encima)"}`);
    }
    ok(await a.en(() => !document.querySelector(".visor-img-escena")), `${que}: tocar la foto no la abre`);
    await dedo(0, ".fp-agrandar");
    ok((await a.hasta(() => !!document.querySelector(".visor-img-escena"))) && (await a.en(() => window.__tocado === null)), `${que}: agrandar la abre y no elige`);
  } finally {
    a.cerrar();
  }
}

/** Las opciones que miden más del doble de lo que ocupa lo que tienen adentro (su texto y su foto): cajas vacías estiradas. */
function vacias() {
  return [...document.querySelectorAll(".lt-nec-zona .tp-ops > *")].flatMap((op, k) => {
    const partes = [...op.querySelectorAll(".tp-op-nombre, .tp-op-detalle, .fp-marco, .fp-agrandar"), ...(op.matches(".tp-op") ? [op] : op.querySelectorAll(".tp-op")).values()].filter((e) => !e.matches(".tp-op")).map((e) => e.getBoundingClientRect()).filter((r) => r.height);
    const alto = Math.max(...partes.map((r) => r.bottom)) - Math.min(...partes.map((r) => r.top));
    const b = op.querySelector(".tp-op") ?? op;
    const c = getComputedStyle(b);
    // El renglón más chico que se toca cómodo (44 px) nunca cuenta como caja vacía.
    const justo = Math.max(44, alto + parseFloat(c.paddingTop) + parseFloat(c.paddingBottom));
    const mide = op.getBoundingClientRect().height;
    return mide > justo * 2 ? [`${k + 1}: mide ${Math.round(mide)} y ocupa ${Math.round(justo)}`] : [];
  });
}

/** Foto sólo en algunas opciones: ninguna se estira para emparejar, la foto se ve entera y elige, agrandar no elige, y en la PC el campo es un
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
      return Math.abs(r.width / r.height - de) / de > 0.03 || r.width < 40 ? [`${Math.round(r.width)}×${Math.round(r.height)}`] : [];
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
        return { op: r(".tp-op").width, campo: r(".tp-pie").width, altoOp: r(".tp-op").height, altoCampo: r(".tp-pie").height, foto: r("[data-mirada] img").height };
      });
      ok(Math.abs(lista.op - lista.campo) < 2 && Math.abs(lista.altoOp - lista.altoCampo) < 4, `${que}: el campo mide lo mismo que una opción (${Math.round(lista.op)}×${Math.round(lista.altoOp)} y ${Math.round(lista.campo)}×${Math.round(lista.altoCampo)})`);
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
    const clic = async (s) => {
      const p = await a.en((sel) => {
        const e = document.querySelector(sel);
        e.scrollIntoView({ block: "nearest" });
        const r = e.getBoundingClientRect();
        window.__tocado = null;
        return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
      }, s);
      await a.tocar(p.x, p.y);
      return a.en(() => window.__tocado);
    };
    const base = pc ? ".fp-vista-una[data-mirada]" : ".lt-nec-zona .fp-op[data-elige]";
    const suya = await a.en((s) => document.querySelector(s).dataset.de ?? document.querySelector(`${s} .tp-op`).dataset.num, base);
    ok((await clic(`${base} .fp-foto`)) === suya, `${que}: tocar la foto elige la suya`);
    ok((await clic(`${base} .fp-agrandar`)) === null && (await a.hasta(() => !!document.querySelector(".visor-img-escena"))), `${que}: agrandar la abre y no elige`);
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

/** Las formas, en las tres pantallas. Con `ANTES=1` sólo se sacan las fotos de cómo estaba. */
const FORMAS = [
  ["paradas-3", { 360: 3, 412: 3, pc: 3 }],
  ["paradas-4", { 360: 2, 412: 2, pc: 4 }],
  ["paradas-2", { 360: 2, 412: 2, pc: 2 }],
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
if (!process.env.ANTES && !process.env.PARTE?.match(/^[^1]/)) for (const caso of [lentas, sinMedida]) await caso().catch((e) => ok(false, `se cortó: ${e?.message ?? e}`));
// De a cuatro ventanas: todas juntas no entran en la máquina.
// `PARTE=1/3` corre sólo uno de cada tres casos: las partes se pueden correr a la vez.
const [parte, partes] = (process.env.PARTE ?? "1/1").split("/").map(Number);
const cola = casos.filter((_, k) => k % partes === parte - 1);
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let caso = cola.shift(); caso; caso = cola.shift()) await caso().catch((e) => ok(false, `se cortó: ${e?.message ?? e}`));
}));
console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo ok");
process.exit(fallas ? 1 : 0);
