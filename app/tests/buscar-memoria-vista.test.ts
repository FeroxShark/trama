// El modal de búsqueda en la memoria (src/barra/BuscarMemoria.tsx): la lógica pura (qué se ve, filtros con su cantidad, teclado, la espera al
// tipear sin que una respuesta vieja pise a la nueva) y el render de cada estado, con datos inventados.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { beforeEach, mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { AciertoMemoria, RespuestaBusqueda } from "../src/puente.ts";
import type { Busqueda } from "../src/barra/BuscarMemoria.tsx";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("src")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(new RegExp("\\\\", "g"), "/").replace(new RegExp("^(?!\\.)"), "./"), ctx);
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

const noop = () => {};
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: noop,
  removeEventListener: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  location: { search: "", hash: "" },
  document: {
    documentElement: { addEventListener: noop, removeEventListener: noop },
    addEventListener: noop,
    removeEventListener: noop,
    getElementsByClassName: () => [],
    hidden: false,
    visibilityState: "visible",
  },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { BuscarMemoria, VistaMemoria, SIN_BUSCAR, contarFuentes, crearBusqueda, estadoDe, filtrarFuente, rutaCorta, teclaDe } = await import("../src/barra/BuscarMemoria.tsx");

beforeEach(() => cambiarIdioma("es"));

const acierto = (mas: Partial<AciertoMemoria> = {}): AciertoMemoria => ({
  fuente: "doc",
  clave: "k",
  titulo: "Guía inventada",
  ruta: "/tmp/inventado/docs/guia.md",
  linea_inicio: 3,
  linea_fin: 9,
  proyecto: "demo",
  fecha: 1_700_000_000_000,
  fragmento: "texto de muestra",
  puntaje: 1,
  origen: "hibrido",
  maquina: "",
  ...mas,
});
const respuesta = (mas: Partial<RespuestaBusqueda> = {}): RespuestaBusqueda => ({ activa: true, modo: "hibrido", resultados: [], sin_respuesta: [], ...mas });
const con = (r: RespuestaBusqueda, mas: Partial<Busqueda> = {}): Busqueda => ({ consulta: "algo", cargando: false, respuesta: r, error: null, ...mas });

const html = (busqueda: Busqueda, mas: { filtro?: "todas" | "hilo" | "memoria" | "tablero" | "doc"; marcado?: number } = {}) =>
  renderToStaticMarkup(
    h(VistaMemoria, { id: "bm", texto: busqueda.consulta, busqueda, filtro: mas.filtro ?? "todas", marcado: mas.marcado ?? 0, ahora: 1_700_003_600, alTexto: noop, alFiltro: noop, alMarcar: noop, alElegir: noop, alTecla: noop, alCerrar: noop }),
  );

test("cerrado no dibuja nada", () => {
  assert.equal(renderToStaticMarkup(h(BuscarMemoria, { abierto: false, alCerrar: noop, alElegir: noop })), "");
});

test("vacío inicial: pide escribir, sin modo ni resultados", () => {
  const s = html(SIN_BUSCAR);
  assert.match(s, /Escribí algo para buscar en tu memoria\./);
  assert.doesNotMatch(s, /Modo:|role="option"/);
  assert.match(s, /role="dialog" aria-modal="true"/);
  assert.match(s, /role="combobox"[^>]*aria-expanded="false"/);
});

test("cargando sin resultados previos; con previos los deja a la vista", () => {
  assert.match(html({ ...SIN_BUSCAR, cargando: true }), /Buscando…/);
  const s = html(con(respuesta({ resultados: [acierto()] }), { cargando: true }));
  assert.match(s, /Buscando…/);
  assert.match(s, /Guía inventada/);
});

test("sin resultados: nombra la consulta que se contestó", () => {
  assert.match(html(con(respuesta())), /No encontré nada para «algo»\./);
});

test("híbrido y sólo palabras se dicen con texto", () => {
  assert.match(html(con(respuesta({ resultados: [acierto()] }))), /Modo: Híbrido/);
  assert.match(html(con(respuesta({ modo: "palabras", resultados: [acierto()] }))), /Modo: Sólo palabras/);
  cambiarIdioma("en");
  assert.match(html(con(respuesta({ modo: "palabras" }))), /Mode: Keywords only/);
});

test("máquina sin conexión: se nombra, y los resultados de las demás siguen", () => {
  const s = html(con(respuesta({ resultados: [acierto()], sin_respuesta: ["escritorio"] })));
  assert.match(s, /escritorio no responde: no se incluyen sus resultados\./);
  assert.match(s, /Guía inventada/);
});

test("error y memoria apagada", () => {
  assert.match(html({ consulta: "algo", cargando: false, respuesta: null, error: "motor cerrado" }), /No se pudo buscar \(motor cerrado\)\. Probá de nuevo\./);
  const apagada = html(con(respuesta({ activa: false, modo: "palabras" })));
  assert.match(apagada, /Apagada: no se indexa nada/);
  assert.doesNotMatch(apagada, /Modo:/);
});

test("filtros por fuente con su cantidad", () => {
  const rs = [acierto({ fuente: "hilo" }), acierto({ fuente: "hilo", clave: "k2" }), acierto({ fuente: "tablero", titulo: "Ítem inventado" })];
  assert.deepEqual(contarFuentes(rs), { todas: 3, hilo: 2, memoria: 0, tablero: 1, doc: 0 });
  assert.equal(filtrarFuente(rs, "todas").length, 3);
  assert.equal(filtrarFuente(rs, "hilo").length, 2);
  assert.equal(filtrarFuente(rs, "memoria").length, 0);
  const s = html(con(respuesta({ resultados: rs })), { filtro: "tablero" });
  for (const x of ["Todas · 3", "Hilos · 2", "Notas · 0", "Tablero · 1", "Documentos · 0"]) assert.match(s, new RegExp(x));
  assert.equal(s.match(/role="option"/g)?.length, 1);
  assert.match(s, /aria-checked="true"[^>]*>Tablero · 1/);
  assert.match(html(con(respuesta({ resultados: rs })), { filtro: "doc" }), /No encontré nada para «algo»\./);
});

test("estadoDe: qué cuerpo corresponde", () => {
  assert.equal(estadoDe(SIN_BUSCAR, 0), "inicial");
  assert.equal(estadoDe({ ...SIN_BUSCAR, cargando: true }, 0), "cargando");
  assert.equal(estadoDe(con(respuesta(), { error: "x", respuesta: null }), 0), "error");
  assert.equal(estadoDe(con(respuesta({ activa: false })), 0), "apagada");
  assert.equal(estadoDe(con(respuesta()), 0), "vacio");
  assert.equal(estadoDe(con(respuesta()), 2), "resultados");
});

test("la fila marcada queda señalada y el buscador apunta a ella", () => {
  const rs = [acierto({ titulo: "uno" }), acierto({ titulo: "dos", clave: "k2" })];
  const s = html(con(respuesta({ resultados: rs })), { marcado: 1 });
  assert.match(s, /aria-activedescendant="bm-o1"/);
  assert.match(s, /id="bm-o1" role="option" aria-selected="true"/);
  assert.match(s, /id="bm-o0" role="option" aria-selected="false"/);
});

test("teclado: las flechas dan la vuelta, Enter elige, Esc cierra", () => {
  assert.deepEqual(teclaDe("ArrowDown", 0, 3), { que: "marcar", indice: 1 });
  assert.deepEqual(teclaDe("ArrowDown", 2, 3), { que: "marcar", indice: 0 });
  assert.deepEqual(teclaDe("ArrowUp", 0, 3), { que: "marcar", indice: 2 });
  assert.deepEqual(teclaDe("Enter", 1, 3), { que: "elegir", indice: 1 });
  assert.deepEqual(teclaDe("Escape", 0, 0), { que: "cerrar" });
  assert.equal(teclaDe("Enter", 0, 0), null);
  assert.equal(teclaDe("ArrowDown", 0, 0), null);
  assert.equal(teclaDe("a", 0, 3), null);
});

test("ruta corta: las dos últimas partes y la línea, con cualquiera de las barras", () => {
  assert.equal(rutaCorta("/a/b/docs/guia.md", 3), "docs/guia.md:3");
  assert.equal(rutaCorta("C:\\x\\memory\\nota.md", 0), "memory/nota.md");
});

const vaciarPromesas = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

test("la búsqueda espera 200 ms desde la última tecla y manda el texto recortado", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const pedidos: string[] = [];
  const vistas: Busqueda[] = [];
  const b = crearBusqueda(async (c) => (pedidos.push(c), { ok: true as const, datos: respuesta() }), (x) => vistas.push(x));
  b.pedir("ho");
  mock.timers.tick(150);
  b.pedir(" hola ");
  mock.timers.tick(199);
  assert.deepEqual(pedidos, []);
  assert.equal(vistas.at(-1)!.cargando, true);
  mock.timers.tick(1);
  await vaciarPromesas();
  assert.deepEqual(pedidos, ["hola"]);
  assert.equal(vistas.at(-1)!.cargando, false);
  assert.equal(vistas.at(-1)!.consulta, "hola");
  mock.timers.reset();
});

test("una respuesta vieja que llega tarde no pisa a la nueva, ni a un campo vaciado", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const sueltas = new Map<string, () => void>();
  let ultima: Busqueda = SIN_BUSCAR;
  const b = crearBusqueda(
    (c) => new Promise((listo) => sueltas.set(c, () => listo({ ok: true, datos: respuesta({ resultados: [acierto({ titulo: c })] }) }))),
    (x) => (ultima = x),
  );
  b.pedir("vieja");
  mock.timers.tick(200);
  b.pedir("nueva");
  mock.timers.tick(200);
  sueltas.get("nueva")!();
  await vaciarPromesas();
  sueltas.get("vieja")!();
  await vaciarPromesas();
  assert.equal(ultima.respuesta!.resultados[0]!.titulo, "nueva");

  b.pedir("otra");
  mock.timers.tick(200);
  b.pedir("   ");
  sueltas.get("otra")!();
  await vaciarPromesas();
  assert.deepEqual(ultima, SIN_BUSCAR);
  mock.timers.reset();
});

test("error: queda el motivo; cortar descarta lo pendiente", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const vistas: Busqueda[] = [];
  const b = crearBusqueda(async () => ({ ok: false as const, error: "se cayó" }), (x) => vistas.push(x));
  b.pedir("x");
  mock.timers.tick(200);
  await vaciarPromesas();
  assert.equal(vistas.at(-1)!.error, "se cayó");
  assert.equal(vistas.at(-1)!.respuesta, null);
  b.pedir("y");
  b.cortar();
  const antes = vistas.length;
  mock.timers.tick(500);
  await vaciarPromesas();
  assert.equal(vistas.length, antes);
  mock.timers.reset();
});

test("cada resultado dice con texto cómo se lo encontró: por palabras, por significado o por las dos", () => {
  const rs = [acierto({ origen: "palabras" }), acierto({ origen: "semantico", clave: "k2" }), acierto({ origen: "hibrido", clave: "k3" })];
  const etiquetas = () => [...html(con(respuesta({ resultados: rs }))).matchAll(/<span class="bm-origen">([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(etiquetas(), ["Por palabras", "Por significado", "Palabras y significado"]);
  cambiarIdioma("en");
  assert.deepEqual(etiquetas(), ["By words", "By meaning", "Words and meaning"]);
});
