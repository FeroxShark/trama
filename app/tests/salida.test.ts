// La bandeja de salida (src/hilo/salida.ts y salida-app.ts): se manda con adjuntos a medio subir y el mensaje sale solo, en orden, una sola
// vez, también tras una recarga; lo que falla se reintenta, se manda sin eso o vuelve a la caja sin pisar lo escrito.
import { strict as assert } from "node:assert";
import { beforeEach, test } from "node:test";
import { asentar, navegadorRecargable } from "./navegador-recargable.ts";

// El motor visto desde la ventana. Cada subida queda abierta hasta que la prueba la resuelve.
type Envio = { sid: string | null; canal: string; x: any };
const motor = {
  subidas: [] as { nombre: string; ok: () => void; mal: (e: Error) => void }[],
  envios: [] as Envio[],
  /** Lo que contesta el próximo envío. */
  alMandar: (): Promise<unknown> => Promise.resolve(null),
  chat: [] as { rol: "user"; texto: string; ts: string }[],
};
const mandar = (canal: string, sid: string | null, x: any) => (motor.envios.push({ sid, canal, x }), motor.alMandar());
Object.assign(globalThis, {
  motorFalso: {
    liderArchivo: (nombre: string) => new Promise<string>((ok, mal) => motor.subidas.push({ nombre, ok: () => ok(`/adj/${nombre}`), mal })),
    liderMandar: (sid: string, x: unknown) => mandar("mandar", sid, x),
    liderNuevo: (x: unknown) => mandar("nuevo", null, x),
    liderEncolar: (sid: string, x: unknown) => mandar("encolar", sid, x),
    liderRebobinar: (sid: string, _u: string, x: unknown) => mandar("rebobinar", sid, x),
    liderConversacion: async () => ({ mensajes: motor.chat }),
  },
});
const nav = navegadorRecargable({
  "datos/fuente": "export const fuente = globalThis.motorFalso;",
  "/vivo": "export const cola = { lista: () => [], estado: () => ({ camino: [] }) }; export const enCurso = () => ({ fines: 0 }); export const enviado = () => {};",
});
const red = { onLine: true };
Object.defineProperty(globalThis, "navigator", { value: red, configurable: true });

async function abrir() {
  const app = await import("../src/hilo/salida-app.ts");
  const salida = await import("../src/hilo/salida.ts");
  const { subidas, tareaDeCaja } = await import("../src/hilo/subidas.ts");
  const adjuntos = await import("../src/hilo/adjuntos.ts");
  const borradores = await import("../src/hilo/borradores.ts");
  const { salidasGuardadas } = await import("../src/datos/sin-mandar.ts");
  await asentar();
  return { ...app, ...salida, ...adjuntos, ...borradores, subidas, tareaDeCaja, salidasGuardadas };
}
type Pagina = Awaited<ReturnType<typeof abrir>>;

const A = "lider:a";
const B = "lider:b";
const datos = (sid: string | null) => ({ sid, modelo: "claude-opus-5-5", effort: "high", extra: {}, app: true, nombre: "x" });
const video = (nombre = "clip.mp4") => new File([nombre], nombre, { type: "video/mp4" });
const foto = { tipo: "image/jpeg", datos: "A".repeat(40) };

/** Lo mismo que la caja: elige archivos, que se empiezan a subir, y toca Enviar. */
async function enviar(p: Pagina, clave: string, texto: string, archivos: File[] = [], listos = false) {
  if (archivos.length) void p.subidas.subir(clave, archivos, p.tareaDeCaja(clave));
  if (listos) p.agregarAdjuntos(clave, [foto]);
  await asentar();
  p.mandarPorSalida({ clave, desde: clave, texto, listos: p.leerAdjuntos(clave), datos: datos(clave.slice(6)) });
  p.vaciarAdjuntos(clave);
  await asentar();
}
const subir = async (nombre = "clip.mp4") => {
  motor.subidas.filter((s) => s.nombre === nombre).at(-1)!.ok();
  await asentar();
};
const textos = () => motor.envios.map((e) => e.x.texto);
const estados = (p: Pagina, clave = A) => p.salida.leer(clave).map((m) => m.estado);

beforeEach(async () => {
  // Lo de la prueba anterior se cancela antes de irse.
  const p = await abrir();
  for (const c of p.salida.claves()) p.salida.soltar(c);
  await asentar();
  nav.irse(true);
  nav.local.clear();
  nav.idb.vaciar();
  nav.idb.control.cupo = Infinity;
  globalThis.indexedDB = nav.idb.indexedDB as unknown as IDBFactory;
  motor.subidas.length = motor.envios.length = motor.chat.length = 0;
  motor.alMandar = () => Promise.resolve(null);
  red.onLine = true;
});

test("sale solo cuando terminó lo suyo, entero y una vez; lo que se escribe después espera su turno", async () => {
  const p = await abrir();
  await enviar(p, A, "mirá", [video()], true);
  await enviar(p, A, "y esto");
  assert.deepEqual(estados(p), ["cargando", "espera"]);
  assert.equal(motor.envios.length, 0, "nunca sin sus adjuntos");
  assert.equal(p.subidas.leer(A).length, 0, "la caja queda libre");
  await subir();
  assert.deepEqual(textos(), [`mirá\n\nAttached file (read it with Read): /adj/clip.mp4`, "y esto"]);
  assert.deepEqual(motor.envios[0]!.x.imagenes, [foto]);
  assert.ok(motor.envios[0]!.x.clave && motor.envios[0]!.x.clave !== motor.envios[1]!.x.clave);
  assert.equal(p.salida.hay(A), false);
});

test("dos chats a la vez no se esperan", async () => {
  const p = await abrir();
  await enviar(p, A, "de a", [video("a.mp4")]);
  await enviar(p, B, "de b", [video("b.mp4")]);
  await subir("b.mp4");
  assert.deepEqual(motor.envios.map((e) => e.sid), ["b"]);
  await subir("a.mp4");
  assert.deepEqual(motor.envios.map((e) => e.sid), ["b", "a"]);
});

test("una subida que falla se dice y con Reintentar sale; un envío rechazado se reintenta con la misma clave", async () => {
  const p = await abrir();
  await enviar(p, A, "mirá", [video()]);
  motor.subidas[0]!.mal(new Error("sin lugar en el disco"));
  await asentar();
  assert.deepEqual(estados(p), ["falla"]);
  assert.match(p.salida.leer(A)[0]!.motivo, /sin lugar/);
  motor.alMandar = () => Promise.reject(new Error("el líder está cerrado"));
  p.salida.reintentar(p.salida.leer(A)[0]!.id);
  await asentar();
  await subir();
  assert.deepEqual(estados(p), ["falla"]);
  motor.alMandar = () => Promise.resolve(null);
  p.salida.reintentar(p.salida.leer(A)[0]!.id);
  await asentar();
  assert.equal(motor.envios.length, 2);
  assert.equal(motor.envios[0]!.x.clave, motor.envios[1]!.x.clave);
  assert.equal(p.salida.hay(A), false);
});

test("«Mandar sin los adjuntos que faltan» sale con lo que ya estaba", async () => {
  const p = await abrir();
  await enviar(p, A, "mirá", [video()], true);
  p.salida.sinEso(p.salida.leer(A)[0]!.id);
  await asentar();
  assert.deepEqual(textos(), ["mirá"]);
  assert.deepEqual(motor.envios[0]!.x.imagenes, [foto]);
});

test("Cancelar devuelve a la caja sin pisar lo que se escribió, y la subida sigue ahí", async () => {
  const p = await abrir();
  await enviar(p, A, "mirá", [video()], true);
  p.ponerBorrador(A, { texto: "otra cosa" });
  assert.equal(p.salida.cancelar(p.salida.leer(A)[0]!.id), true);
  await asentar();
  assert.equal(p.leerBorrador(A).texto, "mirá\n\notra cosa");
  assert.equal(p.subidas.leer(A).length, 1);
  await subir();
  assert.equal(motor.envios.length, 0);
  assert.equal(p.leerAdjuntos(A).length, 2);
});

test("sin conexión espera, y al volver sale solo una vez", async () => {
  const p = await abrir();
  await enviar(p, A, "mirá", [video()]);
  red.onLine = false;
  await subir();
  assert.deepEqual(estados(p), ["conexion"]);
  assert.equal(motor.envios.length, 0);
  red.onLine = true;
  p.salida.despertar();
  await asentar();
  assert.equal(motor.envios.length, 1);
});

test("un envío cortado por la red queda esperando conexión y se repite con la misma clave", async () => {
  const p = await abrir();
  motor.alMandar = () => Promise.reject(new Error("Failed to fetch"));
  await enviar(p, A, "mirá", [], true);
  assert.deepEqual(estados(p), ["conexion"]);
  motor.alMandar = () => Promise.resolve(null);
  p.salida.despertar();
  await asentar();
  assert.equal(motor.envios.length, 2);
  assert.equal(motor.envios[0]!.x.clave, motor.envios[1]!.x.clave);
  assert.equal(p.salida.hay(A), false);
});

test("recargar a mitad de la carga: se retoma, se dice, y sale una sola vez con su clave", async () => {
  let p = await abrir();
  await enviar(p, A, "mirá", [video()], true);
  const id = p.salida.leer(A)[0]!.id;
  nav.irse();
  motor.subidas.length = 0;
  p = await abrir();
  await asentar();
  assert.equal(p.salida.leer(A)[0]?.retomado, true);
  assert.equal(p.subidas.leer(A).length, 0, "no vuelve a la caja");
  assert.equal(p.leerBorrador(A).texto, "");
  await subir();
  assert.deepEqual(textos(), [`mirá\n\nAttached file (read it with Read): /adj/clip.mp4`]);
  assert.equal(motor.envios[0]!.x.clave, id);
  nav.irse();
  p = await abrir();
  assert.equal(p.salida.hay(A), false, "lo que salió no vuelve");
});

test("recargar con el envío sin respuesta y ya en el chat: no se manda otra vez", async () => {
  let p = await abrir();
  motor.alMandar = () => new Promise(() => {});
  // Con el chat a la vista se sabe desde dónde mirar.
  p.atender(A, () => ({ ocupado: false, total: 1, enCola: 0, dichos: () => [{ texto: "antes", ts: 1000 }], alCreado: () => {}, alSalir: () => {}, rebobinar: async () => {} }));
  await enviar(p, A, "mirá", [], true);
  assert.equal(motor.envios.length, 1);
  motor.chat.push({ rol: "user", texto: "mirá", ts: new Date(5000).toISOString() });
  nav.irse();
  p = await abrir();
  await asentar();
  assert.equal(motor.envios.length, 1);
  assert.equal(p.salida.hay(A), false);
});

test("el primer mensaje de un chat nuevo: lo que se escribió después lo sigue", async () => {
  const p = await abrir();
  motor.alMandar = () => Promise.resolve("n");
  void p.subidas.subir("lider-nuevo", [video()], p.tareaDeCaja("lider-nuevo"));
  await asentar();
  p.mandarPorSalida({ clave: "lider-nuevo", desde: "lider-nuevo", texto: "arrancá", listos: [], datos: datos(null) });
  p.mandarPorSalida({ clave: "lider-nuevo", desde: "lider-nuevo", texto: "y después", listos: [], datos: datos(null) });
  await asentar();
  await subir();
  assert.deepEqual(motor.envios.map((e) => [e.canal, e.sid]), [["nuevo", null], ["encolar", "n"]]);
});

test("uno que ya salió se queda en su lugar hasta que aparece en la conversación, y ninguno más", async () => {
  const { enPuente } = await import("../src/hilo/salida.ts");
  const m = { id: "a", clave: "lider:1", estado: "mandando", intento: { t: "hola", desde: 10 } } as any;
  assert.equal(enPuente(m, "lider:1", [], [], []), true, "salió y todavía no entró");
  assert.equal(enPuente(m, "lider:1", [m], [], [{ texto: "hola", ts: 5 }]), true, "está en la cola: el de antes no es éste");
  assert.equal(enPuente(m, "lider:1", [], [], [{ texto: "hola", ts: 11 }]), false, "ya entró");
  assert.equal(enPuente(m, "lider:1", [m], [m], []), false, "sigue dibujado");
  assert.equal(enPuente(m, "lider:1", [{ ...m, estado: "falla" }], [], []), false, "falló: se dibuja como falla");
  assert.equal(enPuente(m, "lider:2", [], [], []), false, "es de otro chat");
  assert.equal(enPuente({ ...m, intento: { t: "hola", desde: null } }, "lider:1", [], [], []), false, "no se sabría cuál es");
});
