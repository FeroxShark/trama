// Un video de más de ARCHIVO_MAX que se adjunta: se achica (con un achicador de mentira) y recién después se sube. El recorrido entero
// por la caja y la bandeja de salida: avance, uno a la vez, cortar, pausa al cancelar, cada motivo en palabras y las copias.
import { strict as assert } from "node:assert";
import { beforeEach, test } from "node:test";
import { ARCHIVO_MAX } from "../electron/imagenes.ts";
import { asentar, navegadorRecargable } from "./navegador-recargable.ts";

const MB = 1024 * 1024;
const motor = {
  subidas: [] as { nombre: string; bytes: number; ok: () => void; control: any }[],
  envios: [] as any[],
};
const mandar = (x: unknown) => (motor.envios.push(x), Promise.resolve(null));
type Pedido = { nombre: string; senal: AbortSignal; avance: (parte: number) => void; ok: (mb?: number) => void; mal: (motivo: string) => void };
const achicados: Pedido[] = [];
const achicador = (f: File, o: any) =>
  new Promise<File>((ok, mal) => {
    achicados.push({
      nombre: f.name,
      senal: o.senal,
      avance: (parte) => o.avance({ hecho: parte, total: 1 }),
      ok: (mb = 18) => ok(new File([new Uint8Array(mb * MB)], f.name.replace(/\.\w+$/, ".mp4"), { type: "video/mp4" })),
      mal: (motivo) => mal(Object.assign(new Error(motivo), { name: "ErrorVideo", motivo })),
    });
    o.senal.addEventListener("abort", () => mal(Object.assign(new Error("cortado"), { name: "ErrorVideo", motivo: "cortado" })));
  });
const g = globalThis as any;
Object.assign(g, {
  motorFalso: {
    liderArchivo: (nombre: string, datos: Uint8Array, _m: unknown, control: unknown) => new Promise<string>((ok) => motor.subidas.push({ nombre, bytes: datos.byteLength, control, ok: () => ok(`/adj/${nombre}`) })),
    liderMandar: (_sid: string, x: unknown) => mandar(x),
    liderNuevo: mandar,
    liderEncolar: (_sid: string, x: unknown) => mandar(x),
    liderRebobinar: (_sid: string, _u: string, x: unknown) => mandar(x),
    liderConversacion: async () => ({ mensajes: [] }),
  },
});
const nav = navegadorRecargable({
  "datos/fuente": "export const fuente = globalThis.motorFalso;",
  "/vivo": "export const cola = { lista: () => [], estado: () => ({ camino: [] }) }; export const enCurso = () => ({ fines: 0 }); export const enviado = () => {};",
});
Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });

async function abrir() {
  const app = await import("../src/hilo/salida-app.ts");
  const salida = await import("../src/hilo/salida.ts");
  const { subidas, tareaDeCaja, restaurarSubidas, explicarAdjunto } = await import("../src/hilo/subidas.ts");
  const logica = await import("../src/hilo/adjuntar-logica.ts");
  const adjuntos = await import("../src/hilo/adjuntos.ts");
  const sinMandar = await import("../src/datos/sin-mandar.ts");
  const { t } = await import("../src/i18n/index.ts");
  await asentar();
  return { ...app, ...salida, ...adjuntos, ...sinMandar, ...logica, subidas, tareaDeCaja, restaurarSubidas, explicarAdjunto, t };
}
type Pagina = Awaited<ReturnType<typeof abrir>>;

const A = "lider:a";
const datos = { sid: "a", modelo: "m", effort: "high", extra: {}, app: true, nombre: "x" };
const relleno = new Uint8Array(70 * MB);
const video = (nombre = "obra.mov", mb = 60) => new File([relleno.subarray(0, mb * MB)], nombre, { type: "video/quicktime", lastModified: 1 });

const elegir = async (p: Pagina, ...archivos: File[]) => {
  void p.subidas.subir(A, archivos, p.tareaDeCaja(A), { copia: {} });
  await asentar();
};
const enviar = async (p: Pagina, texto: string) => {
  p.mandarPorSalida({ clave: A, desde: A, texto, listos: p.leerAdjuntos(A), datos });
  p.vaciarAdjuntos(A);
  await asentar();
};
const suyo = (p: Pagina) => p.subidas.leer(p.claveSubidas(p.salida.leer(A)[0]!.id))[0]!;
const paso = async (f: () => void) => {
  f();
  await asentar();
};

beforeEach(async () => {
  g.tramaAchicadorDePrueba = achicador;
  const p = await abrir();
  for (const c of p.salida.claves()) p.salida.soltar(c);
  p.subidas.vaciar(A);
  p.vaciarAdjuntos(A);
  await asentar();
  nav.irse(true);
  nav.local.clear();
  nav.idb.vaciar();
  nav.idb.control.cupo = Infinity;
  g.indexedDB = nav.idb.indexedDB;
  motor.subidas.length = motor.envios.length = achicados.length = 0;
});

test("un video de 60 MB pasa por achicando y subiendo, sin volver atrás, y sale una sola vez", async () => {
  const p = await abrir();
  await elegir(p, video());
  await enviar(p, "mirá");
  assert.equal(achicados.length, 1);
  assert.equal(suyo(p).achicando, 0);
  const vistas: number[] = [p.avanceDe(suyo(p))!];
  await paso(() => achicados[0]!.avance(0.4));
  assert.equal(suyo(p).achicando, 0.4);
  vistas.push(p.avanceDe(suyo(p))!);
  await paso(() => achicados[0]!.avance(0.2));
  assert.equal(suyo(p).achicando, 0.4, "no va para atrás");
  await paso(() => achicados[0]!.ok(18));
  assert.deepEqual([suyo(p).achicando, suyo(p).achicado, suyo(p).hecho, suyo(p).total], [undefined, true, 0, 18 * MB]);
  vistas.push(p.avanceDe(suyo(p))!);
  assert.deepEqual([motor.subidas[0]!.nombre, motor.subidas[0]!.bytes], ["obra.mp4", 18 * MB]);
  await paso(() => motor.subidas[0]!.control.avance(9 * MB, 18 * MB));
  vistas.push(p.avanceDe(suyo(p))!);
  assert.deepEqual(vistas, [0, 0.2, 0.5, 0.75]);
  await paso(() => motor.subidas[0]!.ok());
  assert.equal(motor.envios.length, 1);
  assert.match(motor.envios[0].texto, /\/adj\/obra\.mp4$/);
  assert.equal(p.salida.hay(A), false);
});

test("de a uno: el segundo espera su turno y Quitar corta de verdad al que está achicando", async () => {
  const p = await abrir();
  await elegir(p, video("uno.mov"), video("dos.mov", 30));
  assert.deepEqual(achicados.map((a) => a.nombre), ["uno.mov"]);
  assert.deepEqual(p.subidas.leer(A).map((s) => s.achicando), [0, null]);
  await paso(() => p.subidas.quitar(A, p.subidas.leer(A)[0]!.id));
  assert.equal(achicados[0]!.senal.aborted, true);
  assert.deepEqual(achicados.map((a) => a.nombre), ["uno.mov", "dos.mov"]);
  await paso(() => p.subidas.quitar(A, p.subidas.leer(A)[0]!.id));
  assert.equal(achicados[1]!.senal.aborted, true);
  assert.equal(motor.subidas.length, 0);
});

test("«Mandar sin eso» corta el achicado y sale el texto", async () => {
  const p = await abrir();
  await elegir(p, video());
  await enviar(p, "sin el video");
  await paso(() => p.salida.sinEso(p.salida.leer(A)[0]!.id));
  assert.equal(achicados[0]!.senal.aborted, true);
  assert.deepEqual(motor.envios.map((x) => x.texto), ["sin el video"]);
  assert.equal(motor.subidas.length, 0);
});

test("Cancelar deja el video en pausa en la caja, sin falla; Enviar lo arranca de nuevo y sale normal", async () => {
  const p = await abrir();
  await elegir(p, video());
  await enviar(p, "mirá");
  await paso(() => p.salida.cancelar(p.salida.leer(A)[0]!.id));
  assert.equal(achicados[0]!.senal.aborted, true);
  assert.deepEqual(p.subidas.leer(A).map((s) => [s.estado, s.motivo]), [["pausa", ""]]);
  assert.equal(p.preparando(p.subidas.leer(A)), true, "con esto adentro, Enviar sigue disponible");
  assert.equal(achicados.length, 1, "quieto hasta que se pida");
  await enviar(p, "mirá");
  assert.equal(achicados.length, 2);
  await paso(() => achicados[1]!.ok());
  await paso(() => motor.subidas[0]!.ok());
  assert.equal(motor.envios.length, 1);
});

test("Seguir arranca de nuevo en la caja", async () => {
  const p = await abrir();
  await elegir(p, video());
  await paso(() => p.subidas.pausar(A, p.subidas.leer(A)[0]!.id));
  await paso(() => void p.subidas.reintentar(A, p.subidas.leer(A)[0]!.id));
  await paso(() => achicados[1]!.ok());
  await paso(() => motor.subidas[0]!.ok());
  assert.equal(p.leerAdjuntos(A).length, 1);
  assert.equal(p.subidas.leer(A).length, 0);
});

for (const [motivo, clave] of [["largo", "adjunto.videoLargo"], ["roto", "adjunto.videoRoto"], ["sin-soporte", "adjunto.videoSinSoporte"]] as const)
  test(`motivo «${motivo}» en palabras, sin «25 MB» y sin Reintentar`, async () => {
    const p = await abrir();
    await elegir(p, video());
    await paso(() => achicados[0]!.mal(motivo));
    const [s] = p.subidas.leer(A);
    assert.deepEqual([s!.estado, s!.motivo, s!.reintentable], ["falla", p.t(clave), false]);
    assert.doesNotMatch(s!.motivo, /25/);
    assert.equal(motor.subidas.length, 0);
  });

test("un resultado que igual se pasa no sube", async () => {
  const p = await abrir();
  await elegir(p, video());
  await paso(() => achicados[0]!.ok(26));
  assert.equal(p.subidas.leer(A)[0]?.motivo, p.t("adjunto.videoLargo"));
  assert.equal(motor.subidas.length, 0);
});

test("sin la pieza puesta, se dice que este aparato no puede", async () => {
  delete g.tramaAchicadorDePrueba;
  const p = await abrir();
  await elegir(p, video());
  assert.equal(p.subidas.leer(A)[0]?.motivo, p.t("adjunto.videoSinSoporte"));
});

test("un video que ya entra y un archivo grande que no es video siguen como siempre", async () => {
  const p = await abrir();
  await elegir(p, video("chico.mov", 2), new File([relleno.subarray(0, ARCHIVO_MAX + 1)], "plano.pdf", { type: "application/pdf" }));
  assert.equal(achicados.length, 0);
  assert.deepEqual(motor.subidas.map((s) => s.nombre), ["chico.mov"]);
  assert.equal(p.subidas.leer(A).find((s) => s.nombre === "plano.pdf")?.estado, "falla");
});

test("recargar mientras sube: queda lo achicado y no se achica de nuevo", async () => {
  let p = await abrir();
  await elegir(p, video("largo.mov", 70));
  await enviar(p, "mirá");
  await paso(() => achicados[0]!.ok(18));
  nav.irse();
  motor.subidas.length = achicados.length = 0;
  p = await abrir();
  await asentar();
  assert.equal(achicados.length, 0);
  assert.deepEqual([motor.subidas[0]?.nombre, motor.subidas[0]?.bytes], ["obra.mp4".replace("obra", "largo"), 18 * MB]);
  await paso(() => motor.subidas[0]!.ok());
  assert.equal(motor.envios.length, 1);
});

test("recargar mientras achica: con copia se retoma; si era muy grande para guardarla, se pide de nuevo", async () => {
  let p = await abrir();
  await elegir(p, video());
  await enviar(p, "entra");
  nav.irse();
  achicados.length = 0;
  p = await abrir();
  await asentar();
  assert.deepEqual(achicados.map((a) => a.nombre), ["obra.mov"]);
  await paso(() => p.salida.soltar(A));

  achicados.length = 0;
  await elegir(p, video("enorme.mov", 70));
  assert.equal(p.subidas.leer(A)[0]?.sinCopia, true);
  await enviar(p, "no entra");
  nav.irse();
  achicados.length = 0;
  p = await abrir();
  await asentar();
  assert.equal(achicados.length, 0);
  assert.deepEqual(p.salida.leer(A).map((m) => [m.estado, m.piezas[0]?.perdida]), [["falla", true]]);
});

test("un video enorme en la caja no tira las otras copias, y tras recargar se dice", async () => {
  let p = await abrir();
  const otra = await p.copiasDeSubidas.poner("lider:b", new File(["plano"], "plano.pdf"));
  await elegir(p, video("enorme.mov", 70));
  nav.irse();
  p = await abrir();
  await p.restaurarSubidas();
  await asentar();
  assert.ok((await p.copiasDeSubidas.quedadas()).some((c) => c.id === otra), "la otra sigue");
  assert.deepEqual(p.subidas.leer(A).map((s) => [s.nombre, s.estado, s.motivo, s.reintentable]), [["enorme.mov", "falla", p.t("adjunto.videoSinCopia"), false]]);
  await paso(() => p.subidas.vaciar(A));
  assert.equal((await p.copiasDeSubidas.quedadas()).filter((c) => c.clave === A).length, 0);
});
