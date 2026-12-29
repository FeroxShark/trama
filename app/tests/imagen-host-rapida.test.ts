// Pruebas de las causas medidas en el host y el transporte de imágenes remotas:
// caché + deduplicación de `zonaRemota`, deduplicación en vuelo de `crearImagenesPuestas`,
// reutilización de conexiones TCP (keep-alive) y reintento en socket cerrado en `maquina-cliente.ts`,
// miniaturas PNG (sin tocar GIF) y lectura de medidas por encabezado con las mismas reglas de zona/secretos.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { esSecreto } from "../electron/archivos-secretos.ts";
import { leerImagenConMtime, leerMedidaImagen, type Disco } from "../electron/imagen-local.ts";
import { crearImagenesPuestas, type MensajeDeChat } from "../electron/imagenes-nombradas.ts";
import { armarClienteMaquina, CANAL_SALUDO } from "../electron/maquina-cliente.ts";
import { HUELLA, PROTOCOLO } from "../electron/maquinas-contrato.ts";
import { crearCacheZona, zonaRemota } from "../electron/zona-remota.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { esperarHasta } from "./esperar.ts";

const tmp = carpetaTemporal("trama-img-host-");
after(() => rmSync(tmp, { recursive: true, force: true }));

/** Arma un PNG RGB de `ancho × alto` con trama con detalle para que pese > 100 KB y comprima bien al achicar. */
function pngPrueba(ancho: number, alto: number): Buffer {
  const crcTabla = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTabla[n] = c >>> 0;
  }
  const chunk = (tipo: string, data: Buffer) => {
    const t = Buffer.from(tipo, "ascii");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    let c = 0xffffffff;
    for (let i = 0; i < 4; i++) c = crcTabla[(c ^ t[i]!) & 0xff]! ^ (c >>> 8);
    for (let i = 0; i < data.length; i++) c = crcTabla[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const stride = 1 + ancho * 3;
  const raw = Buffer.alloc(stride * alto);
  let s = 1234567;
  for (let y = 0; y < alto; y++) {
    const base = y * stride;
    raw[base] = 0;
    for (let x = 0; x < ancho; x++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      const p = base + 1 + x * 3;
      raw[p] = ((x * 7 + y * 3) ^ (s >>> 24)) & 0xff;
      raw[p + 1] = ((x * 5 + y * 11) ^ (s >>> 16)) & 0xff;
      raw[p + 2] = ((x * 13 + y * 2) ^ (s >>> 8)) & 0xff;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 3 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Cabecera mínima de GIF89a con medidas `ancho × alto`. */
function gifPrueba(ancho: number, alto: number): Buffer {
  const b = Buffer.alloc(64);
  b.write("GIF89a", 0, "ascii");
  b.writeUInt16LE(ancho, 6);
  b.writeUInt16LE(alto, 8);
  b[b.length - 1] = 0x3b;
  return b;
}

test("crearCacheZona: deduplica pedidos paralelos, reutiliza y se invalida al cambiar un archivo vigilado", async () => {
  const vigilado = path.join(tmp, "lideres.json");
  writeFileSync(vigilado, JSON.stringify({ version: 1, lideres: [] }));
  let construcciones = 0;
  let lecturasChats = 0;
  let rel = 1000;
  let soltar!: () => void;
  let barrera: Promise<void> | null = new Promise<void>((r) => (soltar = r));
  const cache = crearCacheZona({
    chats: async () => {
      lecturasChats++;
      return [];
    },
    vigilar: () => [vigilado],
    ahora: () => rel,
    construir: async (o) => {
      construcciones++;
      if (barrera) {
        const b = barrera;
        barrera = null;
        await b;
      }
      return zonaRemota({ ...o, registry: path.join(tmp, "no-existe.json"), tmps: [], real: async (r) => r });
    },
  });

  // Tres pedidos simultáneos (como 3 imágenes en paralelo) arman la zona una sola vez.
  const p1 = cache.obtener();
  const p2 = cache.obtener();
  const p3 = cache.obtener();
  await esperarHasta(() => construcciones === 1, "arrancó la construcción");
  soltar();
  const [z1, z2, z3] = await Promise.all([p1, p2, p3]);
  assert.equal(z1, z2);
  assert.equal(z2, z3);
  assert.equal(construcciones, 1);
  assert.equal(lecturasChats, 1);

  // Un pedido siguiente dentro del plazo reutiliza sin reconstruir.
  rel += 500;
  const z4 = await cache.obtener();
  assert.equal(z4, z1);
  assert.equal(construcciones, 1);

  // Al cambiar el archivo vigilado (tamaño/fecha distintos), se invalida en el acto.
  writeFileSync(vigilado, JSON.stringify({ version: 1, lideres: [{ sid: "abc" }] }));
  const z5 = await cache.obtener();
  assert.notEqual(z5, z1);
  assert.equal(construcciones, 2);
});

test("crearImagenesPuestas: deduplica lecturas simultáneas del mismo chat", async () => {
  let lecturas = 0;
  let soltar!: () => void;
  const barrera = new Promise<void>((r) => (soltar = r));
  const mensajes: MensajeDeChat[] = [
    {
      rol: "assistant",
      modelo: "modelo-x",
      texto: "![a](/tmp/a.png)\n![b](/tmp/b.png)\n![c](/tmp/c.png)",
      marcas: {},
    },
  ];
  const puesta = crearImagenesPuestas(async () => {
    lecturas++;
    await barrera;
    return mensajes;
  });
  const p = Promise.all([
    puesta("chat-1", "/tmp/a.png", async () => true),
    puesta("chat-1", "/tmp/b.png", async () => true),
    puesta("chat-1", "/tmp/c.png", async () => true),
  ]);
  await esperarHasta(() => lecturas === 1, "arrancó la lectura");
  soltar();
  const res = await p;
  assert.deepEqual(res, [true, true, true]);
  assert.equal(lecturas, 1, "tres imágenes paralelas del mismo chat leen el transcript una sola vez");
});

test("maquina-cliente: reutiliza conexiones TCP en /rpc (keep-alive) y reintenta si el servidor cerró un socket viejo", async () => {
  const SALUDO = { version: 1, protocolo: PROTOCOLO, huella: HUELLA, maquina: "pc" };
  let conexiones = 0;
  let llamadasRpc = 0;
  let ultimaSocketRpc: import("node:net").Socket | null = null;
  const srv = http.createServer((req, res) => {
    if (req.url?.startsWith("/eventos")) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("event: hola\nid: 1\ndata: 1\n\n");
      return;
    }
    ultimaSocketRpc = req.socket;
    const partes: Buffer[] = [];
    req.on("data", (b: Buffer) => partes.push(b));
    req.on("end", () => {
      const { canal, args } = JSON.parse(Buffer.concat(partes).toString("utf8")) as { canal: string; args: unknown[] };
      llamadasRpc++;
      const valor = canal === CANAL_SALUDO ? SALUDO : { ok: canal, args };
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, valor }));
    });
  });
  srv.keepAliveTimeout = 60_000;
  srv.on("connection", () => {
    conexiones++;
  });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.2", ok));
  after(() => new Promise<void>((ok) => (srv.close(() => ok()), srv.closeAllConnections())));
  const puerto = (srv.address() as { port: number }).port;

  const cliente = armarClienteMaquina({
    ip: "127.0.0.2",
    puerto,
    host: "pc.test",
    alEvento: () => {},
    latidoMs: 60_000,
    pausasMs: [20, 40],
  });
  after(() => cliente.cerrar());
  await esperarHasta(() => cliente.estado().acceso === "si", "saludo");

  // Varios pedidos secuenciales comparten el mismo socket keep-alive (1 SSE + 1 RPC = 2 conexiones totales).
  const conAntes = conexiones;
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(await cliente.pedir("imagen:leer", [`/f${i}.png`]), { ok: "imagen:leer", args: [`/f${i}.png`] });
  }
  assert.equal(conexiones, conAntes, "pedidos consecutivos de /rpc no abren conexiones TCP nuevas");
  assert.ok(llamadasRpc >= 5);

  // Si el servidor mata ese socket libre (simulando un corte o reinicio entre pedidos), el siguiente pedido reintenta en un socket nuevo y anda.
  assert.ok(ultimaSocketRpc);
  let cerrada = false;
  ultimaSocketRpc.once("close", () => {
    cerrada = true;
  });
  ultimaSocketRpc.destroy();
  await esperarHasta(() => cerrada, "socket cerrado");
  assert.deepEqual(await cliente.pedir("imagen:leer", ["/tras-corte.png"]), { ok: "imagen:leer", args: ["/tras-corte.png"] });
});

test("leerImagenConMtime: miniatura achica PNG grande con medidas originales, sin ancho entrega original y GIF nunca se achica", async () => {
  const rutaPng = path.join(tmp, "grande.png");
  const bytesPng = pngPrueba(1200, 675);
  writeFileSync(rutaPng, bytesPng);

  const mini = await leerImagenConMtime(rutaPng, { ancho: 640, conMeta: true });
  assert.ok(mini && "datos" in mini);
  // La que pese menos de las dos: una captura con ruido, en JPEG.
  assert.match(mini.tipo, /^image\/(png|jpeg)$/);
  assert.equal(mini.miniatura, true);
  assert.equal(mini.ancho, 1200);
  assert.equal(mini.alto, 675);
  assert.ok(Buffer.from(mini.datos, "base64").length < bytesPng.length * 0.7, "la miniatura pesa bastante menos que el original");

  // El visor pide sin `ancho`: recibe los bytes originales exactos y no viene marcada como miniatura.
  const orig = await leerImagenConMtime(rutaPng, { conMeta: true });
  assert.ok(orig && "datos" in orig);
  assert.equal(orig.miniatura, undefined);
  assert.equal(orig.ancho, 1200);
  assert.equal(orig.alto, 675);
  assert.equal(orig.datos, bytesPng.toString("base64"));

  // Un GIF nunca se convierte ni se achica (sigue siendo GIF con sus bytes exactos).
  const rutaGif = path.join(tmp, "anim.gif");
  const bytesGif = gifPrueba(1280, 720);
  writeFileSync(rutaGif, bytesGif);
  const gifMini = await leerImagenConMtime(rutaGif, { ancho: 640, conMeta: true });
  assert.ok(gifMini && "datos" in gifMini);
  assert.equal(gifMini.tipo, "image/gif");
  assert.equal(gifMini.miniatura, undefined);
  assert.equal(gifMini.ancho, 1280);
  assert.equal(gifMini.alto, 720);
  assert.equal(gifMini.datos, bytesGif.toString("base64"));
});

test("leerMedidaImagen: lee medidas desde la cabecera y respeta zona y secretos en Linux y Windows", async () => {
  const bytesPng = pngPrueba(800, 450);
  const casos = [
    {
      plat: "linux" as const,
      home: "/home/ana",
      ok: "/home/ana/fotos/captura.png",
      fuera: "/home/ana/.oculto/priv.png",
      secreto: "/home/ana/.ssh/id.png",
    },
    {
      plat: "win32" as const,
      home: "C:\\Users\\ana",
      ok: "C:\\Users\\ana\\Pictures\\captura.png",
      fuera: "D:\\Privado\\priv.png",
      secreto: "C:\\Users\\ana\\.ssh\\id.png",
    },
  ];
  for (const c of casos) {
    let lecturasCompletas = 0;
    const archivos: Record<string, Buffer> = { [c.ok]: bytesPng, [c.fuera]: bytesPng, [c.secreto]: bytesPng };
    const disco: Disco = {
      mostrable: async (r) => {
        if (!archivos[r]) throw new Error("no está");
        return esSecreto(r, []) ? null : r;
      },
      datos: async (r) => ({ archivo: true, tamano: archivos[r]!.length, mtimeMs: 1000 }),
      leer: async (r) => {
        lecturasCompletas++;
        return archivos[r]!;
      },
      cabecera: async (r, n = 16) => archivos[r]!.subarray(0, n),
    };
    const zona = await zonaRemota({ env: {}, home: c.home, plat: c.plat, registry: "/no/hay.json", tmps: [], real: async (r) => r });
    assert.deepEqual(await leerMedidaImagen(c.ok, { plataforma: c.plat, zona, disco }), [800, 450], `${c.plat} en zona`);
    assert.equal(lecturasCompletas, 0, `${c.plat}: leerMedidaImagen nunca lee el archivo entero`);
    assert.equal(await leerMedidaImagen(c.fuera, { plataforma: c.plat, zona, disco }), null, `${c.plat}: fuera de zona sin puesta`);
    assert.deepEqual(await leerMedidaImagen(c.fuera, { plataforma: c.plat, zona, disco, puesta: async () => true }), [800, 450], `${c.plat}: fuera de zona puesta por líder`);
    assert.equal(await leerMedidaImagen(c.secreto, { plataforma: c.plat, zona, disco, puesta: async () => true }), null, `${c.plat}: secreto nunca se lee`);
  }
});
