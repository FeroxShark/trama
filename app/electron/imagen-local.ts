// Leer una imagen local que un líder nombró en su texto, para que la interfaz la muestre (en la ventana, en
// Windows y en el celular por igual: va por un canal, no por `file://`, que la página no puede abrir).
// Sólo lectura, sólo rutas absolutas de imágenes (imagen-ruta.ts), de a lo más IMAGEN_LOCAL_MAX bytes y que por
// dentro sean de verdad una imagen. Nunca lanza: lo que no se puede leer es `null` ("Imagen no disponible").
import { stat, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { abrirReal, esSecreto, rutaMostrable } from "./archivos-secretos.ts";
import { BYTES_MEDIDA, medidaDeImagen, miniaturaDeImagen } from "./imagen-miniatura.ts";
import { DE_PRIVADO, rutaImagen, rutaWsl, tipoPorBytes } from "./imagen-ruta.ts";
import type { EnPc, FalloImagen, Imagen, MotivoImagen } from "./imagenes.ts";
import { enZona, seVeDeLejos, type Zona } from "./zona-remota.ts";

/** El tope por archivo, en bytes. */
export const IMAGEN_LOCAL_MAX = 10 * 1024 * 1024;

/** Una imagen leída del disco junto con su `mtime` (ms truncados), para cachear por ruta+mtime. */
export type ImagenConMtime = Imagen & {
  mtime: number;
  /** Medidas originales del archivo (para reservar el hueco con su proporción exacta sin saltos). */
  ancho?: number;
  alto?: number;
  /** Verdadero si se devolvió una miniatura achicada; al abrir el visor se pide sin `ancho` para traer el original. */
  miniatura?: true;
  /** Verdadero si es sólo el primer cuadro de una animación: la entera se pide sin `ancho`. */
  animada?: true;
  /** Verdadero si el archivo estaba fuera de la zona remota y se autorizó sólo porque este líder lo puso en su chat. */
  soloChat?: true;
};

/** Lo que devuelve `leerImagenConMtime`: la imagen con su `mtime`, aviso de que no cambió, motivo de fallo o `null`. */
export type ResultadoImagenLocal = ImagenConMtime | { sinCambio: true; mtime: number } | EnPc | FalloImagen | null;

/** De dónde se lee: el disco de esta máquina, o uno de mentira en las pruebas (así las de Windows corren en cualquier lado). */
export type Disco = {
  /** La ruta real, o `null` si la pedida o la real son de claves (`rutaMostrable`); lanza si no está. */
  mostrable: (ruta: string) => Promise<string | null>;
  datos: (ruta: string) => Promise<{ archivo: boolean; tamano: number; mtimeMs: number }>;
  leer: (ruta: string) => Promise<Buffer>;
  /** Sólo los primeros `n` bytes (32 por defecto: alcanza para `tipoPorBytes`; más para leer medidas del encabezado). */
  cabecera: (ruta: string, n?: number) => Promise<Buffer>;
};

/**
 * Lo que hay en el archivo ya abierto, hasta `tope` bytes y uno más (con ese se sabe que se pasó). El tamaño que dio `stat` no alcanza:
 * el archivo pudo crecer o cambiar después.
 */
async function leerConTope(f: FileHandle, tope: number): Promise<Buffer> {
  const partes: Buffer[] = [];
  let total = 0;
  let cuanto = Math.min((await f.stat()).size, tope) + 1;
  while (total <= tope) {
    const b = Buffer.allocUnsafe(Math.min(cuanto, tope + 1 - total));
    const { bytesRead } = await f.read(b, 0, b.length, null);
    if (!bytesRead) break;
    partes.push(b.subarray(0, bytesRead));
    total += bytesRead;
    cuanto = 64 * 1024;
  }
  return partes.length === 1 ? partes[0]! : Buffer.concat(partes, total);
}

export const DISCO: Disco = {
  mostrable: (ruta) => rutaMostrable(ruta),
  datos: async (ruta) => {
    const s = await stat(ruta);
    return { archivo: s.isFile(), tamano: s.size, mtimeMs: s.mtimeMs };
  },
  leer: async (ruta) => {
    const f = await abrirReal(ruta);
    try {
      return await leerConTope(f, IMAGEN_LOCAL_MAX);
    } finally {
      await f.close();
    }
  },
  cabecera: async (ruta, n = 32) => {
    const f = await abrirReal(ruta);
    try {
      const b = Buffer.alloc(n);
      const { bytesRead } = await f.read(b, 0, b.length, 0);
      return b.subarray(0, bytesRead);
    } finally {
      await f.close();
    }
  },
};

/** ¿Un archivo de acá con nombre de imagen? Ni de red, ni un flujo de NTFS (`a.txt:x.png`), ni de otro sistema. */
export function imagenDeAca(ruta: string, plataforma: NodeJS.Platform): boolean {
  const r = rutaImagen(ruta);
  if (!r) return false;
  return plataforma === "win32" ? r.estilo === "win32" && !r.ruta.slice(2).includes(":") : r.estilo === "posix";
}

/**
 * ¿La ruta real `real` de la imagen `pedida` sigue siendo de acá? En Windows, una unidad de red (`Z:\a\x.png`) se
 * resuelve a `\\servidor\recurso\a\x.png`: vale sólo si se la pidió por la letra y el final de las dos coincide.
 */
export function realDeImagenDeAca(pedida: string, real: string, plataforma: NodeJS.Platform, deAca: typeof imagenDeAca = imagenDeAca): boolean {
  if (deAca(real, plataforma)) return true;
  if (plataforma !== "win32" || !/^[A-Za-z]:\\/.test(pedida) || !/^\\\\[^\\?.]/.test(real)) return false;
  return deAca(pedida, plataforma) && real.toLowerCase().endsWith(pedida.slice(2).toLowerCase());
}

/** Dónde buscarla en esta plataforma: una ruta de Windows sólo se lee en Windows (y, por `/mnt`, en WSL); una de Linux, no en Windows. */
export function candidatas(x: unknown, plataforma: NodeJS.Platform = process.platform): string[] {
  const r = rutaImagen(x);
  if (!r) return [];
  if (r.estilo === "win32") return plataforma === "win32" ? [path.win32.normalize(r.ruta)] : plataforma === "linux" ? [rutaWsl(r.ruta)] : [];
  if (plataforma !== "win32") return [r.ruta];
  // Git Bash, que usa Claude en Windows: `/c/Users/x.png` es `C:\Users\x.png`.
  const unidad = /^\/([A-Za-z])\/(.+)$/.exec(r.ruta);
  return unidad ? [path.win32.normalize(`${unidad[1]!.toUpperCase()}:\\${unidad[2]}`)] : [];
}

/** ¿`x` es una ruta de red (`\\servidor`, `//servidor`, `file://servidor`), un `..` o un flujo de NTFS? Nunca se toca el disco. */
function rutaBloqueada(x: unknown): boolean {
  if (typeof x !== "string") return false;
  const s = x.trim().replace(/^<(.+)>$/, "$1").replace(/^(["'])(.+)\1$/, "$2").trim();
  if (/^[\\/]{2}/.test(s) || /^file:\/\/(?!\/|localhost\/)/i.test(s)) return true;
  if (s.split(/[\\/]/).includes("..")) return true;
  if (/^[A-Za-z]:[\\/]/.test(s) && s.slice(2).includes(":")) return true;
  return false;
}

/**
 * La imagen de `x` con su `mtime`; si `siMtime` coincide con el `mtime` actual (y la cabecera sigue siendo de imagen),
 * devuelve `{ sinCambio: true, mtime }` sin leer ni mandar los bytes. Con `ancho` > 0 (miniatura para el hilo), achica a
 * ese lado máximo manteniendo la proporción; un GIF va entero, o sólo su primer cuadro con `cuadro`. Sin `ancho` (el visor), el original.
 * Con `zona` (quien pide desde lejos), lo de afuera es `enPc`, salvo que `puesta` diga que el chat/worker puso o abrió esa
 * imagen (imagenes-nombradas.ts): ahí se ve igual, si es una imagen de acá por su nombre real, no es de claves y lo es por dentro.
 * Con `conMotivo: true`, cuando no se puede leer devuelve `{ motivo }` (`falta`, `grande`, `protegida`, `noEsImagen`) en vez de `null`.
 * Nunca lanza.
 */
export async function leerImagenConMtime(
  x: unknown,
  opciones: {
    plataforma?: NodeJS.Platform;
    siMtime?: number;
    ancho?: number;
    cuadro?: boolean;
    conMeta?: boolean;
    conMotivo?: boolean;
    zona?: Zona;
    puesta?: () => Promise<boolean>;
    disco?: Disco;
  } = {},
): Promise<ResultadoImagenLocal> {
  const plataforma = opciones.plataforma ?? process.platform;
  const disco = opciones.disco ?? DISCO;
  const siMtime = typeof opciones.siMtime === "number" && Number.isFinite(opciones.siMtime) ? opciones.siMtime : undefined;
  const anchoPedido =
    typeof opciones.ancho === "number" && Number.isFinite(opciones.ancho) && opciones.ancho >= 64
      ? Math.min(2048, Math.round(opciones.ancho))
      : undefined;
  const conMeta = opciones.conMeta === true || anchoPedido !== undefined;
  const fallo = (motivo: MotivoImagen): FalloImagen | null => (opciones.conMotivo ? { motivo } : null);
  const lista = candidatas(x, plataforma);
  if (!lista.length) return rutaBloqueada(x) ? fallo("protegida") : null;
  let ultimoMotivo: MotivoImagen | null = null;
  for (const pedida of lista) {
    try {
      const { zona, puesta } = opciones;
      // La conversación se mira sólo para lo de afuera de la zona.
      let fuera = !!zona && !(await seVeDeLejos(pedida, zona));
      if (fuera) {
        if (!imagenDeAca(pedida, plataforma)) return fallo("protegida") ?? { enPc: true };
        if (!(await puesta?.())) return { enPc: true };
      }
      const ruta = await disco.mostrable(pedida);
      if (!ruta) return fallo("protegida");
      if (zona && !fuera && !enZona(ruta, zona)) {
        if (!(await puesta?.())) return { enPc: true };
        fuera = true;
      }
      // Fuera de la zona, además, el archivo al que lleva tiene que llamarse como imagen y estar en esta máquina.
      if (fuera && (!realDeImagenDeAca(pedida, ruta, plataforma) || esSecreto(ruta))) return fallo("protegida") ?? { enPc: true };
      const s = await disco.datos(ruta);
      if (!s.archivo) {
        ultimoMotivo = "falta";
        continue;
      }
      if (s.tamano > IMAGEN_LOCAL_MAX) {
        ultimoMotivo = "grande";
        continue;
      }
      const mtime = Math.trunc(s.mtimeMs);
      if (siMtime !== undefined && mtime === siMtime) {
        if (tipoPorBytes(await disco.cabecera(ruta))) return { sinCambio: true, mtime };
        ultimoMotivo = "noEsImagen";
        continue;
      }
      const b = await disco.leer(ruta);
      if (b.length > IMAGEN_LOCAL_MAX) {
        ultimoMotivo = "grande";
        continue;
      }
      const tipo = tipoPorBytes(b);
      if (!tipo) {
        ultimoMotivo = "noEsImagen";
        continue;
      }
      const medida = conMeta ? medidaDeImagen(b, tipo) : null;
      const mini = anchoPedido ? await miniaturaDeImagen(b, tipo, anchoPedido, `${ruta}\0${mtime}\0${s.tamano}\0${anchoPedido}`, { cuadro: opciones.cuadro === true, sinDisco: DE_PRIVADO.test(ruta) }) : null;
      const sale = mini ?? { tipo, datos: b };
      return {
        tipo: sale.tipo,
        datos: sale.datos.toString("base64"),
        mtime,
        ...(medida ? { ancho: medida[0], alto: medida[1] } : {}),
        ...(mini ? { miniatura: true as const } : {}),
        ...(mini?.animada ? { animada: true as const } : {}),
        ...(fuera ? { soloChat: true as const } : {}),
      };
    } catch (e) {
      const code = (e as NodeJS.ErrnoException | null)?.code;
      ultimoMotivo = code === "EACCES" || code === "EPERM" ? "protegida" : "falta";
    }
  }
  return ultimoMotivo ? fallo(ultimoMotivo) : null;
}

/**
 * Sólo las medidas `[ancho, alto]` de `x` leyendo el encabezado del archivo (sin decodificar ni mandar los bytes),
 * aplicando las mismas reglas de zona y secretos que `leerImagenConMtime`. Nunca lanza.
 */
export async function leerMedidaImagen(
  x: unknown,
  opciones: { plataforma?: NodeJS.Platform; zona?: Zona; puesta?: () => Promise<boolean>; disco?: Disco } = {},
): Promise<[number, number] | null> {
  const plataforma = opciones.plataforma ?? process.platform;
  const disco = opciones.disco ?? DISCO;
  for (const pedida of candidatas(x, plataforma)) {
    try {
      const { zona, puesta } = opciones;
      let fuera = !!zona && !(await seVeDeLejos(pedida, zona));
      if (fuera && !(imagenDeAca(pedida, plataforma) && (await puesta?.()))) return null;
      const ruta = await disco.mostrable(pedida);
      if (!ruta) return null;
      if (zona && !fuera && !enZona(ruta, zona)) {
        if (!(await puesta?.())) return null;
        fuera = true;
      }
      if (fuera && (!realDeImagenDeAca(pedida, ruta, plataforma) || esSecreto(ruta))) return null;
      const s = await disco.datos(ruta);
      if (!s.archivo || s.tamano > IMAGEN_LOCAL_MAX) continue;
      // Para PNG/GIF/WebP/BMP alcanzan 64 bytes; para JPEG puede hacer falta avanzar hasta el marcador SOF.
      const cab = await disco.cabecera(ruta, 64);
      const tipo = tipoPorBytes(cab);
      if (!tipo) continue;
      let m = medidaDeImagen(cab, tipo);
      if (!m && tipo === "image/jpeg" && s.tamano > 64) {
        m = medidaDeImagen(await disco.cabecera(ruta, Math.min(s.tamano, BYTES_MEDIDA)), tipo);
      }
      if (m) return m;
    } catch {
      /* no está o no se puede leer: la siguiente candidata */
    }
  }
  return null;
}

/** La imagen de `x` (una ruta absoluta), como la lleva un mensaje; `null` si no existe, no es una imagen o pesa de más. */
export async function leerImagenLocal(x: unknown, plataforma: NodeJS.Platform = process.platform): Promise<Imagen | null> {
  const r = await leerImagenConMtime(x, { plataforma });
  return r && "datos" in r ? { tipo: r.tipo, datos: r.datos } : null;
}
