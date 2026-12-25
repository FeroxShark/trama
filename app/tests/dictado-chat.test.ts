// Dictar en la caja del chat, con el componente montado de verdad (react-dom sobre un DOM mínimo): irse del chat grabando o con
// un error no pierde nada, cada chat guarda su audio pendiente y una grabación larga sale entera y en orden. El micrófono, el
// grabador y el transcriptor son de mentira: cada «palabra» es un tramo de muestras con un valor propio, y el transcriptor
// dice `roto` si la recibe cortada.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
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

// --- El DOM mínimo que react-dom necesita para montar --------------------------------------------------------------------------
class Nodo {
  childNodes: Nodo[] = [];
  parentNode: Nodo | null = null;
  style = { setProperty() {}, removeProperty() {} };
  dataset = {};
  namespaceURI = "http://www.w3.org/1999/xhtml";
  data = "";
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
const documento = Object.assign(new Nodo(9, "#document"), {
  documentElement: new Nodo(1, "HTML"),
  hidden: false,
  visibilityState: "visible",
  activeElement: null,
  defaultView: globalThis,
  createElement: (t: string) => new Nodo(1, t.toUpperCase()),
  createElementNS: (_: string, t: string) => new Nodo(1, t),
  createTextNode: (d: string) => Object.assign(new Nodo(3, "#text"), { data: d }),
  getElementsByClassName: () => [],
  querySelectorAll: () => [],
});
class Vacia {}
Object.assign(globalThis, {
  window: globalThis, document: documento, HTMLIFrameElement: Vacia, isSecureContext: true,
  addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  location: { search: "", hash: "" }, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, getSelection: () => null,
});

// --- El audio: cada palabra dura 350 ms y le siguen 150 de silencio; cada 10, una pausa ---------------------------------------
let ms = 0;
const FRASE = 5.6;
/** Lo que suena en el segundo `t`: 0 o el valor de la palabra que se está diciendo. */
let habla = (reloj: number): number => {
  const t = reloj - 0.1;
  if (t < 0) return 0;
  const f = Math.floor(t / FRASE);
  const p = Math.floor((t - f * FRASE) / 0.5);
  return p < 10 && t - f * FRASE - p * 0.5 < 0.35 ? (f * 10 + p + 2000) / 10000 : 0;
};
const deCasa = habla;
/** El transcriptor falso: lee qué palabras vienen enteras en el WAV. */
function leer(wav: Uint8Array): string {
  const pcm = new Int16Array(wav.buffer, wav.byteOffset + 44);
  const out: string[] = [];
  for (let i = 0; i < pcm.length; ) {
    const v = pcm[i];
    let j = i;
    while (j < pcm.length && pcm[j] === v) j++;
    // Menos de 5 ms es el redondeo del borde de una parte: no se oye. A una palabra entera le faltan como mucho 10.
    if (v && j - i > 80) out.push(`${j - i < 0.34 * 16000 ? "roto" : "p"}${Math.round((v / 0x7fff) * 10000) - 2000}`);
    i = j;
  }
  return out.join(" ");
}

let microfonos = 0;
let sinSegundo = false;
let vivos: Grabador[] = [];
let pistas: { onended: (() => void) | null }[] = [];
class Grabador {
  state = "inactive";
  mimeType = "audio/falso";
  onstart: (() => void) | null = null;
  onstop: ((e?: unknown) => void) | null = null;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  desde = 0;
  constructor() {
    if (sinSegundo && vivos.length) throw new Error("uno solo");
  }
  soltar() { this.ondataavailable?.({ data: new Blob([`[${this.desde},${ms / 1000}]`]) }); }
  start(cada?: number) {
    this.state = "recording";
    this.desde = ms / 1000;
    vivos.push(this);
    // espera-justificada: corre con mock.timers, no por reloj. Tarda en arrancar: lo de esos 60 ms no queda grabado.
    setTimeout(() => {
      this.desde = ms / 1000;
      this.onstart?.();
    }, 60);
    if (cada) {
      const id = setInterval(() => (this.state === "recording" ? this.soltar() : clearInterval(id)), cada);
    }
  }
  stop() {
    this.state = "inactive";
    vivos = vivos.filter((x) => x !== this);
    this.soltar();
    const f = this.onstop;
    queueMicrotask(() => f?.());
  }
}
class Contexto {
  sampleRate = 48000;
  state = "running";
  destination = {};
  dura = 1;
  desde = 0;
  constructor(_c?: number, largo?: number) { this.dura = largo ?? 1; }
  resume = async () => {};
  close = async () => {};
  createMediaStreamSource = () => ({ connect() {} });
  createAnalyser = () => ({
    fftSize: 2048,
    getFloatTimeDomainData: (m: Float32Array) => m.forEach((_, i) => (m[i] = habla(Math.max(0, ms / 1000 - (m.length - i) / 48000)))),
  });
  async decodeAudioData(b: ArrayBuffer) {
    // Los trozos se acumulan: del primero, cuándo empezó; del último, hasta dónde llegó.
    const t = [...Buffer.from(b).toString().matchAll(/\[([\d.]+),([\d.]+)\]/g)];
    const desde = Number(t[0][1]);
    return { desde, duration: Number(t.at(-1)![2]) - desde };
  }
  createBufferSource() {
    const yo = this;
    return { set buffer(b: { desde: number }) { yo.desde = b.desde; }, connect() {}, start() {} };
  }
  async startRendering() {
    return { getChannelData: () => Float32Array.from({ length: this.dura }, (_, i) => habla(this.desde + i / 16000)) };
  }
}
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { language: "es", userAgent: "", mediaDevices: { getUserMedia: async () => {
  microfonos++;
  let abierta = true;
  const pista = { onended: null, stop: () => void (abierta && ((abierta = false), microfonos--)) };
  pistas.push(pista);
  return { getTracks: () => [pista] };
} } } });
Object.assign(globalThis, { MediaRecorder: Grabador, AudioContext: Contexto, OfflineAudioContext: Contexto });

// Una IndexedDB de mentira, lo justo para lo que usa el almacén.
const disco = new Map<string, any>();
const pedir = (hacer: () => unknown) => {
  const r: any = {};
  queueMicrotask(() => {
    r.result = hacer();
    r.onsuccess?.();
  });
  return r;
};
Object.assign(globalThis, { indexedDB: { open: () => pedir(() => ({
  close() {},
  transaction() {
    const tx: any = {};
    const con = (hacer: () => unknown) => {
      const r = pedir(hacer);
      queueMicrotask(() => queueMicrotask(() => tx.oncomplete?.()));
      return r;
    };
    tx.objectStore = () => ({
      put: (x: any) => con(() => void disco.set(x.id, x)),
      delete: (id: string) => con(() => void disco.delete(id)),
      getAll: () => con(() => [...disco.values()]),
    });
    return tx;
  },
})) } });

const { createRoot } = await import("react-dom/client");
const { flushSync } = await import("react-dom");
const { createElement: h } = await import("react");
const { fuente } = await import("../src/datos/fuente.ts");
const { leerBorrador, llenarBorrador, soltarBorrador } = await import("../src/hilo/borradores.ts");
const { Dictar } = await import("../src/hilo/Dictar.tsx");
const { t: tr } = await import("../src/i18n/index.ts");

const asentar = async () => {
  for (let i = 0; i < 6; i++) await new Promise((ok) => setImmediate(ok));
};
const correr = async (segundos: number) => {
  for (let i = 0; i < segundos * 20; i++) {
    ms += 50;
    mock.timers.tick(50);
    await new Promise((ok) => setImmediate(ok));
  }
};

type Caja = { avisos: (string | null)[]; notas: (string | null)[]; listo: number; irse(): void; botones(): any[]; tocar(cual?: "principal" | "descartar"): Promise<void>; fase(): string };
function abrir(clave: string): Caja {
  const raiz = new Nodo(1, "DIV");
  const root = createRoot(raiz as never);
  const caja: Caja = {
    avisos: [], notas: [], listo: 0,
    irse: () => flushSync(() => root.unmount()),
    botones() {
      const ver = (n: Nodo): any[] => [...(n.nodeName === "BUTTON" ? [(n as any)[Object.keys(n).find((k) => k.startsWith("__reactProps"))!]] : []), ...n.childNodes.flatMap(ver)];
      return ver(raiz);
    },
    fase: () => caja.botones().at(-1)["data-fase"],
    async tocar(cual = "principal") {
      const b = caja.botones();
      if (cual === "descartar") assert.equal(b.length, 2, "no está Descartar");
      b.at(cual === "principal" ? -1 : 0).onClick();
      await asentar();
    },
  };
  const props = { clave, alError: (m: string | null) => caja.avisos.push(m), alNota: (m: string | null) => caja.notas.push(m), alListo: () => caja.listo++ };
  flushSync(() => root.render(h(Dictar, props)));
  return caja;
}

let abiertas: Caja[] = [];
const montar = async (clave: string) => {
  const c = abrir(clave);
  abiertas.push(c);
  await asentar();
  return c;
};
const irse = async (c: Caja) => {
  abiertas = abiertas.filter((x) => x !== c);
  c.irse();
  await asentar();
};
const texto = (clave: string) => leerBorrador(clave).texto;
const palabras = (n: number, desde = 0) => Array.from({ length: n }, (_, i) => `p${desde + i}`).join(" ");
/** Dice la primera palabra que no va, no los miles de alrededor. */
const mismas = (hay: string, van: string) => {
  const [x, y] = [hay.split(" "), van.split(" ")];
  const i = y.findIndex((p, n) => p !== x[n]);
  assert.ok(i < 0 && x.length === y.length, `en la palabra ${i} de ${y.length} (hay ${x.length}): ${x.slice(Math.max(0, i - 3), i + 4).join(" ")}`);
};
const falla = async (): Promise<string> => {
  throw new Error("sin conexión");
};

beforeEach(() => {
  ms = 0;
  habla = deCasa;
  sinSegundo = false;
  performance.now = () => ms;
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  fuente.dictar = async (d) => leer(d);
});
afterEach(async () => {
  for (const c of abiertas) await irse(c);
  for (const k of ["a", "b"]) soltarBorrador(k);
  await asentar();
  mock.timers.reset();
  assert.equal(microfonos, 0, "quedó un micrófono abierto");
});

test("irse del chat grabando: para, transcribe y el texto queda en la caja de donde se empezó", async () => {
  llenarBorrador("a", "antes");
  let llegar!: () => void;
  fuente.dictar = (d) => new Promise((ok) => (llegar = () => ok(leer(d))));
  const a = await montar("a");
  await a.tocar();
  await correr(5.5);
  assert.equal(a.fase(), "grabando");
  await irse(a);
  const b = await montar("b");
  assert.equal(microfonos, 0);
  llegar();
  await asentar();
  assert.equal(b.notas.at(-1), tr("dictado.quedoOtro"));
  assert.equal(texto("a"), `antes ${palabras(10)}`);
  assert.equal(texto("b"), "");
});

test("irse mientras transcribe y que falle: al volver están Reintentar y Descartar, y Reintentar trae el texto", async () => {
  let cortar!: (e: Error) => void;
  fuente.dictar = () => new Promise((_, mal) => (cortar = mal));
  let a = await montar("a");
  await a.tocar();
  await correr(5.5);
  await a.tocar();
  await irse(a);
  cortar(new Error("sin conexión"));
  await asentar();
  a = await montar("a");
  assert.equal(a.fase(), "error");
  assert.match(a.avisos.at(-1) ?? "", /sin conexión/);
  fuente.dictar = async (d) => leer(d);
  await a.tocar();
  assert.equal(a.fase(), "libre");
  assert.equal(texto("a"), palabras(10));
});

test("dos chats con audio pendiente: cada uno conserva el suyo", async () => {
  fuente.dictar = falla;
  let a = await montar("a");
  await a.tocar();
  await correr(5.5);
  await irse(a);
  let b = await montar("b");
  assert.equal(b.fase(), "libre");
  await correr(0.1);
  await b.tocar();
  await correr(5.5);
  await b.tocar();
  assert.equal(b.fase(), "error");
  await irse(b);
  fuente.dictar = async (d) => leer(d);
  a = await montar("a");
  assert.equal(a.fase(), "error");
  await a.tocar();
  assert.equal(texto("a"), palabras(10));
  assert.equal(texto("b"), "");
  await irse(a);
  b = await montar("b");
  await b.tocar("descartar");
  assert.equal(b.fase(), "libre");
  assert.equal(texto("b"), "");
});

test("20 minutos sin parar: sale entero, en orden y en audios cortos", async () => {
  const largos: number[] = [];
  fuente.dictar = async (d) => {
    largos.push((d.byteLength - 44) / 32000);
    return leer(d);
  };
  const a = await montar("a");
  await a.tocar();
  await correr(215 * FRASE); // 1204 s
  assert.equal(a.fase(), "grabando", "se cortó sola");
  await a.tocar();
  await asentar();
  mismas(texto("a"), palabras(2150));
  assert.equal(a.listo, 1);
  assert.ok(largos.length > 10 && Math.max(...largos) <= 121, `${largos.length} audios, el más largo de ${Math.max(...largos)} s`);
});

test("una parte que falla no pierde las otras ni las desordena; al parar se reintenta sola", async () => {
  let n = 0;
  fuente.dictar = async (d) => (++n === 2 ? falla() : leer(d));
  const a = await montar("a");
  await a.tocar();
  await correr(40 * FRASE);
  assert.equal(n > 2, true, "siguió con las demás");
  assert.equal(a.fase(), "grabando");
  await a.tocar();
  assert.equal(texto("a"), palabras(400));
});

test("si una parte sigue fallando, lo de antes ya está en la caja; Descartar tira sólo esa", async () => {
  let mala = "";
  let n = 0;
  fuente.dictar = async (d) => {
    const t = leer(d);
    if (++n === 2) mala = t;
    return t === mala ? falla() : t;
  };
  const a = await montar("a");
  await a.tocar();
  await correr(40 * FRASE);
  await a.tocar();
  assert.equal(a.fase(), "error");
  const antes = palabras(400).slice(0, palabras(400).indexOf(mala)).trim();
  assert.ok(antes);
  assert.equal(texto("a"), antes);
  await a.tocar("descartar");
  assert.equal(a.fase(), "libre");
  assert.equal(texto("a"), palabras(400).replace(`${mala} `, ""));
});

test("sin un solo silencio: corta igual, con solape, y no pierde ni repite palabras", async () => {
  habla = (t) => (Math.floor(t / 0.7) + 2000) / 10000;
  const enteras: string[] = [];
  fuente.dictar = async (d) => {
    // Las palabras del borde llegan cortadas: el transcriptor no las dice.
    const t = leer(d).split(" ").filter((x) => x.startsWith("p")).join(" ");
    enteras.push(t);
    return t;
  };
  const a = await montar("a");
  await a.tocar();
  await correr(300);
  await a.tocar();
  assert.ok(enteras.length >= 3, `${enteras.length} partes`);
  const dichas = texto("a").split(" ").map((x) => Number(x.slice(1)));
  assert.deepEqual(dichas, Array.from({ length: dichas.length }, (_, i) => dichas[0] + i));
  assert.ok(dichas.length > 425);
});

test("si el navegador no deja grabar dos a la vez: el audio largo se parte al transcribir y sale entero", async () => {
  sinSegundo = true;
  const largos: number[] = [];
  fuente.dictar = async (d) => {
    largos.push((d.byteLength - 44) / 32000);
    return leer(d);
  };
  const a = await montar("a");
  await a.tocar();
  await correr(110 * FRASE); // 616 s
  await a.tocar();
  mismas(texto("a"), palabras(1100));
  assert.ok(largos.length > 1 && Math.max(...largos) <= 300);
});

test("el micrófono se corta solo (una llamada): lo grabado se transcribe", async () => {
  const a = await montar("a");
  await a.tocar();
  await correr(5.5);
  vivos[0].stop();
  await asentar();
  assert.equal(a.fase(), "libre");
  assert.equal(texto("a"), palabras(10));
});

test("cerrar la app con un audio pendiente, o grabando: al abrir de nuevo está en su chat", async () => {
  const otraVez = async (n: number) => (await import(`../src/hilo/dictado-chat.ts?arranque=${n}`)) as typeof import("../src/hilo/dictado-chat.ts");
  fuente.dictar = falla;
  const a = await montar("a");
  await a.tocar();
  await correr(5.5);
  await a.tocar();
  const b = await montar("b");
  await b.tocar();
  await correr(FRASE * 4);
  // Lo que hay en disco en este momento, como si lo hubiera dejado otra ventana que ya no está.
  assert.deepEqual([...disco.values()].map((x) => x.clave).sort(), ["a", "b"]);
  const foto = [...disco.values()].map((x) => ({ ...x, vista: "otra" }));
  await a.tocar("descartar");
  await b.tocar();
  await b.tocar("descartar");
  await asentar();
  assert.equal(disco.size, 0, "lo descartado no queda en disco");
  foto.forEach((x) => disco.set(x.id, x));
  const nuevo = await otraVez(1);
  await asentar();
  assert.equal(nuevo.faseDe("a"), "error");
  assert.equal(nuevo.faseDe("b"), "error");
  fuente.dictar = async (d) => leer(d);
  await nuevo.reintentar("a");
  await nuevo.reintentar("b");
  await asentar();
  assert.equal(texto("a"), palabras(10));
  assert.match(texto("b"), /p1\d( p\d+){10,}/, "lo grabado hasta 10 s antes de cerrar");
  assert.equal(disco.size, 0);
});

test("cerrar el chat suelta el micrófono y su audio; si se va mientras pide permiso, también", async () => {
  const a = await montar("a");
  await a.tocar();
  await correr(5.5);
  soltarBorrador("a");
  await irse(a);
  assert.equal(texto("a"), "");
  assert.equal(microfonos, 0);
  const b = await montar("b");
  b.botones().at(-1).onClick();
  await irse(b);
  assert.equal(microfonos, 0);
  assert.equal(disco.size, 0);
});
