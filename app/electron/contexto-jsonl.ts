// El lector de los transcripts (.jsonl) del panel de contexto. De cada archivo guarda sólo su resumen (contexto-desglose.ts) y hasta dónde
// leyó: en cada pedido lee lo que el archivo sumó desde entonces, se lo suma al resumen y no retiene el texto. Si se achicó o cambió de
// inodo (lo reescribieron), empieza de cero. Los pedidos de un mismo archivo van en fila: dos lecturas a la vez no cuentan dos veces.
// Lo prueba `tests/contexto-jsonl.test.ts`.
import { cerrarResumen, nuevoEstado, sumarLinea, type EstadoResumen, type Resumen } from "./contexto-desglose.ts";
import { abrirTranscript, estadoTranscript } from "./transcript-zst.ts";

type Lectura = { pos: number; ino: number; estado: EstadoResumen; resto: Buffer };

/** Cuántos resúmenes quedan guardados (el panel mira un líder, unos pocos workers y sus subagentes). Se saca el más viejo. */
export const TOPE = 40;
/** Sin pedirlo en este rato (nadie mira el panel), se suelta todo. */
export const QUIETO_MS = 3 * 60_000;
/** De a cuánto se lee: la primera lectura de un transcript grande no entra entera en memoria. */
const TROZO = 4 * 1024 * 1024;
const NL = 0x0a;
const leidos = new Map<string, Lectura>();
const enFila = new Map<string, Promise<unknown>>();
let reloj: NodeJS.Timeout | null = null;

/** Cuántos archivos hay resumidos y cuánto pesa lo guardado de ellos, aproximado (para los tests). */
export const retenido = () => ({
  archivos: leidos.size,
  bytes: [...leidos.values()].reduce((n, l) => n + l.resto.length + JSON.stringify(l.estado, (_, v) => (v instanceof Map || v instanceof Set ? [...v] : v)).length, 0),
});

type Estado = { size: number; ino: number; mtimeMs: number };

/** Las líneas enteras de `datos` van a `cada`; devuelve lo que quedó a medias. */
function cortar(datos: Buffer, cada: (linea: string) => void): Buffer {
  const corte = datos.lastIndexOf(NL);
  if (corte < 0) return Buffer.from(datos);
  for (const linea of datos.subarray(0, corte).toString("utf8").split("\n")) if (linea) cada(linea);
  return Buffer.from(datos.subarray(corte + 1));
}

/** Lee `ruta` desde `desde` hasta `hasta` de a trozos; `cada` recibe lo leído y dónde quedó. */
async function porTrozos(ruta: string, desde: number, hasta: number, cada: (trozo: Buffer, pos: number) => void): Promise<void> {
  if (hasta <= desde) return;
  const fh = await abrirTranscript(ruta);
  try {
    const buf = Buffer.alloc(Math.min(TROZO, hasta - desde));
    for (let pos = desde; pos < hasta; ) {
      const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, hasta - pos), pos);
      if (!bytesRead) break;
      pos += bytesRead;
      cada(buf.subarray(0, bytesRead), pos);
      // Que el motor atienda lo demás entre trozo y trozo.
      if (pos < hasta) await new Promise((ok) => setImmediate(ok));
    }
  } finally {
    await fh.close();
  }
}

/** Sin resto no se copia: en una primera lectura grande serían megas de más. */
const pegar = (resto: Buffer, trozo: Buffer) => (resto.length ? Buffer.concat([resto, trozo]) : trozo);

async function ponerAlDia(ruta: string, lado: boolean, st: Estado): Promise<Lectura> {
  const clave = `${lado ? 1 : 0}${ruta}`;
  let l = leidos.get(clave);
  if (!l || st.size < l.pos || (l.ino && st.ino && l.ino !== st.ino)) l = { pos: 0, ino: st.ino, estado: nuevoEstado(lado, true), resto: Buffer.alloc(0) };
  const x = l;
  // La posición avanza junto con lo sumado: si una lectura falla a mitad, la próxima sigue sin contar dos veces.
  leidos.delete(clave);
  leidos.set(clave, x);
  await porTrozos(ruta, x.pos, st.size, (trozo, pos) => {
    x.resto = cortar(pegar(x.resto, trozo), (linea) => sumarLinea(x.estado, linea));
    x.pos = pos;
  });
  while (leidos.size > TOPE) leidos.delete(leidos.keys().next().value as string);
  if (reloj) clearTimeout(reloj);
  reloj = setTimeout(() => leidos.clear(), QUIETO_MS);
  reloj.unref();
  return x;
}

/** La última línea, si el archivo no termina en salto de línea y ya está entera: cuenta en la foto sin quedar sumada (vuelve a leerse). */
function conCola(l: Lectura): EstadoResumen {
  if (!l.resto.length) return l.estado;
  const cola = l.resto.toString("utf8");
  try {
    JSON.parse(cola);
  } catch {
    return l.estado;
  }
  const copia = structuredClone(l.estado);
  sumarLinea(copia, cola);
  return copia;
}

export type TranscriptResumido = {
  resumen: Resumen;
  /** Tamaño y fecha del archivo al leerlo: con eso se sabe si cambió desde el último pedido. */
  tam: number;
  mtime: number;
};

/** De a un pedido por archivo. */
function enOrden<T>(ruta: string, hacer: () => Promise<T>): Promise<T> {
  const antes = enFila.get(ruta) ?? Promise.resolve();
  const p = antes.then(hacer);
  const fin = p.catch(() => {});
  enFila.set(ruta, fin);
  void fin.then(() => {
    if (enFila.get(ruta) === fin) enFila.delete(ruta);
  });
  return p;
}

/** El resumen de un transcript (`null` si no hay ruta o no existe), leyendo sólo lo nuevo desde la última vez. `lado`: es de un subagente. */
export function leerResumen(ruta: string | null, o: { lado?: boolean } = {}): Promise<TranscriptResumido | null> {
  if (!ruta) return Promise.resolve(null);
  const lado = o.lado === true;
  return enOrden(ruta, async () => {
    const st = await estadoTranscript(ruta).catch(() => null);
    if (!st) {
      leidos.delete(`${lado ? 1 : 0}${ruta}`);
      return null;
    }
    const l = await ponerAlDia(ruta, lado, st);
    return { resumen: cerrarResumen(conCola(l)), tam: st.size, mtime: st.mtimeMs };
  });
}

export type Transcript = {
  /** Las líneas no vacías: las completas y, si el archivo no termina en salto de línea, la última a medias. */
  lineas: string[];
  tam: number;
  mtime: number;
};

/** Las líneas de un transcript entero, para quien las usa una vez (el resumen de traspaso): no queda nada guardado. */
export async function leerTranscript(ruta: string | null): Promise<Transcript | null> {
  if (!ruta) return null;
  const st = await estadoTranscript(ruta).catch(() => null);
  if (!st) return null;
  const lineas: string[] = [];
  let resto: Buffer = Buffer.alloc(0);
  await porTrozos(ruta, 0, st.size, (trozo) => {
    resto = cortar(pegar(resto, trozo), (linea) => lineas.push(linea));
  });
  if (resto.length) lineas.push(resto.toString("utf8"));
  return { lineas, tam: st.size, mtime: st.mtimeMs };
}
