// Actualizar seguro: una versión cuenta como buena recién cuando la página dibujó. `did-finish-load` se dispara aunque la interfaz
// se rompa al pintar; el aviso lo da la propia página. Acá se monta el `src/main.tsx` de verdad (con su ErrorBoundary y el preload
// de verdad) con una App sana y con una rota, y se mira si el aviso llega. Lo que `main.tsx` trae además de eso es de mentira.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { after, mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { transformSync } from "esbuild";

/** Lo que `main.tsx` importa y acá no se usa: cada módulo exporta lo justo. Lo que no está acá es el de verdad. */
const DE_MENTIRA: Record<string, string> = {
  "./reloj-fijo": "",
  "./cuenta": "",
  "./apariencia": "",
  "./actualizando": "export const armarActualizando = () => {};",
  "./compartir/registrar": "export const registrarCompartir = () => {};",
  "./App": "export const App = () => globalThis.__app();",
  "./datos/dueno-pedir": "export const pedirDueno = async () => {};",
  "./datos/modelos-vivos": "export const arrancarModelosVivos = async () => {};",
  "./errores": "export const armarErrores = () => {};",
  "./fondo": "export const fondoListo = async () => {};",
  "./modo": "export const MODO = { cartel: null, captura: null };",
  "./volver": "export const traerVuelta = () => null;",
};

registerHooks({
  resolve(spec, ctx, next) {
    const padre = ctx.parentURL ? new URL(ctx.parentURL) : null;
    if (padre?.pathname.endsWith("/src/main.tsx") && (spec.endsWith(".css") || spec in DE_MENTIRA))
      return { url: `mentira:${spec}`, shortCircuit: true };
    if (padre?.protocol === "file:" && padre.pathname.includes("/src/") && spec.startsWith(".") && !path.extname(spec)) {
      const base = path.join(path.dirname(fileURLToPath(padre)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(padre)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.startsWith("mentira:")) return { format: "module", source: DE_MENTIRA[url.slice("mentira:".length)] ?? "", shortCircuit: true };
    const u = new URL(url);
    if (!u.pathname.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(u), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

// --- El DOM mínimo que react-dom necesita para montar (como en tests/dictado-chat.test.ts) ------------------------------------
class Nodo {
  childNodes: Nodo[] = [];
  parentNode: Nodo | null = null;
  style = { setProperty() {}, removeProperty() {} };
  dataset = {};
  namespaceURI = "http://www.w3.org/1999/xhtml";
  data = "";
  className = "";
  nodeType: number;
  nodeName: string;
  constructor(nodeType: number, nodeName: string) {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
  }
  get tagName() { return this.nodeName; }
  get ownerDocument() { return documento; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get nextSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null; }
  get textContent(): string { return this.data + this.childNodes.map((n) => n.textContent).join(""); }
  set textContent(t: string) {
    this.childNodes = [];
    if (t) this.appendChild(documento.createTextNode(t));
  }
  removeChild(n: Nodo) {
    this.childNodes = this.childNodes.filter((x) => x !== n);
    n.parentNode = null;
    return n;
  }
  insertBefore(n: Nodo, antes: Nodo | null) {
    n.parentNode?.removeChild(n);
    this.childNodes.splice(antes ? this.childNodes.indexOf(antes) : this.childNodes.length, 0, n);
    n.parentNode = this;
    return n;
  }
  appendChild(n: Nodo) { return this.insertBefore(n, null); }
  setAttribute() {}
  removeAttribute() {}
  addEventListener() {}
  removeEventListener() {}
}
let raiz = new Nodo(1, "DIV");
const documento = Object.assign(new Nodo(9, "#document"), {
  documentElement: new Nodo(1, "HTML"),
  hidden: false,
  visibilityState: "visible",
  activeElement: null,
  defaultView: globalThis,
  createElement: (t: string) => new Nodo(1, t.toUpperCase()),
  createElementNS: (_: string, t: string) => new Nodo(1, t),
  createTextNode: (d: string) => Object.assign(new Nodo(3, "#text"), { data: d }),
  getElementById: () => raiz,
  getElementsByClassName: () => [],
  querySelectorAll: () => [],
});
class Vacia {}
Object.assign(globalThis, {
  window: globalThis, document: documento, HTMLIFrameElement: Vacia,
  addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  location: { search: "", hash: "" }, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, getSelection: () => null,
});

// --- El preload de verdad, con un `electron` de mentira que anota lo que se manda --------------------------------------------
const PRELOAD = transformSync(readFileSync(path.join(import.meta.dirname, "..", "electron", "preload.cts"), "utf8"), { loader: "ts", format: "cjs" }).code;
const mandados: string[] = [];
const electron = {
  contextBridge: { exposeInMainWorld: (clave: string, api: unknown) => void ((globalThis as any)[clave] = api) },
  ipcRenderer: { invoke: async () => null, send: (canal: string) => void mandados.push(canal), on() {}, off() {} },
  webUtils: { getPathForFile: () => "" },
};
new Function("require", "exports", "module", PRELOAD)(() => electron, {}, { exports: {} });
const avisos = () => mandados.filter((c) => c === "pagina:dibujada").length;

const vueltas = async (hasta: () => boolean) => {
  for (let i = 0; i < 500 && !hasta(); i++) await new Promise(setImmediate);
  assert.ok(hasta(), `la página no llegó a dibujar: ${raiz.textContent}`);
};

const errorDeConsola = console.error;
console.error = () => {};
after(() => (console.error = errorDeConsola));

let caso = 0;
/** Abre la página con esa App, espera a que se vea `se`, deja pasar el tiempo y devuelve cuántas veces avisó. */
async function abrir(app: () => unknown, se: string): Promise<number> {
  mandados.length = 0;
  raiz = new Nodo(1, "DIV");
  (globalThis as any).__app = app;
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await import(`../src/main.tsx?caso=${++caso}`);
    await vueltas(() => raiz.textContent.includes(se));
    for (let i = 0; i < 20; i++) {
      mock.timers.tick(500);
      await new Promise(setImmediate);
    }
    return avisos();
  } finally {
    mock.timers.reset();
  }
}

const { createElement, useEffect } = await import("react");
const { t: texto } = await import("../src/i18n/index.ts");

test("la página sana avisa que dibujó, una vez", async () => {
  assert.equal(await abrir(() => createElement("div", null, "la app"), "la app"), 1);
});

test("la página que se rompe al pintar muestra el cartel y no avisa", async () => {
  assert.equal(
    await abrir(() => {
      throw new Error("rota al pintar");
    }, texto("error.cartelTitulo")),
    0,
  );
});

test("la página que se rompe en su primer efecto tampoco avisa", async () => {
  const App = () => {
    useEffect(() => {
      throw new Error("rota en el efecto");
    }, []);
    return createElement("div", null, "a medias");
  };
  assert.equal(await abrir(() => createElement(App), texto("error.cartelTitulo")), 0);
});

// En Windows la página la sirve el motor y habla por el puente web (electron/remoto-cliente.ts), que no tiene a quién mandar un
// `send`: el aviso tiene que salir por lo que expone el preload de la carcasa (windows/src/preload.js).
test("Windows: por el puente web, el aviso de la página llega a la carcasa", async () => {
  const { cliente } = await import("../electron/remoto-cliente.ts");
  let avisados = 0;
  const g: Record<string, unknown> = {
    URLSearchParams,
    carcasa: { paginaDibujada: () => void avisados++ },
    history: { replaceState() {} },
    location: { pathname: "/", reload() {} },
    crypto: { getRandomValues: (a: Uint8Array) => a, randomUUID: () => "x" },
    document: { addEventListener() {}, visibilityState: "visible" },
    addEventListener() {},
    setTimeout: () => 0,
    clearTimeout() {},
    EventSource: class {
      addEventListener() {}
      close() {}
    },
    Uint8Array,
    ArrayBuffer,
    preload: (require: (m: string) => unknown, exports: object) => new Function("require", "exports", "module", PRELOAD)(require, exports, { exports }),
  };
  vm.runInNewContext(`(${cliente})({ query: "", changelog: "", latido: 60000 }, preload)`, g);
  const hilos = g.hilos as { pagina: { dibujada(): void }; pintado(): void };
  hilos.pintado();
  assert.equal(avisados, 0, "otro aviso de la ventana no cuenta");
  hilos.pagina.dibujada();
  assert.equal(avisados, 1);
});
