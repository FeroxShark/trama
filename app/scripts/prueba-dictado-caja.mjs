#!/usr/bin/env node
// Prueba del dictado adentro de la caja (CDP, sin ventana, datos inventados), a 412 px (teclado cerrado, 915 px, y abierto, 560) y en PC.
// 1. Fases fijas (capturas `lider-dictado`): la caja y el último mensaje no se mueven ni 1 px, el nombre del modelo se lee entero y nada
//    se dibuja encima, el estado queda en `role="status"` y el error flota sobre la caja.
// 2. Dictado de verdad con un micrófono falso de Chromium (un WAV armado acá): grabar, transcribir y que lleguen las palabras. El texto
//    tiene que estar en el borrador en el primer cuadro después de que vuelve la transcripción, y la caja no cambiar de alto.
//    Se repite con movimiento reducido, y se prueban el error y el toque que descarta.
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-dictado-caja.mjs      (FOTOS=<carpeta>: fotos y cuadros para el GIF)
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const TEXTO = "Veo que estoy escribiendo código o leyendo un archivo y quiero dictarlo";
// IDIOMA=en LETRA=17 para las otras combinaciones (la app arranca con una sola).
const ESCALA = Number(process.env.ESCALA) || 1;
const IDIOMA = process.env.IDIOMA === "en" ? "en" : "es";
const LETRA = process.env.LETRA === "17" ? "17" : "15";
const ES = IDIOMA === "en" ? "Transcribing" : "Transcribiendo";
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};
let puertos = 9800 + Math.floor(Math.random() * 300);

/** La «voz» del micrófono falso: tono con armónicos que sube y baja como al hablar, con una pausa. */
function voz(archivo) {
  const hz = 48000;
  const n = hz * 4;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(hz, 24);
  b.writeUInt32LE(hz * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / hz;
    const silaba = Math.abs(Math.sin(Math.PI * 3.2 * t)) * (t % 2 < 1.5 ? 1 : 0.04);
    const tono = [1, 2, 3, 5, 7].reduce((a, k) => a + Math.sin(2 * Math.PI * 170 * k * t) / k, 0);
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, tono * silaba * 0.3)) * 32767), 44 + i * 2);
  }
  writeFileSync(archivo, b);
}

async function abrir({ captura = "lider-dictado", otra = true } = {}) {
  const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-dictado-")));
  mkdirSync(path.join(tmp, "estado"));
  const puerto = puertos++;
  const wav = path.join(tmp, "voz.wav");
  voz(wav);
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`, "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`], {
    env: { ...process.env, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, "c"), XDG_DATA_HOME: path.join(tmp, "d"), XDG_STATE_HOME: path.join(tmp, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: IDIOMA, HILOS_FIXTURES: "1", HILOS_CAPTURA: captura, HILOS_VARIANTE: "libre", HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(tmp, "estado"), HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), HILOS_AGY: "/nonexistent/agy", HILOS_LETRA: LETRA },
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
  if (!url && otra) {
    // Un servidor cargado o un puerto tomado: se prueba una vez más, con otro puerto, y queda dicho.
    console.log(`      la app no abrió en 30 s (puerto ${puerto}): un intento más`);
    await cerrarElectron(app);
    return abrir({ captura, otra: false });
  }
  if (!url) throw new Error("la app no abrió");
  const ws = new WebSocket(url);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    // Un error de la página (React cortando un bucle de dibujo, por ejemplo) es una falla aunque después se recupere.
    const error = m.method === "Runtime.exceptionThrown" ? m.params.exceptionDetails.exception?.description : m.method === "Runtime.consoleAPICalled" && m.params.type === "error" ? m.params.args.map((a) => a.value ?? a.description ?? "").join(" ") : null;
    if (error) ok(false, `error en la página: ${error.slice(0, 300)}`);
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
  await cdp("Runtime.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const medida = (width, height, mobile = true) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: ESCALA, mobile });

  /** Carga una captura de `lider-dictado` con la variante `variante` y espera la caja. */
  async function cargar(variante) {
    const u = new URL(await en(() => location.href));
    u.searchParams.set("captura", "lider-dictado");
    u.searchParams.set("variante", variante);
    await en(() => (window.__vieja = true));
    await cdp("Page.navigate", { url: u.href });
    if (!(await hasta((sel) => !window.__vieja && !!document.querySelector(sel), ".caja-zona .caja.pozo"))) throw new Error(`no apareció la caja (${variante})`);
    await espera(500);
  }

  await medida(412, 915);
  if (!(await hasta(() => !!document.querySelector(".app")))) throw new Error("la app no pintó");

  /** Pone el texto en la caja (como lo haría el teclado) y espera que la caja se acomode. */
  const poner = (texto) =>
    en((t) => {
      const ta = document.querySelector(".caja-zona .caja textarea");
      ta.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, t);
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }, texto);

  const foto = async (archivo) => writeFileSync(archivo, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  return {
    cdp,
    hasta,
    cargar,
    poner,
    medida,
    en,
    foto,
    cerrar: async () => (ws.close(), await cerrarElectron(app), rmSync(tmp, { recursive: true, force: true })),
  };
}

/** Lo que se ve: la caja, el último mensaje, el modelo, lo dibujado por el dictado y el error. */
const medir = () => {
  const r1 = (v) => Math.round(v * 10) / 10;
  const caja = document.querySelector(".caja-zona .caja.pozo").getBoundingClientRect();
  const msgs = [...document.querySelectorAll(".hilo .yo, .hilo .ia, .hilo [data-msg]")];
  const ult = msgs.length ? msgs[msgs.length - 1].getBoundingClientRect() : null;
  const flota = document.querySelector(".caja-zona .dic-flota");
  const ta = document.querySelector(".caja-zona .caja textarea");
  const tr = ta.getBoundingClientRect();
  const nombre = document.querySelector(".caja-zona .barra-c .cm-n");
  const boton = nombre?.closest("button")?.getBoundingClientRect() ?? null;
  const dibujos = [...document.querySelectorAll(".caja-zona .dic-logo-caja, .caja-zona .dic-trazos i, .caja-zona .dic-etiq")].map((e) => e.getBoundingClientRect());
  const logoDic = document.querySelector(".caja-zona .dic-logo-caja")?.getBoundingClientRect();
  // ¿El logo o la etiqueta caen sobre lo escrito? Los renglones del borrador, medidos en el espejo.
  const espejo = document.querySelector(".caja-zona .dic-espejo");
  let sobreTexto = 0;
  if (espejo?.firstChild && ta.value) {
    const rango = document.createRange();
    rango.setStart(espejo.firstChild, 0);
    rango.setEnd(espejo.firstChild, ta.value.trimEnd().length);
    const renglones = [...rango.getClientRects()];
    const slot = [...document.querySelectorAll(".caja-zona .dic-logo-caja, .caja-zona .dic-etiq")].map((e) => e.getBoundingClientRect());
    sobreTexto = slot.filter((d) => renglones.some((l) => d.right > l.left + 2 && d.left < l.right - 2 && d.bottom > l.top + 5 && d.top < l.bottom - 5)).length;
  }
  const botones = [...document.querySelectorAll(".caja-zona .barra-c button")].map((b) => b.getBoundingClientRect()).filter((b) => b.width > 0);
  const pisa = (a, b) => a.right > b.left + 0.5 && a.left < b.right - 0.5 && a.bottom > b.top + 0.5 && a.top < b.bottom - 0.5;
  const etiq = document.querySelector(".caja-zona .dic-etiq");
  return {
    caja: { top: r1(caja.top), bottom: r1(caja.bottom), alto: r1(caja.height) },
    ultimo: ult ? r1(ult.bottom) : null,
    texto: ta.value,
    ta: { izq: r1(tr.left), der: r1(tr.right), ancho: r1(tr.width) },
    modelo: nombre ? { texto: nombre.textContent, entero: nombre.scrollWidth <= nombre.clientWidth, visible: nombre.getClientRects().length > 0 } : null,
    encima: dibujos.filter((d) => botones.some((b) => pisa(d, b))).length,
    sobreTexto,
    afuera: dibujos.filter((d) => d.left < tr.left - 1 || d.right > tr.right + 1 || d.top < caja.top - 1 || d.bottom > caja.bottom + 1).length,
    logo: !!logoDic,
    trazos: document.querySelectorAll(".caja-zona .dic-trazos i").length,
    etiqueta: etiq?.textContent ?? null,
    estado: [...document.querySelectorAll('.caja-zona [role="status"]')].map((e) => e.textContent).join("|"),
    aro: !!document.querySelector(".caja-zona .dic .gira"),
    flota: flota ? { texto: flota.textContent, bottom: Math.round(flota.getBoundingClientRect().bottom), cajaTop: Math.round(caja.top) } : null,
  };
};

const cajaQuieta = (a, b) => Math.abs(a.caja.top - b.caja.top) < 1 && Math.abs(a.caja.bottom - b.caja.bottom) < 1;
const chatQuieto = (a, b) => a.ultimo === null || b.ultimo === null || Math.abs(a.ultimo - b.ultimo) < 1;
const modeloEntero = (m) => !!m.modelo && m.modelo.entero && m.modelo.visible && m.encima === 0;

async function fasesFijas() {
  const app = await abrir();
  try {
    for (const [ancho, alto, movil] of [[412, 915, true], [412, 560, true], [1280, 800, false]]) {
      const q = `[fija ${ancho}×${alto} ${IDIOMA} ${LETRA}]`;
      await app.medida(ancho, alto, movil);
      for (const texto of ["", TEXTO]) {
        const con = `${q} ${texto ? "con texto" : "sin texto"}:`;
        const m = {};
        for (const variante of ["libre", "grabando", "transcribiendo", "transcribiendo-largo", "error"]) {
          await app.cargar(variante);
          if (texto) await app.poner(texto);
          await espera(400);
          m[variante] = await app.en(medir);
          if (fotos) await app.foto(path.join(fotos, `${ancho}x${alto}-${variante}${texto ? "-texto" : ""}.png`));
        }
        for (const v of ["grabando", "transcribiendo", "transcribiendo-largo", "error"]) ok(cajaQuieta(m.libre, m[v]) && chatQuieto(m.libre, m[v]), `${con} ni la caja ni el chat se mueven libre→${v} (${m.libre.caja.alto} / ${m[v].caja.alto} px)`);
        for (const v of ["grabando", "transcribiendo", "transcribiendo-largo"]) {
          ok(modeloEntero(m[v]), `${con} ${v}: «${m[v].modelo?.texto}» entero y sin nada encima (${m[v].encima})`);
          ok(m[v].logo && m[v].afuera === 0, `${con} ${v}: el logo está en la caja y nada se sale (${m[v].afuera})`);
          ok(m[v].sobreTexto === 0, `${con} ${v}: nada tapa lo escrito (${m[v].sobreTexto})`);
        }
        const t = m.transcribiendo;
        // Con el último renglón lleno puede no haber lugar para trazos; con la caja vacía siempre lo hay.
        if (!texto) ok(t.trazos > 0, `${con} hay trazos mientras transcribe (${t.trazos}, caja de ${t.ta.ancho} px)`);
        ok(t.estado.includes(ES) && !t.aro, `${con} el estado queda para lectores de pantalla y el micrófono sin aro`);
        ok(t.etiqueta === null || t.etiqueta === ES, `${con} etiqueta a la vista: ${t.etiqueta ?? "(no entra: sólo role=status)"}`);
        ok(m["transcribiendo-largo"].estado.includes("5 s"), `${con} pasados 4 s dice cuánto lleva (${m["transcribiendo-largo"].etiqueta ?? "sólo role=status"})`);
        ok(m.error.flota && m.error.flota.bottom <= m.error.flota.cajaTop && !m.error.logo, `${con} el error flota sobre la caja y el logo vuelve a su lugar`);
      }
    }
  } finally {
    await app.cerrar();
  }
}

/** Dictado entero con el micrófono falso. `reducido`: con movimiento reducido. */
async function deVerdad({ ancho, alto, movil, reducido = false, borrador = "", cuadros = false }) {
  const app = await abrir({ captura: "lider" });
  const q = `[real ${ancho}×${alto}${reducido ? " reducido" : ""}${borrador ? " con borrador" : ""}]`;
  let grabando = null;
  try {
    await app.medida(ancho, alto, movil);
    await app.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reducido ? "reduce" : "no-preference" }] });
    ok(await app.hasta(() => !!document.querySelector(".caja-zona .caja textarea") && !!document.querySelector(".caja-zona .dic .dic-b")), `${q} hay caja con micrófono`);
    await espera(600);
    if (borrador) {
      await app.poner(borrador);
      // La caja pasa a dos renglones y el chat se acomoda.
      await espera(600);
    }
    await app.en(() => {
      document.activeElement?.blur();
      window.__dictarFalso = () => new Promise((listo, falla) => ((window.__llega = listo), (window.__falla = falla)));
    });
    const tocar = () => app.en(() => document.querySelector(".caja-zona .dic .dic-b").click());
    const antes = await app.en(medir);
    if (cuadros) grabando = filmar(app, path.join(fotos, `cuadros-${ancho}`));
    await espera(300);

    await tocar();
    ok(await app.hasta(() => !!document.querySelector('.caja-zona .dic .dic-b[data-fase="grabando"]')), `${q} graba con el micrófono falso`);
    await espera(400);
    const escalas = new Set();
    for (let i = 0; i < 14; i++) {
      escalas.add(await app.en(() => document.querySelector(".caja-zona .dic-voz")?.style.transform ?? ""));
      await espera(130);
    }
    const g = await app.en(medir);
    if (fotos) await app.foto(path.join(fotos, `real-${ancho}x${alto}-1-grabando${borrador ? "-texto" : ""}.png`));
    ok(g.logo && modeloEntero(g) && cajaQuieta(antes, g), `${q} hablando: logo en la caja, modelo entero, caja quieta`);
    ok(reducido ? escalas.size === 1 && escalas.has("") : escalas.size > 1 && !escalas.has(""), `${q} el logo ${reducido ? "queda quieto" : "sigue el volumen de la voz"} (${[...escalas].slice(0, 5).join(" ")})`);

    await tocar();
    ok(await app.hasta(() => !!window.__llega), `${q} el audio grabado llega a transcribir`);
    await espera(900);
    const t = await app.en(medir);
    if (fotos) await app.foto(path.join(fotos, `real-${ancho}x${alto}-2-transcribiendo${borrador ? "-texto" : ""}.png`));
    ok(t.logo && t.trazos > 0 && modeloEntero(t) && cajaQuieta(antes, t) && chatQuieto(antes, t), `${q} transcribiendo: logo y ${t.trazos} trazos, modelo entero, caja ${t.caja.alto} px (antes ${antes.caja.alto}, arriba ${antes.caja.top}→${t.caja.top}, chat ${antes.ultimo}→${t.ultimo}, encima ${t.encima})`);
    await espera(3600);
    const largo = await app.en(medir);
    if (fotos) await app.foto(path.join(fotos, `real-${ancho}x${alto}-3-transcribiendo-5s${borrador ? "-texto" : ""}.png`));
    ok(/ [45] s/.test(largo.estado), `${q} a los 5 s dice cuánto lleva (${largo.etiqueta ?? largo.estado})`);

    const DICHO = "cuando transcribe ahora se ve bien";
    const primero = await app.en(
      (dicho) =>
        new Promise((ok) => {
          window.__llega(dicho);
          requestAnimationFrame(() => {
            const ta = document.querySelector(".caja-zona .caja textarea");
            ok({ texto: ta.value, copia: !!document.querySelector(".caja-zona .dic-llega") });
          });
        }),
      DICHO,
    );
    ok(primero.texto.endsWith(DICHO), `${q} el texto está en el borrador en el primer cuadro («${primero.texto.slice(-40)}»)`);
    ok(reducido ? !primero.copia : primero.copia, `${q} ${reducido ? "sin animación de llegada" : "la copia animada va encima"}`);
    await espera(200);
    if (fotos) await app.foto(path.join(fotos, `real-${ancho}x${alto}-4-llegando${borrador ? "-texto" : ""}.png`));
    await espera(1500);
    const fin = await app.en(medir);
    if (fotos) await app.foto(path.join(fotos, `real-${ancho}x${alto}-5-listo${borrador ? "-texto" : ""}.png`));
    ok(!fin.logo && fin.texto.endsWith(DICHO) && modeloEntero(fin), `${q} al terminar el logo vuelve a su lugar y queda el texto`);
    const resto = await app.en(() => ({ marca: document.querySelector(".caja-zona .barra-c")?.dataset.dic ?? null, fuera: !!document.querySelector(".caja-zona .barra-c[data-dic-logo]"), vuela: !!document.querySelector(".dic-viaja"), escena: document.querySelector(".cm-casa .mm-logo")?.style.opacity ?? "" }));
    ok(!resto.marca && !resto.fuera && !resto.vuela, `${q} no queda nada colgado (${JSON.stringify(resto)})`);
    if (grabando) await grabando.parar();
    grabando = null;

    // Error: el texto de hoy, a la vista, y el toque reintenta. Después, el descarte.
    await tocar();
    await app.hasta(() => !!document.querySelector('.caja-zona .dic .dic-b[data-fase="grabando"]'));
    await espera(900);
    await app.en(() => (window.__llega = null));
    await tocar();
    ok(await app.hasta(() => !!window.__llega), `${q} el segundo dictado llega a transcribir`);
    await app.en(() => window.__falla(new Error("se cortó")));
    await app.hasta(() => !!document.querySelector('.caja-zona .dic .dic-b[data-fase="error"]'));
    await espera(600);
    const e = await app.en(medir);
    ok(e.flota && !e.logo && modeloEntero(e), `${q} si falla: aviso a la vista (${e.flota?.texto}) y el logo en su lugar`);
    await app.en(() => document.querySelector('.caja-zona .dic button.clip').click());
    ok(await app.hasta(() => !!document.querySelector('.caja-zona .dic .dic-b[data-fase="libre"]')), `${q} se descarta con el mismo toque de hoy`);

    // Un toque sin querer: «Muy corta» flota, sin empujar.
    await tocar();
    await app.hasta(() => !!document.querySelector('.caja-zona .dic .dic-b[data-fase="grabando"]'));
    const previo = await app.en(medir);
    await tocar();
    await espera(250);
    const c = await app.en(medir);
    ok(c.flota && c.flota.bottom <= c.flota.cajaTop && cajaQuieta(previo, c), `${q} «${c.flota?.texto}» flota sin empujar la caja`);
  } finally {
    await grabando?.parar();
    await app.cerrar();
  }
}

/** Fotos seguidas mientras corre el dictado, con su hora, para armar el GIF. */
function filmar(app, carpeta) {
  mkdirSync(carpeta, { recursive: true });
  let sigue = true;
  const marcas = [];
  const corre = (async () => {
    for (let i = 0; sigue; i++) {
      const archivo = path.join(carpeta, `${String(i).padStart(4, "0")}.png`);
      marcas.push([archivo, performance.now()]);
      await app.foto(archivo);
      await espera(60);
    }
    writeFileSync(path.join(carpeta, "lista.txt"), marcas.map(([a, t], k) => `file '${a}'\nduration ${(((marcas[k + 1]?.[1] ?? t + 500) - t) / 1000).toFixed(3)}`).join("\n"));
  })();
  return { parar: () => ((sigue = false), corre) };
}

// Ya de dos renglones, como en el boceto.
const BORRADOR = "Bueno, ya están todas las cosas actualizadas o qué? Otra cosa:";
await fasesFijas();
await deVerdad({ ancho: 412, alto: 915, movil: true, cuadros: !!fotos });
await deVerdad({ ancho: 412, alto: 560, movil: true, borrador: BORRADOR });
await deVerdad({ ancho: 412, alto: 915, movil: true, reducido: true });
await deVerdad({ ancho: 1280, alto: 800, movil: false, borrador: BORRADOR, cuadros: !!fotos });
console.log(fallas ? `\n${fallas} falla(s)` : "\nTodo ok");
process.exit(fallas ? 1 : 0);
