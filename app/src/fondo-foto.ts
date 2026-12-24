// La foto de la galería como fondo: se achica y se lleva a la luz del tema UNA vez, acá, en el teléfono, y se guarda
// ya lista en IndexedDB (dos versiones de pocos KB, para el tema oscuro y el claro). La original no se guarda ni sale del navegador.
// La imagen desenfocada también se hace una vez, al soltar el deslizador, y se guarda al lado.
// Se carga sólo al elegir una foto, abrir su miniatura o desenfocar. El script de index.html lee la misma base (nombre, almacén y clave).
import { acotarLuz, desenfocar, medidaFoto, PESO_FOTO, planBorroso } from "./fondo-puro";
import type { Foto } from "./fondo";

const BASE = "trama-fondo";
const ALMACEN = "foto";
const CLAVE = "actual";
const CLAVE_BORROSO = "borroso";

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
    const tx = base.transaction(ALMACEN, modo);
    const terminada = new Promise<void>((si, no) => {
      tx.oncomplete = () => si();
      tx.onabort = () => no(tx.error);
    });
    const [resultado] = await Promise.all([pedido(f(tx.objectStore(ALMACEN))), terminada]);
    return resultado;
  } finally {
    base.close();
  }
}

export async function leerFoto(): Promise<Foto | null> {
  const x = (await conBase("readonly", (a) => a.get(CLAVE))) as Partial<Foto> | undefined;
  return x?.oscuro instanceof Blob && x.claro instanceof Blob ? { oscuro: x.oscuro, claro: x.claro } : null;
}

export const guardarFoto = (f: Foto) => conBase("readwrite", (a) => a.put(f, CLAVE)).then(() => {});

/** La imagen desenfocada que se usa hoy, por tema, con la clave de lo que la hizo (`claveBorroso`). */
export type Borroso = { clave: string; oscuro?: Blob; claro?: Blob };
export async function leerBorroso(): Promise<Borroso | null> {
  const x = (await conBase("readonly", (a) => a.get(CLAVE_BORROSO))) as Partial<Borroso> | undefined;
  return typeof x?.clave === "string" ? (x as Borroso) : null;
}
export async function guardarBorroso(clave: string, luz: "oscuro" | "claro", imagen: Blob) {
  const antes = await leerBorroso().catch(() => null);
  await conBase("readwrite", (a) => a.put({ ...(antes?.clave === clave ? antes : null), clave, [luz]: imagen }, CLAVE_BORROSO));
}

/** La imagen de `url` (una ilustración o la foto ya preparada) desenfocada, lista para pintar. */
export async function hacerBorrosa(url: string, borroso: number): Promise<Blob> {
  // Por `fetch` y no directo: un SVG de otro origen (file://) dejaría el lienzo sin poder leerse.
  const local = URL.createObjectURL(await (await fetch(url)).blob());
  try {
    const img = new Image();
    img.src = local;
    await img.decode();
    const { lado, desvio } = planBorroso(borroso);
    const k = lado / Math.max(img.naturalWidth, img.naturalHeight, 1);
    const [ancho, alto] = [img.naturalWidth, img.naturalHeight].map((v) => Math.max(1, Math.round(v * k)));
    const lienzo = document.createElement("canvas");
    lienzo.width = ancho;
    lienzo.height = alto;
    const g = lienzo.getContext("2d", { willReadFrequently: true })!;
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, ancho, alto);
    const px = g.getImageData(0, 0, ancho, alto);
    desenfocar(px.data, ancho, alto, desvio);
    g.putImageData(px, 0, 0);
    // Chica va sin pérdida: al agrandarla se verían los cuadros de la compresión.
    const b = await new Promise<Blob | null>((r) => lienzo.toBlob(r, lado > 500 ? "image/webp" : "image/png", 0.92));
    if (!b) throw new Error("toBlob");
    return b;
  } finally {
    URL.revokeObjectURL(local);
  }
}

/** Cada versión ocupa hasta la mitad del presupuesto. Si no alcanza, se reduce la resolución una vez preparada. */
async function aBlob(lienzo: HTMLCanvasElement): Promise<Blob> {
  const reducido = document.createElement("canvas");
  let actual = lienzo;
  for (;;) {
    for (const calidad of [0.9, 0.78, 0.64, 0.5]) {
      for (const tipo of ["image/webp", "image/jpeg"]) {
        const b = await new Promise<Blob | null>((r) => actual.toBlob(r, tipo, calidad));
        if (b?.type === tipo && b.size <= PESO_FOTO / 2) return b;
      }
    }
    if (Math.max(actual.width, actual.height) <= 64) throw new Error("toBlob");
    const { ancho, alto } = medidaFoto(lienzo.width, lienzo.height, Math.floor(Math.max(actual.width, actual.height) * 0.8));
    reducido.width = ancho;
    reducido.height = alto;
    const ctx = reducido.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(lienzo, 0, 0, ancho, alto);
    actual = reducido;
  }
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
