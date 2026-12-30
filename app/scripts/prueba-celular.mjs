#!/usr/bin/env node
// Prueba de Trama en un celular de mentira: abre la app offscreen (HILOS_PRUEBA, sin ventana),
// le pone por CDP la pantalla de un teléfono (360, 400 y 430 px de ancho, táctil: `pointer: coarse`)
// y la maneja con toques. Dos corridas: con fixtures (la barra llena: una cosa a la vez, nada más
// ancho que la pantalla, blancos para el dedo, ir y volver) y con el `pa` y el `claude` falsos
// (escribirle a un líder y mandarlo con el teclado abierto). Nada toca `pa` de verdad.
//   npm run build && node scripts/prueba-celular.mjs
//   FOTOS=<carpeta>   además deja capturas de cada paso (default: no saca)
//   SOLO=arrastre     sólo el arrastre con el dedo (la lista y lo abierto lado a lado)
//   SOLO=barra        sólo la barra (columna única): sin scroll horizontal, blancos, filtro por proyecto y contraste en claro
// Y un caso por máquina (la PC y la otra máquina, `maquinas.json` de cada una): la app anda igual de angosta y la página que
// sirve la red lleva su título, su color, su manifest y su ícono, así el celular tiene un acceso directo por máquina.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { abrirDemas, desplegarCarpetas } from "./desplegar-carpetas.mjs";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const ANCHOS = [360, 400, 412, 430];
const ALTO = 800;
/** Lo que deja el teclado en pantalla abierto. */
const ALTO_TECLADO = 460;
/** El blanco del dedo: 2.75rem (44 px), con un px de gracia por el redondeo. */
const DEDO = 43;
// El menú del modelo: en el celular es una hoja adentro del chat; «Todos los modelos» es la lista que lleva adentro.
const HOJA_MODELO = ".hoja-cel[data-abierta]:has(.cm-hoja) .hoja-c";
const MENU_MODELO = `${HOJA_MODELO} .menu[data-columnas]`;

/** En la página, con el teclado abierto y un chat que trabaja: el logo de la cabecera, qué pisa y si estira algún renglón. */
function logoDeCabecera() {
  const logo = document.querySelector(".hilo > .migas .lch-cabecera");
  if (!logo) return null;
  const cab = logo.closest(".migas");
  const r = logo.getBoundingClientRect();
  const h = cab.getBoundingClientRect();
  const cruza = (t) => Math.min(t.right, r.right) - Math.max(t.left, r.left) > 1 && Math.min(t.bottom, r.bottom) - Math.max(t.top, r.top) > 1;
  const pisa = [];
  const rango = document.createRange();
  const textos = document.createTreeWalker(cab, NodeFilter.SHOW_TEXT);
  for (let n = textos.nextNode(); n; n = textos.nextNode()) {
    const de = n.parentElement;
    if (!n.textContent.trim() || logo.contains(n) || de.getBoundingClientRect().width <= 2 || !de.checkVisibility({ checkVisibilityCSS: true })) continue;
    rango.selectNodeContents(n);
    if ([...rango.getClientRects()].some(cruza)) pisa.push(n.textContent.trim());
  }
  for (const b of cab.querySelectorAll("button")) if (!logo.contains(b) && b.getClientRects().length && cruza(b.getBoundingClientRect())) pisa.push(`botón ${b.getAttribute("aria-label") ?? b.className}`);
  // La cabecera y sus renglones miden lo mismo que sin el logo: nada se estira ni se parte.
  const altos = () => [cab, cab.querySelector(".ruta-tit"), cab.querySelector(".ruta-sub")].map((e) => Math.round(e?.getBoundingClientRect().height ?? 0)).join("/");
  const con = altos();
  logo.style.display = "none";
  const sin = altos();
  logo.style.display = "";
  return { pisa, altos: `${con} (sin el logo, ${sin})`, igual: con === sin, adentro: r.top >= h.top - 1 && r.bottom <= h.bottom + 1 && r.left >= h.left - 1 && r.right <= h.right + 1 };
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

/** Abre la app con `env` (y, si se da, ese `maquinas.json` en su estado propio) y devuelve cómo manejarla. */
async function abrir(env, maquinas = null) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-celular-"));
  mkdirSync(path.join(tmp, "hilos"));
  // La guía de pantalla taparía lo que se mide: apagada.
  writeFileSync(path.join(tmp, "hilos", "preferencias.json"), JSON.stringify({ guias: { off: true, vistas: {} } }));
  if (maquinas) {
    writeFileSync(path.join(tmp, "hilos", "maquinas.json"), JSON.stringify(maquinas));
  }
  const puerto = 9300 + Math.floor(Math.random() * 600);
  for (const d of ["atlas", "brote"]) mkdirSync(path.join(tmp, "proy", d), { recursive: true });
  mkdirSync(path.join(tmp, "pa"));
  mkdirSync(path.join(tmp, "sesiones"));
  writeFileSync(
    path.join(tmp, "registry.json"),
    JSON.stringify({
      projects: [
        { name: "Atlas Web", path: path.join(tmp, "proy", "atlas"), desc: "La web", tests: "npm test" },
        { name: "brote", path: path.join(tmp, "proy", "brote"), desc: "El jardín" },
      ],
    }),
  );
  writeFileSync(path.join(tmp, "settings.json"), JSON.stringify({ autoCompactWindow: 200_000 }));
  writeFileSync(path.join(tmp, "plan"), "max\n");
  writeFileSync(path.join(tmp, "CLAUDE.md"), "");
  // Igual que en prueba-acciones: la guardia aísla la prueba de la sesión gráfica.
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: {
      ...process.env,
      HILOS_PRUEBA: "400", // segundos hasta que la app se cierra sola: la barra en cuatro anchos tarda más de 90
      HILOS_IDIOMA: "es",
      HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
      PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
      PA_STATE: path.join(tmp, "pa"),
      HILOS_STATE: path.join(tmp, "hilos"),
      HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
      PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
      HILOS_SESIONES: path.join(tmp, "sesiones"),
      HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
      HILOS_CLAUDE_SETTINGS: path.join(tmp, "settings.json"),
      HILOS_CLAUDE_MD: path.join(tmp, "CLAUDE.md"),
      HILOS_PA_PLAN: path.join(tmp, "plan"),
      HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
      HILOS_AGY: "/nonexistent/agy", // sin agy instalado: el aviso de agy no sale ni toca la red
      HILOS_TABLERO: "/bin/false",
      AVISO_CONTEXTO: "",
      ...env,
    },
    stdio: "ignore",
  });

  let url = null;
  for (let i = 0; i < 150 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      // Con la página ya pedida: recargar una ventana que todavía no cargó nada le corta la carga y queda en blanco.
      url = ts.find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) {
    app.kill();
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

  /** Corre `fn` en la página (se manda como texto) y devuelve lo que devuelva. */
  async function en(fn, ...args) {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  }
  /** Espera hasta que `fn` devuelva algo verdadero (tope 10 s). */
  async function hasta(fn, que, ...args) {
    for (let i = 0; i < 100; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(100);
    }
    console.log(`      (se esperó en vano: ${que})`);
    return null;
  }
  // Con fixtures la guía se recuerda en el navegador: se apaga ahí y se recarga.
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Page.reload");
  await hasta(() => !!document.querySelector(".app"), "la app montada");
  await espera(500);
  /** La pantalla del teléfono: ancho, alto y el dedo en vez del mouse. */
  async function pantalla(ancho, alto = ALTO) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 2, mobile: true });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await espera(150);
  }
  /** Dónde tocar: el centro del primer `sel` visible que contenga `texto` (si se da). */
  const centro = (sel, texto = null) =>
    en(
      (sel, texto) => {
        const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length && (texto === null || e.textContent.includes(texto)));
        if (!el || el.disabled) return null;
        el.scrollIntoView({ block: "nearest" });
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      },
      sel,
      texto,
    );
  /** Un toque con el dedo; con `ms`, mantenido. */
  async function tocar(sel, texto = null, ms = 0) {
    let p = await centro(sel, texto);
    if (!p) return false;
    // Si todavía se está deslizando (la caja al crecer, la bandeja), se toca donde queda: la mano también espera a que frene.
    for (let i = 0, iguales = 0; i < 60 && iguales < 3; i++) {
      await espera(16);
      const q = await centro(sel, texto);
      if (!q) return false;
      iguales = q.x === p.x && q.y === p.y ? iguales + 1 : 0;
      p = q;
    }
    await tocarEn(p.x, p.y, ms);
    return true;
  }
  /** Un toque en un punto de la pantalla. */
  async function tocarEn(x, y, ms = 0) {
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    if (ms) await espera(ms);
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await espera(60);
  }
  /** El dedo suelto: apoyar, mover, levantar y cancelar (lo que pasa con un segundo dedo o si el navegador se lo lleva). */
  const dedo = {
    apoyar: (x, y) => cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }),
    mover: (x, y) => cdp("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] }),
    levantar: () => cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }),
    cancelar: () => cdp("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] }),
  };
  /** Un arrastre: apoya en (x, y) y recorre (dx, dy) en `pasos` movimientos, uno cada `cada` ms. Con `soltar: false` deja el dedo puesto. */
  async function arrastrar({ x, y, dx, dy = 0, pasos = 10, cada = 16, soltar = true }) {
    await dedo.apoyar(x, y);
    for (let i = 1; i <= pasos; i++) {
      await dedo.mover(x + (dx * i) / pasos, y + (dy * i) / pasos);
      await espera(cada);
    }
    if (soltar) await dedo.levantar();
  }
  async function foto(nombre) {
    if (!fotos) return;
    // Que termine lo que se está moviendo (la lista se desliza 220 ms).
    await espera(350);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  }
  const cerrar = () => {
    ws.close();
    app.kill();
  };
  return { cdp, en, hasta, pantalla, tocar, tocarEn, dedo, arrastrar, foto, cerrar, tmp };
}

// --- Lo que se mira en la página (se manda como texto) ----------------------------------------

/** La barra sola: un solo árbol, sin desplazamiento horizontal y blancos para el dedo. */
const columna = (dedo) => {
  const visible = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden" && getComputedStyle(e).opacity !== "0";
  const barra = document.querySelector(".barra");
  const chicos = [...barra.querySelectorAll("button, input, [role='button']")]
    .filter((e) => {
      if (!visible(e) || e.closest("[inert]") || getComputedStyle(e).pointerEvents === "none") return false;
      for (let p = e.parentElement; p && p !== barra; p = p.parentElement) if (!visible(p) && p.getClientRects().length) return false;
      const r = e.getBoundingClientRect();
      return r.top < innerHeight && r.bottom > 0;
    })
    .map((e) => [e, ((e.tagName === "INPUT" && e.closest("label")) || e).getBoundingClientRect()])
    .filter(([, r]) => r.height < dedo)
    .map(([e, r]) => `${String(e.className).split(" ")[0] || e.tagName} ${Math.round(r.width)}×${Math.round(r.height)}`);
  // La tira de proyectos se desliza a propósito: tiene más proyectos que ancho. Ella misma no puede salirse de la pantalla.
  const corren = [document.documentElement, ...barra.querySelectorAll("*")]
    .filter((e) => (e === document.documentElement || ["auto", "scroll"].includes(getComputedStyle(e).overflowX)) && !e.matches(".riel-proys") && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)
    .map((e) => `${String(e.className).split(" ")[0] || e.tagName} ${e.scrollWidth} en ${e.clientWidth}`);
  const fuera = [...barra.querySelectorAll("button, .t, .proy-nom, .filtro-lista, .riel-proys")]
    .filter((e) => visible(e) && !e.parentElement.closest(".riel-proys") && e.getBoundingClientRect().right > innerWidth + 1)
    .map((e) => String(e.className).split(" ")[0]);
  return { riel: document.querySelectorAll(".riel").length, lista: document.querySelectorAll(".lista").length, chicos: [...new Set(chicos)], corren, fuera };
};

/** Contraste (WCAG) de cada texto a la vista de la barra contra lo que tiene detrás, pintado en un canvas (vale para color-mix y capas). */
const sinContraste = () => {
  const lienzo = document.createElement("canvas");
  lienzo.width = lienzo.height = 1;
  const g = lienzo.getContext("2d", { willReadFrequently: true });
  const pintar = (color) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 1, 1);
  };
  const luz = () => {
    const [r, v, a] = [...g.getImageData(0, 0, 1, 1).data].map((c) => {
      const x = c / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * v + 0.0722 * a;
  };
  const mal = new Map();
  const textos = document.createTreeWalker(document.querySelector(".barra"), NodeFilter.SHOW_TEXT);
  for (let n = textos.nextNode(); n; n = textos.nextNode()) {
    const el = n.parentElement;
    if (!n.textContent.trim() || !el.getClientRects().length || el.closest("[inert], [aria-disabled='true'], [data-cero], [data-apagado]")) continue;
    const cadena = [];
    for (let p = el; p; p = p.parentElement) cadena.unshift(p);
    if (cadena.some((p) => getComputedStyle(p).visibility === "hidden" || getComputedStyle(p).opacity === "0")) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.bottom < 0 || r.top > innerHeight) continue;
    pintar("#fff");
    for (const p of cadena) pintar(getComputedStyle(p).backgroundColor);
    const fondo = luz();
    pintar(getComputedStyle(el).color);
    const texto = luz();
    const razon = (Math.max(texto, fondo) + 0.05) / (Math.min(texto, fondo) + 0.05);
    if (razon < 4.5) mal.set(String(el.className).split(" ")[0] || el.tagName.toLowerCase(), `${razon.toFixed(2)} «${n.textContent.trim().slice(0, 18)}»`);
  }
  return [...mal].map(([c, v]) => `${c} ${v}`);
};

/** Qué se ve: la lista o lo abierto. */
const seVe = () => {
  const visible = (el) => !!el && getComputedStyle(el).visibility !== "hidden" && el.getClientRects().length > 0;
  const hilo = [...document.querySelectorAll(".app > .hilo")].find(visible);
  const lista = !document.querySelector(".app").hasAttribute("data-oculta");
  const w = (el) => Math.round(el.getBoundingClientRect().width);
  const cuerpo = document.querySelector(".barra-cuerpo");
  return { lista, abierto: !!hilo && !lista, anchoLista: cuerpo ? w(cuerpo) : 0, anchoHilo: hilo ? w(hilo) : 0, ancho: innerWidth };
};

/** Dónde están la lista y lo abierto (lado a lado) y si lo abierto se ve; lo que sigue moviéndose queda en `anim`. */
const geometria = () => {
  const app = document.querySelector(".app");
  const cuerpo = document.querySelector(".app > .barra > .barra-cuerpo");
  const hilo = [...document.querySelectorAll(".app > .hilo")].find((e) => e.getClientRects().length > 0);
  const l = cuerpo.getBoundingClientRect();
  const h = hilo.getBoundingClientRect();
  return {
    listaDer: l.right,
    listaIzq: l.left,
    hiloIzq: h.left,
    hiloVisible: getComputedStyle(hilo).visibility !== "hidden",
    listaVisible: getComputedStyle(cuerpo).visibility !== "hidden",
    oculta: app.hasAttribute("data-oculta"),
    scrollX: document.documentElement.scrollWidth - innerWidth,
    anim: [...cuerpo.getAnimations(), ...hilo.getAnimations()].filter((x) => !(x instanceof CSSTransition)).length,
    inline: cuerpo.style.transform !== "" || hilo.style.transform !== "",
  };
};
/** Muestrea (cada cuadro) hasta que lo abierto y la lista dejan de moverse; devuelve la serie de `hiloIzq`. */
const serieHilo = async (ms) => {
  const serie = [];
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    const hilo = [...document.querySelectorAll(".app > .hilo")].find((e) => e.getClientRects().length > 0);
    serie.push(Math.round(hilo.getBoundingClientRect().left * 10) / 10);
    await new Promise((r) => requestAnimationFrame(r));
  }
  return serie;
};

/** Lo que se sale de la pantalla por un costado sin que nada lo recorte (hasta 6). */
const desbordes = () => {
  const mal = [];
  if (document.documentElement.scrollWidth > innerWidth) mal.push(`documento: ${document.documentElement.scrollWidth}`);
  const recortado = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX !== "visible" || s.visibility === "hidden") return true;
    }
    return false;
  };
  for (const el of document.querySelectorAll("body *")) {
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.opacity === "0" || !el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if ((r.right > innerWidth + 1 || r.left < -1) && !recortado(el)) mal.push(`${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).split(" ")[0]} ${Math.round(r.left)}..${Math.round(r.right)}`);
    if (mal.length >= 6) break;
  }
  // Y lo que queda cortado sin forma de llegar: más ancho que su caja, que no se recorre ni avisa con "…".
  for (const el of document.querySelectorAll("body *")) {
    if (mal.length >= 6) break;
    const s = getComputedStyle(el);
    if (!["hidden", "clip"].includes(s.overflowX) || s.textOverflow === "ellipsis" || !el.getClientRects().length || el.clientWidth <= 1) continue;
    if (s.visibility === "hidden" || el.closest(".barra") && document.querySelector(".app").hasAttribute("data-oculta")) continue;
    // `.app` recorta a propósito lo que espera fuera de la pantalla (la lista o lo abierto, lado a lado): no es texto cortado.
    if (el.matches(".app")) continue;
    // El riel angosto recorta a propósito los textos del ancho (quedan con opacidad 0 y vuelven al agrandarlo); sus blancos y que no corra de costado se miran aparte.
    if (el.closest('.riel[data-modo="angosto"]')) continue;
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) mal.push(`cortado: ${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).split(" ")[0]} ${el.scrollWidth} en ${el.clientWidth}`);
  }
  return mal;
};

/** Lo que se toca y mide menos que el dedo (contando el `::after` que agranda a los chiquitos). */
const chicos = (dedo, selector = null) => {
  const mal = new Set();
  const raiz = selector ? document.querySelector(selector) : document;
  if (!raiz) return [`no está ${selector}`];
  for (const el of raiz.querySelectorAll("button, summary, textarea, input:not([hidden]), [role='button'], [role='option'], [role='menuitem']")) {
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.pointerEvents === "none" || !el.getClientRects().length || el.closest("[inert]")) continue;
    let oculto = false;
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const sp = getComputedStyle(p);
      if (sp.visibility === "hidden" || sp.opacity === "0") oculto = true;
    }
    if (oculto) continue;
    // El campo de texto dentro de su etiqueta: se toca la etiqueta entera.
    const caja = (el.tagName === "INPUT" && el.closest("label")) || el;
    const r = caja.getBoundingClientRect();
    // En un menú con scroll se mide también lo que queda por recorrer.
    if (!selector && (r.bottom < 0 || r.top > innerHeight)) continue;
    const a = getComputedStyle(caja, "::after");
    const extra = a.content !== "none" && a.position === "absolute" ? -(parseFloat(a.top || "0") + parseFloat(a.bottom || "0")) : 0;
    const alto = r.height + (extra > 0 ? extra : 0);
    if (alto < dedo || (selector && r.width < dedo)) mal.add(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} ${Math.round(r.width)}×${Math.round(alto)}`);
  }
  return [...mal];
};

/**
 * La fila de abajo de la caja (adjuntar, modo, modelo, esfuerzo, contexto, Parar, enviar): una
 * sola fila, sin encimarse, con el enviar último a la derecha y todo dentro de la pantalla.
 */
const filaCaja = () => {
  const fila = document.querySelector(".caja .barra-c");
  if (!fila) return { ok: false, que: "sin fila" };
  // Con más de un renglón escrito el texto va arriba, solo. Lo que es sólo para el lector de pantalla no ocupa lugar.
  const cs = [...fila.children].flatMap((e) => (e.matches(".barra-der") ? [...e.children] : e.matches("textarea") && fila.hasAttribute("data-alta") ? [] : [e])).filter((e) => e.getClientRects().length && !e.matches(".oculto"));
  const r = cs.map((e) => e.getBoundingClientRect());
  const f = fila.getBoundingClientRect();
  const medio = (x) => x.top + x.height / 2;
  const unaFila = r.every((x) => Math.abs(medio(x) - medio(r[0])) < 4);
  const sinEncimar = r.every((x, i) => i === 0 || x.left >= r[i - 1].right - 0.5);
  const dentro = r.every((x) => x.left >= f.left - 0.5 && x.right <= f.right + 0.5) && f.right <= innerWidth;
  // Los selectores, con su texto entero (ceder ancho es sólo el último recurso).
  const entero = [...fila.querySelectorAll(".cm-boton")].every((b) => !b.getClientRects().length || b.scrollWidth <= b.clientWidth + 1);
  const ultimo = cs.at(-1);
  // Respondiendo y sin nada escrito, Parar ocupa el lugar de enviar.
  const enviar = !!ultimo?.matches(".prim, .caja-parar[data-solo]") && f.right - r.at(-1).right < 2;
  const que = cs.map((e, i) => `${String(e.className).split(" ")[0] || e.tagName.toLowerCase()} ${Math.round(r[i].left)}-${Math.round(r[i].right)}@${Math.round(r[i].top)}`).join(", ");
  return { ok: unaFila && sinEncimar && dentro && enviar && entero, entero, unaFila, sinEncimar, dentro, enviar, modo: document.querySelector('.caja [data-aviso="permiso"] b')?.textContent ?? "", que: `fila ${Math.round(f.left)}-${Math.round(f.right)}: ${que}` };
};

try {
  // --- 0. La barra (columna única) en los cuatro anchos, en oscuro y en claro -----------------
  if (process.env.SOLO !== "arrastre") {
    const a = await abrir({ HILOS_FIXTURES: "1" });
    try {
      await a.pantalla(ANCHOS[0]);
      ok(await a.hasta(() => !!document.querySelector("[data-lider]"), "filas"), "barra: llegan las filas");
      // Que terminen de llegar las carpetas que sólo tienen archivados o conversaciones de Claude Code.
      await espera(1500);
      for (const ancho of ANCHOS) {
        await a.pantalla(ancho);
        const c = await a.en(columna, DEDO);
        ok(c.riel === 1 && c.lista === 1, `${ancho}: barra: un solo riel y un solo árbol (${c.riel}, ${c.lista})`);
        ok(c.corren.length === 0 && c.fuera.length === 0, `${ancho}: barra: sin desplazamiento horizontal${[...c.corren, ...c.fuera].join(" | ")}`);
        ok(c.chicos.length === 0, `${ancho}: barra: todo mide para el dedo${c.chicos.length ? `: ${c.chicos.join(" | ")}` : ""}`);
        await a.foto(`${ancho}-barra`);
        // Con las carpetas abiertas (lo frío, a la vista), lo mismo; después quedan plegadas como nacen.
        ok(await abrirDemas(a.en), `${ancho}: barra: «Demás proyectos» se abre y muestra los quietos`);
        const abiertas = await a.en(() => {
          const cs = [...document.querySelectorAll('.gl-cab[aria-expanded="false"]')];
          cs.forEach((b) => b.click());
          return cs.map((b) => b.dataset.carpeta);
        });
        await espera(400);
        const todo = await a.en(columna, DEDO);
        ok(abiertas.length > 0 && todo.corren.length === 0 && todo.fuera.length === 0 && todo.chicos.length === 0, `${ancho}: barra: con ${abiertas.length} carpetas abiertas tampoco se corre de costado y todo mide para el dedo${[...todo.corren, ...todo.fuera, ...todo.chicos].join(" | ")}`);
        await a.foto(`${ancho}-barra-abierta`);
        await a.en((ps) => ps.forEach((p) => document.querySelector(`.gl-cab[data-carpeta="${p}"]`)?.click()), abiertas);
        await a.en(() => document.querySelector('.gl-dem[aria-expanded="true"]')?.click());
        await espera(300);

        // El filtro por proyecto: en el celular se elige desde el riel (su ficha filtra; «Todo» lo quita). Mantener apretada la ficha abre su
        // menú, que también ofrece filtrar. La bandeja de logos de la lista no se dibuja (los logos ya están en el riel).
        ok(await a.en(() => !document.querySelector(".bandeja-proy")), `${ancho}: barra: la bandeja de logos no se repite junto al riel`);
        const enLista = () => a.en(() => document.querySelectorAll(".lista .proy:not([data-apagado])").length);
        const antes = await a.en(() => document.querySelectorAll(".riel-p").length);
        ok(antes >= 2 && (await enLista()) === 0, `${ancho}: barra: con «Todo» la lista es plana, sin carpetas (${await enLista()} carpetas, ${antes} proyectos en el riel)`);
        ok(await a.tocar(".riel-p[data-proy]"), `${ancho}: barra: toque en la ficha de un proyecto del riel`);
        ok(!!(await a.hasta(() => document.querySelectorAll(".lista .proy:not([data-apagado])").length === 1 && document.querySelectorAll('.riel-p[aria-pressed="true"]').length === 1, "filtrado")), `${ancho}: barra: queda sólo ese proyecto (de ${antes})`);
        // Ya filtrado, mantener apretada la cabecera del proyecto abre su menú, que ofrece volver a todos (en el riel la ficha sólo muestra su globo).
        await a.tocar(".proy-nom", null, 800);
        ok(!!(await a.hasta(() => !!document.querySelector('[role="menu"] [data-accion="filtrar"]'), "filtrar en el menú")), `${ancho}: barra: el menú de la cabecera ofrece quitar el filtro por proyecto`);
        await a.tocarEn(ancho / 2, 8);
        await a.hasta(() => !document.querySelector('[role="menu"]'), "menú cerrado");
        await a.en(() => (document.documentElement.dataset.tema = "claro"));
        await espera(400);
        const flojos = await a.en(sinContraste);
        ok(flojos.length === 0, `${ancho}: barra: en claro y filtrada, los textos pasan AA${flojos.length ? `: ${flojos.join(" | ")}` : ""}`);
        await a.foto(`${ancho}-barra-claro`);
        ok(await a.tocar(".riel-todos"), `${ancho}: barra: toque en «Todo»`);
        ok(!!(await a.hasta(() => document.querySelectorAll(".lista .proy:not([data-apagado])").length === 0 && !document.querySelector('.riel-p[aria-pressed="true"]'), "todos")), `${ancho}: barra: vuelven todos`);
        await espera(400);
        const todos = await a.en(sinContraste);
        ok(todos.length === 0, `${ancho}: barra: en claro, los textos pasan AA${todos.length ? `: ${todos.join(" | ")}` : ""}`);
        await a.en(() => delete document.documentElement.dataset.tema);
      }
    } finally {
      a.cerrar();
    }
  }
  // Con SOLO=barra termina acá.
  if (process.env.SOLO === "barra") {
    console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo ok");
    process.exit(fallas ? 1 : 0);
  }

  // --- 1. Con fixtures: la barra llena, en los tres anchos ---------------------------------
  if (process.env.SOLO !== "arrastre") {
    const a = await abrir({ HILOS_FIXTURES: "1" });
    try {
      await a.pantalla(ANCHOS[0]);
      ok(await a.hasta(() => document.querySelectorAll("[data-fila]").length >= 3 && !!document.querySelector("[data-lider]"), "filas"), "llega la barra de fixtures");
      ok(await a.en(() => matchMedia("(pointer: coarse)").matches && matchMedia("(max-width: 35rem)").matches), "la página se cree un celular (angosta y con dedo)");
      for (const ancho of ANCHOS) {
        await a.pantalla(ancho);
        let v = await a.en(seVe);
        ok(v.lista && !v.abierto && v.anchoLista === ancho, `${ancho}: se ve sólo la lista, a todo el ancho (${JSON.stringify(v)})`);
        let d = await a.en(desbordes);
        ok(d.length === 0, `${ancho}: en la lista nada se sale de la pantalla${d.length ? `: ${d.join(" | ")}` : ""}`);
        let c = await a.en(chicos, DEDO);
        ok(c.length === 0, `${ancho}: en la lista todo lo que se toca mide para el dedo${c.length ? `: ${c.join(" | ")}` : ""}`);
        await a.foto(`${ancho}-lista`);

        // Un líder: su chat ocupa la pantalla y la caja no roba el foco (no abre el teclado).
        ok(await a.tocar("[data-lider]"), `${ancho}: toque en un líder`);
        v = await a.hasta(() => document.querySelector(".app").hasAttribute("data-oculta"), "abierto").then(() => espera(300)).then(() => a.en(seVe));
        ok(v.abierto && v.anchoHilo === ancho, `${ancho}: se ve sólo su chat, a todo el ancho (${JSON.stringify(v)})`);
        ok(await a.en(() => document.activeElement?.tagName !== "TEXTAREA"), `${ancho}: abrirlo no enfoca la caja (el teclado no tapa lo que se vino a leer)`);
        d = await a.en(desbordes);
        ok(d.length === 0, `${ancho}: en el chat nada se sale de la pantalla${d.length ? `: ${d.join(" | ")}` : ""}`);
        c = await a.en(chicos, DEDO);
        ok(c.length === 0, `${ancho}: en el chat todo lo que se toca mide para el dedo${c.length ? `: ${c.join(" | ")}` : ""}`);
        await a.foto(`${ancho}-chat`);

        // Las acciones de un mensaje, con el dedo: tocarlo abre su fila debajo (sin tapar el texto) y tocar fuera la cierra.
        const ultimo = await a.en(() => {
          // El último mensaje (el que sigue a la última fila de acciones): puede haber otros avisos debajo, sin fila.
          const m = [...document.querySelectorAll(".conv > .am")].at(-1)?.previousElementSibling;
          if (!m) return null;
          m.scrollIntoView({ block: "center" });
          const r = m.getBoundingClientRect();
          return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
        });
        if (ultimo) {
          await a.tocarEn(ultimo.x, ultimo.y);
          ok(await a.hasta(() => !!document.querySelector(".conv > .am[data-sobre]"), "fila"), `${ancho}: tocar un mensaje abre su fila de acciones`);
          // La fila se muestra con una transición de 120 ms (opacity).
          await espera(250);
          const fila = await a.en(() => {
            const am = document.querySelector(".conv > .am[data-sobre]");
            const m = am?.previousElementSibling;
            if (!am || !m) return null;
            const f = am.querySelector(".am-fila");
            return { visible: getComputedStyle(f).opacity === "1", debajo: Math.round(f.getBoundingClientRect().top) >= Math.round(m.getBoundingClientRect().bottom) - 1 };
          });
          ok(fila?.visible && fila.debajo, `${ancho}: la fila se ve debajo del mensaje, sin tapar su texto (${JSON.stringify(fila)})`);
          d = await a.en(desbordes);
          ok(d.length === 0, `${ancho}: con la fila abierta nada se sale de la pantalla${d.length ? `: ${d.join(" | ")}` : ""}`);
          await a.foto(`${ancho}-chat-fila`);
          await a.en(() => document.querySelector(".hilo:not(.pn-main) .migas").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" })));
          ok(await a.en(() => !document.querySelector(".am[data-sobre]")), `${ancho}: tocar fuera de la conversación cierra la fila`);
        }

        // Los menús de la caja entran en la pantalla.
        const boton = await a.en(() => document.querySelector(".caja .cm-boton")?.getBoundingClientRect().width ?? 0);
        ok(boton >= DEDO, `${ancho}: el botón del modelo también mide para el dedo de ancho (${Math.round(boton)} px)`);
        ok(await a.tocar(".caja .cm-boton"), `${ancho}: toque en el selector de modelo`);
        // Quieta: subió del todo (ya no lleva `transform`).
        const quieta = (sel) => a.hasta((s) => {
          const h = document.querySelector(s);
          return !!h && !h.style.transform;
        }, "hoja del modelo quieta", sel);
        const medirMenu = async (que, foto) => {
          const r = await a.en((sel) => {
            const { left, right, top, bottom } = document.querySelector(sel).getBoundingClientRect();
            return { left, right, top, bottom, cabe: left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight };
          }, HOJA_MODELO);
          d = await a.en(desbordes);
          ok(r.cabe && d.length === 0, `${ancho}: ${que} entra en la pantalla (${JSON.stringify(r)})${d.length ? `: ${d.join(" | ")}` : ""}`);
          c = await a.en(chicos, DEDO, HOJA_MODELO);
          ok(c.length === 0, `${ancho}: en ${que} todo mide para el dedo${c.length ? `: ${c.join(" | ")}` : ""}`);
          await a.foto(`${ancho}-${foto}`);
        };
        const modeloAbierto = await quieta(HOJA_MODELO);
        ok(modeloAbierto, `${ancho}: abre el menú del modelo`);
        if (modeloAbierto) {
          await medirMenu("el menú del modelo", "chat-modelo");
          // Lo recién aparecido ignora toques un instante (`ESPERA_TOQUE_MS`).
          await espera(500);
          ok(await a.tocar(`${HOJA_MODELO} .cm-todos`), `${ancho}: toque en «Todos los modelos»`);
          const todos = await a.hasta((sel) => !!document.querySelector(sel)?.querySelector("[role='option']"), "todos los modelos", MENU_MODELO);
          ok(todos, `${ancho}: abre la lista de modelos`);
          if (todos) await medirMenu("la lista de modelos", "chat-modelos-todos");
          await espera(500);
          // Afuera del menú, arriba: el centro de la pantalla cae adentro si el menú es alto.
          await a.tocarEn(ancho / 2, 20);
          ok(await a.hasta((sel) => !document.querySelector(sel), "menú cerrado", HOJA_MODELO), `${ancho}: tocar afuera cierra el menú del modelo`);
          // Tocar el botón apenas se cerró es un toque de verdad: lo vuelve a abrir.
          await a.tocar(".caja .cm-boton");
          ok(await quieta(HOJA_MODELO), `${ancho}: y tocar el botón enseguida lo vuelve a abrir`);
          await espera(500);
          // El menú entero llega casi hasta arriba: se baja con su flecha.
          await a.tocar(`${HOJA_MODELO} .hoja-ib`);
          ok(await a.hasta(() => !document.querySelector(".hoja-cel"), "hoja afuera"), `${ancho}: la flecha de la hoja lo baja del todo`);
        }

        // Volver: la flecha de arriba a la izquierda.
        ok(await a.tocar(".hilo:not(.pn-main) .migas .lado"), `${ancho}: toque en la flecha de volver`);
        ok(await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista"), `${ancho}: vuelve a la lista`);

        // Un worker: de sólo lectura, con sus botones al pie.
        await espera(300);
        ok(await a.tocar("[data-fila] .wbtn"), `${ancho}: toque en un worker`);
        await a.hasta(() => document.querySelector(".app").hasAttribute("data-oculta"), "abierto");
        await espera(300);
        d = await a.en(desbordes);
        ok(d.length === 0, `${ancho}: en el worker nada se sale de la pantalla${d.length ? `: ${d.join(" | ")}` : ""}`);
        c = await a.en(chicos, DEDO);
        ok(c.length === 0, `${ancho}: en el worker todo lo que se toca mide para el dedo${c.length ? `: ${c.join(" | ")}` : ""}`);
        await a.foto(`${ancho}-worker`);
        // Volver con el "atrás" del teléfono.
        await a.en(() => history.back());
        ok(await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista"), `${ancho}: el "atrás" del teléfono vuelve a la lista`);
        await espera(300);

        // Los paneles del pie.
        // En el celular el pie son el Tablero, «Más» (Ramas y Estadísticas) y Ajustes.
        for (const nombre of ["ajustes", "ramas", "estadisticas", "tablero"]) {
          if (nombre === "ramas" || nombre === "estadisticas") {
            ok(await a.tocar('.pie button[data-panel="mas"]'), `${ancho}: toque en «Más»`);
            await a.hasta(() => !!document.querySelector(".cmenu"), "el menú de «Más»");
            await espera(200);
            ok(await a.tocar(`.cmenu [data-accion="${nombre}"]`), `${ancho}: toque en ${nombre} del menú`);
          } else ok(await a.tocar(`.pie button[data-panel="${nombre}"]`), `${ancho}: toque en ${nombre}`);
          v = await a.hasta(() => !!document.querySelector(".pn-main") && document.querySelector(".app").hasAttribute("data-oculta"), nombre).then(() => espera(400)).then(() => a.en(seVe));
          d = await a.en(desbordes);
          ok(v.abierto && d.length === 0, `${ancho}: ${nombre} ocupa la pantalla y nada se sale${d.length ? `: ${d.join(" | ")}` : ""}`);
          c = await a.en(chicos, DEDO);
          ok(c.length === 0, `${ancho}: en ${nombre} todo lo que se toca mide para el dedo${c.length ? `: ${c.join(" | ")}` : ""}`);
          await a.foto(`${ancho}-${nombre}`);
          if (nombre === "ramas") {
            ok(await a.tocar(".pn-mas-btn"), `${ancho}: toque en el menú de una rama`);
            ok(await a.hasta(() => !!document.querySelector(".pn-mas-lista"), "menú de Ramas"), `${ancho}: abre el menú de Ramas`);
            ok(await a.tocar(".pn-main .migas .lado"), `${ancho}: toque en volver con el menú abierto`);
            ok(await a.hasta(() => !document.querySelector(".pn-mas-lista"), "menú de Ramas cerrado"), `${ancho}: cierra el menú de Ramas`);
            ok(await a.en(() => !!document.querySelector(".pn-main") && document.querySelector(".app").hasAttribute("data-oculta")), `${ancho}: sigue en Ramas (el toque sólo cerró el menú)`);
          }
          if (nombre === "tablero") {
            // El Tablero abre en "Te esperan" (prueba-pendientes.mjs prueba esa vista); el kanban es la pestaña "Todo".
            ok(await a.tocar(".pd .tb-vistas button", "Todo"), `${ancho}: toque en la pestaña Todo`);
            await a.hasta(() => !!document.querySelector(".tb-card"), "el kanban");
            // Iniciar: con el dedo los dos botones de la tarjeta están siempre; el ▶ abre la confirmación.
            ok(await a.tocar(".tb-card .tb-marca"), `${ancho}: toque en la casilla de una tarjeta`);
            ok(await a.hasta(() => !!document.querySelector(".tb-ini-m") && !document.querySelector(".tb-det"), "marcada"), `${ancho}: la marca y no abre el detalle`);
            ok(await a.tocar(".tb-ini-m .tb-iniciar"), `${ancho}: toque en "Iniciar 1"`);
            ok(await a.hasta(() => !!document.querySelector(".tb-ini-c"), "la confirmación"), `${ancho}: aparece la confirmación`);
            await espera(200);
            d = await a.en(desbordes);
            ok(d.length === 0, `${ancho}: en la confirmación nada se sale de la pantalla${d.length ? `: ${d.join(" | ")}` : ""}`);
            c = await a.en(chicos, DEDO);
            ok(c.length === 0, `${ancho}: en la confirmación todo lo que se toca mide para el dedo${c.length ? `: ${c.join(" | ")}` : ""}`);
            await a.foto(`${ancho}-tablero-iniciar`);
            await a.tocar(".tb-ini-b .btn2:not(.tb-iniciar)");
            ok(await a.hasta(() => !document.querySelector(".tb-ini-c") && !!document.querySelector(".tb-ini-m"), "cancelada"), `${ancho}: Cancelar la saca y deja lo marcado`);
            await a.tocar(".tb-ini-m .btn2:not(.tb-iniciar)");
            await a.hasta(() => !document.querySelector(".tb-ini"), "desmarcadas");
          }
          await a.tocar(".pn-main .migas .lado");
          await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista");
          await espera(300);
        }
      }

      // Lo del hover y del clic derecho, con el dedo: mantener apretado.
      await a.pantalla(400);
      ok(await a.tocar(".orden", null, 700), "mantener apretado un botón con tooltip");
      ok(await a.en(() => document.querySelector("#tip")?.hasAttribute("data-visible") && document.querySelector("#tip").getBoundingClientRect().right <= innerWidth), "muestra el tooltip, dentro de la pantalla");
      await a.foto("400-tooltip");
      await espera(2300);
      ok(await a.en(() => !document.querySelector("#tip")?.hasAttribute("data-visible")), "y se va solo");
      // Una fila: su menú (el del clic derecho), que trae lo que en el escritorio sale con el hover.
      // Con los nombres completos el primer worker puede quedar debajo del pliegue.
      await a.en(() => document.querySelector("[data-fila] .wbtn")?.scrollIntoView({ block: "center", behavior: "instant" }));
      await espera(300);
      await a.tocar("[data-fila] .wbtn", null, 800);
      const menu = await a.hasta(() => !!document.querySelector('[role="menu"]'), "menú de la fila");
      ok(!!menu && (await a.en(() => !document.querySelector(".app").hasAttribute("data-oculta"))), "mantener apretada una fila abre su menú, y no la abre a ella");
      if (menu) {
        await espera(350); // que termine de crecer: medido a mitad de camino da menos que el dedo
        const d = await a.en(desbordes);
        const c = await a.en(chicos, DEDO);
        ok(d.length === 0 && c.length === 0, `el menú de la fila entra en la pantalla y mide para el dedo${d.length || c.length ? `: ${[...d, ...c].join(" | ")}` : ""}`);
        await a.foto("400-menu");
      }
      // El orden a mano con el dedo (arrastrar es scrollear): el menú de un líder trae Subir / Bajar con blancos de 44 px y los mueve.
      // De fábrica el orden es por prioridad: su menú no trae Subir / Bajar, sólo "Orden fijo", y es lo que se toca para pasar a mano.
      await a.tocarEn(200, 8);
      await a.hasta(() => !document.querySelector('[role="menu"]'), "menú cerrado");
      const primero = await a.en(() => document.querySelector("[data-lider]")?.dataset.lider ?? null);
      ok(primero !== null && (await a.tocar(`[data-lider="${primero}"]`, null, 800)), "mantener apretado un líder con el orden de fábrica");
      const fijo = await a.hasta(() => !!document.querySelector('[role="menu"] [data-accion="prioridad"]'), "menú del líder (orden de fábrica)");
      ok(!!fijo && (await a.en(() => !document.querySelector('[role="menu"] [data-accion="subir"], [role="menu"] [data-accion="bajar"]'))), "por prioridad, el menú no trae Subir ni Bajar");
      await a.tocar('[role="menu"] [data-accion="prioridad"]');
      await a.hasta(() => !document.querySelector('[role="menu"]'), "menú cerrado tras Orden fijo");
      await a.tocarEn(200, 8);
      await a.hasta(() => !document.querySelector('[role="menu"]'), "menú cerrado");
      // Subir / Bajar mueven al líder dentro de la carpeta de su proyecto (los chats calientes salen en su isla y no en la carpeta): con la lista plana
      // esa carpeta se ve filtrando por el proyecto desde el riel, el primero que tenga más de un líder fuera de Calientes.
      const lideres = () => a.en(() => [...document.querySelectorAll(".lista .proy [data-lider]")].map((e) => e.dataset.lider));
      const proyectos = await a.en(() => [...document.querySelectorAll(".riel-p[data-proy]")].map((e) => e.dataset.proy));
      let par = null;
      for (const proy of proyectos) {
        if (!(await a.tocar(`.riel-p[data-proy=${JSON.stringify(proy)}]`))) continue;
        await a.hasta((p) => document.querySelector(`.riel-p[data-proy=${JSON.stringify(p)}]`)?.getAttribute("aria-pressed") === "true", "proyecto filtrado", proy);
        await espera(300);
        const l = await lideres();
        if (l.length >= 2) {
          par = l[0];
          break;
        }
      }
      if (par === null) {
        // Los fixtures de hoy no traen un proyecto con dos líderes fuera de Calientes: sin carpeta de dos, Subir y Bajar no tienen adónde.
        console.log("      (sin caso: ningún proyecto de los fixtures tiene dos líderes en su carpeta, fuera de Calientes; Subir / Bajar sin comprobar)");
      } else {
        const antes = await lideres();
        // El primero de una carpeta con más de uno: no puede subir, sí bajar.
        ok(par !== null && (await a.tocar(`[data-lider="${par}"]`, null, 800)), "mantener apretado un líder");
        const mo = await a.hasta(() => !!document.querySelector('[role="menu"] [data-accion="bajar"]'), "Bajar en el menú del líder");
        ok(!!mo && (await a.en(() => !document.querySelector('[role="menu"] [data-accion="subir"]'))), "el primero de su carpeta tiene Bajar y no Subir");
        if (mo) {
          await espera(350);
          const c = await a.en(chicos, DEDO);
          const d = await a.en(desbordes);
          ok(c.length === 0 && d.length === 0, `Subir / Bajar miden para el dedo y entran en la pantalla${c.length || d.length ? `: ${[...c, ...d].join(" | ")}` : ""}`);
          await a.foto("400-menu-orden");
          ok(await a.tocar('[role="menu"] [data-accion="bajar"]'), "toque en Bajar");
          ok(await a.hasta(() => !document.querySelector('[role="menu"]'), "menú cerrado"), "el menú se cierra");
          await espera(400);
          const despues = await lideres();
          ok(despues.join() !== antes.join() && despues.indexOf(par) > antes.indexOf(par), "el líder bajó un lugar en la lista");
          // Ahora hay algo a mano: "Orden por defecto" vuelve a lo de siempre.
          await a.tocar(`[data-lider="${par}"]`, null, 800);
          ok(!!(await a.hasta(() => !!document.querySelector('[role="menu"] [data-accion="defecto"]'), "Orden por defecto")), "con algo a mano, el menú ofrece Orden por defecto");
          ok(await a.tocar('[role="menu"] [data-accion="defecto"]'), "toque en Orden por defecto");
          await a.hasta(() => !document.querySelector('[role="menu"]'), "menú cerrado");
          await espera(400);
          ok((await lideres()).join() === antes.join(), "y la lista vuelve al orden de siempre");
        }
      }
    } finally {
      a.cerrar();
    }
  }

  // --- 1b. Arrastrar con el dedo: la lista y lo abierto lado a lado, pegados al dedo ----------------
  {
    const a = await abrir({ HILOS_FIXTURES: "1" });
    try {
      const W = 412;
      await a.pantalla(W);
      ok(await a.hasta(() => document.querySelectorAll("[data-fila]").length >= 3 && !!document.querySelector("[data-lider]"), "filas"), "arrastre: llegan las filas");
      await espera(1200);
      const lider = async () => a.en(() => {
        // El primero que está de verdad a la vista: si la lista quedó corrida, el de arriba de todo cae debajo de la cabecera.
        for (const el of document.querySelectorAll("[data-lider]")) {
          const r = el.getBoundingClientRect();
          const x = Math.round(r.left + r.width * 0.7);
          const y = Math.round(r.top + r.height / 2);
          if (el.contains(document.elementFromPoint(x, y))) return { x, y };
        }
        throw new Error("ningún chat a la vista");
      });
      const g = () => a.en(geometria);
      // Los tiempos del dedo son los que se quieren probar, incluso cuando la máquina tarda en procesar cada evento CDP.
      const envion = async ({ x, y, dx, pasos = 5 }) => {
        const t0 = Date.now() / 1000 - 0.1;
        await a.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }], timestamp: t0 });
        for (let i = 1; i <= pasos; i++) {
          await a.cdp("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx * i / pasos, y }], timestamp: t0 + i * 0.012 });
        }
        await a.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], timestamp: t0 + (pasos + 1) * 0.012 });
      };
      // Abrir un chat con un toque: sigue andando.
      let p = await lider();
      await a.tocarEn(p.x, p.y);
      ok(await a.hasta(() => document.querySelector(".app").hasAttribute("data-oculta"), "abierto"), "arrastre: un toque normal en una fila abre el chat");
      await espera(400);
      // Controles que se quedan con el dedo, incluso cuando se toca un descendiente del agarre.
      for (const tipo of ["none", "pan-y pinch-zoom", "range", "slider", "agarre"]) {
        await a.en((tipo) => {
          const el = document.createElement(tipo === "range" ? "input" : "div");
          el.id = "reserva-prueba";
          el.style.cssText = "position: absolute; z-index: 10; left: 50px; top: 400px; width: 280px; height: 60px";
          if (tipo === "range") el.type = "range";
          else {
            el.append(document.createElement("span"));
            el.firstChild.style.cssText = "display: block; width: 100%; height: 100%";
            if (tipo === "slider") el.setAttribute("role", "slider");
            else if (tipo === "agarre") el.setAttribute("data-agarre", "");
            else el.style.touchAction = tipo;
          }
          document.querySelector(".app > .hilo:not(.pn-main)").append(el);
        }, tipo);
        await a.arrastrar({ x: 100, y: 430, dx: 140, pasos: 5, cada: 12, soltar: false });
        const reservado = await g();
        ok(reservado.oculta && !reservado.inline && reservado.hiloIzq === 0, `arrastre: el control ${tipo} conserva el dedo`);
        await a.dedo.cancelar();
        await a.hasta(() => !document.querySelector(".app > .hilo").style.transform, "fin del control");
        await a.en(() => document.querySelector("#reserva-prueba").remove());
      }

      // El menú de la cabecera tiene prioridad sobre Atrás; al segundo Atrás vuelve la lista.
      ok(await a.tocar(".hilo .cab-mas"), "arrastre: abrir el menú de cabecera");
      ok(await a.hasta(() => !!document.querySelector(".cab-menu"), "menú de cabecera"), "arrastre: el menú de cabecera está abierto");
      const historialMenu = await a.en(() => JSON.stringify([history.state, history.length]));
      await a.en(() => history.back());
      ok(await a.hasta(() => !document.querySelector(".cab-menu"), "menú cerrado por atrás"), "arrastre: Atrás cierra el menú");
      const trasMenu = await a.en(() => JSON.stringify([history.state, history.length]));
      ok((await g()).oculta && trasMenu === historialMenu, `arrastre: el chat y su historial siguen abiertos (${historialMenu} → ${trasMenu})`);
      // Abrirlo otra vez y cerrar por toque deja la entrada del chat lista para el siguiente Atrás.
      await espera(350);
      await a.tocar(".hilo .cab-mas");
      await a.hasta(() => !!document.querySelector(".cab-menu"), "menú abierto otra vez");
      await a.tocarEn(20, 250);
      await a.hasta(() => !document.querySelector(".cab-menu"), "menú cerrado otra vez");
      await espera(350);
      await a.tocar(".hilo .cab-mas");
      await a.hasta(() => !!document.querySelector(".cab-menu"), "menú abierto antes de cambiar de vista");
      // Una navegación por código no pasa por el detector de toque afuera.
      await a.en(() => document.querySelector('.pie button[data-panel="tablero"]').click());
      ok(await a.hasta(() => !!document.querySelector(".pn-main") && !document.querySelector(".cab-menu"), "panel sin menú de chat"), "arrastre: cambiar de vista cierra el menú que quedó atrás");
      await a.en(() => history.back());
      await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista");
      await a.hasta(() => document.querySelector(".barra-cuerpo").getBoundingClientRect().left === 0, "lista a la vista");
      p = await lider();
      await a.tocarEn(p.x, p.y);
      await a.hasta(() => document.querySelector(".app").hasAttribute("data-oculta"), "chat otra vez");
      await espera(400);

      // Volver a la lista con la flecha para empezar desde la lista.
      ok(await a.tocar(".hilo:not(.pn-main) .migas .lado"), "arrastre: flecha de volver");
      ok(await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista"), "arrastre: vuelve a la lista");
      await espera(500);
      const historialFlecha = await a.en(() => JSON.stringify([history.state, history.length]));
      let r = await g();
      ok(r.listaDer === W && r.hiloIzq === W && !r.inline, `arrastre: en reposo, la lista llena la pantalla y lo abierto espera a la derecha, pegado (${JSON.stringify(r)})`);

      // Mitad de camino, de la lista al chat (dedo a la izquierda): la lista está donde está el dedo y lo de atrás se ve.
      p = await lider();
      await a.arrastrar({ x: p.x, y: p.y, dx: -206, pasos: 16, cada: 24, soltar: false });
      await espera(120);
      r = await g();
      ok(Math.abs(r.listaDer - (W - 206)) <= 2, `arrastre: a mitad de camino la lista sigue al dedo (borde derecho ${r.listaDer.toFixed(1)}, esperado ${W - 206})`);
      ok(Math.abs(r.listaDer - r.hiloIzq) <= 1, `arrastre: el borde de la lista coincide con el del chat (${r.listaDer.toFixed(1)} y ${r.hiloIzq.toFixed(1)})`);
      ok(r.hiloVisible && r.listaVisible && r.scrollX <= 0, `arrastre: se ven los dos y la página no corre de costado (${JSON.stringify(r)})`);
      await a.foto("arrastre-mitad");
      // Seguir al dedo hacia atrás: sin límite de tiempo, se puede volver y quedarse a mitad.
      await a.dedo.mover(p.x - 60, p.y);
      await espera(1700);
      r = await g();
      ok(Math.abs(r.listaDer - (W - 60)) <= 2, `arrastre: se puede volver atrás y quedarse quieto más de 1,5 s (${r.listaDer.toFixed(1)}, esperado ${W - 60})`);
      await a.dedo.levantar();
      ok(await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta") && !document.querySelector(".app > .barra > .barra-cuerpo").getAnimations().some((x) => !(x instanceof CSSTransition)), "lista"), "arrastre: soltado antes de la mitad y sin envión, vuelve a la lista");
      await espera(300);

      // Lento y pasada la mitad (más de 1,5 s): cambia, y termina sin un segundo movimiento ni parpadeo.
      p = await lider();
      const t0 = Date.now();
      await a.arrastrar({ x: p.x, y: p.y, dx: -260, pasos: 20, cada: 80, soltar: false });
      ok(Date.now() - t0 > 1500, `arrastre: el gesto lento duró ${Date.now() - t0} ms`);
      await a.dedo.levantar();
      let serie = await a.en(serieHilo, 700);
      const sube = serie.some((v, i) => i > 0 && v > serie[i - 1] + 0.5);
      ok(!sube && serie.at(-1) === 0, `arrastre: lento y pasada la mitad cambia al chat, de corrido y sin rebote (termina en ${serie.at(-1)}; ${serie.filter((_, i) => i % 4 === 0).join(" ")})`);
      r = await g();
      ok(r.oculta && !r.inline && r.anim === 0, `arrastre: el estado quedó en el chat y no queda nada puesto a mano (${JSON.stringify(r)})`);

      // Del chat a la lista (dedo a la derecha), lento y antes de la mitad: vuelve al chat.
      await a.arrastrar({ x: 100, y: 500, dx: 150, pasos: 20, cada: 80, soltar: false });
      await espera(120);
      r = await g();
      ok(Math.abs(r.listaDer - (150)) <= 2 && Math.abs(r.listaDer - r.hiloIzq) <= 1, `arrastre: del chat, la lista entra con el dedo (borde ${r.listaDer.toFixed(1)}, chat ${r.hiloIzq.toFixed(1)}, esperado ${150})`);
      ok(r.hiloVisible && r.listaVisible, "arrastre: del chat, se ven los dos");
      await a.dedo.levantar();
      serie = await a.en(serieHilo, 700);
      r = await g();
      ok(r.oculta && serie.at(-1) === 0 && !r.inline, `arrastre: del chat, antes de la mitad y lento vuelve al chat (${JSON.stringify(r)})`);

      // Atrás del sistema mientras un gesto corto vuelve al chat: gana la lista.
      await a.arrastrar({ x: 100, y: 500, dx: 140, pasos: 8, cada: 45, soltar: false });
      await espera(150); // espera-justificada: soltar sin envión
      await a.dedo.levantar();
      ok(await a.en(() => document.querySelector(".barra-cuerpo").getAnimations().some((x) => !(x instanceof CSSTransition))), "arrastre: el final corto está en curso");
      await a.en(() => history.back());
      await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "atrás durante el final");
      await a.en(serieHilo, 700);
      r = await g();
      ok(!r.oculta && r.listaDer === W && !r.inline, `arrastre: Atrás durante el final gana al gesto (${JSON.stringify(r)})`);
      if (!r.oculta) {
        p = await lider();
        await a.tocarEn(p.x, p.y);
        await a.hasta(() => document.querySelector(".app").hasAttribute("data-oculta"), "chat");
        await espera(400);
      }

      // Del chat a la lista, lento y pasado la mitad: cambia.
      await a.arrastrar({ x: 60, y: 500, dx: 260, pasos: 20, cada: 80 });
      ok(await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista"), "arrastre: del chat, lento y pasada la mitad abre la lista");
      serie = await a.en(serieHilo, 600);
      r = await g();
      ok(serie.at(-1) === W && !serie.some((v, i) => i > 0 && v < serie[i - 1] - 0.5) && !r.inline, `arrastre: y termina de corrido en la lista (${serie.filter((_, i) => i % 4 === 0).join(" ")})`);

      // Envión corto de la lista al chat: cambia.
      p = await lider();
      await envion({ x: p.x, y: p.y, dx: -90, pasos: 4 });
      ok(await a.hasta(() => document.querySelector(".app").hasAttribute("data-oculta"), "chat"), "arrastre: un envión corto de la lista al chat cambia");
      await espera(400);
      // Envión corto del chat a la lista: cambia.
      await envion({ x: 80, y: 500, dx: 90, pasos: 4 });
      ok(await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista"), "arrastre: un envión corto del chat a la lista cambia");
      await espera(400);

      // Arrastre vertical: no mueve nada.
      p = await lider();
      await a.arrastrar({ x: p.x, y: p.y, dx: 10, dy: -200, pasos: 10, cada: 16, soltar: false });
      r = await g();
      ok(r.listaDer === W && r.hiloIzq === W && !r.inline && !r.oculta, `arrastre: uno vertical no mueve nada (${JSON.stringify(r)})`);
      await a.dedo.levantar();
      await espera(300);
      r = await g();
      ok(!r.oculta && r.listaDer === W, "arrastre: y al soltarlo sigue la lista, sin abrir la fila que se tocó");

      // Pasar el dedo por una fila no la abre ni abre su menú (aunque se mantenga apretado antes de moverlo).
      p = await lider();
      await a.dedo.apoyar(p.x, p.y);
      await espera(700);
      for (let i = 1; i <= 8; i++) {
        await a.dedo.mover(p.x - i * 30, p.y);
        await espera(16);
      }
      const menu = await a.en(() => !!document.querySelector(".cmenu, [role='menu']"));
      await a.dedo.levantar();
      await espera(500);
      r = await g();
      ok(!menu && r.oculta, `arrastre: con el dedo mantenido y luego movido no sale el menú y cambia al chat (menú: ${menu})`);
      await a.en(() => history.back());
      await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista");
      await espera(400);

      // Cancelación (un segundo dedo o el navegador): vuelve a donde estaba.
      p = await lider();
      await a.arrastrar({ x: p.x, y: p.y, dx: -200, pasos: 10, cada: 16, soltar: false });
      await a.dedo.cancelar();
      await espera(500);
      r = await g();
      ok(!r.oculta && r.listaDer === W && !r.inline, `arrastre: cancelado, vuelve a donde estaba (${JSON.stringify(r)})`);

      // Interrumpible: con el final en marcha, apoyar el dedo lo agarra desde donde está.
      p = await lider();
      await envion({ x: p.x, y: p.y, dx: -150, pasos: 5 });
      await espera(60);
      await a.dedo.apoyar(200, 400);
      r = await g();
      ok(r.anim === 0 && r.inline, `arrastre: apoyar el dedo en pleno final lo agarra (${JSON.stringify(r)})`);
      await a.dedo.levantar();
      ok(await a.hasta(() => !document.querySelector(".app > .barra > .barra-cuerpo").getAnimations().some((x) => !(x instanceof CSSTransition)), "termina"), "arrastre: soltado sin mover, termina donde iba");
      await espera(500);
      r = await g();
      ok(r.oculta && r.hiloIzq === 0 && !r.inline && r.anim === 0, `arrastre: y queda en el chat, que es a donde iba, sin nada puesto a mano (${JSON.stringify(r)})`);
      // Ir y volver sin pausa: cada gesto vale, y el «atrás» del historial no pisa al siguiente.
      for (const cada of [0, 40, 120, 260]) {
        await envion({ x: 80, y: 500, dx: 150, pasos: 5 });
        await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista");
        await espera(cada);
        p = await lider();
        await envion({ x: p.x, y: p.y, dx: -150, pasos: 5 });
        await espera(700);
        r = await g();
        ok(r.oculta && r.hiloIzq === 0 && !r.inline, `arrastre: lista y de vuelta al chat a los ${cada} ms termina en el chat (${JSON.stringify(r)})`);
        if (!r.oculta) await envion({ x: p.x, y: p.y, dx: -150, pasos: 5 });
        await espera(400);
      }

      // Reducir movimiento: sigue al dedo y al soltar cambia de golpe, sin animación.
      await a.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      await a.arrastrar({ x: 80, y: 500, dx: 150, pasos: 10, cada: 20, soltar: false });
      r = await g();
      ok(Math.abs(r.listaDer - (150)) <= 2, `arrastre: con «reducir movimiento» sigue al dedo (${r.listaDer.toFixed(1)})`);
      await a.dedo.levantar();
      await espera(60);
      r = await g();
      ok(r.anim === 0, "arrastre: con «reducir movimiento», al soltar no hay animación");
      await a.cdp("Emulation.setEmulatedMedia", { features: [] });
      await espera(800);

      // Un panel (Tablero): arrastrar a la derecha vuelve a la lista, como su flecha.
      await a.hasta(() => !!document.querySelector(".pie"), "pie");
      if (await a.en(() => document.querySelector(".app").hasAttribute("data-oculta"))) {
        await a.en(() => history.back());
        await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista");
        await espera(400);
      }
      ok(await a.tocar('.pie button[data-panel="tablero"]'), "arrastre: toque en el Tablero");
      ok(await a.hasta(() => document.querySelector(".app").hasAttribute("data-oculta") && !!document.querySelector(".pn-main"), "panel"), "arrastre: el panel se abre");
      await espera(500);
      await a.tocar(".pd .tb-vistas button", "Todo");
      await a.hasta(() => !!document.querySelector(".tb-buscar input"), "buscar del Tablero");
      await a.tocar(".tb-mas-alta");
      await a.hasta(() => !!document.querySelector(".tb-alta input"), "alta del Tablero");
      for (const sel of [".tb-buscar input", ".tb-alta input"]) {
        await a.en((sel) => document.querySelector(sel).focus(), sel);
        await a.cdp("Input.insertText", { text: "texto para ubicar el cursor" });
        const cursor = await a.en((sel) => {
          const el = document.querySelector(sel);
          el.setSelectionRange(el.value.length, el.value.length);
          const r = el.getBoundingClientRect();
          const x = Math.round(r.left + 12);
          const y = Math.round(r.top + r.height / 2);
          return { x, y, campo: document.elementFromPoint(x, y) === el };
        }, sel);
        await a.tocarEn(cursor.x, cursor.y);
        ok(cursor.campo && await a.en((sel) => {
          const el = document.querySelector(sel);
          return document.activeElement === el && el.selectionStart < el.value.length;
        }, sel), `Tablero: se puede ubicar el cursor con el dedo en ${sel}`);
        await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", modifiers: 2 });
        await a.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", modifiers: 2 });
        await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace" });
        await a.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace" });
      }
      await a.tocar(".tb-mas-alta");
      await a.tocar(".pd .tb-vistas button", "Te esperan");
      await a.arrastrar({ x: 60, y: 600, dx: 280, pasos: 6, cada: 12 });
      ok(await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta") && !document.querySelector(".pn-main"), "lista"), "arrastre: en un panel, deslizar a la derecha vuelve a la lista");
      await espera(400);
      ok((await g()).listaDer === W, "arrastre: y la lista queda a todo el ancho");

      // Cambia el tamaño con el dedo puesto: el CSS vuelve a mandar en la geometría nueva.
      p = await lider();
      await a.tocarEn(p.x, p.y);
      await a.hasta(() => document.querySelector(".app").hasAttribute("data-oculta"), "chat");
      await espera(400);
      for (const [ancho, alto] of [[W, ALTO_TECLADO], [800, W], [360, ALTO]]) {
        await a.arrastrar({ x: 80, y: 300, dx: 130, pasos: 5, cada: 12, soltar: false });
        ok((await g()).inline, "arrastre: el dedo deja la lista a mitad de camino antes del cambio de pantalla");
        await a.pantalla(ancho, alto);
        await a.dedo.levantar();
        const limpio = await a.hasta(() => {
          const raiz = document.querySelector(".app");
          return !raiz.style.userSelect && [...raiz.querySelectorAll(":scope > .barra > .barra-cuerpo, :scope > .hilo, :scope > .ctx-boton")].every((n) =>
            !n.style.transform && !n.style.transition && !n.style.visibility && !n.style.willChange && !n.getAnimations().some((x) => !(x instanceof CSSTransition)));
        }, "sin estilos del gesto");
        ok(limpio, `arrastre: al cambiar a ${ancho}×${alto} no quedan estilos ni animaciones del gesto`);
        await a.pantalla(W);
        await a.en(serieHilo, 500);
        r = await g();
        ok(r.oculta && r.hiloIzq === 0 && r.listaDer === 0 && !r.inline, `arrastre: al volver al ancho inicial el chat llena la pantalla (${JSON.stringify(r)})`);
      }
      await a.en(() => history.back());
      await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista");
      await espera(400);

      // «Atrás» del sistema después de abrir la lista con el gesto: gasta la misma entrada.
      p = await lider();
      await envion({ x: p.x, y: p.y, dx: -150, pasos: 5 });
      ok(await a.hasta(() => document.querySelector(".app").hasAttribute("data-oculta"), "chat"), "arrastre: abrir el chat antes de comprobar el historial");
      await espera(400);
      await envion({ x: 60, y: 500, dx: 150, pasos: 5 });
      ok(await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista"), "arrastre: abrir la lista con el gesto");
      await espera(400);
      const historialGesto = await a.en(() => JSON.stringify([history.state, history.length]));
      ok(historialGesto === historialFlecha, `arrastre: el historial queda igual que volviendo con la flecha (${historialFlecha} y ${historialGesto})`);
    } finally {
      a.cerrar();
    }
  }

  // El agarre real de la cola: el soltar y la pérdida de captura bajan la fila y liberan la retención.
  {
    const a = await abrir({ HILOS_FIXTURES: "1", HILOS_CAPTURA: "lider-cola", HILOS_CAPTURA_MS: "60000" });
    try {
      await a.pantalla(412);
      await a.en(() => document.querySelector(".app").classList.remove("pointer-events-none"));
      ok(await a.hasta(() => document.querySelectorAll("[data-agarre]:not(:disabled)").length >= 2, "agarres de cola"), "arrastre: llega la cola para ordenar");
      const punto = await a.en(() => {
        const r = document.querySelector("[data-agarre]:not(:disabled)").getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      });
      // La captura sobrevive al cambio de posición de la fila en el DOM.
      const orden = () => a.en(() => [...document.querySelectorAll("[data-en-lista]")].map((e) => e.dataset.filaCola));
      const antes = await orden();
      const dy = await a.en(() => {
        const [uno, dos] = document.querySelectorAll("[data-en-lista]");
        return dos.getBoundingClientRect().top - uno.getBoundingClientRect().top;
      });
      await a.arrastrar({ ...punto, dx: 15, dy: dy + 5, pasos: 8, cada: 30, soltar: false });
      ok(await a.hasta(() => !!document.querySelector("[data-alza]"), "fila movida"), "arrastre: ordenar la cola no pierde la captura al cambiar el DOM");
      await a.dedo.levantar();
      ok(await a.hasta((primero) => !document.querySelector("[data-alza]") && document.querySelector("[data-en-lista]").dataset.filaCola !== primero, "orden guardado", antes[0]), "arrastre: al soltar se guarda el orden de la cola");
      await a.hasta(() => !document.querySelector(".band-lista").getAnimations({ subtree: true }).length, "cola quieta");
      for (const fin of ["levantar", "cancelar", "perder"]) {
        await a.en(() => {
          document.querySelector("[data-agarre]:not(:disabled)").addEventListener("pointerdown", (e) => {
            window.punteroCola = e.pointerId;
          }, { once: true });
        });
        await a.arrastrar({ ...punto, dx: 60, pasos: 5, cada: 12, soltar: false });
        ok(await a.hasta(() => !!document.querySelector("[data-alza]"), "fila levantada") && !(await a.en(geometria)).inline, `arrastre: el agarre de cola conserva la captura (${fin})`);
        if (fin === "perder") {
          await a.en(() => {
            document.querySelector(".band-lista").releasePointerCapture(window.punteroCola);
          });
          await a.dedo.mover(punto.x + 65, punto.y);
          ok(await a.hasta(() => !document.querySelector("[data-alza]"), "fila sin captura"), "arrastre: perder la captura baja la fila");
          await a.dedo.levantar();
        } else {
          await a.dedo[fin]();
          ok(await a.hasta(() => !document.querySelector("[data-alza]"), "fila suelta"), `arrastre: ${fin} baja la fila`);
        }
      }
    } finally {
      a.cerrar();
    }
  }

  // Tablero con dos máquinas: el «+» pliega los controles, conservando el borrador.
  {
    const a = await abrir({ HILOS_FIXTURES: "1", HILOS_CAPTURA: "maquinas", HILOS_CAPTURA_MS: "60000" });
    try {
      await a.pantalla(412);
      await a.en(() => document.querySelector(".app").classList.remove("pointer-events-none"));
      if (await a.en(() => document.querySelector(".app").hasAttribute("data-oculta"))) {
        await a.tocar(".hilo .migas .lado");
        await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta"), "lista de las dos máquinas");
      }
      await a.hasta(() => {
        const el = document.querySelector(".barra-cuerpo");
        return el.getBoundingClientRect().left === 0 && el.getAnimations().length === 0;
      }, "lista visible");
      ok(await a.tocar('.pie button[data-panel="tablero"]'), "Tablero: abrir el panel de las dos máquinas");
      if (!await a.hasta(() => !!document.querySelector(".pd .tb-vistas"), "panel del tablero")) throw new Error("no se abrió el Tablero");
      await a.tocar(".pd .tb-vistas button", "Todo");
      await a.hasta(() => !!document.querySelector(".tb-mas-alta"), "alta del tablero");
      await a.tocar(".tb-mas-alta");
      if (!await a.hasta(() => document.querySelectorAll(".tb-alta .pbtn").length === 2, "selectores de alta")) throw new Error("faltan los selectores del alta");
      await a.tocar(".tb-alta input");
      await a.cdp("Input.insertText", { text: "Borrador para el tablero" });
      for (const campo of ['[aria-label^="Proyecto del item nuevo"]', '[aria-label^="Agregar en"]']) {
        await a.tocar(`.tb-alta ${campo}`);
        await a.hasta(() => !!document.querySelector('[role="option"][aria-selected="false"]:not(:disabled)'), "opciones del alta");
        await a.tocar('[role="option"][aria-selected="false"]:not(:disabled)');
      }
      const borrador = () => a.en(() => [document.querySelector(".tb-alta input")?.value, ...[...document.querySelectorAll(".tb-alta .pbtn")].map((e) => e.getAttribute("aria-label"))]);
      const antes = await borrador();
      ok(antes[0] === "Borrador para el tablero" && antes[1]?.includes(": ") && antes[2] === "Agregar en: Dell", `Tablero: se carga texto, proyecto y otra máquina (${JSON.stringify(antes)})`);
      await a.tocar(".tb-mas-alta");
      await a.hasta(() => !document.querySelector(".tb-alta"), "alta plegada");
      await a.tocar(".tb-mas-alta");
      await a.hasta(() => !!document.querySelector(".tb-alta"), "alta reabierta");
      ok(JSON.stringify(await borrador()) === JSON.stringify(antes), "Tablero: conserva texto, proyecto y máquina al plegar el alta");
      await a.tocar(".tb-alta button[type=submit]");
      ok(await a.hasta(() => document.querySelector(".tb-alta input")?.value === "", "borrador agregado"), "Tablero: al agregar se vacía el texto");
    } finally {
      a.cerrar();
    }
  }

  if (process.env.SOLO === "arrastre") {
    console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo ok");
    process.exit(fallas ? 1 : 0);
  }

  // --- 2. Con el `claude` falso: escribirle a un líder y mandarlo ---------------------------
  {
    const a = await abrir({ HILOS_FIXTURES: "0" });
    try {
      await a.pantalla(400);
      await a.hasta(() => !!document.querySelector(".gl-dem"), "carpetas");
      await abrirDemas(a.en);
      ok(await a.tocar('.gl-cab[aria-expanded="false"]'), "toque en el encabezado de un proyecto plegado");
      await desplegarCarpetas(a.en);
      ok(await a.hasta(() => document.querySelectorAll("[data-fila]").length >= 1 && !!document.querySelector("[data-lider]"), "filas"), "llegan las filas de pa-falso");
      ok(await a.tocar(".nueva"), "toque en Nueva tarea");
      ok(await a.hasta(() => document.querySelector(".app").hasAttribute("data-oculta") && !!document.querySelector(".caja textarea"), "caja"), "abre el líder nuevo, con su caja");
      // La fila de abajo de la caja con el modo de nombre más largo (bypass permissions on): antes el
      // enviar se caía solo a una segunda fila. Una fila, el enviar a la derecha, en los tres anchos.
      // Lo que no es habitual va escrito arriba, con su «Volver» de 44 px.
      for (let i = 0; i < 4 && (await a.en(() => !!document.querySelector('.caja [data-aviso="permiso"]'))); i++) await a.tocar('.caja [data-aviso="permiso"] .cm-vinc');
      for (const ancho of ANCHOS) {
        await a.pantalla(ancho);
        const f = await a.en(filaCaja);
        ok(f.ok && f.modo === "", `${ancho}: en «Sin preguntar», la fila de la caja es una sola y el enviar queda a la derecha (${f.que})`);
        const c = await a.en(chicos, DEDO);
        ok(c.length === 0, `${ancho}: y todo lo de la caja mide para el dedo${c.length ? `: ${c.join(" | ")}` : ""}`);
        // El micrófono de dictar está en la fila (por http, el celular no puede grabar: apagado y con su motivo).
        const mic = await a.en(() => {
          const b = document.querySelector(".caja .dic-b");
          return b ? { seguro: isSecureContext, apagado: b.getAttribute("aria-disabled") === "true", tip: b.getAttribute("data-tip") ?? "" } : null;
        });
        ok(!!mic && mic.apagado === !mic.seguro && mic.tip.length > 0, `${ancho}: el micrófono de dictar está en la caja${mic ? ` (${mic.seguro ? "contexto seguro" : "http: apagado, con su motivo"})` : ""}`);
        await a.foto(`${ancho}-caja-bypass`);
      }
      await a.pantalla(400);
      // El teclado abierto: la pantalla se achica (interactive-widget=resizes-content) y la caja sigue a la vista.
      ok(await a.tocar(".caja textarea"), "toque en la caja");
      ok(await a.hasta(() => document.activeElement?.tagName === "TEXTAREA", "foco"), "la enfoca");
      await a.pantalla(400, ALTO_TECLADO);
      const TEXTO = "hola desde el celular despacio";
      await a.cdp("Input.insertText", { text: TEXTO });
      const caja = await a.en(() => {
        const r = document.querySelector(".caja").getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), alto: innerHeight };
      });
      ok(caja.top >= 0 && caja.bottom <= caja.alto, `con el teclado abierto la caja entera queda a la vista (${JSON.stringify(caja)})`);
      let d = await a.en(desbordes);
      ok(d.length === 0, `y nada se sale de la pantalla${d.length ? `: ${d.join(" | ")}` : ""}`);
      await a.foto("400-teclado");
      // Enter es un renglón más (no hay Shift+Enter en el teléfono): se manda con el botón.
      await a.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await a.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await espera(200);
      ok(await a.en((t) => document.querySelector(".caja textarea").value.startsWith(t) && !document.querySelector(".conv .yo"), TEXTO), "Enter no manda");
      ok(await a.tocar(".caja .prim"), "toque en mandar");
      ok(await a.hasta((t) => document.querySelector(".conv .yo")?.textContent.includes(t), "globo", TEXTO), "el mensaje sale");
      // Mientras responde, Parar está a mano y mide para el dedo.
      const parar = await a.hasta(() => {
        const b = [...document.querySelectorAll(".caja .caja-parar")].find((e) => e.getClientRects().length);
        return b ? Math.round(Math.min(b.getBoundingClientRect().height, b.getBoundingClientRect().width)) : 0;
      }, "Parar");
      ok(parar >= DEDO, `mientras responde hay un Parar para el dedo (${parar} px)`);
      const logo = await a.hasta(logoDeCabecera, "el logo en la cabecera");
      ok(!!logo && logo.adentro && logo.igual && logo.pisa.length === 0, `con el teclado abierto el logo que trabaja tiene su lugar en la cabecera y no pisa nada (${JSON.stringify(logo)})`);
      let f = await a.en(filaCaja);
      ok(f.ok, `400: respondiendo (con Parar), la fila sigue siendo una sola y el enviar a la derecha (${f.que})`);
      // Lo que se manda mientras responde queda en cola, a la vista, y se lo puede sacar con el dedo.
      const OTRO = "y esto despacio también";
      await a.tocar(".caja textarea");
      await a.cdp("Input.insertText", { text: OTRO });
      ok(await a.tocar(".caja .prim"), "toque en mandar mientras responde");
      ok(await a.hasta((t) => document.querySelector("[data-fila-cola]")?.textContent.includes(t), "en cola", OTRO), "queda en cola, debajo de la conversación");
      const cc = await a.en(chicos, DEDO);
      ok(cc.length === 0, `y sacarlo de la cola mide para el dedo${cc.length ? `: ${cc.join(" | ")}` : ""}`);
      await a.foto("400-respondiendo");
      ok(await a.hasta((t) => document.querySelector(".conv")?.textContent.includes(`eco: ${t}`), "eco", TEXTO), "y el líder contesta");
      // Terminó el turno: lo de la cola sale solo.
      ok(await a.hasta((t) => !document.querySelector("[data-fila-cola]") && [...document.querySelectorAll(".conv .yo")].some((e) => e.textContent.includes(t)), "sale de la cola", OTRO), "al terminar el turno, lo de la cola sale solo");
      await a.pantalla(360, ALTO_TECLADO);
      f = await a.en(filaCaja);
      ok(f.ok && f.que.includes("caja-parar"), `360: respondiendo (con Parar), una sola fila y el enviar a la derecha (${f.que})`);
      await a.foto("360-respondiendo");
      ok(await a.hasta((t) => document.querySelector(".conv")?.textContent.includes(`eco: ${t}`), "eco de la cola", OTRO), "y el líder lo contesta");
      await a.pantalla(400);
      d = await a.en(desbordes);
      ok(d.length === 0, `con la respuesta nada se sale de la pantalla${d.length ? `: ${d.join(" | ")}` : ""}`);
      await a.foto("400-respuesta");
      // De vuelta en la lista, el líder nuevo está en la barra.
      ok(await a.tocar(".hilo:not(.pn-main) .migas .lado"), "toque en la flecha de volver");
      ok(await a.hasta(() => !document.querySelector(".app").hasAttribute("data-oculta") && !!document.querySelector('[data-lider][aria-current="true"]'), "lista"), "vuelve a la lista, con el líder marcado");
      await a.foto("400-lista-despues");
    } finally {
      a.cerrar();
    }
  }

  // --- 2b. La vista de worker con pasos (terminado y vivo), en los tres anchos ---------------
  for (const captura of ["worker-vista", "worker-vista-vivo"]) {
    const a = await abrir({ HILOS_CAPTURA: captura });
    try {
      for (const ancho of ANCHOS) {
        await a.pantalla(ancho);
        ok(await a.hasta(() => !!document.querySelector(".esc-linea li > button"), "pasos"), `${ancho}: ${captura} muestra su línea de tiempo`);
        await espera(300);
        let d = await a.en(desbordes);
        ok(d.length === 0, `${ancho}: ${captura}: nada se sale de la pantalla${d.length ? `: ${d.join(" | ")}` : ""}`);
        let c = await a.en(chicos, DEDO);
        ok(c.length === 0, `${ancho}: ${captura}: todo lo que se toca mide para el dedo${c.length ? `: ${c.join(" | ")}` : ""}`);
        // Un momento con el dedo abre su detalle encima y sigue sin salirse ni achicarse.
        if (await a.tocar(".esc-linea li:has(+ .esc-fin) > button, .esc-linea li:last-child > button")) {
          await espera(300);
          d = await a.en(desbordes);
          ok(d.length === 0, `${ancho}: ${captura}: con un paso abierto nada se sale${d.length ? `: ${d.join(" | ")}` : ""}`);
          c = await a.en(chicos, DEDO);
          ok(c.length === 0, `${ancho}: ${captura}: con un paso abierto todo mide para el dedo${c.length ? `: ${c.join(" | ")}` : ""}`);
          // El detalle tapa la pantalla: se cierra antes de pasar al ancho que sigue.
          await a.tocar(".esc-cerrar");
          await espera(200);
        }
        await a.foto(`${ancho}-${captura}`);
      }
    } finally {
      a.cerrar();
    }
  }

  // --- 3. Una entrada por máquina: la PC y la otra máquina -----------------------------------------
  {
    const { crearRemoto } = await import(path.join(raiz, "dist-electron/remoto.js"));
    const { identidadDe } = await import(path.join(raiz, "dist-electron/identidad.js"));
    const { leerMaquinas } = await import(path.join(raiz, "dist-electron/maquinas-config.js"));
    const MAQUINAS = {
      pc: { version: 1, esta: "pc", maquinas: [{ id: "dell", nombre: "Dell", url: "http://192.0.2.2:4545" }] },
      dell: { version: 1, esta: "dell", maquinas: [] },
    };
    const vistas = {};
    for (const [id, cfg] of Object.entries(MAQUINAS)) {
      const a = await abrir({ HILOS_FIXTURES: "1" }, cfg);
      let servidor = null;
      try {
        await a.pantalla(400);
        ok(await a.hasta(() => document.querySelectorAll("[data-fila]").length >= 3, "filas"), `${id}: con su maquinas.json la app llega con la barra`);
        const mal = await a.en(desbordes);
        ok(mal.length === 0, `${id}: y nada se sale de la pantalla${mal.length ? `: ${mal.join(" | ")}` : ""}`);
        await a.foto(`400-maquina-${id}`);

        // La misma página que sirve la tailnet, de esta máquina: en 127.0.0.1 (la identidad la dice su archivo, la red es de mentira).
        const yo = identidadDe(leerMaquinas(path.join(a.tmp, "hilos", "maquinas.json")));
        const remoto = crearRemoto({
          dist: path.join(raiz, "dist"),
          preload: path.join(raiz, "dist-electron/preload.cjs"),
          nombres: ["127.0.0.1"],
          propias: ["127.0.0.1"],
          entra: async () => true,
          llamar: async () => null,
          consulta: () => ({ fixtures: "1", idioma: "es" }),
          identidad: () => yo,
          seFue: () => {},
          changelog: "",
        });
        servidor = await remoto.escuchar("127.0.0.1", 0);
        const base = `http://127.0.0.1:${servidor.address().port}`;
        const traer = (ruta) =>
          new Promise((resolve, reject) =>
            http
              .get(base + ruta, (res) => {
                const partes = [];
                res.on("data", (d) => partes.push(d));
                res.on("end", () => resolve({ codigo: res.statusCode, cuerpo: Buffer.concat(partes) }));
              })
              .on("error", reject),
          );
        const m = JSON.parse((await traer("/manifest.webmanifest")).cuerpo.toString());
        const ic = await traer("/icon-192.png");
        vistas[id] = { yo, manifest: m, icono: ic.cuerpo };
        ok(m.name === `Trama ${yo.nombre}` && m.theme_color === yo.fondo, `${id}: el manifest dice "${m.name}" y su color (${m.theme_color})`);
        ok(ic.codigo === 200 && ic.cuerpo.subarray(1, 4).toString() === "PNG", `${id}: el ícono es un PNG propio`);
        // La página en el navegador de la prueba: su título y su color son los de la máquina.
        await a.cdp("Page.navigate", { url: base + "/" });
        const t = await a.hasta((titulo) => document.title === titulo && document.querySelector('meta[name="theme-color"]'), "la página servida", yo.titulo);
        ok(!!t, `${id}: la pestaña dice "${yo.titulo}"`);
        const color = await a.en(() => document.querySelector('meta[name="theme-color"]')?.content);
        ok(color === yo.fondo, `${id}: y el color de la barra es ${yo.fondo} (${color})`);
        ok((await a.en(() => document.querySelector('link[rel="manifest"]')?.getAttribute("href"))) === "./manifest.webmanifest", `${id}: apunta a su manifest`);
        await a.foto(`400-pagina-${id}`);
      } finally {
        servidor?.closeAllConnections();
        servidor?.close();
        a.cerrar();
      }
    }
    ok(vistas.pc.yo.titulo !== vistas.dell.yo.titulo && vistas.pc.manifest.name !== vistas.dell.manifest.name, "los dos accesos directos se llaman distinto");
    ok(vistas.pc.yo.fondo !== vistas.dell.yo.fondo && !vistas.pc.icono.equals(vistas.dell.icono), "y tienen otro color y otro ícono");
  }
} catch (e) {
  console.log(`FALLA ${e?.stack ?? e}`);
  fallas++;
}
console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo ok");
process.exit(fallas ? 1 : 0);
