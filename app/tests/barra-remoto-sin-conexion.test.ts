// La barra no ofrece ni ejecuta nada que necesite la conexión sobre un worker de otra máquina que no está «conectada»
// (como la fila y la vista abierta): ni la tecla «c», ni `cerrables`, ni el menú del clic derecho, ni el Integrar de los
// avisos del chat, ni el Settle de su líder. Sin DOM: se llama a `Barra()` con unos hooks de mentira que guardan el
// estado y corren los efectos, y se mira el árbol de elementos que devuelve (las filas, el menú, la vista).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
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
    if (/\.(png|svg|jpg|webp|woff2?)$/.test(url)) return { format: "module", source: "export default '';", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

// El navegador de mentira: lo justo para que corran los efectos de la barra.
const teclas = new Set<(e: unknown) => void>();
const nada = () => {};
const elemento = { style: { setProperty: nada, removeProperty: nada }, dataset: {}, setAttribute: nada, removeAttribute: nada, classList: { add: nada, remove: nada, toggle: nada }, addEventListener: nada, removeEventListener: nada, appendChild: nada, querySelector: () => null, querySelectorAll: () => [] };
const global = globalThis as unknown as Record<string, unknown>;
Object.assign(global, {
  window: globalThis,
  addEventListener: (t: string, f: (e: unknown) => void) => void (t === "keydown" && teclas.add(f)),
  removeEventListener: (t: string, f: (e: unknown) => void) => void (t === "keydown" && teclas.delete(f)),
  matchMedia: () => ({ matches: false, addEventListener: nada, removeEventListener: nada }),
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: nada,
  location: { search: "", hash: "" },
  localStorage: { getItem: () => null, setItem: nada, removeItem: nada },
  innerWidth: 1400,
  innerHeight: 900,
  document: { ...elemento, documentElement: elemento, body: elemento, head: elemento, activeElement: null, hidden: false, visibilityState: "visible", getElementById: () => null, getElementsByClassName: () => [], createElement: () => ({ ...elemento }), hasFocus: () => true },
  ResizeObserver: class { observe() {} disconnect() {} unobserve() {} },
});

// ── Hooks de mentira (antes de importar nada que use React) ──
type Celda = { v?: unknown; deps?: unknown[]; limpiar?: unknown };
let celdas: Celda[] = [];
let i = 0;
let sucio = false;
let efectos: (() => void)[] = [];
const celda = () => (celdas[i] ??= {}) && celdas[i++];
const cambiaron = (a: unknown[] | undefined, b: unknown[] | undefined) => !a || !b || a.length !== b.length || a.some((x, n) => !Object.is(x, b[n]));
const memo = (f: () => unknown, deps?: unknown[]) => {
  const c = celda();
  if (cambiaron(c.deps, deps)) Object.assign(c, { v: f(), deps });
  return c.v;
};
const efecto = (f: () => unknown, deps?: unknown[]) => {
  const c = celda();
  if (!cambiaron(c.deps, deps)) return;
  c.deps = deps;
  efectos.push(() => {
    if (typeof c.limpiar === "function") c.limpiar();
    c.limpiar = f();
  });
};
const React = createRequire(import.meta.url)("react");
const estado = (inicial: unknown) => {
  const c = celda();
  if (!("v" in c)) c.v = typeof inicial === "function" ? (inicial as () => unknown)() : inicial;
  c.limpiar ??= (x: unknown) => {
    const v = typeof x === "function" ? (x as (a: unknown) => unknown)(c.v) : x;
    if (!Object.is(v, c.v)) [c.v, sucio] = [v, true];
  };
  return [c.v, c.limpiar];
};
Object.assign(React, {
  useState: estado,
  useReducer: (r: (s: unknown, a: unknown) => unknown, inicial: unknown) => {
    const [s, poner] = estado(inicial) as [unknown, (f: (a: unknown) => unknown) => void];
    return [s, (a: unknown) => poner((x) => r(x, a))];
  },
  useRef: (v: unknown) => memo(() => ({ current: v }), []),
  useMemo: memo,
  useCallback: (f: unknown, deps: unknown[]) => memo(() => f, deps),
  useEffect: efecto,
  useLayoutEffect: efecto,
  useInsertionEffect: efecto,
  useId: () => memo(() => `id${i}`, []),
  useContext: (c: { _currentValue: unknown }) => c._currentValue,
  useSyncExternalStore: (suscribir: (f: () => void) => () => void, leer: () => unknown) => {
    efecto(() => suscribir(() => (sucio = true)), [suscribir]);
    return leer();
  },
});

const { fuente } = await import("../src/datos/fuente.ts");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { control } = await import("../src/barra/control.ts");
const { VERSION } = await import("../src/datos/contrato.ts");
type Maquinas = import("../src/datos/fuente.ts").Maquinas;
type EstadoMaquina = import("../src/datos/fuente.ts").EstadoMaquina;
type Hilo = import("../src/datos/contrato.ts").Hilo;
type Lider = import("../src/datos/contrato.ts").Lider;

const ahora = Math.floor(Date.now() / 1000);
const hilo = (over: Partial<Hilo> = {}): Hilo =>
  ({
    id: "pc:c-1", proyecto: "trama", tarea: "migrar el índice", modelo: "claude-sonnet-5-5", effort: "high", origen: "app",
    jefe: null, jefe_id: null, jefe_maquina: "laptop", maquina: "pc", sigue_de: null, estado: "listo", en_cola: false,
    inicio: ahora - 600, duracion_s: 60, puesto: "trama@2", rama: "pa/trama/x", commits: 2, decision: null, decision_nada: null,
    resultado: null, archivado: null, leer: false, cache_vence: null, cache_ttl_s: null, cache_frio: null, ...over,
  }) as unknown as Hilo;
const remoto = hilo();
const local = hilo({ id: "c-2", maquina: undefined, jefe_maquina: undefined });
// La barra sólo lista lo terminado que pide algo (el resto se pliega): para el teclado y el menú, una decisión.
const aLaVista = (h: Hilo): Hilo => ({ ...h, estado: "decision" });

let datos: { hilos: Hilo[]; lideres: Lider[]; maquina: EstadoMaquina };
const pedidos: string[] = [];
const maquinas = (): Maquinas => ({ esta: { id: "laptop", nombre: "Laptop" }, otras: [{ id: "pc", nombre: "PC", estado: datos.maquina }] });
let emitir: (m: Maquinas) => void = nada;
Object.assign(fuente, {
  hilos: async () => ({ version: VERSION, hilos: datos.hilos }),
  hilosGuardados: async () => null,
  lideres: async () => ({ version: VERSION, lideres: datos.lideres }),
  maquinas: async () => maquinas(),
  alCambiarMaquinas: (f: typeof emitir) => ((emitir = f), nada),
  cerrar: async (h: Hilo) => void pedidos.push(`cerrar ${h.id}`),
  parar: async (h: Hilo) => void pedidos.push(`parar ${h.id}`),
  marcarLeido: nada,
});

const { Barra } = await import("../src/barra/Barra.tsx");
cambiarIdioma("es");

// ── Montar y mirar ──
type Nodo = { type?: unknown; props: Record<string, any> };
let arbol: unknown;
async function pintar() {
  for (let n = 0; n < 50; n++) {
    [i, sucio] = [0, false];
    arbol = Barra();
    const pendientes = efectos;
    efectos = [];
    for (const f of pendientes) f();
    await new Promise((r) => setImmediate(r));
    if (!sucio && efectos.length === 0) return;
  }
  assert.fail("la barra no se asienta");
}
function* nodos(x: unknown): Generator<Nodo> {
  if (Array.isArray(x)) for (const y of x) yield* nodos(y);
  else if (x && typeof x === "object" && "$$typeof" in x && "props" in x) {
    yield x as Nodo;
    for (const v of Object.values((x as Nodo).props)) yield* nodos(v);
  } else if (x && typeof x === "object" && Object.getPrototypeOf(x) === Object.prototype) {
    // Los nodos que viajan adentro de un objeto (los paneles acoplables).
    for (const v of Object.values(x)) yield* nodos(v);
  }
}
const buscar = (f: (p: Record<string, any>) => boolean) => [...nodos(arbol)].find((n) => f(n.props))?.props;
/** La lista por carpetas (`ListaGrupos`), con lo que la barra le pasa. Si no está, la prueba mira otra cosa: falla acá. */
const lista = () => buscar((p) => "vivos" in p && "demas" in p) ?? assert.fail("la barra no dibuja la lista por carpetas");
/** Dónde está el cursor del teclado: el id que la barra le pasa a la lista (un chat suelto es su botón de worker). */
const cursor = (): string | null => {
  const p = lista();
  assert.ok("cursor" in p, "la lista no recibe el cursor");
  return p.cursor;
};
/** Los botones que la lista le pone a la fila de un worker: los de `AccionesWorker`, o `null` si no ofrece ninguno. */
function botones(id: string): { salida: string; como: string; alCerrar: (id: string) => void } | null {
  const p = lista();
  for (const g of [...p.vivos, ...p.demas]) {
    const suelto = g.sueltos.find((s: any) => s.item.h.id === id)?.item;
    const fria = g.frias.find((e: any) => e.rama.vivas.some((it: any) => it.h.id === id));
    if (!suelto && !fria) continue;
    const dibujo = suelto ? p.accionesSuelta(suelto) : p.acciones(fria, fria.rama.vivas.find((it: any) => it.h.id === id));
    return ([...nodos(dibujo)].find((n) => "salida" in n.props)?.props as any) ?? null;
  }
  return assert.fail(`${id} no está en la lista`);
}

async function montar(maquina: EstadoMaquina, hilos: Hilo[], lideres: Lider[] = []) {
  for (const c of celdas) if (typeof c.limpiar === "function" && c.deps) c.limpiar();
  [celdas, efectos] = [[], []];
  teclas.clear();
  datos = { hilos, lideres, maquina };
  pedidos.length = 0;
  await pintar();
  emitir(maquinas());
  await pintar();
}
async function tecla(key: string) {
  for (const f of [...teclas]) f({ key, target: {}, preventDefault: nada, stopPropagation: nada, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false });
  await pintar();
}
/** El cursor a la fila de ese hilo, con la flecha. */
async function irA(id: string) {
  for (let n = 0; n < 6 && cursor() !== id; n++) await tecla(n < 3 ? "ArrowDown" : "ArrowUp");
  assert.equal(cursor(), id);
}
async function menu(id: string) {
  const fila = { dataset: { fila: id }, querySelector: () => null };
  buscar((p) => typeof p.onContextMenu === "function")!.onContextMenu({ target: { closest: (s: string) => (s === "[data-fila]" ? fila : null) }, clientX: 1, clientY: 1, preventDefault: nada });
  await pintar();
  return buscar((p) => Array.isArray(p.items) && !!p.nivel)!.items as { clave: string; alElegir: () => void }[];
}
const claves = async (id: string) => (await menu(id)).map((x) => x.clave);
/** Lo que recibe la vista del chat para sus avisos (la lista también tiene un `integrar`, pero es la cuenta de ramas). */
const integrar = () => buscar((p) => typeof p.integrar?.puede === "function")!.integrar as { puede: (id: string) => boolean; hacer: (id: string) => Promise<void> };

const SIN_MANDO = ["sinConexion", "conectando", "soloLectura"] as const;

for (const maquina of SIN_MANDO) {
  test(`${maquina}: «c» no hace nada ni mueve el cursor`, async () => {
    await montar(maquina, [aLaVista(remoto), aLaVista(local)]);
    await irA(remoto.id);
    await tecla("c");
    assert.equal(cursor(), remoto.id);
    assert.deepEqual(pedidos, []);
  });

  test(`${maquina}: no está en cerrables, ni se cierra por ahí`, async () => {
    await montar(maquina, [aLaVista(remoto), aLaVista(local)]);
    assert.deepEqual(control.actual!.cerrables(), [local.id]);
    control.actual!.cerrar(remoto.id);
    await pintar();
    assert.deepEqual(pedidos, []);
  });

  test(`${maquina}: el menú sólo ofrece lo que no necesita conexión`, async () => {
    for (const estadoHilo of ["decision", "trabajando"] as const) {
      await montar(maquina, [hilo({ estado: estadoHilo }), aLaVista(local)]);
      assert.deepEqual(await claves(remoto.id), ["renombrar", "copiar"], estadoHilo);
    }
  });

  test(`${maquina}: los avisos del chat no ofrecen Integrar`, async () => {
    await montar(maquina, [remoto, local]);
    assert.equal(integrar().puede(remoto.id), false);
    await integrar().hacer(remoto.id);
    assert.deepEqual(pedidos, []);
    assert.equal(integrar().puede(local.id), true);
  });

  test(`${maquina}: la fila de la lista no ofrece Integrar, y el botón que ya estaba no lo ejecuta`, async () => {
    await montar("conectada", [aLaVista(remoto), aLaVista(local)]);
    const viejo = botones(remoto.id)!;
    assert.deepEqual([viejo.salida, viejo.como], ["settle", "integrar"]);
    datos.maquina = maquina;
    emitir(maquinas());
    await pintar();
    assert.equal(botones(remoto.id), null);
    assert.equal(botones(local.id)?.como, "integrar");
    viejo.alCerrar(remoto.id);
    await pintar();
    assert.deepEqual(pedidos, []);
  });
}

test("el menú abierto cuando se corta la conexión no ejecuta lo que ya ofrecía", async () => {
  await montar("conectada", [hilo({ estado: "trabajando" })]);
  const parar = (await menu(remoto.id)).find((x) => x.clave === "parar")!;
  datos.maquina = "sinConexion";
  emitir(maquinas());
  await pintar();
  assert.deepEqual((buscar((p) => Array.isArray(p.items) && !!p.nivel)!.items as { clave: string }[]).map((x) => x.clave), ["renombrar", "copiar"]);
  parar.alElegir();
  await pintar();
  assert.deepEqual(pedidos, []);
});

test("el Settle del líder no archiva el worker remoto sin conexión", async () => {
  const lider = { id: "sid-1", nombre: "ana", proyecto: "trama", titulo: "Opus 5.5", actividad: ahora - 60, creado: ahora - 900, cache_ttl_s: 3600, cache_vence: ahora + 900, origen: "terminal", pid: 1, vivo: true, ocupado: false, modelo: "claude-opus-5-5", effort: null, inferido: "trama" } as unknown as Lider;
  const suyo = (h: Hilo) => ({ ...h, origen: "jefe" as const, jefe_id: lider.id, jefe: "ana" });
  await montar("sinConexion", [suyo(remoto), suyo(local)], [lider]);
  buscar((p) => typeof p.alSettleLider === "function")!.alSettleLider(lider.id);
  await pintar();
  assert.deepEqual(pedidos, [`cerrar ${local.id}`]);
});

for (const [que, maquina, x] of [["conectada", "conectada", remoto], ["fila local con la otra caída", "sinConexion", local]] as const) {
  test(`${que}: queda como hoy`, async () => {
    await montar(maquina, [x]);
    assert.equal(integrar().puede(x.id), true);
    await montar(maquina, [aLaVista(x)]);
    assert.deepEqual(control.actual!.cerrables(), [x.id]);
    assert.ok((await claves(x.id)).includes("settle"));
    await montar(maquina, [aLaVista(x)]);
    await irA(x.id);
    await tecla("c");
    assert.deepEqual(pedidos, [`cerrar ${x.id}`]);
  });
}
