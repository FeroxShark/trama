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

/** `guardar`: se comprime una vez y sirve para muchos pedidos, así que vale apretar más (sin llegar a lo que tarda segundos). */
export function comprimir(datos: Buffer, como: Codificacion, guardar = false): Promise<Buffer> {
  if (como === "gzip") return conGzip(datos, { level: guardar ? 9 : 6 });
  return conBr(datos, { params: { [Z.BROTLI_PARAM_QUALITY]: guardar ? 9 : 5, [Z.BROTLI_PARAM_SIZE_HINT]: datos.length } });
}
