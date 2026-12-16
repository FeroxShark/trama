// El panel «Misión»: lo que sale de la bitácora de la sesión y de las corridas, las preguntas, «Ya hecho» y que no hay forma de integrar.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { anotarEn, armarTexto, cerrarEn, type Manual } from "../electron/cli/pa/sesion.ts";
import { leerSesionTexto, SESION_VACIA } from "../electron/sesion-lider-texto.ts";
import { alternarAbierto, armarMision, filaImagenes, flotaAlPasar, inicioMision, leerAbiertos, preguntasDeMision, resumenWorkers, tareaEnCurso, toqueDeshacer, yaHecho, type Marcha, type Tarea } from "../src/paneles/mision-logica.ts";
import { ubicarAlCostado } from "../src/ui/apoyo-logica.ts";
import { validar } from "../src/datos/tablero.ts";
import { gruposDelProyecto, opcionesDe } from "../src/paneles/panel-tablero-logica.ts";
import type { Hilo } from "../src/datos/contrato.ts";

const AHORA = new Date(2026, 11, 13, 15, 0);
const ahora = AHORA.getTime() / 1000;
const HORA = 3600;

const hilo = (id: string, extra: Partial<Hilo> = {}): Hilo =>
  ({ id, proyecto: "atlas", tarea: `tarea ${id}`, modelo: "sonnet", effort: "medium", origen: "pa", sigue_de: null, estado: "trabajando", en_cola: false, inicio: ahora - 600, duracion_s: null, puesto: null, rama: `pa/atlas/${id}`, commits: 0, ...extra }) as Hilo;

/** La bitácora tal cual la escribe `pa`. */
function bitacora(): string {
  const m: Manual = { objetivo: [], pedidos: [], hecho: [], pendiente: [], noPerder: [] };
  const antes = new Date(2026, 11, 13, 14, 0);
  anotarEn(m, { objetivo: "Cerrar Privado", hecho: ["Publicada 0.3.62"], pendiente: [{ texto: "bitácora", tablero: "2962" }, { texto: "bocetos" }, { texto: "versión" }] }, antes);
  cerrarEn(m, 1, antes);
  return armarTexto({ nombre: "líder", id: "s1", dueno: "la persona", m, auto: { curso: [], espera: [], integrado: ["- atlas · 20261213-135800-1 · Bajar el modelo al bloquear · integrada 12-13 14:58"] }, ahora: AHORA });
}

describe("la bitácora en el panel", () => {
  test("objetivo, pendientes, integrado y hecho salen del archivo que escribe pa", () => {
    const s = leerSesionTexto(bitacora(), AHORA);
    assert.equal(s.objetivo, "Cerrar Privado");
    assert.equal(s.objetivoEn, ahora - HORA);
    assert.deepEqual(s.pendientes, [
      { n: 1, hecho: true, texto: "bitácora", tablero: 2962, cerrado: ahora - HORA },
      { n: 2, hecho: false, texto: "bocetos", tablero: null, cerrado: null },
      { n: 3, hecho: false, texto: "versión", tablero: null, cerrado: null },
    ]);
    assert.deepEqual(s.integrado, [{ proyecto: "atlas", id: "20261213-135800-1", titulo: "Bajar el modelo al bloquear", cuando: new Date(2026, 11, 13, 14, 58).getTime() / 1000 }]);
    assert.deepEqual(s.hecho, [{ texto: "Publicada 0.3.62", cuando: new Date(2026, 11, 13, 14, 0).getTime() / 1000 }]);
  });

  test("un archivo vacío da una sesión vacía", () => {
    assert.deepEqual(leerSesionTexto(""), SESION_VACIA);
  });

  test("un objetivo de una bitácora vieja, sin hora, se lee igual", () => {
    const s = leerSesionTexto("## Objetivo\n- Cerrar Privado\n", AHORA);
    assert.deepEqual([s.objetivo, s.objetivoEn], ["Cerrar Privado", null]);
  });

  test("una hora que caería en el futuro es del año pasado", () => {
    const s = leerSesionTexto("## Hecho\n- 12-31 23:00 · algo\n", new Date(2027, 0, 1, 9));
    assert.equal(s.hecho[0]!.cuando, new Date(2026, 11, 31, 23).getTime() / 1000);
  });
});

describe("armar la misión", () => {
  const sesion = leerSesionTexto(bitacora(), AHORA);

  test("tareas: hechas, te espera y faltan, cada una con su texto", () => {
    const conPregunta = { ...sesion, pendientes: sesion.pendientes.map((x) => (x.n === 2 ? { ...x, tablero: 7 } : x)) };
    const m = armarMision({ sesion: conPregunta, nombreLider: "líder", hilos: [hilo("w1"), hilo("w2", { en_cola: true, estado: "entregado" }), hilo("w3", { estado: "entregado" })], preguntas: [{ id: "7", texto: "¿Un archivo o una base?" }], ahora });
    assert.equal(m.objetivo, "Cerrar Privado");
    assert.deepEqual(m.marcha.map((x) => [x.h.id, x.estado]), [["w1", "trabajando"], ["w2", "cola"]]);
    assert.deepEqual([m.tareas.hechas, m.tareas.esperan, m.tareas.faltan, m.tareas.total], [1, 1, 1, 3]);
    assert.deepEqual(m.tareas.segmentos, ["hecho", "espera", "falta"]);
    // Primero la que espera, después las que faltan, al final las hechas.
    assert.deepEqual(m.tareas.lista.map((x) => [x.estado, x.texto]), [["espera", "bocetos"], ["falta", "versión"], ["hecha", "bitácora"]]);
  });

  test("sin bitácora el objetivo es el nombre del líder y no hay barra", () => {
    const m = armarMision({ sesion: SESION_VACIA, nombreLider: "líder", hilos: [], preguntas: [], ahora });
    assert.equal(m.objetivo, "líder");
    assert.equal(m.tareas.total, 0);
  });

  test("un líder remoto sin «cerrado» (0.3.63) igual cuenta lo hecho", () => {
    const remoto = { ...SESION_VACIA, pendientes: [{ n: 1, hecho: true, texto: "a", tablero: null }, { n: 2, hecho: false, texto: "b", tablero: null }] } as unknown as typeof sesion;
    const m = armarMision({ sesion: remoto, nombreLider: "l", hilos: [], preguntas: [], ahora });
    assert.deepEqual([m.tareas.hechas, m.tareas.faltan], [1, 1]);
  });

  test("los pendientes abiertos sin nadie encima quedan como faltan", () => {
    const m = armarMision({ sesion, nombreLider: "l", hilos: [], preguntas: [], ahora });
    assert.deepEqual([m.tareas.faltan, m.tareas.segmentos], [2, ["hecho", "falta", "falta"]]);
  });
});

describe("ya hecho", () => {
  const sesion = leerSesionTexto(bitacora(), AHORA);
  const id = "20261213-135800-1";

  test("lo integrado se ve y se deshace; lo anotado no tiene acciones", () => {
    const l = yaHecho(sesion, [hilo(id, { estado: "integrado" })]);
    assert.deepEqual(l.map((x) => [x.tipo, x.acciones]), [["integrado", ["ver", "deshacer"]], ["publicado", []]]);
  });

  test("sin el worker a mano no hay Ver ni Deshacer; lo revertido deja de estar hecho", () => {
    assert.deepEqual(yaHecho(sesion, [])[0]!.acciones, []);
    assert.equal(yaHecho(sesion, [hilo(id, { estado: "revertido" })]).some((x) => x.tipo === "integrado"), false);
  });

  test("un integrado que la bitácora no trae igual aparece", () => {
    const hilos = Array.from({ length: 9 }, (_, i) => hilo(`x${i}`, { estado: "integrado", duracion_s: i }));
    const m = armarMision({ sesion, nombreLider: "l", hilos, preguntas: [], ahora });
    assert.equal(m.hecho.length, 11);
  });
});

describe("la misión actual", () => {
  const sesion = leerSesionTexto(bitacora(), AHORA);
  const viejo = (id: string, extra: Partial<Hilo> = {}) => hilo(id, { estado: "integrado", inicio: ahora - 30 * HORA, duracion_s: 60, ...extra });

  test("arranca cuando se anotó el objetivo; sin él, 12 horas atrás", () => {
    assert.equal(inicioMision(sesion, ahora), ahora - HORA);
    assert.equal(inicioMision(SESION_VACIA, ahora), ahora - 12 * HORA);
  });

  test("contadores, barra y «Ya hecho» no arrastran lo de antes", () => {
    const hilos = [viejo("a"), viejo("b"), viejo("c", { inicio: ahora - 300 })];
    const m = armarMision({ sesion: { ...sesion, integrado: [], hecho: [] }, nombreLider: "l", hilos, preguntas: [], ahora });
    assert.deepEqual(m.hecho.map((x) => x.clave), ["c"]);
    assert.deepEqual([m.tareas.hechas, m.tareas.faltan, m.tareas.total], [1, 2, 3]);
    // Un pendiente cerrado antes del objetivo tampoco cuenta.
    const antes = { ...sesion, integrado: [], hecho: [], objetivoEn: ahora - 60 };
    assert.equal(armarMision({ sesion: antes, nombreLider: "l", hilos: [], preguntas: [], ahora }).tareas.hechas, 0);
  });

  test("sin objetivo, lo de las últimas 12 horas", () => {
    const hilos = [viejo("a"), viejo("b", { inicio: ahora - 11 * HORA })];
    assert.deepEqual(armarMision({ sesion: SESION_VACIA, nombreLider: "l", hilos, preguntas: [], ahora }).hecho.map((x) => x.clave), ["b"]);
  });

  test("el objetivo es viejo pasadas 6 horas y sólo si hubo actividad después", () => {
    const hace7 = { ...SESION_VACIA, objetivo: "x", objetivoEn: ahora - 7 * HORA };
    const v = (s: typeof hace7, actividad: number) => armarMision({ sesion: s, nombreLider: "l", hilos: [], preguntas: [], ahora, actividad }).viejoDesde;
    assert.equal(v(hace7, ahora), hace7.objetivoEn);
    assert.equal(v(hace7, hace7.objetivoEn), null);
    assert.equal(v({ ...hace7, objetivoEn: ahora - 5 * HORA }, ahora), null);
  });
});

describe("preguntas de la misión", () => {
  const q = (id: number, proyecto: string, extra: Record<string, unknown> = {}) => ({ id, columna: "espera-dueno", proyecto, titulo: `q${id}`, tipo: "pregunta", ...extra });
  const t = validar({
    version: 1,
    vista: {
      columnas: {
        "espera-dueno": [q(1, "servicios"), q(2, "trama"), q(3, "otro", { clave: "pa:w1:p1" }), q(4, "otro"), q(5, ""), q(6, "trama", { tipo: "prueba", prueba: "x" })],
      },
    },
  });

  const de = (tb: Parameters<typeof preguntasDeMision>[0], o: Omit<Parameters<typeof preguntasDeMision>[1], "desde"> & { desde?: number }) => preguntasDeMision(tb, { desde: 0, ...o });

  test("son las de los proyectos con corridas, las de esas corridas y las enlazadas en la bitácora", () => {
    const corridas = [hilo("w1", { proyecto: "trama" })];
    assert.deepEqual(de(t, { sesion: SESION_VACIA, corridas, slugs: {} }).suyas.map((i) => i.id).sort(), [2, 3]);
    const sesion = { ...SESION_VACIA, pendientes: [{ n: 1, hecho: false, texto: "x", tablero: 4, cerrado: null }] };
    assert.deepEqual(de(t, { sesion, corridas, slugs: {} }).suyas.map((i) => i.id).sort(), [2, 3, 4]);
  });

  test("sin corridas no trae las del directorio donde arrancó", () => {
    assert.deepEqual(de(t, { sesion: SESION_VACIA, corridas: [], slugs: {} }).suyas, []);
  });

  test("una pregunta del líder en un proyecto sin corridas en la misión sigue viéndose", () => {
    // La corrida es de hace 30 horas: no está en la ventana de la misión, pero es del líder y del proyecto trama.
    const vieja = hilo("w9", { proyecto: "trama", inicio: ahora - 30 * HORA, duracion_s: 60, estado: "integrado" });
    const tq = validar({ version: 1, vista: { columnas: { "espera-dueno": [q(7, "trama", { clave: "pa:w9:p1" }), q(8, "trama")] } } });
    assert.deepEqual(de(tq, { sesion: { ...SESION_VACIA, objetivo: "nuevo", objetivoEn: ahora - HORA }, corridas: [vieja], slugs: {} }).suyas.map((i) => i.id).sort(), [7, 8]);
  });

  test("una pregunta de una corrida terminada antes del objetivo sigue viéndose", () => {
    const antes = hilo("w1", { proyecto: "trama", inicio: ahora - 5 * HORA, duracion_s: 600, estado: "integrado" });
    const sesionNueva = { ...SESION_VACIA, objetivo: "nuevo", objetivoEn: ahora - HORA };
    assert.deepEqual(de(t, { sesion: sesionNueva, corridas: [antes], slugs: {} }).suyas.map((i) => i.id).sort(), [2, 3]);
  });

  test("una pregunta del proyecto donde la sesión no tuvo nada que ver no aparece, aunque sea del líder en otro lado", () => {
    // #1031 de servicios, de hace 58 días: el líder trabajó sólo en trama.
    const viejo = validar({ version: 1, vista: { columnas: { "espera-dueno": [q(1031, "servicios", { creado: new Date(ahora * 1000 - 58 * 24 * HORA * 1000).toISOString() })] } } });
    assert.deepEqual(de(viejo, { sesion: SESION_VACIA, corridas: [hilo("w1", { proyecto: "trama" })], slugs: {} }).suyas, []);
    // Si la sesión sí la tocó (una corrida en servicios, aunque sea vieja), aparece.
    assert.deepEqual(de(viejo, { sesion: SESION_VACIA, corridas: [hilo("w2", { proyecto: "servicios", inicio: ahora - 58 * 24 * HORA })], slugs: {} }).suyas.map((i) => i.id), [1031]);
  });

  test("de los proyectos tocados, sólo las nacidas durante la misión son suyas: las viejas se cuentan aparte", () => {
    const hace = (h: number) => ({ creado: new Date((ahora - h * HORA) * 1000).toISOString() });
    const tq = validar({
      version: 1,
      vista: { columnas: { "espera-dueno": [q(1, "trama", hace(30 * 24)), q(2, "trama", hace(1)), q(3, "trama", { ...hace(30 * 24), clave: "pa:w1:p1" }), q(4, "trama", hace(30 * 24)), q(5, "servicios", hace(1))] } },
    });
    const sesion = { ...SESION_VACIA, pendientes: [{ n: 1, hecho: false, texto: "x", tablero: 4, cerrado: null }] };
    const r = preguntasDeMision(tq, { sesion, corridas: [hilo("w1", { proyecto: "trama" })], slugs: {}, desde: ahora - 2 * HORA });
    assert.deepEqual(r.suyas.map((i) => i.id), [2, 3, 4]);
    assert.deepEqual(r.otras.map((i) => i.id), [1]);
  });
});

describe("preguntas", () => {
  test("son las del tablero sin contestar del proyecto, con la sugerida marcada", () => {
    const t = validar({
      version: 1,
      vista: {
      columnas: {
        "espera-dueno": [
          { id: 1, columna: "espera-dueno", proyecto: "atlas", titulo: "q", tipo: "pregunta", opciones: [{ id: "a", texto: "Sí" }, { id: "b", texto: "No" }], por_defecto: "a" },
          { id: 2, columna: "espera-dueno", proyecto: "atlas", titulo: "p", tipo: "prueba", prueba: "npm test" },
          { id: 3, columna: "espera-dueno", proyecto: "otro", titulo: "q2", tipo: "pregunta" },
        ],
      },
      },
    });
    const q = gruposDelProyecto(t, "atlas", {}).preguntas;
    assert.deepEqual(q.map((i) => i.id), [1]);
    assert.deepEqual(opcionesDe(q[0]!).map((o) => o.sugerida), [true, false]);
  });
});

describe("bloques de Misión abiertos a mano y recordados", () => {
  test("tocar un bloque lo abre; tocarlo de nuevo lo cierra; los demás no se mueven", () => {
    const a = alternarAbierto([], "contexto");
    assert.deepEqual(a, ["contexto"]);
    const b = alternarAbierto(a, "tareas");
    assert.deepEqual(b, ["contexto", "tareas"]);
    assert.deepEqual(alternarAbierto(b, "contexto"), ["tareas"]);
    assert.deepEqual(alternarAbierto(["tareas"], "tareas"), []);
  });

  test("lo abierto se recuerda: lo que se guarda vuelve igual al leerlo", () => {
    const guardado = JSON.stringify(alternarAbierto(["contexto"], "tareas"));
    assert.deepEqual(leerAbiertos(guardado), ["contexto", "tareas"]);
  });

  test("lectura tolerante: sin nada, con basura, con ids viejos o repetidos", () => {
    assert.deepEqual(leerAbiertos(null), []);
    assert.deepEqual(leerAbiertos(""), []);
    assert.deepEqual(leerAbiertos("{no es json"), []);
    assert.deepEqual(leerAbiertos('{"tareas":true}'), []);
    assert.deepEqual(leerAbiertos('["tareas","viejo",7,"tareas","contexto"]'), ["tareas", "contexto"]);
  });

  test("con el bloque abierto, pasar el mouse no abre la tarjeta flotante; en el celular nunca flota", () => {
    assert.equal(flotaAlPasar(false, false), true);
    assert.equal(flotaAlPasar(true, false), false);
    assert.equal(flotaAlPasar(false, true), false);
  });
});

describe("sin botones de integrar, confirmar ni aprobar", () => {
  test("el panel no pide integrar ni usa sus textos", () => {
    // Sólo el código: los comentarios pueden decir que no hay forma de integrar.
    const codigo = ["../src/paneles/PanelMision.tsx", "../src/paneles/mision-logica.ts"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "")).join("\n");
    assert.doesNotMatch(codigo, /"integrar"|accion\.integrar|alCerrarWorker|aprobar|confirmarSi/i);
  });
});

describe("deshacer: dos toques separados", () => {
  test("un doble clic sólo arma; confirma recién pasados 500 ms", () => {
    assert.equal(toqueDeshacer(null, 1000, 1), "armar");
    assert.equal(toqueDeshacer(1000, 1080, 2), "nada");
    assert.equal(toqueDeshacer(1000, 1700, 2), "nada");
    assert.equal(toqueDeshacer(1000, 1499, 1), "nada");
    assert.equal(toqueDeshacer(1000, 1500, 1), "confirmar");
    assert.equal(toqueDeshacer(1000, 1500, 0), "confirmar");
  });
});

describe("el resumen de Misión", () => {
  const w = (id: string, estado: Marcha["estado"]): Marcha => ({ h: hilo(id), estado });
  const tarea = (clave: string, estado: Tarea["estado"]): Tarea => ({ clave, estado, texto: clave, cuando: null, integrada: false, hecho: null });
  const tareas = (lista: Tarea[]) => ({ hechas: 0, esperan: 0, faltan: 0, total: lista.length, segmentos: [], lista });

  test("Tareas: sólo la primera sin hacer; con todo hecho, ninguna", () => {
    assert.equal(tareaEnCurso(tareas([tarea("a", "espera"), tarea("b", "falta"), tarea("c", "hecha")]))?.clave, "a");
    assert.equal(tareaEnCurso(tareas([tarea("c", "hecha")])), null);
  });

  test("Workers: cuántos corren, dos renglones y «+N»", () => {
    const r = resumenWorkers([w("1", "trabajando"), w("2", "cola"), w("3", "colgado"), w("4", "frenado")]);
    assert.equal(r.corriendo, 2);
    assert.deepEqual(r.visibles.map((m) => m.h.id), ["1", "3"]);
    assert.equal(r.resto, 2);
  });

  test("Workers: con ninguno corriendo quedan los que esperan", () => {
    const r = resumenWorkers([w("2", "cola")]);
    assert.equal(r.corriendo, 0);
    assert.equal(r.visibles.length, 1);
    assert.equal(r.resto, 0);
  });

  test("Imágenes: una fila y «+N» en la última, contando la tapada", () => {
    assert.deepEqual(filaImagenes([1, 2, 3], 3), { visibles: [1, 2, 3], mas: 0 });
    assert.deepEqual(filaImagenes([1, 2, 3, 4], 4), { visibles: [1, 2, 3, 4], mas: 0 });
    assert.deepEqual(filaImagenes([1, 2, 3, 4, 5, 6], 9), { visibles: [1, 2, 3, 4], mas: 6 });
  });

  test("La tarjeta sale a la izquierda, alineada con su bloque y sin salirse", () => {
    const vista = { ancho: 1366, alto: 768 };
    const u = ubicarAlCostado({ left: 1000, right: 1366 }, { top: 600 }, { ancho: 420, alto: 500 }, vista);
    assert.deepEqual(u, { x: 574, y: 260, ancho: 420, lado: "izquierda" });
  });

  test("Sin lugar a la izquierda la tarjeta va al otro costado; en una ventana chica se angosta", () => {
    assert.equal(ubicarAlCostado({ left: 0, right: 360 }, { top: 100 }, { ancho: 420, alto: 200 }, { ancho: 1366, alto: 768 }).lado, "derecha");
    const u = ubicarAlCostado({ left: 340, right: 700 }, { top: 0 }, { ancho: 420, alto: 200 }, { ancho: 700, alto: 500 });
    assert.equal(u.lado, "izquierda");
    assert.ok(u.ancho >= 320 && u.x >= 8 && u.x + u.ancho <= 692, JSON.stringify(u));
  });
});
