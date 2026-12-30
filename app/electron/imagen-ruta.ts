// Las imágenes locales que un líder nombra en su texto (`![](C:\ruta\x.png)`, `/tmp/x.png`, `file:///…`):
// qué ruta vale y de qué tipo es el archivo. Puro y sin Node (lo importa también la interfaz): el que lee del
// disco es imagen-local.ts. Sólo rutas absolutas de un archivo con extensión de imagen; nunca una carpeta de red.

/** La extensión → el tipo que sirve el `<img>`. */
export const TIPO_POR_EXT: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
};

/**
 * ¿La ruta que abre un worker es de una imagen? Con esto su paso es «mirar» desde que empieza, sin esperar el resultado. Más
 * ancha que `TIPO_POR_EXT`: una AVIF o una HEIC también se miran, aunque acá no se puedan mostrar.
 */
export const ES_IMAGEN = /\.(?:png|jpe?g|gif|webp|bmp|avif|heic)$/i;

export type RutaImagen = {
  /** `win32`: empieza con una unidad (`C:\`); `posix`: con `/`. */
  estilo: "win32" | "posix";
  ruta: string;
};

const LARGO_MAX = 1024;

/** Una ruta de Privado (la bóveda, o como se ve desde adentro de su encierro): nunca queda una copia guardada. */
export const DE_PRIVADO = /^\/boveda(\/|$)|[\\/]trama[\\/]boveda([\\/]|$)/i;

/** Lo que va después de `file://` → la ruta (`/C:/a%20b.png` → `C:/a b.png`); `null` si apunta a otra máquina. */
function deUrlArchivo(s: string): string | null {
  let r = s.slice("file://".length);
  if (r.toLowerCase().startsWith("localhost/")) r = r.slice("localhost".length);
  // `file://servidor/recurso` es una carpeta de red, no un archivo de acá.
  if (!r.startsWith("/")) return null;
  try {
    r = decodeURIComponent(r);
  } catch {
    return null;
  }
  return /^\/[A-Za-z]:[\\/]/.test(r) ? r.slice(1) : r;
}

/** La ruta absoluta de un archivo local en `x` (con comillas, `<>` o `file://`), de Windows o de Linux; `null` si no vale (relativa, de red, con `..`). */
export function rutaAbsoluta(x: unknown): RutaImagen | null {
  if (typeof x !== "string") return null;
  let s = x.trim();
  if (/^<.*>$/.test(s) || /^(["']).*\1$/.test(s)) s = s.slice(1, -1).trim();
  if (!s || s.length > LARGO_MAX || /[\u0000-\u001f]/.test(s)) return null;
  if (/^file:\/\//i.test(s)) {
    const r = deUrlArchivo(s);
    if (r === null) return null;
    s = r;
  }
  const estilo = /^[A-Za-z]:[\\/]/.test(s) ? "win32" : s.startsWith("/") && !s.startsWith("//") ? "posix" : null;
  if (!estilo) return null;
  // Sin `..`: la ruta dice a dónde va, no por dónde sube.
  if (s.split(/[\\/]/).includes("..")) return null;
  return { estilo, ruta: s };
}

/** Un `*` o un `?` es un patrón (`ciclo_*.png`), no un nombre de archivo: Windows no los deja en un nombre. */
export const esComodin = (x: string): boolean => /[*?]/.test(x);

/** La ruta absoluta de una imagen local en `x`, o `null` si no vale, no tiene extensión de imagen o es un patrón con comodines. */
export function rutaImagen(x: unknown): RutaImagen | null {
  const r = rutaAbsoluta(x);
  if (!r || esComodin(r.ruta)) return null;
  const ext = /\.([A-Za-z0-9]+)$/.exec(r.ruta)?.[1].toLowerCase();
  return ext && ext in TIPO_POR_EXT ? r : null;
}

/** El nombre del archivo de una ruta de Windows o de Linux. */
export const nombreDe = (ruta: string): string => ruta.split(/[\\/]/).filter(Boolean).pop() ?? ruta;

/**
 * Clave comparable de una ruta local de imagen para emparejar lo que nombró el chat con lo que pide la vista:
 * en Windows unifica `/c/…` → `c:\…`, `/` → `\`, mayúsculas y NFC; en Linux, barras repetidas y NFC.
 * `null` si no es una ruta local válida de imagen.
 */
export function claveRutaImagen(x: unknown, plat?: "linux" | "win32" | "darwin"): string | null {
  const r = rutaImagen(x);
  return r ? claveDeRuta(r, plat) : null;
}

/** La clave comparable de una ruta ya validada (la misma cuenta para imágenes, audio y video: medio-ruta.ts). */
export function claveDeRuta(r: RutaImagen, plat?: "linux" | "win32" | "darwin"): string | null {
  let s = r.ruta.normalize("NFC");
  if (r.estilo === "posix" && plat === "win32") {
    const m = /^\/([A-Za-z])\/(.+)$/.exec(s);
    if (!m) return null;
    s = `${m[1]}:\\${m[2]}`;
  }
  if (r.estilo === "win32" || (plat === "win32" && /^[A-Za-z]:[\\/]/.test(s))) {
    return s.replace(/\//g, "\\").replace(/\\{2,}/g, "\\").toLowerCase();
  }
  return s.replace(/\/{2,}/g, "/");
}

/** Una ruta de Windows como la ve WSL (`C:\a\x.png` → `/mnt/c/a/x.png`). */
export const rutaWsl = (ruta: string): string => `/mnt/${ruta[0].toLowerCase()}/${ruta.slice(3).replace(/\\/g, "/")}`;

/** Los largos que puede tener la cabecera DIB de un BMP (la que sigue a los 14 bytes del archivo). */
const DIB = new Set([12, 16, 40, 52, 56, 64, 108, 124]);

/**
 * «BM» son dos letras que puede llevar cualquier texto: además tienen que cerrar la cabecera del archivo (reservados en cero, los píxeles
 * después de las cabeceras) y la DIB (un largo conocido, medidas y un solo plano). Hacen falta los primeros 28 bytes.
 */
function esBmp(b: Uint8Array): boolean {
  if (b.length < 28) return false;
  const u16 = (i: number) => b[i]! | (b[i + 1]! << 8);
  const u32 = (i: number) => (u16(i) | (u16(i + 2) << 16)) >>> 0;
  const tam = u32(2);
  const pixeles = u32(10);
  const dib = u32(14);
  // Hay quien deja el tamaño en cero; si lo dice, alcanza hasta los píxeles.
  if (u32(6) !== 0 || !DIB.has(dib) || pixeles < 14 + dib || (tam !== 0 && tam < pixeles)) return false;
  // La cabecera de 12 lleva las medidas en 16 bits; las demás, en 32.
  return dib === 12 ? u16(18) > 0 && u16(20) > 0 && u16(22) === 1 : u32(18) !== 0 && u32(22) !== 0 && u16(26) === 1;
}

/** El tipo de imagen por los primeros bytes (la extensión sola no alcanza: un enlace simbólico puede apuntar a cualquier cosa). */
export function tipoPorBytes(b: Uint8Array): string | null {
  const es = (...v: number[]) => v.every((x, i) => b[i] === x);
  if (es(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (es(0xff, 0xd8, 0xff)) return "image/jpeg";
  // La firma entera, `GIF87a` o `GIF89a`.
  if (es(0x47, 0x49, 0x46, 0x38) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return "image/gif";
  if (es(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (es(0x42, 0x4d) && esBmp(b)) return "image/bmp";
  return null;
}
