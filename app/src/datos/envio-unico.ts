// Una clave por mensaje de la persona. El motor recuerda las que ya recibió (electron/cli/llamada-unica.ts): si la red se corta al
// mandar y el mismo texto se reintenta con la misma clave, al líder le llega una sola vez.

type Pendiente = { sid: string; firma: string; clave: string; ts: number };

const GUARDADO = "trama:envios";
/** Lo que el motor recuerda una clave: más viejo que esto ya no sirve reusarlo. */
const VIGENCIA_MS = 60 * 60_000;
const TOPE = 30;
/** Las que están viajando desde esta página: un segundo mensaje igual mientras tanto es otro mensaje, no un reintento. */
const viajando = new Set<string>();
let enMemoria: Pendiente[] = [];

/** Lo sin confirmar. En `localStorage` para que sobreviva a que el celular recargue la página; sin él, en memoria. */
function leer(): Pendiente[] {
  let lista = enMemoria;
  try {
    const x: unknown = JSON.parse(globalThis.localStorage.getItem(GUARDADO) ?? "[]");
    if (Array.isArray(x)) lista = x as Pendiente[];
  } catch {
    // Sin almacenamiento (o roto): queda lo de memoria.
  }
  return lista.filter((p) => Date.now() - p?.ts < VIGENCIA_MS);
}

function guardar(lista: Pendiente[]) {
  enMemoria = lista.slice(-TOPE);
  try {
    globalThis.localStorage.setItem(GUARDADO, JSON.stringify(enMemoria));
  } catch {
    // Lleno o bloqueado: queda en memoria.
  }
}

/** Huella corta del mensaje: en el almacenamiento no queda lo escrito. */
const firmar = (x: { texto: string; imagenes?: readonly { datos: string }[] }): string => huella(JSON.stringify([x.texto, (x.imagenes ?? []).map((i) => i.datos)]));

export function huella(s: string): string {
  let a = 0x811c9dc5;
  let b = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b, 33) ^ c;
  }
  return `${s.length}.${a >>> 0}.${b >>> 0}`;
}

/** Vaciaron la caja de ese líder: lo que se escriba después es un mensaje nuevo, aunque diga lo mismo. */
export function olvidarEnvios(sid: string) {
  guardar(leer().filter((p) => p.sid !== sid || viajando.has(p.clave)));
}

/**
 * Manda con la clave del mensaje: la misma si es el reintento de uno que no se confirmó, una nueva si cambió o ya había llegado.
 */
export async function envioUnico<T>(sid: string, x: { texto: string; imagenes?: readonly { datos: string }[] }, mandar: (clave: string) => Promise<T>): Promise<T> {
  const firma = firmar(x);
  // Con otro texto en el medio, lo que no salió queda abandonado.
  const lista = leer().filter((p) => p.sid !== sid || p.firma === firma || viajando.has(p.clave));
  const ya = lista.find((p) => p.sid === sid && p.firma === firma && !viajando.has(p.clave));
  const clave = ya?.clave ?? globalThis.crypto.randomUUID();
  guardar(ya ? lista : [...lista, { sid, firma, clave, ts: Date.now() }]);
  viajando.add(clave);
  try {
    const r = await mandar(clave);
    guardar(leer().filter((p) => p.clave !== clave));
    return r;
  } finally {
    viajando.delete(clave);
  }
}
