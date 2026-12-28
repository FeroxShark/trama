// La lista en carpetas por proyecto (src/barra/grupos-logica.ts): cada proyecto una vez, qué se ve plegado, qué avisa y qué recorre el teclado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { armarGrupos, filasDeGrupos, firmaGrupos, friasVisibles, ocultoDe } from "../src/barra/grupos-logica.ts";
import type { Caliente, Suelto } from "../src/barra/calientes-logica.ts";
import type { EntradaPlana } from "../src/barra/lista-plana-logica.ts";

const it = (id: string, estado = "listo") => ({ h: { id, inicio: 1, en_cola: false, commits: 0 }, estado }) as never;
const cal = (id: string, proyecto: string, workers: never[] = []) => ({ lider: { id }, proyecto, estado: "corre", vence: null, workers }) as unknown as Caliente;
const fria = (id: string, proyecto: string, mas: object = {}, vivas: never[] = [], viejas: never[] = []) =>
  ({ clave: `lider:${id}`, proyecto, reciente: 1, nombre: id, rama: { clave: `lider:${id}`, tipo: "lider", lider: { id, ...mas }, vivas, viejas } }) as unknown as EntradaPlana;
const base = { calientes: [cal("k", "b"), cal("j", "a"), cal("i", "b")], sueltos: [], frias: [fria("x", "b"), fria("y", "c"), fria("z", "b")], proyectos: ["d", "c", "b", "a"] };
const de = (gs: { proyecto: string }[]) => gs.map((g) => g.proyecto);

test("cada proyecto aparece una sola vez: arriba por su chat más urgente, abajo los demás con algo adentro", () => {
  const { vivos, demas } = armarGrupos(base);
  assert.deepEqual([de(vivos), de(demas)], [["b", "a"], ["c"]]);
  assert.deepEqual(vivos[0].calientes.map((c) => c.lider.id), ["k", "i"]);
  assert.deepEqual(vivos[0].frias.map((e) => e.nombre), ["x", "z"]);
  assert.deepEqual(de(armarGrupos({ ...base, otros: (p) => Number(p === "d") }).demas), ["d", "c"]);
});

test("lo puesto a mano manda en proyectos y en chats, y el home va primero", () => {
  const r = armarGrupos({ ...base, calientes: [...base.calientes, cal("g", "general")], manual: ["a", "b"], lideres: { b: ["z", "x"] } });
  assert.deepEqual(de(r.vivos), ["general", "a", "b"]);
  assert.deepEqual(r.vivos[2].frias.map((e) => e.nombre), ["z", "x"]);
});

test("lo que no avanza sin la persona sube su proyecto arriba del orden a mano; entre ellos y en el resto, manda lo puesto a mano", () => {
  const con = (id: string, proyecto: string, estado: Caliente["estado"]) => ({ ...cal(id, proyecto), estado }) as Caliente;
  const suelto = { item: it("s", "decision"), proyecto: "f", estado: "espera" } as unknown as Suelto;
  const calientes = [con("1", "c", "espera"), con("2", "b", "corto"), con("3", "e", "listo"), con("4", "a", "corre"), con("5", "general", "sigue"), con("6", "d", "tibia")];
  const orden = (manual: string[], mas: object = {}) => de(armarGrupos({ calientes, sueltos: [suelto], frias: [], proyectos: [], manual, ...mas }).vivos);
  assert.deepEqual(orden([]), ["c", "b", "f", "e", "a", "general", "d"], "sin orden a mano, por urgencia");
  assert.deepEqual(orden(["d", "a", "b", "f", "c"]), ["b", "f", "c", "general", "d", "a", "e"], "y el home, primero de los que no urgen");
  assert.deepEqual(orden(["d", "general", "a"], { calientes: [...calientes, con("7", "general", "corto")] }).slice(0, 4), ["general", "c", "b", "f"], "si el home urge, va primero de todos");
  // Una pregunta ya vista, plegada en «Demás proyectos», también sube el suyo.
  const { vivos, demas } = armarGrupos({ calientes, sueltos: [suelto], frias: [fria("x", "p"), fria("y", "q", { pide: true })], proyectos: ["p", "q"], manual: ["p", "q", "d", "a"] });
  assert.deepEqual(de(demas), ["q", "p"]);
  // El teclado y la animación de cambio de puesto salen de los mismos grupos.
  assert.deepEqual(firmaGrupos(vivos, demas, () => false, null).map((e) => e.clave), ["l:1", "l:2", "s:s", "l:5", "l:6", "l:4", "l:3"]);
  assert.deepEqual(filasDeGrupos(vivos, { abierto: () => false, activa: null, calPlegados: new Set(), plegados: () => false }).map((x) => x.h.id), ["s"]);
});

test("plegado se ve sólo lo caliente y el chat abierto; el teclado y la firma siguen lo dibujado", () => {
  const { vivos, demas } = armarGrupos({ ...base, calientes: [cal("k", "b", [it("w1")])], frias: [fria("x", "b", {}, [it("w2")]), fria("z", "b")] });
  assert.deepEqual(friasVisibles(vivos[0], false, null), []);
  assert.deepEqual(friasVisibles(vivos[0], false, "w2").map((e) => e.nombre), ["x"]);
  const filas = (abierto: boolean) => filasDeGrupos([...vivos, ...demas], { abierto: () => abierto, activa: null, calPlegados: new Set(), plegados: () => false }).map((x) => x.h.id);
  assert.deepEqual([filas(false), filas(true)], [["w1"], ["w1", "w2"]]);
  assert.deepEqual(firmaGrupos(vivos, demas, () => true, null).map((e) => `${e.bloque}:${e.clave}`), ["cal:l:k", "cal:l:x", "cal:l:z"]);
});

test("un grupo plegado cuenta lo que murió, lo que espera y lo que está para integrar", () => {
  const o = ocultoDe([fria("x", "b", { caido: "murio" }), fria("y", "b", {}, [it("d", "decision")], [it("r")])], { integrar: new Set(["r"]) });
  assert.deepEqual(o, { murieron: 1, fallaron: 0, esperan: 1, integrar: 1 });
});

test("un grupo plegado avisa la pregunta sin contestar aunque ya se haya visto", () => {
  const esperan = (l: Parameters<typeof fria>[2]) => ocultoDe([fria("x", "b", l)], { integrar: new Set() }).esperan;
  const motivos = (["pide", "pregunta", "corto", "listo"] as const).map((motivo) => esperan({ espera: { motivo, desde: 1 } }));
  assert.deepEqual(motivos, [1, 1, 1, 0], "un encabezado plegado no calla lo que te necesita, y no cuenta lo que terminó");
  assert.deepEqual([esperan({ pide: true }), esperan({ pide: true, ocupado: true }), esperan({ pide: true, caido: "murio" }), esperan({})], [1, 0, 0, 0]);
});
