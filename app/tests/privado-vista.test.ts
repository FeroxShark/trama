import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { en } from "../src/i18n/en.ts";
import { es } from "../src/i18n/es.ts";
import { aplicar, reconstruir, vaciar } from "../src/privado/hilo.ts";
import type { ItemPrivado } from "../src/privado/tipos.ts";

type Evento = Extract<ItemPrivado, { t: "ev" }>["e"];
const parcial = (texto: string): Evento => ({ tipo: "parcial", texto });
const mensaje = (texto: string, det: Extract<Evento, { tipo: "mensaje" }>["det"] = []): Evento => ({
  tipo: "mensaje", mid: null, texto, herramientas: det.map((d) => d.nombre), modelo: null, det,
});
const fin = (error: string | null): Evento => ({ tipo: "fin", error, ttl: null });
const yo: ItemPrivado = { t: "yo", texto: "Revisá el índice", ts: 1 };
const durante = ({ e, ts }: { e: Evento; ts: number }): ItemPrivado => ({ t: "ev", e, ts });

test("acumula el parcial y lo reemplaza con el mensaje entero", () => {
  const inicial = aplicar(vaciar(), yo);
  const aMedias = [parcial("El ín"), parcial("dice")].reduce(aplicar, inicial);
  assert.equal(aMedias.parcial, "El índice");
  assert.deepEqual(aMedias.lineas, [yo]);
  assert.deepEqual(aplicar(aMedias, mensaje("El índice está listo.")), {
    lineas: [yo, { t: "asistente", texto: "El índice está listo." }], parcial: "",
  });
});

test("asocia el resultado con su herramienta por id", () => {
  const llamadas = mensaje("", [
    { id: "primera", nombre: "Leer", entrada: {} },
    { id: "segunda", nombre: "Leer", entrada: {} },
  ]);
  const antes = aplicar(vaciar(), llamadas);
  const conResultado = aplicar(antes, { tipo: "resultado", id: "primera", texto: "Índice", error: false });
  assert.deepEqual(conResultado.lineas, [
    { t: "herramienta", id: "primera", nombre: "Leer", resultado: { texto: "Índice", error: false } },
    { t: "herramienta", id: "segunda", nombre: "Leer", resultado: null },
  ]);
  assert.equal(aplicar(antes, { tipo: "resultado", id: "otra", texto: "Otro", error: true }), antes);
  assert.deepEqual(antes.lineas[0], { t: "herramienta", id: "primera", nombre: "Leer", resultado: null });
});

test("el fin con error conserva lo escrito y cierra el parcial", () => {
  const estado = [parcial("Alcancé a leer"), fin("Se cortó")].reduce(aplicar, vaciar());
  assert.deepEqual(estado, {
    lineas: [{ t: "asistente", texto: "Alcancé a leer" }, { t: "error", texto: "Se cortó" }], parcial: "",
  });
  assert.deepEqual(aplicar(vaciar(), fin(null)), vaciar());
});

test("el historial reconstruye lo que se vio en vivo y no duplica eventos que se cruzaron con su lectura", () => {
  const eventos = [parcial("Datos"), mensaje("Datos listos"), fin(null)];
  const vivo = eventos.reduce(aplicar, aplicar(vaciar(), yo));
  const items = [yo, ...eventos.map((e, i) => durante({ e, ts: i + 2 }))];
  assert.deepEqual(reconstruir(items, []), vivo);
  assert.deepEqual(reconstruir(items.slice(0, 3), eventos.slice(1)), vivo);
  assert.deepEqual(reconstruir(items.slice(0, 2), eventos), vivo);
});

test("vaciar descarta las líneas y el texto en curso", () => {
  const limpio = vaciar();
  const lleno = aplicar(aplicar(limpio, yo), parcial("Algo más"));
  assert.notDeepEqual(lleno, limpio);
  assert.deepEqual(vaciar(), { lineas: [], parcial: "" });
  assert.notEqual(vaciar().lineas, lleno.lineas);
});

test("Privado tiene las mismas claves y variables en los dos idiomas", () => {
  const claves = (diccionario: object) => Object.keys(diccionario).filter((k) => k.startsWith("privado.")).sort();
  const ingles = claves(en) as (keyof typeof en)[];
  assert.ok(ingles.length > 0);
  assert.deepEqual(claves(es), ingles);
  const variables = (texto: string) => Array.from(texto.matchAll(/\{(\w+)\}/g), (m) => m[1]).sort();
  for (const clave of ingles) {
    assert.ok(en[clave] && es[clave], clave);
    assert.deepEqual(variables(es[clave]), variables(en[clave]), clave);
  }
  for (const codigo of ["frase", "montaje", "red", "gocryptfs", "tiempo", "existe", "abierta", "ocupado",
    "cerrada", "nombre", "modelo", "gpu-ocupada", "arranque", "espera", "slots", "volcado", "lanzar", "falta", "modelo-caido", "generico"]) {
    assert.ok(ingles.some((k) => k === `privado.error.${codigo}`), codigo);
  }
  // Cada texto de error tiene que estar en la lista de la vista; si no, sale «Algo salió mal».
  const fuente = readFileSync(new URL("../src/privado/ChatPrivado.tsx", import.meta.url), "utf8");
  const lista = /const ERRORES = \[([^\]]*)\]/.exec(fuente)?.[1] ?? "";
  for (const clave of ingles.filter((k) => k.startsWith("privado.error.") && k !== "privado.error.generico")) {
    assert.ok(lista.includes(`"${clave.slice("privado.error.".length)}"`), `${clave} falta en ERRORES`);
  }
});

test("los archivos de la vista quedan aislados de los almacenes y canales de chat", () => {
  const dir = new URL("../src/privado/", import.meta.url);
  const prohibido = /localStorage|sessionStorage|indexedDB|volver|fuente|window\.hilos|console\.|document\.title|\bNotification\b/;
  const importPermitido = /^(?:react|lucide-react|\.\.\/i18n\/[^/]+|\.\.\/hilo\/(?:markdown|dictado)\.ts|\.\/[^/]+)$/;
  const archivos = readdirSync(dir);
  assert.ok(archivos.includes("Privado.tsx"));
  for (const nombre of archivos) {
    const texto = readFileSync(new URL(nombre, dir), "utf8");
    assert.doesNotMatch(texto, prohibido, nombre);
    for (const [, ruta] of texto.matchAll(/^import (?!type )[^'"]*["']([^'"]+)["']/gm)) {
      assert.match(ruta, importPermitido, nombre);
    }
  }
});
