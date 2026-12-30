// Los chats fijados arriba (`anclados`, nombres.json): se guardan, se sueltan, pasan al chat que sigue con otro id, se separan de la
// lista sin repetirse y «Limpiar» no los ofrece.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { almacenNombres, type CambioNombres } from "../electron/nombres.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { estadoFijado, separarAnclados } from "../src/barra/anclados-logica.ts";
import { armarArbol } from "../src/barra/arbol.ts";
import { limpiable } from "../src/barra/limpiar-logica.ts";
import { aRiel } from "../src/barra/riel-logica.ts";
import type { Lider } from "../src/datos/contrato.ts";

const tmp = () => path.join(carpetaTemporal("hilos-anclados-"), "nombres.json");
const releer = async (f: string) => (await almacenNombres(f, writeFile).leer()).anclados;

test("anclados: se fijan en orden, sin repetir, se releen del disco, se sueltan y avisan", async () => {
  const f = tmp();
  const a = almacenNombres(f, writeFile);
  const avisos: CambioNombres[] = [];
  a.alCambiar((c) => avisos.push({ ...c, anclados: [...c.anclados] }));
  await a.anclar("b", true);
  await a.anclar("a", true);
  await a.anclar("b", true);
  assert.deepEqual(await releer(f), ["b", "a"]);
  assert.deepEqual(avisos.map((c) => c.anclados), [["b"], ["b", "a"]]);
  await a.anclar("b", false);
  await a.anclar("nadie", false);
  await a.anclar("", true);
  await a.anclar("c", "si");
  assert.deepEqual(await releer(f), ["a"]);
  assert.equal(avisos.length, 3);
});

test("anclados: el chat que sigue con otro id ocupa el mismo lugar", async () => {
  const f = tmp();
  const a = almacenNombres(f, writeFile);
  for (const sid of ["a", "b", "c"]) await a.anclar(sid, true);
  await a.relevarAnclado("b", "b2");
  assert.deepEqual(await releer(f), ["a", "b2", "c"]);
  // Uno sin fijar no fija al que sigue; si el que sigue ya estaba, no se repite.
  await a.relevarAnclado("x", "x2");
  await a.relevarAnclado("a", "c");
  assert.deepEqual(await releer(f), ["c", "b2"]);
});

test("anclados: un archivo viejo sin el campo se lee bien, y con basura queda lo que sirve", async () => {
  const f = tmp();
  writeFileSync(f, JSON.stringify({ version: 1, titulos: { x: "y" }, proyectos: {}, ocultos: ["atlas"] }));
  const viejo = await almacenNombres(f, writeFile).leer();
  assert.deepEqual([viejo.anclados, viejo.titulos, viejo.ocultos], [[], { x: "y" }, ["atlas"]]);
  writeFileSync(f, JSON.stringify({ version: 1, anclados: ["a", 3, "", null, { b: 1 }, "a", "c"] }));
  assert.deepEqual(await releer(f), ["a", "c"]);
  writeFileSync(f, JSON.stringify({ version: 1, anclados: "a" }));
  assert.deepEqual(await releer(f), []);
});

const AHORA = 2_000_000_000;
const L = (id: string, p: Partial<Lider> = {}): Lider => ({
  id,
  nombre: `chat-${id}`,
  proyecto: "atlas",
  titulo: "Opus 5.5",
  actividad: AHORA - 60,
  creado: AHORA - 5 * 3600,
  cache_ttl_s: 3600,
  cache_vence: null,
  origen: "app",
  pid: 1,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: null,
  ...p,
});

test("separarAnclados: los fijados en su orden y el resto sin ellos; uno frío entra y uno archivado no se muestra", () => {
  const lideres = [L("a"), L("frio", { actividad: AHORA - 30 * 86400, proyecto: "brisa" }), L("archivado"), L("suelto")];
  const arbol = aRiel(armarArbol([], { lideres, settleados: new Map([["archivado", AHORA]]), mover: new Map([["a", "atlas"], ["frio", "brisa"]]), ahora: AHORA }));
  const ids = (a: typeof arbol) => a.carpetas.flatMap((c) => [...c.ramas, ...c.espera, ...c.dormidos].map((r) => r.lider!.id)).sort();
  assert.deepEqual(ids(arbol), ["a", "frio", "suelto"]);

  const anclados = ["frio", "archivado", "sin-cargar", "a"];
  const r = separarAnclados(arbol, anclados);
  assert.deepEqual(r.anclados.map((x) => [x.lider.id, x.proyecto, x.rama.lider!.id]), [["frio", "brisa", "frio"], ["a", "atlas", "a"]]);
  assert.deepEqual(ids(r.resto), ["suelto"]);
  // La lista de fijados no se toca: lo que no está todavía sigue fijado.
  assert.deepEqual(anclados, ["frio", "archivado", "sin-cargar", "a"]);
  assert.equal(separarAnclados(arbol, []).resto, arbol);
  assert.equal(separarAnclados(arbol, ["sin-cargar"]).resto, arbol);
});

test("limpiar: un fijado viejo no se ofrece", () => {
  const e = { lider: L("a", { actividad: AHORA - 30 * 86400 }), proyecto: "atlas", conWorkers: false };
  const o = { dias: 3, ahora: AHORA, conCola: new Set<string>() };
  assert.equal(limpiable(e, o), true);
  assert.equal(limpiable(e, { ...o, anclados: new Set(["a"]) }), false);
});

test("estadoFijado: el renglón dice lo del chat y lo de sus workers, que arriba no se listan", () => {
  const rama = (l: Lider, estados: string[] = []) =>
    ({ tipo: "lider", clave: `lider:${l.id}`, lider: l, vivas: estados.map((estado, i) => ({ estado, h: { id: `w${i}`, jefe_id: l.id, en_cola: false, inicio: AHORA, fin: null } })), viejas: [] }) as unknown as Parameters<typeof estadoFijado>[0];
  const listo = { espera: { motivo: "listo" as const, desde: (AHORA - 60) * 1000 } };
  assert.equal(estadoFijado(rama(L("quieto", { actividad: AHORA - 3 * 86400 }))), null);
  assert.equal(estadoFijado(rama(L("pide", { pide: true }))), "espera");
  assert.equal(estadoFijado(rama(L("listo", listo))), "listo");
  assert.equal(estadoFijado(rama(L("corre", listo), ["trabajando"])), "corre");
  assert.equal(estadoFijado(rama(L("decide"), ["trabajando", "decision"])), "espera");
  assert.equal(estadoFijado(rama(L("decide"), ["decision"]), new Set(["w0"])), null);
  assert.equal(estadoFijado(rama(L("caido", { caido: "murio", pide: true }), ["trabajando"])), null);
});
