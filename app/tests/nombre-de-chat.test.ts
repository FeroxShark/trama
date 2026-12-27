// El nombre de un chat: lo puesto a mano no se pisa, y el nombre de código que Claude Code le inventa a la sesión no cuenta.
import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { nombrePuesto } from "../electron/tema.ts";
import { almacenTitulos, tituloDeHistorial } from "../electron/titulo-estable.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const escribir = (a: string, t: string) => writeFile(a, t);
const PRIMERO = "Arreglá el micrófono cuando entro por Moonlight";

async function carpeta<T>(f: (ruta: string) => Promise<T>) {
  const d = carpetaTemporal("nombre-chat-");
  try {
    return await f(path.join(d, "titulos-fijos.json"));
  } finally {
    await rm(d, { recursive: true, force: true });
  }
}

test("cada --resume trae otro nombre derivado («casa-a7», «casa-c2»): no cambia el título ni entra como puesto a mano", () =>
  carpeta(async (ruta) => {
    const a = almacenTitulos(ruta, escribir);
    const t = { custom: "trama-3fa9", primero: PRIMERO };
    assert.equal(await a.titulo("s1", t, nombrePuesto("casa-a7", "derived"), "mic por Moonlight"), "mic por Moonlight");
    assert.equal(await a.titulo("s1", t, nombrePuesto("casa-c2", "auto")), "mic por Moonlight");
    await a.vaciar();
  }));

test("de quién es el nombre de una sesión lo dice nameSource; sin él (Claude Code viejo), la forma", () => {
  assert.equal(nombrePuesto("release-02", "user"), "release-02");
  assert.equal(nombrePuesto("el del mic", "derived"), "");
  assert.equal(nombrePuesto("casa-a7", undefined), "");
  assert.equal(nombrePuesto("maxq-blender", undefined), "maxq-blender");
});

test("un nombre de código guardado como manual antes de anotar el origen se descarta", () =>
  carpeta(async (ruta) => {
    await writeFile(ruta, JSON.stringify({ version: 1, fijos: { s2: { titulo: "trama-cc", fase: "manual" }, s3: { titulo: "el del mic", fase: "manual" } } }));
    const a = almacenTitulos(ruta, escribir);
    const t = { custom: "trama-58a0", primero: PRIMERO };
    assert.equal(await a.titulo("s2", t, "", "riel nuevo"), "riel nuevo");
    assert.equal(await a.titulo("s3", t, ""), "el del mic");
    await a.vaciar();
  }));

test("un nombre puesto a mano con forma de código no se pierde cuando el transcript pasa a traer el interno, ni reescribe en cada lectura", () =>
  carpeta(async (ruta) => {
    let escrituras = 0;
    const contar = (r: string, x: string) => (escrituras++, escribir(r, x));
    const a = almacenTitulos(ruta, contar);
    assert.equal(await a.titulo("s4", { custom: "trama-cc", primero: PRIMERO }, ""), "trama-cc");
    await a.vaciar();
    const hechas = escrituras;
    const b = almacenTitulos(ruta, contar);
    // Se ramificó: el transcript trae ahora el interno.
    assert.equal(await b.titulo("s4", { custom: "trama-58a0", primero: PRIMERO }, "", "mic por Moonlight"), "trama-cc");
    assert.equal(await b.titulo("s4", { custom: "trama-58a0", primero: PRIMERO }, "", "mic por Moonlight"), "trama-cc");
    await b.vaciar();
    assert.equal(escrituras, hechas);
    assert.equal(JSON.parse(await readFile(ruta, "utf8")).fijos.s4.origen, "claude-code");
  }));

test("historial: el nombre que mostró la barra vale, salvo que después le hayan hecho un /rename", () => {
  const visto = () => "el de antes";
  assert.equal(tituloDeHistorial({ sid: "a", titulo: "primer mensaje" }, visto), "el de antes");
  assert.equal(tituloDeHistorial({ sid: "a", titulo: "renombrado", puesto: true }, visto), "renombrado");
});

test("la conversación sigue en otro session_id: el nombre puesto a mano va con ella", () =>
  carpeta(async (ruta) => {
    const a = almacenTitulos(ruta, escribir);
    await a.titulo("viejo", { custom: "el del mic", primero: PRIMERO }, "trama-aaaa");
    await a.heredar("viejo", "nuevo");
    await a.vaciar();
    const b = almacenTitulos(ruta, escribir);
    assert.equal(await b.titulo("nuevo", { custom: "trama-bbbb", primero: PRIMERO }, nombrePuesto("casa-a7", "derived"), "otra cosa"), "el del mic");
    await b.vaciar();
  }));
