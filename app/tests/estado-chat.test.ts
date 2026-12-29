// «Cómo va» en el chat de un líder: qué se hizo, qué corre y qué le toca a la persona (src/hilo/estado-chat-logica.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Hilo } from "../src/datos/contrato.ts";
import type { Item, Tablero } from "../src/datos/tablero.ts";
import { armarEstado, AUSENCIA_MS, esVuelta, estadoFila, fallaronDesde, hayAlgo, loHecho, loTuyo, motivoCola, recortar, resumirNoche, tandaDeWorkers, textoLlano } from "../src/hilo/estado-chat-logica.ts";
import { queHacerAlVolver } from "../src/hilo/estado-chat-vuelta.ts";
import type { SesionLider } from "../electron/sesion-lider-texto.ts";
import { cambiarIdioma } from "../src/i18n/index.ts";

cambiarIdioma("es");
const AHORA = 1_798_000_000;
const MIN = 60;
const VACIA: SesionLider = { objetivo: "", objetivoEn: null, pendientes: [], integrado: [], hecho: [] };
const h = (id: string, p: Partial<Hilo> = {}): Hilo =>
  ({ id, proyecto: "atlas", tarea: `Tarea ${id}`, titulo: `Tarea ${id}`, estado: "trabajando", en_cola: false, inicio: AHORA - 10 * MIN, duracion_s: null, sigue_de: null, rama: null, jefe_id: "l1", ...p }) as Hilo;
const item = (id: number | string, p: Partial<Item> = {}): Item =>
  ({ id, columna: "espera-dueno", proyecto: "atlas", titulo: `Item ${id}`, tituloSimple: "", detalle: "", prueba: "", clave: "", tipo: "pregunta", creado: "2026-12-21T10:00:00Z", respuesta: null, renglones: [], opciones: [], ...p }) as Item;
const tablero = (...espera: Item[]): Tablero =>
  ({ columnas: { bandeja: [], sigue: [], "en-curso": [], "espera-dueno": espera, "espera-externo": [], ideas: [] }, hecho: [], proyectos: [], pospuestos: 0, pospuestosLista: [], aviso: null, caidas: [], sinVista: false }) as Tablero;
const base = { sesion: VACIA, corridas: [] as Hilo[], tablero: tablero(), refs: [], pide: [], ahora: AHORA, ausente: null };

test("sin workers, sin bitácora y sin nada en el tablero no hay nada que contar", () => {
  const e = armarEstado(base);
  assert.equal(hayAlgo(e), false);
  assert.deepEqual([e.hecho, e.tanda.filas, e.tuyo, e.quedan], [[], [], [], 0]);
  assert.equal(armarEstado({ ...base, tablero: null }).tuyo.length, 0, "con el tablero sin leer tampoco");
});

test("la tanda: cuenta lo que corre y lo que está en cola, y muestra lo que terminó o falló mientras tanto", () => {
  const t = tandaDeWorkers(
    [
      h("corre", { inicio: AHORA - 40 * MIN }),
      h("cola", { en_cola: true, cola_motivo: "tope global: 5 workers vivos", inicio: AHORA - 2 * MIN }),
      h("listo", { estado: "entregado", inicio: AHORA - 35 * MIN, duracion_s: 10 * MIN }),
      h("mal", { estado: "murio", inicio: AHORA - 30 * MIN, duracion_s: 5 * MIN }),
      h("viejo", { estado: "entregado", inicio: AHORA - 90 * MIN, duracion_s: 20 * MIN }),
      h("archivado", { estado: "archivado", inicio: AHORA - 20 * MIN, duracion_s: MIN }),
    ],
    AHORA,
  );
  assert.equal(t.esperando, 2);
  assert.deepEqual([t.fallaron, t.terminaron], [1, 1]);
  assert.deepEqual(t.filas.map((f) => [f.id, f.estado]), [["mal", "fallo"], ["corre", "corre"], ["cola", "cola"], ["listo", "termino"]]);
  assert.equal(t.filas[2]!.motivo, "lugar");
  assert.equal(t.filas[3]!.desde, AHORA - 25 * MIN, "lo terminado dice cuándo terminó");
});

test("un worker que falló y se retomó no se repite; sin nada en marcha queda sólo el fallo reciente", () => {
  const mal = h("a", { estado: "murio", duracion_s: MIN });
  assert.deepEqual(tandaDeWorkers([mal, h("b", { sigue_de: "a" })], AHORA).filas.map((f) => f.id), ["b"]);
  assert.deepEqual(tandaDeWorkers([mal, h("c", { estado: "entregado", duracion_s: MIN })], AHORA).filas.map((f) => f.id), ["a"]);
  assert.equal(tandaDeWorkers([h("d", { estado: "murio", inicio: AHORA - 3 * 86400, duracion_s: MIN })], AHORA).filas.length, 0);
});

test("el estado de un worker: el que entregó mal falló, y el que se frenó a propósito no", () => {
  assert.equal(estadoFila(h("x", { estado: "entregado", fallo: true })), "fallo");
  assert.equal(estadoFila(h("x", { estado: "murio", frenado_en: AHORA })), "frenado");
  assert.equal(estadoFila(h("x", { estado: "murio", en_cola: true, sin_arrancar: true })), "fallo");
  assert.equal(estadoFila(h("x", { estado: "colgado" })), "quieto");
  assert.equal(estadoFila(h("x", { estado: "falta-info" })), "falta");
  assert.equal(estadoFila(h("x", { estado: "falta-info", falta_vencida: true })), "frenado", "nadie le contestó a tiempo: ya no pide");
});

test("los motivos de la cola que escribe pa salen en palabras simples", () => {
  const casos = { "tope global: 5 workers vivos": "lugar", "cupo: 3 workers vivos en claude (tope 3)": "cupo", "RAM: disponible 900 MB": "memoria", "juego: hay uno abierto": "juego", "los 3 puestos ocupados": "proyecto", "esperando el puesto 2": "proyecto", "": "turno" };
  for (const [crudo, motivo] of Object.entries(casos)) assert.equal(motivoCola(crudo), motivo, crudo);
});

test("lo tuyo: las preguntas y pruebas de este chat, no las contestadas ni las de otro chat", () => {
  const w = "20261221-225904-364244";
  const t = tablero(
    item(1, { clave: `pa:${w}` }),
    item(2, { clave: "pa:20260101-000000-1" }),
    item(3, { tituloSimple: "¿Azul o verde?" }),
    item(4, { clave: `pa:${w}:1`, respuesta: { texto: "sí", opcion: null, opcionTexto: null, anda: null, fecha: "" } }),
    item(5, { clave: "probar:atlas:linux", tipo: "prueba", renglones: [{ texto: "Abrir un mapa", hecho: false, clave: `pa:${w}:p1` }, { texto: "Otro chat", hecho: false, clave: "pa:20260101-000000-1:p1" }, { texto: "Ya probado", hecho: true, clave: `pa:${w}:p2` }] }),
    item(6),
  );
  const sesion = { ...VACIA, pendientes: [{ n: 1, hecho: false, texto: "Elegir", tablero: 6, cerrado: null }, { n: 2, hecho: false, texto: "Guía", tablero: null, cerrado: null }] };
  const e = armarEstado({ ...base, sesion, corridas: [h(w, { estado: "entregado" })], tablero: t, refs: [{ por: "llamada", id: 3, titulo: "x" }] });
  assert.deepEqual(e.tuyo.map((x) => x.item), [1, 3, 6, 5]);
  assert.equal(e.tuyo[3]!.texto, "Abrir un mapa");
  assert.equal(e.quedan, 1, "el pendiente que espera a la persona no se cuenta dos veces");
});

test("lo tuyo: un permiso abierto en el chat va primero y no muestra el comando", () => {
  const pide = [{ id: "p", herramienta: "Bash", detalle: "rm x", plan: null, preguntas: null }];
  const r = loTuyo({ ...base, pide, tablero: tablero(item(3)), refs: [{ por: "llamada", id: 3, titulo: "" }] });
  assert.deepEqual(r.map((x) => [x.tipo, x.texto]), [["permiso", ""], ["pregunta", "Item 3"]]);
  assert.deepEqual(loTuyo({ ...base, sinDetalle: true }).map((x) => x.tipo), ["abierto"]);
});

test("lo tuyo de un líder de otra máquina mira los items de esa máquina", () => {
  const t = tablero(item(3), item("servidor:3", { maquina: "servidor" }));
  assert.deepEqual(loTuyo({ ...base, tablero: t, refs: [{ por: "llamada", id: 3, titulo: "" }], maquina: "servidor" }).map((x) => x.item), ["servidor:3"]);
});

test("lo hecho: lo nuevo arriba, sin repetir, y lo de antes de irse entra aunque el encargo sea nuevo", () => {
  const sesion = { ...VACIA, objetivoEn: AHORA - 60 * MIN, hecho: [{ texto: "Viejo", cuando: AHORA - 120 * MIN }, { texto: "Guía escrita", cuando: AHORA - 30 * MIN }, { texto: "guía escrita.", cuando: AHORA - 20 * MIN }] };
  assert.deepEqual(loHecho(sesion, [], AHORA).map((x) => x.texto), ["Guía escrita."]);
  assert.equal(loHecho(sesion, [], AHORA, AHORA - 180 * MIN).length, 2);
  assert.equal(armarEstado({ ...base, sesion, ausente: AHORA - 25 * MIN }).nuevas, 1);
});

test("los textos van sin números, commits, archivos ni ramas", () => {
  assert.equal(textoLlano("Corregir `app/src/a.ts` y `app/src/b.ts` en la rama pa/atlas/20261221-225901-364241 (#3059)"), "Corregir varios archivos en una rama");
  assert.equal(textoLlano("Avisos claros (commit 3400dfec, `errores.ts`)"), "Avisos claros");
  assert.equal(textoLlano("Publicada la 0.3.62 para Linux/Windows con Node.js"), "Publicada la 0.3.62 para Linux/Windows con Node.js");
  assert.equal(textoLlano("Guardar en ~/.local/share/trama lo de 20261221-225901-364241"), "Guardar en una carpeta lo de");
  assert.equal(textoLlano("#3059"), "");
});

test("volver: sólo después de media hora, y nunca la primera vez", () => {
  assert.equal(esVuelta(undefined, 1e12), false);
  assert.equal(esVuelta(1e12 - AUSENCIA_MS + 1, 1e12), false);
  assert.equal(esVuelta(1e12 - AUSENCIA_MS, 1e12), true);
});

test("volver: «Cómo va» nunca se abre sola; sólo aparece el resumen de «Me voy a dormir»", () => {
  const o = { dormido: false, abierta: false, nuevas: 4, fallaron: 1 };
  assert.equal(queHacerAlVolver(o), "marca");
  assert.equal(queHacerAlVolver({ ...o, nuevas: 0, fallaron: 0 }), "nada");
  assert.equal(queHacerAlVolver({ ...o, nuevas: 0 }), "marca");
  assert.equal(queHacerAlVolver({ ...o, abierta: true }), "nada");
  assert.equal(queHacerAlVolver({ ...o, dormido: true, nuevas: 0, fallaron: 0 }), "resumen");
});

test("recortar no esconde un solo renglón", () => {
  assert.equal(recortar([1, 2, 3, 4], 3, false).resto, 0);
  assert.deepEqual(recortar([1, 2, 3, 4, 5], 3, false), { visibles: [1, 2, 3], resto: 2 });
  assert.equal(recortar([1, 2, 3, 4, 5], 3, true).visibles.length, 5);
});

test("la vuelta de «Me voy a dormir»: 5 líneas a lo sumo, con lo hecho, lo que falló y lo que le toca", () => {
  const hecho = Array.from({ length: 6 }, (_, k) => ({ clave: `h${k}`, texto: `Hecho ${k}`, cuando: AHORA - k }));
  const fallaron = fallaronDesde([h("a", { estado: "murio", duracion_s: MIN }), h("b", { estado: "murio", duracion_s: MIN }), h("c", { sigue_de: "b" }), h("d", { estado: "murio", inicio: AHORA - 9 * 3600, duracion_s: MIN })], AHORA - 3600);
  assert.deepEqual(fallaron.map((f) => f.id), ["a"], "ni el retomado ni el que falló antes de irse");
  const tuyo = loTuyo({ tablero: tablero(item(1), item(2), item(3)), refs: [], corridas: [], pide: [], sesion: { ...VACIA, pendientes: [1, 2, 3].map((n) => ({ n, hecho: false, texto: `P${n}`, tablero: n, cerrado: null })) } });
  const l = resumirNoche({ hecho: hecho as never, fallaron, tuyo });
  assert.equal(l.length, 5);
  assert.deepEqual(l.map((x) => x.tipo), ["hecho", "hecho", "fallo", "tuyo", "tuyo"]);
  assert.deepEqual(l.map((x) => x.mas), [0, 4, 0, 0, 1], "lo que no entró se cuenta en la última línea de su grupo");
  assert.deepEqual(resumirNoche({ hecho: [], fallaron: [], tuyo: [] }), []);
  assert.equal(resumirNoche({ hecho: hecho as never, fallaron: [], tuyo: [] }).length, 5, "si hay un solo grupo, usa todas");
});
