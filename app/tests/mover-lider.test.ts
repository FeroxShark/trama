// Mover un líder de carpeta (`src/barra/mover-logica.ts` + `armarArbol`): la asignación del usuario gana sobre el cwd y el primer
// worker, persiste, mover a la carpeta de origen la borra, y el menú «Mover a proyecto…» lista las carpetas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { armarArbol } from "../src/barra/arbol.ts";
import { armarArrastre, CARPETAS, type Movida } from "../src/barra/arrastre.ts";
import { asignacionAlMover, carpetaDeLiderNuevo, carpetasParaMover, esOtraCarpeta, lideresUbicados } from "../src/barra/mover-logica.ts";
import { diferir } from "../src/barra/activas.ts";
import { fotoRecientes } from "../src/barra/recientes.ts";
import type { Hilo, Lider } from "../src/datos/contrato.ts";

const AHORA = 2_000_000_000;
const lider = (id: string, proyecto: string, p: Partial<Lider> = {}): Lider => ({
  id,
  nombre: `ana-${id}`,
  proyecto,
  titulo: "Opus 5.5",
  actividad: AHORA - 60,
  creado: AHORA - 3600,
  cache_ttl_s: 3600,
  cache_vence: AHORA + 600,
  origen: "app",
  pid: 1,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: null,
  inferido: proyecto,
  ...p,
});
const worker = (jefe: string, proyecto: string): Hilo =>
  ({ id: `20261003-100000-${jefe}`, proyecto, tarea: "t", estado: "trabajando", inicio: AHORA - 100, jefe_id: jefe, commits: 0, rama: null }) as unknown as Hilo;

test("lo movido a mano gana sobre el cwd (inferido) y sobre el primer worker", () => {
  const l = lider("a", "atlas");
  const w = worker("a", "atlas");
  assert.equal(armarArbol([w], { lideres: [l], ahora: AHORA }).lideres.get("a")!.proyecto, "atlas");
  const movido = armarArbol([w], { lideres: [l], mover: new Map([["a", "trama"]]), ahora: AHORA });
  assert.equal(movido.lideres.get("a")!.proyecto, "trama");
  // Sus workers se ven bajo el líder, en la carpeta nueva.
  const carpeta = movido.carpetas.find((g) => g.proyecto === "trama")!;
  assert.ok(carpeta, "la carpeta nueva existe");
  const rama = [...carpeta.ramas, ...carpeta.espera, ...carpeta.dormidos].find((r) => r.lider?.id === "a")!;
  assert.ok(rama, "el líder está en la carpeta nueva");
  assert.equal([...rama.vivas, ...rama.viejas].length, 1, "su worker cuelga de él");
  assert.equal(movido.carpetas.find((g) => g.proyecto === "atlas"), undefined);
});

test("persiste: la misma asignación da la misma carpeta en cada armado y no depende de fijadas", () => {
  const l = lider("a", "atlas");
  const mover = new Map([["a", "trama"]]);
  const fijadas = new Map([["a", "atlas"]]);
  for (let i = 0; i < 3; i++) assert.equal(armarArbol([], { lideres: [l], mover, fijadas, ahora: AHORA + i }).lideres.get("a")!.proyecto, "trama");
});

test("mover a la carpeta de origen borra la asignación; a otra, la guarda", () => {
  assert.equal(asignacionAlMover("atlas", "atlas"), null);
  assert.equal(asignacionAlMover("atlas", "trama"), "trama");
  assert.equal(asignacionAlMover(null, "trama"), "trama");
  assert.equal(asignacionAlMover(undefined, "trama"), "trama");
});

test("un arrastre sólo cae en otra carpeta, no en la propia", () => {
  assert.equal(esOtraCarpeta("atlas", "trama"), true);
  assert.equal(esOtraCarpeta("atlas", "atlas"), false);
  assert.equal(esOtraCarpeta("atlas", undefined), false);
});

test("el menú «Mover a proyecto…» lista el home primero, las carpetas por nombre y sin repetidos", () => {
  const nombre = (p: string) => (p === "general" ? "inicio" : p === "omc" ? "Atlas" : p);
  const l = carpetasParaMover({ registro: ["trama", "omc"], enBarra: ["trama", "general", "brote"], ya: "viejo", nombre });
  assert.deepEqual(
    l.map((x) => x.p),
    ["general", "omc", "brote", "trama", "viejo"],
  );
  assert.equal(l[0].texto, "inicio");
  // Dos slugs que se ven igual: queda uno.
  assert.equal(carpetasParaMover({ registro: ["a", "b"], enBarra: [], ya: null, nombre: () => "Igual" }).length, 2);
});

test("carpetaDeLiderNuevo: un líder derivado (de) hereda la carpeta del padre sin ser secuestrado por nuevaEn", () => {
  const carpetaDe = (sid: string) => (sid === "s-b" ? "brote" : undefined);
  assert.equal(carpetaDeLiderNuevo({ nuevaEn: "atlas", de: "s-b", carpetaDe }), "brote");
  assert.equal(carpetaDeLiderNuevo({ nuevaEn: "atlas", carpetaDe }), "atlas");
  assert.equal(carpetaDeLiderNuevo({ deCarpeta: "trama", nuevaEn: "atlas", de: "s-b", carpetaDe }), "trama");
});

// ── El DOM de mentira del arrastre: un árbol con clases, `data-*` y cajas, que contesta los selectores como el navegador ──
type Caja = [top: number, bottom: number];
class Nodo {
  padre: Nodo | null = null;
  isConnected = true;
  clientLeft = 0;
  clientTop = 0;
  scrollLeft = 0;
  scrollTop = 0;
  alBajar: ((e: unknown) => void) | null = null;
  private clases: string[];
  readonly dataset: Record<string, string>;
  private caja: Caja;
  private hijos: Nodo[];
  constructor(clases: string, dataset: Record<string, string>, caja: Caja, hijos: Nodo[] = []) {
    [this.clases, this.dataset, this.caja, this.hijos] = [clases.split(" "), dataset, caja, hijos];
    for (const h of hijos) h.padre = this;
  }
  hasAttribute(n: string) {
    return n.replace("data-", "") in this.dataset;
  }
  setAttribute(n: string, v: string) {
    this.dataset[n.replace("data-", "")] = v;
  }
  removeAttribute(n: string) {
    delete this.dataset[n.replace("data-", "")];
  }
  private simple(sel: string, raiz: Nodo | null): boolean {
    if (sel === ":scope") return this === raiz;
    const partes = sel.match(/\.[\w-]+|\[data-\w+\]/g) ?? [];
    assert.equal(partes.join(""), sel, `el DOM de mentira no entiende «${sel}»`);
    return partes.every((x) => (x[0] === "." ? this.clases.includes(x.slice(1)) : this.hasAttribute(x.slice(1, -1))));
  }
  private cumple(pasos: string[], raiz: Nodo | null): boolean {
    if (!this.simple(pasos.at(-1)!, raiz)) return false;
    const resto = pasos.slice(0, -1);
    if (!resto.length) return true;
    if (resto.at(-1) === ">") return !!this.padre?.cumple(resto.slice(0, -1), raiz);
    for (let n = this.padre; n; n = n.padre) if (n.cumple(resto, raiz)) return true;
    return false;
  }
  matches(sel: string, raiz: Nodo | null = null): boolean {
    return sel.split(",").some((x) => this.cumple(x.trim().split(/\s+/), raiz));
  }
  closest(sel: string): Nodo | null {
    return this.matches(sel) ? this : (this.padre?.closest(sel) ?? null);
  }
  querySelectorAll(sel: string): Nodo[] {
    const todos = (n: Nodo): Nodo[] => n.hijos.flatMap((h) => [h, ...todos(h)]);
    return todos(this).filter((n) => n.matches(sel, this));
  }
  querySelector(sel: string): Nodo | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  getBoundingClientRect() {
    return { left: 0, right: 200, width: 200, top: this.caja[0], bottom: this.caja[1] };
  }
  addEventListener(k: string, fn: (e: unknown) => void) {
    if (k === "pointerdown") this.alBajar = fn;
  }
  removeEventListener() {}
  setPointerCapture() {}
  hasPointerCapture() {
    return false;
  }
  releasePointerCapture() {}
}

/** Agarra `asa` (dentro de `lista`), la lleva hasta `y` y suelta. `arranco`: si hubo arrastre; `destino`: la carpeta resaltada en el camino. */
function arrastrar(lista: Nodo, asa: Nodo, y: number) {
  const oyentes = new Map<string, Set<(e: unknown) => void>>();
  const global = globalThis as { window?: unknown };
  const antes = global.window;
  global.window = {
    addEventListener: (k: string, fn: (e: unknown) => void) => void (oyentes.get(k) ?? oyentes.set(k, new Set()).get(k)!).add(fn),
    removeEventListener: (k: string, fn: (e: unknown) => void) => void oyentes.get(k)?.delete(fn),
  };
  try {
    const soltadas: Movida[] = [];
    const limpiar = armarArrastre(lista as unknown as HTMLElement, { raiz: () => null, linea: () => null, puede: () => true, alSoltar: (m) => soltadas.push(m) });
    const [arriba, abajo] = [asa.getBoundingClientRect().top, asa.getBoundingClientRect().bottom];
    lista.alBajar!({ button: 0, pointerType: "mouse", isPrimary: true, pointerId: 1, clientX: 50, clientY: (arriba + abajo) / 2, target: asa });
    const arranco = (oyentes.get("pointermove")?.size ?? 0) > 0;
    for (const fn of [...(oyentes.get("pointermove") ?? [])]) fn({ pointerId: 1, clientX: 50, clientY: y });
    const marcadas = () => lista.querySelectorAll("[data-destino]").map((n) => n.dataset.proyecto ?? n.querySelector("[data-carpeta]")?.dataset.carpeta);
    const destino = marcadas();
    for (const fn of [...(oyentes.get("pointerup") ?? [])]) fn({ pointerId: 1 });
    assert.deepEqual(marcadas(), [], "al soltar no queda ninguna carpeta resaltada");
    limpiar();
    return { soltadas, arranco, destino };
  } finally {
    global.window = antes;
  }
}

test("armarArrastre: permite arrastrar un líder único de su carpeta hacia otra carpeta, pero no una carpeta única", () => {
  // La vista de un proyecto (`Carpeta`, en Barra.tsx): `.proy` con su `.proy-cab` y sus `.lider`.
  const asa = new Nodo("lider", {}, [20, 44]);
  const nom = new Nodo("proy-nom", { carpeta: "atlas" }, [0, 18]);
  const atlas = new Nodo("proy", { mueve: "atlas", grupo: CARPETAS }, [0, 50], [new Nodo("proy-cab", {}, [0, 18], [nom]), new Nodo("rama", { mueve: "l1", grupo: "lider:atlas" }, [20, 44], [asa])]);
  const trama = new Nodo("proy", {}, [60, 110], [new Nodo("proy-cab", {}, [60, 78], [new Nodo("proy-nom", { carpeta: "trama" }, [60, 78])])]);
  const lista = new Nodo("lista", {}, [0, 200], [atlas, trama]);
  const r = arrastrar(lista, asa, 80);
  assert.deepEqual(r.soltadas, [{ grupo: "lider:atlas", id: "l1", junto: "l1", antes: false, aCarpeta: "trama" }]);
  assert.deepEqual(r.destino, ["trama"]);

  // Carpeta única: no arranca arrastre.
  const sola = arrastrar(lista, nom, 80);
  assert.equal(sola.arranco, false);
  assert.deepEqual(sola.soltadas, []);
});

/** La lista por carpetas (`ListaGrupos.tsx`): «Calientes» con atlas (un chat caliente y uno frío) y «Demás proyectos» con trama, brote y lo de afuera. */
function listaGrupos() {
  const caliente = new Nodo("cal-abrir", { lider: "l1" }, [20, 40]);
  const frio = new Nodo("lp-abrir", { lider: "l2" }, [44, 60]);
  const cab = (proyecto: string, y: number) => new Nodo("gl-cab", { carpeta: proyecto }, [y, y + 18]);
  const cabs = { atlas: cab("atlas", 0), trama: cab("trama", 80), brote: cab("brote", 110), otras: cab("otras", 140) };
  const grupo = (proyecto: string, caja: Caja, hijos: Nodo[]) => new Nodo("gl-proy", { proyecto, mueve: proyecto, grupo: CARPETAS }, caja, hijos);
  const atlas = grupo("atlas", [0, 64], [
    new Nodo("gl-cab-fila", {}, [0, 18], [cabs.atlas]),
    new Nodo("cal-isla", { mueve: "l1", grupo: "caliente:atlas" }, [20, 40], [caliente]),
    new Nodo("lp-fila", { proyecto: "atlas", mueve: "l2", grupo: "lider:atlas" }, [44, 60], [frio]),
  ]);
  const lista = new Nodo("lista", {}, [0, 200], [
    new Nodo("calientes gl", { seccion: "calientes" }, [0, 64], [atlas]),
    new Nodo("lista-plana gl", { seccion: "demas" }, [80, 160], [
      grupo("trama", [80, 100], [new Nodo("gl-cab-fila", {}, [80, 98], [cabs.trama])]),
      grupo("brote", [110, 130], [new Nodo("gl-cab-fila", {}, [110, 128], [cabs.brote])]),
      new Nodo("gl-proy", { proyecto: "otras", fuera: "" }, [140, 160], [new Nodo("gl-cab-fila", {}, [140, 158], [cabs.otras])]),
    ]),
  ]);
  return { lista, caliente, frio, cabs };
}

test("la lista por carpetas: un chat, caliente o frío, se arrastra a otro proyecto aunque esté en la otra parte", () => {
  const { lista, caliente, frio } = listaGrupos();
  const r = arrastrar(lista, caliente, 90);
  assert.deepEqual(r.soltadas, [{ grupo: "caliente:atlas", id: "l1", junto: "l1", antes: false, aCarpeta: "trama" }]);
  assert.deepEqual(r.destino, ["trama"]);
  assert.deepEqual(arrastrar(lista, frio, 120).soltadas, [{ grupo: "lider:atlas", id: "l2", junto: "l2", antes: false, aCarpeta: "brote" }]);
});

test("la lista por carpetas: soltarlo en su proyecto o en lo que no es un proyecto no mueve nada", () => {
  const { lista, caliente, frio } = listaGrupos();
  for (const asa of [caliente, frio])
    for (const y of [10, 150, 190]) {
      const r = arrastrar(lista, asa, y);
      assert.deepEqual([r.arranco, r.soltadas, r.destino], [true, [], []], `${asa.dataset.lider} hasta ${y}`);
    }
});

test("la lista por carpetas: el encabezado ordena proyectos sólo dentro de su parte", () => {
  const { lista, cabs } = listaGrupos();
  assert.deepEqual(arrastrar(lista, cabs.brote, 82).soltadas, [{ grupo: CARPETAS, id: "brote", junto: "trama", antes: true }]);
  // Solo en «Calientes», o lo que no es un proyecto: no arranca.
  for (const cab of [cabs.atlas, cabs.otras]) assert.equal(arrastrar(lista, cab, 120).arranco, false);
});

test("mover un chat recalcula «Recientes»: el destino toma su actividad y la carpeta de origen deja de contarla", () => {
  const ls = [lider("a", "servicios", { actividad: AHORA - 10 }), lider("b", "servicios", { actividad: AHORA - 5000 })];
  const mover = new Map([["a", "trama"]]);
  const carpetas = (lideres: Lider[]) =>
    armarArbol([], { lideres: ls, mover, recientes: fotoRecientes(lideres, [], []), sinActivas: true, ahora: AHORA }).carpetas.map((c) => c.proyecto);
  // Con la carpeta del main, «servicios» empataba con «trama» y ganaba por nombre.
  assert.deepEqual(carpetas(ls), ["servicios", "trama"]);
  assert.deepEqual(carpetas(lideresUbicados(ls, mover, new Map())), ["trama", "servicios"]);
});

test("lideresUbicados: a mano gana a lo fijado, lo fijado al main, y un retirado va a su reemplazo", () => {
  const ls = [lider("a", "general"), lider("b", "general"), lider("c", "viejo"), lider("d", "cauce")];
  const out = lideresUbicados(ls, new Map([["a", "trama"]]), new Map([["a", "brote"], ["b", "brote"]]), new Map([["viejo", "nuevo"]]));
  assert.deepEqual(out.map((l) => l.proyecto), ["trama", "brote", "nuevo", "cauce"]);
  assert.equal(out[3], ls[3]);
});

test("recién movido la lista se reordena aunque el puntero, el foco o el menú sigan encima; arrastrando, no", () => {
  const encima = { mouse: true, foco: true, menu: true };
  assert.equal(diferir(encima), true);
  assert.equal(diferir({ ...encima, movido: true }), false);
  assert.equal(diferir({ movido: true, arrastre: true }), true);
});
