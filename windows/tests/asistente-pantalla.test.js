"use strict";
// La pantalla del asistente (src/ui/asistente.js) corrida de verdad sobre un DOM mínimo, con window.carcasa de mentira.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { TEXTOS } = require("../src/ui/textos");
const { ENLACES } = require("../src/ui/enlaces");

const UI = path.join(__dirname, "..", "src", "ui");
const leer = (f) => fs.readFileSync(path.join(UI, f), "utf8");

class Nodo {
  constructor(tag, texto = "") {
    Object.assign(this, { nodeType: tag ? 1 : 3, tag, texto, hijos: [], attrs: {}, alClic: null, className: "", style: {}, dataset: {} });
  }
  append(...x) { this.hijos.push(...x.map((n) => (n instanceof Nodo ? n : new Nodo(null, String(n))))); }
  replaceChildren(...x) { this.hijos = []; this.append(...x); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener(_e, f) { this.alClic = f; }
  focus() {}
  querySelector() { return null; }
  get firstChild() { return this.hijos[0]; }
  get textContent() { return this.nodeType === 3 ? this.texto : this.hijos.map((h) => h.textContent).join(""); }
  set textContent(t) { this.replaceChildren(t); }
  todos(f) { return [...(f(this) ? [this] : []), ...this.hijos.flatMap((h) => h.todos(f))]; }
}

const quieto = () => new Promise((r) => setImmediate(r));

async function abrir({ idioma = "es", demo = null, respuesta = null, textos = TEXTOS, actualizacion = null } = {}) {
  const ids = Object.fromEntries(["pantalla", "progreso", "contador", "version", "actualizacion"].map((id) => [id, new Nodo("div")]));
  const llamadas = [];
  const anota = (n) => async (...a) => void llamadas.push([n, ...a]);
  const document = {
    body: new Nodo("body"), documentElement: {}, activeElement: null, querySelector: () => null,
    getElementById: (id) => ids[id], createElement: (t) => new Nodo(t), createTextNode: (t) => new Nodo(null, String(t)),
  };
  const carcasa = {
    pasos: async () => ["instalar", "sistema", "login", "ollama", "motor"].map((id) => ({ id })),
    avanzar: async () => (llamadas.push(["avanzar"]), respuesta),
    version: async () => "1.2.3", actualizacion: async () => actualizacion, onEvento() {}, onActualizacion() {},
    ...Object.fromEntries(["abrir", "conectar", "saltarLogin", "continuarLogin", "saltarOllama", "reiniciarParaActualizar"].map((n) => [n, anota(n)])),
  };
  const search = `?${new URLSearchParams({ idioma, ...(demo ? { demo } : {}) })}`;
  const ctx = vm.createContext({ document, window: { carcasa }, location: { search }, URLSearchParams, setInterval: () => 0, clearInterval() {}, module: { exports: {} } });
  // Los tres en el orden de index.html, compartiendo el ámbito global como en la página.
  const orden = [...leer("index.html").matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(orden, ["textos.js", "enlaces.js", "asistente.js"]);
  for (const f of orden) {
    vm.runInContext(leer(f), ctx, { filename: f });
    if (f === "textos.js" && textos !== TEXTOS) vm.runInContext(`Object.assign(TEXTOS, ${JSON.stringify(textos)})`, ctx);
  }
  await quieto();
  await quieto();
  const raiz = new Nodo("raiz");
  raiz.append(...Object.values(ids));
  return { ids, llamadas, document, raiz, botones: () => ids.pantalla.todos((n) => n.tag === "button"), boton: (t) => ids.pantalla.todos((n) => n.tag === "button" && n.textContent === t)[0] };
}

const cuenta = (instalado, logueado = false, saltado = false) => ({ instalado, logueado, saltado });
const login = (claude, agy, codex) => ({ espera: "login", info: { claude, agy, codex, puedeContinuar: [claude, agy, codex].some((c) => c.logueado) } });

test("sin nada instalado: cada tarjeta ofrece «Instalar» con su página oficial y ninguna abre una consola", async () => {
  const p = await abrir({ respuesta: login(cuenta(false), cuenta(false), cuenta(false)) });
  for (const [nombre, clave] of [["Claude", "claude"], ["Gemini", "gemini"], ["ChatGPT", "chatgpt"]]) {
    assert.equal(p.boton(`Conectar ${nombre}`), undefined);
    p.boton(`Instalar ${nombre}`).alClic({});
    assert.deepEqual(p.llamadas.at(-1), ["abrir", ENLACES[clave]]);
  }
  assert.ok(!p.llamadas.some(([n]) => n === "conectar"));
  assert.match(p.ids.pantalla.textContent, /tocá «Revisar ahora»/);
  assert.doesNotMatch(p.ids.pantalla.textContent, /abre una consola/);
  assert.equal(p.boton("Continuar"), undefined);
});

test("instalado y sin sesión: «Conectar» abre la consola de ese proveedor", async () => {
  const p = await abrir({ respuesta: login(cuenta(true), cuenta(false), cuenta(true)) });
  p.boton("Conectar ChatGPT").alClic({});
  assert.deepEqual(p.llamadas.at(-1), ["conectar", "chatgpt"]);
  assert.ok(p.boton("Conectar Claude") && p.boton("Instalar Gemini"));
});

test("sólo con ChatGPT conectado hay «Continuar» y no se pide saltar las otras", async () => {
  const p = await abrir({ respuesta: login(cuenta(false), cuenta(true), cuenta(true, true)) });
  assert.ok(!p.botones().some((b) => /Seguir sin/.test(b.textContent)));
  p.boton("Continuar").alClic({});
  assert.deepEqual(p.llamadas.at(-1), ["continuarLogin"]);
});

test("sin ninguna cuenta, un solo «Seguir sin iniciar sesión» deja las tres para después", async () => {
  const p = await abrir({ respuesta: login(cuenta(false), cuenta(true), cuenta(false)) });
  p.boton("Seguir sin iniciar sesión").alClic({});
  await quieto();
  assert.deepEqual(p.llamadas.filter(([n]) => n === "saltarLogin").map(([, x]) => x), ["claude", "gemini", "chatgpt"]);
  assert.deepEqual(p.llamadas.at(-1), ["avanzar"]);
});

test("«Revisar ahora» vuelve a mirar, lo dice mientras tanto y al final se puede tocar de nuevo", async () => {
  const p = await abrir({ respuesta: login(cuenta(false), cuenta(false), cuenta(false)) });
  const b = p.boton("Revisar ahora");
  const antes = p.llamadas.filter(([n]) => n === "avanzar").length;
  b.alClic({ currentTarget: b });
  assert.equal(b.textContent, "Revisando…");
  await quieto();
  assert.equal(p.llamadas.filter(([n]) => n === "avanzar").length, antes + 1);
  assert.notEqual(p.boton("Revisar ahora"), b);
});

test("cada enlace del asistente es https y main.js los permite desde enlaces.js", () => {
  for (const u of Object.values(ENLACES)) assert.match(u, /^https:\/\//);
  assert.match(fs.readFileSync(path.join(UI, "..", "main.js"), "utf8"), /ENLACES_OK = new Set\(\[\.\.\.Object\.values\(ENLACES\), /);
});

// Con cada texto del diccionario marcado, lo que se ve sin marca es una palabra suelta de la pantalla.
const marcar = (d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, `⟦${v.replace(/\{\w+\}/g, "⟧$&⟦")}⟧`]));
const DATOS = /Claude Code|Antigravity CLI|Codex CLI|Claude|Gemini|ChatGPT|Ollama|Trama|http:\/\/localhost:11434|qwen3-coder:30b|EPERM.*|1\.2\.3|node|app|[\d\s·.%:]/g;

test("no queda texto suelto en la pantalla: todo sale del diccionario, en cada pantalla", async () => {
  const textos = { es: marcar(TEXTOS.es), en: marcar(TEXTOS.en) };
  const casos = [
    ...["instalar", "login", "login-uno", "login-nada", "ollama", "error"].map((demo) => ({ demo })),
    { respuesta: { espera: "ollama", info: { detectado: false, modelos: [] } }, actualizacion: { fase: "lista", version: "1.2.3" } },
    { respuesta: { ...login(cuenta(true, false, true), cuenta(true), cuenta(false)) }, actualizacion: { fase: "descargando", version: "1.2.3" } },
  ];
  for (const c of casos) {
    const p = await abrir({ ...c, textos });
    const visto = p.raiz.todos((n) => n.nodeType === 3).map((n) => n.texto);
    const etiquetas = p.raiz.todos((n) => n.attrs["aria-label"]).map((n) => n.attrs["aria-label"]);
    assert.ok(visto.length > 3 && etiquetas.length, JSON.stringify(c));
    for (const t of [...visto, ...etiquetas]) assert.equal(t.replace(/⟦[^⟧]*⟧/g, "").replace(DATOS, ""), "", `suelto en ${JSON.stringify(c)}: ${t}`);
  }
});

test("asistente.js e index.html no llevan frases escritas a mano", () => {
  const codigo = leer("asistente.js").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n").replace(/\s\/\/ .*$/gm, "");
  const PERMITIDAS = new Set(["use strict", "barra medida", "nota avance", "nota ancho", "button.primario, button", "Claude", "Gemini", "ChatGPT", "Claude Code", "Antigravity CLI", "Codex CLI", "Ollama", "Trama", "Trama ${await window.carcasa.version()}", "EPERM: operation not permitted, copyfile 'node.exe'"]);
  const frases = [...codigo.matchAll(/"([^"\n]*)"|`([^`]*)`/g)].map((m) => m[1] ?? m[2]).filter((s) => /[áéíóúñ¿¡«…]|\p{L} \p{L}|^\p{Lu}\p{Ll}/u.test(s) && !PERMITIDAS.has(s) && !/^\$\{t\(/.test(s) && !/^chip\$/.test(s));
  assert.deepEqual(frases, []);
  assert.doesNotMatch(leer("index.html"), /aria-label="/);
});

test("en inglés la página entera sale en inglés y lo dice en `lang`", async () => {
  const p = await abrir({ idioma: "en", respuesta: login(cuenta(false), cuenta(true), cuenta(false)) });
  assert.equal(p.document.documentElement.lang, "en");
  assert.equal(p.ids.contador.textContent, "Step 3 of 5");
  assert.ok(p.boton("Install Claude") && p.boton("Connect Gemini") && p.boton("Check now"));
  assert.doesNotMatch(p.raiz.textContent, /[áéíóúñ«»]/);
});
