// Los transcripts comprimidos de los workers viejos: `<sid>.jsonl` pasa a ser `<sid>.jsonl.zst` (zstd de Node, un único bloque con el tamaño
// original en la cabecera y suma de control). Los escribe `pa --comprimir` (cli/pa/comprimir.ts). Quien lee sigue pidiendo la ruta del
// `.jsonl`: estas funciones abren el original o, si no está, el comprimido en memoria, con el mismo contenido, tamaño y fecha.
// Lo que necesita el archivo de verdad (`claude --resume`) llama a `restaurarTranscript`, que lo descomprime en su lugar.
//
// Nunca se pierde nada. El orden de `comprimirTranscript`: el comprimido se escribe aparte, se relee del disco, se compara byte por byte y toma
// su nombre; con eso confirmado en el disco, el original se aparta (`<sid>.jsonl.apartado`), se vuelve a comparar contra lo comprimido y recién
// ahí se borra. Si alguien escribió en el medio, vuelve a su lugar. Claude Code escribe por el nombre: si lo hace justo cuando el original no
// está, nace un `.jsonl` corto; por eso una conversación puede estar en pedazos (`.zst`, `.apartado`, `.jsonl`, en ese orden) y se lee siempre
// entera (`juntar`). Restaurarla o volver a comprimirla la deja en uno solo. Un `.apartado` existe sólo si ya está el `.zst`.
import { closeSync, constants as FS, existsSync, lstatSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { access, appendFile, link, lstat, open, readdir, readFile, realpath, rename, stat, unlink, utimes } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { constants as Z, zstdCompress, zstdDecompress, zstdDecompressSync } from "node:zlib";
import { conReintento } from "./cli/base/archivo.ts";
import { tomar } from "./cli/base/lock.ts";

const comprimir = promisify(zstdCompress);
/** Un comprimido cortado es un error: Node 22 devuelve lo que alcanzó a leer (o nada) sin quejarse, y pasaría por una conversación vacía. */
const entero = (zst: Buffer, datos: Buffer): Buffer => {
  const n = tamanoOriginal(zst);
  if (n === null ? !datos.length : n !== datos.length) throw new Error("el comprimido está cortado");
  return datos;
};
const descomprimirZst = promisify(zstdDecompress);
const descomprimir = async (zst: Buffer): Promise<Buffer> => entero(zst, await descomprimirZst(zst));
const descomprimirSync = (zst: Buffer): Buffer => entero(zst, zstdDecompressSync(zst));

export const SUFIJO_ZST = ".zst";
/** El comprimido de un transcript, al lado del original. */
export const comprimidoDe = (ruta: string) => `${ruta}${SUFIJO_ZST}`;
export const SUFIJO_APARTADO = ".apartado";
/** El original con otro nombre, mientras se lo compara con el comprimido antes de borrarlo. Queda sólo si se cortó en el medio. */
export const apartadoDe = (ruta: string) => `${ruta}${SUFIJO_APARTADO}`;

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

const NL = 10;
const UUID = '"uuid"';
const VACIO = Buffer.alloc(0);
/** ¿Las últimas líneas de `a` son, enteras, `b`? */
const terminaCon = (a: Buffer, b: Buffer): boolean => {
  const i = a.length - b.length;
  return i >= 0 && (!i || a[i - 1] === NL) && a.subarray(i).equals(b);
};

/**
 * Dos pedazos de la misma conversación, `a` el más viejo, sin perder nada y sin repetir lo que está en los dos: si uno sigue al otro (o lo
 * contiene) sale el más largo; si no, `a` y después lo de `b` que `a` no tiene. «Está en los dos» se decide por mensajes (líneas con `uuid`):
 * las demás (`{"type":"last-prompt"}`) se repiten de verdad y se dejan, salvo que `a` ya termine con todo lo que se le iba a agregar: unir otra
 * vez el mismo pedazo no cambia nada (si no, `borrarApartado` nunca lo daría por guardado y cada intento sumaría una copia).
 */
export function juntar(a: Buffer, b: Buffer): Buffer {
  if (!a.length || b.subarray(0, a.length).equals(a)) return b;
  if (!b.length || terminaCon(a, b)) return a;
  const entero = b;
  const corte = b.indexOf(NL);
  const primera = corte < 0 ? b : b.subarray(0, corte + 1);
  for (let i = a.indexOf(primera); i >= 0; i = a.indexOf(primera, i + 1)) {
    if (i && a[i - 1] !== NL) continue;
    const comun = a.subarray(i, i + b.length);
    if (!b.subarray(0, comun.length).equals(comun) || !comun.includes(UUID)) continue;
    b = b.subarray(comun.length);
    break;
  }
  const lineas = (x: Buffer): Buffer[] => {
    const r: Buffer[] = [];
    for (let i = 0, j; i < x.length; i = j) {
      j = x.indexOf(NL, i) + 1 || x.length;
      r.push(x.subarray(i, j));
    }
    return r;
  };
  const estan = new Set(lineas(a).filter((l) => l.includes(UUID)).map((l) => l.toString("latin1")));
  const nuevas = lineas(b).filter((l) => !estan.has(l.toString("latin1")));
  if (!nuevas.length || (b === entero && terminaCon(a, Buffer.concat(nuevas)))) return a;
  return Buffer.concat([a, a[a.length - 1] === NL ? VACIO : Buffer.from("\n"), ...nuevas]);
}

const esta = (f: string): Promise<boolean> => access(f).then(() => true, () => false);

type Trozo = { datos: Buffer; st: EstadoTranscript };
const juntarTrozos = (ts: Trozo[]): Trozo => {
  const datos = ts.reduce((a, t) => juntar(a, t.datos), VACIO as Buffer);
  return { datos, st: { size: datos.length, mtimeMs: Math.max(...ts.map((t) => t.st.mtimeMs)), ino: ts[ts.length - 1]!.st.ino } };
};
const noExiste = (ruta: string) => Object.assign(new Error(`ENOENT: no such file or directory, open '${ruta}'`), { code: "ENOENT", path: ruta });
/** Veces que se vuelve a mirar si no se encontró ningún pedazo: lo pudieron estar cambiando de nombre. */
const VUELTAS = 3;

/** Un pedazo entero (descomprimido si es un `.zst`), o null si no está. */
async function trozo(f: string): Promise<Trozo | null> {
  try {
    const h = await open(f, "r");
    try {
      const st = await h.stat();
      const datos = await h.readFile();
      return { datos: f.endsWith(SUFIJO_ZST) ? await descomprimir(datos) : datos, st };
    } finally {
      await h.close();
    }
  } catch (e) {
    if (noEsta(e)) return null;
    throw e;
  }
}
function trozoSync(f: string): Trozo | null {
  try {
    const st = statSync(f);
    const datos = readFileSync(f);
    return { datos: f.endsWith(SUFIJO_ZST) ? descomprimirSync(datos) : datos, st };
  } catch (e) {
    if (noEsta(e)) return null;
    throw e;
  }
}

/** La conversación entera, de los pedazos que haya. Se mira del más nuevo al más viejo: al comprimir, cada uno aparece antes de que se vaya el
 *  anterior. Un `.zst` roto se avisa, salvo que haya otro pedazo para mostrar. */
async function leerJunto(ruta: string): Promise<Trozo> {
  for (let i = 0; i < VUELTAS; i++) {
    const o = await trozo(ruta);
    const a = await trozo(apartadoDe(ruta));
    const z = await trozo(comprimidoDe(ruta)).catch((e) => (o || a ? null : Promise.reject(e)));
    // sólo el `.zst`, pero hay un `.jsonl` que recién no estaba (volvió a su lugar, o nació): otra vuelta
    if (z && !o && !a && i < VUELTAS - 1 && (await esta(ruta))) continue;
    const ts = [z, a, o].filter((t) => t !== null);
    if (ts.length) return juntarTrozos(ts);
  }
  throw noExiste(ruta);
}
function leerJuntoSync(ruta: string): Trozo {
  for (let i = 0; i < VUELTAS; i++) {
    const o = trozoSync(ruta);
    const a = trozoSync(apartadoDe(ruta));
    let z: Trozo | null = null;
    try {
      z = trozoSync(comprimidoDe(ruta));
    } catch (e) {
      if (!o && !a) throw e;
    }
    if (z && !o && !a && i < VUELTAS - 1 && existsSync(ruta)) continue;
    const ts = [z, a, o].filter((t) => t !== null);
    if (ts.length) return juntarTrozos(ts);
  }
  throw noExiste(ruta);
}

/** `f()`, o null si el archivo no está. */
const siEsta = <T>(f: () => Promise<T>): Promise<T | null> => f().catch((e) => (noEsta(e) ? null : Promise.reject(e)));

const CABECERA = 18;

/** `stat` del transcript, esté comprimido o no. Rechaza si no está de ninguna forma. */
export async function estadoTranscript(ruta: string): Promise<EstadoTranscript> {
  const z = comprimidoDe(ruta);
  if (!(await esta(z))) {
    const st = await siEsta(() => stat(ruta));
    if (st) return st;
  } else if (!(await esta(ruta)) && !(await esta(apartadoDe(ruta)))) {
    const f = await siEsta(() => open(z, "r"));
    if (f) {
      try {
        const st = await f.stat();
        const b = Buffer.alloc(CABECERA);
        await f.read(b, 0, CABECERA, 0);
        const size = tamanoOriginal(b);
        if (size !== null) return { size, mtimeMs: st.mtimeMs, ino: st.ino };
      } finally {
        await f.close();
      }
    }
  }
  return (await leerJunto(ruta)).st;
}

/** Lo mismo, sin esperar. Tira si no está de ninguna forma. */
export function estadoTranscriptSync(ruta: string): EstadoTranscript {
  const z = comprimidoDe(ruta);
  try {
    if (!existsSync(z)) return statSync(ruta);
    if (!existsSync(ruta) && !existsSync(apartadoDe(ruta))) {
      const f = openSync(z, "r");
      try {
        const b = Buffer.alloc(CABECERA);
        readSync(f, b, 0, CABECERA, 0);
        const st = statSync(z);
        const size = tamanoOriginal(b);
        if (size !== null) return { size, mtimeMs: st.mtimeMs, ino: st.ino };
      } finally {
        closeSync(f);
      }
    }
  } catch (e) {
    if (!noEsta(e)) throw e;
  }
  return leerJuntoSync(ruta).st;
}

/** ¿Está el transcript, entero o comprimido? */
export const hayTranscript = async (ruta: string): Promise<boolean> => (await esta(ruta)) || (await esta(comprimidoDe(ruta))) || esta(apartadoDe(ruta));
export const hayTranscriptSync = (ruta: string): boolean => existsSync(ruta) || existsSync(comprimidoDe(ruta)) || existsSync(apartadoDe(ruta));

/** El contenido entero. Tira ENOENT si no está de ninguna forma. */
export function leerTranscriptSync(ruta: string): Buffer {
  if (!existsSync(comprimidoDe(ruta))) {
    try {
      return readFileSync(ruta);
    } catch (e) {
      if (!noEsta(e)) throw e;
    }
  }
  return leerJuntoSync(ruta).datos;
}

/** Lo que usan los lectores de a pedazos: un `FileHandle` de verdad o, si está comprimido, el contenido en memoria con la misma forma. */
export type Abierto = {
  read(b: Buffer, desde: number, largo: number, pos: number): Promise<{ bytesRead: number }>;
  stat(): Promise<EstadoTranscript>;
  close(): Promise<void>;
};

/** `open(ruta, "r")` que también abre el comprimido. */
export async function abrirTranscript(ruta: string): Promise<Abierto> {
  if (!(await esta(comprimidoDe(ruta)))) {
    const f = await siEsta(() => open(ruta, "r"));
    if (f) return f;
  }
  const { datos, st } = await leerJunto(ruta);
  return {
    read: async (b, desde, largo, pos) => ({ bytesRead: pos >= datos.length ? 0 : datos.copy(b, desde, pos, Math.min(datos.length, pos + largo)) }),
    stat: async () => st,
    close: async () => {},
  };
}

/** Los `.jsonl` de una carpeta a partir de sus nombres, contando los comprimidos con el nombre del original (una vez aunque esté en pedazos). */
export function nombresTranscript(nombres: readonly string[]): string[] {
  const r = new Set<string>();
  for (const n of nombres) {
    if (n.endsWith(".jsonl")) r.add(n);
    else for (const s of [SUFIJO_ZST, SUFIJO_APARTADO]) if (n.endsWith(`.jsonl${s}`)) r.add(n.slice(0, -s.length));
  }
  return [...r];
}

// ---------------------------------------------------------------- escribir

/** Los pasos en los que se puede cortar la luz (los tests matan el proceso, o escriben en la conversación, en cada uno). */
export type Paso = "leido" | "temporal" | "comprobado" | "nombrado" | "apartado" | "comparado" | "borrando" | "borrado";
type Pasos = {
  enPaso?: (p: Paso) => void;
  /** Que los cambios de nombre de una carpeta estén en el disco; `false` si no se pudo confirmar (y entonces no se borra nada). */
  sincronizar?: (dir: string) => Promise<boolean>;
};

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

/** En Windows no se puede abrir una carpeta: NTFS lleva los cambios de nombre en su diario, en orden, y no hace falta. */
async function sincronizarCarpeta(dir: string): Promise<boolean> {
  if (process.platform === "win32") return true;
  try {
    const f = await open(dir, FS.O_RDONLY);
    try {
      await f.sync();
    } finally {
      await f.close();
    }
    return true;
  } catch {
    return false;
  }
}

/** El mismo archivo por dos caminos (`<cuenta>/projects` es un enlace a `~/.claude/projects`) es un solo candado: la clave sale de la carpeta real. */
const claveLock = async (ruta: string): Promise<string> => `${path.join(await realpath(path.dirname(ruta)).catch(() => path.dirname(ruta)), path.basename(ruta))}#zst`;

const conLock = async <T>(ruta: string, f: () => Promise<T>): Promise<T> => {
  const l = await tomar(await claveLock(ruta), { esperarMs: ESPERA_LOCK_MS });
  if (!l) throw new Error(`transcript ocupado: ${path.basename(ruta)}`);
  try {
    return await f();
  } finally {
    await l.liberar();
  }
};

/** `pledgedSrcSize`: sin él, Node 22 y el de Electron (24) no escriben el tamaño en la cabecera, y `guardarZst` descarta el comprimido. */
const zstDe = (datos: Buffer): Promise<Buffer> =>
  comprimir(datos, { pledgedSrcSize: datos.length, params: { [Z.ZSTD_c_compressionLevel]: 10, [Z.ZSTD_c_enableLongDistanceMatching]: 1, [Z.ZSTD_c_windowLog]: 27, [Z.ZSTD_c_checksumFlag]: 1 } });

/** Le pone a `de` el nombre `a` sólo si nadie lo tiene. */
async function ponerSinPisar(de: string, a: string): Promise<boolean> {
  try {
    await link(de, a);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST" || existsSync(a)) return false;
    // un disco sin enlaces duros
    await conReintento(() => rename(de, a));
    return true;
  }
  await conReintento(() => unlink(de));
  return true;
}

type Fechas = { atimeMs?: number; mtimeMs: number };
const fechas = (f: string, st: Fechas) => utimes(f, (st.atimeMs ?? st.mtimeMs) / 1000, st.mtimeMs / 1000);

/** Deja `c` (lo comprimido de `datos`) como el `.zst` de `ruta`, releído del disco y comparado. `false` si `sigue` dijo que no antes de nombrarlo. */
async function guardarZst(ruta: string, datos: Buffer, c: Buffer, st: Fechas & { mode: number }, paso: (p: Paso) => void, sigue: () => Promise<boolean>): Promise<boolean> {
  const zst = comprimidoDe(ruta);
  const tmp = temporal(zst);
  try {
    await escribirAlDisco(tmp, c, st.mode & 0o777);
    paso("temporal");
    const vuelta = await readFile(tmp);
    if (tamanoOriginal(vuelta) !== datos.length || !(await descomprimir(vuelta)).equals(datos)) throw new Error(`el comprimido de ${path.basename(ruta)} no da lo mismo`);
    await fechas(tmp, st);
    paso("comprobado");
    if (!(await sigue())) return false;
    await conReintento(() => rename(tmp, zst));
    return true;
  } finally {
    await unlink(tmp).catch(() => {});
  }
}

/**
 * Borra el `.apartado` de `ruta` sólo si todo lo que tiene ya está en `copia` (el `.zst` o el `.jsonl`, que se relee acá del disco: lo que se
 * tenga en memoria no prueba que siga estando), `copia` sigue siendo ese archivo y `sirve` sigue diciendo que sí.
 * Un proceso que lo tenía abierto puede escribirle en el último instante: eso se rescata del archivo ya sin nombre y vuelve a la carpeta.
 */
async function borrarApartado(ruta: string, copia: string, paso: (p: Paso) => void, sirve: () => Promise<boolean>): Promise<boolean> {
  const f = await open(apartadoDe(ruta), "r");
  try {
    const datos = await f.readFile();
    const guardado = await trozo(copia);
    if (!guardado || !juntar(guardado.datos, datos).equals(guardado.datos)) return false;
    paso("comparado");
    if (!(await sirve()) || (await f.stat()).size !== datos.length) return false;
    const queda = await siEsta(() => stat(copia));
    if (!queda || queda.ino !== guardado.st.ino || queda.size < guardado.st.size) return false;
    paso("borrando");
    await conReintento(() => unlink(apartadoDe(ruta)));
    const de = datos.length;
    const largo = (await f.stat()).size - de;
    if (largo > 0) {
      const resto = Buffer.alloc(largo);
      const { bytesRead } = await f.read(resto, 0, largo, de);
      await appendFile(ruta, resto.subarray(0, bytesRead));
    }
    return true;
  } finally {
    await f.close();
  }
}

const SIN_DISCO = "el disco no confirma los cambios";
const VUELTAS_JUNTAR = 6;

/** Un `.apartado` que quedó de un corte: lo que tenga de más pasa al `.zst` y se va. Con el candado tomado. */
async function plegarApartado(ruta: string, o: Pasos): Promise<void> {
  const sincronizar = o.sincronizar ?? sincronizarCarpeta;
  for (let i = 0; i < VUELTAS_JUNTAR; i++) {
    const st = await siEsta(() => stat(apartadoDe(ruta)));
    const a = st && (await trozo(apartadoDe(ruta)));
    if (!a) return;
    const z = await trozo(comprimidoDe(ruta));
    const todo = z ? juntar(z.datos, a.datos) : a.datos;
    if (!z || !todo.equals(z.datos)) await guardarZst(ruta, todo, await zstDe(todo), st, () => {}, async () => true);
    if (!(await sincronizar(path.dirname(ruta)))) throw new Error(SIN_DISCO);
    if (await borrarApartado(ruta, comprimidoDe(ruta), () => {}, async () => true)) return;
  }
  throw new Error(`transcript ocupado: ${path.basename(ruta)}`);
}

/** Termina lo que dejó un corte entre apartar el original y borrarlo. No toca el `.jsonl`: vale aunque la conversación esté en uso. */
export const terminarApartado = (ruta: string, o: Pasos = {}): Promise<void> => conLock(ruta, () => plegarApartado(ruta, o));

/** Un temporal viejo: se borra si la conversación está en otro archivo. Si es la única copia vuelve a su lugar o, si no se entiende, queda. */
export async function limpiarTemporal(tmp: string): Promise<"borrado" | "rescatado" | "unico"> {
  const destino = tmp.replace(/\.tmp-\d+$/, "");
  const ruta = destino.endsWith(SUFIJO_ZST) ? destino.slice(0, -SUFIJO_ZST.length) : destino;
  return conLock(ruta, async () => {
    if (await hayTranscript(ruta)) {
      await unlink(tmp).catch(() => {});
      return "borrado";
    }
    if (destino === ruta) return "unico"; // un `.jsonl` a medio escribir no se distingue de uno entero
    const sano = await readFile(tmp).then(async (b) => (await descomprimir(b)).length === tamanoOriginal(b)).catch(() => false);
    return sano && (await ponerSinPisar(tmp, destino)) ? "rescatado" : "unico";
  });
}

export type Comprimido = { ok: true; antes: number; despues: number } | { ok: false; motivo: "no-va" | "cambio" | "no-baja" | "roto" | "sin-disco" };

/**
 * Comprime `ruta` y borra el original sólo si el comprimido, releído del disco, da exactamente lo mismo y el original, ya apartado, tampoco
 * tiene nada de más. `sigueSirviendo` se pregunta con el candado tomado, y `enUso` pegado a apartarlo y a borrarlo: entre que se armó la
 * lista y ahora pudieron retomar la conversación. Si al lado hay un comprimido de antes, se juntan.
 */
export function comprimirTranscript(ruta: string, o: Pasos & { sigueSirviendo?: () => boolean | Promise<boolean>; enUso?: () => boolean | Promise<boolean> } = {}): Promise<Comprimido> {
  const paso = o.enPaso ?? (() => {});
  const sincronizar = o.sincronizar ?? sincronizarCarpeta;
  const dir = path.dirname(ruta);
  const zst = comprimidoDe(ruta);
  const libre = async () => !(o.enUso && (await o.enUso()));
  return conLock(ruta, async (): Promise<Comprimido> => {
    if ((o.sigueSirviendo && !(await o.sigueSirviendo())) || !(await libre())) return { ok: false, motivo: "no-va" };
    if (!(await sincronizar(dir))) return { ok: false, motivo: "sin-disco" };
    await plegarApartado(ruta, o);
    const st = await lstat(ruta).catch(() => null);
    // Un enlace (o un archivo con otro nombre más) es de otra carpeta también: no se toca.
    if (!st?.isFile() || st.nlink > 1 || !st.size || st.size > TOPE_BYTES) return { ok: false, motivo: "no-va" };
    const datos = await readFile(ruta);
    // De una pasada cortada, o de una conversación que siguió después de comprimida. Uno que no se puede leer no se pisa.
    let viejo: Buffer | null;
    try {
      viejo = (await trozo(zst))?.datos ?? null;
    } catch {
      return { ok: false, motivo: "roto" };
    }
    const todo = viejo ? juntar(viejo, datos) : datos;
    paso("leido");
    const c = await zstDe(todo);
    if (!viejo && c.length > datos.length * 0.9) return { ok: false, motivo: "no-baja" };
    const igual = async () => {
      const a = await lstat(ruta).catch(() => null);
      return a?.ino === st.ino && a.size === st.size && a.mtimeMs === st.mtimeMs;
    };
    if (!(await guardarZst(ruta, todo, c, st, paso, igual))) return { ok: false, motivo: "cambio" };
    /** El original se queda: si tiene todo lo del comprimido que hay en el disco, el comprimido sobra. */
    const dejarOriginal = async () => {
      const a = viejo ? null : await readFile(ruta).catch(() => null);
      const z = a && (await trozo(zst).catch(() => null));
      if (a && z && juntar(z.datos, a).equals(a)) await unlink(zst).catch(() => {});
    };
    if (!(await sincronizar(dir))) {
      await dejarOriginal();
      return { ok: false, motivo: "sin-disco" };
    }
    paso("nombrado");
    if (!(await igual()) || !(await libre())) {
      await dejarOriginal();
      return { ok: false, motivo: "cambio" };
    }
    await conReintento(() => rename(ruta, apartadoDe(ruta)));
    paso("apartado");
    let listo = false;
    try {
      listo = await borrarApartado(ruta, zst, paso, async () => !(await esta(ruta)) && (await libre()));
    } finally {
      // Si en ese instante nació otro `.jsonl`, quedan los tres pedazos: se lee entero y la próxima pasada (o retomarla) los junta.
      if (!listo && (await esta(apartadoDe(ruta))) && (await ponerSinPisar(apartadoDe(ruta), ruta))) await dejarOriginal();
    }
    if (!listo) return { ok: false, motivo: "cambio" };
    paso("borrado");
    return { ok: true, antes: st.size, despues: c.length };
  });
}

/**
 * Deja el `.jsonl` de verdad en su lugar, entero (juntando los pedazos que haya) y con su fecha, y borra el comprimido. `true` si quedó (o ya
 * estaba); `false` si no hay ninguno. También marca el original como recién usado (cambia su ctime): una pasada de compresión no se lo lleva
 * por un día.
 */
export function restaurarTranscript(ruta: string, o: Pasos & { ahora?: number } = {}): Promise<boolean> {
  if (!hayTranscriptSync(ruta)) return Promise.resolve(false);
  const paso = o.enPaso ?? (() => {});
  const sincronizar = o.sincronizar ?? sincronizarCarpeta;
  const ahora = o.ahora ?? Date.now();
  const zst = comprimidoDe(ruta);
  const fechar = (f: string, st: Fechas) => (ahora - st.mtimeMs > VIEJO_PARA_CLAUDE_MS ? utimes(f, ahora / 1000, ahora / 1000) : fechas(f, st));
  /** ¿El `.jsonl` está en el disco, con su nombre? Sin eso no se borra el comprimido. */
  const enElDisco = async () => {
    try {
      const f = await open(ruta, "r+");
      try {
        await f.sync();
      } finally {
        await f.close();
      }
    } catch {
      return false;
    }
    return sincronizar(path.dirname(ruta));
  };
  return conLock(ruta, async () => {
    for (let i = 0; i < VUELTAS_JUNTAR; i++) {
      await plegarApartado(ruta, o);
      const st = await lstat(ruta).catch(() => null);
      const sz = await siEsta(() => stat(zst));
      const z = sz && (await trozo(zst));
      if (!z || (st && !st.isFile())) {
        if (st?.isFile()) await fechar(ruta, st).catch(() => {});
        return existsSync(ruta);
      }
      const actual = st ? await readFile(ruta) : null;
      const todo = actual ? juntar(z.datos, actual) : z.datos;
      if (st && actual?.equals(todo)) {
        await fechar(ruta, st).catch(() => {});
        if (await enElDisco()) await conReintento(() => unlink(zst));
        return true;
      }
      paso("leido");
      const tmp = temporal(ruta);
      try {
        await escribirAlDisco(tmp, todo, sz.mode & 0o777);
        paso("temporal");
        if (!(await readFile(tmp)).equals(todo)) throw new Error(`no se pudo descomprimir ${path.basename(ruta)}`);
        await fechar(tmp, st && st.mtimeMs > sz.mtimeMs ? st : sz);
        paso("comprobado");
        if (st) await conReintento(() => rename(ruta, apartadoDe(ruta)));
        // Otro `.jsonl` nació en el medio: se junta también, en la vuelta que sigue.
        if (!(await ponerSinPisar(tmp, ruta))) continue;
      } finally {
        await unlink(tmp).catch(() => {});
      }
      paso("nombrado");
      if (await enElDisco()) {
        if (st && !(await borrarApartado(ruta, ruta, () => {}, async () => true))) continue;
        await conReintento(() => unlink(zst));
      }
      paso("borrado");
      return true;
    }
    throw new Error(`transcript ocupado: ${path.basename(ruta)}`);
  });
}

/** El `.jsonl` de `sid` en cualquier carpeta de `proyectos` donde haya quedado comprimido (o en pedazos), ya restaurado; `null` si no hay. */
export async function restaurarPorSid(proyectos: string, sid: string): Promise<string | null> {
  for (const d of await readdir(proyectos).catch(() => [] as string[])) {
    const f = path.join(proyectos, d, `${sid}.jsonl`);
    if ((existsSync(comprimidoDe(f)) || existsSync(apartadoDe(f))) && (await restaurarTranscript(f))) return f;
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
