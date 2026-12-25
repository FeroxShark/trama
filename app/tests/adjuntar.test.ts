// Adjuntar desde el celular (src/hilo/adjuntar-logica.ts): qué abre cada opción, cancelar, varias, el portapapeles, la falla y el reintento.
// El recorrido con el dedo, en scripts/prueba-adjuntar.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hayAdjuntando, marcarAdjuntando } from "../src/hilo/hoja-celular-logica.ts";
import { ErrorAdjunto, prepararAdjunto } from "../src/hilo/adjuntos.ts";
import { colaDePreparaciones, colaDeSubidas, conHoja, elegirConSistema, esHeic, imagenesDelPortapapeles, preparando, SELECTORES, type Tarea } from "../src/hilo/adjuntar-logica.ts";

const foto = (nombre: string, tipo = "image/jpeg") => new File(["x"], nombre, { type: tipo });
const vistas = () => {
  const soltadas: string[] = [];
  let n = 0;
  return { soltadas, v: { crear: () => `blob:${++n}`, soltar: (u: string) => void soltadas.push(u) } };
};
const tarea = (listos: string[][], mala: (f: File) => boolean = () => false): Tarea<string> => ({
  preparar: async (f) => {
    if (mala(f)) throw new Error("no se lee");
    return f.name;
  },
  entregar: (l) => listos.push(l),
  explicar: (e) => ({ motivo: (e as Error).message, reintentable: true }),
});

test("cada opción abre su selector, y el de la computadora queda como estaba", () => {
  assert.deepEqual(SELECTORES.fotos, { accept: "image/*", multiple: true });
  assert.deepEqual(SELECTORES.camara, { accept: "image/*", capture: "environment" });
  assert.deepEqual(SELECTORES.archivos, { multiple: true });
  assert.deepEqual(SELECTORES.escritorio, { multiple: true });
});

test("la hoja es sólo del celular: angosto y con el dedo", () => {
  assert.equal(conHoja(true, true), true);
  for (const [angosto, tactil] of [[false, false], [true, false], [false, true]]) assert.equal(conHoja(angosto, tactil), false);
});

test("«Archivos» va directo al explorador: varias, cancelar no es un error y sin esa función va el input", async () => {
  assert.equal(elegirConSistema({}), null);
  let pedido: unknown;
  const varios = await elegirConSistema({ showOpenFilePicker: async (o: unknown) => ((pedido = o), [foto("a.pdf"), foto("b.txt")].map((f) => ({ getFile: async () => f }))) });
  assert.deepEqual(pedido, { multiple: true });
  assert.deepEqual(varios?.map((f) => f.name), ["a.pdf", "b.txt"]);
  const rechaza = (name: string) => ({ showOpenFilePicker: async () => Promise.reject(Object.assign(new Error(name), { name })) });
  assert.deepEqual(await elegirConSistema(rechaza("AbortError")), []);
  await assert.rejects(elegirConSistema(rechaza("SecurityError"))!);
});

test("«Pegar imagen» sólo si el navegador deja leer y hay una imagen", async () => {
  const nav = (state: string, tipos: string[]) => ({
    permissions: { query: async () => ({ state }) },
    clipboard: { read: async () => [{ types: tipos, getType: async (type: string) => new Blob(["x"], { type }) }] },
  });
  assert.deepEqual((await imagenesDelPortapapeles(nav("granted", ["text/html", "image/png"]))).map((f) => [f.name, f.type]), [["pegada.png", "image/png"]]);
  assert.equal((await imagenesDelPortapapeles(nav("prompt", ["image/png"]))).length, 1);
  assert.equal((await imagenesDelPortapapeles(nav("granted", ["text/plain"]))).length, 0);
  assert.equal((await imagenesDelPortapapeles(nav("denied", ["image/png"]))).length, 0);
  // Safari y Firefox: sin el permiso no se lee, así no sale su globo en cada toque.
  let leyo = false;
  assert.equal((await imagenesDelPortapapeles({ permissions: { query: async () => Promise.reject(new TypeError()) }, clipboard: { read: async () => ((leyo = true), []) } })).length, 0);
  assert.equal(leyo, false);
  assert.equal((await imagenesDelPortapapeles({})).length, 0);
});

test("varias: se ven al instante con su miniatura y entran juntas en el orden elegido", async () => {
  const { v, soltadas } = vistas();
  const cola = colaDeSubidas(v);
  const listos: string[][] = [];
  const fin = cola.subir("c", [foto("1.jpg"), foto("2.jpg"), foto("notas.txt", "text/plain")], tarea(listos));
  assert.deepEqual(cola.leer("c").map((x) => [x.nombre, x.vista, x.estado]), [["1.jpg", "blob:1", "preparando"], ["2.jpg", "blob:2", "preparando"], ["notas.txt", null, "preparando"]]);
  assert.equal(preparando(cola.leer("c")), true);
  await fin;
  assert.deepEqual(listos, [["1.jpg", "2.jpg", "notas.txt"]]);
  assert.equal(cola.leer("c").length, 0);
  assert.deepEqual(soltadas, ["blob:1", "blob:2"]);
});

test("una que falla queda con su motivo, las otras entran, y al reintentar entra", async () => {
  const cola = colaDeSubidas(vistas().v);
  const listos: string[][] = [];
  let rota = true;
  await cola.subir("c", [foto("1.jpg"), foto("2.jpg")], tarea(listos, (f) => rota && f.name === "1.jpg"));
  assert.deepEqual(listos, [["2.jpg"]]);
  const [falla] = cola.leer("c");
  assert.deepEqual([falla.nombre, falla.estado, falla.motivo, falla.reintentable], ["1.jpg", "falla", "no se lee", true]);
  // Lo que falló no traba el envío del resto.
  assert.equal(preparando(cola.leer("c")), false);
  rota = false;
  await cola.reintentar("c", falla.id);
  assert.deepEqual(listos, [["2.jpg"], ["1.jpg"]]);
  assert.equal(cola.leer("c").length, 0);
});

test("cancelar (elegir nada) no hace nada, y lo que se saca mientras se prepara no entra", async () => {
  const { v, soltadas } = vistas();
  const cola = colaDeSubidas(v);
  const listos: string[][] = [];
  await cola.subir("c", [], tarea(listos));
  assert.equal(cola.leer("c").length, 0);
  const fin = cola.subir("c", [foto("1.jpg"), foto("2.jpg")], tarea(listos));
  cola.quitar("c", cola.leer("c")[0].id);
  await fin;
  assert.deepEqual(listos, [["2.jpg"]]);
  assert.deepEqual(soltadas.sort(), ["blob:1", "blob:2"]);
  const otra = cola.subir("c", [foto("3.jpg")], tarea(listos));
  cola.vaciar("c");
  await otra;
  assert.equal(listos.length, 1);
});

test("una HEIC que no se puede abrir se dice en el momento: ni se guarda como archivo ni deja miniatura rota", async () => {
  assert.ok(esHeic(foto("IMG_1.HEIC", "")) && esHeic(foto("a.jpg", "image/heif")) && esHeic(foto("b.heif", "application/octet-stream")));
  assert.ok(!esHeic(foto("a.jpg")) && !esHeic(foto("heic.png", "image/png")));
  const antes = globalThis.createImageBitmap;
  // Chrome y Firefox no la decodifican.
  globalThis.createImageBitmap = () => Promise.reject(new Error("InvalidStateError"));
  try {
    for (const f of [foto("IMG_1.heic", "image/heic"), foto("IMG_2.HEIF", "")]) {
      let guardado = 0;
      await assert.rejects(
        prepararAdjunto(f, async () => (guardado++, "/x")),
        (e) => e instanceof ErrorAdjunto && e.heic === f.name,
      );
      assert.equal(guardado, 0);
    }
  } finally {
    globalThis.createImageBitmap = antes;
  }
  const c = colaDeSubidas(vistas().v);
  await c.subir("k", [foto("IMG_1.heic", "image/heic")], tarea([], () => true));
  assert.equal(c.leer("k")[0].vista, null);
});

test("con la hoja del clip puesta nada sube solo; al soltarla vuelve a poder", () => {
  assert.equal(hayAdjuntando(), false);
  const soltar = marcarAdjuntando();
  assert.equal(hayAdjuntando(), true);
  soltar();
  assert.equal(hayAdjuntando(), false);
});

test("computadora: se cuenta lo que se prepara, y deja de contarse con lo listo ya en la caja", async () => {
  const p = colaDePreparaciones();
  const listos: string[][] = [];
  const vistos: [boolean, number][] = [];
  p.escuchar(() => vistos.push([p.preparando("a"), listos.length]));
  let soltar = () => {};
  const lenta: Tarea<string> = { ...tarea(listos), preparar: (f) => new Promise((ok) => (soltar = () => ok(f.name))) };
  const una = p.correr("a", [foto("grande.jpg")], lenta);
  assert.equal(p.preparando("a"), true);
  assert.equal(p.preparando("b"), false, "por caja");
  await p.correr("a", [foto("chica.jpg")], tarea(listos));
  assert.equal(p.preparando("a"), true, "falta la otra tanda");
  soltar();
  await una;
  assert.equal(p.preparando("a"), false);
  assert.deepEqual(listos, [["chica.jpg"], ["grande.jpg"]]);
  assert.deepEqual(vistos.at(-1), [false, 2], "al avisar que terminó, ya se entregó todo");
});

test("computadora: lo que falla queda contado con su motivo, y lo que salió bien de la tanda se entrega", async () => {
  const p = colaDePreparaciones();
  const listos: string[][] = [];
  await p.correr("a", [foto("a.jpg"), foto("rota.jpg")], tarea(listos, (f) => f.name === "rota.jpg"));
  assert.deepEqual(listos, [["a.jpg"]]);
  assert.deepEqual(p.fallas("a"), { n: 1, motivo: "no se lee" });
  assert.equal(p.preparando("a"), false);
});
