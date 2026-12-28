// electron/preguntas-chat.ts (puro) y lo que la vista dibuja con eso: quién cierra una pregunta contestada escribiendo en el chat, qué
// se rechaza, y que recargar no reabre una contestada ni pierde una abierta. El recorrido entero, en preguntas-chat-nucleo.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { crearCola, dichosDe, juntar, type Encolado } from "../electron/cola.ts";
import { crearEspera } from "../electron/espera.ts";
import { sinAviso, avisoTraido } from "../electron/lider-arma.ts";
import { citaDe, crearPreguntasChat, loEscribio, notaDePreguntas, opcionesDe, type PedidoPregunta } from "../electron/preguntas-chat.ts";
import { limpiarTextoUsuario } from "../electron/relevo-motor.ts";
import { preguntasEnVista } from "../electron/tablero.ts";
import { armarAviso } from "../src/datos/avisar.ts";
import { desdeItem } from "../src/datos/pendientes.ts";
import { validar } from "../src/datos/tablero.ts";
import { abiertasDelChat, armar, conContestadas, preguntasDeLlamada, sigueAbierta } from "../src/hilo/preguntas-logica.ts";
import { cartas } from "../src/hilo/tablero-dejado.ts";
import { esperarHasta } from "./esperar.ts";

const SID = "11111111-1111-4111-8111-111111111111";
const q = (question: string, options: string[], multiSelect = false) => ({ question, header: "", multiSelect, options: options.map((label) => ({ label, description: "" })) });
const TRES = [q("¿Qué base?", ["Postgres (Recommended)", "SQLite"]), q("¿Cuándo?", ["Hoy", "El lunes"]), q("¿Qué idioma?", ["Español", "Inglés"])];
const pedido = (preguntas = TRES): PedidoPregunta => ({ tipo: "permiso", id: "req-1", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas, tool_use_id: "toolu_1" });

function armado() {
  let disco = "";
  let t = 1000;
  const nuevo = () => crearPreguntasChat({ guardar: (j) => void (disco = j), ahora: () => t });
  return { c: nuevo(), otra: () => { const n = nuevo(); n.cargar(disco); return n; }, pasar: (ms: number) => (t += ms), ahora: () => t };
}

test("un mensaje que contesta dos de tres cierra esas dos, con las palabras de la persona; la tercera sigue abierta", () => {
  const { c, pasar, ahora } = armado();
  c.pregunto(SID, pedido());
  pasar(10);
  c.soltar(SID);
  c.dijo(SID, [{ texto: "la de postgres, y hoy mismo", ts: ahora() }]);
  c.contestar(SID, "req-1#0", { texto: "la de postgres", opciones: ["postgres"] });
  const r = c.contestar(SID, "req-1#1", { texto: "hoy mismo", opciones: [] });
  assert.equal(r.cerrado, false);
  assert.deepEqual(r.estado.abiertas, ["¿Qué idioma?"]);
  const [ev] = c.sueltas(SID);
  assert.deepEqual(abiertasDelChat([{ ...ev, preguntas: ev.preguntas! }], []).map((x) => x.clave), ["req-1#2"], "en la vista queda sólo la tercera");
  const tanda = preguntasDeLlamada({ nombre: "AskUserQuestion", entrada: { questions: TRES }, id: "toolu_1", resultado: { texto: "", error: false, chat: c.estadoDe(SID, "toolu_1")! } } as never, "k")!;
  assert.deepEqual(tanda.preguntas.map((p) => [p.respuesta, p.porChat, p.opciones.filter((o) => o.elegida).map((o) => o.etiqueta)]), [["la de postgres", true, ["Postgres"]], ["hoy mismo", true, []]]);
});

test("un mensaje que habla de otra cosa no cierra nada ni guarda ninguna respuesta", () => {
  const { c, pasar, ahora } = armado();
  c.pregunto(SID, pedido());
  pasar(10);
  c.soltar(SID);
  c.dijo(SID, [{ texto: "che, el logo quedó corrido", ts: ahora() }]);
  const e = c.estadoDe(SID, "toolu_1")!;
  assert.deepEqual([e.respuestas, e.abiertas.length], [{}, 3]);
  const det = { nombre: "AskUserQuestion", entrada: { questions: TRES }, id: "toolu_1", resultado: { texto: "", error: false, chat: e } } as never;
  assert.equal(preguntasDeLlamada(det, "k"), null, "el hilo no la dibuja como contestada ni descartada");
  assert.equal(sigueAbierta(det), true);
});

test("se rechaza un id ajeno, uno ya contestado, una opción inventada y un texto que la persona no escribió o escribió antes", () => {
  const { c, pasar, ahora } = armado();
  c.dijo(SID, [{ texto: "Hoy", ts: ahora() }]);
  c.pregunto(SID, pedido());
  const x = { texto: "hoy dale", opciones: [] };
  assert.throws(() => c.contestar(SID, "req-1#1", x), /no hay una pregunta abierta/, "todavía frena al líder: nadie escribió");
  c.soltar(SID);
  pasar(10);
  c.dijo(SID, [{ texto: "mensaje viejo", ts: ahora() - 500 }, { texto: "hoy dale", ts: ahora() }]);
  assert.throws(() => c.contestar("otro-chat", "req-1#1", x), /no hay una pregunta abierta/);
  assert.throws(() => c.contestar(SID, "req-9#1", x), /no hay una pregunta abierta/);
  assert.throws(() => c.contestar(SID, "req-1#7", x), /no hay una pregunta abierta/);
  assert.throws(() => c.contestar(SID, "req-1#1", { texto: "mañana", opciones: [] }), /no está en ningún mensaje/);
  assert.throws(() => c.contestar(SID, "req-1#1", { texto: "mensaje viejo", opciones: [] }), /no está en ningún mensaje/);
  assert.throws(() => c.contestar(SID, "req-1#1", { texto: "  ", opciones: [] }), /no está en ningún mensaje/);
  assert.throws(() => c.contestar(SID, "req-1#1", { ...x, opciones: ["Nunca"] }), /no es de esa pregunta/);
  assert.throws(() => c.contestar(SID, "req-1#1", { ...x, opciones: ["Hoy", "El lunes"] }), /una sola opción/);
  assert.equal(c.estadoDe(SID, "toolu_1")!.abiertas.length, 3, "nada de eso contestó algo");
  c.contestar(SID, "req-1#1", x);
  assert.throws(() => c.contestar(SID, "req-1#1", x), /ya está contestada/);
});

test("la cita es con palabras enteras y sin mirar los espacios", () => {
  const d = [{ texto: "la A,\n y  sí a lo otro", ts: 5 }];
  assert.equal(citaDe(d, "la A, y sí", 5), "la A, y sí");
  assert.equal(citaDe(d, "otr", 5), null);
  assert.equal(citaDe(d, "la A", 6), null);
  assert.deepEqual(opcionesDe([{ id: "a", texto: "Sí, ya" }], ["si, ya"], false).map((o) => o.id), ["a"]);
});

test("recargar conserva las dos cosas: la contestada no vuelve y la abierta no se pierde; una que frenaba queda suelta", () => {
  const { c, otra, pasar, ahora } = armado();
  c.pregunto(SID, pedido([TRES[0]]));
  c.soltar(SID);
  pasar(1);
  c.dijo(SID, [{ texto: "sqlite", ts: ahora() }]);
  c.contestar(SID, "req-1#0", { texto: "sqlite", opciones: ["SQLite"] });
  c.pregunto(SID, { ...pedido([TRES[1]]), id: "req-2", tool_use_id: "toolu_2" });
  const n = otra();
  assert.deepEqual(n.estadoDe(SID, "toolu_1")!.respuestas, { "¿Qué base?": { texto: "sqlite", opciones: ["SQLite"] } });
  assert.deepEqual(n.sueltas(SID).map((p) => p.id), ["req-2"]);
  assert.throws(() => n.contestar(SID, "req-1#0", { texto: "sqlite", opciones: [] }), /no hay una pregunta abierta/);
  // Y tocarla después de recargar todavía sirve.
  assert.deepEqual(n.tocar(SID, "req-2", { "¿Cuándo?": "Hoy" })!.nuevas, { "¿Cuándo?": "Hoy" });
  assert.equal(n.haySueltas(SID), false);
});

test("tocar la tarjeta con una ya contestada por el chat manda sólo lo que faltaba; terminar el turno no cierra una suelta", () => {
  const { c, pasar, ahora } = armado();
  c.pregunto(SID, pedido());
  c.soltar(SID);
  pasar(1);
  c.dijo(SID, [{ texto: "hoy", ts: ahora() }]);
  c.contestar(SID, "req-1#1", { texto: "hoy", opciones: ["Hoy"] });
  c.finTurno(SID);
  const [ev] = c.sueltas(SID);
  const es = conContestadas(TRES, [{ elegidas: ["SQLite"], otro: null }, undefined, { elegidas: ["Inglés"], otro: null }], ev.contestadas);
  const answers = armar(TRES, es);
  assert.deepEqual(c.tocar(SID, "req-1", answers)!.nuevas, { "¿Qué base?": "SQLite", "¿Qué idioma?": "Inglés" });
  assert.equal(c.estadoDe(SID, "toolu_1")!.respuestas["¿Cuándo?"]!.texto, "hoy");
});

test("si el chat sigue en otro líder o vuelve atrás, las abiertas lo siguen", () => {
  const { c } = armado();
  c.pregunto(SID, pedido());
  c.mover(SID, "nuevo");
  assert.equal(c.haySueltas(SID), false);
  assert.equal(c.haySueltas("nuevo"), true);
  c.quitar("nuevo", new Set(["toolu_1"]));
  assert.equal(c.haySueltas("nuevo"), false);
});

test("la nota nombra las abiertas con su id y sus opciones, y no se ve en el chat, en el traspaso ni junto a otro aviso", () => {
  const { c, ahora } = armado();
  c.pregunto(SID, pedido());
  const nota = notaDePreguntas(SID, [...c.paraNota(SID, ahora()), { id: "#41", pregunta: "¿Con\n\nsaltos?", opciones: [], varias: false }]);
  assert.match(nota, /- id "req-1#1": ¿Cuándo\? \(opciones: Hoy \| El lunes\)/);
  assert.match(nota, /contestar_pregunta/);
  assert.match(nota, /tablero responder N/);
  assert.equal(sinAviso(nota + "hola\n\nchau"), "hola\n\nchau");
  assert.equal(sinAviso(avisoTraido(2) + nota + "hola"), "hola");
  assert.equal(limpiarTextoUsuario(nota + "hola"), "hola");
  assert.equal(notaDePreguntas(SID, []), "");
  assert.deepEqual(c.paraNota(SID, ahora() - 1), [], "una pregunta posterior al mensaje no la puede contestar");
});

const crudo = (extra: object = {}) => ({ id: 41, columna: "espera-dueno", proyecto: "demo", titulo: "¿Qué canal?", creado: "2026-12-01T10:00:00Z", tocado: "", tipo: "pregunta", opciones: [{ id: "a", texto: "El de correo" }], ...extra });
const tablero = (i: object) => validar({ version: 1, vista: { columnas: { "espera-dueno": [i] }, proyectos: [] }, hecho: [], proyectos: [], pospuestosLista: [], aviso: null });

test("tablero: el renglón de una contestada dice lo que dijo la persona y la opción; la nota sólo nombra las que siguen abiertas", () => {
  const ref = [{ por: "llamada" as const, id: 41, titulo: "x" }];
  const [c] = cartas(ref, tablero(crudo({ respuesta: { texto: "dale con el correo", opcion: "a", opcion_texto: "El de correo", fecha: "" } })));
  assert.deepEqual([c.estado, c.dicho], ["respondido", "dale con el correo (El de correo)"]);
  assert.equal(cartas(ref, tablero(crudo()))[0].dicho, undefined);
  const vista = (i: object) => ({ columnas: { "espera-dueno": [i] } });
  assert.deepEqual(preguntasEnVista(vista(crudo()), [41, 42]).map((p) => p.id), [41]);
  assert.deepEqual(preguntasEnVista(vista(crudo({ respuesta: { texto: "x" } })), [41]), []);
});

test("el aviso que manda la tarjeta del tablero no es algo que la persona escribió", () => {
  const pend = desdeItem(tablero(crudo()).columnas["espera-dueno"][0]);
  for (const p of ["demo", ""]) assert.equal(loEscribio(armarAviso(p, { pend, cli: { tipo: "pregunta", opcion: "a" }, dice: "El de correo" })), false);
  assert.equal(loEscribio("lo contestó en el tablero ayer"), true);
});

test("cola: con el líder frenado en una pregunta lo de la persona sale sin esperar; un aviso de Trama espera como siempre", async () => {
  const salio: Encolado[] = [];
  const cola = crearCola({
    disponible: async () => "ocupado", traer: async () => ({ ok: true }), mandar: async () => {}, total: async () => 0, textoError: String, guardar: async () => {}, avisar: () => {},
    puedeEnTurno: () => false, frenado: () => true, agrupar: 60_000, enTurno: async (_s, x) => void salio.push(x),
  });
  const m = { modelo: "m", effort: "high" };
  cola.encolar("a", { ...m, texto: "aviso", aviso: true });
  cola.encolar("b", { ...m, texto: "la A", persona: 7 });
  await esperarHasta(() => salio.length > 0);
  assert.deepEqual(salio.map((x) => x.texto), ["la A"]);
  const lote = juntar([{ id: 1, ...m, texto: "de otro" }, { id: 2, ...m, texto: "uno", persona: 1 }, { id: 3, ...m, texto: "dos", persona: 2 }]);
  assert.deepEqual(dichosDe(lote), [{ texto: "uno", ts: 1 }, { texto: "dos", ts: 2 }]);
  cola.vaciar("a");
});

test("«Te necesita»: un turno que termina con la pregunta abierta vuelve a esperar aunque ya se haya escrito otra cosa", () => {
  const e = crearEspera(() => 1);
  const l = (ocupado: boolean, pide: boolean) => ({ id: "s", vivo: true, ocupado, pide }) as { id: string; vivo: boolean; ocupado: boolean; pide: boolean; espera?: unknown };
  const ver = (ocupado: boolean, pide: boolean) => { const x = l(ocupado, pide); e.aplicar([x as never]); return x.espera as { motivo: string } | undefined; };
  ver(true, false);
  assert.equal(ver(true, true)?.motivo, "pide");
  e.contestado("s");
  assert.equal(ver(true, true), undefined);
  assert.equal(ver(false, true)?.motivo, "pide");
});

test("el chat sigue en otro líder: la pregunta se va del de antes (sin respuesta) y queda abierta sólo en el nuevo", () => {
  const { c, otra } = armado();
  c.pregunto(SID, pedido());
  c.soltar(SID);
  const cierres = c.mover(SID, "nuevo");
  assert.deepEqual(cierres.map((x) => [x.pedido, x.estado.abiertas.length, x.estado.descartadas.length]), [["req-1", 0, 3]]);
  for (const x of [c, otra()]) {
    assert.deepEqual([x.sueltas(SID).length, x.sueltas("nuevo").length], [0, 1]);
    assert.equal(x.estadoDe("nuevo", "toolu_1")!.abiertas.length, 3);
  }
});
