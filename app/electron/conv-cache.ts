// La conversación de un líder, leída de su transcript sin releerlo entero en cada cambio: por sesión se
// recuerda el estado armado y hasta qué byte se leyó, y cada vez se lee sólo la cola que creció (como
// `temaDe`, electron/tema.ts). Si el archivo se achicó, cambió de inodo o ya no empieza igual (compactación,
// rotación, reescritura), se relee entero una vez.
// Para la primera pantalla (`convCola`), si el archivo es grande y todavía no está entero en memoria, se lee
// sólo el final en ventanas que crecen hacia atrás hasta reunir los últimos mensajes: nunca el archivo entero.
import { adelgazarConv, avanzarConv, conteoDe, convNueva, sumarAConv, visibles, type EstadoConv } from "./lider-arma.ts";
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
/** `uuids`: los de todas las líneas leídas, para notar una que cuelga de más atrás. */
type Cola = Entrada & { inicio: number; peso: number; uuids: Set<string> };

const entradas = new Map<string, Entrada>();
const colas = new Map<string, Cola>();
/** De los chats abiertos por la cola, la cuenta de todo el archivo (`convConteo`): sin textos ni fotos, unos cientos de bytes por mensaje. */
const conteos = new Map<string, Entrada>();
export const MAX_CONTEOS = 8;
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
 * Si la sesión ya estaba entera en memoria (o el archivo es chico, o alcanzó el principio), `parcial` es `false` e `inicio` es 0.
 */
export function convCola(sid: string, archivo: string | null, minMensajes = 60): Promise<{ est: EstadoConv; parcial: boolean; inicio: number }> {
  if (!archivo) return Promise.resolve({ est: convNueva(), parcial: false, inicio: 0 });
  return enTurno(sid, () => avanzarCola(sid, archivo, Math.max(1, minMensajes)));
}

export type Conteo = { compactaciones: number; dejo?: number };

/**
 * Cuántas veces compactó `sid` y lo que quedó después de la última, contando el archivo entero (con sus vueltas atrás). Lo recorre de a
 * pedazos sin retener la conversación y en su propio turno: la página que se pide mientras tanto no lo espera. `null`: no se pudo leer.
 */
export function convConteo(sid: string, archivo: string): Promise<Conteo | null> {
  return enTurno(`conteo:${sid}`, async () => {
    let f: Archivo;
    try {
      f = await abrirTranscript(archivo);
    } catch {
      soltarConteo(sid);
      return null;
    }
    try {
      const { size, ino } = await f.stat();
      let e = conteos.get(sid);
      if (e && (e.archivo !== archivo || e.ino !== ino || size < e.bytes || !(await igualHuella(f, e)))) e = undefined;
      e ??= { archivo, ino, bytes: 0, huella: Buffer.alloc(0), est: convNueva() };
      const est = e.est;
      if (size > e.bytes) await leerCola(f, e, size, () => adelgazarConv(est));
      soltarConteo(sid);
      e.reloj = setTimeout(() => conteos.delete(sid), QUIETA_MS);
      e.reloj.unref();
      conteos.set(sid, e);
      for (const k of conteos.keys()) {
        if (conteos.size <= MAX_CONTEOS) break;
        soltarConteo(k);
      }
      return conteoDe(est);
    } catch {
      soltarConteo(sid);
      return null;
    } finally {
      await f.close().catch(() => {});
    }
  });
}

/** La cuenta al día si ya se había hecho (sólo lee lo que creció); `null` si todavía no: hay que pedirla con `convConteo`. */
export const conteoListo = (sid: string, archivo: string): Promise<Conteo | null> => (conteos.has(sid) ? convConteo(sid, archivo) : Promise.resolve(null));

/** Suelta lo recordado: de una sesión (con lo de cada motor, `sid#familia`) o de todas. */
export function olvidarConv(sid?: string) {
  for (const k of [...entradas.keys()]) if (sid === undefined || k === sid || k.startsWith(`${sid}#`)) soltar(k);
  for (const k of [...colas.keys()]) if (sid === undefined || k === sid || k.startsWith(`${sid}#`)) soltarCola(k);
  for (const k of [...conteos.keys()]) if (sid === undefined || k === sid || k.startsWith(`${sid}#`)) soltarConteo(k);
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

function soltarConteo(sid: string) {
  const c = conteos.get(sid);
  if (c?.reloj) clearTimeout(c.reloj);
  conteos.delete(sid);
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

/** Filtro barato antes de `JSON.parse`: las líneas sin ninguno de estos tipos las descarta `sumarAConv`. */
const interesaLinea = (l: string): boolean =>
  l.includes('"user"') || l.includes('"assistant"') || l.includes('"compact_boundary"') || l.includes('"trama_destrabo"') || l.includes('"queued_command"');

/** Parsea una sola vez las líneas útiles de un tramo completo (terminado en salto de línea). En `uuids` anota las de todas, también las que se saltean. */
function parsearTramo(texto: string, uuids: Set<string>): any[] {
  const objs: any[] = [];
  for (const l of texto.split("\n")) {
    if (!l) continue;
    if (!interesaLinea(l)) {
      const u = /"uuid"\s*:\s*"([^"]+)"/.exec(l)?.[1];
      if (u) uuids.add(u);
      continue;
    }
    try {
      const o = JSON.parse(l);
      objs.push(o);
      if (typeof o?.uuid === "string") uuids.add(o.uuid);
    } catch {}
  }
  return objs;
}

/**
 * De qué líneas de antes de lo leído cuelgan las de `objs`: ahí se volvió atrás, y lo del medio ya no es del chat. `sumarAConv` no lo
 * puede ver porque no conoce esa línea.
 */
function cuelganDeAntes(objs: readonly any[], uuids: ReadonlySet<string>): Set<string> {
  const r = new Set<string>();
  for (const o of objs) {
    if (!o || (o.type !== "user" && o.type !== "assistant") || o.isSidechain === true) continue;
    if (typeof o.parentUuid === "string" && !uuids.has(o.parentUuid)) r.add(o.parentUuid);
  }
  return r;
}

/** ¿Alguna de esas líneas está antes del byte `hasta`? Busca los bytes de su `uuid`, sin parsear nada. */
async function estanAntes(f: Archivo, buscadas: ReadonlySet<string>, hasta: number): Promise<boolean> {
  const agujas = [...buscadas].map((u) => Buffer.from(`"${u}"`));
  const margen = Math.max(...agujas.map((a) => a.length)) + 16;
  const b = Buffer.allocUnsafe(PEDAZO + margen);
  for (let fin = hasta; fin > 0; ) {
    const ini = Math.max(0, fin - PEDAZO);
    // Un poco más allá de `fin`: la que quedó partida entre dos pedazos.
    const largo = Math.min(hasta, fin + margen) - ini;
    const { bytesRead } = await f.read(b, 0, largo, ini);
    const trozo = b.subarray(0, bytesRead);
    for (const a of agujas) {
      // Como `uuid` de una línea, no como `parentUuid` de otra.
      for (let k = trozo.indexOf(a); k >= 0; k = trozo.indexOf(a, k + 1)) if (/"uuid"\s*:\s*$/.test(trozo.toString("latin1", Math.max(0, k - 16), k))) return true;
    }
    fin = ini;
  }
  return false;
}

async function avanzarCola(sid: string, archivo: string, minMensajes: number): Promise<{ est: EstadoConv; parcial: boolean; inicio: number }> {
  let f: Archivo;
  try {
    f = await abrirTranscript(archivo);
  } catch {
    soltar(sid);
    soltarCola(sid);
    return { est: convNueva(), parcial: false, inicio: 0 };
  }
  try {
    const { size, ino } = await f.stat();
    // Si ya tenemos el archivo entero en memoria (o es chico), seguimos por el camino entero.
    const entera = entradas.get(sid);
    if (entera && entera.archivo === archivo && entera.ino === ino && size >= entera.bytes && (await igualHuella(f, entera))) {
      return { est: await avanzarConArchivo(sid, archivo, f), parcial: false, inicio: 0 };
    }
    if (size <= COLA_UMBRAL) {
      return { est: await avanzarConArchivo(sid, archivo, f), parcial: false, inicio: 0 };
    }
    // Si ya tenemos una cola válida con suficientes mensajes, sólo avanzamos lo que creció al final.
    const c = colas.get(sid);
    if (c && c.archivo === archivo && c.ino === ino && size >= c.bytes && (await igualHuella(f, c)) && visibles(c.est.todos).length >= minMensajes) {
      let sirve = true;
      if (size > c.bytes) {
        try {
          const nuevos: any[] = [];
          await leerCola(f, c, size, (texto) => void nuevos.push(...parsearTramo(texto, c.uuids)));
          const fuera = cuelganDeAntes(nuevos, c.uuids);
          sirve = !fuera.size || !(await estanAntes(f, fuera, c.inicio));
          c.peso = Math.max(0, c.bytes - c.inicio);
        } catch (err) {
          soltarCola(sid);
          throw err;
        }
      }
      // Si no, se volvió atrás a un mensaje anterior a lo leído: se arma de nuevo con una ventana que lo alcance.
      if (sirve) {
        lecturas.incrementales++;
        guardarCola(sid, c);
        return { est: c.est, parcial: c.inicio > 0, inicio: c.inicio };
      }
    }
    soltarCola(sid);
    // Leemos sólo desde el final en ventanas crecientes sin releer ni reparsear ningún byte ya leído.
    let ventana = COLA_INICIAL;
    let inicio = size;
    let sobraInicio: Buffer = Buffer.alloc(0);
    let asentado = false;
    let ultObj: unknown = undefined;
    let bytesLeidos = 0;
    const bloques: any[][] = [];
    const uuids = new Set<string>();
    /** Las que cuelgan de una línea que no está en ningún lado del archivo: no se buscan otra vez. */
    const perdidas = new Set<string>();
    let candidatos = 0;
    let est = convNueva();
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
      const buf = sobraInicio.length ? Buffer.concat([trozo, sobraInicio]) : trozo;
      inicio = nuevo;

      let limite = buf.length;
      if (!asentado) {
        const fin = buf.lastIndexOf(10);
        if (fin < 0) {
          if (inicio === 0) {
            if (buf.length) {
              const txt = buf.toString("utf8");
              try {
                const parsed = JSON.parse(txt);
                if (parsed !== undefined) {
                  ultObj = parsed;
                  bytesLeidos = size;
                }
              } catch {}
            }
            sobraInicio = Buffer.alloc(0);
            asentado = true;
            limite = 0;
          } else {
            sobraInicio = buf;
            ventana *= 2;
            continue;
          }
        } else {
          asentado = true;
          bytesLeidos = inicio + fin + 1;
          const resto = buf.subarray(fin + 1);
          if (resto.length) {
            const txt = resto.toString("utf8");
            try {
              const parsed = JSON.parse(txt);
              if (parsed !== undefined) {
                ultObj = parsed;
                bytesLeidos = size;
              }
            } catch {}
          }
          limite = fin + 1;
        }
      }

      if (limite > 0) {
        const cuerpo = limite === buf.length ? buf : buf.subarray(0, limite);
        let corte = 0;
        if (inicio > 0) {
          const primero = cuerpo.indexOf(10);
          if (primero < 0) {
            sobraInicio = cuerpo;
            corte = cuerpo.length;
          } else {
            sobraInicio = cuerpo.subarray(0, primero + 1);
            corte = primero + 1;
          }
        } else {
          sobraInicio = Buffer.alloc(0);
        }
        if (corte < cuerpo.length) {
          const objs = parsearTramo(cuerpo.toString("utf8", corte, cuerpo.length), uuids);
          if (objs.length) {
            bloques.unshift(objs);
            candidatos += objs.length;
          }
        }
      }

      if (inicio > 0 && candidatos + (ultObj !== undefined ? 1 : 0) < minMensajes) {
        ventana *= 2;
        continue;
      }
      if (inicio > 0) {
        const objs = ultObj === undefined ? bloques.flat() : [...bloques.flat(), ultObj];
        if (typeof (ultObj as any)?.uuid === "string") uuids.add((ultObj as any).uuid);
        // La primera cuelga siempre de la de antes, que no se leyó: arriba de ella no hay nada que descartar.
        const primera = objs.findIndex((o) => (o?.type === "user" || o?.type === "assistant") && o.isSidechain !== true);
        const fuera = cuelganDeAntes(objs.slice(primera + 1), uuids);
        for (const u of perdidas) fuera.delete(u);
        if (fuera.size) {
          if (await estanAntes(f, fuera, inicio + sobraInicio.length)) {
            ventana *= 2;
            continue;
          }
          for (const u of fuera) perdidas.add(u);
        }
      }
      est = convNueva();
      for (const blk of bloques) for (const o of blk) sumarAConv(est, o);
      if (ultObj !== undefined) sumarAConv(est, ultObj);
      if (inicio === 0 || visibles(est.todos).length >= minMensajes) break;
      ventana *= 2;
    }
    const n = Math.min(HUELLA, bytesLeidos);
    const h = Buffer.alloc(n);
    if (n) await f.read(h, 0, n, bytesLeidos - n);
    if (inicio === 0) {
      lecturas.completas++;
      guardar(sid, { archivo, ino, bytes: bytesLeidos, huella: h, est });
      return { est, parcial: false, inicio: 0 };
    }
    const inicioLinea = inicio + sobraInicio.length;
    lecturas.colas++;
    guardarCola(sid, { archivo, ino, inicio: inicioLinea, bytes: bytesLeidos, peso: Math.max(0, bytesLeidos - inicioLinea), huella: h, est, uuids });
    return { est, parcial: true, inicio: inicioLinea };
  } catch {
    return { est: convNueva(), parcial: false, inicio: 0 };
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

/** Suma al estado lo que hay entre `e.bytes` y `size`, sólo por líneas completas. `sumado`: cada tramo, ya sumado. */
async function leerCola(f: Archivo, e: Entrada, size: number, sumado?: (texto: string) => void): Promise<void> {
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
    const texto = buf.toString("utf8", 0, fin + 1);
    avanzarConv(e.est, texto);
    sumado?.(texto);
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
      sumado?.(txt);
      e.bytes = size;
    }
  }
  const n = Math.min(HUELLA, e.bytes);
  const h = Buffer.alloc(n);
  if (n) await f.read(h, 0, n, e.bytes - n);
  e.huella = h;
}
