// El aviso de copiar (src/copiar.ts): que la imagen copiada lo diga con su miniatura, que si no se pudo diga qué hacer, que dos
// copias seguidas sean un solo aviso y cuándo Ctrl+C copia la foto. Sin DOM: un documento de mentira con lo que toca.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
});

class Nodo {
  className = "";
  textContent = "";
  innerHTML = "";
  src = "";
  alt = "";
  isConnected = false;
  offsetWidth = 200;
  dataset: Record<string, string> = {};
  atributos: Record<string, string> = {};
  hijos: Nodo[] = [];
  style: Record<string, unknown> = { setProperty: (k: string, v: string) => void (this.style[k] = v), removeProperty: (k: string) => void delete this.style[k] };
  setAttribute(k: string, v: string) {
    this.atributos[k] = v;
  }
  removeAttribute(k: string) {
    delete this.atributos[k];
  }
  append(...n: Nodo[]) {
    this.hijos.push(...n);
  }
  replaceChildren(...n: Nodo[]) {
    this.hijos = n;
  }
  buscar(clase: string): Nodo | undefined {
    return this.className === clase ? this : this.hijos.map((h) => h.buscar(clase)).find(Boolean);
  }
}

const cuerpo: Nodo[] = [];
const escrito: unknown[] = [];
let negado = false;
const ventana = { isSecureContext: true, innerWidth: 1366, setTimeout: () => 1 };
const barra = { getBoundingClientRect: () => ({ bottom: 60 }) };
Object.assign(globalThis, {
  location: { search: "?fixtures=0&idioma=es" },
  window: ventana,
  clearTimeout: () => {},
  ClipboardItem: class {
    partes: unknown;
    constructor(partes: unknown) {
      this.partes = partes;
    }
  },
  document: {
    body: { appendChild: (n: Nodo) => ((n.isConnected = true), cuerpo.push(n)) },
    documentElement: {},
    createElement: () => new Nodo(),
    querySelector: (s: string) => (s === ".visor-img" || s === ".visor-img-barra" ? barra : null),
  },
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    language: "es",
    clipboard: {
      write: async (x: unknown) => {
        if (negado) throw new Error("NotAllowedError");
        escrito.push(x);
      },
    },
  },
});

const { copiarImagen, esCopiarFoto } = await import("../src/copiar.ts");

const PNG = { mime: "image/png", datos: "iVBORw0KGgo=" };
const foto = { isConnected: true, getBoundingClientRect: () => ({ left: 200, right: 1000, top: 30 }) } as unknown as HTMLImageElement;
const aviso = () => cuerpo[0]!;
const dice = () => aviso().buscar("copia-texto")?.textContent;

test("se copia: la cápsula lleva la miniatura, «Imagen copiada» y va arriba de la foto, bajo la barra", async () => {
  assert.equal(await copiarImagen(PNG, foto), true);
  assert.equal(escrito.length, 1);
  assert.equal(dice(), "Imagen copiada");
  assert.equal(aviso().buscar("copia-mini")?.src, "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(aviso().atributos.role, "status");
  assert.equal(aviso().dataset.ok, "");
  assert.ok("data-visto" in aviso().atributos);
  assert.equal(aviso().style["--copia-x"], "600px");
  assert.equal(aviso().style["--copia-y"], "72px");
});

test("dos copias seguidas: un solo aviso", async () => {
  await copiarImagen(PNG, foto);
  await copiarImagen(PNG, foto);
  assert.equal(cuerpo.length, 1);
  assert.equal(aviso().hijos.length, 3);
});

test("no se pudo (sin permiso, o por http pelado): lo dice, dice qué hacer y no muestra miniatura", async () => {
  for (const [sinPermiso, seguro] of [[true, true], [false, false]] as const) {
    negado = sinPermiso;
    ventana.isSecureContext = seguro;
    assert.equal(await copiarImagen(PNG, foto), false);
    assert.equal(dice(), "No se pudo copiar la imagen");
    assert.equal(aviso().buscar("copia-detalle")?.textContent, "Descargala con el botón de al lado");
    assert.equal(aviso().buscar("copia-mini"), undefined);
    assert.equal(aviso().dataset.ok, "no");
  }
  negado = false;
  ventana.isSecureContext = true;
});

test("Ctrl+C o Cmd+C sin nada seleccionado copia la foto", () => {
  const e = { key: "c", code: "KeyC", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false };
  assert.equal(esCopiarFoto(e, ""), true);
  assert.equal(esCopiarFoto({ ...e, ctrlKey: false, metaKey: true }, ""), true);
  assert.equal(esCopiarFoto({ ...e, key: "с" }, ""), true, "teclado cirílico: vale el lugar de la tecla");
  assert.equal(esCopiarFoto(e, "un texto marcado"), false);
  assert.equal(esCopiarFoto({ ...e, ctrlKey: false }, ""), false);
  assert.equal(esCopiarFoto({ ...e, shiftKey: true }, ""), false);
  assert.equal(esCopiarFoto({ ...e, altKey: true }, ""), false);
  assert.equal(esCopiarFoto({ ...e, key: "v", code: "KeyV" }, ""), false);
});
