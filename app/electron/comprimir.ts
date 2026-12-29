// Lo que sale por la red (electron/remoto.ts) comprimido según lo que acepte el navegador: la lista de hilos pesa ~2 MB y el
// frontend ~3, y por datos del celular se nota. Siempre con las versiones asíncronas de zlib (corren en su hilo): un pedido
// grande no frena a los demás. El `br` sólo lo ofrecen los navegadores por https; por http pelado queda gzip.
import type { IncomingMessage } from "node:http";
import { promisify } from "node:util";
import { brotliCompress, constants as Z, gzip } from "node:zlib";

export type Codificacion = "br" | "gzip";

/** Más chico que esto no se comprime: entra en un par de paquetes igual. */
export const COMPRIMIR_DESDE = 4 * 1024;

const conBr = promisify(brotliCompress);
const conGzip = promisify(gzip);

/** Un cuerpo en base64: sólo el código de Huffman, que le saca justo el tercio que el base64 agrega. Buscar repetidos ahí no encuentra nada. */
export const comprimirBase64 = (datos: Buffer): Promise<Buffer> => conGzip(datos, { level: 1, strategy: Z.Z_HUFFMAN_ONLY });

/** La mejor que acepta el pedido (`Accept-Encoding`), o `null`: va sin comprimir. */
export function codificacionDe(req: IncomingMessage): Codificacion | null {
  const acepta = new Set<string>();
  for (const parte of String(req.headers["accept-encoding"] ?? "").toLowerCase().split(",")) {
    const [nombre, ...params] = parte.split(";").map((x) => x.trim());
    // `q=0`: esa no.
    if (!params.some((p) => /^q=0(\.0*)?$/.test(p))) acepta.add(nombre);
  }
  return acepta.has("br") ? "br" : acepta.has("gzip") ? "gzip" : null;
}

/** Un cuerpo que es sobre todo base64 (una foto, un PDF, un audio, un video): ya viene comprimido por dentro: va por `comprimirBase64`. */
export function esBase64(cuerpo: string): boolean {
  const MUESTRAS = 32;
  const LARGO = 64;
  let si = 0;
  // Pedazos repartidos por todo el cuerpo: el texto y el JSON tienen espacios, comillas o comas; el base64, nunca.
  for (let i = 0; i < MUESTRAS; i++) {
    const de = Math.floor(((i + 0.5) * cuerpo.length) / MUESTRAS);
    if (/^[A-Za-z0-9+/=]{64}$/.test(cuerpo.slice(de, de + LARGO))) si++;
  }
  return si > MUESTRAS / 2;
}

/** Cuántas compresiones a la vez: zlib usa los mismos hilos que el disco (4), y cada una tiene su copia en memoria. */
export const COMPRIMIR_A_LA_VEZ = 2;
let ocupados = 0;
const cola: (() => void)[] = [];

/** Corre `f` cuando haya lugar; las demás esperan su turno (decenas de ms: menos que mandar la lista sin comprimir). */
export async function enTurno<T>(f: () => Promise<T>): Promise<T> {
  // El que termina le pasa su lugar al que sigue, sin soltarlo.
  if (ocupados >= COMPRIMIR_A_LA_VEZ) await new Promise<void>((ok) => cola.push(ok));
  else ocupados++;
  try {
    return await f();
  } finally {
    const sigue = cola.shift();
    if (sigue) sigue();
    else ocupados--;
  }
}

export type Compresor = (datos: Buffer, como: Codificacion, guardar?: boolean) => Promise<Buffer>;

/** `guardar`: se comprime una vez y sirve para muchos pedidos, así que vale apretar más (sin llegar a lo que tarda segundos). */
export function comprimir(datos: Buffer, como: Codificacion, guardar = false): Promise<Buffer> {
  if (como === "gzip") return conGzip(datos, { level: guardar ? 9 : 6 });
  return conBr(datos, { params: { [Z.BROTLI_PARAM_QUALITY]: guardar ? 9 : 5, [Z.BROTLI_PARAM_SIZE_HINT]: datos.length } });
}
