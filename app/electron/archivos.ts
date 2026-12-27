// Archivos que no son imágenes en un mensaje a un líder (.md, .pdf, código, lo
// que sea): la API sólo acepta imágenes como bloque, así que el renderer manda
// los bytes al adjuntar, se guardan en `adjuntos/` del estado propio y el
// mensaje lleva la ruta absoluta para que Claude los lea con Read.
// Puro salvo `guardarArchivo`: lo prueba tests/archivos.test.ts.
import { appendFile, mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { errorT } from "./errores.ts";
import { ARCHIVO_MAX } from "./imagenes.ts";

/** El nombre sin carpetas ni caracteres que molesten en una ruta; vacío → "archivo". */
export function nombreSeguro(nombre: string): string {
  const base = String(nombre).split(/[\\/]/).pop() ?? "";
  const limpio = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().replace(/^\.+/, "");
  return limpio.slice(0, 200) || "archivo";
}

/** Lo que llega por IPC, validado. */
export function archivoDe(x: unknown): { nombre: string; datos: Uint8Array } {
  const o = x as { nombre?: unknown; datos?: unknown } | null;
  const datos = o?.datos;
  if (!(datos instanceof Uint8Array)) throw errorT("main.archivoRaro");
  if (datos.byteLength > ARCHIVO_MAX) throw errorT("main.archivoGrande", { n: ARCHIVO_MAX / 1024 / 1024 });
  return { nombre: nombreSeguro(String(o?.nombre ?? "")), datos };
}

// Por partes (src/datos/subir-por-partes.ts): desde lejos un archivo grande viaja en pedazos, así quien sube ve cuánto va y
// puede cortarlo. Cada parte que no es la última contesta `parte:<id>`; la última, la ruta, igual que entero. El id lo elige
// este lado (nunca llega una ruta de afuera), cada parte va donde terminó la anterior y el total tiene el tope de siempre.
type Abierta = { carpeta: string; nombre: string; total: number; escrito: number };
const abiertas = new Map<string, Abierta>();
/** Más subidas a medias que esto: la más vieja se descarta. */
const ABIERTAS_MAX = 32;

async function descartar(id: string) {
  const a = abiertas.get(id);
  if (!a) return;
  abiertas.delete(id);
  await rm(a.carpeta, { recursive: true, force: true }).catch(() => {});
}

async function guardarParte(dir: string, x: unknown): Promise<string> {
  const { nombre, datos } = archivoDe(x);
  const p = (x as { parte?: { id?: unknown; desde?: unknown; total?: unknown; cortar?: unknown } | null }).parte;
  let id = typeof p?.id === "string" ? p.id : "";
  if (p?.cortar === true) return (await descartar(id), "");
  const { desde, total } = p ?? {};
  if (!Number.isSafeInteger(desde) || !Number.isSafeInteger(total) || !datos.byteLength) throw errorT("main.archivoRaro");
  if ((total as number) > ARCHIVO_MAX) throw errorT("main.archivoGrande", { n: ARCHIVO_MAX / 1024 / 1024 });
  if ((desde as number) + datos.byteLength > (total as number)) throw errorT("main.archivoRaro");
  if (!id) {
    if (desde !== 0) throw errorT("main.archivoRaro");
    id = randomUUID();
    const carpeta = path.join(dir, id);
    await mkdir(carpeta, { recursive: true });
    abiertas.set(id, { carpeta, nombre, total: total as number, escrito: 0 });
    if (abiertas.size > ABIERTAS_MAX) await descartar(abiertas.keys().next().value!);
  }
  const a = abiertas.get(id);
  if (!a || path.dirname(a.carpeta) !== path.normalize(dir) || a.total !== total || a.escrito !== desde) throw errorT("main.archivoRaro");
  // Se anota antes de escribir: la misma parte repetida no entra dos veces.
  a.escrito += datos.byteLength;
  // `.parte` hasta que esté entero: nadie lee un archivo cortado con su nombre. El nombre ya viene recortado a 200.
  const aMedias = path.join(a.carpeta, ".parte");
  await appendFile(aMedias, datos).catch(async (e) => {
    await descartar(id);
    throw e;
  });
  if (a.escrito < a.total) return `parte:${id}`;
  abiertas.delete(id);
  const ruta = path.join(a.carpeta, a.nombre);
  await rename(aMedias, ruta);
  return ruta;
}

/** Lo guarda en `<dir>/<uuid>/<nombre>` (el nombre original, para que Claude lo vea) y devuelve la ruta absoluta. */
export async function guardarArchivo(dir: string, x: unknown): Promise<string> {
  if ((x as { parte?: unknown } | null)?.parte !== undefined) return guardarParte(dir, x);
  const { nombre, datos } = archivoDe(x);
  const carpeta = path.join(dir, randomUUID());
  await mkdir(carpeta, { recursive: true });
  const ruta = path.join(carpeta, nombre);
  await writeFile(ruta, datos);
  return ruta;
}

/** Cuánto viven los adjuntos guardados: pasado esto, ningún mensaje en cola los va a necesitar. */
export const ADJUNTOS_VIVEN_MS = 7 * 24 * 3600_000;

/** Borra las carpetas `<dir>/<uuid>/` más viejas que `vivenMs` (se llama al arrancar). Devuelve cuántas. Nunca rechaza. */
export async function limpiarAdjuntos(dir: string, vivenMs = ADJUNTOS_VIVEN_MS, ahora = Date.now()): Promise<number> {
  let n = 0;
  try {
    for (const d of await readdir(dir)) {
      const carpeta = path.join(dir, d);
      try {
        const s = await stat(carpeta);
        if (!s.isDirectory() || ahora - s.mtimeMs < vivenMs) continue;
        await rm(carpeta, { recursive: true, force: true });
        n++;
      } catch {
        /* uno que no se puede borrar no frena a los demás */
      }
    }
  } catch {
    /* sin carpeta de adjuntos: nada que limpiar */
  }
  return n;
}
