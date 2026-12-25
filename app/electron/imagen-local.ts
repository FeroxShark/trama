// Leer una imagen local que un líder nombró en su texto, para que la interfaz la muestre (en la ventana, en
// Windows y en el celular por igual: va por un canal, no por `file://`, que la página no puede abrir).
// Sólo lectura, sólo rutas absolutas de imágenes (imagen-ruta.ts), de a lo más IMAGEN_LOCAL_MAX bytes y que por
// dentro sean de verdad una imagen. Nunca lanza: lo que no se puede leer es `null` ("Imagen no disponible").
import { stat } from "node:fs/promises";
import { abrirReal, esSecreto, rutaMostrable } from "./archivos-secretos.ts";
import { rutaImagen, rutaWsl, tipoPorBytes } from "./imagen-ruta.ts";
import type { EnPc, Imagen } from "./imagenes.ts";
import { enZona, seVeDeLejos, type Zona } from "./zona-remota.ts";

/** El tope por archivo, en bytes. */
export const IMAGEN_LOCAL_MAX = 10 * 1024 * 1024;

/** Una imagen leída del disco junto con su `mtime` (ms truncados), para cachear por ruta+mtime. */
export type ImagenConMtime = Imagen & { mtime: number };

/** Lo que devuelve `leerImagenConMtime`: la imagen con su `mtime`, aviso de que no cambió, o `null` si no vale o no está. */
export type ResultadoImagenLocal = ImagenConMtime | { sinCambio: true; mtime: number } | EnPc | null;

/** Sólo los primeros 16 bytes del archivo, lo que alcanza para validar `tipoPorBytes` sin leer toda la imagen. */
async function leerCabecera(ruta: string): Promise<Buffer | null> {
  const f = await abrirReal(ruta);
  try {
    const b = Buffer.alloc(16);
    const { bytesRead } = await f.read(b, 0, b.length, 0);
    return bytesRead > 0 ? b.subarray(0, bytesRead) : null;
  } finally {
    await f.close();
  }
}

/** Dónde buscarla en esta plataforma: una ruta de Windows sólo se lee en Windows (y, por `/mnt`, en WSL); una de Linux, no en Windows. */
export function candidatas(x: unknown, plataforma: NodeJS.Platform = process.platform): string[] {
  const r = rutaImagen(x);
  if (!r) return [];
  if (r.estilo === "win32") return plataforma === "win32" ? [r.ruta] : plataforma === "linux" ? [rutaWsl(r.ruta)] : [];
  return plataforma === "win32" ? [] : [r.ruta];
}

/**
 * La imagen de `x` con su `mtime`; si `siMtime` coincide con el `mtime` actual (y la cabecera sigue siendo de imagen),
 * devuelve `{ sinCambio: true, mtime }` sin leer ni mandar los bytes. Con `zona` (quien pide desde lejos), lo de afuera es `enPc`. Nunca lanza.
 */
export async function leerImagenConMtime(
  x: unknown,
  opciones: { plataforma?: NodeJS.Platform; siMtime?: number; zona?: Zona } = {},
): Promise<ResultadoImagenLocal> {
  const plataforma = opciones.plataforma ?? process.platform;
  const siMtime = typeof opciones.siMtime === "number" && Number.isFinite(opciones.siMtime) ? opciones.siMtime : undefined;
  for (const pedida of candidatas(x, plataforma)) {
    try {
      const { zona } = opciones;
      if (zona && !esSecreto(pedida) && !(await seVeDeLejos(pedida, zona))) return { enPc: true };
      const ruta = await rutaMostrable(pedida);
      if (!ruta) return null;
      if (zona && !enZona(ruta, zona)) return { enPc: true };
      const s = await stat(ruta);
      if (!s.isFile() || s.size > IMAGEN_LOCAL_MAX) continue;
      const mtime = Math.trunc(s.mtimeMs);
      if (siMtime !== undefined && mtime === siMtime) {
        const cab = await leerCabecera(ruta);
        if (cab && tipoPorBytes(cab)) return { sinCambio: true, mtime };
        continue;
      }
      const f = await abrirReal(ruta);
      const b = await f.readFile().finally(() => f.close());
      const tipo = tipoPorBytes(b);
      if (tipo) return { tipo, datos: b.toString("base64"), mtime };
    } catch {
      /* no está, no se puede leer: la siguiente candidata */
    }
  }
  return null;
}

/** La imagen de `x` (una ruta absoluta), como la lleva un mensaje; `null` si no existe, no es una imagen o pesa de más. */
export async function leerImagenLocal(x: unknown, plataforma: NodeJS.Platform = process.platform): Promise<Imagen | null> {
  const r = await leerImagenConMtime(x, { plataforma });
  return r && "datos" in r ? { tipo: r.tipo, datos: r.datos } : null;
}
