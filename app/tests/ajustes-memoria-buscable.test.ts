// Ajustes > General > «Memoria buscable» (src/paneles/AjustesMemoriaBuscable.tsx): el control lee y escribe por la capa de datos
// real (src/datos/fuente.ts) contra un `window.hilos` falso, y la vista, sin hooks, se pinta en cada estado y se le tocan los botones.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { beforeEach, test } from "node:test";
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

type Config = { activada: boolean; modelo: string; carpetasExtra: string[]; raices: string[] };
const llamadas: { canal: string; x?: unknown }[] = [];
let config: Config;
let estado: unknown;
let reindexar: () => Promise<unknown>;
let guardar: ((x: Partial<Config>) => Promise<unknown>) | null;
const memoria = {
  buscar: async () => ({}),
  estado: async () => (llamadas.push({ canal: "estado" }), estado),
  reindexar: async (x?: unknown) => (llamadas.push({ canal: "reindexar", x }), reindexar()),
  configLeer: async () => (llamadas.push({ canal: "configLeer" }), config),
  configGuardar: async (x: Partial<Config>) => {
    llamadas.push({ canal: "configGuardar", x });
    if (guardar) return guardar(x);
    config = { ...config, ...x };
    return config;
  },
};
const maquinas = {
  leer: async () => ({ esta: { id: "pc", nombre: "Torre" }, otras: [{ id: "lap", nombre: "Dell", fase: "caida" }, { id: "srv", nombre: "Nube", fase: "conectada" }] }),
  alCambiar: () => () => {},
};
Object.assign(globalThis, { location: { search: "?fixtures=0", hash: "" }, window: { hilos: { memoria, maquinas } } });

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { crearControlMemoria, VistaMemoria } = await import("../src/paneles/AjustesMemoriaBuscable.tsx");

const AHORA = 1_800_000_000_000;
const estadoDe = (servicio: Record<string, unknown> = {}, indice: Record<string, unknown> = {}) => ({
  activa: true,
  modelo: "embeddinggemma-300m",
  indice: { documentos: { hilo: 3, memoria: 2, tablero: 4, doc: 5 }, fragmentos: 120, sinVector: 0, ...indice },
  ultima_barrida: AHORA - 5 * 60_000,
  servicio: { activo: true, enCurso: false, pausadoPorJuego: false, modo: "hibrido", ultimoError: null, ultimaPasada: AHORA - 5 * 60_000, motivoGpu: null, pendientes: [], ...servicio },
  embebedor: "listo",
});

beforeEach(() => {
  llamadas.length = 0;
  config = { activada: true, modelo: "embeddinggemma-300m", carpetasExtra: ["/home/x/notas"], raices: [] };
  estado = estadoDe();
  reindexar = async () => ({ ok: true, activa: true });
  guardar = null;
  cambiarIdioma("es");
});

const Dato = ({ nombre, children }: { nombre: string; que: string; children?: unknown }) => h("div", { "data-opc": nombre }, children as never);

async function cargado() {
  const control = crearControlMemoria();
  await control.cargar();
  return control;
}
type Control = ReturnType<typeof crearControlMemoria>;
const props = (control: Control) => ({ v: control.leer(), control, Dato: Dato as never, ahora: AHORA });
const html = (control: Control) => renderToStaticMarkup(h(VistaMemoria, props(control)));
const texto = (control: Control) => html(control).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

type Nodo = { type: unknown; props: Record<string, any> };
/** Los elementos del árbol de la vista que cumplen `pasa` (la vista no usa hooks: se puede llamar como función). */
function nodos(control: Control, pasa: (n: Nodo) => boolean): Nodo[] {
  const salida: Nodo[] = [];
  const andar = (x: unknown) => {
    if (Array.isArray(x)) return x.forEach(andar);
    const n = x as Nodo;
    if (!n || typeof n !== "object" || !n.props) return;
    if (pasa(n)) salida.push(n);
    andar(n.props.children);
  };
  andar(VistaMemoria(props(control)));
  return salida;
}
const uno = (control: Control, atributo: string, valor?: string) => {
  const [n] = nodos(control, (x) => (valor === undefined ? atributo in x.props : x.props[atributo] === valor));
  assert.ok(n, `no está ${atributo}=${valor}`);
  return n;
};
const tic = () => new Promise((r) => setImmediate(r));
const guardados = () => llamadas.filter((l) => l.canal === "configGuardar").map((l) => l.x);

test("apagada: sólo el interruptor y la explicación, sin estado ni carpetas ni reindexar", async () => {
  config.activada = false;
  const control = await cargado();
  const salida = html(control);
  assert.match(salida, /role="switch"/);
  assert.match(salida, /data-opc="memoria.ajustes.activar"/);
  assert.doesNotMatch(salida, /Estado del índice|Carpetas|Reindexar|Modo:/);
  assert.equal(nodos(control, (n) => "data-opc" in n.props || "nombre" in n.props).length, 1);
});

test("el estado del índice se ve como texto: documentos, fragmentos, modo, última pasada y máquinas", async () => {
  const salida = texto(await cargado());
  for (const parte of ["Estado del índice", "Todas · 14", "Hilos · 3", "Notas · 2", "Tablero · 4", "Documentos · 5", "Al día · 120 fragmentos", "Modo: Híbrido", "Actualizado hace 5 m", "Torre", "Esta máquina", "Dell", "Sin conexión", "Nube", "En línea", "Dell no responde"])
    assert.ok(salida.includes(parte), `falta «${parte}» en: ${salida}`);
});

test("indexando, sin modelo y con error: cada uno lo dice", async () => {
  estado = estadoDe({ enCurso: true }, { sinVector: 20 });
  assert.match(texto(await cargado()), /Indexando… 100 de 120/);

  estado = estadoDe({ modo: "palabras" }, { sinVector: 120 });
  const sin = texto(await cargado());
  assert.match(sin, /Modo: Sólo palabras/);
  assert.match(sin, /Sin modelo: busca sólo por palabras/);

  // Recién arrancado, con todo ya vectorizado, el servicio todavía dice «palabras»: la búsqueda es híbrida.
  estado = estadoDe({ modo: "palabras", ultimaPasada: null });
  const nuevo = texto(await cargado());
  assert.match(nuevo, /Modo: Híbrido/);
  assert.doesNotMatch(nuevo, /Sin modelo/);

  estado = estadoDe({ ultimoError: "disco lleno" });
  assert.match(texto(await cargado()), /Error del índice \(disco lleno\)/);
});

test("el interruptor guarda `activada`", async () => {
  config.activada = false;
  const control = await cargado();
  uno(control, "activo").props.alCambiar(true);
  await tic();
  assert.deepEqual(guardados(), [{ activada: true }]);
  assert.equal(control.leer().config?.activada, true);
  assert.match(texto(control), /Estado del índice/);
  uno(control, "activo").props.alCambiar(false);
  await tic();
  assert.deepEqual(guardados().at(-1), { activada: false });
});

test("si guardar falla, vuelve a como estaba y se ve el motivo", async () => {
  config.activada = false;
  guardar = async () => {
    throw new Error("sólo desde la PC");
  };
  const control = await cargado();
  uno(control, "activo").props.alCambiar(true);
  await tic();
  assert.equal(control.leer().config?.activada, false);
  assert.match(html(control), /role="alert"[^>]*>sólo desde la PC</);
});

test("las carpetas extra se agregan y se quitan", async () => {
  const control = await cargado();
  const enviar = () => uno(control, "data-agregar").props.onSubmit({ preventDefault() {} });
  uno(control, "data-carpeta").props.onChange({ target: { value: "  ~/apuntes " } });
  enviar();
  await tic();
  assert.deepEqual(guardados(), [{ carpetasExtra: ["/home/x/notas", "~/apuntes"] }]);
  assert.equal(control.leer().nueva, "");
  assert.match(texto(control), /~\/apuntes/);

  // Vacía o repetida no se guarda.
  for (const v of ["   ", "~/apuntes"]) {
    uno(control, "data-carpeta").props.onChange({ target: { value: v } });
    enviar();
  }
  await tic();
  assert.equal(guardados().length, 1);

  uno(control, "aria-label", "Quitar /home/x/notas").props.onClick();
  await tic();
  assert.deepEqual(guardados().at(-1), { carpetasExtra: ["~/apuntes"] });
  assert.doesNotMatch(texto(control), /\/home\/x\/notas/);
});

test("se elige el modelo de embeddings", async () => {
  const control = await cargado();
  assert.equal(uno(control, "data-modelo", "embeddinggemma-300m").props["aria-pressed"], true);
  uno(control, "data-modelo", "multilingual-e5-small").props.onClick();
  await tic();
  assert.deepEqual(guardados(), [{ modelo: "multilingual-e5-small" }]);
  assert.equal(uno(control, "data-modelo", "multilingual-e5-small").props["aria-pressed"], true);
});

test("«Reindexar ahora» dispara el reindexado y muestra que está trabajando", async () => {
  let soltar!: (x: unknown) => void;
  reindexar = () => new Promise((r) => (soltar = r));
  const control = await cargado();
  assert.match(texto(control), /Reindexar ahora/);
  uno(control, "data-reindexar").props.onClick();
  await tic();
  assert.equal(llamadas.filter((l) => l.canal === "reindexar").length, 1);
  assert.match(texto(control), /Reindexando…/);
  assert.equal(uno(control, "data-reindexar").props.disabled, true);

  // El motor sigue con la pasada: el botón lo sigue diciendo.
  estado = estadoDe({ enCurso: true });
  soltar({ ok: true, activa: true });
  await tic();
  await tic();
  assert.match(texto(control), /Reindexando…/);

  estado = estadoDe();
  await control.refrescar();
  assert.match(texto(control), /Reindexar ahora/);
});
