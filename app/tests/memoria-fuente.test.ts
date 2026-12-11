// La capa de datos de la memoria buscable (src/datos/fuente.ts) con un `window.hilos.memoria` falso:
// lo que le pide a la ventana y lo que hace con lo que contesta el main (búsqueda híbrida, sólo
// palabras, máquinas caídas, error del motor, estado, reindexar y config). Los imports de src/ van
// sin extensión: un hook de resolución les busca el `.ts`. `window` y `location` van antes del import
// (puente.ts y modo.ts los leen al cargar).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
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
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

// El `memoria` del preload: cada test cambia `llamadas` y `contesta` según lo que quiera probar.
type Llamada = { canal: string; x?: unknown };
const llamadas: Llamada[] = [];
let contesta: (canal: string, x?: unknown) => unknown = () => {
  throw new Error("sin respuesta preparada");
};
const memoria = {
  buscar: async (x: unknown) => (llamadas.push({ canal: "buscar", x }), contesta("buscar", x)),
  estado: async () => (llamadas.push({ canal: "estado" }), contesta("estado")),
  reindexar: async (x?: unknown) => (llamadas.push({ canal: "reindexar", x }), contesta("reindexar", x)),
  configLeer: async () => (llamadas.push({ canal: "configLeer" }), contesta("configLeer")),
  configGuardar: async (x: unknown) => (llamadas.push({ canal: "configGuardar", x }), contesta("configGuardar", x)),
};
const hilos: { memoria?: typeof memoria } = { memoria };
Object.assign(globalThis, {
  location: { search: "?fixtures=0" },
  window: { hilos },
});

const { buscarMemoria, estadoMemoria, reindexarMemoria, leerConfigMemoria, guardarConfigMemoria } = await import("../src/datos/fuente.ts");

const hit = (extra: Record<string, unknown> = {}) => ({
  fuente: "doc",
  clave: "a.md#1",
  titulo: "Guía",
  ruta: "/home/x/Proyectos/trama/guia.md",
  linea_inicio: 1,
  linea_fin: 4,
  proyecto: "trama",
  fecha: 1765000000000,
  fragmento: "el tablero es de pendientes",
  puntaje: 0.9,
  origen: "hibrido",
  maquina: "PC",
  ...extra,
});

test("búsqueda híbrida: manda la consulta recortada y devuelve los aciertos normalizados", async () => {
  llamadas.length = 0;
  contesta = () => ({ activa: true, modo: "hibrido", resultados: [hit()], sin_respuesta: [] });
  const r = await buscarMemoria({ consulta: "  tablero  ", fuentes: ["doc", "nada" as never], limite: 5 });
  assert.equal(llamadas[0].canal, "buscar");
  assert.deepEqual(llamadas[0].x, { consulta: "tablero", fuentes: ["doc"], limite: 5 });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.datos.modo, "hibrido");
  assert.equal(r.datos.resultados.length, 1);
  assert.equal(r.datos.resultados[0].maquina, "PC");
  assert.deepEqual(r.datos.sin_respuesta, []);
});

test("sólo palabras: el modo llega tal cual y sin vectores no se inventa un híbrido", async () => {
  contesta = () => ({ activa: true, modo: "palabras", resultados: [hit({ origen: "palabras" })], sin_respuesta: [] });
  const r = await buscarMemoria({ consulta: "tablero" });
  assert.equal(r.ok && r.datos.modo, "palabras");
});

test("máquinas caídas: los nombres de sin_respuesta siguen y los aciertos sin forma se descartan", async () => {
  contesta = () => ({ activa: true, modo: "hibrido", resultados: [hit(), { titulo: "roto" }, null, 7], sin_respuesta: ["Servidor", 3] });
  const r = await buscarMemoria({ consulta: "tablero" });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.datos.resultados.length, 1);
  assert.deepEqual(r.datos.sin_respuesta, ["Servidor"]);
});

test("error del motor: vuelve un error legible, no una excepción", async () => {
  contesta = () => {
    throw new Error("Error invoking remote method 'memoria:buscar': Error: el índice está bloqueado");
  };
  const r = await buscarMemoria({ consulta: "tablero" });
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.match(r.error, /el índice está bloqueado/);
  assert.doesNotMatch(r.error, /Error invoking/);
});

test("sin ventana con memoria (navegador de prueba): error legible en cada función", async () => {
  const sin = { ...hilos };
  delete hilos.memoria;
  try {
    const r = await estadoMemoria();
    assert.equal(r.ok, false);
    const w = await guardarConfigMemoria({ activada: true });
    assert.equal(w.ok, false);
  } finally {
    Object.assign(hilos, sin);
  }
});

test("estado: con la memoria apagada, servicio e índice quedan en null", async () => {
  contesta = () => ({ activa: false, modelo: "embeddinggemma-300m", indice: null, ultima_barrida: 0, servicio: null, embebedor: "apagado" });
  const r = await estadoMemoria();
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.datos.activa, false);
  assert.equal(r.datos.servicio, null);
  assert.equal(r.datos.indice, null);
});

test("estado: un modelo raro cae al defecto y el índice se lee", async () => {
  contesta = () => ({
    activa: true,
    modelo: "inventado",
    indice: { documentos: { doc: 3 }, fragmentos: 40, sinVector: 2 },
    ultima_barrida: 1765000000000,
    servicio: { activo: true, enCurso: false, pausadoPorJuego: false, modo: "palabras", ultimoError: null, ultimaPasada: null, motivoGpu: null, pendientes: [] },
    embebedor: "apagado",
  });
  const r = await estadoMemoria();
  assert.equal(r.ok && r.datos.modelo, "embeddinggemma-300m");
  assert.equal(r.ok && r.datos.indice?.fragmentos, 40);
});

test("reindexar: completo llega como pedido y el resultado es ok", async () => {
  llamadas.length = 0;
  contesta = () => ({ ok: true, activa: true });
  const r = await reindexarMemoria({ completo: true });
  assert.deepEqual(llamadas[0].x, { completo: true });
  assert.deepEqual(r, { ok: true, datos: { ok: true, activa: true } });
});

test("config: leer normaliza y guardar manda sólo lo válido", async () => {
  contesta = (canal) => (canal === "configLeer" ? { activada: false, modelo: "multilingual-e5-small", carpetasExtra: ["/a"], raices: ["/b"] } : null);
  const leido = await leerConfigMemoria();
  assert.equal(leido.ok && leido.datos.modelo, "multilingual-e5-small");

  llamadas.length = 0;
  contesta = (canal, x) => (canal === "configGuardar" ? { activada: true, modelo: "embeddinggemma-300m", carpetasExtra: [], raices: ["/b"], ...(x as object) } : null);
  const guardado = await guardarConfigMemoria({ activada: true, modelo: "modelo-inventado" as never, raices: ["  ", "/b"], carpetasExtra: [" "] });
  assert.deepEqual(llamadas[0].x, { activada: true, raices: ["/b"], carpetasExtra: [] });
  assert.equal(guardado.ok && guardado.datos.activada, true);
});
