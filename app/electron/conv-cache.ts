// La conversación de un líder, leída de su transcript sin releerlo entero en cada cambio: por sesión se
// recuerda el estado armado y hasta qué byte se leyó, y cada vez se lee sólo la cola que creció (como
// `temaDe`, electron/tema.ts). Si el archivo se achicó, cambió de inodo o ya no empieza igual (compactación,
// rotación, reescritura), se relee entero una vez.
// Para la primera pantalla (`convCola`), si el archivo es grande y todavía no está entero en memoria, se lee
// sólo el final en ventanas que crecen hacia atrás hasta reunir los últimos mensajes: nunca el archivo entero.
import { avanzarConv, convNueva, visibles, type EstadoConv } from "./lider-arma.ts";
import { abrirTranscript, type Abierto as Archivo } from "./transcript-zst.ts";

/** Más de esto por lectura: un transcript enorme se lee de a pedazos, sin cargarlo entero. */
const PEDAZO = 1 << 22;
/** Por debajo de esto (512 KB) alcanza con leer el archivo entero de una. */
export const COLA_UMBRAL = 1 << 19;
/** Primera ventana desde el final al abrir un transcript grande (1 MB; crece al doble si faltan mensajes). */
const COLA_INICIAL = 1 << 20;
/** Los últimos bytes leídos: si ya no están donde estaban, el archivo se reescribió. */
const HUELLA = 64;
/** Sesiones con su estado en memoria (las más usadas): lo demás se arma de nuevo al abrirlo. */
export const MAX_SESIONES = 8;
/** Y cuánto transcript suman: con chats grandes, ocho eran cientos de MB. Las dos últimas quedan siempre (ir y volver no relee). */
export const MAX_BYTES = 64 * 1024 * 1024;
/** Tope aparte para las colas (sólo los últimos MB de los chats recién abiertos): nunca crece sin límite. */
export const MAX_COLAS = 8;
export const MAX_BYTES_COLA = 32 * 1024 * 1024;
/** Una conversación que nadie pidió en este rato se suelta (un chat cerrado, o uno que se miró de pasada). */
export const QUIETA_MS = 10 * 60_000;

type Entrada = { archivo: string; ino: number; bytes: number; huella: Buffer; est: EstadoConv; reloj?: NodeJS.Timeout };
type Cola = Entrada & { inicio: number; peso: number };

const entradas = new Map<string, Entrada>();
const colas = new Map<string, Cola>();
/** Una lectura por sesión a la vez: dos juntas avanzarían el mismo estado dos veces. */
const turnos = new Map<string, Promise<unknown>>();

/** Cuántas veces se leyó desde cero, cuántas sólo lo nuevo y cuántas sólo la cola (para los tests y la medición). */
export const lecturas = { completas: 0, incrementales: 0, colas: 0 };

function enTurno<T>(sid: string, fn: () => Promise<T>): Promise<T> {
  const antes = turnos.get(sid) ?? Promise.resolve();
  const esta = antes.catch(() => {}).then(fn);
  turnos.set(sid, esta);
  void esta.finally(() => {
    if (turnos.get(sid) === esta) turnos.delete(sid);
  });
  return esta;
}

/** El estado de la conversación de `sid` al día con su transcript. Nunca rechaza: sin archivo, vacío. */
export function convDe(sid: string, archivo: string | null): Promise<EstadoConv> {
  if (!archivo) return Promise.resolve(convNueva());
  return enTurno(sid, () => avanzar(sid, archivo));
}

/**
 * Los últimos `minMensajes` mensajes visibles de `sid` sin leer el archivo entero si es grande.
 * Si la sesión ya estaba entera en memoria (o el archivo es chico, o alcanzó el principio), `parcial` es `false`.
 */
export function convCola(sid: string, archivo: string | null, minMensajes = 60): Promise<{ est: EstadoConv; parcial: boolean }> {
  if (!archivo) return Promise.resolve({ est: convNueva(), parcial: false });
  return enTurno(sid, () => avanzarCola(sid, archivo, Math.max(1, minMensajes)));
}

/** Suelta lo recordado: de una sesión (con lo de cada motor, `sid#familia`) o de todas. */
export function olvidarConv(sid?: string) {
  for (const k of [...entradas.keys()]) if (sid === undefined || k === sid || k.startsWith(`${sid}#`)) soltar(k);
  for (const k of [...colas.keys()]) if (sid === undefined || k === sid || k.startsWith(`${sid}#`)) soltarCola(k);
}

/** Cuánto hay retenido: sesiones y bytes de transcript (para los tests). */
export const retenidas = () => ({
  sesiones: entradas.size + colas.size,
  bytes: [...entradas.values()].reduce((n, e) => n + e.bytes, 0) + [...colas.values()].reduce((n, c) => n + c.peso, 0),
});

function soltar(sid: string) {
  const e = entradas.get(sid);
  if (e?.reloj) clearTimeout(e.reloj);
  entradas.delete(sid);
}

function soltarCola(sid: string) {
  const c = colas.get(sid);
  if (c?.reloj) clearTimeout(c.reloj);
  colas.delete(sid);
}

/** La deja como la más usada, rearma su reloj y suelta las que sobran (por cantidad o por peso). */
function guardar(sid: string, e: Entrada) {
  soltarCola(sid);
  if (e.reloj) clearTimeout(e.reloj);
  e.reloj = setTimeout(() => entradas.delete(sid), QUIETA_MS);
  e.reloj.unref();
  entradas.delete(sid);
  entradas.set(sid, e);
  let bytes = [...entradas.values()].reduce((n, x) => n + x.bytes, 0);
  for (const [k, v] of entradas) {
    if (entradas.size <= 2 || (entradas.size <= MAX_SESIONES && bytes <= MAX_BYTES)) break;
    soltar(k);
    bytes -= v.bytes;
  }
}

function guardarCola(sid: string, c: Cola) {
  if (c.reloj) clearTimeout(c.reloj);
  c.reloj = setTimeout(() => colas.delete(sid), QUIETA_MS);
  c.reloj.unref();
  colas.delete(sid);
  colas.set(sid, c);
  let bytes = [...colas.values()].reduce((n, x) => n + x.peso, 0);
  for (const [k, v] of colas) {
    if (colas.size <= 2 || (colas.size <= MAX_COLAS && bytes <= MAX_BYTES_COLA)) break;
    soltarCola(k);
    bytes -= v.peso;
  }
}

async function avanzar(sid: string, archivo: string): Promise<EstadoConv> {
  let f: Archivo;
  try {
    f = await abrirTranscript(archivo);
  } catch {
    soltar(sid);
    soltarCola(sid);
    return convNueva();
  }
  try {
    return await avanzarConArchivo(sid, archivo, f);
  } catch {
    return convNueva();
  } finally {
    await f.close().catch(() => {});
  }
}

async function avanzarConArchivo(sid: string, archivo: string, f: Archivo): Promise<EstadoConv> {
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
}

/** Cuenta los saltos de línea en un buffer sin decodificar UTF-8. */
function contarSaltos(buf: Buffer): number {
  let n = 0;
  for (let i = buf.indexOf(10); i >= 0; i = buf.indexOf(10, i + 1)) n++;
  return n;
}

async function avanzarCola(sid: string, archivo: string, minMensajes: number): Promise<{ est: EstadoConv; parcial: boolean }> {
  let f: Archivo;
  try {
    f = await abrirTranscript(archivo);
  } catch {
    soltar(sid);
    soltarCola(sid);
    return { est: convNueva(), parcial: false };
  }
  try {
    const { size, ino } = await f.stat();
    // Si ya tenemos el archivo entero en memoria (o es chico), seguimos por el camino entero.
    const entera = entradas.get(sid);
    if (entera && entera.archivo === archivo && entera.ino === ino && size >= entera.bytes && (await igualHuella(f, entera))) {
      return { est: await avanzarConArchivo(sid, archivo, f), parcial: false };
    }
    if (size <= COLA_UMBRAL) {
      return { est: await avanzarConArchivo(sid, archivo, f), parcial: false };
    }
    // Si ya tenemos una cola válida con suficientes mensajes, sólo avanzamos lo que creció al final.
    const c = colas.get(sid);
    if (c && c.archivo === archivo && c.ino === ino && size >= c.bytes && (await igualHuella(f, c)) && visibles(c.est.todos).length >= minMensajes) {
      lecturas.incrementales++;
      if (size > c.bytes) {
        try {
          await leerCola(f, c, size);
          c.peso = Math.max(0, c.bytes - c.inicio);
        } catch (err) {
          soltarCola(sid);
          throw err;
        }
      }
      guardarCola(sid, c);
      return { est: c.est, parcial: c.inicio > 0 };
    }
    soltarCola(sid);
    // Leemos sólo desde el final en ventanas crecientes sin releer bytes ya leídos.
    let ventana = COLA_INICIAL;
    let inicio = size;
    let saltos = 0;
    const trozos: Buffer[] = [];
    let est = convNueva();
    let bytesLeidos = size;
    while (inicio > 0) {
      const nuevo = Math.max(0, size - ventana);
      const largo = inicio - nuevo;
      const b = Buffer.allocUnsafe(largo);
      let pos = 0;
      while (pos < largo) {
        const { bytesRead } = await f.read(b, pos, largo - pos, nuevo + pos);
        if (bytesRead <= 0) break;
        pos += bytesRead;
      }
      const trozo = pos === largo ? b : b.subarray(0, pos);
      trozos.unshift(trozo);
      saltos += contarSaltos(trozo);
      inicio = nuevo;
      // Si todavía no hay ni tantas líneas como mensajes pedidos (p. ej. bloques enormes de base64), ampliamos antes de parsear.
      if (inicio > 0 && saltos < minMensajes) {
        ventana *= 2;
        continue;
      }
      const todo = trozos.length === 1 ? trozos[0]! : Buffer.concat(trozos);
      const desde = inicio > 0 ? todo.indexOf(10) : -1;
      const corte = inicio > 0 && desde >= 0 ? desde + 1 : 0;
      const fin = todo.lastIndexOf(10);
      est = convNueva();
      if (fin >= corte) {
        avanzarConv(est, todo.toString("utf8", corte, fin + 1));
        bytesLeidos = inicio + fin + 1;
        const resto = todo.subarray(fin + 1);
        if (resto.length) {
          const txt = resto.toString("utf8");
          let enteraUlt = false;
          try {
            enteraUlt = JSON.parse(txt) !== undefined;
          } catch {}
          if (enteraUlt) {
            avanzarConv(est, txt);
            bytesLeidos = size;
          }
        }
      } else if (inicio === 0 && todo.length) {
        const txt = todo.toString("utf8");
        let enteraUlt = false;
        try {
          enteraUlt = JSON.parse(txt) !== undefined;
        } catch {}
        if (enteraUlt) {
          avanzarConv(est, txt);
          bytesLeidos = size;
        } else bytesLeidos = 0;
      }
      if (inicio === 0 || visibles(est.todos).length >= minMensajes) break;
      ventana *= 2;
    }
    const n = Math.min(HUELLA, bytesLeidos);
    const h = Buffer.alloc(n);
    if (n) await f.read(h, 0, n, bytesLeidos - n);
    if (inicio === 0) {
      lecturas.completas++;
      guardar(sid, { archivo, ino, bytes: bytesLeidos, huella: h, est });
      return { est, parcial: false };
    }
    lecturas.colas++;
    guardarCola(sid, { archivo, ino, inicio, bytes: bytesLeidos, peso: Math.max(0, bytesLeidos - inicio), huella: h, est });
    return { est, parcial: true };
  } catch {
    return { est: convNueva(), parcial: false };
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
