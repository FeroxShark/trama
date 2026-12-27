import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { almacenTitulos, decidirTitulo } from "../electron/titulo-estable.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const PRIMERO = "Abrir Blender y revisar el modelo del barco que quedó a medias";
const escribir = (a: string, t: string) => writeFile(a, t);
const sinTema = { custom: null, primero: null };

async function carpeta<T>(f: (ruta: string) => Promise<T>) {
  const d = carpetaTemporal("titulos-");
  try {
    return await f(path.join(d, "titulos-fijos.json"));
  } finally {
    await rm(d, { recursive: true, force: true });
  }
}

test("el nombre automático se pone una vez y no cambia, aunque el transcript o el proyecto digan otra cosa", () =>
  carpeta(async (ruta) => {
    const a = almacenTitulos(ruta, escribir);
    assert.equal(await a.titulo("s1", { custom: null, primero: PRIMERO }, "trama-aaaa", "modelo del barco"), "modelo del barco");
    await a.vaciar();
    const b = almacenTitulos(ruta, escribir);
    assert.equal(await b.titulo("s1", { custom: null, primero: PRIMERO }, "trama-aaaa", "otra cosa"), "modelo del barco");
    assert.equal(await b.titulo("s1", sinTema, "trama-aaaa"), "modelo del barco");
  }));

test("mientras ningún mensaje sirve queda el recorte; el primero que sirva lo nombra y ése queda", () =>
  carpeta(async (ruta) => {
    const a = almacenTitulos(ruta, escribir);
    assert.equal(await a.titulo("s2", { custom: null, primero: "Hola" }, "trama-aaaa", null), "Hola");
    assert.equal(await a.titulo("s2", sinTema, "trama-aaaa"), "Hola");
    assert.equal(await a.titulo("s2", { custom: null, primero: "Hola" }, "trama-aaaa", "modelo del barco"), "modelo del barco");
    await a.vaciar();
    const b = almacenTitulos(ruta, escribir);
    assert.equal(await b.titulo("s2", { custom: null, primero: "Hola" }, "trama-aaaa", "más otra"), "modelo del barco");
  }));

test("lo puesto a mano en Claude Code manda sobre lo inferido y no se pierde si deja de verse", () =>
  carpeta(async (ruta) => {
    const a = almacenTitulos(ruta, escribir);
    assert.equal(await a.titulo("s3", { custom: null, primero: PRIMERO }, "trama-aaaa", "Automático"), "Automático");
    // /rename: pisa al automático ya fijado.
    assert.equal(await a.titulo("s3", { custom: "Mi nombre", primero: PRIMERO }, "trama-aaaa"), "Mi nombre");
    // El name de la sesión también cuenta como puesto a mano.
    assert.equal(await a.titulo("s4", { custom: null, primero: PRIMERO }, "maxq-blender"), "maxq-blender");
    await a.vaciar();
    const b = almacenTitulos(ruta, escribir);
    // Reinicio, transcript ilegible / el proceso murió (ya no hay name): sigue el nombre a mano, no el automático.
    assert.equal(await b.titulo("s3", { custom: null, primero: PRIMERO }, "trama-bbbb"), "Mi nombre");
    assert.equal(await b.titulo("s4", sinTema, "trama-bbbb"), "maxq-blender");
    // Un /rename nuevo lo reemplaza.
    assert.equal(await b.titulo("s3", { custom: "Otro nombre", primero: PRIMERO }, "trama-bbbb"), "Otro nombre");
    // Que no quede una escritura en vuelo cuando `carpeta` borra el directorio (ENOTEMPTY en CI).
    await b.vaciar();
  }));

test("decidirTitulo: lo automático nunca pisa lo manual guardado y no escribe de más", () => {
  const manual = { titulo: "Mío", fase: "manual" as const, origen: "claude-code" as const };
  assert.deepEqual(decidirTitulo(manual, { custom: null, primero: PRIMERO }, ""), { titulo: "Mío", fijar: null });
  assert.deepEqual(decidirTitulo({ titulo: "Z", fase: "final", origen: "auto" }, { custom: null, primero: PRIMERO }, ""), { titulo: "Z", fijar: null });
  assert.deepEqual(decidirTitulo(undefined, sinTema, ""), { titulo: "", fijar: null });
});

test("un archivo ilegible no se pisa: se muestra lo calculado pero no se escribe", () =>
  carpeta(async (ruta) => {
    await writeFile(ruta, "{roto");
    const a = almacenTitulos(ruta, escribir);
    assert.equal(await a.titulo("s5", { custom: "Mío", primero: null }, ""), "Mío");
    await a.vaciar();
    assert.equal(await readFile(ruta, "utf8"), "{roto");
  }));

test("el resumen de traspaso o el relevo que arma la app no le pone nombre al chat", () => {
  for (const primero of ["# Traspaso: seguís una conversación que cortó el modelo anterior", "# Historial de esta conversación (rama)"])
    assert.deepEqual(decidirTitulo(undefined, { custom: null, primero }, ""), { titulo: "", fijar: null });
});
