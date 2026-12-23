// Buscar en la lista de chats (src/barra/buscador.ts): la letra no espera al filtro, y lo que queda en la lista es lo mismo que filtrando
// en cada tecla y dibujando todo de una.
import assert from "node:assert/strict";
import { test } from "node:test";
import { crearBuscador, ESPERA_FILTRO_MS, repartirTope, TANDA } from "../src/barra/buscador.ts";
import { armarArbol, filasVisibles, plegarTerminados } from "../src/barra/arbol.ts";
import type { Hilo, Lider } from "../src/datos/contrato.ts";

/** Un reloj a mano: `correr()` deja pasar la espera. */
function conReloj() {
  let f: (() => void) | null = null;
  const pedidos: number[] = [];
  const filtros: [string, boolean][] = [];
  const b = crearBuscador((q, ya) => void filtros.push([q, ya]), { poner: (g, ms) => (pedidos.push(ms), (f = g)), sacar: () => (f = null) });
  return { b, filtros, pedidos, correr: () => { const g = f; f = null; g?.(); } };
}

const ahora = 1_800_000_000;
const lideres = Array.from({ length: 70 }, (_, i) => ({ id: `l${i}`, nombre: i % 3 ? `chat-largo-${i}` : `Tarea ñandú ${i}`, titulo: "", proyecto: `proy${i % 7}`, actividad: ahora - i * 60, ocupado: false, vivo: true, modelo: "" })) as unknown as Lider[];
const hilos = Array.from({ length: 200 }, (_, i) => ({ id: `h${i}`, proyecto: `proy${i % 7}`, tarea: i % 4 ? `arreglar chat ${i}` : `tarea ${i}`, estado: i % 9 ? "sin-integrar" : "trabajando", inicio: ahora - i * 500, listo_en: ahora - i * 400, jefe: `chat-${i % 70}`, jefe_id: i % 5 ? `l${i % 70}` : null, rama: "" })) as unknown as Hilo[];
const arbol = (busqueda: string) => plegarTerminados(armarArbol(hilos, { optimista: new Map(), lideres, busqueda, sinActivas: true, ahora } as unknown as Parameters<typeof armarArbol>[1]));
const filas = (q: string) => {
  const a = arbol(q);
  return { chats: a.carpetas.map((c) => [c.proyecto, ...c.ramas.map((r) => r.clave)]), workers: filasVisibles(a, () => true, false).map((x) => x.h.id) };
};

test("cada letra se ve al toque y el filtro corre una vez, con todo lo escrito", () => {
  const { b, filtros, pedidos, correr } = conReloj();
  const vistos: string[] = [];
  b.suscribir(() => vistos.push(b.leer()));
  for (const q of ["c", "ch", "cha", "chat"]) b.escribir(q);
  assert.deepEqual(vistos, ["c", "ch", "cha", "chat"]);
  assert.deepEqual(filtros, [], "ninguna letra esperó al filtro");
  correr();
  assert.deepEqual(filtros, [["chat", false]]);
  assert.ok(pedidos.every((ms) => ms === ESPERA_FILTRO_MS));
});

test("quedan las mismas filas que filtrando en cada tecla", () => {
  for (const palabra of ["chat", "larg", "tarea", "NANDU", "proy3", "zzz", ""]) {
    const { b, filtros, correr } = conReloj();
    let antes = filas("");
    for (let i = 1; i <= palabra.length; i++) {
      b.escribir(palabra.slice(0, i));
      antes = filas(palabra.slice(0, i));
    }
    correr();
    assert.deepEqual(filas(filtros.at(-1)?.[0] ?? ""), antes, palabra);
  }
  assert.ok(filas("chat").workers.length > 50 && filas("zzz").workers.length === 0, "los datos de la prueba coinciden de verdad");
});

test("una flecha o Enter recién escrito miran la lista ya filtrada; Esc borra texto y filtro juntos", () => {
  const { b, filtros, correr } = conReloj();
  b.escribir("tar");
  b.alDia();
  assert.deepEqual(filtros, [["tar", true]]);
  b.alDia();
  correr();
  assert.equal(filtros.length, 1, "no filtra dos veces lo mismo");
  b.escribir("tare");
  b.fijar("");
  correr();
  assert.equal(b.leer(), "");
  assert.deepEqual(filtros.at(-1), ["", true]);
});

test("las tandas dibujan un principio de la lista, sólo crecen y terminan con todo", () => {
  const ramas = [30, 0, 5, 40, 2, 14];
  const van = (tope: number) => repartirTope(ramas, tope).map((n, i) => Math.min(n, Math.max(1, ramas[i])));
  assert.deepEqual(repartirTope(ramas, TANDA), [TANDA, 0, 0, 0, 0, 0]);
  let antes = van(TANDA);
  for (let tope = TANDA; tope < 200; tope += TANDA) {
    const x = van(tope);
    assert.ok(x.every((n, i) => n >= antes[i]));
    const corte = x.findIndex((n, i) => n < Math.max(1, ramas[i]));
    if (corte >= 0) assert.ok(x.slice(corte + 1).every((n) => n === 0), "sin huecos en el medio");
    antes = x;
  }
  assert.ok(repartirTope(ramas, 200).every((n) => n === Infinity));
  assert.ok(repartirTope(ramas, Infinity).every((n) => n === Infinity));
});
