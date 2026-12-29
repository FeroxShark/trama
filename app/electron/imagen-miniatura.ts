// Miniaturas livianas y medidas de imagen en Node puro (sin Electron ni programas externos: corre igual en Linux y
// Windows, también en el motor sin ventana).
// - `medidaDeImagen`: lee ancho y alto del encabezado (PNG, JPEG, GIF, WebP, BMP) sin decodificar la imagen entera.
// - `miniaturaDeImagen`: achica un PNG o un JPEG al ancho pedido en un pool chico de worker_threads (no bloquea el bucle del motor ni
//   corre en serie cuando llegan varias fotos juntas) y lo guarda en memoria y en disco. Sale JPEG o PNG, lo que pese menos.
// - Un GIF conserva su formato y animación, salvo que se pida `cuadro`: ahí va el primero, y la animación se pide aparte.
// - Un WebP no se achica: leerlo en Node puro sería un lector de video entero. Va como está (ya viene apretado).
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { Worker } from "node:worker_threads";
import { createHash } from "node:crypto";
import type { DiscoImagenes } from "./imagen-disco.ts";
import { cuadroDeGif } from "./imagen-gif.ts";
import { armarJpeg, planosDeJpeg } from "./imagen-jpeg.ts";

/** Tope de píxeles para decodificar un PNG (protege contra bombas de descompresión). */
const PIXELES_MAX = 50_000_000;
/** Sólo vale mandar miniatura si ahorra al menos un 15 % sobre el original. */
const AHORRO_MIN = 0.85;
/** Cuántos hilos de worker_threads como máximo para achicar varias fotos a la vez. */
const WORKERS_MAX = 3;
/** Tiempo quieto tras el cual se cierra un worker libre para no retener RAM. */
const IDLE_WORKER_MS = 60_000;

/** ¿La orientación EXIF (5 a 8) la muestra girada un cuarto de vuelta? El navegador la respeta. */
function giradaPorExif(s: Buffer): boolean {
  if (s.toString("latin1", 0, 6) !== "Exif\0\0") return false;
  const t = s.subarray(6);
  const le = t.toString("latin1", 0, 2) === "II";
  const u16 = (p: number) => (le ? t.readUInt16LE(p) : t.readUInt16BE(p));
  try {
    const ifd = le ? t.readUInt32LE(4) : t.readUInt32BE(4);
    for (let k = 0, n = u16(ifd); k < n; k++) {
      const e = ifd + 2 + k * 12;
      if (u16(e) === 0x0112) return u16(e + 8) >= 5 && u16(e + 8) <= 8;
    }
  } catch {
    /* cortado o roto: sin girar */
  }
  return false;
}

/** Ancho y alto como se ve, según el encabezado; `null` si no se entiende o está cortado. */
export function medidaDeImagen(b: Buffer, tipo: string): [number, number] | null {
  let m: [number, number] | null = null;
  try {
    if (tipo === "image/png") m = [b.readUInt32BE(16), b.readUInt32BE(20)];
    else if (tipo === "image/gif") m = [b.readUInt16LE(6), b.readUInt16LE(8)];
    else if (tipo === "image/bmp") m = b.readUInt32LE(14) === 12 ? [b.readUInt16LE(18), b.readUInt16LE(20)] : [b.readInt32LE(18), Math.abs(b.readInt32LE(22))];
    else if (tipo === "image/webp") {
      const clase = b.toString("latin1", 12, 16);
      if (clase === "VP8X") m = [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
      else if (clase === "VP8L") m = [(b.readUInt32LE(21) & 0x3fff) + 1, ((b.readUInt32LE(21) >>> 14) & 0x3fff) + 1];
      else if (clase === "VP8 ") m = [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    } else if (tipo === "image/jpeg") {
      let i = 2;
      let girada = false;
      while (i + 4 < b.length) {
        if (b[i] !== 0xff) return null;
        const marca = b.readUInt8(i + 1);
        if (marca === 0xff) {
          i++;
          continue;
        }
        // Marcadores sin largo (RST0..RST7, SOI, EOI, TEM).
        if (marca === 0xd8 || marca === 0xd9 || marca === 0x01 || (marca >= 0xd0 && marca <= 0xd7)) {
          i += 2;
          continue;
        }
        if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) {
          if (i + 8 < b.length) m = girada ? [b.readUInt16BE(i + 5), b.readUInt16BE(i + 7)] : [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
          break;
        }
        const largo = b.readUInt16BE(i + 2);
        if (largo < 2) return null;
        if (marca === 0xe1) girada ||= giradaPorExif(b.subarray(i + 4, i + 2 + largo));
        i += 2 + largo;
      }
    }
  } catch {
    return null;
  }
  return m && m[0] > 0 && m[1] > 0 ? m : null;
}

/** Cuántos bytes hace falta leer del comienzo del archivo para conocer las medidas. */
export const BYTES_MEDIDA = 64 * 1024;

const CANALES: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

type Achicada = { datos: Buffer; ancho: number; alto: number; /** Los puntos en RGB, si se pidieron y no hay transparencia. */ rgb?: Buffer };
type Zlib = { crc32: typeof crc32; deflateSync: typeof deflateSync; inflateSync: typeof inflateSync };

/** Cabecera IHDR mínima de un PNG (null si no sirve o es entrelazado). */
function leerIhdr(b: Buffer): { ancho: number; alto: number; bits: number; color: number } | null {
  if (b.length < 33) return null;
  if (b.toString("latin1", 12, 16) !== "IHDR") return null;
  if (b.readUInt32BE(8) < 13 || b[28] !== 0) return null;
  const ancho = b.readUInt32BE(16);
  const alto = b.readUInt32BE(20);
  const bits = b[24]!;
  const color = b[25]!;
  const canales = CANALES[color];
  if (!ancho || !alto || !canales || ancho * alto > PIXELES_MAX) return null;
  if (![1, 2, 4, 8, 16].includes(bits) || (bits < 8 && canales > 1)) return null;
  return { ancho, alto, bits, color };
}

/**
 * El único achicador de PNG (`null`: no se entiende, o ya entra en `maxLado`). Corre en un hilo aparte, armado con el
 * texto de esta misma función, o acá si no hay hilos: por eso no usa nada de afuera (lo de zlib le llega en `z`).
 */
export function achicarPng(b: Buffer, maxLado: number, z: Zlib, pide: { /** Aunque ya entre en `maxLado`. */ aunqueEntre?: boolean; rgb?: boolean } = {}): Achicada | null {
  const PIXELES_MAX = 50_000_000;
  const CANALES: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const trozo = (tipo: string, datos: Buffer): Buffer => {
    const t = Buffer.allocUnsafe(datos.length + 12);
    t.writeUInt32BE(datos.length, 0);
    t.write(tipo, 4, 4, "latin1");
    datos.copy(t, 8);
    t.writeUInt32BE(z.crc32(t.subarray(4, t.length - 4)), t.length - 4);
    return t;
  };
  let ancho = 0, alto = 0, bits = 0, color = 0;
  let paleta: Buffer | null = null, trans: Buffer | null = null;
  const idat: Buffer[] = [];
  for (let i = 8; i + 8 <= b.length; ) {
    const largo = b.readUInt32BE(i);
    const tipo = b.toString("latin1", i + 4, i + 8);
    const d = b.subarray(i + 8, i + 8 + largo);
    if (d.length < largo) return null;
    if (tipo === "IHDR") {
      if (largo < 13 || d[12] !== 0) return null;
      ancho = d.readUInt32BE(0);
      alto = d.readUInt32BE(4);
      bits = d[8]!;
      color = d[9]!;
    } else if (tipo === "PLTE") paleta = d;
    else if (tipo === "tRNS") trans = d;
    else if (tipo === "IDAT") idat.push(d);
    else if (tipo === "IEND") break;
    i += 12 + largo;
  }
  const canales = CANALES[color];
  if (!ancho || !alto || !canales || ancho * alto > PIXELES_MAX || ![1, 2, 4, 8, 16].includes(bits) || (bits < 8 && canales > 1) || (color === 3 && (!paleta || bits === 16))) {
    return null;
  }
  if (ancho <= maxLado && alto <= maxLado && !pide.aunqueEntre) return null;
  const escala = Math.min(1, maxLado / Math.max(ancho, alto));
  const W = Math.max(1, Math.round(ancho * escala));
  const H = Math.max(1, Math.round(alto * escala));
  const renglon = Math.ceil((ancho * canales * bits) / 8);
  let crudo: Buffer;
  try {
    crudo = z.inflateSync(Buffer.concat(idat), { maxOutputLength: (renglon + 1) * alto });
  } catch {
    return null;
  }
  if (crudo.length < (renglon + 1) * alto) return null;

  const conAlfa = color === 4 || color === 6 || (color === 3 && !!trans);
  const sal = conAlfa ? 4 : 3;
  const paso = Math.max(1, (canales * bits) >> 3);
  const byte = bits === 16 ? 2 : 1;
  const tope = (1 << Math.min(bits, 8)) - 1;
  const suma = new Float64Array(W * 5);
  const tramo = W * sal + 1;
  const salida = Buffer.allocUnsafe(tramo * H);
  let row = new Uint8Array(renglon);
  let prev = new Uint8Array(renglon);
  const xFin = new Int32Array(W);
  for (let X = 0; X < W; X++) xFin[X] = Math.floor(((X + 1) * ancho) / W);

  let y = 0;
  for (let Y = 0; Y < H; Y++) {
    const hasta = Math.floor(((Y + 1) * alto) / H);
    suma.fill(0);
    for (; y < hasta; y++) {
      const base = y * (renglon + 1);
      const f = crudo[base]!;
      if (f > 4) return null;
      const off = base + 1;
      if (f === 0) {
        row.set(crudo.subarray(off, off + renglon));
      } else if (f === 1) {
        for (let i = 0; i < paso; i++) row[i] = crudo[off + i]!;
        for (let i = paso; i < renglon; i++) row[i] = (crudo[off + i]! + row[i - paso]!) & 255;
      } else if (f === 2) {
        for (let i = 0; i < renglon; i++) row[i] = (crudo[off + i]! + prev[i]!) & 255;
      } else if (f === 3) {
        for (let i = 0; i < paso; i++) row[i] = (crudo[off + i]! + (prev[i]! >> 1)) & 255;
        for (let i = paso; i < renglon; i++) row[i] = (crudo[off + i]! + ((row[i - paso]! + prev[i]!) >> 1)) & 255;
      } else {
        for (let i = 0; i < paso; i++) row[i] = (crudo[off + i]! + prev[i]!) & 255;
        for (let i = paso; i < renglon; i++) {
          const a = row[i - paso]!, u = prev[i]!, c = prev[i - paso]!;
          const p = a + u - c;
          const pa = p >= a ? p - a : a - p;
          const pb = p >= u ? p - u : u - p;
          const pc = p >= c ? p - c : c - p;
          row[i] = (crudo[off + i]! + (pa <= pb && pa <= pc ? a : pb <= pc ? u : c)) & 255;
        }
      }
      const swap = prev;
      prev = row;
      row = swap;
      if (bits === 8 && color === 2) {
        let X = 0, lim = xFin[0]!;
        for (let x = 0, p = 0; x < ancho; x++, p += 3) {
          if (x >= lim) lim = xFin[++X]!;
          const s = X * 5;
          suma[s]! += prev[p]!;
          suma[s + 1]! += prev[p + 1]!;
          suma[s + 2]! += prev[p + 2]!;
          suma[s + 4]! += 1;
        }
      } else if (bits === 8 && color === 6) {
        let X = 0, lim = xFin[0]!;
        for (let x = 0, p = 0; x < ancho; x++, p += 4) {
          if (x >= lim) lim = xFin[++X]!;
          const s = X * 5, a = prev[p + 3]!;
          suma[s]! += prev[p]! * a;
          suma[s + 1]! += prev[p + 1]! * a;
          suma[s + 2]! += prev[p + 2]! * a;
          suma[s + 3]! += a;
          suma[s + 4]! += 1;
        }
      } else {
        let X = 0, lim = xFin[0]!;
        for (let x = 0; x < ancho; x++) {
          if (x >= lim) lim = xFin[++X]!;
          const k = bits < 8 ? (prev[(x * bits) >> 3]! >> (8 - bits - ((x * bits) & 7))) & tope : prev[x * paso]!;
          let R = k, G = k, B = k, A = 255;
          if (color === 3) {
            R = paleta![k * 3] ?? 0;
            G = paleta![k * 3 + 1] ?? 0;
            B = paleta![k * 3 + 2] ?? 0;
            if (trans) A = trans[k] ?? 255;
          } else if (canales < 3) {
            if (bits < 8) R = G = B = Math.floor((k * 255) / tope);
            if (canales === 2) A = prev[x * paso + byte]!;
          } else {
            G = prev[x * paso + byte]!;
            B = prev[x * paso + 2 * byte]!;
            if (canales === 4) A = prev[x * paso + 3 * byte]!;
          }
          const s = X * 5;
          if (conAlfa) {
            suma[s]! += R * A;
            suma[s + 1]! += G * A;
            suma[s + 2]! += B * A;
            suma[s + 3]! += A;
            suma[s + 4]! += 1;
          } else {
            suma[s]! += R;
            suma[s + 1]! += G;
            suma[s + 2]! += B;
            suma[s + 4]! += 1;
          }
        }
      }
    }
    const rowOut = Y * tramo;
    salida[rowOut] = 0;
    if (conAlfa) {
      for (let X = 0; X < W; X++) {
        const s = X * 5, o = rowOut + 1 + X * 4, A = suma[s + 3]!, n = suma[s + 4]!;
        if (A) {
          salida[o] = Math.floor(suma[s]! / A + 0.5);
          salida[o + 1] = Math.floor(suma[s + 1]! / A + 0.5);
          salida[o + 2] = Math.floor(suma[s + 2]! / A + 0.5);
        } else {
          salida[o] = 0;
          salida[o + 1] = 0;
          salida[o + 2] = 0;
        }
        salida[o + 3] = n ? Math.floor(A / n + 0.5) : 0;
      }
    } else {
      for (let X = 0; X < W; X++) {
        const s = X * 5, o = rowOut + 1 + X * 3, n = suma[s + 4]! || 1;
        salida[o] = Math.floor(suma[s]! / n + 0.5);
        salida[o + 1] = Math.floor(suma[s + 1]! / n + 0.5);
        salida[o + 2] = Math.floor(suma[s + 2]! / n + 0.5);
      }
    }
  }
  let rgb: Buffer | undefined;
  if (pide.rgb && !conAlfa) {
    rgb = Buffer.allocUnsafe(W * H * 3);
    for (let Y = 0; Y < H; Y++) salida.copy(rgb, Y * W * 3, Y * tramo + 1, (Y + 1) * tramo);
  }
  for (let Y = H - 1; Y >= 0; Y--) {
    const cur = Y * tramo;
    salida[cur] = 2;
    if (Y) {
      const up = (Y - 1) * tramo;
      for (let i = 1; i < tramo; i++) salida[cur + i] = (salida[cur + i]! - salida[up + i]!) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, conAlfa ? 6 : 2, 0, 0, 0], 8);
  const comp = z.deflateSync(salida, { level: 3 });
  return { datos: Buffer.concat([b.subarray(0, 8), trozo("IHDR", ihdr), trozo("IDAT", comp), trozo("IEND", Buffer.alloc(0))]), ancho: W, alto: H, ...(rgb ? { rgb } : {}) };
}

type Liviana = { tipo: string; datos: Uint8Array; seMueve?: boolean };
type Piezas = { achicarPng: typeof achicarPng; planosDeJpeg: typeof planosDeJpeg; armarJpeg: typeof armarJpeg; cuadroDeGif: typeof cuadroDeGif; z: Zlib };

/** La versión liviana de `b`, del tipo que sea. Corre en el hilo, armada con su texto: lo que usa le llega en `h`. */
export function aliviar(b: Buffer, tipo: string, maxLado: number, h: Piezas): Liviana | null {
  const CALIDAD = 78;
  if (tipo === "image/jpeg") {
    const m = h.planosDeJpeg(b, maxLado);
    return m && { tipo, datos: h.armarJpeg(m, CALIDAD, m.extra) };
  }
  let png = b;
  let seMueve = false;
  if (tipo === "image/gif") {
    const c = h.cuadroDeGif(b);
    if (!c) return null;
    seMueve = c.seMueve;
    // Como PNG sin apretar: así lo achica el mismo de siempre.
    const n = c.opaco ? 3 : 4;
    const crudo = Buffer.alloc((c.ancho * n + 1) * c.alto);
    for (let y = 0, i = 0, o = 0; y < c.alto; y++) {
      o++;
      for (let x = 0; x < c.ancho; x++, i += 4) for (let k = 0; k < n; k++) crudo[o++] = c.rgba[i + k]!;
    }
    const trozo = (t: string, d: Buffer) => {
      const x = Buffer.alloc(d.length + 12);
      x.writeUInt32BE(d.length, 0);
      x.write(t, 4, 4, "latin1");
      d.copy(x, 8);
      return x;
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(c.ancho, 0);
    ihdr.writeUInt32BE(c.alto, 4);
    ihdr.set([8, c.opaco ? 2 : 6, 0, 0, 0], 8);
    png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), trozo("IHDR", ihdr), trozo("IDAT", h.z.deflateSync(crudo, { level: 1 })), trozo("IEND", Buffer.alloc(0))]);
  } else if (tipo !== "image/png") return null;
  const r = h.achicarPng(png, maxLado, h.z, { aunqueEntre: true, rgb: true });
  if (!r) return null;
  const sale: Liviana = { tipo: "image/png", datos: r.datos, ...(seMueve ? { seMueve } : {}) };
  if (!r.rgb) return sale;
  // Con el color entero (4:4:4): en una captura, las letras de color se ensucian a la mitad.
  const n = r.ancho * r.alto;
  const m = { ancho: r.ancho, alto: r.alto, cAncho: r.ancho, cAlto: r.alto, y: new Uint8Array(n), cb: new Uint8Array(n), cr: new Uint8Array(n) };
  for (let i = 0; i < n; i++) {
    const R = r.rgb[i * 3]!, G = r.rgb[i * 3 + 1]!, B = r.rgb[i * 3 + 2]!;
    m.y[i] = 0.299 * R + 0.587 * G + 0.114 * B + 0.5;
    m.cb[i] = Math.min(255, 128.5 - 0.168736 * R - 0.331264 * G + 0.5 * B);
    m.cr[i] = Math.min(255, 128.5 + 0.5 * R - 0.418688 * G - 0.081312 * B);
  }
  const jpeg = h.armarJpeg(m, CALIDAD);
  // Un dibujo liso pesa menos en PNG y queda exacto.
  return jpeg.length < r.datos.length * 0.8 ? { ...sale, tipo: "image/jpeg", datos: jpeg } : sale;
}

// --- Pool chico de worker_threads (data URL ESM: funciona igual en tests .ts, dist-electron .js, asar, Linux y Windows) ---
export const CODIGO_HILO = `
import { parentPort } from "node:worker_threads";
import { crc32, deflateSync, inflateSync } from "node:zlib";
const piezas = { achicarPng: ${achicarPng.toString()}, planosDeJpeg: ${planosDeJpeg.toString()}, armarJpeg: ${armarJpeg.toString()}, cuadroDeGif: ${cuadroDeGif.toString()}, z: { crc32, deflateSync, inflateSync } };
const aliviar = ${aliviar.toString()};
parentPort.on("message", ({ id, u8, tipo, maxLado }) => {
  try {
    const r = aliviar(Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength), tipo, maxLado, piezas);
    if (!r) return void parentPort.postMessage({ id, r: null });
    const copia = new Uint8Array(r.datos);
    parentPort.postMessage({ id, r: { ...r, datos: copia } }, [copia.buffer]);
  } catch {
    parentPort.postMessage({ id, r: null });
  }
});
`;

const URL_WORKER = new URL(`data:text/javascript;base64,${Buffer.from(CODIGO_HILO, "utf8").toString("base64")}`);

/** Sin hilos: acá mismo. */
async function aliviarAca(b: Buffer, tipo: string, maxLado: number): Promise<Liviana | null> {
  try {
    return aliviar(b, tipo, maxLado, { achicarPng, planosDeJpeg, armarJpeg, cuadroDeGif, z: { crc32, deflateSync, inflateSync } });
  } catch {
    return null;
  }
}

type Obrero = { w: Worker; ocupado: boolean; reloj?: NodeJS.Timeout };
type PedidoWorker = { b: Buffer; tipo: string; maxLado: number; ok: (r: Liviana | null) => void };

const obreros: Obrero[] = [];
const colaWorkers: PedidoWorker[] = [];
let seqWorker = 0;

function despacharWorker() {
  if (!colaWorkers.length) return;
  let libre = obreros.find((o) => !o.ocupado);
  if (!libre && obreros.length < WORKERS_MAX) {
    try {
      const w = new Worker(URL_WORKER);
      w.unref();
      libre = { w, ocupado: false };
      obreros.push(libre);
      w.on("exit", () => {
        const k = obreros.indexOf(libre!);
        if (k >= 0) obreros.splice(k, 1);
      });
    } catch {
      const p = colaWorkers.shift()!;
      void aliviarAca(p.b, p.tipo, p.maxLado).then(p.ok, () => p.ok(null));
      return;
    }
  }
  if (!libre) return;
  const p = colaWorkers.shift()!;
  libre.ocupado = true;
  if (libre.reloj) {
    clearTimeout(libre.reloj);
    libre.reloj = undefined;
  }
  const id = ++seqWorker;
  const terminar = (res: Liviana | null) => {
    libre!.w.off("message", alMensaje);
    libre!.w.off("error", alError);
    libre!.ocupado = false;
    p.ok(res);
    if (colaWorkers.length) despacharWorker();
    else {
      libre!.reloj = setTimeout(() => {
        if (libre && !libre.ocupado) {
          const k = obreros.indexOf(libre);
          if (k >= 0) obreros.splice(k, 1);
          void libre.w.terminate().catch(() => {});
        }
      }, IDLE_WORKER_MS);
      libre!.reloj.unref();
    }
  };
  const alMensaje = (m: { id: number; r: Liviana | null }) => {
    if (m.id === id) terminar(m.r);
  };
  const alError = () => {
    const k = obreros.indexOf(libre!);
    if (k >= 0) obreros.splice(k, 1);
    void aliviarAca(p.b, p.tipo, p.maxLado).then(p.ok, () => p.ok(null));
    despacharWorker();
  };
  libre.w.on("message", alMensaje);
  libre.w.once("error", alError);
  // Se copia el slice justo de la imagen (un Buffer pooled de Node comparte su ArrayBuffer).
  const u8 = new Uint8Array(p.b.length);
  u8.set(p.b);
  libre.w.postMessage({ id, u8, tipo: p.tipo, maxLado: p.maxLado }, [u8.buffer]);
}

function aliviarEnHilo(b: Buffer, tipo: string, maxLado: number): Promise<Liviana | null> {
  return new Promise((ok) => {
    colaWorkers.push({ b, tipo, maxLado, ok });
    despacharWorker();
  });
}

/** Opcional (Electron todo-en-uno): achica JPEG/WebP/BMP con `nativeImage` sin importar Electron acá. */
export type AchicadorExterno = (b: Buffer, tipo: string, maxLado: number) => { tipo: string; datos: Buffer } | null;
let achicadorExterno: AchicadorExterno | null = null;
export const ponerAchicadorMiniatura = (fn: AchicadorExterno | null) => void (achicadorExterno = fn);

/** Caché chica en RAM del host para miniaturas ya generadas (por clave `ruta\0mtime\0maxLado`). */
const MINI_CACHE_MAX_ENTRADAS = 64;
const MINI_CACHE_MAX_BYTES = 16 * 1024 * 1024;
type MiniLista = { tipo: string; datos: Buffer; /** Es el primer cuadro de algo que se mueve. */ animada?: true } | null;
const cacheMini = new Map<string, { val: MiniLista; bytes: number }>();
const enVueloMini = new Map<string, Promise<MiniLista>>();
let bytesMini = 0;

function guardarMini(clave: string, val: MiniLista) {
  const prev = cacheMini.get(clave);
  if (prev) {
    cacheMini.delete(clave);
    bytesMini = Math.max(0, bytesMini - prev.bytes);
  }
  const bytes = val ? val.datos.length : 64;
  if (bytes > MINI_CACHE_MAX_BYTES) return;
  while (cacheMini.size >= MINI_CACHE_MAX_ENTRADAS || (cacheMini.size > 0 && bytesMini + bytes > MINI_CACHE_MAX_BYTES)) {
    const vieja = cacheMini.keys().next().value;
    if (vieja === undefined) break;
    const e = cacheMini.get(vieja);
    cacheMini.delete(vieja);
    if (e) bytesMini = Math.max(0, bytesMini - e.bytes);
  }
  cacheMini.set(clave, { val, bytes });
  bytesMini += bytes;
}

/** Tope de lo guardado en disco: unas 1500 miniaturas. */
export const DISCO_MINIATURAS_MAX = 120 * 1024 * 1024;
/** Cambia si cambia cómo se achica: lo guardado de antes deja de servir y se va solo. */
const VERSION = "1";
/** Una imagen que ya entra pero pesa más que esto igual se aliviana. */
const PESADA = 250 * 1024;
/** Un GIF más liviano que esto va entero: el primer cuadro no ahorra nada. */
const GIF_LIVIANO = 200 * 1024;

/**
 * Dónde quedan entre un arranque y otro (lo pone el motor). La clave sale de los bytes de la imagen, que hubo que poder leer: lo guardado
 * no dice de qué ruta es ni deja ver una que cambió o que ya no se puede pedir.
 */
let disco: DiscoImagenes | null = null;
export const ponerDiscoMiniaturas = (d: DiscoImagenes | null) => void (disco = d);

/**
 * Miniatura liviana de `b` si conviene (mismo aspecto, lado más largo ≤ `maxLado` y ahorra ≥ 15 %); `null` si conviene mandar el original.
 * Nunca agranda. Un GIF queda intacto salvo con `cuadro`, que da el primero (con `animada` si hay más). `sinDisco`: que no quede guardada.
 */
export async function miniaturaDeImagen(
  b: Buffer,
  tipo: string,
  maxLado: number,
  claveCache?: string,
  pide: { cuadro?: boolean; sinDisco?: boolean } = {},
): Promise<MiniLista> {
  if (!Number.isFinite(maxLado) || maxLado < 64 || (tipo === "image/gif" && (!pide.cuadro || b.length < GIF_LIVIANO))) return null;
  if (claveCache && tipo === "image/gif") claveCache += "\0cuadro";
  if (claveCache) {
    const ya = cacheMini.get(claveCache);
    if (ya) {
      cacheMini.delete(claveCache);
      cacheMini.set(claveCache, ya);
      return ya.val;
    }
    const vuelo = enVueloMini.get(claveCache);
    if (vuelo) return vuelo;
  }
  const hacer = async (): Promise<MiniLista> => {
    const m = medidaDeImagen(b, tipo);
    const entra = !!m && m[0] <= maxLado && m[1] <= maxLado;
    if (!m || (entra && b.length < PESADA)) return null;
    if (tipo === "image/png" ? !leerIhdr(b) : tipo !== "image/jpeg" && tipo !== "image/gif") {
      const r = tipo !== "image/png" && !entra ? achicadorExterno?.(b, tipo, maxLado) : null;
      return r && r.datos.length < b.length * AHORRO_MIN ? r : null;
    }
    const clave = disco && !pide.sinDisco ? `${VERSION}\0${createHash("sha256").update(b).digest("hex")}\0${maxLado}` : null;
    const g = clave ? await disco!.leer(clave) : null;
    // `mtime` 1: se mueve (el almacén es el de las imágenes de otra máquina, que ahí anota la fecha).
    if (g) return { tipo: g.tipo, datos: Buffer.from(g.datos, "base64"), ...(g.mtime === 1 ? { animada: true as const } : {}) };
    const r = await aliviarEnHilo(b, tipo, maxLado);
    if (!r || r.datos.length >= b.length * AHORRO_MIN) return null;
    const datos = Buffer.from(r.datos.buffer, r.datos.byteOffset, r.datos.byteLength);
    if (clave) void disco!.guardar(clave, { mtime: r.seMueve ? 1 : 0, tipo: r.tipo, datos: datos.toString("base64") });
    return { tipo: r.tipo, datos, ...(r.seMueve ? { animada: true as const } : {}) };
  };
  const prom = hacer().then((val) => {
    if (claveCache) guardarMini(claveCache, val);
    return val;
  });
  if (claveCache) {
    enVueloMini.set(claveCache, prom);
    void prom.finally(() => {
      if (enVueloMini.get(claveCache) === prom) enVueloMini.delete(claveCache);
    });
  }
  return prom;
}
