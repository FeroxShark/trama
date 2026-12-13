// El panel «Misión»: lo que sale de la bitácora de la sesión y de las corridas, las preguntas, «Ya hecho» y que no hay forma de integrar.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { anotarEn, armarTexto, cerrarEn, type Manual } from "../electron/cli/pa/sesion.ts";
import { leerSesionTexto, SESION_VACIA } from "../electron/sesion-lider-texto.ts";
import { armarMision, TOPE_HECHO, toqueDeshacer, yaHecho } from "../src/paneles/mision-logica.ts";
import { validar } from "../src/datos/tablero.ts";
import { gruposDelProyecto, opcionesDe } from "../src/paneles/panel-tablero-logica.ts";
import type { Hilo } from "../src/datos/contrato.ts";

const AHORA = new Date(2026, 11, 13, 15, 0);

const hilo = (id: string, extra: Partial<Hilo> = {}): Hilo =>
  ({ id, proyecto: "atlas", tarea: `tarea ${id}`, modelo: "sonnet", effort: "medium", origen: "pa", sigue_de: null, estado: "trabajando", en_cola: false, inicio: 1000, duracion_s: null, puesto: null, rama: `pa/atlas/${id}`, commits: 0, ...extra }) as Hilo;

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
    assert.deepEqual(s.pendientes, [
      { n: 1, hecho: true, texto: "bitácora", tablero: 2962 },
      { n: 2, hecho: false, texto: "bocetos", tablero: null },
      { n: 3, hecho: false, texto: "versión", tablero: null },
    ]);
    assert.deepEqual(s.integrado, [{ proyecto: "atlas", id: "20261213-135800-1", titulo: "Bajar el modelo al bloquear", cuando: new Date(2026, 11, 13, 14, 58).getTime() / 1000 }]);
    assert.deepEqual(s.hecho, [{ texto: "Publicada 0.3.62", cuando: new Date(2026, 11, 13, 14, 0).getTime() / 1000 }]);
  });

  test("un archivo vacío da una sesión vacía", () => {
    assert.deepEqual(leerSesionTexto(""), SESION_VACIA);
  });

  test("una hora que caería en el futuro es del año pasado", () => {
    const s = leerSesionTexto("## Hecho\n- 12-31 23:00 · algo\n", new Date(2027, 0, 1, 9));
    assert.equal(s.hecho[0]!.cuando, new Date(2026, 11, 31, 23).getTime() / 1000);
  });
});

describe("armar la misión", () => {
  const sesion = leerSesionTexto(bitacora(), AHORA);

  test("pasos: hechas, en marcha, te espera y faltan", () => {
    const m = armarMision({ sesion, nombreLider: "líder", hilos: [hilo("w1"), hilo("w2", { en_cola: true, estado: "entregado" }), hilo("w3", { estado: "entregado" })], preguntas: 1 });
    assert.equal(m.objetivo, "Cerrar Privado");
    assert.deepEqual(m.marcha.map((x) => [x.h.id, x.estado]), [["w1", "trabajando"], ["w2", "cola"]]);
    assert.deepEqual(m.pasos, { hechas: 1, enMarcha: 2, esperan: 1, faltan: 3, total: 4, segmentos: ["hecho", "marcha", "marcha", "espera"] });
  });

  test("sin bitácora el objetivo es el nombre del líder y no hay barra", () => {
    const m = armarMision({ sesion: SESION_VACIA, nombreLider: "líder", hilos: [], preguntas: 0 });
    assert.equal(m.objetivo, "líder");
    assert.equal(m.pasos.total, 0);
  });

  test("los pendientes abiertos sin nadie encima quedan como faltan", () => {
    const m = armarMision({ sesion, nombreLider: "l", hilos: [], preguntas: 0 });
    assert.deepEqual([m.pasos.faltan, m.pasos.segmentos], [2, ["hecho", "falta", "falta"]]);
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

  test("un integrado que la bitácora no trae igual aparece, y se muestran pocos", () => {
    const hilos = Array.from({ length: 9 }, (_, i) => hilo(`x${i}`, { estado: "integrado", duracion_s: i }));
    const m = armarMision({ sesion, nombreLider: "l", hilos, preguntas: 0 });
    assert.equal(m.hecho.length, TOPE_HECHO);
    assert.equal(m.hechoTotal, 11);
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
