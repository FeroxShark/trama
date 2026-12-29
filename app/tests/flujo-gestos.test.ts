// Gestos del mapa de flujo (FlujoCanvas.tsx y FlujoCelular.tsx): aviso del final al cortarse, segundo dedo y corte por notificación o giro.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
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

type Oyente = (e: unknown) => void;
function crearEmisor() {
  const mapa = new Map<string, Set<Oyente>>();
  return {
    addEventListener(tipo: string, fn: Oyente) {
      let s = mapa.get(tipo);
      if (!s) mapa.set(tipo, (s = new Set()));
      s.add(fn);
    },
    removeEventListener(tipo: string, fn: Oyente) {
      mapa.get(tipo)?.delete(fn);
    },
    emitir(tipo: string, e: object = {}) {
      for (const fn of [...(mapa.get(tipo) ?? [])]) fn({ type: tipo, ...e });
    },
    cuantos(tipo?: string) {
      if (tipo) return mapa.get(tipo)?.size ?? 0;
      let total = 0;
      for (const s of mapa.values()) total += s.size;
      return total;
    },
  };
}

const win = crearEmisor();
const doc = Object.assign(crearEmisor(), { documentElement: {}, getElementsByClassName: () => [], hidden: false });
const esconder = () => {
  doc.hidden = true;
  doc.emitir("visibilitychange");
  doc.hidden = false;
  doc.emitir("visibilitychange");
};
let rafId = 0;
const rafs = new Map<number, FrameRequestCallback>();
Object.assign(globalThis, {
  window: Object.assign(globalThis, {
    addEventListener: win.addEventListener,
    removeEventListener: win.removeEventListener,
  }),
  addEventListener: win.addEventListener,
  removeEventListener: win.removeEventListener,
  document: doc,
  location: { search: "", hash: "" },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: (cb: FrameRequestCallback) => {
    const id = ++rafId;
    rafs.set(id, cb);
    return id;
  },
  cancelAnimationFrame: (id: number) => void rafs.delete(id),
});

const { arrastrar } = await import("../src/hilo/flujo/FlujoCanvas.tsx");
const { seguirDedo } = await import("../src/hilo/flujo/FlujoCelular.tsx");

test("FlujoCanvas.arrastrar: cortado por lo que sea avisa su final una sola vez, e ignora otro puntero y el foco", () => {
  rafs.clear();
  const baseWin = win.cuantos();
  const baseDoc = doc.cuantos();
  const aplicados: number[] = [];
  const sueltas: boolean[] = [];
  const limpiar = arrastrar(
    () => {},
    (e) => aplicados.push(e.clientX),
    (cancelado) => sueltas.push(cancelado),
    1,
  );
  assert.equal(typeof limpiar, "function", "tiene que devolver cómo cortarlo");

  // Un segundo puntero no corta el arrastre del primero.
  win.emitir("pointermove", { pointerId: 2, clientX: 999 });
  win.emitir("pointerup", { pointerId: 2, clientX: 999 });
  assert.deepEqual(sueltas, []);
  assert.equal(rafs.size, 0);

  // El puntero propio agenda el cuadro; al cortarlo (otro dedo, desmontar) se saca todo y se avisa.
  win.emitir("pointermove", { pointerId: 1, clientX: 40 });
  assert.equal(rafs.size, 1);
  limpiar();
  assert.equal(rafs.size, 0);
  assert.equal(win.cuantos(), baseWin, "no pueden quedar oyentes pegados en window");
  win.emitir("pointerup", { pointerId: 1, clientX: 40 });
  limpiar();
  assert.deepEqual(aplicados, []);
  assert.deepEqual(sueltas, [true], "avisa que terminó, y una sola vez");

  // El foco se va también por cosas que no levantan el dedo: no corta. Esconder la ventana, sí.
  arrastrar(
    () => {},
    () => {},
    (cancelado) => sueltas.push(cancelado),
    5,
  );
  win.emitir("blur");
  assert.deepEqual(sueltas, [true]);
  esconder();
  assert.deepEqual(sueltas, [true, true]);
  assert.equal(win.cuantos(), baseWin);
  assert.equal(doc.cuantos(), baseDoc);
});

test("FlujoCelular.seguirDedo: ignora un segundo dedo y corta con velocidad 0 ante notificación, ventana escondida o giro de pantalla", () => {
  const baseWin = win.cuantos();
  const baseDoc = doc.cuantos("visibilitychange");
  const el = crearEmisor();
  const eventos: { tipo: string; corto?: boolean; v?: number; dy?: number }[] = [];
  const mano = {
    current: {
      tomar: () => eventos.push({ tipo: "tomar" }),
      llevar: (dy: number) => eventos.push({ tipo: "llevar", dy }),
      soltar: (corto: boolean, v: number) => eventos.push({ tipo: "soltar", corto, v }),
    },
  };
  const quitar = seguirDedo(el as unknown as HTMLElement, null, 1, mano);
  const toque = (id: number, x: number, y: number) => ({ identifier: id, clientX: x, clientY: y });
  const empezarArrastre = (id: number) => {
    el.emitir("touchstart", { touches: [toque(id, 100, 100)], target: { closest: () => true } });
    el.emitir("touchmove", { touches: [toque(id, 100, 130)], cancelable: true, preventDefault() {} });
    el.emitir("touchmove", { touches: [toque(id, 100, 200)], cancelable: true, preventDefault() {} });
  };

  // Un segundo dedo que se levanta no corta el arrastre del primero.
  empezarArrastre(1);
  el.emitir("touchend", { touches: [toque(1, 100, 200)], changedTouches: [toque(2, 200, 200)] });
  assert.equal(eventos.filter((e) => e.tipo === "soltar").length, 0, "soltar otro dedo no tiene que cortar el gesto");
  el.emitir("touchend", { touches: [], changedTouches: [toque(1, 100, 200)] });
  assert.equal(eventos.filter((e) => e.tipo === "soltar").length, 1);

  // Notificación (`touchcancel`): corta y no empuja con la velocidad del dedo.
  eventos.length = 0;
  empezarArrastre(3);
  el.emitir("touchcancel", { touches: [], changedTouches: [toque(3, 100, 200)] });
  assert.deepEqual(eventos.at(-1), { tipo: "soltar", corto: true, v: 0 });

  // Perder el foco no lo corta; esconder la ventana sin `touchcancel`, sí.
  eventos.length = 0;
  empezarArrastre(4);
  win.emitir("blur");
  assert.equal(eventos.at(-1)?.tipo, "llevar");
  esconder();
  assert.deepEqual(eventos.at(-1), { tipo: "soltar", corto: true, v: 0 });

  // Giro del teléfono (`resize`) a mitad de arrastre: corta el gesto para no usar el alto viejo.
  eventos.length = 0;
  empezarArrastre(5);
  win.emitir("resize");
  assert.deepEqual(eventos.at(-1), { tipo: "soltar", corto: true, v: 0 });

  quitar();
  assert.equal(el.cuantos(), 0);
  assert.equal(doc.cuantos("visibilitychange"), baseDoc);
  assert.equal(win.cuantos(), baseWin);
});
