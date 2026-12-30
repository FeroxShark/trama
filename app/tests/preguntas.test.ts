// AskUserQuestion: las preguntas del can_use_tool (main), lo que Ana elige,
// las answers que vuelven al líder y el resumen leído del tool_result.
import { test } from "node:test";
import { validar } from "../src/datos/tablero.ts";
import { desdeItem } from "../src/datos/pendientes.ts";
import assert from "node:assert/strict";
import { inputRespondido, preguntasDe, respuestasValidas } from "../electron/preguntas.ts";
import { parsearLinea } from "../electron/lider-arma.ts";
import { porLetra } from "../electron/letra-opcion.ts";
import { abiertasDelChat, dichoPor, elegidasDe, esCajaTextoLibre, esPreguntaDeHilo, indicePregunta, mandaSola, moverPregunta, pasoPorTeclaPregunta, preguntasDeLlamada, rotuloDeOpcion, escribirEnPregunta, resultadoRespuestas, tarjetaDeDecision, tarjetaDeItem, tarjetaDePregunta, tocadaDe, alternar, armar, completo, NADA, respondidas, respuesta, resumenRespondidas, type Eleccion } from "../src/hilo/preguntas-logica.ts";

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
  e = { elegidas: [], otro: "  verde agua " };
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
  e = { ...e, otro: "kiwi" };
  assert.equal(respuesta(FRUTAS, e), "Apple, Plum, kiwi");
  // Cerrar Otro lo saca; las elegidas quedan.
  assert.equal(respuesta(FRUTAS, { ...e, otro: null }), "Apple, Plum");
});

test("completo y armar: cada pregunta necesita algo", () => {
  const qs = [COLOR, FRUTAS];
  const color = alternar(COLOR, NADA, "Red");
  assert.equal(completo(qs, [color]), false);
  assert.equal(completo(qs, [color, { elegidas: [], otro: "" }]), false);
  const frutas: Eleccion = { elegidas: [], otro: "kiwi" };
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

import { aparecioPregunta } from "../src/hilo/preguntas-logica.ts";

test("la conversación baja al llegar cualquier pregunta nueva, también del tablero o detrás de otra", () => {
  assert.equal(aparecioPregunta([], ["a#0"]), true);
  assert.equal(aparecioPregunta(["a#0"], ["a#0", "b#0"]), true);
  assert.equal(aparecioPregunta(["a#0"], ["a#0", "i7"]), true);
  assert.equal(aparecioPregunta(["a#0", "i7"], ["i7"]), false);
  assert.equal(aparecioPregunta(["a#0"], ["a#0"]), false);
  assert.equal(aparecioPregunta(["a#0"], []), false);
});

// --- La tarjeta de pregunta del chat ------------------------------------------------------------------------------------------

const itemsDe = (...crudos: Record<string, unknown>[]) => {
  const t = validar({ version: 1, vista: { columnas: { "espera-dueno": crudos, bandeja: [] }, contadores: {} }, hecho: [], proyectos: [], pospuestosLista: [], aviso: null });
  return t.columnas["espera-dueno"];
};
const crudo = (id: number, extra: Record<string, unknown> = {}) => ({ id, columna: "espera-dueno", proyecto: "trama", titulo: `item ${id}`, detalle: "", prueba: "", origen: "pa", clave: "", creado: "2026-12-01T10:00:00Z", tocado: "2026-12-01T10:00:00Z", tipo: "pregunta", ...extra });

test("una pregunta del modelo como tarjeta: la opción «(Recommended)» queda donde está y marcada, sin la marca en la etiqueta", () => {
  const q = { question: "¿Dónde va el logo?", header: "Logo", multiSelect: false, options: [{ label: "Arriba", description: "en la bandeja" }, { label: "Al costado (Recommended)", description: "en el riel" }] };
  const t = tarjetaDePregunta("p1", q, 0);
  assert.deepEqual(t.opciones.map((o) => [o.etiqueta, o.sugerida]), [["Arriba", false], ["Al costado", true]]);
  assert.equal(t.opciones[1].id, "Al costado (Recommended)"); // el id sigue siendo la etiqueta que espera el modelo
  assert.equal(t.clave, "p1#0");
  assert.equal(t.origen, "modelo");
  assert.equal(t.contexto, "Logo");
});

test("las opciones con letra propia salen por letra aunque la sugerida venga primero; se manda la etiqueta de la que se ve", () => {
  const op = (label: string) => ({ label, description: "" });
  const t = tarjetaDePregunta("p", { question: "¿Cuál?", header: "", multiSelect: false, options: [op("B, Manta (Recommended)"), op("A, Aleta"), op("C, Zanco"), op("Ninguna")] }, 0);
  assert.deepEqual(t.opciones.map((o) => [o.etiqueta, o.sugerida]), [["A, Aleta", false], ["B, Manta", true], ["C, Zanco", false], ["Ninguna", false]]);
  assert.deepEqual(t.opciones.map((o, k) => rotuloDeOpcion(o.etiqueta, o.id, k).letra), ["A", "B", "C", "D"]);
  assert.equal(t.opciones[0].id, "A, Aleta");
  // Con una letra repetida o una sola no se adivina nada: el orden queda como vino.
  assert.deepEqual(porLetra(["B: uno", "A: dos", "B: tres"], (x) => x), ["B: uno", "A: dos", "B: tres"]);
  assert.deepEqual(porLetra(["Ahora", "B, después"], (x) => x), ["Ahora", "B, después"]);
});

test("un pedido del tablero como tarjeta: título simple, contexto y la opción por defecto sugerida en su lugar", () => {
  const [i] = itemsDe(crudo(5, { titulo_simple: "Elegí la columna izquierda", contexto: "Cómo comparten proyectos y chats.", opciones: [{ id: "a", texto: "Bandeja arriba" }, { id: "b", texto: "Riel al costado" }], por_defecto: "b" }));
  const t = tarjetaDeItem(desdeItem(i));
  assert.equal(t.pregunta, "Elegí la columna izquierda");
  assert.equal(t.contexto, "Cómo comparten proyectos y chats.");
  assert.deepEqual(t.opciones.map((o) => [o.id, o.etiqueta, o.sugerida]), [["a", "Bandeja arriba", false], ["b", "Riel al costado", true]]);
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
  // Viñetas, negritas y una recomendación: la sugerida se marca sin cambiar el orden.
  const u = tarjetaDeDecision("d:x", "**¿Qué hacemos?**\n- Borrar la tabla\n- Dejarla (recomiendo)")!;
  assert.deepEqual(u.opciones.map((o) => [o.etiqueta, o.sugerida]), [["Borrar la tabla", false], ["Dejarla", true]]);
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

test("lo escrito en el campo propio de una pregunta es SU respuesta; las demás de la tanda no se tocan", () => {
  const unica = { question: "U", header: "", multiSelect: false, options: [{ label: "Sí", description: "" }, { label: "No", description: "" }] };
  const varias = { question: "V", header: "", multiSelect: true, options: [{ label: "x", description: "" }, { label: "y", description: "" }] };
  const qs = [unica, varias];
  const es1 = escribirEnPregunta(qs, [NADA, NADA], 0, " lo que quiera ");
  assert.deepEqual(es1[0], { elegidas: [], otro: "lo que quiera" });
  assert.deepEqual(es1[1], NADA);
  assert.equal(completo(qs, es1), false);
  const es2 = escribirEnPregunta(qs, [{ elegidas: ["Sí"], otro: null }, NADA], 1, "otra");
  assert.equal(completo(qs, es2), true);
  assert.deepEqual(armar(qs, es2), { U: "Sí", V: "otra" });
  // Una de varias: el texto se suma a lo ya marcado; una pregunta que no existe no cambia nada.
  assert.deepEqual(escribirEnPregunta([varias], [{ elegidas: ["x"], otro: null }], 0, "z")[0], { elegidas: ["x"], otro: "z" });
  assert.deepEqual(escribirEnPregunta([], [], 0, "z"), []);
  assert.deepEqual(escribirEnPregunta(qs, [NADA, NADA], 5, "z"), [NADA, NADA]);
  // Las de una sola opción se mandan solas; con alguna de varias hace falta «Enviar».
  assert.equal(mandaSola([unica]), true);
  assert.equal(mandaSola([unica, varias]), false);
  assert.equal(mandaSola([]), false);
});

test("preguntasDeLlamada y elegidasDe: única, recomendada limpia, varias opciones, texto libre, comas en etiqueta y descartada", () => {
  const recInput = {
    questions: [
      {
        question: "¿Dónde corre?",
        header: "Dónde",
        multiSelect: false,
        options: [
          { label: "En el worker", description: "" },
          { label: "En el main (Recommended)", description: "" },
        ],
      },
      {
        question: "¿Qué frutas?",
        header: "Frutas",
        multiSelect: true,
        options: [
          { label: "Manzana, roja", description: "" },
          { label: "Pera", description: "" },
          { label: "Ciruela", description: "" },
        ],
      },
    ],
  };
  assert.equal(esPreguntaDeHilo({ nombre: "AskUserQuestion", entrada: recInput }), true);
  assert.equal(esPreguntaDeHilo({ nombre: "AskUserQuestion", entrada: {} }), false);
  assert.equal(esPreguntaDeHilo({ nombre: "Bash", entrada: recInput }), false);

  // Pendiente (sin resultado todavía): todavía no va al hilo.
  assert.equal(preguntasDeLlamada({ nombre: "AskUserQuestion", entrada: recInput, id: "t0", resultado: null }, "fb"), null);

  // Contestada: la recomendada queda en su lugar y limpia; la multi elige etiqueta con coma + otra + texto libre.
  const texto = resultadoRespuestas({
    "¿Dónde corre?": "En el main (Recommended)",
    "¿Qué frutas?": "Manzana, roja, Pera, kiwi",
  });
  const tsIso = "2026-12-16T13:36:00.000Z";
  const t = preguntasDeLlamada({ nombre: "AskUserQuestion", entrada: recInput, id: "t1", resultado: { texto, error: false, ts: tsIso } }, "fb")!;
  assert.equal(t.id, "t1");
  assert.equal(t.ts, Date.parse(tsIso) / 1000);
  assert.equal(t.preguntas.length, 2);
  assert.deepEqual(
    t.preguntas[0].opciones.map((o) => [o.etiqueta, o.elegida]),
    [["En el worker", false], ["En el main", true]],
  );
  assert.equal(t.preguntas[0].respuesta, "En el main");
  assert.equal(t.preguntas[0].descartada, false);
  assert.deepEqual(
    t.preguntas[1].opciones.map((o) => [o.etiqueta, o.elegida]),
    [["Manzana, roja", true], ["Pera", true], ["Ciruela", false]],
  );
  assert.equal(t.preguntas[1].respuesta, "Manzana, roja, Pera, kiwi");

  // Texto libre en pregunta de una sola opción: no marca ninguna opción y conserva el texto tal cual.
  const libre = preguntasDeLlamada(
    {
      nombre: "AskUserQuestion",
      entrada: INPUT,
      id: "t2",
      resultado: { texto: 'The user answered: "Which color do you prefer?"="Red, pero más oscuro", "Which fruits do you like?"="mandarina".', error: false },
    },
    "fb",
  )!;
  assert.equal(libre.ts, null);
  assert.equal(libre.preguntas[0].opciones.some((o) => o.elegida), false);
  assert.equal(libre.preguntas[0].respuesta, "Red, pero más oscuro");
  assert.equal(libre.preguntas[1].opciones.some((o) => o.elegida), false);
  assert.equal(libre.preguntas[1].respuesta, "mandarina");

  // Descartada (error o sin respuestas): ninguna marcada y `descartada: true`.
  const desc = preguntasDeLlamada(
    {
      nombre: "AskUserQuestion",
      entrada: INPUT,
      id: "t3",
      resultado: { texto: "The user declined to answer the questions.", error: true, ts: tsIso },
    },
    "fb",
  )!;
  assert.equal(desc.preguntas.length, 2);
  assert.ok(desc.preguntas.every((q) => q.descartada && q.respuesta === null && q.opciones.every((o) => !o.elegida)));
  assert.deepEqual([...elegidasDe(FRUTAS.options, "Apple, Plum", true)], ["Apple", "Plum"]);
  assert.deepEqual([...elegidasDe(COLOR.options, "Red, blue", false)], []);
});

test("navegación de tanda: va y vuelve entre 2 o 3 preguntas sin dar la vuelta en círculo; Alt+←/→ salvo en texto libre", () => {
  const tres = [{ clave: "p#0" }, { clave: "p#1" }, { clave: "p#2" }];
  assert.equal(indicePregunta([], null), -1);
  assert.equal(indicePregunta(tres, null), 0);
  assert.equal(indicePregunta(tres, "p#1"), 1);
  assert.equal(indicePregunta(tres, "otra"), 0);

  // Sin vuelta en círculo en los extremos.
  assert.equal(moverPregunta(tres, null, -1), "p#0");
  assert.equal(moverPregunta(tres, "p#0", -1), "p#0");
  assert.equal(moverPregunta(tres, "p#0", 1), "p#1");
  assert.equal(moverPregunta(tres, "p#1", 1), "p#2");
  assert.equal(moverPregunta(tres, "p#2", 1), "p#2");
  assert.equal(moverPregunta(tres, "p#2", -1), "p#1");
  assert.equal(moverPregunta([], null, 1), null);

  // Con 2 preguntas funciona igual (una por vez, sin vuelta).
  const dos = [{ clave: "p#0" }, { clave: "p#1" }];
  assert.equal(moverPregunta(dos, "p#0", 1), "p#1");
  assert.equal(moverPregunta(dos, "p#1", 1), "p#1");
  assert.equal(moverPregunta(dos, "p#1", -1), "p#0");

  // Teclado: Alt+← / Alt+→ cambia de pregunta; sin Alt o en caja de texto libre no.
  const ev = (extra: Record<string, unknown>) => ({ key: "ArrowRight", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, defaultPrevented: false, target: null, ...extra });
  assert.equal(pasoPorTeclaPregunta(ev({ key: "ArrowLeft" })), -1);
  assert.equal(pasoPorTeclaPregunta(ev({ key: "ArrowRight" })), 1);
  assert.equal(pasoPorTeclaPregunta(ev({ altKey: false })), 0);
  assert.equal(pasoPorTeclaPregunta(ev({ ctrlKey: true })), 0);
  assert.equal(pasoPorTeclaPregunta(ev({ defaultPrevented: true })), 0);
  assert.equal(pasoPorTeclaPregunta(ev({ target: { tagName: "INPUT" } as unknown as EventTarget })), 0);
  assert.equal(pasoPorTeclaPregunta(ev({ target: { tagName: "TEXTAREA" } as unknown as EventTarget })), 0);
  assert.equal(pasoPorTeclaPregunta(ev({ target: { tagName: "DIV", isContentEditable: true } as unknown as EventTarget })), 0);
  assert.equal(pasoPorTeclaPregunta(ev({ target: { tagName: "BUTTON" } as unknown as EventTarget })), 1);
  assert.equal(esCajaTextoLibre({ tagName: "button" } as unknown as EventTarget), false);
});
