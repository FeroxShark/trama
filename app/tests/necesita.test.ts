// «Te necesita» (src/hilo/necesita-logica.ts y trabajando.ts): cuándo empieza plegada en el celular, cuándo no repite la entrada
// al volver a un chat, los cuadros en un solo `transform` de sus vuelos y la escena con preguntas abiertas.
import assert from "node:assert/strict";
import { test } from "node:test";
import { TOPE_MS } from "../src/hilo/manos-logica.ts";
import {
  copiaDeRespuesta,
  cuadrosDesdeLogo,
  cuadrosVueloOpcion,
  debeAnimarEntrada,
  debeEmpezarPlegada, quedaPlegada,
  EMERGER_MS,
  tituloPlegadoPregunta,
  VUELO_OPCION_MS,
} from "../src/hilo/necesita-logica.ts";
import { armarTrabajando, sinTrabajo, type DatosTrabajando } from "../src/hilo/trabajando.ts";

test("en el celular nunca se abre encima si se escribe, se dicta o está el teclado; en PC abre siempre salvo recogida", () => {
  const pc = { angosto: false, conTeclado: false, cajaOcupada: false, recogida: false };
  assert.equal(debeEmpezarPlegada(pc), false);
  assert.equal(debeEmpezarPlegada({ ...pc, cajaOcupada: true }), false);
  assert.equal(debeEmpezarPlegada({ ...pc, recogida: true }), true);
  assert.equal(debeEmpezarPlegada({ ...pc, capturaPildora: true }), true);

  const celu = { angosto: true, conTeclado: false, cajaOcupada: false, recogida: false };
  assert.equal(debeEmpezarPlegada(celu), false, "sin escribir ni dictar, sale del logo");
  assert.equal(debeEmpezarPlegada({ ...celu, cajaOcupada: true }), true, "escribiendo o con micrófono, queda plegada");
  assert.equal(debeEmpezarPlegada({ ...celu, conTeclado: true }), true, "con el teclado abierto, queda plegada");
});

test("volver a un chat con la pregunta ya puesta la muestra quieta; movimiento reducido o sin foco también", () => {
  const vistas = new Set<string>(["p1#0"]);
  assert.equal(debeAnimarEntrada({ clave: "p2#0", deEntrada: false, vistas, quieto: false }), true);
  assert.equal(debeAnimarEntrada({ clave: "p1#0", deEntrada: false, vistas, quieto: false }), false, "ya se vio antes");
  assert.equal(debeAnimarEntrada({ clave: "p2#0", deEntrada: true, vistas, quieto: false }), false, "ya estaba al entrar al chat");
  assert.equal(debeAnimarEntrada({ clave: "p2#0", deEntrada: false, vistas, quieto: true }), false, "reducir movimiento o sin foco");
});

test("las animaciones llevan un solo transform, ambas puntas escritas y duran menos de un segundo", () => {
  assert.ok(EMERGER_MS > 0 && EMERGER_MS <= TOPE_MS);
  assert.ok(VUELO_OPCION_MS > 0 && VUELO_OPCION_MS <= TOPE_MS);

  const emerge = cuadrosDesdeLogo(-120, -60);
  assert.equal(emerge[0]!.opacity, 0);
  assert.match(emerge[0]!.transform, /^translate\(-120\.0px,-60\.0px\) scale\(0\.350\)$/);
  assert.deepEqual(emerge.at(-1), { transform: "translate(0px,0px) scale(1)", opacity: 1 });
  assert.ok(emerge.every((c) => typeof c.transform === "string" && typeof c.opacity === "number"));

  const vuela = cuadrosVueloOpcion({ x: 200, y: 500 }, { x: 60, y: 260 }, 100, 36);
  assert.equal(vuela[0]!.opacity, 1);
  assert.equal(vuela.at(-1)!.opacity, 0);
  assert.match(vuela[0]!.transform, /^translate\(150px,482px\) scale\(1\.000\)$/);
  assert.match(vuela.at(-1)!.transform, /^translate\(10px,242px\) scale\(0\.160\)$/);
});

test("texto corto de la respuesta que vuela y título plano de la pregunta plegada", () => {
  assert.equal(copiaDeRespuesta({ etiqueta: "Abajo" }), "Abajo");
  assert.equal(copiaDeRespuesta({ texto: "  En la barra superior  " }), "En la barra superior");
  assert.equal(copiaDeRespuesta({ texto: "   " }), null);
  assert.equal(tituloPlegadoPregunta("¿Usamos **Postgres** o `SQLite` en [producción](https://x)?"), "¿Usamos Postgres o SQLite en producción?");
});

test("armarTrabajando arma la escena esperando cuando hay preguntas abiertas sin turno en marcha", () => {
  const base: DatosTrabajando = {
    ahora: 10_000,
    desde: null,
    fin: 9000,
    hace: null,
    memoria: sinTrabajo,
    pasos: [],
    pedido: null,
    techo: { workers: [], cerrados: [] },
    corridas: [],
    hayPreguntas: true,
    preguntaClave: "i42",
    preguntaTexto: "¿Publicamos hoy?",
  };
  const x = armarTrabajando(base);
  assert.ok(x);
  assert.equal(x.estado, "esperando");
  assert.equal(x.clave, "esperando:i42");
  assert.equal(x.renglones[0]?.texto, "¿Publicamos hoy?");
  // Con un permiso abierto encima, sigue ocultando la escena.
  assert.equal(armarTrabajando({ ...base, conTarjetaPregunta: true }), null);
});

test("la pregunta plegada siempre se puede abrir: el teclado no la deja trabada", () => {
  const base = { elegida: false, recogida: false, conTeclado: true, focoCampo: false, pedida: false };
  assert.equal(quedaPlegada(base), true, "con el teclado de la caja, se cierra sola");
  assert.equal(quedaPlegada({ ...base, pedida: true }), false, "pedida de un toque, se abre aunque haya teclado o poca altura");
  assert.equal(quedaPlegada({ ...base, focoCampo: true }), false, "escribiendo en su campo no se cierra");
  assert.equal(quedaPlegada({ ...base, conTeclado: false }), false);
  assert.equal(quedaPlegada({ ...base, pedida: true, elegida: true }), true, "plegada a mano");
  assert.equal(quedaPlegada({ ...base, pedida: true, recogida: true }), true, "otro menú ocupa el lugar");
});
