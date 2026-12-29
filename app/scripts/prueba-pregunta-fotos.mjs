#!/usr/bin/env node
// Una pregunta con fotos en «Te necesita», con las medidas que la rompían: una foto muy ancha de la pregunta (1440x364), una muy alta por opción
// (1440x2934) y el contexto desplegado. Mide que nada de la bandeja se monte sobre el campo, lo que corre ni la caja, que a todas las opciones se
// llegue deslizando con el dedo, que se elijan tocándolas y que el lugar de una foto que tarda no salte. En 412 y 360 px, con el teclado del
// celular abierto y en la PC; con 2 a 4 opciones, con y sin fotos. Datos de muestra: no toca nada de la persona.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-pregunta-fotos.mjs
//   FOTOS=<carpeta>   además deja despues-412.png, despues-360.png, despues-teclado.png y despues-pc.png (con ANTES=1, sólo antes.png)
import { mkdirSync, writeFileSync } from "node:fs";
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
let puertos = 10200 + Math.floor(Math.random() * 500);

async function abrir(variante, { ancho, alto, mobile }) {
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
      HILOS_IDIOMA: "es",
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
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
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
  return { encima: [...new Set(encima)], campo: libre(campo.querySelector("input")), caja: libre(caja.querySelector("textarea")), ancho: document.documentElement.scrollWidth <= innerWidth };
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
      ok(await a.en(() => [...document.querySelectorAll(".lt-nec-zona .fp-op .fp-ver img")].every((i) => getComputedStyle(i).objectFit === "cover" && / 0(%|px)$/.test(getComputedStyle(i).objectPosition))), `${que}: recortadas desde arriba`);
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

const casos = process.env.ANTES ? [conFotos(3)] : [conFotos(2), conFotos(3), conFotos(4), enPc(), sinFotos(), lentas()];
for (const r of await Promise.allSettled(casos)) if (r.status === "rejected") ok(false, `se cortó: ${r.reason?.message ?? r.reason}`);
console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo ok");
process.exit(fallas ? 1 : 0);
