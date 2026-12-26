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

/** De dónde se lee: el disco de esta máquina, o uno de mentira en las pruebas (así las de Windows corren en cualquier lado). */
export type Disco = {
  /** La ruta real, o `null` si la pedida o la real son de claves (`rutaMostrable`); lanza si no está. */
  mostrable: (ruta: string) => Promise<string | null>;
  datos: (ruta: string) => Promise<{ archivo: boolean; tamano: number; mtimeMs: number }>;
  leer: (ruta: string) => Promise<Buffer>;
  /** Sólo los primeros 16 bytes, lo que alcanza para `tipoPorBytes` sin leer toda la imagen. */
  cabecera: (ruta: string) => Promise<Buffer>;
};

export const DISCO: Disco = {
  mostrable: (ruta) => rutaMostrable(ruta),
  datos: async (ruta) => {
    const s = await stat(ruta);
    return { archivo: s.isFile(), tamano: s.size, mtimeMs: s.mtimeMs };
  },
  leer: async (ruta) => {
    const f = await abrirReal(ruta);
    return f.readFile().finally(() => f.close());
  },
  cabecera: async (ruta) => {
    const f = await abrirReal(ruta);
    try {
      const b = Buffer.alloc(16);
      const { bytesRead } = await f.read(b, 0, b.length, 0);
      return b.subarray(0, bytesRead);
    } finally {
      await f.close();
    }
  },
};

/** ¿Un archivo de acá con nombre de imagen? Ni de red, ni un flujo de NTFS (`a.txt:x.png`), ni de otro sistema. */
function imagenDeAca(ruta: string, plataforma: NodeJS.Platform): boolean {
  const r = rutaImagen(ruta);
  if (!r) return false;
  return plataforma === "win32" ? r.estilo === "win32" && !r.ruta.slice(2).includes(":") : r.estilo === "posix";
}

/** Dónde buscarla en esta plataforma: una ruta de Windows sólo se lee en Windows (y, por `/mnt`, en WSL); una de Linux, no en Windows. */
export function candidatas(x: unknown, plataforma: NodeJS.Platform = process.platform): string[] {
  const r = rutaImagen(x);
  if (!r) return [];
  if (r.estilo === "win32") return plataforma === "win32" ? [r.ruta] : plataforma === "linux" ? [rutaWsl(r.ruta)] : [];
  if (plataforma !== "win32") return [r.ruta];
  // Git Bash, que usa Claude en Windows: `/c/Users/x.png` es `C:\Users\x.png`.
  const unidad = /^\/([A-Za-z])\/(.+)$/.exec(r.ruta);
  return unidad ? [`${unidad[1]!.toUpperCase()}:\\${unidad[2]!.replace(/\//g, "\\")}`] : [];
}

/**
 * La imagen de `x` con su `mtime`; si `siMtime` coincide con el `mtime` actual (y la cabecera sigue siendo de imagen),
 * devuelve `{ sinCambio: true, mtime }` sin leer ni mandar los bytes. Con `zona` (quien pide desde lejos), lo de afuera es `enPc`,
 * salvo que `puesta` diga que el líder puso esa imagen en su chat (imagenes-nombradas.ts): ahí se ve igual, si es una imagen de acá
 * por su nombre real, no es de claves y lo es por dentro. Nunca lanza.
 */
export async function leerImagenConMtime(
  x: unknown,
  opciones: { plataforma?: NodeJS.Platform; siMtime?: number; zona?: Zona; puesta?: () => Promise<boolean>; disco?: Disco } = {},
): Promise<ResultadoImagenLocal> {
  const plataforma = opciones.plataforma ?? process.platform;
  const disco = opciones.disco ?? DISCO;
  const siMtime = typeof opciones.siMtime === "number" && Number.isFinite(opciones.siMtime) ? opciones.siMtime : undefined;
  for (const pedida of candidatas(x, plataforma)) {
    try {
      const { zona, puesta } = opciones;
      // La conversación se mira sólo para lo de afuera de la zona.
      let fuera = !!zona && !(await seVeDeLejos(pedida, zona));
      if (fuera && !(imagenDeAca(pedida, plataforma) && (await puesta?.()))) return { enPc: true };
      const ruta = await disco.mostrable(pedida);
      if (!ruta) return null;
      if (zona && !fuera && !enZona(ruta, zona)) {
        if (!(await puesta?.())) return { enPc: true };
        fuera = true;
      }
      // Fuera de la zona, además, el archivo al que lleva tiene que llamarse como imagen y estar en esta máquina.
      if (fuera && (!imagenDeAca(ruta, plataforma) || esSecreto(ruta))) return { enPc: true };
      const s = await disco.datos(ruta);
      if (!s.archivo || s.tamano > IMAGEN_LOCAL_MAX) continue;
      const mtime = Math.trunc(s.mtimeMs);
      if (siMtime !== undefined && mtime === siMtime) {
        if (tipoPorBytes(await disco.cabecera(ruta))) return { sinCambio: true, mtime };
        continue;
      }
      const b = await disco.leer(ruta);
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
