// Las fotos de una pregunta del tablero (`--imagen`, `--opcion-imagen`): mirar que la ruta sea una imagen de verdad y dejar una COPIA
// achicada en `$TABLERO_DIR/imagenes/` (la original puede borrarse o vivir en un worktree que desaparece). La misma regla está en
// motor/bin/tablero: las pruebas comparan la salida de los dos (tests/tablero-fotos.test.ts).
// Sin programas de afuera ni dependencias: un PNG (una captura) se achica acá mismo; los demás formatos se copian como están si no pesan de más.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { deflateSync, inflateSync } from "node:zlib";
import { tipoPorBytes } from "../imagen-ruta.ts";

export const CARPETA_FOTOS = "imagenes";
/** Lo más que se lee, lo más que se guarda y el lado más largo de la copia. */
export const ENTRADA_MAX = 20 * 1024 * 1024;
export const COPIA_MAX = 3 * 1024 * 1024;
export const LADO_MAX = 1600;
const LADO_MIN = 400;
const PIXELES_MAX = 50_000_000;

/** `12-a-1f2e3d4c5b6a.png`: el item, la opción (`p` = la pregunta entera) y la huella del original. */
export const NOMBRE_FOTO = /^\d+-[a-z]-[0-9a-f]{12}\.(?:png|jpg|gif|webp|bmp)$/;
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp" };

export type FotoLista = { datos: Buffer; ext: string; ancho: number; alto: number; huella: string };
export class ErrorFoto extends Error {}

/** Ancho y alto según el encabezado; `null` si no se entiende. */
export function medidaDe(b: Buffer, tipo: string): [number, number] | null {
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
      while (i < b.length) {
        if (b[i] !== 0xff) return null;
        const marca = b.readUInt8(i + 1);
        if (marca === 0xff) {
          i++;
          continue;
        }
        if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) {
          m = [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
          break;
        }
        i += 2 + b.readUInt16BE(i + 2);
      }
    }
  } catch {
    return null; // se cortó antes del dato
  }
  return m && m[0] > 0 && m[1] > 0 ? m : null;
}

const CANALES: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Un PNG achicado a `lado` px de lado más largo (promedio por área), o `null` si no se puede leer (entrelazado, roto). */
export function achicarPng(b: Buffer, lado: number): { datos: Buffer; ancho: number; alto: number } | null {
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
      [ancho, alto, bits, color] = [d.readUInt32BE(0), d.readUInt32BE(4), d[8]!, d[9]!];
    } else if (tipo === "PLTE") paleta = d;
    else if (tipo === "tRNS") trans = d;
    else if (tipo === "IDAT") idat.push(d);
    else if (tipo === "IEND") break;
    i += 12 + largo;
  }
  const canales = CANALES[color];
  if (!ancho || !alto || !canales || ![1, 2, 4, 8, 16].includes(bits) || (bits < 8 && canales > 1) || (color === 3 && (!paleta || bits === 16))) return null;
  const renglon = Math.ceil((ancho * canales * bits) / 8);
  let crudo: Buffer;
  try {
    crudo = inflateSync(Buffer.concat(idat), { maxOutputLength: (renglon + 1) * alto });
  } catch {
    return null;
  }
  if (crudo.length < (renglon + 1) * alto) return null;
  const escala = Math.min(1, lado / Math.max(ancho, alto));
  const W = Math.max(1, Math.floor(ancho * escala + 0.5)), H = Math.max(1, Math.floor(alto * escala + 0.5));
  const conAlfa = color === 4 || color === 6 || (color === 3 && !!trans);
  const sal = conAlfa ? 4 : 3;
  const paso = Math.max(1, (canales * bits) >> 3);
  const byte = bits === 16 ? 2 : 1;
  const tope = (1 << Math.min(bits, 8)) - 1;
  const suma = new Float64Array(W * 5);
  const tramo = W * sal + 1;
  const salida = Buffer.alloc(tramo * H);
  let previo = new Uint8Array(renglon);
  let y = 0;
  for (let Y = 0; Y < H; Y++) {
    const hasta = Math.floor(((Y + 1) * alto) / H);
    suma.fill(0);
    for (; y < hasta; y++) {
      const base = y * (renglon + 1);
      const f = crudo[base]!;
      if (f > 4) return null;
      const r = new Uint8Array(renglon);
      for (let i = 0; i < renglon; i++) {
        const a = i >= paso ? r[i - paso]! : 0;
        const u = previo[i]!;
        let p = 0;
        if (f === 1) p = a;
        else if (f === 2) p = u;
        else if (f === 3) p = (a + u) >> 1;
        else if (f === 4) {
          const c = i >= paso ? previo[i - paso]! : 0;
          const pa = Math.abs(u - c), pb = Math.abs(a - c), pc = Math.abs(a + u - 2 * c);
          p = pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
        }
        r[i] = crudo[base + 1 + i]! + p;
      }
      previo = r;
      let X = 0, corte = Math.floor(ancho / W);
      for (let x = 0; x < ancho; x++) {
        if (x >= corte) corte = Math.floor(((++X + 1) * ancho) / W);
        const k = bits < 8 ? (r[(x * bits) >> 3]! >> (8 - bits - ((x * bits) & 7))) & tope : r[x * paso]!;
        let R = k, G = k, B = k, A = 255;
        if (color === 3) {
          [R, G, B] = [paleta![k * 3] ?? 0, paleta![k * 3 + 1] ?? 0, paleta![k * 3 + 2] ?? 0];
          if (trans) A = trans[k] ?? 255;
        } else if (canales < 3) {
          if (bits < 8) R = G = B = Math.floor((k * 255) / tope);
          if (canales === 2) A = r[x * paso + byte]!;
        } else {
          G = r[x * paso + byte]!;
          B = r[x * paso + 2 * byte]!;
          if (canales === 4) A = r[x * paso + 3 * byte]!;
        }
        const s = X * 5;
        suma[s]! += R * A;
        suma[s + 1]! += G * A;
        suma[s + 2]! += B * A;
        suma[s + 3]! += A;
        suma[s + 4]! += 1;
      }
    }
    for (let X = 0; X < W; X++) {
      const s = X * 5, o = Y * tramo + 1 + X * sal, A = suma[s + 3]!;
      for (let c = 0; c < 3; c++) salida[o + c] = A ? Math.floor(suma[s + c]! / A + 0.5) : 0;
      if (conAlfa) salida[o + 3] = Math.floor(A / suma[s + 4]! + 0.5);
    }
  }
  // Cada renglón como la diferencia con el de arriba (filtro 2), que comprime bien una captura. De abajo hacia arriba, para no pisar el de arriba.
  for (let Y = H - 1; Y >= 0; Y--) {
    salida[Y * tramo] = 2;
    if (Y) for (let i = 1; i < tramo; i++) salida[Y * tramo + i] = salida[Y * tramo + i]! - salida[(Y - 1) * tramo + i]!;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, conAlfa ? 6 : 2, 0, 0, 0], 8);
  return { datos: Buffer.concat([b.subarray(0, 8), trozo("IHDR", ihdr), trozo("IDAT", deflateSync(salida, { level: 9 })), trozo("IEND", Buffer.alloc(0))]), ancho: W, alto: H };
}

const TABLA_CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

/** Un trozo de PNG: largo, tipo, datos y CRC. */
export function trozo(tipo: string, datos: Buffer): Buffer {
  const t = Buffer.concat([Buffer.alloc(4), Buffer.from(tipo, "latin1"), datos, Buffer.alloc(4)]);
  t.writeUInt32BE(datos.length, 0);
  let c = 0xffffffff;
  for (let i = 4; i < t.length - 4; i++) c = TABLA_CRC[(c ^ t[i]!) & 255]! ^ (c >>> 8);
  t.writeUInt32BE((c ^ 0xffffffff) >>> 0, t.length - 4);
  return t;
}

/** La foto de `ruta` lista para guardar. Tira `ErrorFoto` con el motivo si no sirve: nunca sigue un enlace ni un `..`. */
export function prepararFoto(ruta: string, home: string): FotoLista {
  const r = ruta.startsWith("~/") ? path.join(home, ruta.slice(2)) : ruta;
  if (ruta.split(/[\\/]/).includes("..")) throw new ErrorFoto(`la ruta de la foto no puede llevar «..»: ${ruta}`);
  let b: Buffer;
  try {
    const s = lstatSync(r);
    if (s.isSymbolicLink()) throw new ErrorFoto(`la foto es un enlace; pasá el archivo de verdad: ${ruta}`);
    if (!s.isFile()) throw new ErrorFoto(`la foto no es un archivo: ${ruta}`);
    if (s.size > ENTRADA_MAX) throw new ErrorFoto(`la foto pesa más de ${ENTRADA_MAX >> 20} MB: ${ruta}`);
    b = readFileSync(r);
  } catch (e) {
    throw e instanceof ErrorFoto ? e : new ErrorFoto(`no pude leer la foto: ${ruta}`);
  }
  const tipo = tipoPorBytes(b);
  if (!tipo) throw new ErrorFoto(`no es una imagen (PNG, JPG, WebP, GIF o BMP): ${ruta}`);
  const m = medidaDe(b, tipo);
  if (!m || m[0] * m[1] > PIXELES_MAX) throw new ErrorFoto(`la foto está dañada o es demasiado grande: ${ruta}`);
  let copia: { datos: Buffer; ancho: number; alto: number } = { datos: b, ancho: m[0], alto: m[1] };
  if (tipo === "image/png")
    for (let lado = LADO_MAX; lado >= LADO_MIN && (Math.max(copia.ancho, copia.alto) > LADO_MAX || copia.datos.length > COPIA_MAX); lado = Math.floor(lado * 0.75)) {
      const x = achicarPng(b, lado);
      if (!x) break;
      copia = x;
    }
  if (copia.datos.length > COPIA_MAX) throw new ErrorFoto(`la foto pesa más de ${COPIA_MAX >> 20} MB y no la puedo achicar; guardala más chica: ${ruta}`);
  return { ...copia, ext: EXT[tipo]!, huella: createHash("sha256").update(b).digest("hex").slice(0, 12) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Item = Record<string, any>;

/** Los nombres de archivo (sin carpeta) de las fotos de un item. Lo que no tiene la forma de `NOMBRE_FOTO` no es una foto nuestra. */
export function fotosDe(it: Item): string[] {
  const xs = [it.imagen, ...(Array.isArray(it.opciones) ? it.opciones.map((o: Item) => o?.imagen) : [])];
  return xs.flatMap((x) => (typeof x?.ruta === "string" && NOMBRE_FOTO.test(x.ruta) ? [x.ruta] : []));
}

/** Aplica `f` al item y a cada una de sus opciones. */
function enCada(it: Item, f: (o: Item) => Item): Item {
  const una = (o: Item) => (o && typeof o === "object" && "imagen" in o ? f(o) : o);
  const x = una(it);
  return Array.isArray(x.opciones) ? { ...x, opciones: x.opciones.map(una) } : x;
}
const sinImagen = ({ imagen: _, ...resto }: Item): Item => resto;

/** El item con la ruta entera de cada foto, como sale en JSON (en el archivo va sólo el nombre: el tablero se puede mudar de carpeta). */
export const conRutas = (it: Item, dir: string): Item =>
  enCada(it, (o) => (typeof o.imagen?.ruta === "string" && NOMBRE_FOTO.test(o.imagen.ruta) ? { ...o, imagen: { ...o.imagen, ruta: path.join(dir, CARPETA_FOTOS, o.imagen.ruta) } } : sinImagen(o)));

/** El item sin sus fotos (el que pasa al archivo). */
export const sinFotos = (it: Item): Item => enCada(it, sinImagen);

export function guardarFoto(dir: string, nombre: string, datos: Buffer) {
  const carpeta = path.join(dir, CARPETA_FOTOS);
  mkdirSync(carpeta, { recursive: true });
  // El tablero es un repo git: las fotos se purgan, así que no entran a su historia.
  if (!existsSync(path.join(carpeta, ".gitignore"))) writeFileSync(path.join(carpeta, ".gitignore"), "*\n");
  writeFileSync(path.join(carpeta, nombre), datos);
}

/** Borra de la carpeta las fotos de `nombres` (con `null`, todas) que no estén en `quedan`. Nunca toca un archivo con otro nombre. */
export function borrarFotos(dir: string, nombres: string[] | null, quedan: ReadonlySet<string>) {
  const carpeta = path.join(dir, CARPETA_FOTOS);
  let hay: string[] = [];
  try {
    hay = nombres ?? readdirSync(carpeta);
  } catch {
    return; // sin carpeta no hay fotos
  }
  for (const n of hay) if (NOMBRE_FOTO.test(n) && !quedan.has(n)) rmSync(path.join(carpeta, n), { force: true });
}

/** Si el texto nombra un archivo de imagen («está en opciones.png»): quien contesta no lo ve. */
export const nombraFoto = (texto: string): boolean => /[^\s/\\]\.(?:png|jpe?g|webp)(?![\w-])/i.test(texto);
