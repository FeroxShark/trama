// Un DOM mínimo para montar componentes con React en `node --test`: árbol, selectores simples, eventos que bajan y suben, medidas puestas a
// mano y cuadros que se piden. No dibuja ni acomoda nada: lo que se ve se prueba en la ventana (scripts/prueba-*.mjs).
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const dir = path.dirname(fileURLToPath(ctx.parentURL));
      const base = path.join(dir, spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), path.join(base, "index.tsx")])
        if (existsSync(f)) return next(path.relative(dir, f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

type Oyente = ((e: any) => void) | { handleEvent(e: any): void };
type Anotado = { fn: Oyente; captura: boolean };
export type Caja = { left: number; top: number; width: number; height: number };

export class Emisor {
  oyentes = new Map<string, Anotado[]>();
  addEventListener(tipo: string, fn: Oyente, o?: boolean | { capture?: boolean }) {
    const captura = typeof o === "object" ? !!o.capture : !!o;
    const l = this.oyentes.get(tipo) ?? [];
    if (!l.some((x) => x.fn === fn && x.captura === captura)) this.oyentes.set(tipo, [...l, { fn, captura }]);
  }
  removeEventListener(tipo: string, fn: Oyente, o?: boolean | { capture?: boolean }) {
    const captura = typeof o === "object" ? !!o.capture : !!o;
    this.oyentes.set(tipo, (this.oyentes.get(tipo) ?? []).filter((x) => x.fn !== fn || x.captura !== captura));
  }
  cuantos(tipo: string) {
    return this.oyentes.get(tipo)?.length ?? 0;
  }
  llamar(e: any, captura?: boolean) {
    for (const x of this.oyentes.get(e.type) ?? []) {
      if (e.cortado || (captura !== undefined && x.captura !== captura)) continue;
      e.currentTarget = this;
      typeof x.fn === "function" ? x.fn.call(this, e) : x.fn.handleEvent(e);
    }
  }
}

const guion = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Una animación que no corre: se sabe si se cortó. */
export class Animacion {
  cortada = false;
  onfinish: (() => void) | null = null;
  effect = { updateTiming() {} };
  cancel() {
    this.cortada = true;
  }
  play() {}
  pause() {}
}

export class Nodo extends Emisor {
  hijos: Nodo[] = [];
  parentNode: Nodo | null = null;
  attrs = new Map<string, string>();
  texto = "";
  namespaceURI = "http://www.w3.org/1999/xhtml";
  caja: Caja = { left: 0, top: 0, width: 0, height: 0 };
  scrollTop = 0;
  altoRollo: number | null = null;
  inert = false;
  animaciones: Animacion[] = [];
  capturados = new Set<number>();
  style: any = new Proxy({ setProperty(k: string, v: string) { (this as any)[k] = v; }, removeProperty(k: string) { delete (this as any)[k]; } } as any, {});
  dataset: any = new Proxy({}, {
    get: (_, k: string) => this.attrs.get(`data-${guion(k)}`),
    set: (_, k: string, v) => (this.attrs.set(`data-${guion(k)}`, String(v)), true),
    deleteProperty: (_, k: string) => (this.attrs.delete(`data-${guion(k)}`), true),
  });
  nodeType: number;
  nodeName: string;
  constructor(tipo: number, nombre: string) {
    super();
    this.nodeType = tipo;
    this.nodeName = nombre;
  }
  get tagName() { return this.nodeName; }
  get localName() { return this.nodeName.toLowerCase(); }
  get nextElementSibling() { return this.hermano(1, this.parentNode?.children); }
  get ownerDocument() { return documento; }
  get isConnected(): boolean { return (this as Nodo) === documento || !!this.parentNode?.isConnected; }
  get childNodes() { return this.hijos; }
  get children() { return this.hijos.filter((x) => x.nodeType === 1); }
  get childElementCount() { return this.children.length; }
  get firstChild() { return this.hijos[0] ?? null; }
  get lastChild() { return this.hijos.at(-1) ?? null; }
  get firstElementChild() { return this.children[0] ?? null; }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
  hermano(d: number, l = this.parentNode?.hijos ?? []) { return l[l.indexOf(this) + d] ?? null; }
  get nextSibling() { return this.hermano(1); }
  get previousElementSibling() { return this.hermano(-1, this.parentNode?.children); }
  get textContent(): string { return this.nodeType === 3 ? this.texto : this.hijos.map((x) => x.textContent).join(""); }
  set textContent(t: string) {
    if (this.nodeType === 3) return void (this.texto = t);
    for (const h of this.hijos) h.parentNode = null;
    this.hijos = [];
    if (t) this.appendChild(documento.createTextNode(t));
  }
  get nodeValue() { return this.texto; }
  set nodeValue(t: string) { this.texto = t; }
  set innerHTML(_: string) { this.textContent = ""; }
  insertBefore(n: Nodo, antes: Nodo | null) {
    n.remove();
    this.hijos.splice(antes ? this.hijos.indexOf(antes) : this.hijos.length, 0, n);
    n.parentNode = this;
    return n;
  }
  appendChild(n: Nodo) { return this.insertBefore(n, null); }
  append(...ns: Nodo[]) { for (const n of ns) this.appendChild(n); }
  removeChild(n: Nodo) {
    this.hijos = this.hijos.filter((x) => x !== n);
    n.parentNode = null;
    return n;
  }
  remove() { this.parentNode?.removeChild(this); }
  cloneNode() { return new Nodo(this.nodeType, this.nodeName); }
  contains(n: Nodo | null): boolean { return !!n && (n === this || this.contains(n.parentNode)); }
  get id() { return this.attrs.get("id") ?? ""; }
  get className() { return this.attrs.get("class") ?? ""; }
  set className(c: string) { this.attrs.set("class", c); }
  get offsetHeight() { return this.caja.height; }
  get offsetWidth() { return this.caja.width; }
  get clientHeight() { return this.caja.height; }
  get clientWidth() { return this.caja.width; }
  get scrollHeight() { return this.altoRollo ?? this.caja.height; }
  getBoundingClientRect() { const c = this.caja; return { ...c, x: c.left, y: c.top, right: c.left + c.width, bottom: c.top + c.height }; }
  setAttribute(k: string, v: unknown) { this.attrs.set(k, String(v)); }
  setAttributeNS(_: string, k: string, v: unknown) { this.setAttribute(k, v); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  hasAttribute(k: string) { return this.attrs.has(k); }
  removeAttribute(k: string) { this.attrs.delete(k); }
  toggleAttribute(k: string, si = !this.attrs.has(k)) { si ? this.attrs.set(k, "") : this.attrs.delete(k); return si; }
  focus() {}
  scrollIntoView() {}
  checkVisibility() { return true; }
  getAnimations() { return []; }
  animate() { const a = new Animacion(); this.animaciones.push(a); return a; }
  setPointerCapture(id: number) { this.capturados.add(id); }
  hasPointerCapture(id: number) { return this.capturados.has(id); }
  matches(sel: string): boolean { return sel.split(",").some((s) => calza(this, partes(s))); }
  closest(sel: string): Nodo | null { return this.nodeType === 1 && this.matches(sel) ? this : (this.parentNode?.closest(sel) ?? null); }
  querySelectorAll(sel: string): Nodo[] {
    const de = (n: Nodo): Nodo[] => n.children.flatMap((h) => [h, ...de(h)]);
    return de(this).filter((n) => sel.split(",").some((s) => calza(n, partes(s), this)));
  }
  querySelector(sel: string): Nodo | null { return this.querySelectorAll(sel)[0] ?? null; }
}

const partes = (s: string) => s.trim().replace(/\s*>\s*/g, " > ").split(/\s+/);
function simple(n: Nodo, s: string, ambito?: Nodo): boolean {
  if (n.nodeType !== 1) return false;
  if (s === ":scope") return n === ambito;
  return (s.replace(/:not\(([^)]*)\)/g, "").match(/\[[^\]]+\]|[.#]?[\w-]+/g) ?? []).every((x) => {
    if (x[0] === ".") return n.className.split(/\s+/).includes(x.slice(1));
    if (x[0] === "#") return n.id === x.slice(1);
    if (x[0] !== "[") return n.nodeName.toLowerCase() === x.toLowerCase();
    const [, k, v] = /^\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]$/.exec(x)!;
    return v === undefined ? n.hasAttribute(k!) : n.getAttribute(k!) === v;
  }) && [...s.matchAll(/:not\(([^)]*)\)/g)].every((m) => !simple(n, m[1]!));
}
function calza(n: Nodo, ps: string[], ambito?: Nodo): boolean {
  if (!simple(n, ps.at(-1)!, ambito)) return false;
  const resto = ps.slice(0, -1);
  if (!resto.length) return true;
  if (resto.at(-1) === ">") return !!n.parentNode && calza(n.parentNode, resto.slice(0, -1), ambito);
  for (let p = n.parentNode; p; p = p.parentNode) if (calza(p, resto, ambito)) return true;
  return false;
}

class Documento extends Nodo {
  hidden = false;
  activeElement = null;
  defaultView = globalThis;
  documentElement = new Nodo(1, "HTML");
  body = new Nodo(1, "BODY");
  get visibilityState() { return this.hidden ? "hidden" : "visible"; }
  constructor() { super(9, "#document"); }
  createElement(t: string) { return new Nodo(1, t.toUpperCase()); }
  createElementNS(ns: string, t: string) { return Object.assign(new Nodo(1, t), { namespaceURI: ns }); }
  createTextNode(d: string) { return Object.assign(new Nodo(3, "#text"), { texto: d }); }
  createComment(d: string) { return Object.assign(new Nodo(8, "#comment"), { texto: d }); }
  getElementsByClassName() { return []; }
  hasFocus() { return true; }
  elementsFromPoint() { return []; }
}
export const documento: Documento = new Documento();
documento.appendChild(documento.documentElement).appendChild(documento.body);
export const ventana = new Emisor();

let cuadroId = 0;
const cuadros = new Map<number, (t: number) => void>();
let reloj = 0;
/** Corre los cuadros pedidos hasta acá, `n` veces, de a 16 ms. */
export function correrCuadros(n = 1) {
  for (let i = 0; i < n; i++) {
    const ya = [...cuadros];
    cuadros.clear();
    reloj = Math.max(reloj, performance.now()) + 16;
    for (const [, fn] of ya) fn(reloj);
  }
}
/** Deja pasar las promesas ya resueltas. */
export const micro = async () => {
  for (let i = 0; i < 6; i++) await new Promise((ok) => setImmediate(ok));
};
export function esconder(si: boolean) {
  documento.hidden = si;
  emitir(documento, "visibilitychange");
}

/** Un evento sobre `en`: baja desde la ventana y vuelve a subir, como en el navegador. */
export function emitir(en: Nodo | Emisor, type: string, datos: object = {}) {
  const e: any = {
    type, target: en, bubbles: true, cancelable: true, defaultPrevented: false, timeStamp: performance.now(), button: 0, detail: 1, pointerType: "touch", isPrimary: true, ...datos,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.cortado = true; },
  };
  const camino: Emisor[] = [];
  if (en instanceof Nodo) for (let n: Nodo | null = en; n; n = n.parentNode) camino.push(n);
  if (en !== ventana) camino.push(ventana);
  else return ventana.llamar(e), e;
  for (const n of [...camino].reverse()) n.llamar(e, true);
  for (const n of camino) n.llamar(e, false);
  return e;
}

/** El celular de costado o parado, y si es angosto: lo que contesta `matchMedia`. */
export const medios = { angosto: true, tactil: true };
const consultas = new Set<Emisor & { matches: boolean }>();
export function girar(angosto: boolean) {
  medios.angosto = angosto;
  for (const c of consultas) c.llamar({ type: "change", matches: c.matches });
}

class Mira { observe() {} unobserve() {} disconnect() {} }
class ElementoAjeno {}
Object.assign(globalThis, {
  window: globalThis,
  document: documento,
  HTMLElement: Nodo, Element: Nodo, Node: Nodo, HTMLIFrameElement: ElementoAjeno,
  DOMMatrixReadOnly: class { m41 = 0; m42 = 0; },
  ResizeObserver: Mira, MutationObserver: Mira, IntersectionObserver: Mira,
  innerWidth: 1000, innerHeight: 1000,
  location: { search: "?fixtures=0", hash: "" },
  addEventListener: ventana.addEventListener.bind(ventana),
  removeEventListener: ventana.removeEventListener.bind(ventana),
  history: { state: null, pushState() {}, replaceState() {}, back() {}, go() {} },
  getSelection: () => null,
  // Así avisa React de un error suyo: que se vea y no quede tapado.
  reportError: (e: unknown) => { throw e; },
  getComputedStyle: () => ({ fontSize: "16px", overflowY: "visible", paddingLeft: "0" }),
  matchMedia: (q: string) => {
    const c = Object.assign(new Emisor(), { media: q }) as Emisor & { matches: boolean };
    Object.defineProperty(c, "matches", { get: () => (/max-width/.test(q) ? medios.angosto : /pointer:\s*coarse|hover:\s*none/.test(q) ? medios.tactil : false) });
    consultas.add(c);
    return c;
  },
  requestAnimationFrame: (fn: (t: number) => void) => (cuadros.set(++cuadroId, fn), cuadroId),
  cancelAnimationFrame: (id: number) => void cuadros.delete(id),
  requestIdleCallback: (fn: () => void) => (cuadros.set(++cuadroId, fn), cuadroId),
  cancelIdleCallback: (id: number) => void cuadros.delete(id),
});

/** Monta `nodo` con React en `en` (o en un `div` nuevo del cuerpo). */
export async function montar(nodo: unknown, en: Nodo = documento.body.appendChild(documento.createElement("div"))) {
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const raiz = createRoot(en as unknown as Element);
  const poner = (n: unknown) => flushSync(() => raiz.render(n as never));
  poner(nodo);
  await micro();
  return { en, poner, sacar: () => flushSync(() => raiz.unmount()), yaMismo: flushSync };
}
