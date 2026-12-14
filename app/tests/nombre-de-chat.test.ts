// El nombre de un chat: lo puesto a mano no se pisa, y el nombre de código que Claude Code le inventa a la sesión no cuenta.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { almacenTitulos } from "../electron/titulo-estable.ts";

const escribir = (a: string, t: string) => writeFile(a, t);
const PRIMERO = "Arreglá el micrófono cuando entro por Moonlight";

async function carpeta<T>(f: (ruta: string) => Promise<T>) {
  const d = await mkdtemp(path.join(os.tmpdir(), "nombre-chat-"));
  try {
    return await f(path.join(d, "titulos-fijos.json"));
  } finally {
    await rm(d, { recursive: true, force: true });
  }
}

test("cada --resume trae otro nombre derivado («ferox-a7», «ferox-c2»): no cambia el título ni entra como puesto a mano", () =>
  carpeta(async (ruta) => {
    const a = almacenTitulos(ruta, escribir);
    const t = { custom: "trama-3fa9", ai: "Micrófono por Moonlight", primero: PRIMERO };
    assert.equal(await a.titulo("s1", t, "ferox-a7"), "Micrófono por Moonlight");
    assert.equal(await a.titulo("s1", t, "ferox-c2"), "Micrófono por Moonlight");
    await a.vaciar();
  }));

test("un nombre de código ya guardado como manual se descarta; el /rename no", () =>
  carpeta(async (ruta) => {
    await writeFile(ruta, JSON.stringify({ version: 1, fijos: { s2: { titulo: "trama-cc", fase: "manual" }, s3: { titulo: "el del mic", fase: "manual" } } }));
    const a = almacenTitulos(ruta, escribir);
    const t = { custom: "trama-58a0", ai: "Riel nuevo", primero: PRIMERO };
    assert.equal(await a.titulo("s2", t, "servicios-02"), "Riel nuevo");
    assert.equal(await a.titulo("s3", t, "servicios-02"), "el del mic");
    // Un /rename con forma de código es de la persona: está en el transcript.
    assert.equal(await a.titulo("s4", { ...t, custom: "release-02" }, "ferox-a7"), "release-02");
    assert.equal(await a.titulo("s4", { ...t, custom: "release-02" }, "ferox-b1"), "release-02");
    await a.vaciar();
  }));

test("la conversación sigue en otro session_id: el nombre puesto a mano va con ella", () =>
  carpeta(async (ruta) => {
    const a = almacenTitulos(ruta, escribir);
    await a.titulo("viejo", { custom: "el del mic", ai: null, primero: PRIMERO }, "trama-aaaa");
    await a.heredar("viejo", "nuevo");
    await a.vaciar();
    const b = almacenTitulos(ruta, escribir);
    assert.equal(await b.titulo("nuevo", { custom: "trama-bbbb", ai: "Otra cosa", primero: PRIMERO }, "ferox-a7"), "el del mic");
    await b.vaciar();
  }));
