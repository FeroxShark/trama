// «En qué anda» un worker (src/barra/worker-hace.ts) y fechas relativas de chats viejos (pintorViejos en src/tiempo.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Estado, Hilo } from "../src/datos/contrato.ts";
import type { VistaPasos } from "../src/datos/pasos.ts";
import { fraseWorkerHace, limpiarFraseWorker } from "../src/barra/worker-hace.ts";
import { cambiarIdioma } from "../src/i18n/index.ts";
import { pintorViejos } from "../src/tiempo.ts";

const hilo = (extra: Partial<Hilo> = {}): Hilo =>
  ({
    id: "20261228-100000-10001",
    proyecto: "recetas",
    tarea: "Ordenar ingredientes",
    titulo: "Ordenar ingredientes",
    modelo: "gemini-4-neon-xhigh",
    effort: "xhigh",
    origen: "jefe",
    jefe: "Buscador",
    jefe_id: "s1",
    sigue_de: null,
    estado: "trabajando",
    en_cola: false,
    inicio: 1_000_000,
    duracion_s: null,
    puesto: "1",
    rama: null,
    commits: 0,
    decision: null,
    decision_nada: null,
    resultado: null,
    archivado: false,
    leer: false,
    cache_ttl_s: null,
    cache_vence: null,
    cache_frio: null,
    cache_modelo: null,
    ...extra,
  }) as Hilo;

const vistaCon = (paso: VistaPasos["pasos"][number]): VistaPasos => ({
  id: "20261228-100000-10001",
  hay: true,
  gen: 1,
  v: 1,
  omitidos: 0,
  encabezado: { tarea: null, cwd: null, modelo: null, effort: null, turnos: 1, tokens: { entrada: 0, cacheCreado: 0, cacheLeido: 0, salida: 0 }, total: 0, cache: null, inicio: null, fin: null, dur: null, compactaciones: 0, pasos: 1, archivos: [], mas: 0, menos: 0 },
  pasos: [paso],
});

test("en cola: usa cola-motivo.ts en español e inglés; sin motivo o esperando cupo, devuelve null", () => {
  cambiarIdioma("es");
  assert.deepEqual(fraseWorkerHace(hilo({ en_cola: true, cola_motivo: "tope global: 5 de 5" }), "trabajando"), { texto: "Espera lugar", fijo: true });
  assert.deepEqual(fraseWorkerHace(hilo({ en_cola: true, cola_motivo: "RAM: disponible 4096 MB, reservada 2048 MB, hacen falta 8192 MB" }), "trabajando"), { texto: "Espera memoria", fijo: true });
  assert.equal(fraseWorkerHace(hilo({ en_cola: true, cola_motivo: null }), "trabajando"), null);
  assert.equal(fraseWorkerHace(hilo({ en_cola: true, espera_cupo: 1_003_600, cola_motivo: "cupo" }), "trabajando"), null);

  cambiarIdioma("en");
  try {
    assert.deepEqual(fraseWorkerHace(hilo({ en_cola: true, cola_motivo: "tope global: 5 de 5" }), "trabajando"), { texto: "Waiting for a slot", fijo: true });
  } finally {
    cambiarIdioma("es");
  }
});

test("corriendo: usa sólo la actividad ya cargada en memoria, sin comandos ni rutas; sin vista devuelve null", () => {
  cambiarIdioma("es");
  assert.equal(fraseWorkerHace(hilo(), "trabajando", null), null);
  const pasoDesc = vistaCon({ n: 1, v: 1, id: "p1", t: null, dur: null, tipo: "correr", estado: "corriendo", error: null, titulo: "Une los que se repiten", detalle: { clase: "correr", comando: { t: "node scripts/merge.mjs", total: 22, recortado: false }, descripcion: "Une los que se repiten", salida: null, codigo: null, interrumpido: false, fondo: false } });
  assert.deepEqual(fraseWorkerHace(hilo(), "trabajando", pasoDesc), { texto: "Une los que se repiten", fijo: false });

  const pasoLeer = vistaCon({ n: 2, v: 1, id: "p2", t: null, dur: null, tipo: "leer", estado: "corriendo", error: null, titulo: "Read", detalle: { clase: "leer", ruta: "/home/ferox/Proyectos/trama/app/src/barra/ListaGrupos.tsx", desde: null, hasta: null, salida: null } });
  const r = fraseWorkerHace(hilo(), "trabajando", pasoLeer);
  assert.ok(r && !r.texto.includes("ListaGrupos.tsx") && !r.texto.includes("/home/"), r?.texto);
});

test("terminado y decisión: limpia prefijos, comandos, rutas, ramas e ids; si queda vacío o igual al título, null", () => {
  cambiarIdioma("es");
  assert.deepEqual(fraseWorkerHace(hilo({ estado: "listo", resultado: "RESULTADO: Pasó las 12 pruebas." }), "listo"), { texto: "Pasó las 12 pruebas", fijo: false });
  assert.deepEqual(fraseWorkerHace(hilo({ estado: "decision", decision: "¿Usamos la opción A o la B?" }), "decision"), { texto: "¿Usamos la opción A o la B?", fijo: false });
  assert.equal(fraseWorkerHace(hilo({ estado: "listo", resultado: null }), "listo"), null);
  assert.equal(fraseWorkerHace(hilo({ estado: "listo", titulo: "Ordenar ingredientes", resultado: "Ordenar ingredientes." }), "listo"), null);
  assert.equal(limpiarFraseWorker("npx tsc --noEmit"), "");
  const limpia = limpiarFraseWorker("Editó app/src/barra/Fila.tsx en la rama pa/trama/20261228-001936-920439 con `npm test` y commit a48526d (#2988).");
  assert.doesNotMatch(limpia, /Fila\.tsx|pa\/trama|20261228|npm test|a48526d|#2988/);
});

test("pintorViejos: ayer, hace N días, semanas y fecha, en español e inglés", () => {
  const AHORA = Math.floor(new Date(2026, 11, 28, 12, 0).getTime() / 1000);
  const HORA = 3600;
  const DIA = 86400;
  cambiarIdioma("es");
  assert.equal(pintorViejos(AHORA - 5 * HORA)(AHORA).texto, "hace 5 h");
  assert.equal(pintorViejos(AHORA - 28 * HORA)(AHORA).texto, "ayer");
  assert.equal(pintorViejos(AHORA - 3 * DIA)(AHORA).texto, "hace 3 días");
  assert.equal(pintorViejos(AHORA - 9 * DIA)(AHORA).texto, "hace 1 semana");
  assert.equal(pintorViejos(AHORA - 15 * DIA)(AHORA).texto, "hace 2 semanas");
  assert.doesNotMatch(pintorViejos(AHORA - 45 * DIA)(AHORA).texto, /hace/);

  cambiarIdioma("en");
  try {
    assert.equal(pintorViejos(AHORA - 28 * HORA)(AHORA).texto, "yesterday");
    assert.equal(pintorViejos(AHORA - 3 * DIA)(AHORA).texto, "3 days ago");
    assert.equal(pintorViejos(AHORA - 9 * DIA)(AHORA).texto, "1 week ago");
    assert.equal(pintorViejos(AHORA - 15 * DIA)(AHORA).texto, "2 weeks ago");
  } finally {
    cambiarIdioma("es");
  }
});

test("estados cerrados sin resultado no muestran renglón ni hueco", () => {
  for (const e of ["listo", "entregado", "murio", "falta-info"] as Estado[]) {
    assert.equal(fraseWorkerHace(hilo({ estado: e, resultado: null, decision: null }), e), null, e);
  }
});
