// Lo puro del achicado de video (datos/achicar-video.ts): con la duración, el tamaño, los cuadros y el tope, decide a qué lado, a
// cuántos cuadros y con cuántos kilobits se codifica. Sin WebCodecs ni DOM: lo cubre tests/achicar-video.test.ts.

/** A qué parte del tope se apunta: el codificador no es exacto. */
export const MARGEN = 0.9;
/** A qué parte del tope apunta la segunda vuelta, si la primera se pasó. */
export const MARGEN_SEGUNDA = 0.85;
/** Lado mayor, del mejor al más chico. */
export const LADOS = [1280, 960, 720, 480] as const;
export const CUADROS_MAX = 30;
/** En el lado más chico, si los bits no alcanzan, se bajan los cuadros: mejor nítido y a saltos que un manchón fluido. */
export const CUADROS_POCOS = 15;
/** Bits por píxel y por cuadro: debajo de esto conviene un lado más chico; arriba de `BPP_MAXIMO` ya no se gana nada que se vea. */
export const BPP_MINIMO = 0.06;
export const BPP_MAXIMO = 0.15;
/**
 * El piso: con menos que esto de video no se achica, se contesta «largo». Criterio: 100 kbit/s es lo que da 0,05 bits por píxel en
 * 480×270 a 15 cuadros; ahí todavía se lee un texto grande y se reconoce una cara. Se comprobó mirando cuadros de una escena con
 * movimiento y texto (scripts/prueba-achicar-video.mjs la deja con `FOTOS=`). Con un tope de 25 MB son unos 20 minutos de video.
 */
export const PISO_VIDEO_KBITS = 100;

export type EntradaPlan = {
  /** Segundos. */
  duracion: number;
  /** Como se ve: con el giro ya aplicado. */
  ancho: number;
  alto: number;
  /** Cuadros por segundo del original (0: no se sabe). */
  fps: number;
  /** Bytes. */
  tope: number;
  /** Lo que va a ocupar el audio en la salida (0: sin audio). */
  kbitsAudio: number;
  /** Cuánto del video calculado se pide: 1 en la primera vuelta, menos en la segunda. */
  factor?: number;
};

export type Plan = { ancho: number; alto: number; cuadros: number; kbitsVideo: number };

/** Los kilobits por segundo que entran en total (video, audio e índice) para esa duración. */
export const kbitsTotales = (tope: number, duracion: number): number => (tope * MARGEN * 8) / Math.max(duracion, 0.1) / 1000;

/** El índice de un MP4: unos 12 bytes por cuadro y por paquete de audio. En un video largo son megas. */
export const kbitsIndice = (cuadros: number, conAudio: boolean): number => ((cuadros + (conAudio ? 47 : 0)) * 12 * 8) / 1000;

/** Cuánto audio pedir si hay que recodificarlo, según lo que entra en total. */
export const kbitsAudioDeseados = (totales: number): number =>
  totales >= 1000 ? 128 : totales >= 500 ? 96 : totales >= 250 ? 64 : totales >= 180 ? 48 : 32;

/** Un AAC se copia sin recodificar si no se lleva más de un cuarto de lo que entra, o no pesa más que lo que se pediría. */
export const entraCopiado = (kbitsOrigen: number, totales: number): boolean =>
  kbitsOrigen <= 256 && kbitsOrigen <= Math.max(totales * 0.25, kbitsAudioDeseados(totales));

const par = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

/** Ancho y alto (pares, como pide H.264) con el lado mayor hasta `lado`: misma proporción, nunca más grande que el original. */
export function medidas(ancho: number, alto: number, lado: number): { ancho: number; alto: number } {
  const mayor = Math.max(ancho, alto);
  if (mayor <= lado) return { ancho: par(ancho), alto: par(alto) };
  const f = lado / mayor;
  // Al par más cercano: redondear para abajo deformaría más.
  const cerca = (n: number) => Math.max(2, Math.round((n * f) / 2) * 2);
  return { ancho: cerca(ancho), alto: cerca(alto) };
}

/** Con qué se codifica; `null` si es tan largo que ni en lo más chico queda algo que se entienda. */
export function planear(e: EntradaPlan): Plan | null {
  const origen = e.fps > 0 ? Math.min(e.fps, CUADROS_MAX) : CUADROS_MAX;
  const disponibles = (cuadros: number) => kbitsTotales(e.tope, e.duracion) - kbitsIndice(cuadros, e.kbitsAudio > 0) - e.kbitsAudio;
  if (disponibles(Math.min(origen, CUADROS_POCOS)) < PISO_VIDEO_KBITS) return null;
  const factor = e.factor ?? 1;
  const bpp = (kbits: number, m: { ancho: number; alto: number }, cuadros: number) => (kbits * 1000) / (m.ancho * m.alto * cuadros);
  let cuadros = origen;
  let m: { ancho: number; alto: number } | null = null;
  for (const lado of LADOS) {
    const c = medidas(e.ancho, e.alto, lado);
    if (bpp(disponibles(cuadros) * factor, c, cuadros) >= BPP_MINIMO) {
      m = c;
      break;
    }
  }
  if (!m) {
    m = medidas(e.ancho, e.alto, LADOS[LADOS.length - 1]!);
    if (bpp(disponibles(cuadros) * factor, m, cuadros) < BPP_MINIMO) cuadros = Math.min(cuadros, CUADROS_POCOS);
  }
  const maximo = (m.ancho * m.alto * cuadros * BPP_MAXIMO) / 1000;
  return { ...m, cuadros, kbitsVideo: Math.max(30, Math.floor(Math.min(disponibles(cuadros) * factor, maximo))) };
}

/**
 * El factor de la segunda vuelta: cuánto menos video pedir para que un resultado de `bytes` entre en el tope. El audio no cambia
 * entre vueltas, así que se descuenta de los dos lados.
 */
export function factorSegunda(bytes: number, tope: number, bytesAudio: number): number {
  const video = Math.max(1, bytes - bytesAudio);
  const meta = Math.max(0, tope * MARGEN_SEGUNDA - bytesAudio);
  return Math.min(0.9, Math.max(0.2, meta / video));
}

/** El avance total a partir del de una vuelta. La segunda es la excepción: se le deja el último tramo, sin volver para atrás. */
export const avanceTotal = (vuelta: 0 | 1, p: number): number => {
  const x = Math.min(1, Math.max(0, p));
  return vuelta === 0 ? x * 0.9 : 0.9 + x * 0.099;
};
