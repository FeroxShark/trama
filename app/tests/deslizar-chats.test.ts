// Transiciones de la lista de chats (`src/barra/deslizar-chats-logica.ts` y `src/barra/deslizar-chats.tsx`): firma de orden, plan FLIP,
// recorte al borde visible, reduced-motion, cero mediciones sin cambio de firma, interrupción a mitad de vuelo, z-index y foco.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import {
  clavesSaltadoras,
  contextoDeslizar,
  entradasFirma,
  firmaTexto,
  margenVista,
  planificarDeslizar,
  type EntradaFirma,
  type Pos,
} from "../src/barra/deslizar-chats-logica.ts";
import type { EntradaPlana } from "../src/barra/lista-plana-logica.ts";
import type { Hilo, Lider } from "../src/datos/contrato.ts";
import { CURVA_SUAVE, DUR } from "../src/movimiento.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("src")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f))
          return next(
            path
              .relative(path.dirname(fileURLToPath(ctx.parentURL)), f)
              .replace(new RegExp("\\\\", "g"), "/")
              .replace(new RegExp("^(?!\\.)"), "./"),
            ctx,
          );
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

const { DeslizarChats } = await import("../src/barra/deslizar-chats.tsx");

const entradaLider = (id: string, proyecto = "atlas"): EntradaPlana => ({
  clave: `lider:${id}`,
  proyecto,
  reciente: 100,
  nombre: id,
  rama: { tipo: "lider", clave: `lider:${id}`, lider: { id } as Lider, vivas: [], viejas: [] },
});

const entradaSuelto = (id: string, proyecto = "atlas"): EntradaPlana => ({
  clave: `suelto:${id}`,
  proyecto,
  reciente: 100,
  nombre: id,
  rama: { tipo: "sueltas", clave: `suelto:${id}`, lider: null, vivas: [{ h: { id } as Hilo, estado: "listo" }], viejas: [] },
});

const mapaPos = (items: [string, number, number, "cal" | "ant"][]) =>
  new Map<string, Pos>(items.map(([k, y, h, bloque]) => [k, { y, h, bloque }]));

const ordenDe = (items: [string, "cal" | "ant"][]): EntradaFirma[] => items.map(([clave, bloque]) => ({ clave, bloque }));

test("entradasFirma y firmaTexto arman la clave por bloque, incluyendo sueltos y grupos plegados en «Por proyecto»", () => {
  const cal = [{ tipo: "lider" as const, c: { lider: { id: "c1" } } }, { tipo: "suelto" as const, x: { item: { h: { id: "s1" } } } }];
  const planas = [entradaLider("a1", "atlas"), entradaLider("b1", "brote"), entradaSuelto("s2", "atlas")];
  const plana = entradasFirma(cal, planas);
  assert.deepEqual(plana, [
    { clave: "l:c1", bloque: "cal" },
    { clave: "s:s1", bloque: "cal" },
    { clave: "l:a1", bloque: "ant" },
    { clave: "l:b1", bloque: "ant" },
    { clave: "s:s2", bloque: "ant" },
  ]);
  assert.equal(firmaTexto(plana), "cal:l:c1\ncal:s:s1\nant:l:a1\nant:l:b1\nant:s:s2");

  // En «Por proyecto» se agrupa por proyecto y un grupo plegado queda afuera de la firma.
  const agrupada = entradasFirma(cal.slice(0, 1), planas, (p) => p === "brote");
  assert.deepEqual(agrupada, [
    { clave: "l:c1", bloque: "cal" },
    { clave: "l:a1", bloque: "ant" },
    { clave: "s:s2", bloque: "ant" },
  ]);
});

test("contextoDeslizar corta la animación ante proyecto, filtro, orden, pliegues propios o cambio de ancho", () => {
  const base = {
    filtro: null as string | null,
    ver: null as string | null,
    modo: "recientes",
    prioridad: true,
    calPlegados: new Set<string>(),
    pliegues: new Set<string>(),
    aperturas: new Map<string, boolean>(),
    angosto: false,
  };
  const c0 = contextoDeslizar(base);
  assert.notEqual(contextoDeslizar({ ...base, filtro: "atlas" }), c0);
  assert.notEqual(contextoDeslizar({ ...base, ver: "necesita" }), c0);
  assert.notEqual(contextoDeslizar({ ...base, modo: "az" }), c0);
  assert.notEqual(contextoDeslizar({ ...base, prioridad: false }), c0);
  assert.notEqual(contextoDeslizar({ ...base, calPlegados: new Set(["c1"]) }), c0);
  assert.notEqual(contextoDeslizar({ ...base, pliegues: new Set(["workers:a1"]) }), c0);
  assert.notEqual(contextoDeslizar({ ...base, aperturas: new Map([["chats:atlas", true]]) }), c0);
  assert.notEqual(contextoDeslizar({ ...base, angosto: true }), c0);
  // Pliegues de Carpeta (que no son de Calientes ni ListaPlana) no cortan la transición.
  assert.equal(contextoDeslizar({ ...base, pliegues: new Set(["espera:atlas"]) }), c0);
});

test("clavesSaltadoras distingue el que cambia de bloque y el que salta dentro del mismo bloque", () => {
  const r1 = clavesSaltadoras(
    ordenDe([["l:1", "ant"], ["l:2", "ant"], ["l:3", "ant"], ["l:4", "ant"]]),
    ordenDe([["l:3", "cal"], ["l:1", "ant"], ["l:2", "ant"], ["l:4", "ant"]]),
  );
  assert.deepEqual([...r1.cambioBloque], ["l:3"]);
  assert.deepEqual([...r1.saltan], ["l:3"]);

  // Dentro del mismo bloque: l:4 sube al puesto 1; l:1..l:3 conservan su orden relativo.
  const r2 = clavesSaltadoras(
    ordenDe([["l:1", "ant"], ["l:2", "ant"], ["l:3", "ant"], ["l:4", "ant"]]),
    ordenDe([["l:4", "ant"], ["l:1", "ant"], ["l:2", "ant"], ["l:3", "ant"]]),
  );
  assert.deepEqual([...r2.cambioBloque], []);
  assert.deepEqual([...r2.saltan], ["l:4"]);

  // Intercambio de dos: el que sube queda encima.
  const r3 = clavesSaltadoras(
    ordenDe([["l:1", "cal"], ["l:2", "cal"]]),
    ordenDe([["l:2", "cal"], ["l:1", "cal"]]),
  );
  assert.deepEqual([...r3.saltan], ["l:2"]);
});

test("planificarDeslizar: chat de Anteriores sube a Calientes (desde vacío), bloque baja y vecinos cierran el hueco", () => {
  const plan = planificarDeslizar({
    antesOrden: ordenDe([["l:1", "ant"], ["l:2", "ant"], ["l:3", "ant"], ["l:4", "ant"]]),
    despuesOrden: ordenDe([["l:3", "cal"], ["l:1", "ant"], ["l:2", "ant"], ["l:4", "ant"]]),
    antesPos: mapaPos([
      ["l:1", 100, 36, "ant"],
      ["l:2", 136, 36, "ant"],
      ["l:3", 172, 36, "ant"],
      ["l:4", 208, 36, "ant"],
    ]),
    despuesPos: mapaPos([
      ["l:3", 96, 60, "cal"],
      ["l:1", 200, 36, "ant"],
      ["l:2", 236, 36, "ant"],
      ["l:4", 272, 36, "ant"],
    ]),
    rangoMedidoAntes: { min: 0, max: 3 },
    bloqueAnteriores: { antes: 64, despues: 164 },
    ventana: { arriba: 0, alto: 800 },
    reducir: false,
  });

  assert.equal(plan.apareceCalientes, true);
  assert.equal(plan.dyBloqueAnteriores, -100);
  assert.equal(plan.elevarBloqueAnteriores, false);
  const por = new Map(plan.chats.map((c) => [c.clave, c]));
  // l:3 viaja desde 172 hasta 96 (dy = +76), por encima de todos (capa 2).
  assert.deepEqual(por.get("l:3"), { clave: "l:3", dy: 76, fundir: false, capa: 2 });
  // l:1 y l:2 acompañan a .lista-plana sin transform propio (200 - 100 = 100).
  assert.equal(por.has("l:1"), false);
  assert.equal(por.has("l:2"), false);
  // l:4 cierra el hueco de 36 px dentro de .lista-plana (272 - 100 + 36 = 208).
  assert.deepEqual(por.get("l:4"), { clave: "l:4", dy: 36, fundir: false, capa: 0 });
});

test("planificarDeslizar: al fijar, el chat viaja hasta arriba y «Calientes» baja sin sumar dos veces", () => {
  const antes: EntradaFirma[] = [{ clave: "l:a", bloque: "cal" }, { clave: "l:b", bloque: "cal" }];
  const despues: EntradaFirma[] = [{ clave: "l:b", bloque: "fij" }, { clave: "l:a", bloque: "cal" }];
  const pos = (y: number, bloque: Pos["bloque"]): Pos => ({ y, h: 40, bloque });
  const entrada = {
    antesOrden: antes,
    despuesOrden: despues,
    antesPos: new Map([["l:a", pos(40, "cal")], ["l:b", pos(90, "cal")]]),
    despuesPos: new Map([["l:b", pos(30, "fij")], ["l:a", pos(110, "cal")]]),
    rangoMedidoAntes: null,
    bloqueAnteriores: { antes: null, despues: null },
    bloqueCalientes: { antes: 0, despues: 70 },
    ventana: { arriba: 0, alto: 600 },
    reducir: false,
  };
  const plan = planificarDeslizar(entrada);
  assert.equal(plan.apareceFijados, true);
  assert.equal(plan.dyBloqueCalientes, -70);
  // El fijado sube desde donde estaba, por encima de todo.
  assert.deepEqual(plan.chats.find((c) => c.clave === "l:b"), { clave: "l:b", dy: 60, fundir: false, capa: 2 });
  // El que queda en «Calientes» baja junto con su bloque: no necesita nada propio.
  assert.equal(plan.chats.find((c) => c.clave === "l:a"), undefined);
  // Con menos movimiento no viaja nada.
  const quieto = planificarDeslizar({ ...entrada, reducir: true });
  assert.equal(quieto.dyBloqueCalientes, 0);
  assert.deepEqual(quieto.chats.map((c) => c.dy), [0]);
});

test("planificarDeslizar: chat de Calientes vuelve a Anteriores y sus vecinos suben", () => {
  const plan = planificarDeslizar({
    antesOrden: ordenDe([["l:3", "cal"], ["l:4", "cal"], ["l:1", "ant"], ["l:2", "ant"]]),
    despuesOrden: ordenDe([["l:4", "cal"], ["l:3", "ant"], ["l:1", "ant"], ["l:2", "ant"]]),
    antesPos: mapaPos([
      ["l:3", 96, 60, "cal"],
      ["l:4", 162, 60, "cal"],
      ["l:1", 266, 36, "ant"],
      ["l:2", 302, 36, "ant"],
    ]),
    despuesPos: mapaPos([
      ["l:4", 96, 60, "cal"],
      ["l:3", 200, 36, "ant"],
      ["l:1", 236, 36, "ant"],
      ["l:2", 272, 36, "ant"],
    ]),
    rangoMedidoAntes: { min: 0, max: 3 },
    bloqueAnteriores: { antes: 230, despues: 164 },
    ventana: { arriba: 0, alto: 800 },
    reducir: false,
  });

  assert.equal(plan.apareceCalientes, false);
  assert.equal(plan.dyBloqueAnteriores, 66);
  assert.equal(plan.elevarBloqueAnteriores, true);
  const por = new Map(plan.chats.map((c) => [c.clave, c]));
  // l:4 sube 66 px dentro de Calientes.
  assert.deepEqual(por.get("l:4"), { clave: "l:4", dy: 66, fundir: false, capa: 0 });
  // l:3 arranca en 200 + 66 (bloque) - 170 (propio) = 96 (donde estaba en Calientes).
  assert.deepEqual(por.get("l:3"), { clave: "l:3", dy: -170, fundir: false, capa: 2 });
  // l:1 y l:2 arrancan en 236 + 66 - 36 = 266 y 272 + 66 - 36 = 302.
  assert.deepEqual(por.get("l:1"), { clave: "l:1", dy: -36, fundir: false, capa: 0 });
  assert.deepEqual(por.get("l:2"), { clave: "l:2", dy: -36, fundir: false, capa: 0 });
});

test("planificarDeslizar: lo que estaba fuera de la vista entra desde el borde (no desde 3000 px) y lo invisible no se anima", () => {
  const antesOrden = ordenDe([
    ...Array.from({ length: 10 }, (_, i): [string, "ant"] => [`l:v${i}`, "ant"]),
    ["l:lejos", "ant"],
    ["l:invisible", "ant"],
  ]);
  const despuesOrden = ordenDe([
    ["l:lejos", "cal"],
    ...Array.from({ length: 10 }, (_, i): [string, "ant"] => [`l:v${i}`, "ant"]),
    ["l:invisible", "ant"],
  ]);
  const plan = planificarDeslizar({
    antesOrden,
    despuesOrden,
    // l:lejos no estaba en antesPos (estaba a 3000 px, ni se midió).
    antesPos: mapaPos([["l:v0", 80, 36, "ant"], ["l:invisible", 2900, 36, "ant"]]),
    despuesPos: mapaPos([["l:lejos", 40, 60, "cal"], ["l:v0", 160, 36, "ant"], ["l:invisible", 2980, 36, "ant"]]),
    rangoMedidoAntes: { min: 0, max: 9 },
    bloqueAnteriores: { antes: 44, despues: 124 },
    ventana: { arriba: 0, alto: 600 },
    reducir: false,
  });
  const por = new Map(plan.chats.map((c) => [c.clave, c]));
  // Entra desde el borde inferior visible (600 - 40 = 560), con fundido y encima; jamás 2960 px.
  assert.deepEqual(por.get("l:lejos"), { clave: "l:lejos", dy: 560, fundir: true, capa: 2 });
  // Lo que quedó fuera de la vista antes y después no se anima.
  assert.equal(por.has("l:invisible"), false);

  // Desde arriba (scrolleado a 1000 px): entra desde el borde superior visible (1000 - h).
  const desdeArriba = planificarDeslizar({
    antesOrden: ordenDe([["l:arriba", "ant"], ["l:v0", "ant"], ["l:v1", "ant"]]),
    despuesOrden: ordenDe([["l:v0", "ant"], ["l:v1", "ant"], ["l:arriba", "ant"]]),
    antesPos: mapaPos([["l:v0", 1100, 36, "ant"], ["l:v1", 1136, 36, "ant"]]),
    despuesPos: mapaPos([["l:v0", 1064, 36, "ant"], ["l:v1", 1100, 36, "ant"], ["l:arriba", 1136, 36, "ant"]]),
    rangoMedidoAntes: { min: 1, max: 2 },
    bloqueAnteriores: { antes: 40, despues: 40 },
    ventana: { arriba: 1000, alto: 600 },
    reducir: false,
  });
  const arr = desdeArriba.chats.find((c) => c.clave === "l:arriba");
  assert.deepEqual(arr, { clave: "l:arriba", dy: 1000 - 36 - 1136, fundir: true, capa: 1 });
});

test("planificarDeslizar: con prefers-reduced-motion no hay desplazamiento, sólo un fundido corto en el que cambió", () => {
  const plan = planificarDeslizar({
    antesOrden: ordenDe([["l:1", "ant"], ["l:2", "ant"], ["l:3", "ant"]]),
    despuesOrden: ordenDe([["l:3", "cal"], ["l:1", "ant"], ["l:2", "ant"]]),
    antesPos: mapaPos([["l:1", 100, 36, "ant"], ["l:2", 136, 36, "ant"], ["l:3", 172, 36, "ant"]]),
    despuesPos: mapaPos([["l:3", 96, 60, "cal"], ["l:1", 200, 36, "ant"], ["l:2", 236, 36, "ant"]]),
    rangoMedidoAntes: { min: 0, max: 2 },
    bloqueAnteriores: { antes: 64, despues: 164 },
    ventana: { arriba: 0, alto: 800 },
    reducir: true,
  });
  assert.equal(plan.dyBloqueAnteriores, 0);
  assert.deepEqual(plan.grupos, []);
  assert.deepEqual(plan.chats, [{ clave: "l:3", dy: 0, fundir: true, capa: 0 }]);
});

test("planificarDeslizar: encabezados de grupo en «Por proyecto» acompañan el corrimiento relativo a .lista-plana", () => {
  const plan = planificarDeslizar({
    antesOrden: ordenDe([["l:a1", "ant"], ["l:b1", "ant"]]),
    despuesOrden: ordenDe([["l:a1", "cal"], ["l:b1", "ant"]]),
    antesPos: mapaPos([["l:a1", 120, 36, "ant"], ["l:b1", 190, 36, "ant"]]),
    despuesPos: mapaPos([["l:a1", 80, 60, "cal"], ["l:b1", 234, 36, "ant"]]),
    rangoMedidoAntes: { min: 0, max: 1 },
    bloqueAnteriores: { antes: 80, despues: 160 },
    gruposAntes: new Map([["g:brote", 156]]),
    gruposDespues: new Map([["g:brote", 200]]),
    ventana: { arriba: 0, alto: 800 },
    reducir: false,
  });
  assert.equal(plan.dyBloqueAnteriores, -80);
  // 200 - 80 + 36 = 156 (acompaña el cierre del hueco dentro de .lista-plana).
  assert.deepEqual(plan.grupos, [{ clave: "g:brote", dy: 36 }]);
  assert.equal(margenVista(800), 200);
  assert.equal(margenVista(0), 0);
});

// --- Pruebas de ciclo de vida del componente DeslizarChats con un DOM liviano ---

type MockAnim = {
  frames: Keyframe[];
  opts: KeyframeAnimationOptions;
  cancelada: boolean;
  terminada: boolean;
  finish: () => void;
  cancel: () => void;
  addEventListener: (ev: string, fn: () => void) => void;
};

class MockEl {
  classes = new Set<string>();
  dataset: Record<string, string> = {};
  style: Record<string, string> = { zIndex: "", position: "" };
  children: MockEl[] = [];
  parent: MockEl | null = null;
  top = 0;
  height = 36;
  scrollTop = 0;
  clientHeight = 600;
  mediciones = 0;
  animaciones: MockAnim[] = [];
  enfocadoCon: unknown = null;

  constructor(clases: string[] = [], dataset: Record<string, string> = {}) {
    for (const c of clases) this.classes.add(c);
    this.dataset = dataset;
  }
  get classList() {
    return { contains: (c: string) => this.classes.has(c) };
  }
  append(...els: MockEl[]) {
    for (const e of els) {
      e.parent = this;
      this.children.push(e);
    }
    return this;
  }
  contains(other: unknown): boolean {
    let cur = other as MockEl | null;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parent;
    }
    return false;
  }
  closest(sel: string): MockEl | null {
    const partes = sel.split(",").map((s) => s.trim());
    let cur: MockEl | null = this;
    while (cur) {
      if (partes.some((p) => cur!.matches(p))) return cur;
      cur = cur.parent;
    }
    return null;
  }
  matches(sel: string): boolean {
    if (sel.startsWith(".")) return this.classes.has(sel.slice(1));
    const m = sel.match(/^\[data-([a-z-]+)(?:="([^"]*)")?\]$/);
    if (m) return m[2] === undefined ? m[1] in this.dataset : this.dataset[m[1]] === m[2];
    return false;
  }
  querySelectorAll(sel: string): MockEl[] {
    const selectores = sel.split(/,\s*/);
    const out: MockEl[] = [];
    const walk = (n: MockEl) => {
      for (const c of n.children) {
        if (selectores.some((selector) => {
          const [padre, hijo] = selector.split(" ");
          return hijo ? c.matches(hijo) && c.parent?.closest(padre) : c.matches(padre);
        })) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel: string): MockEl | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  getBoundingClientRect(): DOMRect {
    this.mediciones++;
    return { top: this.top, bottom: this.top + this.height, height: this.height, left: 0, right: 300, width: 300, x: 0, y: this.top, toJSON: () => ({}) } as DOMRect;
  }
  animate(frames: Keyframe[], opts: KeyframeAnimationOptions): Animation {
    const listeners = new Map<string, (() => void)[]>();
    const a: MockAnim = {
      frames,
      opts,
      cancelada: false,
      terminada: false,
      addEventListener(ev, fn) {
        listeners.set(ev, [...(listeners.get(ev) ?? []), fn]);
      },
      finish() {
        a.terminada = true;
        for (const fn of listeners.get("finish") ?? []) fn();
      },
      cancel() {
        a.cancelada = true;
        for (const fn of listeners.get("cancel") ?? []) fn();
      },
    };
    this.animaciones.push(a);
    return a as unknown as Animation;
  }
  focus(opts?: unknown) {
    this.enfocadoCon = opts ?? true;
    (globalThis as unknown as { document: { activeElement: unknown } }).document.activeElement = this;
  }
}

function armarDom(
  cal: { id: string; top: number; h?: number }[],
  ant: { id: string; top: number; h?: number }[],
  antTop = 140,
  scrollTop = 0,
  alto = 600,
) {
  const lista = new MockEl(["lista"]);
  lista.top = 0;
  lista.scrollTop = scrollTop;
  lista.clientHeight = alto;
  const nodos = new Map<string, MockEl>();
  const botones = new Map<string, MockEl>();
  let calCab: MockEl | null = null;
  if (cal.length) {
    const sec = new MockEl(["calientes"]);
    calCab = new MockEl(["cal-cab"]);
    const ul = new MockEl(["cal-lista"]);
    for (const c of cal) {
      const li = new MockEl(["cal-isla"]);
      li.top = c.top - scrollTop;
      li.height = c.h ?? 60;
      const btn = new MockEl(["cal-abrir"], { lider: c.id });
      li.append(btn);
      ul.append(li);
      nodos.set(`l:${c.id}`, li);
      botones.set(c.id, btn);
    }
    sec.append(calCab, ul);
    lista.append(sec);
  }
  let antEl: MockEl | null = null;
  if (ant.length) {
    antEl = new MockEl(["lista-plana"]);
    antEl.top = antTop - scrollTop;
    const ul = new MockEl(["lp-lista"]);
    for (const a of ant) {
      const li = new MockEl(["lp-fila"]);
      li.top = a.top - scrollTop;
      li.height = a.h ?? 36;
      const btn = new MockEl(["lp-abrir"], { lider: a.id });
      li.append(btn);
      ul.append(li);
      nodos.set(`l:${a.id}`, li);
      botones.set(a.id, btn);
    }
    antEl.append(ul);
    lista.append(antEl);
  }
  return { lista, nodos, botones, antEl, calCab };
}

function pasoComponente(
  inst: InstanceType<typeof DeslizarChats>,
  nextProps: ConstructorParameters<typeof DeslizarChats>[0],
  mutarDom: () => void,
) {
  const prevProps = inst.props;
  inst.props = nextProps;
  const snap = inst.getSnapshotBeforeUpdate(prevProps);
  mutarDom();
  inst.componentDidUpdate(prevProps, null, snap);
}

test("DeslizarChats: sin cambio de firma no mide nada; en primera carga, búsqueda, filtro, orden o arrastre tampoco anima", () => {
  const prevDoc = globalThis.document;
  const prevHtml = globalThis.HTMLElement;
  const body = new MockEl(["body"]);
  Object.assign(globalThis, {
    HTMLElement: MockEl,
    document: { activeElement: body, body, documentElement: body },
  });
  try {
    const dom = armarDom([], [{ id: "a", top: 100 }, { id: "b", top: 136 }]);
    const ref = { current: dom.lista as unknown as HTMLElement };
    const orden0 = ordenDe([["l:a", "ant"], ["l:b", "ant"]]);
    const inst = new DeslizarChats({
      lista: ref,
      orden: orden0,
      firma: firmaTexto(orden0),
      contexto: "c0",
      activo: false,
      children: null,
      esReducido: () => false,
    });

    // 1) Primera carga (activo false -> true): no mide ni anima.
    const orden1 = ordenDe([["l:b", "cal"], ["l:a", "ant"]]);
    pasoComponente(inst, { ...inst.props, activo: true, orden: orden1, firma: firmaTexto(orden1) }, () => {});
    assert.equal(dom.lista.mediciones, 0);

    // 2) Redibujo sin cambio de firma: cero llamadas a getBoundingClientRect.
    pasoComponente(inst, { ...inst.props }, () => {});
    assert.equal(dom.lista.mediciones, 0);

    // 3) Cambio de contexto (proyecto, orden, pliegue): no mide ni anima.
    const orden2 = ordenDe([["l:a", "ant"], ["l:b", "ant"]]);
    pasoComponente(inst, { ...inst.props, orden: orden2, firma: firmaTexto(orden2), contexto: "c1" }, () => {});
    assert.equal(dom.lista.mediciones, 0);

    // 4) Buscando o arrastrando (`activo: false`): no mide ni anima.
    pasoComponente(inst, { ...inst.props, orden: orden1, firma: firmaTexto(orden1), activo: false }, () => {});
    assert.equal(dom.lista.mediciones, 0);
  } finally {
    Object.assign(globalThis, { HTMLElement: prevHtml, document: prevDoc });
  }
});

test("DeslizarChats: anima al cambiar de bloque con curva de la casa, sube y limpia z-index, conserva foco y retargetea sin saltar", () => {
  const prevDoc = globalThis.document;
  const prevHtml = globalThis.HTMLElement;
  const body = new MockEl(["body"]);
  const doc = { activeElement: body as unknown, body, documentElement: body };
  Object.assign(globalThis, { HTMLElement: MockEl, document: doc });
  try {
    let dom = armarDom([{ id: "c1", top: 40 }], [{ id: "a1", top: 160 }, { id: "a2", top: 196 }], 124);
    // El usuario tiene el foco del teclado en a2 (en Anteriores).
    doc.activeElement = dom.botones.get("a2")!;

    const ref = { current: dom.lista as unknown as HTMLElement };
    const orden0 = ordenDe([["l:c1", "cal"], ["l:a1", "ant"], ["l:a2", "ant"]]);
    const inst = new DeslizarChats({
      lista: ref,
      orden: orden0,
      firma: firmaTexto(orden0),
      contexto: "c0",
      activo: true,
      children: null,
      esReducido: () => false,
    });

    // a2 sube a Calientes; el botón viejo de a2 se desmontó y el navegador tiró el foco a body.
    const orden1 = ordenDe([["l:a2", "cal"], ["l:c1", "cal"], ["l:a1", "ant"]]);
    let dom1!: ReturnType<typeof armarDom>;
    pasoComponente(inst, { ...inst.props, orden: orden1, firma: firmaTexto(orden1) }, () => {
      dom1 = armarDom([{ id: "a2", top: 40 }, { id: "c1", top: 106 }], [{ id: "a1", top: 226 }], 190);
      // Reusamos el mismo nodo contenedor `.lista` (como hace React al actualizar sus hijos).
      dom.lista.children = dom1.lista.children;
      for (const c of dom.lista.children) c.parent = dom.lista;
      doc.activeElement = body;
    });

    // Foco conservado en el nuevo botón de a2, sin scrollear.
    assert.equal(doc.activeElement, dom1.botones.get("a2"));
    assert.deepEqual(dom1.botones.get("a2")!.enfocadoCon, { preventScroll: true });

    // a2 anima desde 196 hasta 40 (dy = +156) con curva/duración de movimiento.ts y z-index = 2.
    const liA2 = dom1.nodos.get("l:a2")!;
    assert.equal(liA2.animaciones.length, 1);
    assert.deepEqual(liA2.animaciones[0].frames, [{ transform: "translateY(156px)" }, { transform: "none" }]);
    assert.equal(liA2.animaciones[0].opts.duration, DUR.entra);
    assert.equal(liA2.animaciones[0].opts.easing, CURVA_SUAVE);
    assert.equal(liA2.style.zIndex, "2");

    // c1 se corre hacia abajo (-66 px) y .lista-plana también (-66 px).
    const liC1 = dom1.nodos.get("l:c1")!;
    assert.deepEqual(liC1.animaciones[0].frames, [{ transform: "translateY(-66px)" }, { transform: "none" }]);
    assert.equal(liC1.style.zIndex, "");
    assert.deepEqual(dom1.antEl!.animaciones[0].frames, [{ transform: "translateY(-66px)" }, { transform: "none" }]);

    // Interrupción a mitad de vuelo: a2 va visualmente por y = 110 (incluyendo su transform en curso) y ahora a1 también sube.
    liA2.top = 110;
    liC1.top = 75;
    dom1.antEl!.top = 158;
    dom1.nodos.get("l:a1")!.top = 194;
    const orden2 = ordenDe([["l:a1", "cal"], ["l:a2", "cal"], ["l:c1", "cal"]]);
    let dom2!: ReturnType<typeof armarDom>;
    pasoComponente(inst, { ...inst.props, orden: orden2, firma: firmaTexto(orden2) }, () => {
      dom2 = armarDom([{ id: "a1", top: 40 }, { id: "a2", top: 106 }, { id: "c1", top: 172 }], [], 256);
      dom.lista.children = dom2.lista.children;
      for (const c of dom.lista.children) c.parent = dom.lista;
    });

    // Las animaciones previas se cancelaron y su z-index quedó limpio.
    assert.equal(liA2.animaciones[0].cancelada, true);
    assert.equal(liA2.style.zIndex, "");
    // a2 sigue desde 110 hacia 106 (dy = +4 px), sin volver a 196 ni saltar.
    assert.deepEqual(dom2.nodos.get("l:a2")!.animaciones[0].frames, [{ transform: "translateY(4px)" }, { transform: "none" }]);
    // Al terminar la animación nueva, también limpia z-index.
    const liA1 = dom2.nodos.get("l:a1")!;
    assert.equal(liA1.style.zIndex, "2");
    liA1.animaciones[0].finish();
    assert.equal(liA1.style.zIndex, "");

    inst.componentWillUnmount();
  } finally {
    Object.assign(globalThis, { HTMLElement: prevHtml, document: prevDoc });
  }
});

test("DeslizarChats: no mide los 200 chats fuera de la vista (búsqueda binaria + corte al borde)", () => {
  const prevDoc = globalThis.document;
  const prevHtml = globalThis.HTMLElement;
  const body = new MockEl(["body"]);
  Object.assign(globalThis, { HTMLElement: MockEl, document: { activeElement: body, body, documentElement: body } });
  try {
    const muchos = Array.from({ length: 200 }, (_, i) => ({ id: `m${i}`, top: 60 + i * 36 }));
    const dom = armarDom([], muchos, 24, 0, 600);
    const ref = { current: dom.lista as unknown as HTMLElement };
    const orden0 = ordenDe(muchos.map((m): [string, "ant"] => [`l:${m.id}`, "ant"]));
    const inst = new DeslizarChats({
      lista: ref,
      orden: orden0,
      firma: firmaTexto(orden0),
      contexto: "c0",
      activo: true,
      children: null,
      esReducido: () => false,
    });
    const orden1 = ordenDe([["l:m180", "cal"], ...muchos.filter((m) => m.id !== "m180").map((m): [string, "ant"] => [`l:${m.id}`, "ant"])]);
    let dom1!: ReturnType<typeof armarDom>;
    pasoComponente(inst, { ...inst.props, orden: orden1, firma: firmaTexto(orden1) }, () => {
      dom1 = armarDom(
        [{ id: "m180", top: 40 }],
        muchos.filter((m) => m.id !== "m180").map((m, i) => ({ id: m.id, top: 140 + i * 36 })),
        104,
        0,
        600,
      );
      dom.lista.children = dom1.lista.children;
      for (const c of dom.lista.children) c.parent = dom.lista;
    });
    const medidosAntes = [...dom.nodos.values()].filter((n) => n.mediciones > 0).length;
    const medidosDespues = [...dom1.nodos.values()].filter((n) => n.mediciones > 0).length;
    assert.ok(medidosAntes < 40, `midió demasiados antes: ${medidosAntes}`);
    assert.ok(medidosDespues < 40, `midió demasiados después: ${medidosDespues}`);
    // m180 estaba a ~6500 px: entra desde el borde visible (600 - 40 = 560), no desde 6500 px.
    assert.deepEqual(dom1.nodos.get("l:m180")!.animaciones[0].frames, [
      { transform: "translateY(560px)", opacity: 0 },
      { transform: "none", opacity: 1 },
    ]);
  } finally {
    Object.assign(globalThis, { HTMLElement: prevHtml, document: prevDoc });
  }
});

test("DeslizarChats: con prefers-reduced-motion hace sólo un fundido corto (sin transform)", () => {
  const prevDoc = globalThis.document;
  const prevHtml = globalThis.HTMLElement;
  const body = new MockEl(["body"]);
  Object.assign(globalThis, { HTMLElement: MockEl, document: { activeElement: body, body, documentElement: body } });
  try {
    const dom = armarDom([], [{ id: "a1", top: 100 }, { id: "a2", top: 136 }], 64);
    const ref = { current: dom.lista as unknown as HTMLElement };
    const orden0 = ordenDe([["l:a1", "ant"], ["l:a2", "ant"]]);
    const inst = new DeslizarChats({
      lista: ref,
      orden: orden0,
      firma: firmaTexto(orden0),
      contexto: "c0",
      activo: true,
      children: null,
      esReducido: () => true,
    });
    const orden1 = ordenDe([["l:a2", "cal"], ["l:a1", "ant"]]);
    let dom1!: ReturnType<typeof armarDom>;
    pasoComponente(inst, { ...inst.props, orden: orden1, firma: firmaTexto(orden1) }, () => {
      dom1 = armarDom([{ id: "a2", top: 96 }], [{ id: "a1", top: 200 }], 164);
      dom.lista.children = dom1.lista.children;
      for (const c of dom.lista.children) c.parent = dom.lista;
    });
    assert.deepEqual(dom1.nodos.get("l:a2")!.animaciones[0].frames, [{ opacity: 0 }, { opacity: 1 }]);
    assert.equal(dom1.nodos.get("l:a2")!.animaciones[0].opts.duration, DUR.fundido);
    assert.equal(dom1.antEl!.animaciones.length, 0);
    assert.equal(dom1.nodos.get("l:a1")!.animaciones.length, 0);
  } finally {
    Object.assign(globalThis, { HTMLElement: prevHtml, document: prevDoc });
  }
});
