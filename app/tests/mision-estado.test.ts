// El panel «Misión» con palabras: la franja de estado, el caché, «Tu turno» y cómo se ordenan y se cuentan las tareas (mision-logica.ts).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { armarTareas, contarEspera, estadoCache, estadoMision, imagenesDelChat, mismasImagenes, miniaturasDe, motivoCorto, pendientesDelChat, renglonesDeTurno, SIN_ESPERA, totalEspera, tramo, yaHecho, type Espera } from "../src/paneles/mision-logica.ts";
import type { Hilo } from "../src/datos/contrato.ts";
import type { SesionLider } from "../electron/sesion-lider-texto.ts";

const ahora = 1_800_000_000;
const MIN = 60;
const HORA = 3600;

const hilo = (id: string, extra: Partial<Hilo> = {}): Hilo =>
  ({ id, proyecto: "atlas", tarea: `tarea ${id}`, modelo: "sonnet", effort: "medium", origen: "pa", sigue_de: null, estado: "trabajando", en_cola: false, inicio: ahora - 600, duracion_s: null, puesto: null, rama: `pa/atlas/${id}`, commits: 0, ...extra }) as Hilo;
const marcha = (h: Hilo) => ({ h, estado: "trabajando" as const });

const base = { fallo: null, espera: SIN_ESPERA, ocupado: false, marcha: [], desde: null, actividad: 0, ahora };
const una = (e: Partial<Espera>): Espera => ({ ...SIN_ESPERA, ...e });

describe("la franja de estado", () => {
  test("te espera: cuenta lo que hay que contestar, de cualquier clase", () => {
    const e = una({ preguntas: 1 });
    assert.deepEqual(estadoMision({ ...base, espera: e, ocupado: true }), { tipo: "espera", espera: e });
    assert.equal(totalEspera(una({ preguntas: 2, permisos: 1, planes: 1 })), 4);
  });

  test("falló gana sobre todo lo demás y el motivo sale corto, en una línea", () => {
    const largo = "Se cortó la conexión\ncon el servidor  después de tres reintentos y no hubo forma de seguir con el turno que corría";
    const e = estadoMision({ ...base, fallo: largo, espera: una({ preguntas: 1 }), ocupado: true });
    assert.equal(e.tipo, "fallo");
    assert.ok(e.tipo === "fallo" && e.motivo.length <= 60 && !e.motivo.includes("\n") && e.motivo.endsWith("…"));
    assert.equal(motivoCorto("  corto  "), "corto");
  });

  test("trabajando: desde que empezó a responder; sin eso, desde el worker en marcha más viejo", () => {
    assert.deepEqual(estadoMision({ ...base, ocupado: true, desde: ahora - 90 }), { tipo: "trabajando", hace: { d: 0, h: 0, m: 1 } });
    const ws = [marcha(hilo("a", { inicio: ahora - 5 * MIN })), marcha(hilo("b", { inicio: ahora - 2 * MIN }))];
    assert.deepEqual(estadoMision({ ...base, marcha: ws }), { tipo: "trabajando", hace: { d: 0, h: 0, m: 5 } });
  });

  test("terminó: hace cuánto fue lo último; sin nada conocido, en reposo (nunca «idle» sin explicar)", () => {
    assert.deepEqual(estadoMision({ ...base, actividad: ahora - 4 * MIN }), { tipo: "termino", hace: { d: 0, h: 0, m: 4 } });
    assert.deepEqual(estadoMision(base), { tipo: "reposo" });
  });

  test("una duración se parte en días, horas y minutos; menos de un minuto queda en cero", () => {
    assert.deepEqual(tramo(30), { d: 0, h: 0, m: 0 });
    assert.deepEqual(tramo(2 * HORA + 5 * MIN), { d: 0, h: 2, m: 5 });
    assert.deepEqual(tramo(3 * 86400 + 5 * HORA), { d: 3, h: 0, m: 0 });
    assert.deepEqual(tramo(-5), { d: 0, h: 0, m: 0 });
  });
});

describe("el renglón del caché", () => {
  test("Claude con vencimiento: tibia con lo que queda, o fría si ya venció", () => {
    assert.deepEqual(estadoCache({ modelo: "claude-opus-5-5", vence: ahora + 50 * MIN, ahora }), { tipo: "tibia", queda: { d: 0, h: 0, m: 50 } });
    assert.deepEqual(estadoCache({ modelo: "claude-opus-5-5", vence: ahora - 1, ahora }), { tipo: "fria" });
    // Sin modelo (se desconoce) se asume Claude, como `cacheAplica`.
    assert.deepEqual(estadoCache({ modelo: null, vence: ahora + 10 * MIN, ahora }), { tipo: "tibia", queda: { d: 0, h: 0, m: 10 } });
  });

  test("sin vencimiento informado, o con un motor sin caché que venza, no hay renglón", () => {
    assert.equal(estadoCache({ modelo: "claude-opus-5-5", vence: null, ahora }), null);
    assert.equal(estadoCache({ modelo: "claude-opus-5-5", vence: undefined, ahora }), null);
    for (const modelo of ["codex:gpt-6.2-sol", "agy:gemini-3", "dsh:deepseek", "opencode:x"]) assert.equal(estadoCache({ modelo, vence: ahora + HORA, ahora }), null, modelo);
  });
});

describe("«Tu turno»: lo que hay que contestar en el chat", () => {
  const pregunta = { id: "p1", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: [{ question: "Elegí la columna izquierda", header: "Columna" }, { question: "¿Va con vidrio?", header: "" }] };
  const plan = { id: "p2", herramienta: "ExitPlanMode", detalle: null, plan: "\n## Plan: rehacer Misión\n\n1. La franja", preguntas: null };
  const permiso = { id: "p3", herramienta: "Bash", detalle: "npm test\n--watch", plan: null, preguntas: null };

  test("una por pregunta, un plan o un permiso por pedido, con su texto limpio", () => {
    assert.deepEqual(pendientesDelChat([pregunta, plan, permiso]), [
      { clave: "p1:0", tipo: "pregunta", texto: "Elegí la columna izquierda" },
      { clave: "p1:1", tipo: "pregunta", texto: "¿Va con vidrio?" },
      { clave: "p2", tipo: "plan", texto: "Plan: rehacer Misión" },
      { clave: "p3", tipo: "permiso", texto: "Bash: npm test" },
    ]);
    assert.deepEqual(pendientesDelChat([]), []);
  });

  test("contar: las del chat más las preguntas del tablero; un líder que pide sin decir qué cuenta una cosa", () => {
    assert.deepEqual(contarEspera(pendientesDelChat([pregunta, plan, permiso]), 2), { preguntas: 4, permisos: 1, planes: 1, otros: 0 });
    assert.deepEqual(contarEspera([], 0, true), { preguntas: 0, permisos: 0, planes: 0, otros: 1 });
    assert.deepEqual(contarEspera(pendientesDelChat([permiso]), 0, true), { preguntas: 0, permisos: 1, planes: 0, otros: 0 });
  });

  test("renglones: lo del chat primero, después las del tablero, hasta 3 y el resto contado", () => {
    const chat = pendientesDelChat([pregunta, plan, permiso]);
    const tablero = [{ id: "7", texto: "¿Borro la rama vieja?" }, { id: "8", texto: "¿Publico?" }];
    const r = renglonesDeTurno(chat, tablero);
    assert.deepEqual(r.visibles.map((x) => x.clave), ["p1:0", "p1:1", "p2"]);
    assert.equal(r.resto, 3);
    const solo = renglonesDeTurno([], tablero);
    assert.deepEqual(solo.visibles, [{ clave: "tablero:7", tipo: "pregunta", texto: "¿Borro la rama vieja?" }, { clave: "tablero:8", tipo: "pregunta", texto: "¿Publico?" }]);
    assert.equal(solo.resto, 0);
    assert.deepEqual(renglonesDeTurno(chat.slice(0, 1), tablero).visibles.map((x) => x.clave), ["p1:0", "tablero:7", "tablero:8"]);
  });

  test("renglones: un líder que pide sin detalle cuenta uno; sin nada, vacío", () => {
    assert.deepEqual(renglonesDeTurno([], [], true), { visibles: [{ clave: "abierto", tipo: "abierto", texto: null }], resto: 0 });
    assert.deepEqual(renglonesDeTurno(pendientesDelChat([permiso]), [], true).visibles.map((x) => x.tipo), ["permiso"]);
    assert.deepEqual(renglonesDeTurno([], []), { visibles: [], resto: 0 });
  });
});

describe("las tareas", () => {
  const p = (n: number, hecho: boolean, texto: string, tablero: number | null = null, cerrado: number | null = hecho ? ahora - n * MIN : null) => ({ n, hecho, texto, tablero, cerrado });
  const sesion = (pendientes: ReturnType<typeof p>[], integrado: SesionLider["integrado"] = []): SesionLider => ({ objetivo: "Cerrar Misión", objetivoEn: ahora - 5 * HORA, pendientes, integrado, hecho: [] });
  const desde = ahora - 6 * HORA;
  const int = (id: string, titulo: string, cuando: number) => ({ id, proyecto: "atlas", titulo, cuando });

  test("se ordenan: primero la que espera a la persona, después las que faltan y al final las hechas, la más nueva arriba", () => {
    const s = sesion([p(1, true, "Leer el formato"), p(2, true, "Exportar"), p(3, false, "Elegir la columna", 40), p(4, false, "Documentar"), p(5, false, "Publicar")]);
    const t = armarTareas(s, { integradas: [], preguntas: [{ id: "40", texto: "¿Qué columna?" }], desde });
    assert.deepEqual(t.lista.map((x) => [x.estado, x.texto]), [["espera", "Elegir la columna"], ["falta", "Documentar"], ["falta", "Publicar"], ["hecha", "Leer el formato"], ["hecha", "Exportar"]]);
    assert.deepEqual([t.hechas, t.esperan, t.faltan, t.total], [2, 1, 2, 5]);
  });

  test("la barra tiene un segmento por tarea: hechas, te esperan y faltan", () => {
    const s = sesion([p(1, true, "a"), p(2, true, "b"), p(3, false, "c"), p(4, false, "d")]);
    const t = armarTareas(s, { integradas: [], preguntas: [{ id: "9", texto: "¿Sí o no?" }], desde });
    assert.deepEqual(t.segmentos, ["hecho", "hecho", "falta", "falta"]);
    assert.equal(t.segmentos.length, t.total);
    const enlazada = armarTareas(sesion([p(1, true, "a"), p(2, false, "c", 9), p(3, false, "d")]), { integradas: [], preguntas: [{ id: "9", texto: "¿Sí o no?" }], desde });
    assert.deepEqual(enlazada.segmentos, ["hecho", "espera", "falta"]);
  });

  test("una pregunta del tablero que ningún pendiente enlaza no es una tarea: sale en «Tu turno», no infla la cuenta", () => {
    const t = armarTareas(sesion([p(1, false, "Documentar")]), { integradas: [], preguntas: [{ id: "9", texto: "¿Sí o no?" }], desde });
    assert.deepEqual(t.lista.map((x) => [x.estado, x.texto]), [["falta", "Documentar"]]);
    assert.equal(t.total, 1);
  });

  test("el pendiente enlazado de otra máquina se reconoce con el prefijo de su máquina", () => {
    const t = armarTareas(sesion([p(1, false, "Elegir", 40)]), { integradas: [], preguntas: [{ id: "pc:40", texto: "¿Cuál?" }], desde, maquina: "pc" });
    assert.deepEqual(t.lista.map((x) => [x.estado, x.texto]), [["espera", "Elegir"]]);
  });

  test("lo hecho lleva su marca: integrada si un worker lo respalda; lo integrado que sobra entra con el título del worker", () => {
    const integrado = [int("a", "Skin and mobile", ahora - 20 * MIN), int("b", "Audit fixes", ahora - 30 * MIN)];
    const s = sesion([p(1, true, "Skin and mobile", null, ahora - 25 * MIN), p(2, true, "Nombre del archivo", null, ahora - 40 * MIN)], integrado);
    const todos = yaHecho(s, [hilo("a", { estado: "integrado" })]);
    const t = armarTareas(s, { integradas: todos.filter((x) => x.tipo === "integrado"), preguntas: [], desde });
    // 2 cerrados y 2 integrados: no suma 4 (uno de los integrados es el mismo que un cerrado) sino lo que sea más: 2.
    assert.equal(t.hechas, 2);
    assert.deepEqual(t.lista.map((x) => [x.texto, x.integrada]), [["Skin and mobile", true], ["Nombre del archivo", false]]);
  });

  test("si hay más integrados que pendientes cerrados, los que sobran entran con su título", () => {
    const integrado = [int("a", "Audit fixes", ahora - 10 * MIN), int("b", "One column", ahora - 50 * MIN)];
    const todos = yaHecho(sesion([], integrado), []);
    const t = armarTareas(sesion([p(1, true, "Audit fixes", null, ahora - 12 * MIN)], integrado), { integradas: todos.filter((x) => x.tipo === "integrado"), preguntas: [], desde });
    assert.deepEqual(t.lista.map((x) => [x.texto, x.integrada]), [["Audit fixes", true], ["One column", true]]);
    assert.equal(t.hechas, 2);
  });

  test("un pendiente cerrado antes de que empezara la misión no cuenta", () => {
    const t = armarTareas(sesion([p(1, true, "viejo", null, desde - HORA), p(2, false, "nuevo")]), { integradas: [], preguntas: [], desde });
    assert.deepEqual(t.lista.map((x) => x.texto), ["nuevo"]);
  });

  test("sin pendientes ni preguntas no hay tareas", () => {
    const t = armarTareas(sesion([]), { integradas: [], preguntas: [], desde });
    assert.deepEqual([t.total, t.lista, t.segmentos], [0, [], []]);
  });
});

describe("hecho en este chat: las imágenes", () => {
  const img = (datos: string) => ({ tipo: "image/png", datos });
  const mil = (c: string) => c.repeat(1000);

  test("salen las que mandó la persona y las que devolvió una herramienta, sin repetir ni contar vacías", () => {
    const a = img(mil("a"));
    const lista = imagenesDelChat([{ imagenes: [a, img("")] }, { det: [{ resultado: { imagenes: [img(mil("b"))] } }, { resultado: null }] }, { imagenes: [a] }, {}]);
    assert.deepEqual(lista.map((x) => x.datos[0]), ["a", "b"]);
  });

  test("imágenes que sólo difieren en el medio no se toman por la misma", () => {
    const x = img(mil("a") + "x" + mil("a"));
    const y = img(mil("a") + "y" + mil("a"));
    assert.equal(imagenesDelChat([{ imagenes: [x, y] }]).length, 2);
  });

  test("se ven las seis más nuevas, la más nueva primero", () => {
    const todas = Array.from({ length: 9 }, (_, k) => img(String(k).repeat(40)));
    assert.deepEqual(miniaturasDe(todas).map((x) => x.datos[0]), ["8", "7", "6", "5", "4", "3"]);
    assert.equal(miniaturasDe(todas.slice(0, 2)).length, 2);
    assert.deepEqual(miniaturasDe([]), []);
  });

  test("la misma lista no es un cambio", () => {
    const l = [img(mil("a")), img(mil("b"))];
    assert.equal(mismasImagenes(l, [...l]), true);
    assert.equal(mismasImagenes(l, l.slice(0, 1)), false);
  });
});
