// Memoria buscable, pedazo 1: el almacén SQLite (node:sqlite, FTS5 con tildes ignoradas, vectores float16) y la fusión híbrida (RRF).
// Todo corre en una carpeta temporal: sin servidor de embeddings, sin red y sin tocar el estado real del usuario.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import path from "node:path";
import { AlmacenMemoria, codificarVector, decodificarVector } from "../electron/memoria-almacen.ts";
import { buscarHibrido, fusionarRRF, recortar } from "../electron/memoria-hibrida.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const MODELO = "embeddinggemma-300m-q8_0";
const DIMS = 8;
let carpeta = "";

before(() => {
  carpeta = carpetaTemporal("memoria-almacen-");
});
after(() => {
  rmSync(carpeta, { recursive: true, force: true });
});

const ruta = (nombre: string) => path.join(carpeta, nombre);
const eje = (i: number, dims = DIMS) => {
  const v = new Float32Array(dims);
  v[i] = 1;
  return v;
};
const frag = (texto: string, vector: Float32Array | null = null, encabezado = "", linea = 1) => ({
  encabezado,
  linea_inicio: linea,
  linea_fin: linea + 2,
  texto,
  vector,
});
const doc = (clave: string, fragmentos: ReturnType<typeof frag>[], extra: Record<string, unknown> = {}) => ({
  clave,
  fuente: "memoria" as const,
  ruta: `/notas/${clave}.md`,
  proyecto: "trama",
  titulo: clave,
  mtime_ms: 1_000,
  tamano: 10,
  sha256: `h-${clave}`,
  fragmentos,
  ...extra,
});

test("crea el esquema, guarda modelo y dimensiones, y reabrir con el mismo modelo no reinicia", () => {
  const archivo = ruta("esquema.sqlite");
  const a = AlmacenMemoria.abrir(archivo, { modeloId: MODELO, dims: DIMS });
  assert.equal(a.reiniciado, false);
  assert.deepEqual(a.meta(), { esquema_version: 1, modelo_id: MODELO, dims: DIMS, ultima_barrida: 0 });
  a.cerrar();
  const b = AlmacenMemoria.abrir(archivo, { modeloId: MODELO, dims: DIMS });
  assert.equal(b.reiniciado, false);
  b.cerrar();
});

test("FTS5 ignora tildes: diseño encuentra diseno y viceversa", () => {
  const a = AlmacenMemoria.abrir(ruta("tildes.sqlite"), { modeloId: MODELO, dims: DIMS });
  a.guardarDocumento(doc("d1", [frag("El diseño del índice quedó en la carpeta de notas")]));
  a.guardarDocumento(doc("d2", [frag("Otra cosa sin relación")]));
  assert.equal(a.buscarLexico("diseno").length, 1);
  assert.equal(a.buscarLexico("DISEÑO").length, 1);
  assert.equal(a.buscarLexico("indice")[0].clave, "d1");
  // Caracteres especiales de FTS no rompen la consulta.
  assert.doesNotThrow(() => a.buscarLexico('error "x" (y) #2527 NEAR'));
  a.cerrar();
});

test("guardar de nuevo reemplaza los fragmentos y el título nuevo se encuentra", () => {
  const a = AlmacenMemoria.abrir(ruta("reemplazo.sqlite"), { modeloId: MODELO, dims: DIMS });
  a.guardarDocumento(doc("r1", [frag("texto vieja")], { titulo: "titulo viejo" }));
  a.guardarDocumento(doc("r1", [frag("texto nueva")], { titulo: "titulo nuevo", sha256: "h2" }));
  assert.equal(a.buscarLexico("vieja").length, 0);
  assert.equal(a.buscarLexico("nueva").length, 1);
  assert.equal(a.buscarLexico("nuevo").length, 1);
  assert.equal(a.buscarLexico("viejo").length, 0);
  a.cerrar();
});

test("borrar un documento saca sus fragmentos del índice de palabras y de vectores", () => {
  const a = AlmacenMemoria.abrir(ruta("borrar.sqlite"), { modeloId: MODELO, dims: DIMS });
  a.guardarDocumento(doc("b1", [frag("pasta de tomate", eje(0))]));
  assert.equal(a.buscarLexico("tomate").length, 1);
  a.borrarDocumento("b1");
  assert.equal(a.documento("b1"), undefined);
  assert.equal(a.buscarLexico("tomate").length, 0);
  assert.equal(a.buscarVectorial(eje(0)).length, 0);
  a.cerrar();
});

test("filtros por fuente y proyecto", () => {
  const a = AlmacenMemoria.abrir(ruta("filtros.sqlite"), { modeloId: MODELO, dims: DIMS });
  a.guardarDocumento(doc("f1", [frag("cliente nuevo")], { proyecto: "trama", fuente: "memoria" }));
  a.guardarDocumento(doc("f2", [frag("cliente viejo")], { proyecto: "otro", fuente: "tablero" }));
  assert.deepEqual(a.buscarLexico("cliente", { proyecto: "otro" }).map((h) => h.clave), ["f2"]);
  assert.deepEqual(a.buscarLexico("cliente", { fuentes: ["memoria"] }).map((h) => h.clave), ["f1"]);
  a.cerrar();
});

test("float16: 1 KB por fragmento con 512 dims, normalizado y vuelve casi igual", () => {
  const v = new Float32Array(512).map((_, i) => Math.sin(i / 7));
  const bytes = codificarVector(v, 512);
  assert.equal(bytes.byteLength, 1024);
  const vuelve = decodificarVector(bytes);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < 512; i++) {
    dot += v[i] * vuelve[i];
    na += v[i] * v[i];
    nb += vuelve[i] * vuelve[i];
  }
  assert.ok(dot / Math.sqrt(na * nb) > 0.999);
  assert.ok(Math.abs(Math.hypot(...vuelve) - 1) < 0.01);
  const tres = decodificarVector(codificarVector(Float32Array.from([3, 4, 0, 0, 0, 0, 0, 0]), 8));
  assert.ok(Math.abs(tres[0] - 0.6) < 0.001 && Math.abs(tres[1] - 0.8) < 0.001);
});

test("búsqueda vectorial: el más cercano primero y piso de coseno 0.35", () => {
  const a = AlmacenMemoria.abrir(ruta("vectores.sqlite"), { modeloId: MODELO, dims: DIMS });
  a.guardarDocumento(doc("v1", [frag("uno", eje(0))]));
  a.guardarDocumento(doc("v2", [frag("dos", eje(1))]));
  const hits = a.buscarVectorial(eje(0));
  assert.equal(hits[0].clave, "v1");
  assert.ok(hits[0].puntaje > 0.99);
  assert.equal(hits.length, 1);
  assert.equal(a.buscarVectorial(eje(2)).length, 0);
  a.cerrar();
});

test("cambiar de modelo reinicia los vectores y deja andando la búsqueda por palabras", () => {
  const archivo = ruta("modelo.sqlite");
  const a = AlmacenMemoria.abrir(archivo, { modeloId: MODELO, dims: DIMS });
  a.guardarDocumento(doc("m1", [frag("presupuesto anual", eje(0))]));
  a.cerrar();
  const b = AlmacenMemoria.abrir(archivo, { modeloId: "multilingual-e5-small", dims: DIMS });
  assert.equal(b.reiniciado, true);
  assert.equal(b.meta().modelo_id, "multilingual-e5-small");
  assert.equal(b.buscarVectorial(eje(0)).length, 0);
  assert.equal(b.buscarLexico("presupuesto").length, 1);
  b.cerrar();
  const c = AlmacenMemoria.abrir(archivo, { modeloId: "multilingual-e5-small", dims: DIMS });
  assert.equal(c.reiniciado, false);
  c.cerrar();
});

test("RRF: 1/(60+rango) por lista; el que está arriba en las dos gana", () => {
  const m = fusionarRRF([[{ id: 1 }, { id: 2 }], [{ id: 2 }, { id: 3 }]]);
  assert.ok(Math.abs(m.get(1)! - 1 / 61) < 1e-12);
  assert.ok(Math.abs(m.get(2)! - (1 / 62 + 1 / 61)) < 1e-12);
  assert.ok(Math.abs(m.get(3)! - 1 / 62) < 1e-12);
  const orden = [...m.entries()].sort((x, y) => y[1] - x[1]).map(([id]) => id);
  assert.deepEqual(orden, [2, 1, 3]);
});

test("híbrido: deduplica a lo sumo 2 fragmentos por documento", async () => {
  const a = AlmacenMemoria.abrir(ruta("dedup.sqlite"), { modeloId: MODELO, dims: DIMS });
  a.guardarDocumento(doc("x", [frag("indice uno"), frag("indice dos", null, "", 5), frag("indice tres", null, "", 9), frag("indice cuatro", null, "", 13)]));
  a.guardarDocumento(doc("y", [frag("indice solo")]));
  const r = await buscarHibrido(a, "indice", { limite: 10 });
  assert.equal(r.resultados.filter((h) => h.clave === "x").length, 2);
  assert.equal(r.resultados.filter((h) => h.clave === "y").length, 1);
  a.cerrar();
});

test("sin servidor de embeddings responde por palabras, con la etiqueta de modo", async () => {
  const a = AlmacenMemoria.abrir(ruta("degradado.sqlite"), { modeloId: MODELO, dims: DIMS });
  a.guardarDocumento(doc("g1", [frag("factura de luz")]));
  const sin = await buscarHibrido(a, "factura");
  assert.equal(sin.modo, "palabras");
  assert.ok(sin.resultados.every((h) => h.origen === "palabras"));
  const roto = await buscarHibrido(a, "factura", { embedder: async () => { throw new Error("caído"); } });
  assert.equal(roto.modo, "palabras");
  assert.equal(roto.resultados.length, 1);
  a.cerrar();
});

test("híbrido: el fragmento que sólo coincide por vector sale como semántico", async () => {
  const a = AlmacenMemoria.abrir(ruta("hibrido.sqlite"), { modeloId: MODELO, dims: DIMS });
  a.guardarDocumento(doc("h1", [frag("notas sobre arquitectura", eje(0))]));
  a.guardarDocumento(doc("h2", [frag("gato en el balcón", eje(1))]));
  const embedder = async () => eje(0);
  const r = await buscarHibrido(a, "estructura del sistema", { embedder });
  assert.equal(r.modo, "hibrido");
  assert.equal(r.resultados[0].clave, "h1");
  assert.equal(r.resultados[0].origen, "semantico");
  const ambas = await buscarHibrido(a, "arquitectura", { embedder });
  assert.equal(ambas.resultados[0].origen, "hibrido");
  a.cerrar();
});

test("AND cae a OR cuando devuelve menos de 5 filas", async () => {
  const a = AlmacenMemoria.abrir(ruta("or.sqlite"), { modeloId: MODELO, dims: DIMS });
  a.guardarDocumento(doc("o1", [frag("alfa solo")]));
  a.guardarDocumento(doc("o2", [frag("beta solo")]));
  const r = await buscarHibrido(a, "alfa beta");
  assert.deepEqual(r.resultados.map((h) => h.clave).sort(), ["o1", "o2"]);
  a.cerrar();
});

test("recortar: colapsa espacios y corta a 400 caracteres con puntos suspensivos", () => {
  const corto = recortar("hola   \n  mundo");
  assert.equal(corto, "hola mundo");
  const largo = recortar("palabra ".repeat(200));
  assert.ok(largo.length <= 401);
  assert.ok(largo.endsWith("…"));
});
