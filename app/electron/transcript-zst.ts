// Los transcripts comprimidos de los workers viejos: `<sid>.jsonl` pasa a ser `<sid>.jsonl.zst` (zstd de Node, un único bloque con el tamaño
// original en la cabecera y suma de control). Los escribe `pa --comprimir` (cli/pa/comprimir.ts). Quien lee sigue pidiendo la ruta del
// `.jsonl`: estas funciones abren el original o, si no está, el comprimido en memoria, con el mismo contenido, tamaño y fecha.
// Lo que necesita el archivo de verdad (`claude --resume`) llama a `restaurarTranscript`, que lo descomprime en su lugar.
//
// Nunca se pierde nada: el comprimido se escribe aparte, se relee del disco y se compara byte por byte; recién ahí toma su nombre y recién
// después se borra el original. Si se corta en el medio quedan los dos (gana el original) o un temporal suelto. Restaurar es al revés, igual.
import { closeSync, constants as FS, existsSync, lstatSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { access, lstat, open, readdir, readFile, rename, stat, unlink, utimes } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { constants as Z, zstdCompress, zstdDecompress, zstdDecompressSync } from "node:zlib";
import { conReintento } from "./cli/base/archivo.ts";
import { tomar } from "./cli/base/lock.ts";

const comprimir = promisify(zstdCompress);
const descomprimir = promisify(zstdDecompress);

export const SUFIJO_ZST = ".zst";
/** El comprimido de un transcript, al lado del original. */
export const comprimidoDe = (ruta: string) => `${ruta}${SUFIJO_ZST}`;

/** Un archivo más grande que esto no se comprime (se lee entero en memoria). */
export const TOPE_BYTES = 1024 ** 3;
/** Claude Code borra al arrancar lo que no se tocó en 30 días: lo que se restaura para seguir con una fecha más vieja que esto se pone al día. */
const VIEJO_PARA_CLAUDE_MS = 20 * 86_400_000;
const ESPERA_LOCK_MS = 60_000;

const noEsta = (e: unknown) => (e as NodeJS.ErrnoException | null)?.code === "ENOENT";

/** El tamaño original que dice la cabecera de un zstd (RFC 8878, 3.1.1.1); `null` si no es zstd o no lo trae. */
export function tamanoOriginal(b: Buffer): number | null {
  if (b.length < 6 || b.readUInt32LE(0) !== 0xfd2fb528) return null;
  const d = b[4]!;
  const unico = (d >> 5) & 1;
  const i = 5 + (unico ? 0 : 1) + [0, 1, 2, 4][d & 3]!;
  const n = [unico, 2, 4, 8][d >> 6]!;
  if (!n || b.length < i + n) return null;
  if (n === 1) return b[i]!;
  if (n === 2) return b.readUInt16LE(i) + 256;
  return n === 4 ? b.readUInt32LE(i) : Number(b.readBigUInt64LE(i));
}

/** Lo que importa del `stat` de un transcript. En un comprimido, `size` es el del original. */
export type EstadoTranscript = { size: number; mtimeMs: number; ino: number };

/** Prueba con el original, después con el comprimido y otra vez con el original (lo pudieron restaurar en el medio). */
async function conCualquiera<T>(ruta: string, original: () => Promise<T>, zst: (z: string) => Promise<T>): Promise<T> {
  try {
    return await original();
  } catch (e) {
    if (!noEsta(e)) throw e;
  }
  try {
    return await zst(comprimidoDe(ruta));
  } catch (e) {
    if (!noEsta(e)) throw e;
  }
  return original();
}
function conCualquieraSync<T>(ruta: string, original: () => T, zst: (z: string) => T): T {
  try {
    return original();
  } catch (e) {
    if (!noEsta(e)) throw e;
  }
  try {
    return zst(comprimidoDe(ruta));
  } catch (e) {
    if (!noEsta(e)) throw e;
  }
  return original();
}

const CABECERA = 18;

/** `stat` del transcript, esté comprimido o no. Rechaza si no está ninguno de los dos. */
export const estadoTranscript = (ruta: string): Promise<EstadoTranscript> =>
  conCualquiera<EstadoTranscript>(
    ruta,
    () => stat(ruta),
    async (z) => {
      const f = await open(z, "r");
      try {
        const st = await f.stat();
        const b = Buffer.alloc(CABECERA);
        await f.read(b, 0, CABECERA, 0);
        return { size: tamanoOriginal(b) ?? (await descomprimir(await readFile(z))).length, mtimeMs: st.mtimeMs, ino: st.ino };
      } finally {
        await f.close();
      }
    },
  );

/** Lo mismo, sin esperar. Tira si no está ninguno. */
export const estadoTranscriptSync = (ruta: string): EstadoTranscript =>
  conCualquieraSync<EstadoTranscript>(
    ruta,
    () => statSync(ruta),
    (z) => {
      const f = openSync(z, "r");
      try {
        const b = Buffer.alloc(CABECERA);
        readSync(f, b, 0, CABECERA, 0);
        const st = statSync(z);
        return { size: tamanoOriginal(b) ?? zstdDecompressSync(readFileSync(z)).length, mtimeMs: st.mtimeMs, ino: st.ino };
      } finally {
        closeSync(f);
      }
    },
  );

/** ¿Está el transcript, entero o comprimido? */
export const hayTranscript = (ruta: string): Promise<boolean> =>
  access(ruta).then(
    () => true,
    () => access(comprimidoDe(ruta)).then(() => true, () => false),
  );
export const hayTranscriptSync = (ruta: string): boolean => existsSync(ruta) || existsSync(comprimidoDe(ruta));

/** El contenido entero. Tira ENOENT si no está de ninguna forma. */
export const leerTranscriptSync = (ruta: string): Buffer => conCualquieraSync(ruta, () => readFileSync(ruta), (z) => zstdDecompressSync(readFileSync(z)));

/** Lo que usan los lectores de a pedazos: un `FileHandle` de verdad o, si está comprimido, el contenido en memoria con la misma forma. */
export type Abierto = {
  read(b: Buffer, desde: number, largo: number, pos: number): Promise<{ bytesRead: number }>;
  stat(): Promise<EstadoTranscript>;
  close(): Promise<void>;
};

/** `open(ruta, "r")` que también abre el comprimido. */
export const abrirTranscript = (ruta: string): Promise<Abierto> =>
  conCualquiera<Abierto>(
    ruta,
    () => open(ruta, "r"),
    async (z) => {
      const st = await stat(z);
      const datos = await descomprimir(await readFile(z));
      return {
        read: async (b, desde, largo, pos) => ({ bytesRead: pos >= datos.length ? 0 : datos.copy(b, desde, pos, Math.min(datos.length, pos + largo)) }),
        stat: async () => ({ size: datos.length, mtimeMs: st.mtimeMs, ino: st.ino }),
        close: async () => {},
      };
    },
  );

/** Los `.jsonl` de una carpeta a partir de sus nombres, contando los comprimidos con el nombre del original (una vez si están los dos). */
export function nombresTranscript(nombres: readonly string[]): string[] {
  const r = new Set<string>();
  for (const n of nombres) {
    if (n.endsWith(".jsonl")) r.add(n);
    else if (n.endsWith(`.jsonl${SUFIJO_ZST}`)) r.add(n.slice(0, -SUFIJO_ZST.length));
  }
  return [...r];
}

// ---------------------------------------------------------------- escribir

/** Los pasos en los que se puede cortar la luz (los tests matan el proceso en cada uno). */
export type Paso = "leido" | "temporal" | "comprobado" | "nombrado" | "borrado";
type Pasos = { enPaso?: (p: Paso) => void };

const temporal = (destino: string) => `${destino}.tmp-${process.pid}`;
/** Un temporal que dejó una pasada cortada. */
export const esTemporal = (n: string) => /\.jsonl(\.zst)?\.tmp-\d+$/.test(n);

/** Escribe `datos` en `tmp` (nuevo) y espera a que estén en el disco. */
async function escribirAlDisco(tmp: string, datos: Buffer, modo: number): Promise<void> {
  await unlink(tmp).catch(() => {});
  const f = await open(tmp, "wx", modo);
  try {
    await f.writeFile(datos);
    await f.sync();
  } finally {
    await f.close();
  }
}

/** Que el cambio de nombre también esté en el disco (en Windows no se puede abrir una carpeta: NTFS lo lleva en su diario). */
async function sincronizarCarpeta(dir: string): Promise<void> {
  if (process.platform === "win32") return;
  const f = await open(dir, FS.O_RDONLY).catch(() => null);
  if (!f) return;
  await f.sync().catch(() => {});
  await f.close();
}

const conLock = async <T>(ruta: string, f: () => Promise<T>): Promise<T> => {
  const l = await tomar(`${ruta}#zst`, { esperarMs: ESPERA_LOCK_MS });
  if (!l) throw new Error(`transcript ocupado: ${path.basename(ruta)}`);
  try {
    return await f();
  } finally {
    await l.liberar();
  }
};

export type Comprimido = { ok: true; antes: number; despues: number } | { ok: false; motivo: "no-va" | "cambio" | "no-baja" | "distinto" };

/**
 * Comprime `ruta` y borra el original sólo si el comprimido, releído del disco, da exactamente lo mismo y el original no cambió mientras
 * tanto. `sigueSirviendo` se pregunta con el candado tomado: entre que se armó la lista y ahora pudieron retomar la conversación.
 */
export function comprimirTranscript(ruta: string, o: Pasos & { sigueSirviendo?: () => boolean | Promise<boolean> } = {}): Promise<Comprimido> {
  const paso = o.enPaso ?? (() => {});
  return conLock(ruta, async (): Promise<Comprimido> => {
    const st = await lstat(ruta).catch(() => null);
    // Un enlace (o un archivo con otro nombre más) es de otra carpeta también: no se toca.
    if (!st?.isFile() || st.nlink > 1 || !st.size || st.size > TOPE_BYTES || (o.sigueSirviendo && !(await o.sigueSirviendo()))) return { ok: false, motivo: "no-va" };
    const datos = await readFile(ruta);
    const zst = comprimidoDe(ruta);
    // De una pasada cortada: tiene que ser el principio de lo que hay ahora. Si no, es otra cosa y no se pisa.
    const viejo = await readFile(zst).catch((e) => (noEsta(e) ? null : Promise.reject(e)));
    if (viejo) {
      const v = await descomprimir(viejo).catch(() => null);
      if (v && !datos.subarray(0, v.length).equals(v)) return { ok: false, motivo: "distinto" };
    }
    paso("leido");
    const c = await comprimir(datos, {
      params: { [Z.ZSTD_c_compressionLevel]: 10, [Z.ZSTD_c_enableLongDistanceMatching]: 1, [Z.ZSTD_c_windowLog]: 27, [Z.ZSTD_c_checksumFlag]: 1 },
    });
    if (c.length > datos.length * 0.9) return { ok: false, motivo: "no-baja" };
    const tmp = temporal(zst);
    try {
      await escribirAlDisco(tmp, c, st.mode & 0o777);
      paso("temporal");
      const vuelta = await readFile(tmp);
      if (tamanoOriginal(vuelta) !== datos.length || !(await descomprimir(vuelta)).equals(datos)) throw new Error(`el comprimido de ${path.basename(ruta)} no da lo mismo`);
      await utimes(tmp, st.atimeMs / 1000, st.mtimeMs / 1000);
      paso("comprobado");
      const ahora = await lstat(ruta);
      if (ahora.ino !== st.ino || ahora.size !== st.size || ahora.mtimeMs !== st.mtimeMs) return { ok: false, motivo: "cambio" };
      await conReintento(() => rename(tmp, zst));
      await sincronizarCarpeta(path.dirname(ruta));
    } finally {
      await unlink(tmp).catch(() => {});
    }
    paso("nombrado");
    await conReintento(() => unlink(ruta));
    paso("borrado");
    return { ok: true, antes: datos.length, despues: c.length };
  });
}

/**
 * Deja el `.jsonl` de verdad en su lugar, con su fecha, y borra el comprimido. `true` si quedó (o ya estaba); `false` si no hay ninguno.
 * También marca el original como recién usado (cambia su ctime): una pasada de compresión no se lo lleva por un día.
 */
export function restaurarTranscript(ruta: string, o: Pasos & { ahora?: number } = {}): Promise<boolean> {
  if (!hayTranscriptSync(ruta)) return Promise.resolve(false);
  const paso = o.enPaso ?? (() => {});
  const ahora = o.ahora ?? Date.now();
  const fechar = (f: string, st: { atimeMs: number; mtimeMs: number }) =>
    ahora - st.mtimeMs > VIEJO_PARA_CLAUDE_MS ? utimes(f, ahora / 1000, ahora / 1000) : utimes(f, st.atimeMs / 1000, st.mtimeMs / 1000);
  return conLock(ruta, async () => {
    const st = await lstat(ruta).catch(() => null);
    if (st) {
      if (st.isFile()) await fechar(ruta, st).catch(() => {});
      return existsSync(ruta);
    }
    const zst = comprimidoDe(ruta);
    const sz = await stat(zst).catch(() => null);
    if (!sz) return false;
    const datos = await descomprimir(await readFile(zst));
    paso("leido");
    const tmp = temporal(ruta);
    try {
      await escribirAlDisco(tmp, datos, sz.mode & 0o777);
      paso("temporal");
      if (!(await readFile(tmp)).equals(datos)) throw new Error(`no se pudo descomprimir ${path.basename(ruta)}`);
      await fechar(tmp, sz);
      paso("comprobado");
      await conReintento(() => rename(tmp, ruta));
      await sincronizarCarpeta(path.dirname(ruta));
    } finally {
      await unlink(tmp).catch(() => {});
    }
    paso("nombrado");
    await conReintento(() => unlink(zst));
    paso("borrado");
    return true;
  });
}

/** El `.jsonl` de `sid` en cualquier carpeta de `proyectos` donde haya quedado sólo comprimido, ya restaurado; `null` si no hay. */
export async function restaurarPorSid(proyectos: string, sid: string): Promise<string | null> {
  for (const d of await readdir(proyectos).catch(() => [] as string[])) {
    const f = path.join(proyectos, d, `${sid}.jsonl`);
    if (existsSync(comprimidoDe(f)) && (await restaurarTranscript(f))) return f;
  }
  return null;
}

/** ¿El original es un archivo común que nadie tocó (ni restauró) desde `limiteMs`/`limiteUsoMs`? */
export function quietoDesde(ruta: string, limiteMs: number, limiteUsoMs: number): boolean {
  try {
    const st = lstatSync(ruta);
    return st.isFile() && st.nlink === 1 && st.mtimeMs < limiteMs && st.ctimeMs < limiteUsoMs;
  } catch {
    return false;
  }
}
