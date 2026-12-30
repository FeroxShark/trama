// Qué muestra la cajita en vivo de cada worker en Flow (src/hilo/flujo/cajita-logica.ts), desde el paso que manda el motor.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PasoVivo } from "../electron/worker-vivo-tipos.ts";
import { cajitaDe, MINIMO_IMAGEN_MS, renglonesALaVista, ventanaDeRenglones, type Cajita } from "../src/hilo/flujo/cajita-logica.ts";
import { escenaDeWorker } from "../src/hilo/trabajando.ts";
import type { Trabajando } from "../src/hilo/trabajando-tipos.ts";

const escena = (paso: PasoVivo | null): Trabajando => ({ ...escenaDeWorker(paso), desde: 0, workers: [], resumen: null });
const lee = (id: string, texto: string | null, ruta = "/obra/a.ts", error = false): PasoVivo => ({ id, nombre: "Read", detalle: ruta, entrada: { file_path: ruta }, resultado: texto === null ? null : { texto, error }, evento: null });
const escribe = (id: string, viejo: string[], nuevo: string[]): PasoVivo => ({ id, nombre: "Edit", detalle: "/obra/a.ts", entrada: { file_path: "/obra/a.ts" }, resultado: { texto: "", error: false }, evento: { tipo: "escribe", id, herramienta: "Edit", archivo: "/obra/a.ts", viejo, nuevo, entero: true } });
const corre = (id: string, lineas: string[] | null): PasoVivo => ({ id, nombre: "Bash", detalle: "npm test", entrada: { command: "npm test" }, resultado: lineas ? { texto: "", error: false } : null, evento: lineas ? { tipo: "salida", id, lineas, error: false } : null });
const textos = (c: Cajita) => c.renglones.map((r) => r.texto);

test("escribir, leer, correr y mirar dan contenido", () => {
  const e = cajitaDe(null, escena(escribe("1", ["a", "b"], ["a", "c"])), 0);
  assert.equal(e.tipo, "codigo");
  assert.equal(e.titulo, "a.ts");
  assert.equal(e.renglones[e.punta!]!.texto, "c");
  const l = cajitaDe(null, escena(lee("2", "uno\ndos")), 0);
  assert.deepEqual([l.tipo, textos(l), l.punta], ["codigo", ["uno", "dos"], null]);
  const c = cajitaDe(null, escena(corre("3", ["12 pasan"])), 0);
  assert.deepEqual([c.tipo, textos(c)], ["consola", ["12 pasan"]]);
  const i = cajitaDe(null, escena(lee("4", null, "/obra/foto.png")), 0);
  assert.deepEqual([i.tipo, i.imagen, i.titulo, i.calma], ["imagen", "/obra/foto.png", "foto.png", false]);
});

test("lo leído va sin el número de adelante, salvo que sea del archivo", () => {
  assert.deepEqual(textos(cajitaDe(null, escena(lee("1", "9\tuno\n10\t  dos\n11\t")), 0)), ["uno", "  dos", ""]);
  assert.deepEqual(textos(cajitaDe(null, escena(lee("2", "nombre\n10\tdos")), 0)), ["nombre", "10\tdos"]);
});

test("al pensar, o con un paso que todavía no trae nada, queda lo anterior en calma", () => {
  const antes = cajitaDe(null, escena(lee("1", "uno")), 0);
  for (const siguiente of [null, corre("2", null), lee("3", null)]) {
    const c = cajitaDe(antes, escena(siguiente), 9000);
    assert.deepEqual(c, { ...antes, calma: true });
    assert.equal(cajitaDe(c, escena(siguiente), 10_000), c, "la misma, para no redibujar");
  }
  assert.deepEqual(cajitaDe(antes, null, 9000), { ...antes, calma: true });
  const sigue = cajitaDe({ ...antes, calma: true }, escena(corre("2", ["listo"])), 9000);
  assert.deepEqual([sigue.tipo, sigue.calma], ["consola", false]);
});

test("el que nunca mostró nada da «nada»", () => {
  for (const e of [null, escena(null), escena(corre("1", null))]) assert.equal(cajitaDe(null, e, 0).tipo, "nada");
  assert.equal(cajitaDe(cajitaDe(null, null, 0), escena(null), 1).tipo, "nada");
});

test("una imagen se queda al menos 2,5 s desde que apareció", () => {
  const foto = cajitaDe(null, escena(lee("1", null, "/obra/foto.png")), 1000);
  const vista = cajitaDe(foto, escena(lee("1", "", "/obra/foto.png")), 2000);
  assert.equal(vista.desde, 1000, "que siga el mismo paso no reinicia la cuenta");
  const nuevo = escena(lee("2", "uno"));
  const sostenida = cajitaDe(vista, nuevo, 1000 + MINIMO_IMAGEN_MS - 1);
  assert.deepEqual([sostenida.tipo, sostenida.calma], ["imagen", true]);
  assert.equal(cajitaDe(sostenida, nuevo, 1000 + MINIMO_IMAGEN_MS).tipo, "codigo");
});

test("una imagen que no se pudo leer no se muestra", () => {
  assert.equal(cajitaDe(null, escena(lee("1", "", "/obra/no-esta.png", true)), 0).tipo, "nada");
});

test("a la vista: la punta siempre adentro y, en consola, los últimos", () => {
  const renglones = Array.from({ length: 30 }, (_, i) => ({ k: "igual" as const, texto: String(i) }));
  const base = cajitaDe(null, escena(lee("1", "x")), 0);
  for (let punta = 0; punta < 30; punta++)
    for (const cuantos of [1, 4, 30, 50]) {
      const v = ventanaDeRenglones({ ...base, renglones, punta }, cuantos);
      assert.equal(v.renglones.length, Math.min(30, cuantos));
      assert.equal(v.renglones[v.punta!]!.texto, String(punta));
    }
  assert.deepEqual(renglonesALaVista({ ...base, tipo: "consola", renglones }, 2).map((r) => r.texto), ["28", "29"]);
  assert.deepEqual(renglonesALaVista({ ...base, renglones, punta: null }, 2).map((r) => r.texto), ["0", "1"]);
  assert.deepEqual(renglonesALaVista({ ...base, renglones }, 0), []);
});
