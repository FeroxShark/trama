#!/usr/bin/env node
// La rueda y la barra del chat en la computadora (src/hilo/rueda-chat.ts, barra-chat.css), con la app offscreen (HILOS_PRUEBA,
// fixtures y fakes, nunca la Trama de verdad) y ruedas y clics de verdad por CDP:
//   - la rueda sobre cada pieza que flota encima del chat (pastilla de fondo, tarjeta de estado, cola, «esperando workers», márgenes)
//     mueve la conversación; la caja con varias líneas se desplaza sola; el esfuerzo cambia de nivel; Ctrl+rueda no toca nada;
//   - en un chat largo, la barra se arrastra con lo anterior cargándose y con texto llegando, y un clic en la pista salta ahí.
// Sale con 1 si algo falla.
//   npm run build && node scripts/prueba-rueda-chat.mjs        (FOTOS=<carpeta> deja capturas a 1892x1052, claro y oscuro)
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { esperarYBorrar } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function abrir(captura, variante, ancho, alto, extra = {}) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-rueda-"));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const base = { ...process.env };
  // Heredadas de quien lanza (un worker, el motor): con ellas Electron correría como Node pelado.
  for (const k of ["ELECTRON_RUN_AS_NODE", "HILOS_MOTOR", "TRAMA_UNIDAD"]) delete base[k];
  const proc = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: {
      ...base,
      HILOS_PRUEBA: "200",
      HILOS_CAPTURA: captura,
      HILOS_CAPTURA_MS: "200000",
      HILOS_VARIANTE: variante,
      HILOS_IDIOMA: "es",
      HILOS_TAM: `${ancho} ${alto}`,
      HILOS_STATE: path.join(tmp, "hilos"),
      HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
      HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
      PA_STATE: path.join(tmp, "pa"),
      HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
      HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
      HILOS_AGY: "/nonexistent/agy",
      HILOS_TABLERO: "/bin/false",
      ...extra,
    },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 150 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      url = ts.find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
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
  let cerrado = false;
  ws.addEventListener("close", () => {
    cerrado = true;
    for (const r of pend.values()) r({ result: { exceptionDetails: { exception: { description: "la ventana de prueba se cerró antes de contestar" } } } });
    pend.clear();
  });
  const cdp = (method, params = {}) =>
    new Promise((r) => {
      if (cerrado) return r({ result: { exceptionDetails: { exception: { description: "la ventana de prueba ya estaba cerrada" } } } });
      const id = ++n;
      pend.set(id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  await cdp("Page.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false });
  await espera(3000);
  // Las capturas apagan el puntero en toda la app (para que no salga un hover de casualidad): acá el mouse es la prueba.
  await en(() => document.querySelector(".app").classList.remove("pointer-events-none"));
  const raton = (type, x, y, mas = {}) => cdp("Input.dispatchMouseEvent", { type, x, y, button: "none", ...mas });
  const rueda = async (p, dy, mas = {}) => {
    await raton("mouseWheel", p.x, p.y, { deltaX: 0, deltaY: dy, ...mas });
    await espera(350);
  };
  const foto = async (nombre) => {
    if (!fotos) return;
    await espera(400);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  };
  const cerrar = async () => {
    ws.close();
    proc.kill();
    await esperarYBorrar(tmp, proc);
  };
  return { cdp, en, raton, rueda, foto, cerrar };
}

/** El centro de la primera pieza de `sel` (o `null`), y si lo que está ahí es ella. */
const centro = (sel) => {
  const e = document.querySelector(sel);
  if (!e) return null;
  const r = e.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const p = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  return { ...p, es: e.contains(document.elementFromPoint(p.x, p.y)) };
};
const arriba = () => document.querySelector(".conv-zona").scrollTop;
/** La conversación por la mitad, con alto de sobra para moverse (si la de muestra es corta, se le antepone relleno). */
const alMedio = () => {
  const z = document.querySelector(".conv-zona");
  if (z.scrollHeight - z.clientHeight < 800) {
    const x = document.createElement("div");
    x.style.cssText = "height:1600px;flex:none";
    z.firstElementChild.prepend(x);
  }
  z.scrollTop = Math.round((z.scrollHeight - z.clientHeight) / 2);
};

/** La rueda sobre `sel` mueve la conversación, para arriba y para abajo. */
async function sobre(a, sel, que) {
  await a.en(alMedio);
  await espera(250);
  const p = await a.en(centro, sel);
  if (!p?.es) return ok(false, `${que}: no está a la vista (${sel}) ${JSON.stringify(p)}`);
  const antes = await a.en(arriba);
  await a.rueda(p, -200);
  const sube = await a.en(arriba);
  await a.rueda(p, 200);
  const baja = await a.en(arriba);
  ok(sube < antes - 100 && baja > sube + 100, `${que}: la rueda mueve el chat (${antes} → ${sube} → ${baja})`);
}

/** Un punto del margen, al costado izquierdo o derecho de la caja. */
const margen = (lado = "izq") => {
  const c = document.querySelector(".caja-zona").getBoundingClientRect();
  const h = document.querySelector(".conv-zona").parentElement.getBoundingClientRect();
  const x = lado === "der" ? Math.round((c.right + h.right) / 2) : Math.round((h.left + c.left) / 2);
  const hay = lado === "der" ? h.right - c.right : c.left - h.left;
  return { x, y: Math.round(c.top + c.height / 2), hay };
};

/** Oyentes `wheel` o `touchmove` no pasivos sobre `sel` o cualquiera de sus ancestros (incluidos `document` y `window`). */
async function noPasivos(a, sel) {
  const r = await a.cdp("Runtime.evaluate", {
    expression: `(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return [];
      const cadena = [];
      for (let x = el; x; x = x.parentElement) cadena.push(x);
      cadena.push(document, window);
      return cadena;
    })()`,
    returnByValue: false,
  });
  const props = await a.cdp("Runtime.getProperties", { objectId: r.result.result.objectId, ownProperties: true });
  const hallados = [];
  for (const p of props.result.result) {
    if (!/^\d+$/.test(p.name) || !p.value?.objectId) continue;
    const ls = await a.cdp("DOMDebugger.getEventListeners", { objectId: p.value.objectId });
    for (const l of ls.result?.listeners ?? []) {
      if ((l.type === "wheel" || l.type === "touchmove") && !l.passive) hallados.push({ nodo: p.value.description, tipo: l.type });
    }
  }
  return hallados;
}

async function piezas() {
  let a = await abrir("lider-trabajando", "fondo", 1400, 800);
  try {
    const bloquean = await noPasivos(a, ".conv-zona");
    ok(bloquean.length === 0, `sin oyentes wheel/touchmove no pasivos sobre los mensajes (${JSON.stringify(bloquean)})`);
    const bloqueanLista = await noPasivos(a, ".lista");
    ok(bloqueanLista.length === 0, `sin oyentes wheel/touchmove no pasivos sobre la barra lateral (${JSON.stringify(bloqueanLista)})`);

    await sobre(a, ".conv-zona ~ .caja-zona .techo-linea", "línea de lo que corre");
    await sobre(a, ".caja-zona .caja", "la caja de un renglón");

    // La columna del chat es ancha: para que quede un margen de verdad al costado, este caso va en una ventana más ancha.
    const ventana = (width) => a.cdp("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await ventana(1800);
    await espera(400);
    await a.en(alMedio);
    const m = await a.en(margen, "izq");
    const antes = await a.en(arriba);
    await a.rueda(m, -200);
    ok(m.hay > 40 && (await a.en(arriba)) < antes - 100, "margen izquierdo de la caja: la rueda mueve el chat");
    await a.en(alMedio);
    const mDer = await a.en(margen, "der");
    const antesDer = await a.en(arriba);
    await a.rueda(mDer, -200);
    ok(mDer.hay > 40 && (await a.en(arriba)) < antesDer - 100, "margen derecho de la caja: la rueda mueve el chat");
    await ventana(1400);
    await espera(400);

    const antesCtrl = await a.en(arriba);
    await a.rueda(await a.en(centro, ".caja-zona .techo-linea"), -200, { modifiers: 2 });
    ok((await a.en(arriba)) === antesCtrl, "Ctrl+rueda no mueve el chat");

    // Menú de comandos (`role="listbox"`) sobre la caja: la rueda no se la roba el chat.
    await a.en(() => document.querySelector(".caja textarea").focus());
    await a.cdp("Input.insertText", { text: "/" });
    await espera(300);
    const menuPt = await a.en(centro, '.caja-zona [role="listbox"]');
    if (menuPt?.es) {
      await a.en(alMedio);
      const chatMenu0 = await a.en(arriba);
      await a.rueda(menuPt, -200);
      ok((await a.en(arriba)) === chatMenu0, "menú sobre la caja: la rueda no mueve el chat");
    } else ok(false, `no abrió el menú de comandos (${JSON.stringify(menuPt)})`);
    await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", windowsVirtualKeyCode: 27 });
    await a.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", windowsVirtualKeyCode: 27 });
    await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", windowsVirtualKeyCode: 8 });
    await a.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", windowsVirtualKeyCode: 8 });
    await espera(200);

    // Un diálogo (`role="dialog"`) dentro de la zona de la caja tampoco pasa su rueda al chat.
    await a.en(() => {
      const d = document.createElement("div");
      d.id = "prueba-dialogo-rueda";
      d.setAttribute("role", "dialog");
      d.style.cssText = "position:absolute;inset:0;z-index:30";
      document.querySelector(".caja-zona").append(d);
    });
    await a.en(alMedio);
    const dlgPt = await a.en(centro, "#prueba-dialogo-rueda");
    const chatDlg0 = await a.en(arriba);
    await a.rueda(dlgPt, -200);
    ok(dlgPt?.es && (await a.en(arriba)) === chatDlg0, "diálogo sobre la caja: la rueda no mueve el chat");
    await a.en(() => document.querySelector("#prueba-dialogo-rueda")?.remove());

    // La caja con muchas líneas se desplaza sola; en su tope, sigue el chat.
    await a.en(() => document.querySelector(".caja textarea").focus());
    await a.cdp("Input.insertText", { text: Array.from({ length: 60 }, (_, i) => `renglón ${i}`).join("\n") });
    await espera(400);
    await a.en(alMedio);
    const t = await a.en(centro, ".caja textarea");
    const caja = () => document.querySelector(".caja textarea").scrollTop;
    const chat0 = await a.en(arriba);
    const caja0 = await a.en(caja);
    await a.rueda(t, -100);
    const caja1 = await a.en(caja);
    ok(caja1 < caja0 && (await a.en(arriba)) === chat0, `la caja con varias líneas se desplaza sola (${caja0} → ${caja1})`);
    await a.en(() => (document.querySelector(".caja textarea").scrollTop = 0));
    await a.rueda(t, -200);
    ok((await a.en(arriba)) < chat0 - 100, "con la caja en su tope, la rueda pasa al chat");

    const esf = await a.en(centro, ".caja-zona .cm-boton");
    if (esf?.es) {
      await a.en(alMedio);
      const nivel = () => document.querySelector(".cm-e").textContent;
      const [n0, c0] = [await a.en(nivel), await a.en(arriba)];
      await a.rueda(esf, 100);
      const n1 = await a.en(nivel);
      ok(n1 !== n0 && (await a.en(arriba)) === c0, `la rueda sobre el esfuerzo cambia el nivel (${n0} → ${n1}) sin mover el chat`);
    } else ok(false, "no está el selector de esfuerzo");

    // El techo abierto: su desplazamiento primero, el chat cuando no le queda.
    await a.en(alMedio);
    await espera(250);
    const lugar = () => [document.querySelector(".conv-zona").scrollTop, document.querySelector(".caja").getBoundingClientRect().bottom];
    const antesAbrir = await a.en(lugar);
    await a.en(() => document.querySelector(".caja-zona .techo-linea").click());
    await espera(400);
    const alAbrir = await a.en(lugar);
    ok(String(antesAbrir) === String(alAbrir), `abrir el techo no mueve la caja ni lo que se está leyendo (${antesAbrir} → ${alAbrir})`);
    await a.en(() => {
      const l = document.querySelector(".techo-rollo");
      l.style.maxHeight = "3rem";
      l.scrollTop = l.scrollHeight;
    });
    await a.en(alMedio);
    const li = await a.en(centro, ".techo-rollo");
    const lista = () => document.querySelector(".techo-rollo").scrollTop;
    const [l0, c0] = [await a.en(lista), await a.en(arriba)];
    await a.rueda(li, -40);
    ok((await a.en(lista)) < l0 && (await a.en(arriba)) === c0, "el techo abierto se mueve él");
  } finally {
    await a.cerrar();
  }

  a = await abrir("lider-cola", "largo", 1400, 800);
  try {
    await sobre(a, ".caja-zona .band-tope", "solapa de la cola");
  } finally {
    await a.cerrar();
  }

  a = await abrir("lider-trabaja", "pensando-junto", 1400, 800);
  try {
    await sobre(a, ".caja-zona .techo-linea", "la línea de lo que corre de fondo");
  } finally {
    await a.cerrar();
  }

  a = await abrir("lider-avisos", "", 1400, 800);
  try {
    await sobre(a, ".caja-zona", "avisos del pie");
  } finally {
    await a.cerrar();
  }
}

/** La barra: dónde está el agarre (los mismos números que barra-chat.css). */
const barra = () => {
  const z = document.querySelector(".conv-zona");
  const r = z.getBoundingClientRect();
  const pista = z.clientHeight - 8;
  const agarre = Math.max(40, (pista * z.clientHeight) / z.scrollHeight);
  const y = r.top + 4 + (z.scrollTop / (z.scrollHeight - z.clientHeight)) * (pista - agarre);
  return { x: Math.round(r.right - 8), y: Math.round(y + agarre / 2), agarre: Math.round(agarre), arriba: Math.round(r.top), abajo: Math.round(r.bottom), ancho: z.offsetWidth - z.clientWidth, visible: document.elementFromPoint(r.right - 8, r.top + r.height / 2) === z };
};
const estado = () => {
  const z = document.querySelector(".conv-zona");
  const r = z.getBoundingClientRect();
  let ancla = null;
  for (const x of z.querySelector(".conv").children) {
    const b = x.getBoundingClientRect();
    if (b.bottom > r.top + 2) {
      ancla = { texto: (x.textContent ?? "").slice(0, 60), y: Math.round(b.top - r.top) };
      break;
    }
  }
  return { top: Math.round(z.scrollTop), alto: z.scrollHeight, lejos: Math.round(z.scrollHeight - z.scrollTop - z.clientHeight), ancla };
};
/** El primer `estado` que cumple `cumple`, o el último visto al pasar el tope (ahí lo dice el `ok` que sigue). La ventana de la
 * prueba está oculta y pinta cuando puede: lo que mueve la barra puede tardar segundos en aplicarse, así que no se espera por reloj. */
async function cuando(a, cumple, tope = 10_000) {
  const fin = Date.now() + tope;
  let e = await a.en(estado);
  while (!cumple(e) && Date.now() < fin) {
    await espera(50);
    e = await a.en(estado);
  }
  return e;
}
const texto = () => {
  const c = document.querySelector(".conv").getBoundingClientRect();
  return Math.round(c.left + c.width / 2 - (document.querySelector(".caja-zona").getBoundingClientRect().left + document.querySelector(".caja-zona").getBoundingClientRect().width / 2));
};

async function barraLarga() {
  const a = await abrir("lider-formato", "paginada", 1400, 800);
  try {
    let b = await a.en(barra);
    ok(b.visible && b.ancho === 32, `la barra está a la vista, sin nada encima (lugar reservado: ${b.ancho} px, 16 de cada lado)`);
    ok(b.agarre >= 40, `el agarre mide ${b.agarre} px con el chat larguísimo`);
    ok(Math.abs(await a.en(texto)) <= 1, "el texto queda centrado sobre la caja");

    // Con texto llegando: se manda «novela» y se agarra la barra mientras crece.
    await a.en(() => document.querySelector("textarea").focus());
    await a.cdp("Input.insertText", { text: "novela" });
    for (const type of ["keyDown", "keyUp"]) await a.cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : undefined });
    await espera(1200);
    ok((await a.en(estado)).lejos < 8, "trabajando, el chat sigue el fondo");
    b = await a.en(barra);
    await a.raton("mouseMoved", b.x, b.y);
    await a.raton("mousePressed", b.x, b.y, { button: "left", buttons: 1, clickCount: 1 });
    // Agarrado y quieto, con texto entrando: no se mueve.
    const q0 = await a.en(estado);
    await espera(1500);
    const q1 = await cuando(a, (e) => e.alto > q0.alto);
    ok(q1.alto > q0.alto && q1.top === q0.top, `agarrada y quieta, lo que llega no la mueve (alto ${q0.alto} → ${q1.alto}, top ${q0.top} → ${q1.top})`);

    // Arrastrar de a poco hasta arriba: carga lo anterior sin soltarse ni saltar.
    const mover = (y) => a.raton("mouseMoved", b.x, y, { button: "left", buttons: 1 });
    await mover(b.y - 120);
    const m1 = await cuando(a, (e) => e.top < q1.top - 200 && e.lejos > 200);
    ok(m1.top < q1.top - 200 && m1.lejos > 200, `arrastrar sube y suelta el fondo (faltan ${m1.lejos} px)`);
    await espera(1000);
    const m2 = await a.en(estado);
    ok(m2.ancla?.texto === m1.ancla?.texto && Math.abs(m2.ancla.y - m1.ancla.y) <= 24, "arriba y con texto llegando, se queda donde está");

    // Hasta el tope: agarrada no pide lo anterior (cada página la devolvería arriba de todo); el lugar no salta.
    await mover(b.arriba - 20);
    const c1 = await cuando(a, (e) => e.top === 0);
    await espera(1200);
    const c2 = await a.en(estado);
    ok(c1.top === 0 && c2.top === 0 && c2.ancla?.texto === c1.ancla?.texto, `agarrada en el tope se queda quieta, sin saltos (top ${c1.top} → ${c2.top})`);
    // Sigue agarrada: moverla todavía desplaza, para abajo y para arriba.
    await mover(b.arriba + 200);
    const c3 = await cuando(a, (e) => e.top > 500);
    ok(c3.top > 500, `el agarre no se soltó (top ${c2.top} → ${c3.top})`);
    await mover(b.arriba - 20);
    const c4 = await cuando(a, (e) => e.top === 0);
    await a.raton("mouseReleased", b.x, b.arriba - 20, { button: "left", clickCount: 1 });
    const s = await cuando(a, (e) => e.alto > c4.alto + 2000 && e.top > 300);
    ok(s.alto > c4.alto + 2000, `al soltarla arriba carga lo anterior, sin mover el mouse (alto ${c4.alto} → ${s.alto})`);
    ok(s.top > 300 && s.lejos > 200, `lo anterior queda arriba y sigue suelto del fondo aunque llegue texto (top ${s.top}, faltan ${s.lejos} px)`);
    await espera(1000);
    const s2 = await a.en(estado);
    ok(s2.ancla?.texto === s.ancla?.texto && Math.abs(s2.ancla.y - s.ancla.y) <= 24, `después de cargar, el lugar no se corre (${JSON.stringify(s.ancla)} → ${JSON.stringify(s2.ancla)})`);
    // Y se vuelve a agarrar y arrastrar.
    b = await a.en(barra);
    await a.raton("mousePressed", b.x, b.y, { button: "left", buttons: 1, clickCount: 1 });
    await mover(b.y - 60);
    const s3 = await cuando(a, (e) => e.top < s2.top);
    ok(s3.top < s2.top, `vuelta a agarrar, sigue subiendo (top ${s2.top} → ${s3.top}, alto ${s2.alto} → ${s3.alto}, agarre ${JSON.stringify(b)})`);
    await a.raton("mouseReleased", b.x, b.y - 60, { button: "left", clickCount: 1 });
    await a.en(() => globalThis.__pararTrabajo(document.querySelector("[data-lider][aria-current]").dataset.lider));
    await espera(800);

    // Clic en la pista: salta ahí, no de a una pantalla.
    b = await a.en(barra);
    const y = Math.round(b.arriba + (b.abajo - b.arriba) * 0.85);
    for (const type of ["mousePressed", "mouseReleased"]) await a.raton(type, b.x, y, { button: "left", clickCount: 1 });
    let k = await a.en(barra);
    for (const fin = Date.now() + 10_000; Math.abs(k.y - y) > 25 && Date.now() < fin; k = await a.en(barra)) await espera(50);
    ok(Math.abs(k.y - y) <= 25, `clic en la pista salta ahí (clic en ${y}, agarre en ${k.y})`);

    // Abajo del todo con la barra: vuelve a seguir el fondo.
    await a.raton("mousePressed", k.x, k.y, { button: "left", buttons: 1, clickCount: 1 });
    await a.raton("mouseMoved", k.x, k.abajo + 60, { button: "left", buttons: 1 });
    // Se suelta cuando el arrastre ya llegó: soltando en el mismo instante, la ventana oculta a veces descarta el movimiento.
    await cuando(a, (e) => e.lejos < 8);
    await a.raton("mouseReleased", k.x, k.abajo + 60, { button: "left", clickCount: 1 });
    const f = await cuando(a, (e) => e.lejos < 8);
    ok(f.lejos < 8, `arrastrada hasta el final, queda abajo (faltan ${f.lejos} px)`);
    await a.en(() => {
      const x = document.createElement("div");
      x.style.cssText = "height:300px;flex:none";
      document.querySelector(".conv").append(x);
    });
    await espera(500);
    ok((await a.en(estado)).lejos < 8, "y vuelve a seguir el fondo");
  } finally {
    await a.cerrar();
  }
}

/** La página anterior llega mientras la conversación todavía se está moviendo. RePág usa la misma animación que la rueda suave (la ventana sin pantalla no anima la rueda sintética). */
async function paginaEnMovimiento() {
  for (const como of (process.env.COMO ?? "rueda,tecla").split(",")) {
    const a = await abrir("lider-formato", "paginada", 1280, 900);
    try {
      await a.en(() => {
        const z = document.querySelector(".conv-zona");
        z.scrollTop = 700;
      });
      await espera(1000);
      const antes = await a.en(() => {
        const z = document.querySelector(".conv-zona");
        const r = z.getBoundingClientRect();
        // Un mensaje que ya se ve: su lugar en pantalla es el recorrido que ve la persona.
        const m = [...z.querySelector(".conv").children].find((x) => x.getBoundingClientRect().top > r.top + 40);
        const pasos = (window.__pasos = []);
        const n = z.querySelector(".conv").children.length;
        let k = 0;
        const paso = () => {
          pasos.push([Math.round(m.getBoundingClientRect().top), z.querySelector(".conv").children.length, Math.round(z.scrollTop)]);
          if (++k < 150) requestAnimationFrame(paso);
        };
        paso();
        return { n, x: r.x + r.width / 2, y: r.y + r.height / 2, top: z.scrollTop, alto: z.clientHeight };
      });
      if (como === "suave") await a.en(() => document.querySelector(".conv-zona").scrollBy({ top: -600, behavior: "smooth" }));
      if (como === "tecla") {
        await a.en(() => {
          const z = document.querySelector(".conv-zona");
          z.tabIndex = -1;
          z.focus({ preventScroll: true });
        });
        for (const type of ["rawKeyDown", "keyUp"]) await a.cdp("Input.dispatchKeyEvent", { type, key: "PageUp", code: "PageUp", windowsVirtualKeyCode: 33 });
      }
      else await a.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: antes.x, y: antes.y, deltaX: 0, deltaY: -600 });
      await espera(3500);
      const pasos = await a.en(() => window.__pasos);
      let atras = 0;
      for (let i = 1; i < pasos.length; i++) atras = Math.max(atras, pasos[i - 1][0] - pasos[i][0]);
      const recorrido = pasos.at(-1)[0] - pasos[0][0];
      const llego = pasos.findIndex((p) => p[1] > antes.n);
      if (process.env.VER) console.log(await a.en(() => JSON.stringify(window.__log)));
      if (process.env.VER) console.log(como, JSON.stringify(pasos.slice(0, 60)));
      ok(llego > 0, `${como}: la página anterior llegó durante el movimiento (cuadro ${llego}, ${antes.n} → ${pasos.at(-1)[1]} elementos)`);
      ok(atras <= 2, `${como}: el recorrido no retrocede (mayor paso atrás: ${atras} px)`);
      // RePág salta el 87,5 % de lo que se ve: con la escena pegada a la caja el chat mide menos que sin ella.
      const esperado = como === "tecla" ? Math.round(antes.alto * 0.875) : 600;
      ok(Math.abs(recorrido - esperado) <= 30, `${como}: el recorrido no se corta (se movió ${recorrido} de ${esperado} px)`);
    } finally {
      await a.cerrar();
    }
  }
}

/** Un chat de terminal que pasa a la app vuelve a crear la conversación y la caja: los oyentes tienen que ir con ellas. */
async function chatTraido() {
  const a = await abrir("lider-terminal", "", 1280, 900);
  try {
    await a.en(() => {
      window.__antes = document.querySelector(".caja-zona");
      const t = window.__antes.querySelector("textarea");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(t, "hola");
      t.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await espera(300);
    await a.en(() => document.querySelector(".caja-zona textarea").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    await espera(2000);
    const p = await a.en(() => {
      const caja = document.querySelector(".caja-zona");
      const alto = document.createElement("div");
      alto.style.cssText = "height:3000px;flex:none";
      const z = document.querySelector(".conv-zona");
      z.querySelector(".conv").prepend(alto);
      z.scrollTop = z.scrollHeight;
      const r = caja.getBoundingClientRect();
      return { nueva: caja !== window.__antes, x: r.x + 8, y: r.bottom - 8, top: z.scrollTop };
    });
    ok(p.nueva, "traído de la terminal: la caja es otro elemento");
    await a.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: p.x, y: p.y, deltaX: 0, deltaY: -200 });
    await espera(600);
    const top = await a.en(() => document.querySelector(".conv-zona").scrollTop);
    ok(p.top - top > 100, `traído de la terminal: la rueda sobre la caja nueva mueve la conversación (${p.top} → ${top})`);
  } finally {
    await a.cerrar();
  }
}

/** Los márgenes de la caja (barra-chat.css) no tapan nada: donde el puntero cae en la caja gracias a ellos, sin ellos caería en el panel. */
async function margenesSinTapar() {
  const mirar = () => {
    const caja = () => [...document.querySelectorAll(".caja-zona")].filter((c) => c.offsetWidth > 0);
    // Una charla larga tiene 80 mil elementos y cada punto tarda 20 ms: lo que está fuera de la pantalla se saltea, con su mismo alto.
    // Primero se miden todos y después se escribe: mezclado, cada uno rehace la página entera.
    const lejos = new Map();
    for (const m of document.querySelectorAll(".conv-zona *")) {
      if (!m.childElementCount || lejos.has(m.parentElement)) {
        if (lejos.has(m.parentElement)) lejos.set(m, null);
        continue;
      }
      const r = m.getBoundingClientRect();
      if (r.height < 8 || r.height > innerHeight * 3 || (r.bottom > -50 && r.top < innerHeight + 50) || m.closest(".caja-zona")) continue;
      lejos.set(m, r);
    }
    for (const [m, r] of lejos) {
      if (!r) continue;
      m.style.containIntrinsicSize = `${r.width}px ${r.height}px`;
      m.style.contentVisibility = "hidden";
    }
    const puntos = [];
    for (let y = 2; y < innerHeight; y += 14) for (let x = 2; x < innerWidth; x += 14) puntos.push([x, y, document.elementFromPoint(x, y)]);
    const sin = document.createElement("style");
    sin.textContent = ".caja-zona::before,.caja-zona::after{content:none!important}";
    document.head.append(sin);
    let margen = 0;
    const tapados = new Set();
    for (const [x, y, con] of puntos) {
      // Lo que tapa un margen es la caja misma (un ::before o ::after se cuenta como su dueño): en los demás puntos nada cambia.
      if (!caja().includes(con)) continue;
      const b = document.elementFromPoint(x, y);
      if (b === con) continue;
      // Lo que queda debajo de un margen sólo puede ser un antepasado de la caja: el fondo del panel.
      if (caja().includes(con) && b?.contains(con)) margen++;
      else tapados.add(`${b?.tagName}.${b?.className} (${x},${y})`);
    }
    sin.remove();
    return { margen, tapados: [...tapados].slice(0, 5), cajas: caja().length };
  };
  for (const [que, captura, variante, ancho, alto, antes] of [
    ["ancha", "lider-formato", "larga", 1892, 1052],
    ["angosta", "lider-formato", "larga", 820, 700],
    ["con la cola", "lider-cola", "", 1600, 900],
    ["dos paneles (acople)", "acople-app", "", 1892, 1052],
    ["con Flujo al lado", "lider-formato", "larga", 1892, 1052, () => document.querySelector(".flujo-toggle:not([data-estado-chat]):not([data-boton-dormir])").click()],
    ["con el menú de comandos", "lider-comandos", "", 1892, 1052],
  ]) {
    const a = await abrir(captura, variante, ancho, alto);
    try {
      if (antes) (await a.en(antes), await espera(2000));
      const r = await a.en(mirar);
      ok(r.cajas > 0 && !r.tapados.length, `márgenes, ${que}: no tapan nada (${r.margen} puntos de margen${r.tapados.length ? `; tapan ${r.tapados.join(" | ")}` : ""})`);
      if (fotos) await a.foto(`margenes-${que.replace(/\W+/g, "-")}`);
    } finally {
      await a.cerrar();
    }
  }
}

/** Misión → la línea de cupo → «Uso»: la pantalla que se abre tiene que bajar hasta el final, con poco alto y con el panel acoplado o suelto. */
async function cupoDeMision() {
  for (const [que, captura, variante, ancho, alto] of [
    ["suelto", "mision", "", 1280, 520],
    ["suelto, barra muy usada", "mision", "real", 1366, 640],
    ["la lectura falló con un error largo", "mision", "uso-falla", 1280, 640],
  ]) {
    const a = await abrir(captura, variante, ancho, alto);
    try {
      const boton = await a.en(centro, ".ms-cupo");
      ok(boton?.es, `cupo de Misión, ${que}: la línea se puede tocar`);
      if (!boton) continue;
      await a.raton("mousePressed", boton.x, boton.y, { button: "left", clickCount: 1 });
      await a.raton("mouseReleased", boton.x, boton.y, { button: "left", clickCount: 1 });
      await espera(500);
      const medir = () => {
        const z = document.querySelector(".ms-sub .pc-scroll");
        if (!z) return null;
        const c = z.getBoundingClientRect();
        const panel = z.closest(".ms").getBoundingClientRect();
        const ult = z.lastElementChild.getBoundingClientRect();
        return { arriba: Math.round(z.scrollTop), alto: z.clientHeight, todo: z.scrollHeight, x: Math.round(c.left + c.width / 2), y: Math.round(c.top + Math.min(c.height, innerHeight - c.top) / 2), pie: Math.round(c.bottom), panel: Math.round(panel.bottom), ventana: innerHeight, ultimo: Math.round(ult.bottom), adentro: z.contains(document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2)) };
      };
      const antes = await a.en(medir);
      ok(antes && antes.todo > antes.alto, `cupo de Misión, ${que}: hay más de lo que entra (${JSON.stringify(antes)})`);
      if (!antes) continue;
      ok(antes.pie <= antes.ventana, `cupo de Misión, ${que}: el pie de la lista queda adentro de la ventana (${antes.pie} de ${antes.ventana})`);
      for (let i = 0; i < 12; i++) await a.rueda(antes, 400);
      const fin = await a.en(medir);
      ok(fin.arriba > 0 && fin.ultimo <= fin.pie + 1, `cupo de Misión, ${que}: la rueda llega al final (${JSON.stringify(fin)})`);
      if (fotos) await a.foto(`cupo-mision-${que.replace(/\W+/g, "-")}`);
    } finally {
      await a.cerrar();
    }
  }
}

/** Las capturas que se miran: escritorio, claro y oscuro, en reposo y con el mouse encima. */
async function retratos() {
  for (const tema of ["oscuro", "claro"]) {
    const a = await abrir("lider-formato", "larga", 1892, 1052, tema === "claro" ? { HILOS_TEMA: "claro" } : {});
    try {
      await a.en(() => {
        const z = document.querySelector(".conv-zona");
        z.scrollTop = z.scrollHeight - z.clientHeight - 900;
      });
      await a.foto(`${tema}-reposo`);
      const b = await a.en(barra);
      await a.raton("mouseMoved", b.x - 20, b.y);
      await a.foto(`${tema}-cerca`);
      await a.raton("mouseMoved", b.x, b.y);
      await a.foto(`${tema}-encima`);
    } finally {
      await a.cerrar();
    }
  }
}

const solo = process.env.SOLO?.split(",").filter(Boolean);
if (!solo?.length || solo.includes("piezas")) await piezas();
if (!solo?.length || solo.includes("barra")) await barraLarga();
if (!solo?.length || solo.includes("pagina")) await paginaEnMovimiento();
if (!solo?.length || solo.includes("traido")) await chatTraido();
if (!solo?.length || solo.includes("margenes")) await margenesSinTapar();
if (!solo?.length || solo.includes("cupo")) await cupoDeMision();
if (fotos) await retratos();
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
