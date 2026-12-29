// Lo que encontró la revisión de las imágenes remotas: un pedido que escribe no se repite al cortarse la conexión, un
// JPEG girado por EXIF dice las medidas como se ve y la página del chat no espera sin tope las medidas.
import { cuadroDeGif } from "../electron/imagen-gif.ts";
import { armarJpeg, planosDeJpeg } from "../electron/imagen-jpeg.ts";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readdirSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import http from "node:http";
import { registerHooks } from "node:module";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { testPosix } from "./plataforma.ts";
import { esperarHasta } from "./esperar.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = realpathSync(carpetaTemporal("trama-img-revision-"));
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.PROYECTOS_REGISTRY = path.join(tmp, "registry.json");
mkdirSync(process.env.HILOS_STATE, { recursive: true });
mkdirSync(process.env.HILOS_SESIONES, { recursive: true });
writeFileSync(process.env.PROYECTOS_REGISTRY, "{}");

const { armarClienteMaquina, CANAL_SALUDO } = await import("../electron/maquina-cliente.ts");
const { HUELLA, PROTOCOLO } = await import("../electron/maquinas-contrato.ts");
const { achicarPng, aliviar, CODIGO_HILO, medidaDeImagen } = await import("../electron/imagen-miniatura.ts");
const lider = await import("../electron/lider.ts");
const { carpetasDeCuentas } = await import("../electron/archivos-secretos.ts");
const { crearDiscoImagenes } = await import("../electron/imagen-disco.ts");

test("un pedido que escribe no se repite si la conexión se corta ya recibido", async () => {
  const veces = new Map<string, number>();
  const srv = http.createServer((req, res) => {
    if (req.url?.startsWith("/eventos")) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("event: hola\nid: 1\ndata: 1\n\n");
      return;
    }
    const partes: Buffer[] = [];
    req.on("data", (b: Buffer) => partes.push(b));
    req.on("end", () => {
      const { canal } = JSON.parse(Buffer.concat(partes).toString("utf8")) as { canal: string };
      veces.set(canal, (veces.get(canal) ?? 0) + 1);
      if (canal === "pa:lanzar" || canal === "tablero:agregar") return void req.socket.destroy();
      const valor = canal === CANAL_SALUDO ? { version: 1, protocolo: PROTOCOLO, huella: HUELLA, maquina: "pc" } : true;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, valor }));
    });
  });
  srv.keepAliveTimeout = 60_000;
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.2", ok));
  after(() => new Promise<void>((ok) => (srv.close(() => ok()), srv.closeAllConnections())));
  const cliente = armarClienteMaquina({ ip: "127.0.0.2", puerto: (srv.address() as { port: number }).port, host: "pc.test", alEvento: () => {}, latidoMs: 60_000, pausasMs: [20, 40] });
  after(() => cliente.cerrar());
  await esperarHasta(() => cliente.estado().acceso === "si", "saludo");
  for (const canal of ["pa:lanzar", "tablero:agregar"]) {
    // Una lectura antes deja una conexión quieta para reusar, que es cuando se reintenta.
    await cliente.pedir("imagen:leer", ["/x.png"]);
    await assert.rejects(cliente.pedir(canal, []));
    assert.equal(veces.get(canal), 1, canal);
  }
});

/** El encabezado de un JPEG de `ancho × alto` con la orientación EXIF `o`, en cualquiera de los dos órdenes de bytes. */
function jpeg(ancho: number, alto: number, o: number, orden: "II" | "MM"): Buffer {
  const le = orden === "II";
  const t = Buffer.alloc(26);
  t.write(orden, 0, "latin1");
  const u16 = (v: number, p: number) => (le ? t.writeUInt16LE(v, p) : t.writeUInt16BE(v, p));
  const u32 = (v: number, p: number) => (le ? t.writeUInt32LE(v, p) : t.writeUInt32BE(v, p));
  u16(42, 2), u32(8, 4), u16(1, 8), u16(0x0112, 10), u16(3, 12), u32(1, 14), u16(o, 18), u32(0, 22);
  const exif = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), t]);
  const app1 = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  const sof = Buffer.from([0xff, 0xc0, 0, 17, 8, alto >> 8, alto & 255, ancho >> 8, ancho & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, exif, sof]);
}

test("un JPEG girado por EXIF (5 a 8) dice ancho y alto como se ve", () => {
  for (const orden of ["II", "MM"] as const) {
    for (const o of [1, 2, 3, 4]) assert.deepEqual(medidaDeImagen(jpeg(1600, 1200, o, orden), "image/jpeg"), [1600, 1200], `${orden} ${o}`);
    for (const o of [5, 6, 7, 8]) assert.deepEqual(medidaDeImagen(jpeg(1600, 1200, o, orden), "image/jpeg"), [1200, 1600], `${orden} ${o}`);
  }
});

testPosix("la página del chat no espera sin tope las medidas: sale sin las que falten", { timeout: 8000 }, async () => {
  const sid = "00000000-0000-4000-8000-000000000001";
  const libre = path.join(tmp, "libre");
  const afuera = path.join(tmp, "afuera");
  const png = Buffer.alloc(33);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(png);
  png.writeUInt32BE(40, 16), png.writeUInt32BE(30, 20);
  for (const d of [libre, afuera]) {
    mkdirSync(d, { recursive: true });
    writeFileSync(path.join(d, "x.png"), png);
  }
  const carpeta = path.join(process.env.CLAUDE_CONFIG_DIR!, "projects", "-p");
  mkdirSync(carpeta, { recursive: true });
  const texto = `![a](${path.join(libre, "x.png")}) ![b](${path.join(afuera, "x.png")})`;
  const base = { sessionId: sid, cwd: "/p", timestamp: new Date().toISOString(), isSidechain: false };
  writeFileSync(
    path.join(carpeta, `${sid}.jsonl`),
    [
      { ...base, type: "user", uuid: "u1", parentUuid: null, message: { role: "user", content: "hola" } },
      { ...base, type: "assistant", uuid: "a1", parentUuid: "u1", message: { id: "m1", role: "assistant", model: "claude-opus-5-6", content: [{ type: "text", text: texto }] } },
    ]
      .map((x) => JSON.stringify(x))
      .join("\n") + "\n",
  );
  const zona = { plat: "linux" as const, home: path.join(tmp, "casa"), libres: [libre], tmps: [], claudes: [], hilos: process.env.HILOS_STATE!, real: (r: string) => realpath(r) };
  // La de afuera pregunta por el historial, que acá no contesta nunca.
  const pag = await lider.conversacionLider({ sid, n: 20 }, { zona, delHistorial: () => new Promise<boolean>(() => {}) });
  assert.equal(pag.mensajes.length, 2);
  assert.deepEqual((pag as { medidas?: object }).medidas, { [path.join(libre, "x.png")]: [40, 30] });
});

testPosix("cuentas: si no se puede leer no queda una lista vacía, y una carpeta que pasa a ser enlace suma su ruta real", () => {
  const casa = path.join(tmp, "cuentas-casa");
  const f = path.join(casa, "cuentas.json");
  const dir = path.join(casa, "una");
  mkdirSync(casa, { recursive: true });
  writeFileSync(f, JSON.stringify({ cuentas: [{ proveedor: "claude", dir }] }));
  const o = { env: { TRAMA_CUENTAS: f }, home: casa };
  const dirs = () => carpetasDeCuentas(o).map((c) => c.dir);
  // Sin permiso no cambian ni la fecha ni el tamaño: lo que se hubiera guardado quedaría para siempre. (A root no lo frena.)
  if (process.getuid!() !== 0) {
    chmodSync(f, 0);
    assert.deepEqual(dirs(), []);
    chmodSync(f, 0o600);
  }
  assert.deepEqual(dirs(), [dir]);
  const real = path.join(casa, "de-verdad");
  mkdirSync(real);
  symlinkSync(real, dir);
  assert.deepEqual(dirs(), [dir, real]);
});

test("la poda se lleva los restos viejos de escrituras cortadas, y nada más", async () => {
  const dir = path.join(tmp, "disco");
  mkdirSync(dir, { recursive: true });
  const resto = (letra: string) => `${letra.repeat(64)}.img.00000000-0000-4000-8000-000000000000.tmp`;
  const viejo = new Date(Date.now() - 2 * 3600_000);
  for (const n of [resto("a"), resto("b"), "ajeno.tmp"]) writeFileSync(path.join(dir, n), "x");
  for (const n of [resto("a"), "ajeno.tmp"]) utimesSync(path.join(dir, n), viejo, viejo);
  await crearDiscoImagenes(dir).guardar("k", { mtime: 1, tipo: "image/png", datos: "AAAA" });
  const quedan = readdirSync(dir).filter((n) => n.endsWith(".tmp"));
  assert.deepEqual(quedan.sort(), ["ajeno.tmp", resto("b")].sort());
});

const Z = { crc32, deflateSync, inflateSync };

/** Un PNG con los renglones ya armados (sin filtro). */
function png(ancho: number, alto: number, bits: number, color: number, renglon: number[], extra: { plte?: number[]; trns?: number[] } = {}): Buffer {
  const trozo = (tipo: string, d: Buffer) => {
    const t = Buffer.alloc(d.length + 12);
    t.writeUInt32BE(d.length, 0), t.write(tipo, 4, "latin1"), d.copy(t, 8);
    t.writeUInt32BE(crc32(t.subarray(4, t.length - 4)), t.length - 4);
    return t;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0), ihdr.writeUInt32BE(alto, 4), ihdr.set([bits, color, 0, 0, 0], 8);
  const crudo = Buffer.concat(Array.from({ length: alto }, () => Buffer.from([0, ...renglon])));
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    trozo("IHDR", ihdr),
    ...(extra.plte ? [trozo("PLTE", Buffer.from(extra.plte))] : []),
    ...(extra.trns ? [trozo("tRNS", Buffer.from(extra.trns))] : []),
    trozo("IDAT", deflateSync(crudo)),
    trozo("IEND", Buffer.alloc(0)),
  ]);
}

/** El color de salida y los píxeles del primer renglón de una miniatura (su filtro es «arriba»: ahí es el valor tal cual). */
function primerRenglon(mini: Buffer): [number, number[][]] {
  const color = mini[25]!;
  const sal = color === 6 ? 4 : 3;
  const ancho = mini.readUInt32BE(16);
  const idat = mini.indexOf("IDAT");
  const crudo = inflateSync(mini.subarray(idat + 4, idat + 4 + mini.readUInt32BE(idat - 4)));
  return [color, Array.from({ length: ancho }, (_, x) => [...crudo.subarray(1 + x * sal, 1 + (x + 1) * sal)])];
}

const CASOS: [string, Buffer, number, number[][]][] = [
  ["paleta de 8 bits", png(4, 4, 8, 3, [0, 0, 1, 1], { plte: [255, 0, 0, 0, 0, 255] }), 2, [[255, 0, 0], [0, 0, 255]]],
  ["paleta de 4 bits", png(4, 4, 4, 3, [0x00, 0x11], { plte: [255, 0, 0, 0, 0, 255] }), 2, [[255, 0, 0], [0, 0, 255]]],
  ["paleta con transparencia", png(4, 4, 8, 3, [0, 0, 1, 1], { plte: [255, 0, 0, 0, 0, 255], trns: [0] }), 6, [[0, 0, 0, 0], [0, 0, 255, 255]]],
  // Lo transparente no tiñe: rojo con verde invisible sigue siendo rojo, a media transparencia.
  ["color con transparencia", png(4, 4, 8, 6, [255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 255, 0, 0, 255, 255]), 6, [[255, 0, 0, 128], [0, 0, 255, 255]]],
  ["gris", png(4, 4, 8, 0, [10, 10, 200, 200]), 2, [[10, 10, 10], [200, 200, 200]]],
  ["gris de 1 bit", png(4, 4, 1, 0, [0b00110000]), 2, [[0, 0, 0], [255, 255, 255]]],
  ["gris con transparencia", png(4, 4, 8, 4, [10, 255, 10, 255, 200, 0, 200, 0]), 6, [[10, 10, 10, 255], [0, 0, 0, 0]]],
  ["16 bits", png(4, 4, 16, 2, [200, 9, 100, 9, 50, 9, 200, 9, 100, 9, 50, 9, 1, 250, 2, 250, 3, 250, 1, 250, 2, 250, 3, 250]), 2, [[200, 100, 50], [1, 2, 3]]],
];

test("el achicador: paleta, transparencia, gris y 16 bits", () => {
  for (const [nombre, b, color, pixeles] of CASOS) assert.deepEqual(primerRenglon(achicarPng(b, 2, Z)!.datos), [color, pixeles], nombre);
});

test("el hilo se arma con la misma función y da lo mismo", async (t) => {
  const hilo = new Worker(new URL(`data:text/javascript;base64,${Buffer.from(CODIGO_HILO).toString("base64")}`));
  t.after(() => hilo.terminate());
  for (const [id, [nombre, b]] of CASOS.entries()) {
    const r = await new Promise<{ r: { datos: Uint8Array } | null }>((ok, mal) => {
      hilo.once("message", ok);
      hilo.once("error", mal);
      hilo.postMessage({ id, u8: new Uint8Array(b), tipo: "image/png", maxLado: 2 });
    });
    assert.deepEqual(Buffer.from(r.r!.datos), Buffer.from(aliviar(b, "image/png", 2, { achicarPng, planosDeJpeg, armarJpeg, cuadroDeGif, z: Z })!.datos), nombre);
  }
});
