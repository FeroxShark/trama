// La lista del celular (src/barra/pildora-celular-logica.ts): los cuatro grupos, su orden, el renglón de cada chat y lo que dice la píldora.
// Datos inventados; sin reloj de verdad.
import { test } from "node:test";
import assert from "node:assert/strict";
import { armarArbol } from "../src/barra/arbol.ts";
import { aRiel } from "../src/barra/riel-logica.ts";
import { conResistencia, conservarLugares, destinoHoja, firmaCelular, GRUPOS_CELULAR, gruposCelular, pildoraDe, pintorCelular, textoPedido, textoPildora, textoQue, totalCelular, type ChatCelular, type GruposCelular } from "../src/barra/pildora-celular-logica.ts";
import type { Hilo, Lider } from "../src/datos/contrato.ts";
import { cambiarIdioma } from "../src/i18n/index.ts";

cambiarIdioma("es");

const AHORA = 2_000_000_000;
const MIN = 60;
const DIA = 86400;

const L = (id: string, p: Partial<Lider> = {}): Lider => ({
  id, nombre: `chat ${id}`, proyecto: "vivero", titulo: "Opus 5.5", actividad: AHORA - 12 * MIN, creado: AHORA - 5 * 3600, cache_ttl_s: 3600, cache_vence: null,
  origen: "app", pid: 1, vivo: true, ocupado: false, modelo: "claude-opus-5-5", effort: null, ...p,
});
const W = (id: string, jefe: Lider | null, estado: Hilo["estado"], p: Partial<Hilo> = {}): Hilo =>
  ({
    id, jefe: jefe?.nombre ?? null, jefe_id: jefe?.id ?? null, proyecto: jefe?.proyecto ?? "vivero", tarea: `Tarea ${id}`, estado, inicio: AHORA - 5 * MIN, duracion_s: estado === "trabajando" ? null : 60,
    commits: 0, rama: null, modelo: "claude-opus-5-5", effort: null, origen: "app", decision: null, puesto: null, cache_ttl_s: null, cache_vence: null, ...p,
  }) as unknown as Hilo;
const espera = (motivo: "pide" | "listo", min: number) => ({ motivo, desde: (AHORA - min * MIN) * 1000 });
const armar = (lideres: Lider[], hilos: Hilo[] = [], ctx: { nuevo?: () => boolean; resueltos?: Set<string> } = {}) =>
  gruposCelular(aRiel(armarArbol(hilos, { lideres, sinActivas: true, ahora: AHORA }), ctx.resueltos).carpetas, { ahora: AHORA, ...ctx });
const ids = (cs: readonly ChatCelular[]) => cs.map((c) => c.lider?.id ?? c.item!.h.id);
const NADIE = { pregunta: () => null, ultimo: null, hora: () => "14:28" };

test("cada chat va en un solo grupo, por lo que le pasa", () => {
  const conWorkers = L("w", { espera: espera("listo", 3) });
  const g = armar(
    [L("pide", { pide: true, espera: espera("pide", 6) }), L("mirado", { pide: true }), L("corre", { ocupado: true }), conWorkers, L("listo", { espera: espera("listo", 27) }), L("quieto"), L("murio", { caido: "murio", vivo: false })],
    [W("a", conWorkers, "trabajando"), W("b", conWorkers, "trabajando"), W("suelto", null, "trabajando"), W("decide", null, "decision", { decision: "¿Tabla o tarjetas?\nMás texto" })],
  );
  assert.deepEqual(new Set(ids(g.espera)), new Set(["pide", "mirado", "decide"]), "mirar una pregunta no la contesta");
  assert.deepEqual(new Set(ids(g.corre)), new Set(["corre", "w", "suelto"]), "terminó su turno pero sus workers siguen: trabaja");
  assert.deepEqual(ids(g.termino), ["listo"]);
  assert.deepEqual(new Set(ids(g.quieto)), new Set(["quieto", "murio"]));
  assert.equal(totalCelular(g), 9);
  assert.equal(new Set(GRUPOS_CELULAR.flatMap((k) => ids(g[k]))).size, 9, "ninguno se repite");
  assert.equal(g.quieto.find((c) => c.lider?.id === "murio")?.mal, true);
});

test("un worker que pregunta pone a su chat en «Te espera» y la píldora abre al que pregunta; contestado, no", () => {
  const l = L("x", { ocupado: true });
  const w = W("q", l, "decision", { decision: "¿Cuál queda?" });
  const c = armar([l], [w]).espera[0];
  assert.deepEqual(c.destino, { lider: false, id: "q" });
  assert.equal(c.pregunta, "¿Cuál queda?");
  assert.deepEqual(ids(armar([l], [w], { resueltos: new Set(["q"]) }).corre), ["x"]);
});

test("el orden: espera el más viejo primero, terminó el último primero, y trabajar no los cambia de lugar", () => {
  const g = armar([L("e1", { espera: espera("pide", 2) }), L("e2", { espera: espera("pide", 40) }), L("t1", { espera: espera("listo", 30) }), L("t2", { espera: espera("listo", 4) })]);
  assert.deepEqual(ids(g.espera), ["e2", "e1"]);
  assert.deepEqual(ids(g.termino), ["t2", "t1"]);
  const corren = (a: number, b: number) => ids(armar([L("c1", { ocupado: true, creado: AHORA - 100, actividad: a }), L("c2", { ocupado: true, creado: AHORA - 900, actividad: b })]).corre);
  assert.deepEqual(corren(AHORA, AHORA - 50), ["c1", "c2"]);
  assert.deepEqual(corren(AHORA - 50, AHORA), ["c1", "c2"]);
});

test("con el dedo en la lista no se mueve nada, pero los datos sí se ponen al día", () => {
  const antes = armar([L("a", { ocupado: true }), L("b")]);
  const ahora = armar([L("a", { espera: espera("pide", 0) }), L("b", { nombre: "otro nombre" }), L("nuevo", { ocupado: true })]);
  const quieta = conservarLugares(antes, ahora);
  assert.equal(firmaCelular(quieta), firmaCelular(antes));
  assert.deepEqual(quieta.corre[0].que, { que: "pide" });
  assert.equal(quieta.quieto[0].titulo, "otro nombre");
  assert.notEqual(firmaCelular(ahora), firmaCelular(antes));
});

test("el renglón dice qué pasa con palabras", () => {
  const l = L("x");
  assert.equal(textoQue(armar([l], [W("a", l, "trabajando", { titulo: "Cargar las fichas" })]).corre[0], "Vivero"), "Cargar las fichas");
  assert.equal(textoQue(armar([l], [W("a", l, "trabajando"), W("b", l, "trabajando")]).corre[0], "Vivero"), "2 workers trabajando");
  assert.equal(textoQue(armar([l]).quieto[0], "Vivero"), "Vivero");
  assert.equal(textoQue(armar([L("p", { pide: true })]).espera[0], "Vivero"), "Espera tu respuesta");
});

test("la píldora: sin conexión, te espera, la otra PC, no falta nada, y ninguna sin chats", () => {
  const vacia: GruposCelular = { espera: [], corre: [], termino: [], quieto: [] };
  const con = armar([L("p", { pide: true }), L("q", { pide: true }), L("c", { ocupado: true })]);
  const sin = armar([L("c", { ocupado: true }), L("d")]);
  assert.equal(pildoraDe(con, { conexion: "caida" })?.caso, "sin");
  assert.equal(pildoraDe(con, { conexion: "bien", pc: "apagada" })?.caso, "espera");
  assert.equal(pildoraDe(sin, { conexion: "bien", pc: "apagada" })?.caso, "pc");
  assert.equal(pildoraDe(sin, { conexion: "bien", pc: "prendida" })?.caso, "nada");
  assert.equal(pildoraDe(vacia, { conexion: "bien" }), null);
  assert.deepEqual(textoPildora(pildoraDe(con, { conexion: "bien" })!, { ...NADIE, pregunta: () => "¿Seguimos?" }), { titulo: "Te espera 2", detalle: "¿Seguimos?" });
  assert.deepEqual(textoPildora(pildoraDe(con, { conexion: "bien" })!, NADIE), { titulo: "Te espera 2", detalle: "chat p" }, "sin la pregunta todavía, el nombre del chat");
  assert.deepEqual(textoPildora(pildoraDe(sin, { conexion: "bien" })!, NADIE), { titulo: "No falta nada", detalle: "1 trabajando" });
  assert.deepEqual(textoPildora({ caso: "nada", corren: [] }, NADIE), { titulo: "No falta nada", detalle: "Nadie está trabajando" });
  assert.deepEqual(textoPildora({ caso: "sin", vieja: false }, { ...NADIE, ultimo: 1 }), { titulo: "Sin conexión con la PC", detalle: "Lo último llegó a las 14:28" });
});

test("lo que pide un líder, en una frase", () => {
  const p = { herramienta: "Bash", detalle: null, plan: null, preguntas: null };
  assert.equal(textoPedido(undefined), null);
  assert.equal(textoPedido({ ...p, preguntas: [{ question: "¿Rojo o azul?" }] }), "¿Rojo o azul?");
  assert.equal(textoPedido({ ...p, preguntas: [{ question: "¿Rojo o azul?" }, { question: "¿Y el fondo?" }] }), "¿Rojo o azul? Y 1 más");
  assert.equal(textoPedido({ ...p, plan: "# Plan" }), "Armó un plan para que lo apruebes");
  assert.equal(textoPedido({ ...p, detalle: "npm run build" }), "Pide permiso para: npm run build");
  assert.equal(textoPedido(p), "Pide permiso para usar Bash");
});

test("la hora: ahora, minutos, horas, ayer y el día", () => {
  const dice = (hace: number) => pintorCelular(AHORA - hace)(AHORA).texto;
  assert.deepEqual([dice(5), dice(6 * MIN), dice(2 * 3600), dice(DIA + 5)], ["ahora", "6 min", "2 h", "ayer"]);
  assert.match(dice(3 * DIA), /^\p{L}+$/u);
});

test("al soltar manda el envión y, sin él, la mitad; pasado el tope se resiste", () => {
  assert.deepEqual([destinoHoja(0.2, 3), destinoHoja(0.9, -3), destinoHoja(0.6, 0.1), destinoHoja(0.4, 0)], [1, 0, 1, 0]);
  assert.equal(conResistencia(0.5), 0.5);
  assert.equal(conResistencia(-1), 0);
  assert.ok(conResistencia(1.2) > 1 && conResistencia(9) < 1.08);
});
