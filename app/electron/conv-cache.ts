// La conversación de un líder, leída de su transcript sin releerlo entero en cada cambio: por sesión se
// recuerda el estado armado y hasta qué byte se leyó, y cada vez se lee sólo la cola que creció (como
// `temaDe`, electron/tema.ts). Si el archivo se achicó, cambió de inodo o ya no empieza igual (compactación,
// rotación, reescritura), se relee entero una vez.
import { avanzarConv, convNueva, type EstadoConv } from "./lider-arma.ts";
import { abrirTranscript, type Abierto as Archivo } from "./transcript-zst.ts";

/** Más de esto por lectura: un transcript enorme se lee de a pedazos, sin cargarlo entero. */
const PEDAZO = 1 << 22;
/** Los últimos bytes leídos: si ya no están donde estaban, el archivo se reescribió. */
const HUELLA = 64;
/** Sesiones con su estado en memoria (las más usadas): lo demás se arma de nuevo al abrirlo. */
export const MAX_SESIONES = 8;
/** Y cuánto transcript suman: con chats grandes, ocho eran cientos de MB. Las dos últimas quedan siempre (ir y volver no relee). */
export const MAX_BYTES = 64 * 1024 * 1024;
/** Una conversación que nadie pidió en este rato se suelta (un chat cerrado, o uno que se miró de pasada). */
export const QUIETA_MS = 10 * 60_000;

type Entrada = { archivo: string; ino: number; bytes: number; huella: Buffer; est: EstadoConv; reloj?: NodeJS.Timeout };

const entradas = new Map<string, Entrada>();
/** Una lectura por sesión a la vez: dos juntas avanzarían el mismo estado dos veces. */
const turnos = new Map<string, Promise<unknown>>();

/** Cuántas veces se leyó desde cero y cuántas sólo la cola (para los tests y la medición). */
export const lecturas = { completas: 0, incrementales: 0 };

/** El estado de la conversación de `sid` al día con su transcript. Nunca rechaza: sin archivo, vacío. */
export function convDe(sid: string, archivo: string | null): Promise<EstadoConv> {
  if (!archivo) return Promise.resolve(convNueva());
  const antes = turnos.get(sid) ?? Promise.resolve();
  const esta = antes.catch(() => {}).then(() => avanzar(sid, archivo));
  turnos.set(sid, esta);
  void esta.finally(() => {
    if (turnos.get(sid) === esta) turnos.delete(sid);
  });
  return esta;
}

/** Suelta lo recordado: de una sesión (con lo de cada motor, `sid#familia`) o de todas. */
export function olvidarConv(sid?: string) {
  for (const k of [...entradas.keys()]) if (sid === undefined || k === sid || k.startsWith(`${sid}#`)) soltar(k);
}

/** Cuánto hay retenido: sesiones y bytes de transcript (para los tests). */
export const retenidas = () => ({ sesiones: entradas.size, bytes: [...entradas.values()].reduce((n, e) => n + e.bytes, 0) });

function soltar(sid: string) {
  const e = entradas.get(sid);
  if (e?.reloj) clearTimeout(e.reloj);
  entradas.delete(sid);
}

/** La deja como la más usada, rearma su reloj y suelta las que sobran (por cantidad o por peso). */
function guardar(sid: string, e: Entrada) {
  if (e.reloj) clearTimeout(e.reloj);
  e.reloj = setTimeout(() => entradas.delete(sid), QUIETA_MS);
  e.reloj.unref();
  entradas.delete(sid);
  entradas.set(sid, e);
  let bytes = retenidas().bytes;
  for (const [k, v] of entradas) {
    if (entradas.size <= 2 || (entradas.size <= MAX_SESIONES && bytes <= MAX_BYTES)) break;
    soltar(k);
    bytes -= v.bytes;
  }
}

async function avanzar(sid: string, archivo: string): Promise<EstadoConv> {
  let f: Archivo;
  try {
    f = await abrirTranscript(archivo);
  } catch {
    soltar(sid);
    return convNueva();
  }
  try {
    const { size, ino } = await f.stat();
    let e = entradas.get(sid);
    if (e && (e.archivo !== archivo || e.ino !== ino || size < e.bytes || !(await igualHuella(f, e)))) e = undefined;
    if (!e) {
      e = { archivo, ino, bytes: 0, huella: Buffer.alloc(0), est: convNueva() };
      lecturas.completas++;
    } else lecturas.incrementales++;
    if (entradas.get(sid) !== e) soltar(sid);
    if (size > e.bytes) {
      try {
        await leerCola(f, e, size);
      } catch (err) {
        // A medias: el estado puede tener una mitad sumada. Se descarta y se arma de nuevo la próxima.
        soltar(sid);
        throw err;
      }
    }
    // Recién ahora se sabe cuánto pesa.
    guardar(sid, e);
    return e.est;
  } catch {
    return convNueva();
  } finally {
    await f.close().catch(() => {});
  }
}

async function igualHuella(f: Archivo, e: Entrada): Promise<boolean> {
  if (!e.huella.length) return true;
  const b = Buffer.alloc(e.huella.length);
  const { bytesRead } = await f.read(b, 0, b.length, e.bytes - e.huella.length);
  return bytesRead === b.length && b.equals(e.huella);
}

/** Suma al estado lo que hay entre `e.bytes` y `size`, sólo por líneas completas. */
async function leerCola(f: Archivo, e: Entrada, size: number): Promise<void> {
  let pos = e.bytes;
  let resto: Buffer = Buffer.alloc(0);
  const chunk = Buffer.alloc(Math.min(PEDAZO, size - pos));
  while (pos < size) {
    const { bytesRead } = await f.read(chunk, 0, Math.min(chunk.length, size - pos), pos);
    if (bytesRead <= 0) break;
    pos += bytesRead;
    const buf = resto.length ? Buffer.concat([resto, chunk.subarray(0, bytesRead)]) : chunk.subarray(0, bytesRead);
    // Corta en el último salto de línea: un carácter de varios bytes no queda partido.
    const fin = buf.lastIndexOf(10);
    if (fin < 0) {
      resto = Buffer.from(buf);
      continue;
    }
    avanzarConv(e.est, buf.toString("utf8", 0, fin + 1));
    e.bytes = pos - (buf.length - (fin + 1));
    resto = Buffer.from(buf.subarray(fin + 1));
  }
  // Una última línea sin salto que ya es un JSON entero cuenta (un objeto no es prefijo de otro).
  if (resto.length && pos === size) {
    const txt = resto.toString("utf8");
    let entera = false;
    try {
      entera = JSON.parse(txt) !== undefined;
    } catch {}
    if (entera) {
      avanzarConv(e.est, txt);
      e.bytes = size;
    }
  }
  const n = Math.min(HUELLA, e.bytes);
  const h = Buffer.alloc(n);
  if (n) await f.read(h, 0, n, e.bytes - n);
  e.huella = h;
}
