#!/usr/bin/env node
// Busca textos cortados: abre la app offscreen (HILOS_PRUEBA, sin ventana) con los datos de ejemplo, recorre los
// estados de captura (src/modo.ts) en español e inglés, con letra 15 y 17, a 1898×1058, 1366×768 y 412×915, y
// mide cada texto contra lo que lo recorta. Un texto FIJO de la interfaz (está en el diccionario) cortado es un
// error; lo que escribe la persona o viene de sus datos (títulos, rutas, nombres) puede llevar «…» y sólo se lista.
// Además, en los renglones de las filas de la barra mide lo que se pisa o se sale, dibujos y textos sólo para la vista incluidos
// («high» encima del ícono de la máquina, «56 min» cortado contra el borde): eso falla siempre.
//   npx vite build && npx tsc -p tsconfig.electron.json && node scripts/prueba-cortados.mjs
//   --estados=lider,ajustes   sólo esos estados (con sus variantes)    --idiomas=es    --letras=17
//   --parte=2/4               una de cada cuatro tareas (el CI las reparte en varias máquinas)
//   --anchos=412              --procesos=4    --detalle (lista también lo que no falla)    --json=<archivo>
//   --foto=<carpeta>          además guarda un PNG de cada combinación con un texto fijo cortado, también los pendientes
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const opcion = (n, def) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? def;
const DETALLE = process.argv.includes("--detalle");
const IDIOMAS = opcion("idiomas", "es,en").split(",");
const LETRAS = opcion("letras", "15,17").split(",").map(Number);
const TAMANOS = [
  { ancho: 1898, alto: 1058 },
  { ancho: 1366, alto: 768 },
  { ancho: 412, alto: 915, dedo: true },
].filter((t) => !opcion("anchos") || opcion("anchos").split(",").includes(String(t.ancho)));
const PROCESOS = Number(opcion("procesos", Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2)))));
const FOTO = opcion("foto");
const [PARTE, PARTES] = opcion("parte", "1/1").split("/").map(Number);
if (!(PARTE >= 1 && PARTE <= PARTES)) {
  console.error(`--parte=${opcion("parte")}: va como 2/4`);
  process.exit(2);
}

/**
 * Textos fijos que sí pueden llevar «…», cada uno con su motivo. `texto` es la clave del diccionario o el
 * selector; que la lista siga corta.
 */
const EXCEPCIONES = [
  // El mapa de bloques del contexto: el tamaño de cada bloque es el dato; el nombre entero está en su globo y en la lista de abajo.
  { texto: "cp-bq", motivo: "bloque de un mapa proporcional" },
];

/**
 * Cortes de verdad que ya se vieron y esperan que se elija cómo arreglarlos (cambia lo que se ve): se listan siempre y no hacen fallar.
 * Cada uno vale sólo para sus textos (claves del diccionario), en ese lugar, a ese ancho y hasta esos píxeles: si empeora o aparece en
 * otro lado, falla. Al arreglar uno se saca de acá (la corrida entera avisa los que ya no aparecen).
 */
const PENDIENTES = [
  { que: "el buscador de la lista, en inglés con letra grande", selector: "label.buscar > input", ancho: 412, hasta: 12, claves: ["barra.buscarHilos"] },
  { que: "el buscador de la barra al ancho mínimo, en inglés con letra grande", selector: "label.buscar > input", ancho: 1898, hasta: 20, claves: ["barra.buscarHilos"] },
  { que: "el buscador de la barra al ancho mínimo, en inglés con letra grande", selector: "label.buscar > input", ancho: 1366, hasta: 20, claves: ["barra.buscarHilos"] },
  { que: "el estado de un worker en la cabecera del teléfono", selector: "span.estado.c-trab > span.estado-t", ancho: 412, hasta: 14, claves: ["privado.estado.trabajando"] },
  { que: "el pie de un paso del worker con el panel de contexto abierto", selector: "footer.wk-pie > span", ancho: 1366, hasta: 13, claves: ["medidor"] },
  { que: "el cupo más apretado en el pie de la lista, con un chat privado abierto", selector: "button.uso-mini > span.uso-peor", ancho: 412, hasta: 14, claves: ["medidor"] },
];

/** Lo que se rehace aparte: se lista, no hace fallar. */
const AJENOS = ".mision, [class*='mision-'], [class^='mis-'], [class*=' mis-']";

// ---------------------------------------------------------------- los estados

const modo = readFileSync(path.join(raiz, "src/modo.ts"), "utf8");
const CAPTURAS = [...modo.slice(modo.indexOf("const CAPTURAS = ["), modo.indexOf("] as const;")).matchAll(/^\s*"([a-z0-9-]+)",/gm)].map((m) => m[1]);
/** Las variantes que cambian qué textos hay a la vista (ver `variante` en src/modo.ts y scripts/captura.sh). */
const VARIANTES = {
  normal: ["cupos-todo", "cupos-google", "cupos-sin-cupo", "cupos-todo-angosta", "lista"],
  uso: ["cupos-fable", "cupos-regalo"],
  modelo: ["sin-cupo"],
  esfuerzo: ["rechazo"],
  ajustes: [
    "cuentas", "celular", "prendiendo", "editando", "editando-mal", "novedades", "error", "salud", "trama-instalando",
    "mdl", "mdl-agregar", "mdl-lider", "mdl-bajando", "mdl-sinollama", "mdl-apagado", "mdl-sugeridos", "mdl-servidores",
    "mdl-prender", "mdl-guias", "mdl-win", "mdl-tope", "mdl-compactar", "mdl-wk", "mdl-wk-todo", "mdl-wk-sin",
    "mdl-wk-aa", "mdl-wk-sin-planes", "sinmdl", "oc-sin", "oc-sin-login", "oc-go", "mcp", "mcp-vacio", "plugins",
    "plugins-vacio", "descubrir", "descubrir-vacio", "descubrir-falla", "tienda-detalle", "tienda-categoria", "nim",
    "nim-falla", "cupos-nim", "cupos-planes", "cupos-cuentas", "cupos-tres", "dsh", "dsh-sin", "dsh-falla",
  ],
  estadisticas: ["error"],
  "lider-trabajando": ["pendiente", "pendiente-modelo", "fondo"],
  "lider-avisos": ["seguir-con", "seguir-con-todos", "seguir-con-nadie"],
  "lider-plan": ["revisar"],
  "lider-preguntas": ["contestada", "terminada"],
  recorrido: ["respuesta", "destino", "al-dia"],
  "lider-cola": ["uno", "largo", "fallo", "camino", "aviso", "muchos"],
  "lider-comandos": ["agy"],
  "lider-mcp": ["mcp-vacio"],
  "lider-dictado": ["grabando", "transcribiendo", "error", "inseguro"],
  "local-ctx": ["error", "vram"],
  "lider-cierre": ["cerrando", "cerrada", "apagado"],
  "lider-puntos": ["abierto", "confirmar"],
  "lider-cambio-motor": ["menu", "confirmar"],
  "lider-nuevo-carpeta": ["buscar", "buscar-nada"],
  "lider-relevo": ["compactando", "error", "vencido", "hecho"],
  "lider-tablero-dejado": ["respondida", "cerrada", "muchas"],
  "lider-sistema": ["ocho"],
  "lider-muerto": ["no"],
  compactando: ["lider"],
  leyendo: ["lider"],
  "avisos-muerte": ["varias"],
  "worker-vista": ["falla", "decision", "falta-info"],
  "worker-vista-hilo": ["trabado", "termino", "fallo"],
  "subagente-vista": ["terminado"],
  privado: ["bloqueado", "crear", "permiso", "plan", "preguntas", "consulta", "consulta-hecha", "herramientas", "sin-internet"],
  "tablero-nuevo": ["parados", "mandadas", "todo"],
  "tablero-nuevo-avisar": ["elegir", "sin"],
  "tablero-nuevo-repasar": ["tiradas", "vacio", "deshacer"],
  "tablero-lecciones": ["editor"],
  "borrar-proyecto": ["vivos", "papelera"],
  historial: ["borrar"],
  reporte: ["reporte-falla"],
  "contexto-panel": ["lleno"],
  "contexto-panel-previa": ["sin-base"],
  "contexto-panel-skills": ["buscar"],
  "contexto-auditoria": ["angosto"],
  "contexto-prefacio-codex": ["angosto"],
  "acople-tablero": ["vacio"],
  mision: ["vacio", "contexto"],
  bienvenida: ["idioma", "proveedores", "automatico", "excluir", "max", "compactacion", "maquinas", "celular"],
};
/** Las categorías de Ajustes van en el hash de la página (src/paneles/ajustes-nav.ts). */
const AJUSTES = ["cuentas", "modelos", "cupos", "locales", "opencode", "dsh", "conectores", "celular", "actualizaciones", "proyectos", "privado", "general", "guia"];
const soloEstados = opcion("estados")?.split(",");
const ESTADOS = CAPTURAS.flatMap((c) => [
  { captura: c },
  ...(VARIANTES[c] ?? []).map((v) => ({ captura: c, variante: v })),
  ...(c === "ajustes" ? AJUSTES.map((h) => ({ captura: c, hash: `ajustes/${h}` })) : []),
]).filter((e) => !soloEstados || soloEstados.includes(e.captura));
// El chat abierto, con la columna angosta: es la fila que más datos lleva (estado, modelo, esfuerzo, máquina y tiempo).
for (const zona of [290, 330]) {
  if (!soloEstados || soloEstados.includes("calientes")) ESTADOS.push({ captura: "calientes", variante: "dosmaq", elegir: "s-act-q1", zona });
}
const nombre = (e) => e.captura + (e.variante ? `[${e.variante}]` : "") + (e.hash ? `#${e.hash.split("/")[1]}` : "") + (e.zona ? `@${e.zona}px` : "");

// ---------------------------------------------------------------- qué es un texto fijo

const normal = (s) => s.replace(/\s+/g, " ").trim().toLowerCase();
const exactos = new Map();
const escenas = new Map();
const moldes = [];
for (const i of ["es", "en"]) {
  const d = (await import(pathToFileURL(path.join(raiz, `src/i18n/${i}.ts`)).href))[i];
  for (const [clave, valor] of Object.entries(d)) {
    // Los dibujos de «Qué cambió» copian textos de la interfaz y datos de ejemplo: valen sólo en esa pantalla.
    const mapa = clave.startsWith("qc.e.") ? escenas : exactos;
    for (const parte of [valor, ...valor.split("\n")]) {
      const v = normal(parte);
      if (!v) continue;
      if (!v.includes("{")) mapa.set(v, clave);
      else {
        const letras = v.replace(/\{\w+\}/g, "").replace(/[^\p{L}]/gu, "").length;
        if (letras < 4) continue;
        const re = v.split(/\{\w+\}/).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.+?)");
        moldes.push({ clave, re: new RegExp(`^${re}$`), letras });
      }
    }
  }
}
/** La clave del diccionario que dice `texto`, o null. Con variables, lo fijo tiene que ser una buena parte del texto. */
function claveDe(texto) {
  const v = normal(texto);
  if (!v) return null;
  if (exactos.has(v)) return exactos.get(v);
  const m = moldes.find((m) => m.re.test(v) && m.letras >= v.replace(/[^\p{L}]/gu, "").length * 0.4);
  return m?.clave ?? null;
}
/** Los medidores (contadores, duraciones, fechas cortas) también son de la interfaz: «14», «1 m 30 s», «16/12». */
const MEDIDOR = /^(?=.*\d)[\d\s.,:/%+-]+(?:(?:ms|m|s|h|d|k|min|MB|GB|px)(?![\p{L}])[\d\s.,:/%+-]*)*$/u;
const claveDeHallazgo = (h, captura) => {
  if (captura === "que-cambio") {
    const k = h.textos.map((t) => escenas.get(normal(t))).find(Boolean);
    if (k) return k;
  }
  for (const t of h.textos) {
    if (MEDIDOR.test(t)) return "medidor";
    // Un texto armado con partes («a · b», «Corrió 3 comandos, leyó un archivo»): con « · » alcanza una; con comas, todas.
    const comas = t.split(", ");
    const k = claveDe(t) ?? t.split(" · ").map(claveDe).find(Boolean) ?? (comas.length > 1 && comas.every(claveDe) ? claveDe(comas[0]) : null);
    if (k) return k;
  }
  return null;
};

// ---------------------------------------------------------------- la medición (corre en la página)

function medir(ajenos) {
  const salida = [];
  const rango = document.createRange();
  const selector = (el) => {
    const uno = (e) => e.tagName.toLowerCase() + [...e.classList].slice(0, 3).map((c) => `.${c}`).join("");
    const partes = [];
    for (let e = el; e && e !== document.body && partes.length < 3; e = e.parentElement) partes.unshift(uno(e));
    return partes.join(" > ");
  };
  const entero = (el) => !!el.closest("[title], [data-tip], [aria-label], [aria-describedby]");
  const anotar = (el, textos, falta, tipo) =>
    salida.push({
      selector: selector(el),
      textos: textos.map((t) => t.replace(/\s+/g, " ").trim().slice(0, 300)).filter(Boolean),
      falta: Math.ceil(falta),
      tipo,
      legible: entero(el),
      ajeno: !!el.closest(ajenos),
      // El título de un chat o de un worker lo escribe la persona, aunque el del ejemplo coincida con un texto del diccionario.
      titulo: !!el.closest("[data-titulo]"),
    });

  for (const el of document.body.querySelectorAll("*")) {
    if (el.closest("svg, script, style, .xterm, [aria-hidden='true']")) continue;
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;

    // El texto de ejemplo de un campo vacío: no tiene nodos, se mide aparte.
    if ((el.tagName === "INPUT" || el.tagName === "TEXTAREA") && el.placeholder && !el.value && el.clientWidth > 4) {
      const cs = getComputedStyle(el);
      const molde = document.createElement("div");
      const interior = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      molde.style.cssText = `position:absolute;visibility:hidden;font:${cs.font};letter-spacing:${cs.letterSpacing};line-height:${cs.lineHeight};` +
        (el.tagName === "INPUT" ? "white-space:pre;width:max-content" : `white-space:pre-wrap;overflow-wrap:break-word;width:${interior}px`);
      molde.textContent = el.placeholder;
      document.body.append(molde);
      const falta = el.tagName === "INPUT"
        ? molde.getBoundingClientRect().width - interior
        : molde.getBoundingClientRect().height - (el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom));
      molde.remove();
      if (falta > (el.tagName === "INPUT" ? 1 : parseFloat(cs.fontSize) * 0.5)) anotar(el, [el.placeholder], falta, "placeholder");
      continue;
    }

    const nodos = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    if (!nodos.length) continue;
    let u = null;
    let renglon = 0;
    for (const n of nodos) {
      rango.selectNodeContents(n);
      for (const r of rango.getClientRects()) {
        if (r.width < 0.5) continue;
        renglon = Math.max(renglon, r.height);
        u = u
          ? { l: Math.min(u.l, r.left), t: Math.min(u.t, r.top), r: Math.max(u.r, r.right), b: Math.max(u.b, r.bottom) }
          : { l: r.left, t: r.top, r: r.right, b: r.bottom };
      }
    }
    if (!u) continue;
    // Un renglón apretado (line-height 1) deja asomar unos píxeles del alto de la fuente sin cortar ninguna letra.
    const margenY = Math.max(2, renglon * 0.25);
    const textos = [...nodos.map((n) => n.textContent), el.textContent];
    // Una palabra partida al medio («OpenCod/e») también se lee cortada.
    buscar: for (const n of nodos) {
      for (const m of n.textContent.matchAll(/\p{L}{4,24}/gu)) {
        rango.setStart(n, m.index);
        rango.setEnd(n, m.index + m[0].length);
        const tops = [...rango.getClientRects()].filter((r) => r.width > 0.5).map((r) => r.top);
        if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > renglon * 0.5 && !/[\/\\_.@:~]/.test(n.textContent)) {
          anotar(el, textos, 0, "palabra partida");
          break buscar;
        }
      }
    }
    let libreX = false; // hay un scroll horizontal en el medio: de ahí para afuera no se corta en x
    let libreY = false;
    let caja = false; // ya se miró la primera caja visible que lo contiene
    let suelto = null; // position del último salido del flujo: los overflow de en medio no lo recortan
    let flota = false; // puesto aparte (absolute/fixed): asomar de la caja de su padre es a propósito
    let cortado = false;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (suelto) {
        const contiene = cs.transform !== "none" || cs.filter !== "none" || (suelto === "absolute" && cs.position !== "static");
        if (!contiene) continue;
        suelto = null;
      }
      const b = e.getBoundingClientRect();
      // Un elemento de 1 px es texto sólo para el lector de pantalla.
      if (b.width <= 2 && cs.overflowX !== "visible") { cortado = true; break; }
      if (cs.display !== "inline" && cs.display !== "contents") {
        const l = b.left + parseFloat(cs.borderLeftWidth);
        const r = b.right - parseFloat(cs.borderRightWidth);
        const t = b.top + parseFloat(cs.borderTopWidth);
        const d = b.bottom - parseFloat(cs.borderBottomWidth);
        // Del todo afuera: plegado o fuera de escena a propósito.
        const afuera = (cs.overflowX !== "visible" && (u.l >= r - 1 || u.r <= l + 1)) || (cs.overflowY !== "visible" && (u.t >= d - 1 || u.b <= t + 1));
        if (afuera) { cortado = true; break; }
        const recortaX = !libreX && (cs.overflowX === "hidden" || cs.overflowX === "clip");
        const recortaY = !libreY && (cs.overflowY === "hidden" || cs.overflowY === "clip");
        const faltaX = recortaX ? Math.max(u.r - r, l - u.l) : 0;
        const faltaY = recortaY ? Math.max(u.b - d, t - u.t) : 0;
        if (faltaX > 1 || faltaY > margenY) {
          anotar(el, textos, faltaX > 1 ? faltaX : faltaY, cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none" ? "puntos" : "recortado");
          cortado = true;
          break;
        }
        const visible = parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderBottomWidth) > 0 || !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(cs.backgroundColor) || e.tagName === "BUTTON";
        if (!caja && !flota && visible && e !== document.body) {
          caja = true;
          const sx = !libreX && cs.overflowX === "visible" ? Math.max(u.r - b.right, b.left - u.l) : 0;
          const sy = !libreY && cs.overflowY === "visible" ? Math.max(u.b - b.bottom, b.top - u.t) : 0;
          if (sx > 1 || sy > margenY) anotar(el, textos, sx > 1 ? sx : sy, "se sale de su caja");
        }
        if (cs.overflowX === "auto" || cs.overflowX === "scroll") { libreX = true; u = { ...u, l: Math.max(u.l, l), r: Math.min(u.r, r) }; }
        if (cs.overflowY === "auto" || cs.overflowY === "scroll") { libreY = true; u = { ...u, t: Math.max(u.t, t), b: Math.min(u.b, d) }; }
      }
      if (cs.position === "absolute" || cs.position === "fixed") {
        suelto = cs.position;
        flota = true;
      }
    }
    if (!cortado && !libreX) {
      const falta = Math.max(u.r - innerWidth, -u.l);
      if (falta > 1 && u.l < innerWidth && u.r > 0) anotar(el, textos, falta, "se sale de la ventana");
    }
  }
  return salida;
}

/**
 * Los renglones de las filas de la barra: nada encima de otra cosa ni fuera de su fila. Mira lo que se dibuja (textos y dibujos),
 * también lo que es sólo para la vista (`aria-hidden`), que `medir` saltea. Lo que lleva «…» está bien.
 */
function medirFilas() {
  const salida = [];
  const rango = document.createRange();
  // El logo de la izquierda lleva su dibujito encima a propósito.
  const ADORNO = ".lch, .corona, .llamado, .pt-prensa, .g-punto";
  const nombreDe = (e) => e.tagName.toLowerCase() + [...e.classList].slice(0, 2).map((c) => `.${c}`).join("");
  for (const renglon of document.querySelectorAll(".cal-r1, .cal-r2, .fila.lider, .fila.wbtn")) {
    if (!renglon.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const fila = renglon.closest("button") ?? renglon;
    const marco = fila.getBoundingClientRect();
    const piezas = [];
    const sumar = (duenio, r, dicho) => {
      let { left: l, right: d, top: t, bottom: b } = r;
      let cortada = 0;
      for (let e = duenio; e && e !== fila; e = e.parentElement) {
        const cs = getComputedStyle(e);
        const c = e.getBoundingClientRect();
        if (cs.overflowX === "visible") continue;
        if (c.width <= 2 && cs.position === "absolute") return; // sólo para el lector de pantalla
        if (cs.textOverflow !== "ellipsis") cortada = Math.max(cortada, d - c.right, c.left - l);
        l = Math.max(l, c.left);
        d = Math.min(d, c.right);
      }
      if (d - l < 0.5 || b - t < 0.5) return;
      const falta = Math.max(cortada, d - marco.right + 1, marco.left + 1 - l);
      if (falta > 1.5) salida.push({ fila: true, selector: `${nombreDe(renglon)} > ${nombreDe(duenio)}`, textos: [dicho], falta: Math.ceil(falta), tipo: "se corta" });
      piezas.push({ duenio, l, d, t, b, dicho });
    };
    for (const el of [renglon, ...renglon.querySelectorAll("*")]) {
      if (el.closest(ADORNO) || (el.closest("svg") && el.tagName !== "svg")) continue;
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      if (el.tagName === "svg") sumar(el, el.getBoundingClientRect(), `dibujo ${[...el.classList].pop() ?? ""}`);
      for (const n of el.childNodes) {
        if (n.nodeType !== 3 || !n.textContent.trim()) continue;
        rango.selectNodeContents(n);
        for (const r of rango.getClientRects()) sumar(el, r, n.textContent.trim().slice(0, 60));
      }
    }
    for (let i = 0; i < piezas.length; i++) {
      for (let j = i + 1; j < piezas.length; j++) {
        const a = piezas[i];
        const z = piezas[j];
        if (a.duenio === z.duenio || a.duenio.contains(z.duenio) || z.duenio.contains(a.duenio)) continue;
        const x = Math.min(a.d, z.d) - Math.max(a.l, z.l);
        const y = Math.min(a.b, z.b) - Math.max(a.t, z.t);
        if (x > 1 && y > 2) salida.push({ fila: true, selector: `${nombreDe(renglon)} > ${nombreDe(a.duenio)}`, textos: [`${a.dicho} / ${z.dicho}`], falta: Math.ceil(x), tipo: "se pisa" });
      }
    }
  }
  return salida;
}

/** Espera a que la página quede quieta: sin cambios en el DOM un rato y con las fuentes puestas. */
function quieta(minimo, calma, tope) {
  return new Promise((listo) => {
    const t0 = performance.now();
    let ultimo = t0;
    const o = new MutationObserver(() => (ultimo = performance.now()));
    o.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    const mirar = () => {
      const ya = performance.now();
      if (ya - t0 > tope || (ya - t0 > minimo && ya - ultimo > calma)) {
        o.disconnect();
        document.fonts.ready.then(() => listo(!!document.querySelector("#root > *, body > div")));
      } else setTimeout(mirar, 50);
    };
    mirar();
  });
}

// ---------------------------------------------------------------- la app

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = mkdtempSync(path.join(os.tmpdir(), "trama-cortados-"));
const apps = [];
process.on("exit", () => apps.forEach((a) => a.kill()));

async function abrir(n) {
  const casa = path.join(tmp, `casa${n}`);
  mkdirSync(casa);
  const puerto = 9300 + n * 40 + Math.floor(Math.random() * 40);
  // Nunca con lo de la persona: HOME, XDG, estado y perfil temporales, sin ventana (headless).
  const env = {
    ...process.env,
    HOME: casa,
    XDG_CONFIG_HOME: path.join(casa, ".config"),
    XDG_DATA_HOME: path.join(casa, ".local/share"),
    XDG_CACHE_HOME: path.join(casa, ".cache"),
    XDG_STATE_HOME: path.join(casa, ".local/state"),
    HILOS_PRUEBA: "1800",
    HILOS_FIXTURES: "1",
    HILOS_TAM: "1366 768",
    HILOS_STATE: path.join(casa, "hilos"),
    PA_STATE: path.join(casa, "pa"),
    HILOS_PRUEBA_PERFIL: path.join(casa, "perfil"),
    HILOS_AISLAR_LOG: path.join(casa, "aislar.log"),
    HILOS_AISLAR_PERMITE: path.resolve(raiz, "../motor"),
    HILOS_AGY: "/nonexistent/agy",
  };
  delete env.CLAUDE_CONFIG_DIR;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], { env, stdio: "ignore" });
  apps.push(app);
  let url = null;
  for (let i = 0; i < 200 && !url; i++) {
    try {
      url = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) throw new Error("la app no abrió el puerto de CDP");
  const ws = new WebSocket(url);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pend = new Map();
  let alCargar = null;
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Page.loadEventFired") alCargar?.();
    pend.get(m.id)?.(m);
    pend.delete(m.id);
  });
  const cdp = (method, params = {}) =>
    new Promise((r, mal) => {
      const n = ++id;
      const tope = setTimeout(() => mal(new Error(`${method}: sin respuesta`)), 20_000);
      pend.set(n, (m) => (clearTimeout(tope), r(m)));
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const navegar = async (destino) => {
    const cargada = new Promise((r) => (alCargar = r));
    await cdp("Page.navigate", { url: destino });
    await Promise.race([cargada, espera(8000)]);
  };
  await cdp("Page.enable");
  return { cdp, en, navegar };
}

const vistos = new Map();
const rotos = [];
let medidas = 0;

async function recorrer(pagina, estado, idioma) {
  const base = pathToFileURL(path.join(raiz, "dist/index.html")).href;
  const q = new URLSearchParams({ fixtures: "1", captura: estado.captura, idioma, letra: String(LETRAS[0]), ...(estado.variante ? { variante: estado.variante } : {}) });
  // El celular se decide al montar: se carga de nuevo; entre los anchos de escritorio alcanza con redimensionar.
  for (const dedo of [false, true]) {
    const tamanos = TAMANOS.filter((t) => !!t.dedo === dedo);
    if (!tamanos.length) continue;
    const medidasDe = (t) => pagina.cdp("Emulation.setDeviceMetricsOverride", { width: t.ancho, height: t.alto, deviceScaleFactor: 1, mobile: false });
    await medidasDe(tamanos[0]);
    await pagina.cdp("Emulation.setTouchEmulationEnabled", dedo ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await pagina.navegar("about:blank");
    await pagina.navegar(`${base}?${q}${estado.hash ? `#${estado.hash}` : ""}`);
    // Lo que está fuera de la vista en una conversación (`content-visibility: auto`) no tiene medidas de verdad: se arma todo.
    await pagina.en(() => {
      const e = document.createElement("style");
      e.textContent = "*, *::before, *::after { content-visibility: visible !important; }";
      document.head.append(e);
    });
    if (!(await pagina.en(quieta, 700, 250, 4000))) throw new Error("la página no pintó");
    // Abrir un chat y angostar la columna es cosa de la computadora.
    if (estado.elegir && dedo) continue;
    if (estado.elegir) {
      await pagina.en((id) => document.querySelector(`[data-lider="${id}"]`).click(), estado.elegir);
      await pagina.en(quieta, 400, 250, 3000);
      await pagina.en((ancho) => {
        const e = document.createElement("style");
        e.textContent = `.acople-zona { width: ${ancho}px !important; }`;
        document.head.append(e);
      }, estado.zona);
    }
    for (const tam of tamanos) {
      await medidasDe(tam);
      for (const letra of LETRAS) {
        await pagina.en((l) => document.documentElement.style.setProperty("--letra", String(l)), letra);
        await pagina.en(quieta, 250, 150, 1500);
        const hallazgos = [...(await pagina.en(medir, AJENOS)), ...(await pagina.en(medirFilas))];
        medidas++;
        let cortes = 0;
        for (const h of hallazgos) {
          const clave = h.fila ? "fila de la barra" : h.titulo ? null : claveDeHallazgo(h, estado.captura);
          const excepcion = EXCEPCIONES.find((x) => x.texto === clave || h.selector.includes(x.texto));
          const pendiente = PENDIENTES.find((x) => x.ancho === tam.ancho && x.claves.includes(clave) && h.selector.includes(x.selector) && h.falta <= x.hasta);
          if (pendiente) pendiente.visto = true;
          const clase = h.fila ? "fijo" : h.ajeno ? "ajeno" : excepcion ? "excepcion" : pendiente ? "pendiente" : clave ? "fijo" : "dato";
          if (clase === "fijo" || clase === "pendiente") cortes++;
          const k = `${clase}|${idioma}|${h.selector}|${h.textos[0]}`;
          const donde = `${nombre(estado)} ${tam.ancho} letra ${letra}`;
          const ya = vistos.get(k);
          if (!ya) vistos.set(k, { ...h, clase, clave, idioma, donde, veces: 1 });
          else {
            ya.veces++;
            if (h.falta > ya.falta) Object.assign(ya, { falta: h.falta, donde });
          }
        }
        if (FOTO && cortes) {
          mkdirSync(FOTO, { recursive: true });
          const png = await pagina.cdp("Page.captureScreenshot", {});
          writeFileSync(path.join(FOTO, `${nombre(estado).replace(/[^\w-]+/g, "_")}-${tam.ancho}-${letra}-${idioma}.png`), Buffer.from(png.result.data, "base64"));
        }
      }
    }
  }
}

const cola = IDIOMAS.flatMap((idioma) => ESTADOS.map((estado) => ({ estado, idioma }))).filter((_, i) => i % PARTES === PARTE - 1);
const total = cola.length;
console.log(`${ESTADOS.length} estados × ${IDIOMAS.length} idiomas × ${LETRAS.length} letras × ${TAMANOS.length} anchos${PARTES > 1 ? `, parte ${PARTE} de ${PARTES}` : ""}, ${PROCESOS} procesos`);
await Promise.all(
  Array.from({ length: Math.min(PROCESOS, total) }, async (_, n) => {
    let pagina = await abrir(n);
    for (let t = cola.shift(); t; t = cola.shift()) {
      try {
        await recorrer(pagina, t.estado, t.idioma);
      } catch (e) {
        if (t.reintento) rotos.push(`${nombre(t.estado)} ${t.idioma}: ${e.message.split("\n")[0]}`);
        else cola.push({ ...t, reintento: true });
        pagina = await abrir(PROCESOS + apps.length);
      }
    }
  }),
);
apps.forEach((a) => a.kill());

// ---------------------------------------------------------------- el informe

const todos = [...vistos.values()];
const de = (clase) => todos.filter((h) => h.clase === clase).sort((a, b) => a.selector.localeCompare(b.selector) || b.falta - a.falta);
const linea = (h) => `  ${h.donde} ${h.idioma} | ${h.selector} | «${h.textos[0]?.slice(0, 90)}» | ${h.tipo}, faltan ${h.falta} px${h.clave ? ` | ${h.clave}` : ""}${h.veces > 1 ? ` | ×${h.veces}` : ""}`;
if (opcion("json")) writeFileSync(opcion("json"), JSON.stringify(todos, null, 1));
const fijos = de("fijo");
const datos = de("dato");
const sinLectura = datos.filter((h) => !h.legible);
console.log(`${medidas} medidas`);
if (rotos.length) console.log(`\nNO SE PUDIERON MEDIR (${rotos.length}):\n  ${rotos.join("\n  ")}`);
if (de("ajeno").length) console.log(`\nEn «Misión» (se rehace aparte, no falla): ${de("ajeno").length}\n${de("ajeno").map(linea).join("\n")}`);
if (de("excepcion").length) console.log(`\nExcepciones: ${de("excepcion").length}`);
const pendientes = de("pendiente");
if (pendientes.length) console.log(`\nCortes conocidos que esperan una decisión (no fallan): ${pendientes.length}\n${pendientes.map(linea).join("\n")}`);
const entera = PARTES === 1 && !["estados", "idiomas", "letras", "anchos"].some((o) => opcion(o));
const arreglados = entera ? PENDIENTES.filter((x) => !x.visto) : [];
if (arreglados.length) console.log(`\nYa no aparecen, sacalos de PENDIENTES: ${arreglados.map((x) => x.que).join("; ")}`);
console.log(`\nDatos cortados (nombres, rutas, pedidos): ${datos.length}; sin forma de leerlos enteros: ${sinLectura.length}`);
if (DETALLE) console.log(datos.map((h) => `${linea(h)}${h.legible ? "" : " | SIN TÍTULO"}`).join("\n"));
console.log(`\nTextos fijos cortados, o filas con algo pisado: ${fijos.length}`);
if (fijos.length) console.log(fijos.map(linea).join("\n"));
process.exit(fijos.length || rotos.length ? 1 : 0);
