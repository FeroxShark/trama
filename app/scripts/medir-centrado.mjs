#!/usr/bin/env node
// Mide lo descentrado en toda la interfaz: abre cada estado de `Captura` (src/modo.ts) con scripts/captura.sh (offscreen, con
// fixtures), a ancho de escritorio y de celular, y compara la caja del ícono o del texto contra la de lo que lo contiene.
// Se da por descentrado lo que se corre más de TOL px (la distancia entre los dos centros). Requiere el build (`npm run build`).
//
//   node scripts/medir-centrado.mjs                    todos los estados, a los dos anchos
//   node scripts/medir-centrado.mjs lider normal@celu  sólo esos
//   … --json <archivo>   deja el detalle; --app <carpeta> mide otro build; --fotos <carpeta> guarda las capturas; --hilos <n>
//
// Qué mira (`tipo`):
//   caja-v   el contenido de un botón, pastilla o etiqueta contra su caja, de arriba a abajo
//   caja-h   lo mismo de costado, sólo donde el contenido va centrado (ícono solo, número, texto en una pastilla)
//   encima   lo que va arriba de un anillo o de otro dibujo (el número de un anillo), en los dos ejes
//   ícono    el ícono contra el renglón de texto que tiene al lado
//   texto    dos textos del mismo renglón: comparten el centro o la línea de base
//   número   el margen de una lista numerada contra lo que ocupa su número más largo
//   fila     los controles de una misma fila entre sí
//   alto     filas hermanas de una lista, con la misma forma, que miden distinto
//
// Sale 1 si queda algo que no esté en EXPLICADOS (con su motivo).
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** Cuánto puede correrse un centro del otro, en px CSS. */
const TOL = 1;

/** Lo que queda corrido a propósito: `sel` es una expresión sobre «contenedor » contenido». */
const EXPLICADOS = [
  { sel: /cp-mapa (>|») (button|div)\.cp-bq/, porque: "mapa de áreas: el nombre va abajo a la izquierda de su bloque y cada bloque mide lo que pesa" },
  { sel: /df-f > span\.df-/, porque: "margen de un diff: el número va a la derecha y con el primer renglón de una línea cortada" },
  { sel: /bandeja-proy/, tipo: "caja-v", porque: "la cuenta de avisos va montada en el borde de arriba del logo" },
  { sel: /button\.wk-it/, tipo: "caja-v", porque: "deja 4 px abajo para la barra de tiempo del paso" },
  { sel: /div\.mc-prov/, porque: "título de grupo: más cerca de su lista que de la de arriba" },
  { sel: /lp-abrir|lp-chat|cal-wbtn/, tipo: "caja-v", porque: "dos renglones de distinto tamaño: el aire es igual, el interlineado de cada uno no (1,2 px)" },
  { sel: /cp-w-btn/, tipo: "texto", porque: "dos columnas de dos pisos (nombre y estado, cifra y barra), cada una al medio de la fila" },
  { sel: /div\.wk-portada/, tipo: "texto", porque: "son dos columnas: el reloj y el título comparten el medio; el segundo renglón de cada una sigue el suyo" },
  { sel: /div\.cel-estado »/, tipo: "ícono", porque: "el ícono va al medio de la tarjeta; arriba hay una pastilla, más alta que su letra" },
  { sel: /cu-tarjetas » div|tarjetas-img » div/, tipo: "alto", porque: "sólo a veces, con la foto sacada a mitad de una carga (un cupo o una miniatura que todavía no llegó)" },
  { sel: /footer\.pie/, tipo: "fila", porque: "el botón de Privado lleva un renglón más («te espera»); los íconos quedan a la misma altura" },
  { sel: /span\.dw/, tipo: "ícono", porque: "con el motivo de la cola (tercer renglón) el ícono sigue flanqueando los dos primeros" },
  { sel: /ms-resumen » section|cal-wlista » li|div\.conv » div\.sis|ol » li\.wk-li/, tipo: "alto", porque: "filas con más contenido (otro renglón, una barra, el nudo de un pensamiento)" },
];

const ANCHOS = {
  escritorio: { TAM: "1440 900", ESCALA: "1" },
  celu: { CELU: "390x844" },
};
/** Variantes que muestran piezas que el estado solo no tiene. */
const VARIANTES = [
  ["mision", "real"], ["normal", "real"], ["proyectos", "real"], ["lider-cola", "real"], ["mision", "contexto"],
  ["lider-listas", "numeros"], ["lider-dictado", "grabando"], ["lider-dictado", "error"], ["ajustes", "celular"], ["ajustes", "mdl-curva"],
  ["ajustes", "descubrir"], ["ajustes", "cuentas"], ["ajustes", "editando"], ["uso", "cupos-fable"], ["normal", "cupos-todo"],
  ["normal", "cupos-sin-cupo"], ["modelo", "sin-cupo"], ["atencion", "resuelto"], ["worker-vista", "falla"], ["worker-vista", "decision"],
  ["worker-vista-hilo", "termino"], ["worker-vista-hilo", "fallo"], ["acople-app-tira", "abierta"], ["lider-cola", "muchos"], ["lider-cola", "fallo"],
  ["privado", "bloqueado"], ["privado", "trabajando"], ["privado", "permiso"], ["lider-puntos", "abierto"], ["novedades", "abierto"],
  ["historial", "borrar"], ["subagente-vista", "terminado"], ["contexto-panel", "lleno"], ["lider-tablero-dejado", "muchas"],
];

// --- Lo que corre adentro de la página ---

function medidor(TOL) {
  const out = [];
  const nombre = (e) => {
    const c = typeof e.className === "string" ? e.className : e.getAttribute("class") || "";
    const cs = c.split(/\s+/).filter((x) => x && !/^(lucide|text-|flex|items|gap-|px-|py-|size-|w-|h-)/.test(x)).slice(0, 3);
    return e.tagName.toLowerCase() + cs.map((x) => "." + x).join("");
  };
  const donde = (e) => (e.parentElement && e.parentElement !== document.body ? nombre(e.parentElement) + " > " : "") + nombre(e);
  const visible = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
  const rango = document.createRange();
  /** Los renglones de un nodo de texto (cajas que se ven). */
  const renglones = (n) => {
    rango.selectNodeContents(n);
    return [...rango.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
  };
  const une = (rs) => {
    const l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top)), r = Math.max(...rs.map((r) => r.right)), b = Math.max(...rs.map((r) => r.bottom));
    return { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t };
  };
  const cx = (r) => (r.left + r.right) / 2;
  const cy = (r) => (r.top + r.bottom) / 2;
  const lienzo = document.createElement("canvas").getContext("2d");
  /** La línea de base de un renglón de texto: su caja arranca en lo más alto de la letra. */
  const base = (p) => {
    const s = getComputedStyle(p.e);
    lienzo.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const m = lienzo.measureText("0");
    return p.r.top + (p.r.height * m.fontBoundingBoxAscent) / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent);
  };
  const DIBUJO = new Set(["svg", "IMG", "CANVAS"]);
  /** Lo que se ve adentro de `e` en su flujo: dibujos y textos. Lo que flota (una cuenta en la esquina) no cuenta. */
  const piezas = (e, lista = []) => {
    for (const n of e.childNodes) {
      if (n.nodeType === 3) {
        if (n.data.trim()) for (const r of renglones(n)) lista.push({ k: "t", r, e });
      } else if (n.nodeType === 1) {
        if (!visible(n)) continue;
        const s = getComputedStyle(n);
        if (s.position === "absolute" || s.position === "fixed" || s.clipPath !== "none") continue;
        const r = n.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) continue;
        if (DIBUJO.has(n.tagName)) lista.push({ k: "d", r, e: n });
        else if (n.tagName === "INPUT" || n.tagName === "TEXTAREA" || n.tagName === "SELECT") lista.push({ k: "x", r, e: n });
        else {
          const antes = lista.length;
          piezas(n, lista);
          if (lista.length === antes && s.display !== "contents") lista.push({ k: "x", r, e: n });
        }
      }
    }
    return lista;
  };
  const seudo = (e) => ["::before", "::after"].some((p) => {
    const s = getComputedStyle(e, p);
    return s.content !== "none" && s.content !== "normal" && s.position !== "absolute" && s.display !== "none";
  });
  const alfa = (c) => (c === "transparent" ? 0 : Number(/[,/]\s*([\d.]+)\)$/.exec(c.startsWith("rgb(") ? "" : c)?.[1] ?? 1));
  const conCaja = (s) => alfa(s.backgroundColor) > 0.01 || (parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderBottomWidth) > 0 && alfa(s.borderTopColor) > 0.01);
  const control = (e) => e.matches("button, [role=button], [role=tab], [role=switch], [role=option], [role=radio], [role=menuitem], summary, a[class]");
  const anota = (tipo, e, que, dx, dy, texto) => out.push({ tipo, sel: `${donde(e)} » ${que}`, dx: Math.round(dx * 100) / 100, dy: Math.round(dy * 100) / 100, texto: (texto || "").trim().replace(/\s+/g, " ").slice(0, 40) });
  const queEs = (p) => (p.k === "t" ? "texto" : nombre(p.e));

  for (const e of document.body.querySelectorAll("*")) {
    if (!visible(e) || e.closest("svg") !== null && e.tagName !== "svg") continue;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const s = getComputedStyle(e);

    if (e.tagName === "svg") {
      // Lo que va encima de un anillo: el texto o el dibujo que cae entero adentro.
      if (r.width < 18 || Math.abs(r.width - r.height) > 1 || !e.parentElement) continue;
      const vecinos = [];
      for (const h of e.parentElement.children) {
        if (h === e || !visible(h)) continue;
        if (DIBUJO.has(h.tagName)) vecinos.push({ k: "d", r: h.getBoundingClientRect(), e: h });
        else vecinos.push(...piezas(h));
      }
      const adentro = vecinos.filter((p) => p.r.left >= r.left - 1 && p.r.right <= r.right + 1 && p.r.top >= r.top - 1 && p.r.bottom <= r.bottom + 1);
      if (!adentro.length || adentro.length !== vecinos.length && !adentro.every((p) => getComputedStyle(p.e).position)) continue;
      const u = une(adentro.map((p) => p.r));
      const dx = cx(u) - cx(r), dy = cy(u) - cy(r);
      if (Math.abs(dx) > TOL || Math.abs(dy) > TOL) anota("encima", e.parentElement, queEs(adentro[0]), dx, dy, e.parentElement.textContent);
      continue;
    }

    const esControl = control(e);
    const deMenu = e.matches("[role=menuitem], [role=option]");
    if ((esControl || conCaja(s)) && r.height <= 64 && s.display !== "inline" && !e.matches("input, textarea, select, code, mark, td, th, tr, pre")) {
      const ps = piezas(e);
      if (ps.length && !seudo(e)) {
        const u = une(ps.map((p) => p.r));
        const bt = parseFloat(s.borderTopWidth), bb = parseFloat(s.borderBottomWidth);
        const caja = { left: r.left, right: r.right, top: r.top + bt, bottom: r.bottom - bb };
        const dy = cy(u) - cy(caja);
        const desborda = u.right > r.right + 1 || u.left < r.left - 1 || u.height > r.height + 8;
        if (!desborda && Math.abs(dy) > TOL) anota("caja-v", e, ps.map(queEs).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3).join("+"), 0, dy, e.textContent);
        // De costado: sólo donde el contenido va al medio (lo dice su CSS) o la caja le queda ajustada (una pastilla).
        const izq = u.left - r.left, der = r.right - u.right;
        const uno = ps.length === 1 || ps.every((p) => p.k === "t");
        const renglon = u.height <= Math.min(...ps.map((p) => p.r.height)) * 1.5;
        // El texto que vive en un hijo que se estira manda él: se mira cómo alinea ese hijo, no la caja.
        const de = ps[0].k === "t" ? ps[0].e : e;
        const ds = getComputedStyle(de);
        const mide = de === e ? s : /flex|grid/.test(ds.display) ? ds : null;
        const alMedio = (x) => (x.display.includes("flex") ? (x.flexDirection.startsWith("row") ? x.justifyContent : x.alignItems) === "center" : x.display.includes("grid") ? /center/.test(x.justifyItems + x.justifyContent) : x.textAlign === "center");
        const centra = ps.length === 1 && (mide ? alMedio(mide) : alMedio(s) && !s.display.includes("block"));
        const ajustada = !deMenu && renglon && r.width <= 200 && Math.max(izq, der) <= Math.max(r.height * 0.6, 10);
        if (!desborda && uno && (centra || ajustada) && izq >= 0 && der >= 0) {
          const dx = cx(u) - cx(r);
          if (Math.abs(dx) > TOL) anota("caja-h", e, queEs(ps[0]), dx, 0, e.textContent);
        }
      }
    }

    // Filas: los hijos que se ven, uno al lado del otro.
    const fila = (s.display.includes("flex") && s.flexDirection.startsWith("row")) || s.display.includes("grid");
    if (fila && r.height <= 400) {
      const hijos = [];
      for (const n of e.childNodes) {
        if (n.nodeType === 3 && n.data.trim()) {
          const rs = renglones(n);
          if (rs.length) hijos.push({ e, tx: rs[0], ts: parseFloat(s.fontSize), r: une(rs), texto: true });
        } else if (n.nodeType === 1 && visible(n)) {
          const cs = getComputedStyle(n);
          if (cs.position === "absolute" || cs.position === "fixed") continue;
          const cr = n.getBoundingClientRect();
          if (cr.width <= 1 || cr.height <= 1) continue;
          const ps = DIBUJO.has(n.tagName) ? [{ k: "d", r: cr, e: n }] : piezas(n);
          const solo = ps.length === 1 && ps[0].k === "d" ? ps[0] : null;
          const t = ps.find((p) => p.k === "t");
          hijos.push({ e: n, r: cr, dib: solo, tx: !solo && ps[0]?.k === "t" ? ps[0].r : null, t, control: control(n), caja: conCaja(cs) });
        }
      }
      for (const d of hijos.filter((h) => h.dib && !h.control)) {
        // El texto más cercano que comparte su altura; el ícono va con el primer renglón.
        const cerca = hijos.filter((h) => h.tx && h.tx.bottom > d.dib.r.top - 6 && h.tx.top < d.dib.r.bottom + 6 && (h.r.left >= d.r.right - 1 || h.r.right <= d.r.left + 1));
        if (!cerca.length || d.dib.r.height > 28) continue;
        cerca.sort((a, b) => Math.min(Math.abs(a.r.left - d.r.right), Math.abs(d.r.left - a.r.right)) - Math.min(Math.abs(b.r.left - d.r.right), Math.abs(d.r.left - b.r.right)));
        const h = cerca[0];
        const dyRenglon = cy(d.dib.r) - cy(h.tx);
        // Con dos renglones el ícono puede ir con el primero o al medio de los dos: vale cualquiera de las dos.
        const bloque = h.texto ? h.r : une((DIBUJO.has(h.e.tagName) ? [] : piezas(h.e)).map((p) => p.r).concat([h.tx]));
        const dyBloque = cy(d.dib.r) - cy(bloque);
        // En una grilla el ícono puede ocupar todos los renglones: va al medio de lo que tiene al lado.
        const alLado = hijos.filter((x) => x.t && x !== d);
        const dyTodo = s.display.includes("grid") ? cy(d.dib.r) - cy(une(alLado.map((x) => x.r).concat([h.r]))) : Infinity;
        const dyOtros = hijos.filter((x) => x.t && x !== d).map((x) => cy(d.dib.r) - cy(x.t.r));
        const dy = [dyRenglon, dyBloque, dyTodo, ...(s.display.includes("grid") ? dyOtros : [])].reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
        if (Math.abs(dy) > TOL) anota("ícono", e, `${nombre(d.dib.e)} ~ ${h.texto ? "texto" : nombre(h.e)}`, 0, dy, e.textContent);
      }
      // Dos textos que se leen como el mismo renglón: comparten el centro o la línea de base.
      if (r.height <= 72) {
        const textos = [...e.childNodes].flatMap((n) => {
          if (n.nodeType === 3) return n.data.trim() ? renglones(n).map((x) => ({ r: x, e, n: "texto" })) : [];
          if (n.nodeType !== 1 || !visible(n) || DIBUJO.has(n.tagName) || /absolute|fixed/.test(getComputedStyle(n).position)) return [];
          return piezas(n).filter((p) => p.k === "t").map((p) => ({ ...p, n: nombre(p.e), hijo: n }));
        });
        for (let i = 1; i < textos.length; i++) {
          const b = textos[i];
          const a = textos.slice(0, i).reverse().find((x) => (x.hijo ?? x.r) !== (b.hijo ?? b.r) && x.r.right <= b.r.left + 1 && Math.min(x.r.bottom, b.r.bottom) - Math.max(x.r.top, b.r.top) > Math.min(x.r.height, b.r.height) * 0.7);
          if (!a) continue;
          const dBase = base(b) - base(a), dCentro = cy(b.r) - cy(a.r);
          // Un texto cortado en renglones va, entero, al medio del otro.
          const entero = (x) => cy(x.hijo ? une(piezas(x.hijo).map((p) => p.r)) : x.r);
          const dy = [dBase, dCentro, entero(b) - entero(a)].reduce((m, x) => (Math.abs(x) < Math.abs(m) ? x : m));
          if (Math.abs(dy) > TOL) anota("texto", e, `${a.n} | ${b.n}`, 0, dy, e.textContent);
        }
      }
      const cs = hijos.filter((h) => h.control || (h.caja && h.r.height <= 40));
      for (let i = 1; i < cs.length; i++) {
        const a = cs[i - 1], b = cs[i];
        if (b.r.left < a.r.right - 1 || Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) < Math.min(a.r.height, b.r.height) * 0.5) continue;
        const dy = cy(b.r) - cy(a.r);
        if (Math.abs(dy) > TOL) anota("fila", e, `${nombre(a.e)} | ${nombre(b.e)}`, 0, dy, e.textContent);
      }
    }

    // Hermanas de una lista: misma clase y misma forma, con otro alto.
    if (e.children.length >= 2 && e.children.length <= 80) {
      const grupos = new Map();
      for (const h of e.children) {
        if (!visible(h) || !h.className || h.tagName === "svg") continue;
        const hr = h.getBoundingClientRect();
        if (hr.height < 12 || hr.height > 90) continue;
        const ps = piezas(h);
        const tops = [];
        for (const p of ps) if (p.k === "t" && !tops.some((t) => Math.abs(t - cy(p.r)) < 5)) tops.push(cy(p.r));
        const forma = `${nombre(h)}|${tops.length}`;
        (grupos.get(forma) ?? grupos.set(forma, []).get(forma)).push({ h, alto: hr.height });
      }
      for (const [, g] of grupos) {
        const altos = g.map((x) => x.alto);
        const d = Math.max(...altos) - Math.min(...altos);
        if (g.length > 1 && d > TOL) anota("alto", e, nombre(g[0].h), 0, d, altos.map((a) => Math.round(a * 10) / 10).join(" "));
      }
    }
  }

  // Los números de las listas (`<ol>`) entran en su margen.
  for (const ol of document.querySelectorAll("ol")) {
    const s = getComputedStyle(ol);
    if (!visible(ol) || s.listStyleType !== "decimal") continue;
    const ult = (ol.start || 1) + ol.children.length - 1;
    const m = ol.lastElementChild ? getComputedStyle(ol.lastElementChild, "::marker") : s;
    lienzo.font = `${m.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const cero = lienzo.measureText("0").width;
    const ancho = String(ult).length * cero + lienzo.measureText(". ").width;
    const falta = ancho - parseFloat(s.paddingLeft);
    if (falta > 0.5) anota("número", ol, "::marker", -falta, 0, `${ult}.`);
  }
  return out;
}

// --- Correr ---

const RAIZ = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const opcion = (n) => {
  const i = args.indexOf(n);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const app = path.resolve(opcion("--app") ?? RAIZ);
const json = opcion("--json");
const fotos = opcion("--fotos");
const hilos = Number(opcion("--hilos") ?? 5);

const src = readFileSync(path.join(RAIZ, "src", "modo.ts"), "utf8");
const estados = [...(/const CAPTURAS = \[([\s\S]*?)\] as const/.exec(src)?.[1] ?? "").matchAll(/^\s*"([a-z0-9-]+)",/gm)].map((m) => m[1]);
const casos = Object.keys(ANCHOS).flatMap((ancho) => [
  ...estados.map((estado) => ({ estado, variante: null, ancho })),
  ...VARIANTES.map(([estado, variante]) => ({ estado, variante, ancho })),
  // En el celular la lista y el chat son dos pantallas: cada estado de la barra se mira también del lado de la lista.
  ...(ancho === "celu" ? ["normal", "atencion", "calientes", "proyectos", "uso", "te-espera", "novedades", "trama-abierto"].map((estado) => ({ estado, variante: "lista", ancho })) : []),
]).map((c) => ({ ...c, nombre: `${c.estado}${c.variante ? `-${c.variante}` : ""}@${c.ancho}` }));
const elegidos = args.length ? casos.filter((c) => args.some((a) => c.nombre === a || c.nombre.startsWith(`${a}@`))) : casos;
if (!elegidos.length) {
  console.error(`no existe: ${args.join(", ")}`);
  process.exit(2);
}

const tmp = mkdtempSync(path.join(tmpdir(), "trama-centrado-"));
const guion = path.join(tmp, "medidor.js");
// Se mide lo que queda quieto: con las letras cargadas y las entradas terminadas (lo que gira sin fin sigue).
writeFileSync(
  guion,
  `document.fonts.ready.then(() => {
    for (const a of document.getAnimations()) if (Number.isFinite(a.effect?.getComputedTiming().endTime)) try { a.finish(); } catch {}
    return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r((${medidor})(${TOL})))));
  })`,
);
const correr = (caso) =>
  new Promise((listo) => {
    const dir = path.join(tmp, caso.nombre);
    const env = { ...process.env, ...ANCHOS[caso.ancho], DIR: dir, HILOS_MEDIR: guion, HILOS_AHORA: String(Date.UTC(2026, 9, 13, 20, 0, 0)) };
    if (caso.variante) env.HILOS_VARIANTE = caso.variante;
    if (caso.variante === "real") Object.assign(env, { HILOS_LETRA: "15", HILOS_FUENTE: "geist" });
    execFile("bash", [path.join(app, "scripts", "captura.sh"), caso.estado], { env }, (error, sale) => {
      const png = /: (\/.+\.png) \(/.exec(String(sale))?.[1];
      if (error || !png || !existsSync(`${png}.json`)) return listo(null);
      if (fotos) {
        mkdirSync(fotos, { recursive: true });
        writeFileSync(path.join(fotos, `${caso.nombre}.png`), readFileSync(png));
      }
      listo(JSON.parse(readFileSync(`${png}.json`, "utf8")));
    });
  });

const hallados = new Map();
const rotos = [];
const cola = [...elegidos];
await Promise.all(
  Array.from({ length: hilos }, async () => {
    for (let c = cola.shift(); c; c = cola.shift()) {
      // Con la máquina cargada Electron a veces no llega: hasta tres intentos.
      let r = null;
      for (let i = 0; i < 3 && !r; i++) r = await correr(c);
      if (!r) {
        rotos.push(c.nombre);
        continue;
      }
      for (const x of r) {
        const clave = `${x.tipo}|${x.sel}`;
        const h = hallados.get(clave) ?? hallados.set(clave, { tipo: x.tipo, sel: x.sel, dx: 0, dy: 0, veces: 0, texto: x.texto, estados: new Set() }).get(clave);
        if (Math.hypot(x.dx, x.dy) > Math.hypot(h.dx, h.dy)) Object.assign(h, { dx: x.dx, dy: x.dy, texto: x.texto });
        h.veces++;
        h.estados.add(c.nombre);
      }
    }
  }),
);
rmSync(tmp, { recursive: true, force: true });

const lista = [...hallados.values()].map((h) => ({ ...h, estados: [...h.estados].sort(), porque: EXPLICADOS.find((x) => x.sel.test(h.sel) && (!x.tipo || x.tipo === h.tipo))?.porque ?? null }));
lista.sort((a, b) => a.tipo.localeCompare(b.tipo) || b.estados.length - a.estados.length);
if (json) writeFileSync(json, JSON.stringify(lista, null, 1));
const renglon = (h) => `  ${h.tipo.padEnd(7)} ${[h.dx ? `x ${h.dx}` : "", h.dy ? `y ${h.dy}` : ""].filter(Boolean).join(" ").padEnd(14)} ${h.sel}  «${h.texto}»  ${h.estados.length} est. (${h.estados[0]})${h.porque ? ` — ${h.porque}` : ""}`;
const sin = lista.filter((h) => !h.porque);
const con = lista.filter((h) => h.porque);
if (sin.length) console.log(`Descentrados (más de ${TOL} px):\n${sin.map(renglon).join("\n")}`);
if (con.length) console.log(`A propósito:\n${con.map(renglon).join("\n")}`);
console.log(`${elegidos.length - rotos.length} capturas medidas: ${sin.length} descentrados, ${con.length} explicados${rotos.length ? `; no abrieron: ${rotos.join(", ")}` : ""}`);
process.exit(sin.length || rotos.length ? 1 : 0);
