// La lista sin ruido: fallos vencidos (y en el chip igual), quietud bajo el mouse, workers plegados y «Archivados». Datos inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aRiel } from "../src/barra/riel-logica.ts";
import { pendientes, plegarTerminados, type Arbol, type Item, type Rama } from "../src/barra/arbol.ts";
import { resueltosDe } from "../src/barra/atencion-vigente.ts";
import { armarArchivados, buscarArchivados, fallosVencidos, idsALaVista, resumenWorkers, retener, sePliegan } from "../src/barra/lista-logica.ts";
import type { ChatHistorial, Estado, Hilo, Lider } from "../src/datos/contrato.ts";
import type { Transicion } from "../src/barra/fallos-vista.ts";

const T0 = Math.floor(Date.now() / 1000);
const foco: Transicion[] = [{ t: T0 - 86400, enFoco: true }];

const item = (id: string, estado: Estado, p: Partial<Hilo> = {}): Item => ({
  estado,
  h: { id, estado, proyecto: "atlas", inicio: T0 - 1000, duracion_s: 0, tarea: id, rama: "", commits: 0, jefe_id: "L", origen: "jefe", ...p } as Hilo,
});
const lider = { id: "L", proyecto: "atlas", actividad: T0, nombre: "chat", titulo: "", modelo: null } as Lider;
const arbol = (vivas: Item[], viejas: Item[] = []): Arbol => {
  const r: Rama = { clave: "lider:L", tipo: "lider", lider, vivas, viejas };
  return { activas: [], carpetas: [{ proyecto: "atlas", ramas: [r], espera: [], dormidos: [], cuenta: 0 }], cerrados: [], lideres: new Map(), aCargo: new Set(), decididas: new Map() };
};
const rama = (a: Arbol) => a.carpetas[0].ramas[0];
const ids = (l: Item[]) => l.map((i) => i.h.id);

/** La lista como la arma la barra: lo vencido no sube; el chip cuenta con los resueltos de verdad. */
function lista(items: Item[], ahora: number, leidos: Record<string, number> = {}) {
  const resueltos = resueltosDe(items, leidos, ahora);
  const vencidos = fallosVencidos(items, ahora, foco);
  const a = aRiel(plegarTerminados(arbol(items)), new Set([...resueltos, ...vencidos]));
  return { a, chip: pendientes(a, resueltos).fallos.map((d) => d.id) };
}

test("un fallo se ve en la lista 5 minutos; después sale pero sigue en el chip", () => {
  const items = [item("nuevo", "murio", { murio_en: T0 - 60 }), item("viejo", "murio", { murio_en: T0 - 6 * 60 })];
  const { a, chip } = lista(items, T0);
  assert.deepEqual(ids(rama(a).vivas), ["nuevo"]);
  assert.deepEqual(chip.sort(), ["nuevo", "viejo"]);
});

test("un fallo que el usuario ya abrió se va enseguida, también del chip", () => {
  const items = [item("f", "murio", { murio_en: T0 - 30 })];
  const { a, chip } = lista(items, T0, { f: T0 });
  assert.deepEqual(ids(rama(a).vivas), []);
  assert.deepEqual(chip, []);
});

test("con el mouse encima, lo que se iba se queda; al soltar, se va", () => {
  const antes = idsALaVista(arbol([item("a", "trabajando"), item("b", "murio")]));
  const despues = arbol([item("a", "trabajando")], [item("b", "murio")]);
  assert.deepEqual(ids(rama(retener(despues, antes)).vivas).sort(), ["a", "b"]);
  assert.deepEqual(ids(rama(despues).vivas), ["a"]);
});

test("lo que el usuario archivó no vuelve aunque estuviera a la vista", () => {
  const antes = new Set(["a", "b"]);
  assert.deepEqual(ids(rama(retener(arbol([item("a", "trabajando")]), antes)).vivas), ["a"]);
});

test("los workers de un chat se pliegan cuando son más de 2, con lo que hay que mirar en el resumen", () => {
  const dos = [item("a", "trabajando"), item("b", "trabajando")];
  assert.equal(sePliegan(rama(arbol(dos))), false);
  const tres = [...dos, item("c", "murio", { murio_en: T0 })];
  assert.equal(sePliegan(rama(arbol(tres))), true);
  assert.deepEqual(resumenWorkers(tres, T0), { n: 3, corriendo: 2, fallaron: 1, esperan: 0 });
  assert.equal(resumenWorkers(tres, T0, new Set(["c"])).fallaron, 0);
});

const chat = (sid: string, como: "archivado" | "cerrado", cuando: number, proyecto: string | null = "atlas"): ChatHistorial => ({ sid, titulo: `Migración ${sid}`, ms: cuando, modelo: null, cwd: "/x", proyecto, existe: true, ajena: false, como, cuando });
const carpetaDe = (_sid: string, p: string) => p;

test("archivados por carpeta: del historial y del Settle de terminal, sin los que ya están en la barra", () => {
  const m = armarArchivados({
    historial: [chat("uno", "archivado", 1000_000), chat("dos", "archivado", 3000_000), chat("cerrado", "cerrado", 5000_000), chat("enbarra", "archivado", 2000_000)],
    terminales: [
      { id: "term", actividad: 500, nombre: "de terminal", titulo: "", inferido: "atlas" } as Lider,
      { id: "activo", actividad: 9000, nombre: "volvió", titulo: "", inferido: "atlas" } as Lider,
    ],
    settleados: new Map([["term", 2000], ["activo", 2000]]),
    ocultos: new Set(["enbarra"]),
    carpetaDe,
    titulos: { uno: "Puesto a mano" },
  });
  assert.deepEqual(m.get("atlas")?.map((a) => a.sid), ["dos", "term", "uno"]);
  assert.equal(m.get("atlas")?.[2].titulo, "Puesto a mano");
  assert.equal(m.get("atlas")?.[1].chat, null);
});

test("el buscador encuentra los archivados por título o carpeta, sin tildes", () => {
  const m = armarArchivados({ historial: [chat("uno", "archivado", 1), chat("dos", "archivado", 2, "cauce")], terminales: [], settleados: new Map(), ocultos: new Set(), carpetaDe, titulos: {} });
  assert.deepEqual([...buscarArchivados(m, "migracion uno", (p) => p).keys()], ["atlas"]);
  assert.deepEqual([...buscarArchivados(m, "cauce", (p) => p).keys()], ["cauce"]);
  assert.equal(buscarArchivados(m, "nada", (p) => p).size, 0);
});
