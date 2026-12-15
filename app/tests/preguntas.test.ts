// AskUserQuestion: las preguntas del can_use_tool (main), lo que Ana elige,
// las answers que vuelven al líder y el resumen leído del tool_result.
import { test } from "node:test";
import { validar } from "../src/datos/tablero.ts";
import { desdeItem } from "../src/datos/pendientes.ts";
import assert from "node:assert/strict";
import { inputRespondido, preguntasDe, respuestasValidas } from "../electron/preguntas.ts";
import { parsearLinea } from "../electron/lider-arma.ts";
import { abiertasDelChat, contestarConTexto, dichoPor, hechasDelChat, mandaSola, quienContestaConTexto, respuestaDeItem, tarjetaDeDecision, tarjetaDeItem, tarjetaDePregunta, tocadaDe, alternar, alternarOtro, armar, completo, escribirOtro, NADA, respondidas, respuesta, resumenRespondidas, type Eleccion } from "../src/hilo/preguntas-logica.ts";

// La línea real de claude 2.1.289 (bypass + `--permission-prompt-tool stdio`): AskUserQuestion pide igual.
const INPUT = {
  questions: [
    {
      question: "Which color do you prefer?",
      header: "Color",
      options: [
        { label: "Red", description: "The color red" },
        { label: "Blue", description: "The color blue" },
      ],
      multiSelect: false,
    },
    {
      question: "Which fruits do you like?",
      header: "Frutas",
      options: [
        { label: "Apple", description: "A red or green fruit" },
        { label: "Pear", description: "A green or brown fruit" },
        { label: "Plum", description: "A purple or red fruit" },
      ],
      multiSelect: true,
    },
  ],
};
const LINEA = JSON.stringify({
  type: "control_request",
  request_id: "cce7bac9-8781-48d3-8aae-d6fe7ee08d3c",
  request: {
    subtype: "can_use_tool",
    tool_name: "AskUserQuestion",
    display_name: "AskUserQuestion",
    input: INPUT,
    tool_use_id: "toolu_01Pk898Fj7FjYbFtJWK3MFCe",
    requires_user_interaction: true,
  },
});
const [COLOR, FRUTAS] = preguntasDe(INPUT)!;

test("parser: el can_use_tool de AskUserQuestion trae las preguntas y no el detalle crudo", () => {
  const [e] = parsearLinea(LINEA);
  assert.equal(e.tipo, "permiso");
  if (e.tipo !== "permiso") return;
  assert.equal(e.herramienta, "AskUserQuestion");
  assert.equal(e.detalle, null);
  assert.equal(e.plan, null);
  assert.equal(e.tool_use_id, "toolu_01Pk898Fj7FjYbFtJWK3MFCe");
  assert.deepEqual(e.preguntas, INPUT.questions);
  // Otra herramienta: sin preguntas.
  const [b] = parsearLinea(JSON.stringify({ type: "control_request", request_id: "b", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "ls" } } }));
  assert.equal(b.tipo === "permiso" && b.preguntas, null);
});

test("preguntasDe: lo raro da null (vuelve al Permitir / Negar común)", () => {
  assert.equal(preguntasDe(null), null);
  assert.equal(preguntasDe({ questions: [] }), null);
  assert.equal(preguntasDe({ questions: Array(5).fill(INPUT.questions[0]) }), null);
  assert.equal(preguntasDe({ questions: [{ question: "¿?", options: [] }] }), null);
  assert.equal(preguntasDe({ questions: [{ question: "¿?", options: [{ description: "sin label" }] }] }), null);
  assert.equal(preguntasDe({ questions: [INPUT.questions[0], INPUT.questions[0]] }), null);
  assert.equal(preguntasDe({ questions: [{ question: "¿?", options: [{ label: "Sí" }, { label: "Sí" }] }] }), null);
  // Sin header ni description ni multiSelect: defaults.
  assert.deepEqual(preguntasDe({ questions: [{ question: "¿Sí?", options: [{ label: "Sí" }] }] }), [
    { question: "¿Sí?", header: "", options: [{ label: "Sí", description: "" }], multiSelect: false },
  ]);
});

test("respuestasValidas e inputRespondido: todas o nada; el input tal cual más answers", () => {
  const qs = preguntasDe(INPUT)!;
  assert.equal(respuestasValidas(qs, { [COLOR.question]: "Red" }), null);
  assert.equal(respuestasValidas(qs, { [COLOR.question]: "Red", [FRUTAS.question]: "  " }), null);
  assert.equal(respuestasValidas(qs, "Red"), null);
  const r = respuestasValidas(qs, { [COLOR.question]: " Red ", [FRUTAS.question]: "Apple, Pear", "otra?": "x" });
  assert.deepEqual(r, { [COLOR.question]: "Red", [FRUTAS.question]: "Apple, Pear" });
  assert.deepEqual(inputRespondido(INPUT, r!), { ...INPUT, answers: r });
});

test("una sola: elegir reemplaza; Otro saca la opción y manda lo escrito", () => {
  let e: Eleccion = NADA;
  e = alternar(COLOR, e, "Red");
  e = alternar(COLOR, e, "Blue");
  assert.equal(respuesta(COLOR, e), "Blue");
  e = alternarOtro(COLOR, e);
  assert.deepEqual(e, { elegidas: [], otro: "" });
  assert.equal(respuesta(COLOR, e), "");
  e = escribirOtro(e, "  verde agua ");
  assert.equal(respuesta(COLOR, e), "verde agua");
  // Elegir una opción cierra Otro.
  assert.deepEqual(alternar(COLOR, e, "Red"), { elegidas: ["Red"], otro: null });
});

test("multiSelect: prende y apaga, en el orden de las opciones, con Otro al final", () => {
  let e: Eleccion = NADA;
  e = alternar(FRUTAS, e, "Plum");
  e = alternar(FRUTAS, e, "Apple");
  e = alternar(FRUTAS, e, "Pear");
  e = alternar(FRUTAS, e, "Pear");
  assert.equal(respuesta(FRUTAS, e), "Apple, Plum");
  e = escribirOtro(alternarOtro(FRUTAS, e), "kiwi");
  assert.equal(respuesta(FRUTAS, e), "Apple, Plum, kiwi");
  // Cerrar Otro lo saca; las elegidas quedan.
  assert.equal(respuesta(FRUTAS, alternarOtro(FRUTAS, e)), "Apple, Plum");
});

test("completo y armar: cada pregunta necesita algo", () => {
  const qs = [COLOR, FRUTAS];
  const color = alternar(COLOR, NADA, "Red");
  assert.equal(completo(qs, [color]), false);
  assert.equal(completo(qs, [color, alternarOtro(FRUTAS, NADA)]), false);
  const frutas = escribirOtro(alternarOtro(FRUTAS, NADA), "kiwi");
  assert.equal(completo(qs, [color, frutas]), true);
  assert.deepEqual(armar(qs, [color, frutas]), { [COLOR.question]: "Red", [FRUTAS.question]: "kiwi" });
});

test("respondidas: lee el tool_result del CLI (las dos formas), con comillas adentro y recortado", () => {
  const real =
    'The user answered: "Which color do you prefer?"="mi respuesta libre", "Which fruits do you like?"="Apple, Pear". Read the answers carefully — they may request clarification, changes, or that you not proceed — and follow what they actually say.';
  const rs = respondidas(INPUT, real)!;
  assert.deepEqual(rs, [
    { header: "Color", question: COLOR.question, respuesta: "mi respuesta libre" },
    { header: "Frutas", question: FRUTAS.question, respuesta: "Apple, Pear" },
  ]);
  assert.equal(resumenRespondidas(rs), "Color: mi respuesta libre · Frutas: Apple, Pear");
  // La otra forma, y comillas sin escapar en la pregunta y en la respuesta.
  const q = 'Ya existe `servicios/suscripciones`. ¿Qué hago con "suscripciones"?';
  const entrada = { questions: [{ question: q, header: "Suscripciones", options: [{ label: "Separar" }] }] };
  const otra = `Your questions have been answered: "${q}"="dejala, "así" está bien". You can now continue with these answers in mind.`;
  assert.deepEqual(respondidas(entrada, otra), [{ header: "Suscripciones", question: q, respuesta: 'dejala, "así" está bien' }]);
  // Recortado por adelante (la cola del resultado): la primera no está.
  assert.deepEqual(respondidas(INPUT, `…\n you prefer?"="Red", "Which fruits do you like?"="Plum". Read the answers carefully.`), [
    { header: "Frutas", question: FRUTAS.question, respuesta: "Plum" },
  ]);
  // Sin cola conocida: hasta la última comilla.
  assert.equal(respondidas(INPUT, '"Which color do you prefer?"="Blue".')![0].respuesta, "Blue");
  // Negado o raro: nada.
  assert.equal(respondidas(INPUT, "The user doesn't want to proceed with this tool use."), null);
  assert.equal(respondidas(undefined, real), null);
  assert.equal(respondidas(INPUT, null), null);
});

// El panel de preguntas se pliega a una línea "N preguntas pendientes" y la conversación sigue a la vista.
import { alternarPlegado, aparecioTanda, contarPendientes, estaPlegado, olvidarPlegado } from "../src/hilo/preguntas-logica.ts";

test("contarPendientes suma las preguntas de todas las tandas", () => {
  assert.equal(contarPendientes([]), 0);
  assert.equal(contarPendientes([{ preguntas: [1, 2, 3, 4] }, { preguntas: [1, 2] }]), 6);
});

test("plegar y desplegar un pedido no toca a los demás ni al conjunto anterior", () => {
  const vacio = new Set<string>();
  const uno = alternarPlegado(vacio, "a");
  assert.equal(estaPlegado(uno, "a"), true);
  assert.equal(estaPlegado(uno, "b"), false);
  assert.equal(vacio.size, 0);
  assert.equal(estaPlegado(alternarPlegado(uno, "a"), "a"), false);
  const dos = alternarPlegado(uno, "b");
  assert.equal(olvidarPlegado(dos, "a").has("b"), true);
  assert.equal(olvidarPlegado(dos, "a").has("a"), false);
  assert.equal(olvidarPlegado(dos, "z"), dos);
});

test("aparecioTanda: sólo cuando llega un pedido distinto del que ya estaba", () => {
  assert.equal(aparecioTanda(null, "a"), true);
  assert.equal(aparecioTanda("a", "a"), false);
  assert.equal(aparecioTanda("a", "b"), true);
  assert.equal(aparecioTanda("a", null), false);
  assert.equal(aparecioTanda(undefined, undefined), false);
});

// --- La tarjeta de pregunta del chat ------------------------------------------------------------------------------------------

const itemsDe = (...crudos: Record<string, unknown>[]) => {
  const t = validar({ version: 1, vista: { columnas: { "espera-dueno": crudos, bandeja: [] }, contadores: {} }, hecho: [], proyectos: [], pospuestosLista: [], aviso: null });
  return t.columnas["espera-dueno"];
};
const crudo = (id: number, extra: Record<string, unknown> = {}) => ({ id, columna: "espera-dueno", proyecto: "trama", titulo: `item ${id}`, detalle: "", prueba: "", origen: "pa", clave: "", creado: "2026-12-01T10:00:00Z", tocado: "2026-12-01T10:00:00Z", tipo: "pregunta", ...extra });

test("una pregunta del modelo como tarjeta: la opción «(Recommended)» va primera y marcada, sin la marca en la etiqueta", () => {
  const q = { question: "¿Dónde va el logo?", header: "Logo", multiSelect: false, options: [{ label: "Arriba", description: "en la bandeja" }, { label: "Al costado (Recommended)", description: "en el riel" }] };
  const t = tarjetaDePregunta("p1", q, 0);
  assert.deepEqual(t.opciones.map((o) => [o.etiqueta, o.sugerida]), [["Al costado", true], ["Arriba", false]]);
  assert.equal(t.opciones[0].id, "Al costado (Recommended)"); // el id sigue siendo la etiqueta que espera el modelo
  assert.equal(t.clave, "p1#0");
  assert.equal(t.origen, "modelo");
  assert.equal(t.contexto, "Logo");
});

test("un pedido del tablero como tarjeta: título simple, contexto y la opción por defecto primera y sugerida", () => {
  const [i] = itemsDe(crudo(5, { titulo_simple: "Elegí la columna izquierda", contexto: "Cómo comparten proyectos y chats.", opciones: [{ id: "a", texto: "Bandeja arriba" }, { id: "b", texto: "Riel al costado" }], por_defecto: "b" }));
  const t = tarjetaDeItem(desdeItem(i));
  assert.equal(t.pregunta, "Elegí la columna izquierda");
  assert.equal(t.contexto, "Cómo comparten proyectos y chats.");
  assert.deepEqual(t.opciones.map((o) => [o.id, o.etiqueta, o.sugerida]), [["b", "Riel al costado", true], ["a", "Bandeja arriba", false]]);
  assert.equal(t.clave, "i5");
  // Sin opciones (un item viejo): sólo se contesta escribiendo.
  const [v] = itemsDe(crudo(6));
  assert.deepEqual(tarjetaDeItem(desdeItem(v)).opciones, []);
});

test("el «Te necesita» escrito en el texto: la pregunta, la lista como opciones y lo que sigue a los dos puntos como aclaración", () => {
  const t = tarjetaDeDecision("d:w", "Hasta cuándo se sigue leyendo el YAML, prefiero que lo elijas vos:\n1. Un release más con las dos: nadie se entera, pero queda código para borrar después.\n2. Cortar ya: más simple, y el que tenga YAML ve un error claro con el comando para convertir.");
  assert.ok(t);
  assert.equal(t.origen, "texto");
  assert.equal(t.pregunta, "Hasta cuándo se sigue leyendo el YAML, prefiero que lo elijas vos");
  assert.deepEqual(t.opciones.map((o) => [o.etiqueta, o.detalle.slice(0, 20)]), [["Un release más con las dos", "nadie se entera, per"], ["Cortar ya", "más simple, y el que"]]);
  // Viñetas, negritas y una recomendación: la sugerida primero.
  const u = tarjetaDeDecision("d:x", "**¿Qué hacemos?**\n- Borrar la tabla\n- Dejarla (recomiendo)")!;
  assert.deepEqual(u.opciones.map((o) => [o.etiqueta, o.sugerida]), [["Dejarla", true], ["Borrar la tabla", false]]);
  assert.equal(u.pregunta, "¿Qué hacemos?");
  // Sin lista: sólo la pregunta (y la primera frase, si hay más, es la pregunta; el resto el contexto). Vacío: nada.
  const w = tarjetaDeDecision("d:y", "¿Publico la versión ya? Falta sólo la prueba en Windows.")!;
  assert.equal(w.pregunta, "¿Publico la versión ya?");
  assert.equal(w.contexto, "Falta sólo la prueba en Windows.");
  assert.deepEqual(w.opciones, []);
  assert.equal(tarjetaDeDecision("d:z", "  \n "), null);
});

test("las abiertas de un chat: primero las del modelo por tanda, después las del tablero la más vieja primero; lo contestado no cuenta", () => {
  const q = (question: string) => ({ question, header: "", multiSelect: false, options: [{ label: "Sí", description: "" }] });
  const items = itemsDe(
    crudo(9, { creado: "2026-12-03T10:00:00Z" }),
    crudo(7, { creado: "2026-12-01T10:00:00Z" }),
    crudo(8, { creado: "2026-12-02T10:00:00Z", respuesta: { texto: "ya", fecha: "2026-12-02T11:00:00Z" } }),
    crudo(10, { tipo: "prueba", prueba: "abrir" }),
  );
  const a = abiertasDelChat([{ id: "t1", preguntas: [q("A"), q("B")] }, { id: "t2", preguntas: [q("C")] }], items);
  assert.deepEqual(a.map((t) => t.clave), ["t1#0", "t1#1", "t2#0", "i7", "i9"]);
  assert.deepEqual(abiertasDelChat([], []), []);
  assert.equal(quienContestaConTexto(a)?.clave, "t1#0");
  assert.equal(quienContestaConTexto([]), null);
});

test("contestar una pregunta del tablero: la opción por su id o lo escrito; sin nada, nada", () => {
  const [i] = itemsDe(crudo(5, { opciones: [{ id: "a", texto: "Bandeja arriba" }], por_defecto: "a" }));
  const p = desdeItem(i);
  const o = tarjetaDeItem(p).opciones[0];
  assert.deepEqual(tocadaDe(p, o), { pend: p, cli: { tipo: "pregunta", opcion: "a" }, dice: "Bandeja arriba" });
  assert.deepEqual(tocadaDe(p, null, "  mejor ninguna  ")?.cli, { tipo: "pregunta", texto: "mejor ninguna" });
  assert.equal(tocadaDe(p, null, "   "), null);
  assert.equal(dichoPor(o), "Bandeja arriba");
  assert.equal(dichoPor(null, " hola "), "hola");
});

test("lo escrito en la caja contesta la primera pregunta sin respuesta de la tanda; con todas contestadas, pisa la última", () => {
  const unica = { question: "U", header: "", multiSelect: false, options: [{ label: "Sí", description: "" }, { label: "No", description: "" }] };
  const varias = { question: "V", header: "", multiSelect: true, options: [{ label: "x", description: "" }, { label: "y", description: "" }] };
  const qs = [unica, varias];
  const es1 = contestarConTexto(qs, [NADA, NADA], " lo que quiera ");
  assert.deepEqual(es1[0], { elegidas: [], otro: "lo que quiera" });
  assert.equal(completo(qs, es1), false);
  const es2 = contestarConTexto(qs, [{ elegidas: ["Sí"], otro: null }, NADA], "otra");
  assert.equal(completo(qs, es2), true);
  assert.deepEqual(armar(qs, es2), { U: "Sí", V: "otra" });
  // Una de varias: el texto se suma a lo ya marcado.
  assert.deepEqual(contestarConTexto([varias], [{ elegidas: ["x"], otro: null }, ], "z")[0], { elegidas: ["x"], otro: "z" });
  assert.deepEqual(contestarConTexto([], [], "z"), []);
  // Las de una sola opción se mandan solas; con alguna de varias hace falta «Enviar».
  assert.equal(mandaSola([unica]), true);
  assert.equal(mandaSola([unica, varias]), false);
  assert.equal(mandaSola([]), false);
});

test("los renglones plegados: lo contestado del tablero y del modelo, los últimos tres, con lo elegido en palabras", () => {
  const items = itemsDe(
    crudo(1, { titulo_simple: "Columna", opciones: [{ id: "a", texto: "Bandeja arriba" }], respuesta: { texto: "", opcion: "a", opcion_texto: "Bandeja arriba", fecha: "2026-12-02T10:00:00Z" } }),
    crudo(2, { titulo_simple: "Otra", respuesta: { texto: "mejor mañana", fecha: "2026-12-02T09:00:00Z" } }),
    crudo(3, { titulo_simple: "Abierta" }),
  );
  assert.equal(respuestaDeItem(items[0]), "Bandeja arriba");
  assert.equal(respuestaDeItem(items[2]), "");
  const h = hechasDelChat(items, [{ clave: "t#0", pregunta: "P", respuesta: "R" }]);
  assert.deepEqual(h.map((x) => [x.clave, x.respuesta]), [["i2", "mejor mañana"], ["i1", "Bandeja arriba"], ["t#0", "R"]]);
  assert.equal(hechasDelChat(items, [{ clave: "a", pregunta: "", respuesta: "1" }, { clave: "b", pregunta: "", respuesta: "2" }], 2).length, 2);
});
