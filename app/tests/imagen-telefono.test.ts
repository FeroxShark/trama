// El guardado del teléfono, contra un host de mentira que hace lo que `imagen:leer`: tope, imagen que cambió y permiso negado.
import assert from "node:assert/strict";
import { test } from "node:test";
import { crearImagenesDelTelefono, type Almacen, type Anotada, type Cual, type Guardada } from "../src/datos/imagenes-telefono.ts";

function memoria() {
  const datos = new Map<string, Guardada>();
  const indice = new Map<string, Anotada>();
  const almacen: Almacen = {
    leer: async (k) => datos.get(k),
    poner: async (k, g, a) => void (datos.set(k, g), indice.set(k, a)),
    anotar: async (a) => void indice.set(a.clave, a),
    indice: async () => [...indice.values()],
    borrar: async (ks) => ks.forEach((k) => (datos.delete(k), indice.delete(k))),
  };
  return { almacen, datos };
}

/** Lo que tiene la PC; anota con qué `siMtime` le preguntaron y cuántas veces mandó los bytes. */
function pc(inicial: Record<string, unknown>) {
  const archivos = { ...inicial } as Record<string, { mtime: number; datos: string; soloChat?: true } | { negada: true } | undefined>;
  const preguntas: (number | undefined)[] = [];
  let mandadas = 0;
  const pedir = (ruta: string) => async (siMtime?: number) => {
    preguntas.push(siMtime);
    const a = archivos[ruta];
    if (!a) return { motivo: "falta" };
    if ("negada" in a) return { enPc: true };
    if (siMtime === a.mtime) return { sinCambio: true, mtime: a.mtime };
    mandadas++;
    return { tipo: "image/png", ancho: 10, alto: 5, ...a };
  };
  return { archivos, preguntas, pedir, mandadas: () => mandadas };
}

const cual = (ruta: string, sid = "chat", variante = "384:0"): Cual => ({ maquina: "", ruta, sid, variante });
const datosDe = (r: unknown) => (r as { datos?: string }).datos;

test("la segunda vez pregunta con su fecha y los bytes no viajan", async () => {
  const h = pc({ "/a.png": { mtime: 1, datos: "AAAA" } });
  const t = crearImagenesDelTelefono(memoria().almacen);
  await t.obtener(cual("/a.png"), h.pedir("/a.png"));
  await t.quieto();
  const r = await t.obtener(cual("/a.png"), h.pedir("/a.png"));
  assert.equal(datosDe(r), "AAAA");
  assert.equal((r as Guardada).ancho, 10, "las medidas quedan guardadas");
  assert.deepEqual(h.preguntas, [undefined, 1]);
  assert.equal(h.mandadas(), 1);
});

test("una imagen que cambió en la PC se trae de nuevo y pisa la guardada", async () => {
  const h = pc({ "/a.png": { mtime: 1, datos: "VIEJA" } });
  const m = memoria();
  const t = crearImagenesDelTelefono(m.almacen);
  await t.obtener(cual("/a.png"), h.pedir("/a.png"));
  await t.quieto();
  h.archivos["/a.png"] = { mtime: 2, datos: "NUEVA" };
  assert.equal(datosDe(await t.obtener(cual("/a.png"), h.pedir("/a.png"))), "NUEVA");
  await t.quieto();
  assert.deepEqual([...m.datos.values()].map((g) => [g.mtime, g.datos]), [[2, "NUEVA"]]);
});

test("si la PC niega el permiso no se muestra la guardada, y se borran todas las copias de esa ruta", async () => {
  const h = pc({ "/a.png": { mtime: 1, datos: "AAAA" }, "/b.png": { mtime: 1, datos: "BBBB" } });
  const m = memoria();
  const t = crearImagenesDelTelefono(m.almacen);
  await t.obtener(cual("/a.png"), h.pedir("/a.png"));
  await t.obtener(cual("/a.png", "otro", "0:0"), h.pedir("/a.png"));
  await t.obtener(cual("/b.png"), h.pedir("/b.png"));
  await t.quieto();
  h.archivos["/a.png"] = { negada: true };
  assert.deepEqual(await t.obtener(cual("/a.png"), h.pedir("/a.png")), { enPc: true });
  assert.equal(m.datos.size, 1);
  assert.equal([...m.datos.values()][0]!.datos, "BBBB");
  delete h.archivos["/b.png"];
  assert.deepEqual(await t.obtener(cual("/b.png"), h.pedir("/b.png")), { motivo: "falta" });
  assert.equal(m.datos.size, 0);
});

test("sin red no muestra la guardada ni la borra", async () => {
  const h = pc({ "/a.png": { mtime: 1, datos: "AAAA" } });
  const m = memoria();
  const t = crearImagenesDelTelefono(m.almacen);
  await t.obtener(cual("/a.png"), h.pedir("/a.png"));
  await t.quieto();
  await assert.rejects(t.obtener(cual("/a.png"), () => Promise.reject(new Error("sin red"))), /sin red/);
  assert.equal(m.datos.size, 1);
});

test("con tope: se van las que hace más que no se miran, y una enorme no entra", async () => {
  const h = pc({ "/a": { mtime: 1, datos: "aaaa" }, "/b": { mtime: 1, datos: "bbbb" }, "/c": { mtime: 1, datos: "cccc" }, "/enorme": { mtime: 1, datos: "x".repeat(9) } });
  const m = memoria();
  let reloj = 0;
  const t = crearImagenesDelTelefono(m.almacen, { total: 10, una: 8, ahora: () => ++reloj });
  const ver = async (ruta: string) => (await t.obtener(cual(ruta), h.pedir(ruta)), await t.quieto());
  const hay = () => [...m.datos.values()].map((g) => g.datos).sort();
  await ver("/a");
  await ver("/b");
  await ver("/a"); // la mira: ahora la más vieja es b
  await ver("/c");
  assert.deepEqual(hay(), ["aaaa", "cccc"]);
  await ver("/enorme");
  assert.deepEqual(hay(), ["aaaa", "cccc"]);
  const pocas = crearImagenesDelTelefono(m.almacen, { cuantas: 1, ahora: () => ++reloj });
  await pocas.obtener(cual("/b"), h.pedir("/b"));
  await pocas.quieto();
  assert.deepEqual(hay(), ["bbbb"]);
});

test("nada de Privado ni de lo que el chat deja ver de afuera de la zona", async () => {
  const privada = "/home/ana/.local/share/trama/boveda/x.png";
  const h = pc({ "/fuera.png": { mtime: 1, datos: "AAAA", soloChat: true }, [privada]: { mtime: 1, datos: "BBBB" } });
  const m = memoria();
  const t = crearImagenesDelTelefono(m.almacen);
  await t.obtener(cual("/fuera.png"), h.pedir("/fuera.png"));
  await t.obtener(cual(privada), h.pedir(privada));
  await t.quieto();
  assert.equal(m.datos.size, 0);
});

test("un almacén que falla no rompe el pedido", async () => {
  const roto = () => Promise.reject(new Error("lleno"));
  const t = crearImagenesDelTelefono({ leer: roto, poner: roto, anotar: roto, indice: roto, borrar: roto });
  const h = pc({ "/a.png": { mtime: 1, datos: "AAAA" } });
  assert.equal(datosDe(await t.obtener(cual("/a.png"), h.pedir("/a.png"))), "AAAA");
});
