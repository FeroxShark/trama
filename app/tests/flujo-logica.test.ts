// Tests de la lógica pura del mapa de flujo B3 (src/hilo/flujo/flujo-logica.ts):
// estados semánticos, grafo con subagentes y cadenas sigue_de, curvas ancladas, resalte y encuadre.
import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Estado, Hilo, Lider } from "../src/datos/contrato.ts";
import type { Subagente } from "../electron/subagentes.ts";
import type { EncargoOrquestador } from "../electron/orquestador-texto.ts";
import { tituloTarea } from "../electron/titulo-tarea.ts";
import { etiquetarWorkersSinLider, novedadesDe, pasosDeVista, SIN_HECHOS, sumarHechos, trazoDe } from "../src/hilo/flujo/flujo-etiquetas.ts";
import { tDe } from "../src/i18n/index.ts";
import {
  armarGrafo,
  cadenaRelacionada,
  estadoDeLider,
  estadoDeOrquestador,
  estadoDeSubagente,
  estadoDeWorker,
  type ParamsGrafo,
  workersDelFlujo,
} from "../src/hilo/flujo/flujo-logica.ts";
import type { AristaFlujo, EstadoNodo, NodoFlujo } from "../src/hilo/flujo/flujo-logica.ts";
import { M, anchoJusto, camaraEntera, camaraJusta, correrAncla, cuadrosDeViaje, enArbol, encajarEnColumnas, ordenEstable, pantallasDe, puntosDe, quedanAbajo, sujetar, ubicarMapa, type Caja, type Mapa } from "../src/hilo/flujo/flujo-mapa.ts";
import { activosDe, CHAT_COMODO, DIVISOR, lugarTras, repartir, seVe, type LugarFlujo } from "../src/hilo/flujo/flujo-lugar.ts";

const TEXTOS: ParamsGrafo["textos"] = {
  liderNuevo: "Nuevo líder",
  liderSub: "En escucha",
  liderEscucha: "En escucha",
  liderPensando: "Trabajando",
  liderPide: "Pide decisión",
  liderDormido: "Dormido",
  liderCaido: "Falló",
  subMarca: "Subagente",
  subCorriendo: "Corriendo",
  subListo: "Listo",
  subFallo: "Falló",
  workerCola: "En cola",
  workerDecision: "Esperando decisión",
  workerFalta: "Falta información",
  workerFallo: "Falló la corrida",
  workerFrenado: "Frenado",
  workerTrabaja: "Trabajando",
  workerListo: "Listo",
  commits: (n) => `${n} commits`,
};

const hilo = (id: string, extra: Partial<Hilo> = {}): Hilo => ({
  id,
  proyecto: "trama",
  tarea: `Tarea ${id}`,
  modelo: "claude-haiku-4-5",
  effort: "med",
  origen: "app",
  jefe: "trama-eb",
  jefe_id: "sid-1",
  sigue_de: null,
  estado: "trabajando",
  en_cola: false,
  inicio: 1700000000,
  duracion_s: null,
  puesto: "1",
  rama: `pa/trama/${id}`,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: null,
  archivado: null,
  leer: false,
  cache_ttl_s: null,
  cache_vence: null,
  cache_frio: null,
  cache_modelo: null,
  ...extra,
});

const lider = (extra: Partial<Lider> = {}): Lider => ({
  id: "sid-1",
  nombre: "trama-eb",
  proyecto: "trama",
  titulo: "Sonnet",
  actividad: 1700000000,
  creado: 1700000000,
  cache_ttl_s: 300,
  cache_vence: 1700000300,
  origen: "app",
  pid: 123,
  vivo: true,
  ocupado: false,
  modelo: "claude-sonnet-4-6",
  effort: "high",
  ...extra,
});

test("estadoDeWorker clasifica cada estado semántico sin ambigüedad", () => {
  assert.equal(estadoDeWorker(hilo("1", { frenado_en: 10 }), "murio"), "pausa");
  assert.equal(estadoDeWorker(hilo("2", { en_cola: true }), "trabajando"), "queue");
  assert.equal(estadoDeWorker(hilo("3"), "decision"), "decision");
  assert.equal(estadoDeWorker(hilo("4"), "falta-info"), "decision");
  assert.equal(estadoDeWorker(hilo("5"), "murio"), "error");
  assert.equal(estadoDeWorker(hilo("6"), "colgado"), "error");
  assert.equal(estadoDeWorker(hilo("7", { fallo: true }), "entregado"), "error");
  assert.equal(estadoDeWorker(hilo("8"), "trabajando"), "run");
  assert.equal(estadoDeWorker(hilo("9"), "listo"), "ok");
  assert.equal(estadoDeWorker(hilo("10"), "integrado"), "ok");
  assert.equal(estadoDeWorker(hilo("11", { falta_vencida: true }), "falta-info"), "pausa");
  assert.equal(estadoDeWorker(hilo("12", { fallo: true }), "listo"), "error");
});

test("estadoDeLider y estadoDeSubagente reflejan actividad, decisión y fallos", () => {
  assert.equal(estadoDeLider(null), "lider");
  assert.equal(estadoDeLider(lider()), "lider");
  assert.equal(estadoDeLider(lider({ ocupado: true })), "run");
  assert.equal(estadoDeLider(lider({ pide: true })), "decision");
  assert.equal(estadoDeLider(lider({ caido: "murio" })), "error");

  const sub = (estado: Subagente["estado"]): Subagente => ({
    id: "s1",
    sid: "sid-1",
    descripcion: "Explorar",
    tipo: "Explore",
    modelo: "haiku",
    estado,
    inicio: 1,
    ultimo_en: 2,
    ultimo: null,
    tokens: 0,
    resultado: null,
    hay_mas: false,
    esfuerzo: null,
  });
  assert.equal(estadoDeSubagente(sub("corriendo")), "orq");
  assert.equal(estadoDeSubagente(sub("error")), "error");
  assert.equal(estadoDeSubagente(sub("parado")), "pausa");
  assert.equal(estadoDeSubagente(sub("terminado")), "ok");
});

test("armarGrafo conecta líder, subagentes, workers paralelos y dependencias sigue_de con flecha inversa en decisión", () => {
  const w1 = hilo("w1", { estado: "trabajando" });
  const w2 = hilo("w2", { estado: "decision", decision: "¿Dónde va el botón?" });
  const w3 = hilo("w3", { estado: "murio", resultado: "EPERM" });
  const w4 = hilo("w4", { estado: "listo", commits: 2, sigue_de: "w1" });
  const sub: Subagente = {
    id: "sub1",
    sid: "sid-1",
    descripcion: "Analizar contexto",
    tipo: "Explore",
    modelo: "sonnet",
    estado: "corriendo",
    inicio: 1,
    ultimo_en: 2,
    ultimo: "Leyendo contexto.ts",
    tokens: 12000,
    resultado: null,
    hay_mas: false,
    esfuerzo: null,
  };

  const g = armarGrafo({
    lider: lider(),
    contextoLider: "19k · 18%",
    cacheLider: "4m",
    workers: [w1, w2, w3, w4],
    estadoWorker: (h) => h.estado as Estado,
    subagentes: [sub],
    tituloWorker: (h) => h.tarea,
    tiempoWorker: () => "12 s",
    modeloCorto: (m) => m ?? "",
    textos: TEXTOS,
  });

  assert.equal(g.nodos.length, 6); // líder + 1 subagente + 4 workers
  assert.equal(g.resumen.corriendo, 2); // subagente + w1
  assert.equal(g.resumen.decision, 1);
  assert.equal(g.resumen.error, 1);
  assert.equal(g.resumen.listo, 1);

  const arDec = g.aristas.find((a) => a.a === "w:w2");
  assert.equal(arDec?.tipo, "decision");
  assert.equal(arDec?.inversa, true, "una consulta/decisión corre de vuelta hacia el líder");
  assert.equal(arDec?.particula, true);

  const arCadena = g.aristas.find((a) => a.a === "w:w4");
  assert.equal(arCadena?.de, "w:w1", "sigue_de se engancha al worker padre visible");
  assert.ok(g.nodos.find((n) => n.id === "w:w4")!.x > g.nodos.find((n) => n.id === "w:w1")!.x);

  const rel = cadenaRelacionada(g.aristas, "w:w4")!;
  assert.ok(rel.has("lider:sid-1") && rel.has("w:w1") && rel.has("w:w4"));
  assert.ok(!rel.has("w:w3"), "ramas ajenas se atenúan");
});

const encargo = (id: string, extra: Partial<EncargoOrquestador> = {}): EncargoOrquestador => ({
  id,
  lider_sid: "sid-1",
  proyecto: "trama",
  modelo: "claude-sonnet-5-5",
  effort: "high",
  preset_contexto: "equilibrado",
  objetivo: `Objetivo ${id}`,
  restricciones: [],
  verificacion: "",
  estado: "ejecutando",
  workers: [],
  creado: 1700000000,
  actualizado: 1700000000,
  ...extra,
});

const grafoCon = (orquestadores: EncargoOrquestador[], workers: Hilo[] = []) =>
  armarGrafo({
    lider: lider(),
    workers,
    estadoWorker: (h) => h.estado as Estado,
    subagentes: [],
    orquestadores,
    tituloWorker: (h) => h.tarea,
    tiempoWorker: () => "12 s",
    modeloCorto: (m) => m ?? "",
    textos: TEXTOS,
  });

test("estadoDeOrquestador cubre los cinco estados del encargo", () => {
  assert.equal(estadoDeOrquestador(encargo("a", { estado: "revisando" })), "orq");
  assert.equal(estadoDeOrquestador(encargo("b", { estado: "consulta" })), "decision");
  assert.equal(estadoDeOrquestador(encargo("c", { estado: "ejecutando" })), "orq");
  assert.equal(estadoDeOrquestador(encargo("d", { estado: "listo" })), "ok");
  assert.equal(estadoDeOrquestador(encargo("e", { estado: "error" })), "error");
});

test("un orquestador en consulta pide decisión con la flecha de vuelta hacia el líder", () => {
  const o = encargo("o1", {
    estado: "consulta",
    propuesta: { resumen: "Hay dos caminos", opciones: [], recomendacion: "" },
  });
  const g = grafoCon([o]);
  const n = g.nodos.find((x) => x.id === "orq:o1")!;
  assert.equal(n.tipo, "orquestador");
  assert.equal(n.estado, "decision");
  assert.equal(n.subtitulo, "Hay dos caminos");
  assert.equal(n.encargo, o);
  const a = g.aristas.find((x) => x.a === "orq:o1")!;
  assert.equal(a.de, "lider:sid-1");
  assert.equal(a.inversa, true);
  assert.equal(a.etiquetaClave, "consulta");
  assert.equal(a.particula, true);
  assert.equal(g.resumen.decision, 1);
});

test("los workers de un orquestador cuelgan de su nodo y las cadenas pasan a la columna siguiente", () => {
  const g = grafoCon(
    [encargo("o1", { workers: ["w1", "w2"] })],
    // w3 es más nuevo y w4 sigue a w3: el orden de llegada no tiene que cambiar las columnas.
    [hilo("w1"), hilo("w2"), hilo("w3", { sigue_de: "w1", inicio: 1700000100 }), hilo("w4", { sigue_de: "w3", inicio: 1700000200 })],
  );
  const nodo = (id: string) => g.nodos.find((x) => x.id === id)!;
  const orq = nodo("orq:o1");
  for (const id of ["w:w1", "w:w2"]) {
    assert.ok(nodo(id).x > orq.x);
    assert.equal(g.aristas.find((a) => a.a === id)?.de, "orq:o1");
  }
  assert.equal(nodo("w:w1").y, orq.y);
  assert.ok(nodo("w:w3").x > nodo("w:w1").x);
  assert.equal(nodo("w:w4").x, nodo("w:w3").x);
  assert.notEqual(nodo("w:w4").y, nodo("w:w3").y);
  assert.equal(g.resumen.corriendo, 5);

  const rel = cadenaRelacionada(g.aristas, "w:w3")!;
  assert.ok(["lider:sid-1", "orq:o1", "w:w1", "w:w3"].every((id) => rel.has(id)));
  assert.ok(!rel.has("w:w2"));
});

// ── Auto-expiración de nodos terminados y fallidos ──
const T0 = 1700000000;
const grafoExp = (ahora: number, workers: Hilo[], extra: Partial<ParamsGrafo> = {}) =>
  armarGrafo({
    ahora,
    lider: lider(),
    workers,
    estadoWorker: (h) => h.estado as Estado,
    subagentes: [],
    tituloWorker: (h) => h.tarea,
    tiempoWorker: () => "12 s",
    modeloCorto: (m) => m ?? "",
    textos: TEXTOS,
    ...extra,
  });

test("sin `ahora` nada expira y `ocultos` queda vacío", () => {
  const g = grafoExp(undefined as unknown as number, [hilo("w1", { estado: "listo" })]);
  assert.equal(g.ocultos.length, 0);
  assert.equal(g.nodos.find((n) => n.id === "w:w1")!.expiraEnS, undefined);
});

test("un worker listo sigue 60 s con cuenta regresiva y después pasa a ocultos", () => {
  const w = hilo("w1", { estado: "listo", inicio: T0 });
  const g1 = grafoExp(T0 + 30, [w]);
  const n = g1.nodos.find((x) => x.id === "w:w1")!;
  assert.equal(n.expiraEnS, 30);
  assert.equal(n.expiraPct, 50);
  assert.equal(g1.resumen.listo, 1);
  assert.equal(g1.ocultos.length, 0);

  const g2 = grafoExp(T0 + 61, [w]);
  assert.ok(!g2.nodos.some((x) => x.id === "w:w1"));
  assert.ok(!g2.aristas.some((a) => a.a === "w:w1"));
  assert.equal(g2.resumen.listo, 0);
  assert.equal(g2.ocultos.length, 1);
  assert.equal(g2.ocultos[0]!.id, "w:w1");
  assert.equal(g2.ocultos[0]!.finEn, T0);
  assert.equal(g2.ocultos[0]!.tipo, "worker");
  assert.equal(g2.ocultos[0]!.titulo, "Tarea w1");
});

test("el fin de un worker usa frenado_en, murio_en o inicio + duración", () => {
  const g = grafoExp(T0 + 100, [
    hilo("a", { estado: "listo", duracion_s: 50 }), // fin T0+50 → rem 10
    hilo("b", { estado: "listo", duracion_s: 50, murio_en: T0 + 90 }), // fin T0+90 → rem 50
  ]);
  assert.equal(g.nodos.find((n) => n.id === "w:a")!.expiraEnS, 10);
  assert.equal(g.nodos.find((n) => n.id === "w:b")!.expiraEnS, 50);
});

test("un worker con error sigue 300 s y pasa a ocultos después", () => {
  const w = hilo("w1", { estado: "murio", inicio: T0 });
  const n = grafoExp(T0 + 120, [w]).nodos.find((x) => x.id === "w:w1")!;
  assert.equal(n.expiraEnS, 180);
  assert.equal(n.expiraPct, 60);
  const g2 = grafoExp(T0 + 301, [w]);
  assert.ok(!g2.nodos.some((x) => x.id === "w:w1"));
  assert.equal(g2.resumen.error, 0);
  assert.equal(g2.ocultos[0]!.estado, "error");
});

test("los plazos se pueden cambiar con `expiracion`", () => {
  const g = grafoExp(T0 + 11, [hilo("w1", { estado: "listo" })], { expiracion: { listoS: 10 } });
  assert.equal(g.ocultos.length, 1);
});

test("workers activos, en decisión o en cola nunca expiran", () => {
  const ws = [
    hilo("r", { estado: "trabajando" }),
    hilo("d", { estado: "decision", decision: "¿?" }),
    hilo("q", { estado: "trabajando", en_cola: true }),
  ];
  const g = grafoExp(T0 + 10 * 3600, ws);
  assert.equal(g.ocultos.length, 0);
  for (const id of ["w:r", "w:d", "w:q"]) {
    const n = g.nodos.find((x) => x.id === id)!;
    assert.ok(n, id);
    assert.equal(n.expiraEnS, undefined);
  }
});

test("subagentes y orquestadores terminados o fallidos expiran, y `ocultos` va del más reciente al más viejo", () => {
  const sub = (id: string, estado: Subagente["estado"], ultimo_en: number): Subagente => ({
    id,
    sid: "sid-1",
    descripcion: `Sub ${id}`,
    tipo: "Explore",
    modelo: "haiku",
    estado,
    inicio: ultimo_en - 5,
    ultimo_en,
    ultimo: null,
    tokens: 0,
    resultado: null,
    hay_mas: false,
    esfuerzo: null,
  });
  const g = grafoExp(T0 + 1000, [hilo("w1", { estado: "listo", inicio: T0 + 900 })], {
    subagentes: [sub("s1", "terminado", T0 + 100), sub("s2", "error", T0 + 800), sub("s3", "terminado", T0 + 990), sub("s4", "corriendo", T0)],
    orquestadores: [
      encargo("o1", { estado: "listo", actualizado: T0 + 500 }),
      encargo("o2", { estado: "error", actualizado: T0 + 950 }),
      encargo("o3", { estado: "ejecutando", actualizado: T0 }),
    ],
  });
  // s1 (listo hace 900 s) y o1 (listo hace 500 s) expiraron; s2 (error hace 200 s) y o2 (error hace 50 s) siguen.
  assert.deepEqual(g.ocultos.map((o) => o.id), ["w:w1", "orq:o1", "sub:s1"]);
  assert.ok(g.nodos.some((n) => n.id === "sub:s2" && n.expiraEnS === 100));
  assert.ok(g.nodos.some((n) => n.id === "sub:s3" && n.expiraEnS === 50));
  assert.ok(g.nodos.some((n) => n.id === "orq:o2" && n.expiraEnS === 250));
  assert.ok(g.nodos.some((n) => n.id === "sub:s4" && n.expiraEnS === undefined));
  assert.ok(g.nodos.some((n) => n.id === "orq:o3" && n.expiraEnS === undefined));
  const orq1 = g.ocultos.find((o) => o.id === "orq:o1")!;
  assert.equal(orq1.tipo, "orquestador");
  assert.ok(orq1.encargo);
  assert.equal(g.ocultos.find((o) => o.id === "sub:s1")!.tipo, "subagente");
  assert.ok(!g.aristas.some((a) => a.a === "orq:o1" || a.a === "sub:s1"));
  for (let i = 1; i < g.ocultos.length; i++) assert.ok(g.ocultos[i - 1]!.finEn >= g.ocultos[i]!.finEn);
});

test("un worker activo cuyo padre expiró queda colgado del líder sin aristas huérfanas", () => {
  const padre = hilo("p", { estado: "listo", inicio: T0 });
  const hijo = hilo("h", { estado: "trabajando", sigue_de: "p", inicio: T0 + 10 });
  const g = grafoExp(T0 + 500, [padre, hijo]);
  assert.ok(!g.nodos.some((n) => n.id === "w:p"));
  assert.equal(g.aristas.find((a) => a.a === "w:h")?.de, "lider:sid-1");

  // Lo mismo si el que expiró es el orquestador que lo reclamaba.
  const g2 = grafoExp(T0 + 500, [hijo], { orquestadores: [encargo("o1", { estado: "listo", workers: ["h"], actualizado: T0 })] });
  assert.ok(!g2.nodos.some((n) => n.id === "orq:o1"));
  assert.equal(g2.aristas.find((a) => a.a === "w:h")?.de, "lider:sid-1");

  const ids = new Set(g.nodos.map((n) => n.id));
  for (const a of [...g.aristas, ...g2.aristas]) assert.ok(a.de.startsWith("lider:") || ids.has(a.de) || g2.nodos.some((n) => n.id === a.de));
});

test("el flujo de un líder también dibuja los workers lanzados sin jefe en su proyecto, como nodo propio y sin arista", () => {
  const l = lider();
  const conLider = hilo("a");
  const sinJefe = hilo("b", { jefe: null, jefe_id: null });
  const deOtroProyecto = hilo("c", { jefe: null, jefe_id: null, proyecto: "otro" });
  const deOtroLider = hilo("d", { jefe: "otro-lider", jefe_id: "sid-2" });
  const archivado = hilo("e", { jefe: null, jefe_id: null, estado: "archivado" });
  const encadenado = hilo("f", { jefe: null, jefe_id: "sid-remoto", sigue_de: sinJefe.id });
  const todos = [conLider, sinJefe, deOtroProyecto, deOtroLider, archivado, encadenado];
  const workers = workersDelFlujo(todos, l, new Set(["sid-1"]));
  assert.deepEqual(workers.map((h) => h.id), ["a", "b", "f"]);

  const g = armarGrafo({
    lider: l,
    subagentes: [],
    workers,
    estadoWorker: () => "trabajando",
    tituloWorker: (h) => h.tarea,
    tiempoWorker: () => "",
    modeloCorto: (m) => m ?? "",
    textos: TEXTOS,
  });
  const nodoSin = g.nodos.find((n) => n.id === "w:b");
  assert.ok(nodoSin, "el worker sin jefe es un nodo del mapa");
  assert.equal(nodoSin.estado, "run");
  assert.equal(nodoSin.sinLider, true);
  assert.equal(g.nodos.find((n) => n.id === "w:a")?.sinLider, undefined);
  assert.ok(g.aristas.some((a) => a.a === "w:a" && a.de === "lider:sid-1"), "el del líder sigue colgando de él");
  assert.ok(!g.aristas.some((a) => a.a === "w:b"), "el sin jefe no cuelga del líder");

  for (const [idioma, etiqueta] of [["es", "sin líder"], ["en", "no leader"]] as const) {
    const rotulado = etiquetarWorkersSinLider(g, l.id, tDe(idioma, "barra.sinJefe"));
    for (const nodo of g.nodos) {
      const esperado = nodo.id === "w:b" || nodo.id === "w:f" ? `${etiqueta} · ${nodo.subtitulo}` : nodo.subtitulo;
      assert.equal(rotulado.nodos.find((n) => n.id === nodo.id)?.subtitulo, esperado, `${idioma}: ${nodo.id}`);
    }
  }
});

// ---------- el mapa al costado: orden, flechas, ancho y cuándo se guarda solo ----------

const nodoMapa = (id: string, estado: EstadoNodo = "run"): NodoFlujo => ({ id, tipo: id === "L" ? "lider" : "worker", estado, titulo: id, subtitulo: "", modelo: "", contexto: "", tiempo: "", x: 0, y: 0, w: 0 });
const cable = (de: string, a: string, tipo: EstadoNodo = "run"): AristaFlujo => ({ id: `${de}->${a}`, de, a, tipo, etiquetaClave: "enCurso", particula: false, inversa: tipo === "decision" });
const mapaDe = (n: number, ancho = 460, alto = 900, pasos?: ReadonlyMap<string, number>) => {
  const ids = Array.from({ length: n }, (_, i) => `w${i}`);
  return ubicarMapa([nodoMapa("L", "lider"), ...ids.map((id) => nodoMapa(id))], ids.map((id) => cable("L", id)), { ancho, alto, pasos });
};
const sePisan = (a: Caja, b: Caja) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("mapa: con uno solo va uno arriba del otro y la flecha baja derecha", () => {
  const m = mapaDe(1, 284);
  assert.equal(m.forma, "recta");
  const c = m.flechas[0]!.camino;
  assert.equal(c.x0, c.x1);
  assert.ok(c.y1 > c.y0);
  assert.equal(puntosDe(c).length, 2);
});

test("mapa: con nueve el líder queda a la izquierda, nadie se pisa y todo entra en el ancho justo", () => {
  const m = mapaDe(9, anchoJusto(9));
  assert.equal(m.forma, "peine");
  assert.ok(m.w <= anchoJusto(9));
  const cajas = [...m.cajas.values()];
  cajas.forEach((a, i) => cajas.slice(i + 1).forEach((b) => assert.equal(sePisan(a, b), false)));
  for (const f of m.flechas) assert.equal(f.camino.xt, m.flechas[0]!.camino.xt);
});

test("mapa: con poco ancho el líder pasa arriba y las tarjetas no se salen", () => {
  const m = mapaDe(4, 284);
  assert.equal(m.forma, "baja");
  for (const c of m.cajas.values()) assert.ok(c.x >= 0 && c.x + c.w <= 285);
  assert.ok([...m.cajas.values()].slice(1).every((c) => c.y > m.cajas.get("L")!.y + m.cajas.get("L")!.h));
});

test("mapa: los pasos hechos van con tres o menos y sólo si no obligan a deslizar", () => {
  const pasos = new Map([["w0", 3], ["w1", 2]]);
  const rica = mapaDe(3, 460, 900, pasos);
  assert.equal(rica.conPasos, true);
  assert.ok(rica.cajas.get("w0")!.h > rica.cajas.get("w1")!.h);
  assert.equal(mapaDe(3, 460, 260, pasos).conPasos, false);
  assert.equal(mapaDe(4, 460, 900, pasos).conPasos, false);
});

test("mapa: el que sigue de otro va debajo de él, corrido, y el suelto queda sin flecha", () => {
  const nodos = [nodoMapa("L", "lider"), nodoMapa("a"), nodoMapa("b"), nodoMapa("hijo"), nodoMapa("suelto")];
  const aristas = [cable("L", "a"), cable("L", "b", "decision"), cable("a", "hijo")];
  assert.deepEqual(enArbol(nodos, aristas).map((x) => [x.nodo.id, x.nivel]), [["a", 1], ["hijo", 2], ["b", 1], ["suelto", 1]]);
  const m = ubicarMapa(nodos, aristas, { ancho: 460, alto: 900 });
  assert.ok(m.cajas.get("hijo")!.x > m.cajas.get("a")!.x);
  assert.equal(m.flechas.some((f) => f.a === "suelto"), false);
  assert.equal(m.flechas.at(-1)!.a, "b", "la que pide algo se dibuja encima");
});

test("mapa: el resultado vuelve por el mismo camino que el encargo", () => {
  const c = mapaDe(3).flechas[0]!.camino;
  const ida = cuadrosDeViaje(c, false);
  const vuelta = cuadrosDeViaje(c, true);
  assert.deepEqual([ida[0]!.offset, ida.at(-1)!.offset], [0, 1]);
  assert.deepEqual(vuelta.map((p) => [p.x, p.y]), ida.map((p) => [p.x, p.y]).reverse());
  assert.ok(ida.every((p, i) => i === 0 || p.offset > ida[i - 1]!.offset));
});

test("cámara: al 100 % aunque no entre, y deslizar no pierde el mapa", () => {
  assert.deepEqual(camaraJusta({ w: 460, h: 1200 }, 460, 700), { x: 0, y: 0, z: 1 });
  assert.equal(sujetar({ x: 0, y: -5000, z: 1 }, { w: 460, h: 1200 }, 460, 700).y, -500);
  assert.ok(camaraEntera([{ x: 0, y: 0, w: 460, h: 1200 }], 460, 700).z < 1);
});

test("ancho: el mapa toma lo justo, respeta lo elegido y el chat nunca baja de lo cómodo", () => {
  assert.equal(repartir(1400, anchoJusto(1), null).mapa, anchoJusto(1));
  assert.ok(anchoJusto(9) > anchoJusto(1));
  assert.equal(repartir(1400, 468, 600).mapa, 600);
  for (const total of [760, 900, 1400]) assert.ok(total - DIVISOR - repartir(total, 468, 5000).mapa >= CHAT_COMODO);
  assert.equal(repartir(600, 468, null).mapa, 0, "si no entra, no aprieta al chat");
});

test("lugar: se guarda solo sin nadie trabajando y vuelve con uno, salvo que la persona lo haya cerrado", () => {
  let l: LugarFlujo = { abierto: true, guardado: false };
  l = lugarTras(l, { que: "vencio" });
  assert.equal(seVe(l), false);
  l = lugarTras(l, { que: "activos", hay: true });
  assert.equal(seVe(l), true);
  l = lugarTras(l, { que: "tocar" });
  assert.equal(seVe(lugarTras(l, { que: "activos", hay: true })), false, "cerrado a mano no vuelve solo");
  const vacio = lugarTras({ abierto: true, guardado: false }, { que: "chat", hay: false });
  assert.equal(seVe(vacio), false);
  assert.equal(seVe(lugarTras(vacio, { que: "tocar" })), true, "tocar el botón lo trae aunque no haya nadie");
  assert.equal(activosDe({ corriendo: 0, decision: 1, error: 3, listo: 2, cola: 0 }), 1);
});

test("el paso que deja de ser el de ahora pasa a hecho, sin repetirse y hasta tres", () => {
  const vista = (n: number, error = false) =>
    new Map([["w1", { id: "w1", sello: `${n}`, t: n, paso: { id: `p${n}`, nombre: "Read", detalle: null, entrada: { file_path: `/srv/${n}.ts` }, resultado: error ? { texto: "", error } : null, evento: null } }]]);
  let h = sumarHechos(SIN_HECHOS, vista(1));
  assert.deepEqual(h.get("w1")?.lista, []);
  h = sumarHechos(sumarHechos(h, vista(1, true)), vista(2));
  assert.deepEqual(h.get("w1")?.lista.map((p) => [p.id, p.fallo]), [["p1", true]]);
  // Pensando entre dos pasos, o sin respuesta, no se pierde nada.
  h = sumarHechos(sumarHechos(h, new Map([["w1", { id: "w1", sello: "x", t: 3, paso: null }]])), new Map());
  for (const n of [3, 4, 5, 5]) h = sumarHechos(h, vista(n));
  assert.deepEqual(h.get("w1")?.lista.map((p) => p.id), ["p2", "p3", "p4"]);
});

test("de la lista entera salen los últimos tres hechos, sin el que corre ni el de ahora", () => {
  const p = (id: string, estado: string) => ({ id, estado, titulo: id }) as never;
  const r = pasosDeVista([p("a", "listo"), p("b", "fallo"), p("c", "listo"), p("d", "listo"), p("e", "listo"), p("f", "corriendo")], "e", (x) => x.titulo);
  assert.deepEqual(r, [{ id: "b", texto: "b", fallo: true }, { id: "c", texto: "c", fallo: false }, { id: "d", texto: "d", fallo: false }]);
});

test("sólo se anima lo que cambió: el que nace, el que termina y el que pide", () => {
  const antes = new Map<string, EstadoNodo>([["a", "run"], ["b", "run"], ["c", "ok"], ["d", "run"]]);
  const ahora = new Map<string, EstadoNodo>([["a", "ok"], ["b", "decision"], ["c", "ok"], ["d", "error"], ["e", "queue"]]);
  assert.deepEqual(novedadesDe(antes, ahora), { nacen: ["e"], terminan: ["a"], piden: ["b", "d"] });
  assert.deepEqual(novedadesDe(ahora, ahora), { nacen: [], terminan: [], piden: [] });
});

test("el trazo de una flecha dobla con esquina redonda en las tres formas del mapa", () => {
  assert.equal(trazoDe({ x0: 0, y0: 10, xt: 20, y1: 10, x1: 40 }, 8), "M 0 10 H 40");
  assert.equal(trazoDe({ x0: 5, y0: 0, xt: 5, y1: 30, x1: 5 }, 8), "M 5 0 V 30");
  assert.equal(trazoDe({ x0: 5, y0: 0, xt: 5, y1: 30, x1: 25 }, 8), "M 5 0 V 22 Q 5 30 13 30 H 25");
  assert.equal(trazoDe({ x0: 0, y0: 0, xt: 20, y1: -50, x1: 40 }, 8), "M 0 0 H 12 Q 20 0 20 -8 V -42 Q 20 -50 28 -50 H 40");
  // Muy cerca, la esquina se achica en vez de pasarse de largo.
  assert.equal(trazoDe({ x0: 0, y0: 0, xt: 20, y1: 6, x1: 40 }, 8), "M 0 0 H 17 Q 20 0 20 3 V 3 Q 20 6 23 6 H 40");
});

// ---------- el mapa en columnas (arriba del chat y flotando) ----------
/** `n` ayudantes; con `hondo`, el segundo tiene dos que cuelgan de él. */
const ramas = (n: number, hondo = false) => {
  const ids = Array.from({ length: n }, (_, i) => `w${i}`);
  const hijos = hondo ? ["h0", "h1"] : [];
  return {
    nodos: [nodoMapa("L", "lider"), ...[...ids, ...hijos].map((id, i) => nodoMapa(id, i % 4 === 3 ? "ok" : "run"))],
    aristas: [...ids.map((id) => cable("L", id)), ...hijos.map((id) => cable("w1", id))],
  };
};

test("al costado el mapa da lo mismo que antes de sumarle las columnas", () => {
  const todos = [0, 1, 2, 3, 5, 9, 14].flatMap((n) =>
    [false, n > 1].flatMap((hondo) =>
      [284, 460, 700].flatMap((ancho) =>
        [1, 1.125].map((u) => {
          const { nodos, aristas } = ramas(n, hondo);
          const m = ubicarMapa(nodos, aristas, { ancho, alto: 900, u, pasos: new Map([["w0", 2]]) });
          return [m, [...m.cajas], m.flechas.map((f) => trazoDe(f.camino, 8))];
        }),
      ),
    ),
  );
  assert.equal(createHash("sha256").update(JSON.stringify(todos)).digest("hex"), "a6789797e8a34d6a98b7176515a3be3de6afda021cc56eb22d555ec333819486");
});

test("en columnas ninguna flecha pasa por encima de una tarjeta y ninguna tarjeta pisa a otra", () => {
  for (const n of [1, 2, 3, 4, 9, 14])
    for (const hondo of [false, n > 1])
      for (const ancho of [500, 716, 1056, 1556])
        for (const modo of ["baja", "junta"] as const)
          for (const alto of [240, 420, 900]) {
            const { nodos, aristas } = ramas(n, hondo);
            const { mapa } = encajarEnColumnas(nodos, aristas, { ancho, alto }, { modo, pie: modo === "junta" ? 52 : 0 });
            const donde = `${n} ayudantes, ${ancho}x${alto}, ${modo}${hondo ? ", con nietos" : ""}`;
            const cajas = [...mapa.cajas];
            for (const [id, c] of cajas) {
              assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= mapa.w + 1 && c.y + c.h <= mapa.h + 1, `${donde}: ${id} se sale`);
              for (const [otro, d] of cajas) if (id < otro) assert.ok(c.x + c.w <= d.x || d.x + d.w <= c.x || c.y + c.h <= d.y || d.y + d.h <= c.y, `${donde}: ${id} pisa a ${otro}`);
            }
            assert.equal(mapa.flechas.length, aristas.length);
            for (const f of mapa.flechas) {
              const ps = puntosDe(f.camino);
              ps.slice(1).forEach(([x, y], i) => {
                const [x0, y0] = ps[i]!;
                for (const [id, c] of cajas)
                  assert.ok(Math.max(x, x0) <= c.x || Math.min(x, x0) >= c.x + c.w || Math.max(y, y0) <= c.y || Math.min(y, y0) >= c.y + c.h, `${donde}: la flecha a ${f.a} cruza ${id}`);
              });
            }
          }
});

test("en columnas: pocos van en una si entran; muchos, en las que pida el lugar", () => {
  const filasDe = (n: number, ancho: number, alto: number, modo: "baja" | "junta") => {
    const { nodos, aristas } = ramas(n);
    const { mapa, z } = encajarEnColumnas(nodos, aristas, { ancho, alto }, { modo });
    return { columnas: new Set([...mapa.cajas].slice(1).map(([, c]) => c.x)).size, z };
  };
  assert.deepEqual(filasDe(3, 1556, 400, "baja"), { columnas: 1, z: 1 });
  assert.deepEqual(filasDe(9, 1556, 600, "baja"), { columnas: 3, z: 1 });
  assert.deepEqual(filasDe(9, 1556, 700, "junta"), { columnas: 2, z: 1 });
  assert.equal(filasDe(9, 716, 234, "baja").z < 1, true, "sin lugar se achica apenas antes de tener que deslizar");
});

test("mapa del celular: siempre de arriba hacia abajo, de lado a lado y nada de menos de 44 px", () => {
  for (const ancho of [360, 412]) {
    for (const cuantos of [1, 3, 9]) {
      const ids = Array.from({ length: cuantos }, (_, i) => `w${i}`);
      const nodos = [nodoMapa("L", "lider"), ...ids.map((id, i) => nodoMapa(id, i === 1 ? "ok" : "run"))];
      const m = ubicarMapa(nodos, ids.map((id) => cable("L", id)), { ancho, alto: 800, celular: true });
      assert.equal(m.forma, "baja");
      assert.equal(m.w, ancho);
      const cajas = [...m.cajas.values()];
      for (const [i, c] of cajas.entries()) {
        assert.ok(c.x >= 0 && c.x + c.w <= ancho && c.h >= 44, `${ancho}, ${cuantos}: ${JSON.stringify(c)}`);
        if (i) assert.ok(c.y >= cajas[i - 1]!.y + cajas[i - 1]!.h, `${ancho}, ${cuantos}: se pisan`);
      }
    }
  }
});

// ---------- el mapa con la pantallita en vivo de cada uno ----------

const conCajas = (n: number, alto: number) => new Map(Array.from({ length: n }, (_, i) => [`w${i}`, alto] as const));
/** Las formas de hoy, con `caja` o sin ella. */
const FORMAS: Record<string, (n: number, alto: number, caja?: ReadonlyMap<string, number>) => Mapa> = {
  recta: (_n, alto, caja) => ubicarMapa(ramas(1).nodos, ramas(1).aristas, { ancho: 284, alto, caja }),
  peine: (n, alto, caja) => ubicarMapa(ramas(n).nodos, ramas(n).aristas, { ancho: 700, alto, caja }),
  baja: (n, alto, caja) => ubicarMapa(ramas(n).nodos, ramas(n).aristas, { ancho: 300, alto, caja }),
  celular: (n, alto, caja) => ubicarMapa(ramas(n).nodos, ramas(n).aristas, { ancho: 390, alto, celular: true, caja }),
  // El alto, ya achicado como se ve.
  columnas: (n, alto, caja) => {
    const { mapa, z } = encajarEnColumnas(ramas(n).nodos, ramas(n).aristas, { ancho: 1056, alto, caja }, { modo: "baja" });
    return { ...mapa, h: mapa.h * z };
  },
};

const sinPisarse = (m: Mapa, donde: string) => {
  const cajas = [...m.cajas.values()];
  cajas.forEach((a, i) => cajas.slice(i + 1).forEach((b) => assert.equal(sePisan(a, b), false, donde)));
  for (const c of cajas) assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= m.w + 1 && c.y + c.h <= m.h + 1, `${donde}: se sale ${JSON.stringify(c)}`);
};

test("la pantallita nunca baja del mínimo ni desaparece: si no entran, el mapa crece y se desliza", () => {
  for (const [forma, hacer] of Object.entries(FORMAS))
    for (const n of forma === "recta" ? [1] : [1, 2, 3, 4, 6, 9])
      for (let alto = 100; alto <= 1600; alto += 40) {
        const m = hacer(n, alto, conCajas(n, M.cajaMax));
        const donde = `${forma}, ${n}, ${alto}`;
        assert.ok(m.altoCaja! >= M.cajaMin && m.altoCaja! <= M.cajaMax, `${donde}: ${m.altoCaja}`);
        sinPisarse(m, donde);
        for (const x of ramas(n).nodos.slice(1)) if (x.estado === "run") assert.equal(m.cajas.get(x.id)!.h, M.cab + m.altoCaja!, `${donde}: ${x.id}`);
      }
});

test("con lugar de sobra las pantallitas crecen; uno solo se ve grande", () => {
  for (const [forma, hacer] of Object.entries(FORMAS)) {
    let antes = 0;
    for (let alto = 500; alto <= 1600; alto += 50) {
      const h = hacer(1, alto, conCajas(1, M.cajaMax)).altoCaja!;
      assert.ok(h >= antes, `${forma}, ${alto}`);
      antes = h;
    }
    assert.equal(antes, M.cajaMax, forma);
  }
});

test("al costado: de a dos sólo si entran al ancho mínimo, y con seis o más siempre que entren", () => {
  const de = (n: number, ancho: number, alto: number) => {
    const m = ubicarMapa(ramas(n).nodos, ramas(n).aristas, { ancho, alto, caja: conCajas(n, M.cajaMax) });
    const xs = new Set([...m.cajas].slice(1).map(([, c]) => c.x));
    return { forma: m.forma, columnas: xs.size, m };
  };
  assert.equal(de(1, 600, 900).forma, "recta");
  assert.equal(de(3, 500, 900).forma, "monitores");
  assert.equal(de(6, 560, 900).columnas, 1, "sin ancho para dos, una");
  const dos = de(6, 620, 650);
  assert.deepEqual([dos.forma, dos.columnas], ["espina", 2]);
  for (const c of [...dos.m.cajas.values()].slice(1)) assert.ok(c.w >= M.pantalla);
  assert.equal(de(9, 620, 650).columnas, 2);
  assert.ok(de(9, 620, 650).m.h > 650, "se desliza");
  assert.equal(de(9, 620, 650).m.altoCaja, M.cajaComoda, "al deslizar quedan cómodas, no al mínimo");
  // Cuatro que en una columna no entran se reparten el lugar en dos.
  assert.equal(de(4, 620, 600).columnas, 2);
  assert.ok(de(4, 620, 600).m.h <= 601);
});

test("al costado con dos columnas, ninguna flecha cruza una tarjeta", () => {
  for (const hondo of [false, true]) {
    const { nodos, aristas } = ramas(7, hondo);
    const m = ubicarMapa(nodos, aristas, { ancho: 700, alto: 700, caja: pantallasDe(nodos.map((x) => ({ ...x, hilo: {} as Hilo }))) });
    assert.equal(m.forma, "espina");
    for (const f of m.flechas) {
      const ps = puntosDe(f.camino);
      ps.slice(1).forEach(([x, y], i) => {
        const [x0, y0] = ps[i]!;
        for (const [id, c] of m.cajas)
          assert.ok(Math.max(x, x0) <= c.x || Math.min(x, x0) >= c.x + c.w || Math.max(y, y0) <= c.y || Math.min(y, y0) >= c.y + c.h, `la flecha a ${f.a} cruza ${id}`);
      });
    }
  }
});

test("en el celular va una sola columna, de lado a lado", () => {
  for (const n of [1, 3, 6]) {
    const m = ubicarMapa(ramas(n).nodos, ramas(n).aristas, { ancho: 412, alto: 780, celular: true, caja: conCajas(n, M.cajaMax) });
    assert.equal(new Set([...m.cajas].slice(1).map(([, c]) => c.x)).size, 1);
    for (const c of [...m.cajas.values()].slice(1)) assert.ok(c.w >= 370, `${n}: ${c.w}`);
    assert.equal(m.w, 412);
  }
});

test("arriba y flotando: con pantallitas no se achica con zoom", () => {
  for (const modo of ["baja", "junta"] as const)
    for (const alto of [200, 320, 500]) {
      const { mapa, z } = encajarEnColumnas(ramas(9).nodos, ramas(9).aristas, { ancho: 900, alto, caja: conCajas(9, M.cajaMax) }, { modo });
      assert.equal(z, 1);
      assert.ok(mapa.altoCaja! >= M.cajaMin);
      sinPisarse(mapa, `${modo}, ${alto}`);
    }
});

test("arriba y flotando, al deslizar el líder queda arriba y a la vista", () => {
  const { mapa } = encajarEnColumnas(ramas(9).nodos, ramas(9).aristas, { ancho: 900, alto: 320, caja: conCajas(9, M.cajaMax) }, { modo: "baja" });
  assert.ok(mapa.h > 320);
  assert.equal(mapa.cajas.get("L")!.y, M.margen);
});

test("la pantallita es sólo del que trabaja y la pidió", () => {
  const nodos = [nodoMapa("L", "lider"), nodoMapa("a"), nodoMapa("b", "ok"), nodoMapa("c", "decision"), nodoMapa("d")];
  const m = ubicarMapa(nodos, ["a", "b", "c", "d"].map((id) => cable("L", id)), { ancho: 700, alto: 2000, caja: new Map([["a", 200], ["b", 200], ["c", 200]]) });
  assert.deepEqual(["a", "b", "c", "d"].map((id) => m.cajas.get(id)!.h), [M.cab + 200, M.altoListo, M.alto, M.alto]);
  assert.deepEqual([...pantallasDe(nodos.map((x) => ({ ...x, hilo: {} as Hilo })))].map(([id]) => id), ["a", "d"]);
});

test("el orden no salta: los que estaban quedan y los nuevos van al final", () => {
  assert.deepEqual(ordenEstable([], ["a", "b"]), ["a", "b"]);
  assert.deepEqual(ordenEstable(["a", "b", "c"], ["n", "c", "a", "b"]), ["a", "b", "c", "n"]);
  assert.deepEqual(ordenEstable(["a", "b", "c"], ["c", "a"]), ["a", "c"]);
});

test("deslizado, lo que se mira queda donde estaba aunque cambie lo de arriba", () => {
  const caja = (y: number, h: number): Caja => ({ x: 0, y, w: 100, h });
  const antes = new Map([["a", caja(0, 200)], ["b", caja(210, 200)], ["c", caja(420, 200)]]);
  // «a» termina y se achica: lo que se mira (b) sube 162 y la vista con él.
  const despues = new Map([["a", caja(0, 38)], ["b", caja(48, 200)], ["c", caja(258, 200)]]);
  assert.equal(correrAncla(antes, despues, 205), -162);
  assert.equal(correrAncla(antes, despues, 0), 0, "sin deslizar no se toca");
  assert.equal(correrAncla(antes, despues, 230), -162, "«b» cruza el borde y «c» empieza a la vista: da lo mismo");
  assert.equal(correrAncla(antes, despues, 205, new Set(["b"])), -162);
});

test("cuántos quedan abajo de la vista", () => {
  const caja = (y: number): Caja => ({ x: 0, y, w: 100, h: 200 });
  const cajas = new Map([["L", caja(0)], ["a", caja(100)], ["b", caja(310)], ["c", caja(520)]]);
  assert.equal(quedanAbajo(cajas, "L", 0, 1, 400), 1);
  assert.equal(quedanAbajo(cajas, "L", -200, 1, 400), 0);
  assert.equal(quedanAbajo(cajas, "L", 0, 1, 120), 3);
});

test("con la medida vacía el mapa queda igual que sin ella", () => {
  for (const [forma, hacer] of Object.entries(FORMAS))
    for (const alto of [240, 420, 900]) {
      const { altoCaja, ...m } = hacer(4, alto, new Map());
      assert.equal(altoCaja, 0);
      const { altoCaja: _, ...sin } = hacer(4, alto);
      assert.deepEqual(m, sin, `${forma}, ${alto}`);
    }
});

test("el worker se llama en Flow como adentro: el título corto, no el brief", () => {
  const brief = "Objetivo: hacer las texturas finales del conjunto blanco, las que van a la venta.\nArchivos: texturas/";
  const titulos = (extra: Partial<Hilo>) =>
    armarGrafo({
      lider: lider(),
      liderNuevo: false,
      actividadLider: null,
      contextoLider: "",
      cacheLider: "",
      workers: [hilo("w1", { tarea: brief, ...extra })],
      estadoWorker: (h) => h.estado,
      subagentes: [],
      tituloWorker: (h) => h.tarea,
      tiempoWorker: () => "",
      modeloCorto: (m) => m ?? "",
      textos: TEXTOS,
    }).nodos.find((n) => n.tipo === "worker")!.titulo;
  assert.equal(titulos({ titulo: "Texturas finales del conjunto" }), "Texturas finales del conjunto");
  assert.equal(titulos({}), tituloTarea(brief));
  assert.ok(!titulos({}).startsWith("Objetivo"));
  // Sin tarea todavía, lo que diga la barra («Arrancando…»).
  assert.equal(titulos({ tarea: "" }), "");
});
