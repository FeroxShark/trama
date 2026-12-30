// Las imágenes que el usuario adjunta en la caja de un líder (B26): pegadas (Ctrl+V,
// p. ej. una captura de Wayland), soltadas sobre el chat o elegidas con el clip.
// Viven fuera de la vista, por caja (como los borradores): cambiar de hilo no
// las pierde, y lo que la cola no pudo mandar vuelve acá. Antes de guardarlas se
// achican si hace falta (lado más largo ≤ LADO_MAX, base64 ≤ BASE64_MAX: los
// topes de electron/imagenes.ts, que el main vuelve a validar).
// Lo que no es imagen de la API (.md, .pdf, código, un SVG…) es un archivo: el
// main lo guarda al adjuntarlo (electron/archivos.ts) y el mensaje lleva su ruta.
import { esAnimada } from "../imagen-animada.ts";
import { esHeic } from "./adjuntar-logica.ts";
import { huboCambio } from "./cambios.ts";
import { achicarEnTurno } from "./achicar-en-turno.ts";
import { errorVideo, esVideo, type Achicar } from "../datos/achicar-video-tipos.ts";
import type { Control } from "../datos/subir-por-partes.ts";
import { acotarImagenes, ARCHIVO_MAX, BASE64_MAX, escala, IMAGENES_MAX, LADO_MAX, TIPOS_IMAGEN, type Imagen } from "../../electron/imagenes.ts";

/** Un archivo ya guardado por el main: Claude lo lee de `ruta`. */
export type Archivo = { nombre: string; ruta: string };
export type Adjunto = (Imagen | Archivo) & { id: number };

/** De qué archivo elegido salió cada uno, para no sumarlo dos veces a la misma caja. Aparte: no se guarda ni se manda. */
const origenes = new WeakMap<Adjunto, File>();

export const esArchivo = (a: Imagen | Archivo): a is Archivo => "ruta" in a;

const VACIO: readonly Adjunto[] = [];
const cajas = new Map<string, readonly Adjunto[]>();
const oyentes = new Map<string, Set<() => void>>();
let n = 0;

export const leerAdjuntos = (clave: string) => cajas.get(clave) ?? VACIO;

/** Los archivos adjuntos de todas las cajas, por su ruta (las imágenes pegadas no: son base64 en memoria), para guardarlos (src/volver.ts). */
export function fotoArchivos(): Record<string, Archivo[]> {
  const r: Record<string, Archivo[]> = {};
  for (const [clave, l] of cajas) {
    const a = archivosDe(l);
    if (a.length) r[clave] = a;
  }
  return r;
}

/** Todo lo adjunto de cada caja, sin topes: para volver tras una recarga en el celular (src/volver.ts). */
export function fotoAdjuntos(): [string, (Imagen | Archivo)[]][] {
  return [...cajas].map(([clave, l]) => [clave, [...archivosDe(l), ...imagenesDe(l)]]);
}

/**
 * Las imágenes pegadas de cada caja que entran en el guardado en disco (src/volver.ts; el tope, `acotarImagenes`).
 * Las que pasan el tope no van: la caja avisa con `imagenesSinGuardar`.
 */
export function fotoImagenes(): Record<string, Imagen[]> {
  const r: Record<string, Imagen[]> = {};
  for (const [clave, l] of cajas) {
    const { entran } = acotarImagenes(imagenesDe(l));
    if (entran.length) r[clave] = entran;
  }
  return r;
}

/** Cuántas imágenes de la lista no entran en el guardado en disco (0 si todas). */
export const imagenesSinGuardar = (l: readonly Adjunto[]) => acotarImagenes(imagenesDe(l)).sobran;

function poner(clave: string, l: readonly Adjunto[]) {
  if (l.length) cajas.set(clave, l);
  else cajas.delete(clave);
  oyentes.get(clave)?.forEach((f) => f());
  huboCambio();
}

export function escucharAdjuntos(clave: string, fn: () => void) {
  const s = oyentes.get(clave) ?? new Set();
  oyentes.set(clave, s.add(fn));
  return () => void s.delete(fn);
}

/** Suma al final de una lista (las imágenes que pasen del tope por mensaje, no). Devuelve la lista nueva y cuántas no entraron. */
export function sumarAdjuntos(antes: readonly Adjunto[], nuevos: readonly ((Imagen | Archivo) & { origen?: File })[]): { lista: readonly Adjunto[]; sobran: number } {
  let lugar = IMAGENES_MAX - antes.filter((a) => !esArchivo(a)).length;
  const entran = nuevos.filter((a) => esArchivo(a) || lugar-- > 0);
  const sumado = (a: (typeof entran)[number]): Adjunto => {
    const x: Adjunto = esArchivo(a) ? { nombre: a.nombre, ruta: a.ruta, id: ++n } : { tipo: a.tipo, datos: a.datos, id: ++n };
    if (a.origen) origenes.set(x, a.origen);
    return x;
  };
  const lista = entran.length ? [...antes, ...entran.map(sumado)] : antes;
  return { lista, sobran: nuevos.length - entran.length };
}

/** Fotos que vuelven de lo guardado: entran todas (si sobran, el main lo dice al mandar; acá no se descarta nada callado). */
export function restaurarImagenes(clave: string, imagenes: readonly Imagen[]) {
  if (!imagenes.length) return;
  poner(clave, [...leerAdjuntos(clave), ...imagenes.map(({ tipo, datos }) => ({ tipo, datos, id: ++n }))]);
}

/** Agrega a la caja (ver `sumarAdjuntos`). Devuelve cuántas no entraron. */
export function agregarAdjuntos(clave: string, nuevos: readonly ((Imagen | Archivo) & { origen?: File })[]): number {
  const antes = leerAdjuntos(clave);
  const { lista, sobran } = sumarAdjuntos(antes, nuevos);
  if (lista !== antes) poner(clave, lista);
  return sobran;
}

export const quitarAdjunto = (clave: string, id: number) => poner(clave, leerAdjuntos(clave).filter((a) => a.id !== id));
/** Los archivos de la caja pasan a ser éstos (otra pestaña los cambió, src/volver.ts); las imágenes de acá quedan. */
export function reemplazarArchivos(clave: string, archivos: readonly Archivo[]) {
  const antes = leerAdjuntos(clave);
  if (JSON.stringify(archivosDe(antes)) === JSON.stringify(archivos)) return;
  poner(clave, sumarAdjuntos(antes.filter((a) => !esArchivo(a)), archivos).lista);
}
export const vaciarAdjuntos = (clave: string) => poner(clave, VACIO);

/** Los archivos de los que salió lo que está en la caja. */
export const origenesDe = (l: readonly Adjunto[]): File[] => l.flatMap((a) => origenes.get(a) ?? []);

/** Para el IPC: sólo las imágenes, sin el id. */
export const imagenesDe = (l: readonly Adjunto[]): Imagen[] => l.flatMap((a) => (esArchivo(a) ? [] : [{ tipo: a.tipo, datos: a.datos }]));
/** Los archivos, sin el id. */
export const archivosDe = (l: readonly Adjunto[]): Archivo[] => l.flatMap((a) => (esArchivo(a) ? [{ nombre: a.nombre, ruta: a.ruta }] : []));

/** El texto del mensaje con una línea por archivo (`linea` arma cada una con la ruta). */
export const textoConArchivos = (texto: string, archivos: readonly Archivo[], linea: (ruta: string) => string) =>
  archivos.length ? [texto, archivos.map((a) => linea(a.ruta)).join("\n")].filter(Boolean).join("\n\n") : texto;

export const esImagen = (tipo: string) => (TIPOS_IMAGEN as readonly string[]).includes(tipo);

export const urlDe = (i: Imagen) => `data:${i.tipo};base64,${i.datos}`;

/** Cuántos caracteres de base64 ocupan `bytes` bytes. */
export const largoBase64 = (bytes: number) => 4 * Math.ceil(bytes / 3);

/** Lo que no se pudo adjuntar: un archivo de más de ARCHIVO_MAX (`grande`) o una imagen que no se pudo leer. */
export class ErrorAdjunto extends Error {
  readonly grande: string | null;
  /** El nombre de una HEIC/HEIF que este navegador no sabe abrir. */
  readonly heic: string | null;
  constructor(grande: string | null = null, heic: string | null = null) {
    super(grande ?? heic ?? "imagen");
    this.grande = grande;
    this.heic = heic;
  }
}

const base64 = (b: Blob) =>
  new Promise<string>((ok, mal) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(",") + 1));
    r.onerror = () => mal(r.error);
    r.readAsDataURL(b);
  });

/**
 * Un archivo de imagen listo para mandar. Si entra (tipo, lado y peso), tal
 * cual (un GIF sigue animado); si no, redibujado más chico: PNG si era PNG y
 * entra, si no JPEG bajando la calidad y, al final, el tamaño.
 */
export async function prepararImagen(f: Blob, redibujar = false): Promise<Imagen> {
  let bm: ImageBitmap;
  try {
    bm = await createImageBitmap(f, { imageOrientation: "from-image" });
  } catch {
    throw new ErrorAdjunto();
  }
  try {
    if (!redibujar && Math.max(bm.width, bm.height) <= LADO_MAX && largoBase64(f.size) <= BASE64_MAX) return { tipo: f.type, datos: await base64(f) };
    // Un GIF o WebP animado no se redibuja: el canvas sólo tiene un cuadro. Si no entra tal cual, lo decide `prepararAdjunto`.
    if (await esAnimadaArchivo(f)) throw new ErrorAdjunto();
    let { ancho, alto } = escala(bm.width, bm.height);
    for (let vuelta = 0; vuelta < 6; vuelta++) {
      const c = document.createElement("canvas");
      c.width = ancho;
      c.height = alto;
      c.getContext("2d")!.drawImage(bm, 0, 0, ancho, alto);
      const intentos: [string, number | undefined][] =
        f.type === "image/png" && vuelta === 0 ? [["image/png", undefined], ["image/jpeg", 0.85]] : [["image/jpeg", 0.85], ["image/jpeg", 0.7]];
      for (const [tipo, q] of intentos) {
        const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, tipo, q));
        if (b && largoBase64(b.size) <= BASE64_MAX) return { tipo, datos: await base64(b) };
      }
      ancho = Math.max(1, Math.round(ancho * 0.7));
      alto = Math.max(1, Math.round(alto * 0.7));
    }
    throw new ErrorAdjunto();
  } finally {
    bm.close();
  }
}

/**
 * Un archivo pegado, soltado o elegido, listo para la caja: una imagen de la
 * API va como imagen; cualquier otro, hasta ARCHIVO_MAX, lo guarda `guardar`.
 * Un video que pasa ese tope se achica antes (`achicar`, con lo que diga `control`).
 * Una HEIC se pasa a JPEG donde el navegador la abre (Safari); si no, se dice.
 */
export async function prepararAdjunto(f: File, guardar: (nombre: string, datos: Uint8Array) => Promise<string>, control: Control = {}, achicar?: Achicar): Promise<Imagen | Archivo> {
  if (esHeic(f))
    return prepararImagen(f, true).catch(() => {
      throw new ErrorAdjunto(null, f.name || "HEIC");
    });
  if (esImagen(f.type) && !(await esAnimadaArchivo(f))) return prepararImagen(f);
  const nombre = f.name || "archivo";
  if (f.size > ARCHIVO_MAX && esVideo(f)) {
    const chico = await achicarEnTurno(f, ARCHIVO_MAX, control, achicar);
    control.achicado?.(chico);
    const datos = new Uint8Array(await chico.arrayBuffer());
    if (control.senal?.aborted) throw errorVideo("cortado");
    return { nombre: chico.name, ruta: await guardar(chico.name, datos) };
  }
  // Una animada que no entra como imagen va como archivo: se manda entera, con sus cuadros y su .gif.
  const comoArchivo = async (): Promise<Archivo> => {
    if (f.size > ARCHIVO_MAX) throw new ErrorAdjunto(f.name);
    return { nombre, ruta: await guardar(nombre, new Uint8Array(await f.arrayBuffer())) };
  };
  if (!esImagen(f.type)) return comoArchivo();
  return prepararImagen(f).catch(comoArchivo);
}

/** ¿El archivo es un GIF o WebP animado? Mira sólo el comienzo. */
async function esAnimadaArchivo(f: Blob): Promise<boolean> {
  return esAnimada(f.type, new Uint8Array(await f.slice(0, 32).arrayBuffer()));
}

/** Los archivos de un pegado o de algo soltado (el texto sigue su camino). */
export function archivosDeDatos(d: DataTransfer | null): File[] {
  if (!d) return [];
  const fs: File[] = [];
  for (const it of Array.from(d.items ?? []))
    if (it.kind === "file") {
      const f = it.getAsFile();
      if (f) fs.push(f);
    }
  if (!fs.length) fs.push(...Array.from(d.files ?? []));
  return fs;
}

/**
 * Un pegado sin archivos y sin texto que el navegador pueda poner: en Wayland, una app de origen que ofrece
 * `UTF8_STRING` o `TEXT` (o un offer viejo) deja `clipboardData` sin `text/plain` ni `text/html`. Entonces
 * el Ctrl+V no hace nada y el texto se pide al main (`portapapeles.texto`).
 */
export function pegadoSinTexto(d: DataTransfer | null): boolean {
  if (!d) return false;
  if (archivosDeDatos(d).length) return false;
  if (Array.from(d.types ?? []).includes("text/html")) return false;
  return !d.getData("text/plain");
}
