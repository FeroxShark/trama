// La foto de la galería como fondo: se achica, se desenfoca y se lleva a la luz del tema UNA vez, acá, en el teléfono, y se guarda
// ya lista en IndexedDB (dos versiones de pocos KB, para el tema oscuro y el claro). La original no se guarda ni sale del navegador.
// Se carga sólo al elegir una foto o abrir su miniatura. El script de index.html lee la misma base (nombre, almacén y clave).
import { acotarLuz, desenfocar, medidaFoto } from "./fondo-puro";
import type { Foto } from "./fondo";

const BASE = "trama-fondo";
const ALMACEN = "foto";
const CLAVE = "actual";

const pedido = <T,>(r: IDBRequest<T>) =>
  new Promise<T>((si, no) => {
    r.onsuccess = () => si(r.result);
    r.onerror = () => no(r.error);
  });

async function conBase<T>(modo: IDBTransactionMode, f: (a: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const abrir = indexedDB.open(BASE, 1);
  abrir.onupgradeneeded = () => abrir.result.createObjectStore(ALMACEN);
  const base = await pedido(abrir);
  try {
    return await pedido(f(base.transaction(ALMACEN, modo).objectStore(ALMACEN)));
  } finally {
    base.close();
  }
}

export async function leerFoto(): Promise<Foto | null> {
  const x = (await conBase("readonly", (a) => a.get(CLAVE))) as Partial<Foto> | undefined;
  return x?.oscuro instanceof Blob && x.claro instanceof Blob ? { oscuro: x.oscuro, claro: x.claro } : null;
}

export const guardarFoto = (f: Foto) => conBase("readwrite", (a) => a.put(f, CLAVE)).then(() => {});

/** WebP (sin bloques al estirarla); donde no se puede escribir WebP, JPEG con poca pérdida. */
async function aBlob(lienzo: HTMLCanvasElement): Promise<Blob> {
  for (const [tipo, calidad] of [["image/webp", 0.9], ["image/jpeg", 0.95]] as const) {
    const b = await new Promise<Blob | null>((r) => lienzo.toBlob(r, tipo, calidad));
    if (b?.type === tipo) return b;
  }
  throw new Error("toBlob");
}

/** Las dos versiones de una foto. Falla si el navegador no sabe abrir el archivo. */
export async function prepararFoto(archivo: Blob): Promise<Foto> {
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const { ancho, alto } = medidaFoto(img.naturalWidth, img.naturalHeight);
    const lienzo = document.createElement("canvas");
    lienzo.width = ancho;
    lienzo.height = alto;
    const g = lienzo.getContext("2d", { willReadFrequently: true })!;
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, ancho, alto);
    const base = g.getImageData(0, 0, ancho, alto);
    desenfocar(base.data, ancho, alto);
    const version = (claro: boolean) => {
      const px = new ImageData(new Uint8ClampedArray(base.data), ancho, alto);
      acotarLuz(px.data, claro);
      g.putImageData(px, 0, 0);
      return aBlob(lienzo);
    };
    const oscuro = await version(false);
    return { oscuro, claro: await version(true) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
