// Las rayitas para saltar entre mensajes y decisiones: qué mensajes y decisiones cuentan (src/hilo/rayitas-logica.ts),
// dónde va cada una, el dial del celular y el índice de lo que el chat no cargó (electron/marcas-chat.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Mensaje } from "../src/datos/contrato.ts";
import type { Tablero } from "../src/datos/tablero.ts";
import { decisionesDeMensajes, marcasDeChat, marcasDeMensajes, tableroRefsDeMensajes, TOPE_MARCA } from "../electron/marcas-chat.ts";
import {
  bajoDedo,
  calado,
  cercana,
  conPregunta,
  deItems,
  deMarcasChat,
  deMensajes,
  dialParadas,
  dibujadas,
  distribuir,
  esDecision,
  gestoEnBarra,
  iguales,
  lugarDelDedo,
  marcasQueEntran,
  PASO,
  pendienteDeChat,
  ultimaArriba,
  unir,
} from "../src/hilo/rayitas-logica.ts";
import { turnos } from "../src/hilo/turnos.ts";

const TS = "2026-12-20T12:00:00.000Z";
const yo = (i: number, texto: string, mas: Partial<Mensaje> = {}): Mensaje => ({ i, rol: "user", texto, herramientas: [], ts: TS, modelo: null, ...mas });
const el = (i: number, texto: string, mas: Partial<Mensaje> = {}): Mensaje => ({ i, rol: "assistant", texto, herramientas: [], ts: TS, modelo: "claude-opus-5-6", ...mas });
const foto = { tipo: "image/png", datos: "AAAA" };
const charla = [
  yo(0, "Primero"),
  el(1, "Hecho."),
  yo(2, "<task-notification>\n<task-id>x</task-id>\n</task-notification>"),
  el(3, "Terminó."),
  yo(4, "Mirá\n\nestas", { imagenes: [foto, foto] }),
  el(5, "¿Con cuál seguimos?"),
];

test("cuentan los mensajes de la persona, no los avisos; con sus imágenes", () => {
  const r = deItems(turnos(charla), new Set());
  assert.deepEqual(r.map((x) => [x.i, x.key, x.texto, x.fotos]), [[0, "m0", "Primero", 0], [4, "m4", "Mirá estas", 2]]);
  assert.deepEqual(deMensajes(charla), r, "del índice y de lo cargado salen iguales");
});

test("la pregunta del final se marca con el líder quieto; las abiertas, siempre", () => {
  const items = turnos(charla);
  assert.deepEqual(deItems(items, conPregunta(items, new Set(), false)).map((x) => x.pregunta), [false, true]);
  assert.deepEqual(deItems(items, conPregunta(items, new Set(), true)).map((x) => x.pregunta), [false, false]);
  assert.deepEqual(deItems(items, conPregunta(items, new Set(["m1"]), true)).map((x) => x.pregunta), [true, false]);
});

test("el índice: recorta, cuenta imágenes sin mandarlas, respeta el corte y marca la pregunta abierta", () => {
  const crudo = (m: Mensaje, mas: object = {}) => ({ rol: m.rol, texto: m.texto, ts: m.ts, marcas: {}, ...(m.imagenes ? { imagenes: m.imagenes } : {}), ...mas });
  const lista = [crudo(yo(0, "a".repeat(9000))), crudo(el(1, ""), { det: [{ nombre: "AskUserQuestion", id: "q1" }] }), crudo(charla[2]!, { marcas: { origen: "task-notification" } }), crudo(el(3, "")), crudo(charla[4]!), crudo(el(5, ""))];
  const r = marcasDeMensajes(lista, { limpiar: (m) => m, abierta: (id) => id === "q1" });
  assert.equal(r[0]!.texto.length, TOPE_MARCA);
  assert.ok(!JSON.stringify(r).includes("AAAA"));
  assert.deepEqual(deMensajes(r as unknown as Mensaje[]).map((x) => [x.i, x.fotos, x.pregunta]), [[0, 0, true], [4, 2, false]]);
  assert.deepEqual(marcasDeMensajes(lista, { antes: 4, limpiar: (m) => m, abierta: () => false }).map((x) => x.i), [0, 2]);
});

test("decisiones del índice: elegida (única, múltiple, libre, con fotos), esperando y descartada; prosa no se inventa", () => {
  const fotoAzul = { ruta: "/muestra/fotos/960x600-210.png", ancho: 960, alto: 600 };
  const lista = [
    yo(0, "Armame la portada"),
    el(1, "Listo", {
      det: [
        {
          nombre: "AskUserQuestion",
          id: "t1",
          entrada: {
            questions: [
              {
                question: "¿Qué portada va?",
                header: "Portada",
                multiSelect: false,
                options: [
                  { label: "La naranja", description: "Costado", foto: { ruta: "/muestra/fotos/960x600-30.png", ancho: 960, alto: 600 } },
                  { label: "La azul (Recommended)", description: "Arriba", foto: fotoAzul },
                ],
              },
            ],
          },
          resultado: { texto: 'The user answered: "¿Qué portada va?"="La azul (Recommended)". Read the answers carefully.', error: false, ts: TS },
        },
      ],
    }),
    yo(2, "Y qué secciones?"),
    el(3, "Pregunto", {
      det: [
        {
          nombre: "AskUserQuestion",
          id: "t2",
          entrada: {
            questions: [
              {
                question: "¿Qué secciones?",
                header: "Menú",
                multiSelect: true,
                options: [{ label: "Inicio", description: "" }, { label: "Galería", description: "" }, { label: "Contacto", description: "" }],
              },
              {
                question: "¿Con música?",
                header: "Audio",
                multiSelect: false,
                options: [{ label: "Sí", description: "" }, { label: "No", description: "" }],
              },
            ],
          },
          resultado: { texto: 'The user answered: "¿Qué secciones?"="Inicio, Galería". Read the answers carefully.', error: false, ts: TS },
        },
      ],
    }),
    // Pregunta escrita sólo en prosa: no genera decisión inventada.
    el(4, "¿Preferís verde o azul?"),
    yo(5, "Verde está bien"),
    // Pregunta suelta contestada por chat (preguntas-chat.ts) y otra que sigue esperando.
    el(6, "Esperando", {
      det: [
        {
          nombre: "AskUserQuestion",
          id: "t3",
          entrada: {
            questions: [
              { question: "¿Cuándo publicamos?", header: "Fecha", multiSelect: false, options: [{ label: "Hoy", description: "" }, { label: "Mañana", description: "" }] },
              { question: "¿Cómo avisamos?", header: "Avisos", multiSelect: false, options: [{ label: "Línea", description: "" }, { label: "Tarjeta", description: "" }] },
            ],
          },
          resultado: { texto: "The user did not answer this question yet", error: true, ts: TS },
        },
      ],
    }),
  ];
  const estadoChat = {
    respuestas: { "¿Cuándo publicamos?": { texto: "El lunes a la mañana" } },
    abiertas: ["¿Cómo avisamos?"],
    descartadas: [],
    ts: TS,
  };
  const ds = decisionesDeMensajes(lista, {
    abierta: (id) => id === "t3",
    estadoDe: (id) => (id === "t3" ? estadoChat : null),
  });
  assert.equal(ds.length, 5, "sólo las preguntas con botones, nunca la prosa");
  assert.deepEqual(
    ds.map((d) => [d.id, d.estado, d.elegida, d.elegidas]),
    [
      ["t1#0", "elegida", "La azul", ["La azul (Recommended)"]],
      ["t2#0", "elegida", "Inicio, Galería", ["Inicio", "Galería"]],
      ["t2#1", "descartada", null, []],
      ["t3#0", "elegida", "El lunes a la mañana", []],
      ["t3#1", "espera", null, []],
    ],
  );
  // La sugerida queda donde la puso quien preguntó y conserva su foto.
  assert.equal(ds[0]!.opciones[1]!.etiqueta, "La azul");
  assert.deepEqual(ds[0]!.opciones[1]!.foto, fotoAzul);
  assert.equal(ds[3]!.porChat, true);

  // marcasDeChat + deMarcasChat las junta en orden con los mensajes y mantiene compatibilidad con listas viejas.
  const chat = marcasDeChat(lista, { limpiar: (m) => m, abierta: (id) => id === "t3", estadoDe: (id) => (id === "t3" ? estadoChat : null) });
  const unidas = deMarcasChat(chat);
  assert.equal(unidas.filter(esDecision).length, 5);
  assert.equal(pendienteDeChat(unidas)?.r.decision?.id, "t3#1");
  assert.deepEqual(deMarcasChat(chat.mensajes).filter(esDecision), [], "una Trama vieja que manda sólo mensajes sigue andando");
});

test("tableroRefsDeMensajes y deItems: incluye preguntas del tablero con sus fotos y su elección", () => {
  const fotoOp = { ruta: "/muestra/fotos/960x600-210.png", ancho: 960, alto: 600 };
  const cmd = 'tablero agregar "¿Qué diseño va?" --tipo pregunta --proyecto atlas';
  const ms: Mensaje[] = [
    yo(0, "Dejame eso en el tablero"),
    el(1, "Listo", {
      herramientas: [`Bash: ${cmd}`],
      det: [{ nombre: "Bash", entrada: { command: cmd }, resultado: { texto: "9001\n", error: false } }],
    }),
  ];
  assert.deepEqual(tableroRefsDeMensajes(ms).map((r) => [r.i, r.id]), [[1, 9001]]);
  const tablero: Tablero = {
    columnas: {
      bandeja: [],
      sigue: [],
      "en-curso": [],
      "espera-dueno": [
        {
          id: 9001,
          columna: "espera-dueno",
          proyecto: "atlas",
          titulo: "¿Qué diseño va?",
          tituloSimple: "¿Qué diseño va?",
          contexto: "",
          detalle: "",
          prueba: "",
          origen: "jefe",
          clave: "",
          head: null,
          creado: TS,
          tocado: TS,
          cerrado: null,
          hasta: null,
          tipo: "pregunta",
          opciones: [
            { id: "a", texto: "Opción A", foto: fotoOp },
            { id: "b", texto: "Opción B" },
          ],
          porDefecto: "a",
          respuesta: { texto: "Opción A", opcion: "a", opcionTexto: "Opción A", anda: null, fecha: TS },
          renglones: [],
        },
      ],
      "espera-externo": [],
      ideas: [],
    },
    hecho: [],
    tirado: [],
    proyectos: [],
    pospuestos: 0,
    pospuestosLista: [],
    aviso: null,
    caidas: [],
    sinVista: false,
  };
  const r = deItems(turnos(ms), new Set(), { tablero });
  const dec = r.find(esDecision);
  assert.ok(dec);
  assert.equal(dec.decision?.estado, "elegida");
  assert.equal(dec.decision?.elegida, "Opción A");
  assert.deepEqual(dec.decision?.opciones[0]?.foto, fotoOp);
});

test("unir no repite lo que ya está cargado ni duplica una decisión", () => {
  const r = deMensajes([yo(0, "a"), yo(2, "b"), yo(4, "c")]);
  assert.deepEqual(unir(r, r.slice(1), 2).map((x) => x.i), [0, 2, 4]);
  assert.ok(iguales(r, deMensajes([yo(0, "a"), yo(2, "b"), yo(4, "c")])));
  assert.ok(!iguales(r, r.slice(1)));
  const d = {
    i: 1,
    id: "t1#0",
    key: "dec:t1#0",
    ts: TS,
    pregunta: "¿Cuál?",
    opciones: [{ id: "A", etiqueta: "A" }],
    elegida: null,
    elegidas: [],
    estado: "espera" as const,
  };
  const antes = [{ i: 1, key: "dec:t1#0", texto: "¿Cuál?", ts: 1, fotos: 0, pregunta: true, decision: d }];
  const cargadas = [{ i: 50, key: "dec:t1#0", texto: "¿Cuál?", ts: 1, fotos: 0, pregunta: true, decision: { ...d, i: 50 } }];
  assert.equal(unir(antes, cargadas, 40).length, 1);
});

test("entran todas entre los bordes y arriba de las flechas, de 2 a 1000; las decisiones nunca se recortan", () => {
  for (const n of [2, 40, 150, 1000]) {
    const rs = Array.from({ length: n }, (_, k) => ({ ts: 1_766_000_000 + Math.floor(k / 9) * 86_400 }));
    const { ys, paso } = distribuir(rs, 900);
    assert.ok(paso > 0 && paso <= PASO);
    assert.ok(ys[0]! >= 16 && ys.at(-1)! <= 900 - 78, `${n}: ${ys[0]} a ${ys.at(-1)}`);
    assert.ok(ys.every((y, k) => !k || y > ys[k - 1]!));
    const d = dibujadas(ys, paso);
    assert.ok(d.length <= 300 && d.every((k, j) => !j || ys[k]! - ys[d[j - 1]!]! >= Math.min(paso, 3) - 1e-9));
    for (const k of [0, n >> 1, n - 1]) assert.equal(cercana(ys, ys[k]!), k);
    assert.equal(cercana(ys, ys[0]! - 40), -1);
  }
  // 300 mensajes + 6 decisiones en un celular de 700 px: las 6 decisiones quedan dibujadas siempre.
  const fijas = new Set([10, 60, 120, 180, 240, 290]);
  const rs = Array.from({ length: 306 }, (_, k) => ({ ts: 1_766_000_000 + Math.floor(k / 75) * 86_400 }));
  const { ys, paso } = distribuir(rs, 700, { pie: 16, aire: 24, pasoMax: 14 });
  const vis = dibujadas(ys, paso, (k) => fijas.has(k));
  for (const fk of fijas) assert.ok(vis.includes(fk), `la decisión ${fk} queda visible`);
});

test("bajoDedo: las decisiones tienen imán y la que espera gana si empata; dialParadas limita a una ventana chica", () => {
  const dec = (estado: "espera" | "elegida") => ({
    i: 0,
    id: estado,
    key: `dec:${estado}`,
    ts: TS,
    pregunta: "?",
    opciones: [],
    elegida: null,
    elegidas: [],
    estado,
  });
  const rs = [{}, { decision: dec("elegida") }, {}, {}, { decision: dec("espera") }, {}];
  const ys = [10, 20, 30, 40, 50, 60];
  // A 8 px de la decisión (más cerca de la rayita 2 en y=30), el imán de 13 px agarra la decisión en y=20.
  assert.equal(bajoDedo(rs, ys, 28, 13), 1);
  // En el medio entre una tomada y una que espera, gana la que espera.
  assert.equal(bajoDedo([{ decision: dec("elegida") }, { decision: dec("espera") }], [20, 36], 28, 13), 1);
  // El dial sólo arma unas pocas paradas alrededor del centro, incluso en un chat de 306 paradas.
  const ps = dialParadas(306, 150, 350, 700, false);
  assert.equal(ps.length, 15);
  assert.equal(ps.find((p) => p.sel)?.k, 150);
  assert.ok(ps.find((p) => p.sel)!.dx < 0 && ps.find((p) => p.sel)!.escala > 1.4);
});

test("las marcas no se pisan y la pregunta gana", () => {
  const nada = { fotos: 0, pregunta: false };
  const rs = [{ fotos: 1, pregunta: false }, { fotos: 2, pregunta: true }, nada, { fotos: 1, pregunta: false }];
  assert.deepEqual(marcasQueEntran(rs, [10, 15, 20, 25]).map((m) => [m.k, m.que, m.junto]), [[0, "fotos", false], [1, "pregunta", true], [3, "fotos", false]]);
  assert.deepEqual(marcasQueEntran([rs[0]!, rs[0]!], [10, 15]).map((m) => m.k), [1]);
});

test("la actual es la última que empieza arriba del límite", () => {
  const tops = [-500, -20, 130, 900];
  assert.equal(ultimaArriba(4, (k) => tops[k]!, 140), 2);
  assert.equal(ultimaArriba(4, (k) => tops[k]!, -600), -1);
});

test("lugarDelDedo: la parada de al lado y cuánto se pasó de ella; fuera de la barra, la punta", () => {
  const ys = [10, 30, 70];
  assert.deepEqual(lugarDelDedo([], 40), { k: -1, f: 0 });
  assert.deepEqual(lugarDelDedo(ys, -50), { k: 0, f: 0 });
  assert.deepEqual(lugarDelDedo(ys, 900), { k: 2, f: 0 });
  assert.deepEqual(lugarDelDedo(ys, 30), { k: 1, f: 0 });
  assert.deepEqual(lugarDelDedo(ys, 15), { k: 0, f: 0.25 });
  // Pasada la mitad ya es la siguiente, con lo que le falta en negativo.
  assert.deepEqual(lugarDelDedo(ys, 60), { k: 2, f: -0.25 });
});

test("calado: quieto cerca de la parada, y del medio pasa a la otra sin saltos", () => {
  assert.equal(calado(0), 0);
  assert.equal(calado(0.2), 0);
  assert.equal(calado(-0.15), 0);
  assert.equal(calado(0.5), 0.5);
  assert.equal(calado(-0.5), -0.5);
  // En la mitad entre dos paradas, lo que da una y lo que da la otra caen en el mismo punto del chat.
  assert.equal(0 + calado(0.5), 1 + calado(-0.5));
  let antes = calado(-0.5);
  for (let f = -0.49; f <= 0.5; f += 0.01) {
    const v = calado(f);
    assert.ok(v >= antes, `no retrocede en ${f.toFixed(2)}`);
    antes = v;
  }
});

test("gestoEnBarra: de arriba a abajo corre, de costado suelta y un temblor todavía no dice nada", () => {
  assert.equal(gestoEnBarra(0, 0), "esperar");
  assert.equal(gestoEnBarra(3, -3), "esperar");
  assert.equal(gestoEnBarra(1, -12), "correr");
  assert.equal(gestoEnBarra(-12, 2), "soltar");
  // En diagonal justa gana correr la barra.
  assert.equal(gestoEnBarra(6, 6), "correr");
});

test("gestoEnBarra en el margen: sólo suelta si es claramente de costado (12 px y 1,5 veces); en la duda, espera", () => {
  assert.equal(gestoEnBarra(0, 0, 4, true), "esperar");
  assert.equal(gestoEnBarra(3, -3, 4, true), "esperar");
  assert.equal(gestoEnBarra(0, -4, 4, true), "correr");
  // Un arranque torcido de 8 px más de costado que hacia abajo todavía espera y al enderezar agarra.
  assert.equal(gestoEnBarra(-8, -4, 4, true), "esperar");
  assert.equal(gestoEnBarra(-10, -3, 4, true), "esperar");
  assert.equal(gestoEnBarra(-8, -8, 4, true), "correr");
  assert.equal(gestoEnBarra(-8, -18, 4, true), "correr");
  // En diagonal abierta (14 px de costado pero menos de 1,5× lo vertical) sigue esperando.
  assert.equal(gestoEnBarra(-14, -12, 4, true), "esperar");
  // Claramente de costado (12 px y ≥ 1,5× lo vertical): suelta para Misión.
  assert.equal(gestoEnBarra(-12, 0, 4, true), "soltar");
  assert.equal(gestoEnBarra(-12, -8, 4, true), "soltar");
  assert.equal(gestoEnBarra(-12, -9, 4, true), "esperar");
  assert.equal(gestoEnBarra(-18, -10, 4, true), "soltar");
});
