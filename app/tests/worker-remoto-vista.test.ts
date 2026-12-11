// Pedazo 13 (docs/diseno/workers-en-otra-maquina.md §7): la fila de la barra y el detalle del Flow dicen en qué máquina
// corre un encargo remoto (`maquina` + `jefe_maquina`, que sólo pone la capacidad `TRAMA_WORKERS_REMOTOS=1`); sin
// conexión muestran lo guardado y no ofrecen acciones. Sin DOM: react-dom/server, con un hook para los .tsx.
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
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

Object.assign(globalThis, { window: globalThis, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" } });
// En el servidor no hay suscripción: se lee el valor. `suscribirUnaVez` la enciende un momento para que el almacén de
// máquinas se enganche a la fuente falsa de abajo.
let suscribirUnaVez = false;
createRequire(import.meta.url)("react").useSyncExternalStore = (suscribir: (f: () => void) => () => void, leer: () => unknown) => {
  if (suscribirUnaVez) suscribir(() => {})();
  return leer();
};

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { fuente } = await import("../src/datos/fuente.ts");
type Maquinas = import("../src/datos/fuente.ts").Maquinas;
type EstadoMaquina = import("../src/datos/fuente.ts").EstadoMaquina;
type Hilo = import("../src/datos/contrato.ts").Hilo;

let emitir: (m: Maquinas) => void = () => {};
fuente.alCambiarMaquinas = (fn) => {
  emitir = fn;
  return () => {};
};
fuente.maquinas = () => new Promise<Maquinas>(() => {});

const { useMaquinas } = await import("../src/maquinas.ts");
suscribirUnaVez = true;
renderToStaticMarkup(h(function Armar() {
  useMaquinas();
  return null;
}));
suscribirUnaVez = false;
cambiarIdioma("es");

const { Fila } = await import("../src/barra/Fila.tsx");
const { CajonNodo } = await import("../src/hilo/flujo/InspectorNodo.tsx");

/** La laptop mirando a la PC, en el estado que se pida. */
const pc = (estado: EstadoMaquina) => emitir({ esta: { id: "laptop", nombre: "Laptop" }, otras: [{ id: "pc", nombre: "PC", estado }] });

const hilo = (over: Partial<Hilo> = {}): Hilo =>
  ({
    id: "pc:c-1", proyecto: "trama", tarea: "migrar el índice", modelo: "claude-sonnet-5-5", effort: "high", origen: "jefe",
    jefe: "Líder", jefe_id: "sid-laptop", jefe_maquina: "laptop", maquina: "pc", sigue_de: null, estado: "trabajando", en_cola: false,
    inicio: 1_790_000_000, duracion_s: null, puesto: "trama@2", rama: "pa/trama/x", commits: 2, decision: null, decision_nada: null,
    resultado: null, archivado: null, leer: false, cache_vence: null, cache_ttl_s: null, cache_frio: null, ...over,
  }) as unknown as Hilo;
/** Una corrida local: la fila no trae máquina. */
const local = (over: Partial<Hilo> = {}) => hilo({ id: "c-2", maquina: undefined, jefe_maquina: undefined, ...over });

const nada = () => {};
const fila = (x: Hilo, estado: Hilo["estado"] = x.estado, settle: "settle" | "elegir" | null = estado === "murio" ? "elegir" : "settle") =>
  renderToStaticMarkup(h("ul", null, h(Fila, { h: x, estado, cursor: false, activa: false, nuevo: false, error: null, settle, alAbrir: nada, alCerrar: nada, alRetomar: nada })));

const acciones = { alAbrirHilo: nada, alAbrirSub: nada, alCerrarWorker: nada, alRetomarWorker: nada };
const detalle = (x: Hilo, estado: "run" | "error" | "ok" | "queue") =>
  renderToStaticMarkup(h(CajonNodo, { nodo: { id: x.id, tipo: "worker", estado, titulo: "migrar el índice", subtitulo: "", modelo: "Sonnet", contexto: "", tiempo: "4 m", hilo: x }, lider: null, acciones }));

const ACCIONES_FILA = /data-cerrar=|data-quitar|data-retomar|data-integrar/;
const botones = (html: string) => (html.match(/<button[^>]*>.*?<\/button>/g) ?? []).map((b) => b.replace(/<[^>]+>/g, "")).filter(Boolean);

test("conectada: la fila y el detalle dicen en qué máquina corre y conservan sus acciones", () => {
  pc("conectada");
  const f = fila(hilo(), "listo");
  assert.match(f, /class="maq" role="img" aria-label="Corre en PC"/);
  assert.match(f, /Máquina: local \(PC\)/, "el tooltip no puede decir que es de acá");
  assert.match(f, ACCIONES_FILA);
  assert.doesNotMatch(f, /sin conexión/i);
  // En `.l2`: en `.l1`, con la frase tierna de lo que corre, el ícono bajaba a la línea recortada y no se veía.
  assert.match(fila(hilo()), /class="l2"[^>]*><span class="maq"/);

  const d = detalle(hilo(), "run");
  assert.match(d, /class="maq-m" data-maquina="pc">.*?PC<\/span>/);
  assert.deepEqual(botones(d), ["Parar", "Abrir hilo completo"]);
  assert.doesNotMatch(d, /sin conexión/i);
});

test("sin conexión: queda el estado guardado, lo dice con texto e ícono y no ofrece acciones", () => {
  pc("sinConexion");
  const corre = fila(hilo());
  assert.match(corre, /data-maquina="pc"/);
  assert.match(corre, /class="pal" data-maquina-estado="sinConexion">Sin conexión</);
  assert.doesNotMatch(corre, /data-chip-mod/, "el aviso toma el lugar del modelo");
  assert.match(corre, /class="cuando/, "el tiempo guardado sigue");
  assert.doesNotMatch(corre, /hilo-vivo/, "sin noticias no se anima como si corriera");
  for (const [estado, settle] of [["listo", "settle"], ["murio", "elegir"]] as const) assert.doesNotMatch(fila(hilo(), estado, settle), ACCIONES_FILA);
  assert.match(fila(hilo(), "murio"), /data-at="fallo"/, "lo que falló sigue diciendo que falló");

  for (const estado of ["run", "queue", "error", "ok"] as const) {
    const d = detalle(hilo(), estado);
    assert.match(d, /data-maquina="pc"/);
    assert.match(d, /PC sin conexión/);
    assert.match(d, new RegExp(`class="flujo-pill" data-estado="${estado}"`), "el estado guardado");
    assert.deepEqual(botones(d), [], estado);
  }
});

test("conectando y otra versión: no se le manda nada; con otra versión sí se puede abrir a mirar", () => {
  pc("conectando");
  assert.match(fila(hilo()), /data-maquina-estado="conectando">Conectando…</);
  assert.doesNotMatch(fila(hilo(), "listo"), ACCIONES_FILA);
  assert.deepEqual(botones(detalle(hilo(), "run")), []);

  pc("soloLectura");
  assert.match(fila(hilo()), /data-maquina-estado="soloLectura" data-tip="[^"]+">Otra versión · sólo lectura</);
  assert.doesNotMatch(fila(hilo(), "listo"), ACCIONES_FILA);
  const d = detalle(hilo(), "ok");
  assert.match(d, /PC · otra versión · sólo lectura/);
  assert.deepEqual(botones(d), ["Abrir hilo completo"]);
});

test("sin `maquina` en la fila (corrida local) y sin encargo remoto, la vista queda como hoy", () => {
  for (const estado of ["conectada", "sinConexion"] as const) {
    pc(estado);
    for (const x of [local(), local({ jefe_maquina: "laptop" }), hilo({ jefe_maquina: undefined })]) {
      const f = fila(x, "listo");
      assert.doesNotMatch(f, /class="maq|data-maquina|sin conexión/i);
      assert.match(f, ACCIONES_FILA);
      const d = detalle(x, "run");
      assert.doesNotMatch(d, /class="maq|data-maquina|sin conexión/i);
      assert.deepEqual(botones(d), ["Parar", "Abrir hilo completo"]);
    }
  }
});
