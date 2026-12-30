// Audio y video en un mensaje: qué es cada cosa (medio-ruta.ts), los pedidos por partes, quién puede abrirlo (medio-servir.ts,
// con los permisos de las imágenes) y la ruta `/medio` del servidor de verdad (remoto.ts).
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { crearAutorizadorImagenes } from "../electron/imagen-autorizada.ts";
import { rutasDelLider } from "../electron/imagenes-nombradas.ts";
import { claseDeMedio, claveRutaMostrable, direccionDeMedio, rangoPedido, rutaMedio } from "../electron/medio-ruta.ts";
import { abrirMedio, atenderMedioVentana, pareceMedio, type Apertura } from "../electron/medio-servir.ts";
import { crearRemoto } from "../electron/remoto.ts";
import { plataformaActual } from "../electron/rutas.ts";
import { zonaRemota } from "../electron/zona-remota.ts";
import { bloques } from "../electron/markdown.ts";
import { mencionesDeMedio } from "../src/hilo/medio-menciones.ts";
import { testPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = realpathSync(carpetaTemporal("trama-medio-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const HOME = path.join(tmp, "casa");
const AFUERA = path.join(tmp, "afuera");
for (const d of [path.join(HOME, ".ssh"), path.join(HOME, "carpeta.mp3"), AFUERA]) mkdirSync(d, { recursive: true });
/** Un mp3 de mentira: la etiqueta y 1000 bytes que se reconocen por su posición. */
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.from(Array.from({ length: 997 }, (_, i) => i % 251))]);
const DENTRO = path.join(HOME, "canción A.mp3");
const LEJOS = path.join(AFUERA, "b.mp3");
const SECRETO = path.join(HOME, ".ssh", "nota.mp3");
const TEXTO = path.join(HOME, "notas.txt");
for (const f of [DENTRO, LEJOS, SECRETO]) writeFileSync(f, MP3);
writeFileSync(TEXTO, "hola");

const zona = () => zonaRemota({ env: {}, home: HOME, plat: plataformaActual(), registry: path.join(tmp, "no.json"), tmps: [], chats: [], real: (r) => realpath(r) });

/** Abre, devuelve el motivo (o `"abre"`) y cierra. */
async function que(ruta: string, o: Parameters<typeof abrirMedio>[1] = {}): Promise<string> {
  const m = await abrirMedio(ruta, { home: HOME, ...o });
  if ("motivo" in m) return m.motivo;
  await m.f.close();
  return "abre";
}

test("qué es audio, video o imagen: por la extensión y sólo rutas absolutas sin comodines", () => {
  for (const e of ["mp3", "wav", "ogg", "m4a", "flac", "opus", "MP3"]) assert.equal(claseDeMedio(`/a/x.${e}`), "audio", e);
  for (const e of ["mp4", "webm", "mov", "m4v", "ogv"]) assert.equal(claseDeMedio(`/a/x.${e}`), "video", e);
  for (const r of ["/a/x.png", "/a/x.pdf", "/a/x.mkv", "/a/x.sh", "/a/x"]) assert.equal(claseDeMedio(r), null, r);
  assert.ok(rutaMedio("/a/x.mp4"));
  assert.ok(rutaMedio("C:\\a\\x.mp3"));
  for (const r of ["x.mp3", "./x.mp3", "https://example.com/x.mp3", "/a/pista_*.mp3", "/a/x.png", null]) assert.equal(rutaMedio(r), null, String(r));
  assert.equal(claveRutaMostrable("/a//x.mp3", "linux"), "/a/x.mp3");
  assert.equal(claveRutaMostrable("/a/x.png", "linux"), "/a/x.png");
  assert.equal(claveRutaMostrable("C:/A/X.MP4", "win32"), "c:\\a\\x.mp4");
  assert.equal(claveRutaMostrable("/a/x.txt", "linux"), null);
  // La dirección no lleva token; por `file://` usa el protocolo propio.
  assert.equal(direccionDeMedio("/a/x y.mp3", "s:1", false), "medio?r=%2Fa%2Fx%20y.mp3&s=s%3A1");
  assert.equal(direccionDeMedio("/a/x.mp3", null, true), "trama-medio://archivo/?r=%2Fa%2Fx.mp3");
});

test("rangos: bien, mal y fuera de tamaño", () => {
  assert.deepEqual(rangoPedido("bytes=0-", 100), { desde: 0, hasta: 99 });
  assert.deepEqual(rangoPedido("bytes=10-19", 100), { desde: 10, hasta: 19 });
  assert.deepEqual(rangoPedido("bytes=90-500", 100), { desde: 90, hasta: 99 });
  assert.deepEqual(rangoPedido("bytes=-5", 100), { desde: 95, hasta: 99 });
  assert.deepEqual(rangoPedido("bytes=-500", 100), { desde: 0, hasta: 99 });
  for (const mal of [undefined, "", "bytes=", "bytes=-", "bytes=a-b", "bytes=9-3", "bytes=0-1,4-5", "items=0-1", `bytes=${" ".repeat(50_000)}x`]) assert.equal(rangoPedido(mal, 100), "todo", String(mal));
  for (const [r, tam] of [["bytes=100-", 100], ["bytes=200-300", 100], ["bytes=-0", 100], ["bytes=0-", 0], ["bytes=-5", 0]] as const) assert.equal(rangoPedido(r, tam), "fuera", r);
});

test("en la PC abre audio y video; nunca un secreto, una carpeta, otra extensión o lo que no está", async () => {
  assert.equal(await que(DENTRO), "abre");
  assert.equal(await que(LEJOS), "abre");
  assert.equal(await que(SECRETO), "protegida");
  for (const r of [path.join(HOME, "carpeta.mp3"), TEXTO, path.join(HOME, "no-está.mp3"), "relativa.mp3", ""]) assert.equal(await que(r), "falta", r);
});

testPosix("un enlace no cambia lo que es: a un secreto, a un texto, a una tubería o a lo de afuera", async () => {
  const enlace = (nombre: string, a: string) => {
    const e = path.join(HOME, nombre);
    symlinkSync(a, e);
    return e;
  };
  writeFileSync(path.join(HOME, ".ssh", "id_ed25519"), "clave");
  assert.equal(await que(enlace("a-clave.mp3", path.join(HOME, ".ssh", "id_ed25519"))), "protegida");
  assert.equal(await que(enlace("a-secreto.mp3", SECRETO)), "protegida");
  assert.equal(await que(enlace("a-texto.mp3", TEXTO)), "falta");
  const tubo = path.join(HOME, "tubo.mp3");
  execFileSync("mkfifo", [tubo]);
  assert.equal(await que(tubo), "falta");
  assert.equal(await que(enlace("a-afuera.mp3", LEJOS), { zona: await zona() }), "protegida");
});

test("desde lejos: lo de la zona se ve; lo de afuera, sólo si lo nombró el agente en ese chat", async () => {
  const z = await zona();
  assert.equal(await que(DENTRO, { zona: z }), "abre");
  assert.equal(await que(LEJOS, { zona: z }), "protegida");
  // Afuera y sin nombrar contesta lo mismo exista o no.
  assert.equal(await que(path.join(AFUERA, "no-está.mp3"), { zona: z }), "protegida");
  assert.equal(await que(TEXTO, { zona: z }), "falta");

  const autorizar = (dichas: Record<string, string>) =>
    crearAutorizadorImagenes({
      plat: plataformaActual(),
      proyectos: path.join(tmp, "nada"),
      paState: path.join(tmp, "nada"),
      leerTablero: async () => ({ columnas: { ideas: [{ imagen: { ruta: LEJOS } }] } }),
      delLider: async (sid, r) => rutasDelLider([{ rol: "assistant", texto: dichas[sid] ?? "" }], plataformaActual()).has(claveRutaMostrable(r, plataformaActual())!),
      esLider: async () => true,
    });
  const sid = "11111111-1111-4111-8111-111111111111";
  const otro = "22222222-1111-4111-8111-111111111111";
  const a = autorizar({ [sid]: `Escuchalo:\n\n![A](${LEJOS})`, [otro]: "nada" });
  assert.equal(await que(LEJOS, { zona: z, puesta: () => a(sid, LEJOS) }), "abre");
  assert.equal(await que(LEJOS, { zona: z, puesta: () => a(otro, LEJOS) }), "protegida", "otro chat no lo nombró (y el tablero no abre audios)");
  assert.equal(await que(LEJOS, { zona: z, puesta: () => a(null, LEJOS) }), "protegida");
  // Nombrado entre comillas invertidas también cuenta, como las imágenes; en la voz de la persona, no.
  assert.ok(rutasDelLider([{ rol: "assistant", texto: `está en \`${LEJOS}\`` }]).has(claveRutaMostrable(LEJOS)!));
  assert.equal(rutasDelLider([{ rol: "user", texto: `![A](${LEJOS})` }]).size, 0);
  // Lo de afuera, además, tiene que ser por dentro un audio o un video.
  const trucho = path.join(AFUERA, "trucho.mp3");
  writeFileSync(trucho, "esto es un texto");
  assert.equal(await que(trucho, { zona: z, puesta: async () => true }), "protegida");
  assert.equal(pareceMedio(Buffer.from("\0\0\0\x18ftypmp42")), true);
  assert.equal(pareceMedio(Buffer.from([0xff, 0xfe, 0x41, 0x00])), false, "un texto UTF-16 no es un mp3");
  assert.equal(pareceMedio(Buffer.from([0xff, 0xfb, 0x90, 0x00])), true);
});

test("/medio: por partes, con la sesión que ya pide el servidor y sin rutas que salteen la decisión", async () => {
  const dist = path.join(tmp, "dist");
  mkdirSync(dist, { recursive: true });
  const pedidos: (string | null)[] = [];
  const remoto = crearRemoto({
    dist,
    preload: path.join(tmp, "no.cjs"),
    nombres: ["trama.test"],
    propias: ["127.0.0.1"],
    entra: async (ip) => ip === "192.0.2.9",
    llamar: async () => null,
    consulta: () => ({}),
    seFue: () => {},
    changelog: "",
    medio: async (ruta, sid): Promise<Apertura> => (pedidos.push(sid), abrirMedio(ruta, { home: HOME, zona: await zona() })),
  });
  const servidor = await remoto.escuchar("127.0.0.1", 0);
  const puerto = (servidor.address() as { port: number }).port;
  const pedir = (ruta: string, o: { rango?: string; de?: string; metodo?: string; consulta?: string } = {}) =>
    new Promise<{ codigo: number; c: http.IncomingHttpHeaders; cuerpo: Buffer }>((ok, mal) => {
      const headers = { host: "trama.test", "x-forwarded-for": o.de ?? "192.0.2.9", ...(o.rango ? { range: o.rango } : {}) };
      const q = o.consulta ?? `?r=${encodeURIComponent(ruta)}&s=chat`;
      const req = http.request({ host: "127.0.0.1", port: puerto, path: `/medio${q}`, method: o.metodo ?? "GET", headers }, (res) => {
        const partes: Buffer[] = [];
        res.on("data", (d) => partes.push(d));
        res.on("end", () => ok({ codigo: res.statusCode ?? 0, c: res.headers, cuerpo: Buffer.concat(partes) }));
      });
      req.on("error", mal);
      req.end();
    });
  try {
    const todo = await pedir(DENTRO);
    assert.equal(todo.codigo, 200);
    assert.equal(todo.c["content-type"], "audio/mpeg");
    assert.equal(todo.c["accept-ranges"], "bytes");
    assert.equal(todo.c["x-content-type-options"], "nosniff");
    assert.equal(todo.c["content-length"], String(MP3.length));
    assert.ok(todo.cuerpo.equals(MP3));
    const parte = await pedir(DENTRO, { rango: "bytes=100-199" });
    assert.equal(parte.codigo, 206);
    assert.equal(parte.c["content-range"], `bytes 100-199/${MP3.length}`);
    assert.ok(parte.cuerpo.equals(MP3.subarray(100, 200)));
    const afuera = await pedir(DENTRO, { rango: "bytes=5000-" });
    assert.equal(afuera.codigo, 416);
    assert.equal(afuera.c["content-range"], `bytes */${MP3.length}`);
    const cabeza = await pedir(DENTRO, { metodo: "HEAD" });
    assert.deepEqual([cabeza.codigo, cabeza.c["content-length"], cabeza.cuerpo.length], [200, String(MP3.length), 0]);
    assert.equal(pedidos[0], "chat");
    assert.equal((await pedir(LEJOS)).codigo, 403);
    assert.equal((await pedir(SECRETO)).codigo, 403);
    assert.equal((await pedir(TEXTO)).codigo, 404);
    assert.equal((await pedir(path.join(HOME, "no.mp3"))).codigo, 404);
    assert.equal((await pedir(DENTRO, { consulta: "" })).codigo, 404);
    assert.equal((await pedir(DENTRO, { de: "192.0.2.77" })).codigo, 403, "otro equipo no entra");
    assert.equal((await pedir(DENTRO, { metodo: "POST" })).codigo, 405);
  } finally {
    servidor.closeAllConnections();
    servidor.close();
  }
});

test("/medio con token (modo local): sin la cookie de la sesión no sale nada", async () => {
  let abiertos = 0;
  const remoto = crearRemoto({
    dist: tmp,
    preload: path.join(tmp, "no.cjs"),
    nombres: ["localhost"],
    propias: [],
    entra: async () => true,
    llamar: async () => null,
    consulta: () => ({}),
    seFue: () => {},
    changelog: "",
    token: () => "secreto-de-prueba",
    sesiones: { nueva: () => "buena", vale: (s: string) => s === "buena" } as never,
    medio: async (ruta) => (abiertos++, abrirMedio(ruta, { home: HOME })),
  });
  const servidor = await remoto.escuchar("127.0.0.1", 0);
  const { port } = servidor.address() as { port: number };
  const url = `http://127.0.0.1:${port}/medio?r=${encodeURIComponent(DENTRO)}`;
  const pedir = (cookie?: string) =>
    new Promise<number>((ok, mal) => {
      http.get(url, { headers: { host: "localhost", ...(cookie ? { cookie } : {}) } }, (res) => (res.resume(), res.on("end", () => ok(res.statusCode ?? 0)))).on("error", mal);
    });
  try {
    assert.equal(await pedir(), 401);
    assert.equal(await pedir("trama=mala"), 401);
    assert.equal(abiertos, 0);
    assert.equal(await pedir("trama=buena"), 200);
  } finally {
    servidor.closeAllConnections();
    servidor.close();
  }
});

test("la ventana que carga del disco: el mismo pedido por partes, sin secretos ni otras extensiones", async () => {
  const pedir = (ruta: string, range?: string) => atenderMedioVentana(new Request(direccionDeMedio(ruta, null, true), range ? { headers: { range } } : {}));
  const r = await pedir(DENTRO, "bytes=3-6");
  assert.equal(r.status, 206);
  assert.equal(r.headers.get("content-range"), `bytes 3-6/${MP3.length}`);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), MP3.subarray(3, 7));
  assert.equal((await pedir(SECRETO)).status, 403);
  assert.equal((await pedir(TEXTO)).status, 404);
});

test("rutas entre comillas invertidas: el reproductor va debajo de su renglón, con lo que dice, y una sola vez", () => {
  const de = (texto: string) => [...mencionesDeMedio(bloques(texto)).values()].flat();
  // El caso real: una lista de videos, cada uno nombrado por su ruta.
  assert.deepEqual(de("Probá estos:\n\n- **A, dibujito animado:** `/r/celu/musica_A.mp4`\n- **B, con piano:** `/r/celu/musica_B.mp4`"), [
    { ruta: "/r/celu/musica_A.mp4", alt: "A, dibujito animado" },
    { ruta: "/r/celu/musica_B.mp4", alt: "B, con piano" },
  ]);
  const lista = bloques("1. uno: `/r/a.mp3`\n2. dos");
  assert.ok(lista[0]!.tipo === "ol" && mencionesDeMedio(lista).has(lista[0].items[0]!), "va en su punto de la lista");
  assert.deepEqual(de("Escuchalo en `/r/a.mp3` antes de elegir."), [{ ruta: "/r/a.mp3", alt: "Escuchalo en a.mp3 antes de elegir." }]);
  assert.deepEqual(de("La versión final:\n`/r/a.mp3`"), [{ ruta: "/r/a.mp3", alt: "La versión final" }]);
  assert.deepEqual(de("`/r/a.mp3`"), [{ ruta: "/r/a.mp3", alt: "" }]);
  // Sin repetir: ni dos menciones, ni una que ya va como `![…]`.
  assert.equal(de("`/r/a.mp3` y otra vez `/r/a.mp3`\n\n- `/r/a.mp3`").length, 1);
  assert.equal(de("![A](/r/a.mp3)\n\nQuedó en `/r/a.mp3`.").length, 0);
  // Ni bloques de código, ni citas, ni rutas relativas, ni otras extensiones, ni sin comillas.
  for (const no of ["```\n`/r/a.mp3`\n/r/b.mp4\n```", "> `/r/a.mp3`", "`salida/a.mp3`", "`/r/a.png`", "/r/a.mp3", "`/r/pista_*.mp3`"]) assert.equal(de(no).length, 0, no);
  assert.equal(de("| Toma | Archivo |\n|---|---|\n| una | `/r/a.wav` |")[0]!.alt, "una");
});
