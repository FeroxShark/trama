// Un archivo compartido (o elegido con el clip) que la recarga agarra a medio subir no se pierde: queda la copia hasta que sube, y al
// volver se ofrece «Reintentar» (src/compartir/entregar.ts, src/hilo/subidas.ts).
import { strict as assert } from "node:assert";
import { beforeEach, test } from "node:test";
import { asentar, navegadorRecargable } from "./navegador-recargable.ts";

// El motor: por defecto la subida no termina nunca.
const motor = { subir: (): Promise<string> => new Promise<string>(() => {}) };
Object.assign(globalThis, { motorFalso: motor });
const nav = navegadorRecargable({ "datos/fuente": "export const fuente = { liderArchivo: () => globalThis.motorFalso.subir() };" });

async function abrir() {
  const { entregar } = await import("../src/compartir/entregar.ts");
  const { subidas, restaurarSubidas } = await import("../src/hilo/subidas.ts");
  const { leerAdjuntos } = await import("../src/hilo/adjuntos.ts");
  await restaurarSubidas();
  await asentar();
  return { entregar, subidas, leerAdjuntos };
}

const K = "lider:a";
const compartido = () => ({ id: "c1", cuando: Date.now(), titulo: "", texto: "", url: "", rechazados: [], cortado: false, archivos: [{ nombre: "plano.pdf", tipo: "application/pdf", datos: new Blob(["pdf"]) }] });
const guardados = () => nav.idb.filas("trama-compartido", "pendiente");

beforeEach(() => {
  nav.irse(true);
  nav.idb.vaciar();
  nav.idb.control.cupo = Infinity;
  globalThis.indexedDB = nav.idb.indexedDB as unknown as IDBFactory;
  motor.subir = () => new Promise<string>(() => {});
});

test("compartido a medio subir: tras recargar vuelve con «Reintentar», y al subir no queda copia", async () => {
  const c = compartido();
  nav.idb.poner("trama-compartido", "pendiente", c.id, c);
  let p = await abrir();
  void p.entregar(c, K);
  await asentar();
  nav.irse();
  p = await abrir();
  const [f, ...resto] = p.subidas.leer(K);
  assert.equal(resto.length, 0);
  assert.equal(f?.nombre, "plano.pdf");
  assert.equal(f.estado, "falla");
  assert.equal(f.reintentable, true);
  assert.equal(guardados().length, 0, "la hoja de compartir no vuelve a preguntar");
  motor.subir = async () => "/tmp/plano.pdf";
  await p.subidas.reintentar(K, f.id);
  await asentar();
  assert.deepEqual(p.leerAdjuntos(K).map(({ id: _, ...a }) => a), [{ nombre: "plano.pdf", ruta: "/tmp/plano.pdf" }]);
  nav.irse();
  p = await abrir();
  assert.deepEqual(p.subidas.leer(K), []);
});

test("si no se pudo guardar la copia propia, la compartida se borra recién cuando terminó de subir", async () => {
  nav.idb.control.cupo = 0;
  const c = compartido();
  nav.idb.poner("trama-compartido", "pendiente", c.id, c);
  const p = await abrir();
  let terminar = (_: string) => {};
  motor.subir = () => new Promise<string>((ok) => (terminar = ok));
  const hecho = p.entregar(c, K);
  await asentar();
  assert.equal(guardados().length, 1, "a medio subir, la copia sigue");
  assert.equal(p.subidas.leer(K)[0].sinCopia, true, "y se puede decir");
  terminar("/tmp/plano.pdf");
  await hecho;
  await asentar();
  assert.equal(guardados().length, 0);
});

test("sacado con la equis, no vuelve", async () => {
  const c = compartido();
  let p = await abrir();
  void p.entregar(c, K);
  await asentar();
  p.subidas.quitar(K, p.subidas.leer(K)[0].id);
  await asentar();
  nav.irse();
  p = await abrir();
  assert.deepEqual(p.subidas.leer(K), []);
});
