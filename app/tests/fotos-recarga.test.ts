// Las fotos sin mandar del celular, y las que están viajando, vuelven tras una recarga o tras cerrar la página, con la misma clave de
// envío (src/datos/sin-mandar.ts, src/volver.ts, src/hilo/envios-borrador.ts).
import { strict as assert } from "node:assert";
import { beforeEach, test } from "node:test";
import { asentar, navegadorRecargable } from "./navegador-recargable.ts";

const nav = navegadorRecargable();

async function abrir() {
  const volver = await import("../src/volver.ts");
  const adjuntos = await import("../src/hilo/adjuntos.ts");
  const borradores = await import("../src/hilo/borradores.ts");
  const envios = await import("../src/hilo/envios-borrador.ts");
  const unico = await import("../src/datos/envio-unico.ts");
  await volver.traerVuelta();
  await asentar();
  return { ...adjuntos, ...borradores, ...envios, ...unico };
}
type Pagina = Awaited<ReturnType<typeof abrir>>;

const K = "lider:a";
const foto = { tipo: "image/jpeg", datos: "A".repeat(100) };
const otra = { tipo: "image/png", datos: "B".repeat(100) };
const sinId = (p: Pagina, clave = K) => p.leerAdjuntos(clave).map(({ id: _, ...a }) => a);

/** Lo mismo que hace `enviar` de Lider.tsx: sale de la caja y viaja. Devuelve el envío y la clave con que salió. */
function mandar(p: Pagina, crudo: string) {
  const imagenes = p.imagenesDe(p.leerAdjuntos(K));
  const e = p.partio(K, { crudo, t: crudo, desde: 0, archivos: [], imagenes });
  p.vaciarAdjuntos(K);
  let clave = "";
  void p.envioUnico("a", { texto: crudo, imagenes }, (c) => ((clave = c), new Promise<void>(() => {})));
  return { e, clave };
}

beforeEach(() => {
  nav.irse(true);
  nav.local.clear();
  nav.idb.vaciar();
  nav.idb.control.cupo = Infinity;
  globalThis.indexedDB = nav.idb.indexedDB as unknown as IDBFactory;
});

test("recargar con una foto viajando devuelve foto y texto, y reenviar usa la misma clave", async () => {
  let p = await abrir();
  p.ponerBorrador(K, { texto: "mirá" });
  p.agregarAdjuntos(K, [foto, otra]);
  const { clave } = mandar(p, "mirá");
  await asentar();
  nav.irse();
  p = await abrir();
  assert.equal(p.leerBorrador(K).texto, "mirá");
  assert.deepEqual(sinId(p), [foto, otra]);
  assert.equal(mandar(p, "mirá").clave, clave, "la misma clave: no se duplica");
});

test("si era sólo una foto, vuelve igual", async () => {
  let p = await abrir();
  p.agregarAdjuntos(K, [foto]);
  const { clave } = mandar(p, "");
  await asentar();
  nav.irse();
  p = await abrir();
  assert.deepEqual(sinId(p), [foto]);
  assert.equal(mandar(p, "").clave, clave);
});

test("cerrar y abrir la página conserva la foto sin mandar; sacada o confirmada, no vuelve", async () => {
  let p = await abrir();
  p.agregarAdjuntos(K, [foto]);
  p.agregarAdjuntos("lider:b", [otra]);
  await asentar();
  nav.irse(true);
  p = await abrir();
  assert.deepEqual(sinId(p), [foto]);
  assert.deepEqual(sinId(p, "lider:b"), [otra], "cada chat lo suyo");
  p.vaciarAdjuntos("lider:b");
  const { e } = mandar(p, "");
  await asentar();
  p.llego(K, e);
  await asentar();
  nav.irse(true);
  p = await abrir();
  assert.deepEqual(sinId(p), []);
  assert.deepEqual(sinId(p, "lider:b"), []);
});

test("si al volver se ve en el chat que había llegado, salen el texto y la foto", async () => {
  let p = await abrir();
  p.ponerBorrador(K, { texto: "mirá" });
  p.agregarAdjuntos(K, [foto]);
  mandar(p, "mirá");
  await asentar();
  nav.irse();
  p = await abrir();
  assert.equal(p.conciliar(K, [{ texto: "mirá", ts: 5 }]).length, 1);
  assert.equal(p.leerBorrador(K).texto, "");
  assert.deepEqual(sinId(p), []);
});

test("sin IndexedDB se avisa, el texto vuelve igual y la recarga sigue trayendo lo que entra", async () => {
  delete (globalThis as { indexedDB?: unknown }).indexedDB;
  let p = await abrir();
  const { fotosSinGuardar } = await import("../src/datos/sin-mandar.ts");
  p.ponerBorrador(K, { texto: "hola" });
  p.agregarAdjuntos(K, [foto]);
  await asentar();
  assert.equal(fotosSinGuardar.cuantas(K), 1);
  nav.irse();
  p = await abrir();
  assert.equal(p.leerBorrador(K).texto, "hola");
  assert.deepEqual(sinId(p), [foto]);
});

test("lo que no entra se dice; lo que entra se guarda igual", async () => {
  nav.idb.control.cupo = 150;
  let p = await abrir();
  const { fotosSinGuardar } = await import("../src/datos/sin-mandar.ts");
  p.agregarAdjuntos(K, [foto, otra]);
  await asentar();
  assert.equal(fotosSinGuardar.cuantas(K), 1);
  p.quitarAdjunto(K, p.leerAdjuntos(K)[1].id);
  await asentar();
  assert.equal(fotosSinGuardar.cuantas(K), 0);
});

test("lo de hace más de una semana se limpia solo", async () => {
  nav.idb.poner("trama-sin-mandar", "fotos", "vieja", { id: "vieja", clave: K, ts: Date.now() - 8 * 24 * 3600_000, peso: 100, imagenes: [foto] });
  const p = await abrir();
  assert.deepEqual(sinId(p), []);
  assert.deepEqual(nav.idb.filas("trama-sin-mandar", "fotos"), []);
});
