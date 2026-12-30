#!/usr/bin/env node
// Prueba de punta a punta del celular con el teclado abierto (CDP, sin ventana, datos inventados): con la pregunta «Te espera», lo que
// corre, el cartel de sin cupo y un texto de 12 renglones a la vez, la fila de botones de la caja queda entera a la vista y el
// texto conserva 3 renglones. El teclado es la ventana más baja (`interactive-widget=resizes-content`, index.html). La pantalla de base
// es `lider-techo`; la pregunta y el aviso se copian de sus capturas (`lider-permiso` y `lider-cierre`) y se ponen donde los pone Lider.tsx,
// porque ninguna captura junta las tres cosas.
//   npm run build && node scripts/prueba-caja-teclado.mjs        (FOTOS=<carpeta> [NOMBRE=antes] deja la foto a 412×573)
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const TEXTO = Array.from({ length: 12 }, (_, i) => `Renglón ${i + 1} de lo que estoy escribiendo`).join("\n");
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};
let puertos = 9300 + Math.floor(Math.random() * 500);

async function abrir(letra) {
  const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-caja-")));
  mkdirSync(path.join(tmp, "estado"));
  const puerto = puertos++;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, "c"), XDG_DATA_HOME: path.join(tmp, "d"), XDG_STATE_HOME: path.join(tmp, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: "es", HILOS_FIXTURES: "1", HILOS_CAPTURA: "lider-techo", HILOS_VARIANTE: "tres", HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(tmp, "estado"), HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), HILOS_AGY: "/nonexistent/agy", HILOS_LETRA: String(letra) },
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
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, ...args) => {
    for (let i = 0; i < 300; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(50);
    }
    return null;
  };
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const medida = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });

  /** Carga una captura y espera a que esté `sel`. */
  async function cargar(captura, variante, sel) {
    // `location.replace` no anda (la app no deja navegar desde la página): se navega por CDP.
    const u = new URL(await en(() => location.href));
    u.searchParams.set("captura", captura);
    u.searchParams.set("variante", variante);
    await en(() => (window.__vieja = true));
    await cdp("Page.navigate", { url: u.href });
    if (!(await hasta((sel) => !window.__vieja && !!document.querySelector(sel), sel))) throw new Error(`${captura}: no apareció ${sel}`);
    await espera(400);
  }

  await medida(412, 915);
  if (!(await hasta(() => !!document.querySelector(".app")))) throw new Error("la app no pintó");
  await cargar("lider-permiso", "pildora", ".caja-zona .hoja-lugar");
  const pide = await en(() => document.querySelector(".caja-zona .hoja-lugar").outerHTML);
  // El cartel sale sólo con el chat frenado: el cupo en cero.
  await cargar("lider-cierre", "google-agotado", '.caja-zona .cq[data-cupo="sin"]');
  const aviso = await en(() => document.querySelector(".caja-zona .cq").outerHTML);

  /** La pantalla de base con todo arriba de la caja y el texto largo con el foco puesto. */
  async function armar(width, height, variante) {
    await medida(width, height);
    await cargar("lider-techo", variante, ".caja-zona .compo .techo");
    await en(
      (pide, aviso, texto) => {
        document.querySelector(".app").classList.remove("pointer-events-none");
        const compo = document.querySelector(".caja-zona .compo");
        compo.insertAdjacentHTML("beforebegin", pide + aviso);
        const t = compo.querySelector(".caja textarea");
        t.focus();
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(t, texto);
        t.dispatchEvent(new Event("input", { bubbles: true }));
      },
      pide,
      aviso,
      TEXTO,
    );
    await espera(600);
  }
  const foto = async (archivo) => writeFileSync(archivo, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  return { armar, en, foto, cerrar: async () => (ws.close(), await cerrarElectron(app), rmSync(tmp, { recursive: true, force: true })) };
}

/** Lo que se ve de la caja: cada botón de la fila, el texto y lo de arriba. */
const medirCaja = () => {
  const caja = document.querySelector(".caja-zona .caja");
  const t = caja.querySelector("textarea");
  const cab = document.querySelector(".hilo > .migas").getBoundingClientRect();
  const botones = [...caja.querySelectorAll(".barra-c button")]
    .filter((b) => b.getClientRects().length)
    .map((b) => {
      const r = b.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      return { n: b.getAttribute("aria-label") || b.textContent.trim().slice(0, 20) || b.className, arriba: Math.round(r.top), abajo: Math.round(r.bottom), alto: Math.round(r.height), toca: b.contains(document.elementFromPoint(x, y)) };
    });
  const enviar = caja.querySelector(".barra-c .prim")?.getBoundingClientRect();
  const est = getComputedStyle(t);
  const zona = document.querySelector(".caja-zona").getBoundingClientRect();
  return {
    alto: innerHeight,
    cabecera: Math.round(cab.bottom),
    zona: { arriba: Math.round(zona.top), abajo: Math.round(zona.bottom) },
    enviar: enviar ? Math.round(enviar.bottom) : null,
    botones,
    renglones: Math.round(((t.clientHeight - parseFloat(est.paddingTop) - parseFloat(est.paddingBottom)) / parseFloat(est.lineHeight)) * 10) / 10,
    desplaza: t.scrollHeight > t.clientHeight + 1,
    piezas: [...document.querySelector(".caja-zona").children].map((c) => `${c.classList[0]} ${Math.round(c.getBoundingClientRect().height)}`).join(", "),
  };
};

function comprobar(q, m) {
  ok(m.enviar !== null && m.enviar <= m.alto, `${q} el botón de enviar termina adentro de la ventana (${m.enviar} ≤ ${m.alto})`);
  const fuera = m.botones.filter((b) => b.abajo > m.alto || b.arriba < m.cabecera || !b.toca);
  ok(m.botones.length >= 4 && !fuera.length, `${q} los ${m.botones.length} botones de la fila se ven y se tocan${fuera.length ? `: no ${JSON.stringify(fuera)}` : ""}`);
  ok(m.zona.arriba >= m.cabecera && m.zona.abajo <= m.alto, `${q} la zona de la caja entra entre la cabecera y el borde`);
  ok(m.renglones >= 3 && m.desplaza, `${q} el texto muestra ${m.renglones} renglones y se desplaza adentro`);
}

for (const letra of [15, 18]) {
  const a = await abrir(letra);
  try {
    for (const [W, H] of [
      [412, 573],
      [360, 480],
    ]) {
      const q = `${W}×${H} letra ${letra}:`;
      await a.armar(W, H, "tres");
      const m = await a.en(medirCaja);
      console.log(`     ${q} enviar termina en ${m.enviar} de ${m.alto}; zona ${m.zona.arriba}–${m.zona.abajo}, cabecera ${m.cabecera}; ${m.piezas}`);
      comprobar(q, m);
      if (fotos && W === 412 && letra === 15) await a.foto(path.join(fotos, `teclado-${process.env.NOMBRE ?? "despues"}.png`));
      // Peor: con un mensaje en cola, lo que corre desplegado y una tira de adjuntos.
      await a.armar(W, H, "espera");
      await a.en(async () => {
        document.querySelector(".caja-zona .techo-linea").click();
        const caja = document.querySelector(".caja-zona .caja");
        caja.querySelector(".barra-c").insertAdjacentHTML("beforebegin", '<div class="adjuntos"><span class="miniatura"></span></div>');
        caja.querySelector("textarea").focus();
        await new Promise((r) => setTimeout(r, 600));
      });
      comprobar(`${q} cola, lo que corre abierto y adjuntos:`, await a.en(medirCaja));
    }
    // Sin teclado no cambia nada: los avisos siguen enteros mientras se escribe.
    await a.armar(412, 915, "tres");
    const alta = await a.en(() => ({
      zona: getComputedStyle(document.querySelector(".caja-zona")).display,
      aviso: document.querySelector(".caja-zona .cq .cq-s").getClientRects().length,
      pide: document.querySelector(".caja-zona .hoja-pil small").getClientRects().length,
    }));
    ok(alta.zona === "block" && alta.aviso > 0 && alta.pide > 0, `412×915 letra ${letra}: sin teclado los avisos se ven enteros`);
  } catch (e) {
    ok(false, `letra ${letra}: ${e.stack?.split("\n").slice(0, 3).join(" ")}`);
  } finally {
    await a.cerrar();
  }
}
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
