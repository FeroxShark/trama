// Dictar con el micrófono: graba con MediaRecorder, lo pasa a WAV 16 kHz mono acá mismo
// (AudioContext + OfflineAudioContext: el motor no depende de ffmpeg) y el texto que vuelve se agrega al borrador.
// Lo puro (el WAV, el texto, el tope) lo prueba tests/dictado.test.ts; lo del navegador queda abajo, sin tocar nada al importar.

/** Lo más que dura un audio de los que van al motor: 5 min (electron/dictado.ts no acepta más). La caja del chat no tiene tope: manda partes. */
export const TOPE_S = 300;
/** Una parte se corta en el primer silencio desde acá… */
export const CORTE_DESDE_S = 45;
/** …y si no hubo ninguno, acá igual (con `SOLAPE_MS` grabado dos veces, para no perder la palabra del corte). */
export const CORTE_FUERZA_S = 120;
export const SOLAPE_MS = 1500;
/** Cada cuánto suelta lo grabado hasta ahí, para guardarlo por si se cierra la app. */
export const TROZO_MS = 10_000;
/** Lo que pide `handy --transcribe-file`. */
export const WAV_HZ = 16000;

/** Por qué no se puede dictar: sin contexto seguro (el celular por http), o el navegador no sabe grabar. */
export type Soporte = "si" | "inseguro" | "sin";

/** ¿Se puede pedir el micrófono acá? `getUserMedia` exige contexto seguro (https o localhost): por http en la tailnet no hay. */
export function soporte(g: { isSecureContext?: boolean; navigator?: { mediaDevices?: { getUserMedia?: unknown } }; MediaRecorder?: unknown } = globalThis as never): Soporte {
  if (!g.isSecureContext) return "inseguro";
  return g.navigator?.mediaDevices?.getUserMedia && typeof g.MediaRecorder === "function" ? "si" : "sin";
}

/** Mínimo de cuántos segundos vale una grabación: menos es un toque sin querer. */
export const MINIMO_S = 0.4;

/** "0:07", "4:59": el contador del botón. */
export const reloj = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Lo dictado agregado al final de lo escrito, con un espacio entre los dos si hace falta. */
export function agregarDictado(texto: string, dictado: string): string {
  const d = dictado.trim();
  if (!d) return texto;
  if (!texto || /\s$/.test(texto)) return texto + d;
  return `${texto} ${d}`;
}

/** Muestras (-1..1) → WAV PCM de 16 bits, un canal, a `hz` (se escribe tal cual, sin remuestrear). */
export function codificarWav(muestras: Float32Array, hz = WAV_HZ): Uint8Array {
  const datos = muestras.length * 2;
  const out = new Uint8Array(44 + datos);
  const v = new DataView(out.buffer);
  const tag = (o: number, s: string) => {
    for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i);
  };
  tag(0, "RIFF");
  v.setUint32(4, 36 + datos, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, hz, true);
  v.setUint32(28, hz * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, datos, true);
  for (let i = 0; i < muestras.length; i++) {
    const m = Math.max(-1, Math.min(1, muestras[i]));
    v.setInt16(44 + i * 2, Math.round(m < 0 ? m * 0x8000 : m * 0x7fff), true);
  }
  return out;
}

/** Un fallo del micrófono con la clave del texto que lo explica (i18n). */
export class ErrorDictado extends Error {
  clave: string;
  constructor(clave: string) {
    super(clave);
    this.clave = clave;
  }
}

/** El volumen de lo último que se oyó: el tramo de 20 ms más fuerte (bajo sólo si todo el rato fue silencio). */
export function nivelDe(m: Float32Array, hz: number): number {
  const paso = Math.max(1, Math.round(hz / 50));
  let max = 0;
  for (let i = 0; i < m.length; i += paso) {
    const fin = Math.min(m.length, i + paso);
    let suma = 0;
    for (let j = i; j < fin; j++) suma += m[j] * m[j];
    max = Math.max(max, suma / (fin - i));
  }
  return Math.sqrt(max);
}

/**
 * ¿Se corta la parte acá? `s`: lo que lleva; `nivel`: lo último que se oyó (`null`: no se sabe); `media`: el volumen
 * habitual. Primero pide un silencio claro y se conforma con menos a medida que se acerca `CORTE_FUERZA_S`.
 */
export function convieneCortar(s: number, nivel: number | null, media: number): boolean {
  if (s < CORTE_DESDE_S) return false;
  if (s >= CORTE_FUERZA_S) return true;
  if (nivel === null || !media) return false;
  return nivel <= media * (0.2 + (0.6 * (s - CORTE_DESDE_S)) / (CORTE_FUERZA_S - CORTE_DESDE_S));
}

/** Lo que se dijo de los dos lados de un corte con solape: `b` sin las palabras del principio que ya están al final de `a`. */
export function sinSolape(a: string, b: string): string {
  const igual = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const pa = a.trim().split(/\s+/);
  const pb = b.trim().split(/\s+/);
  for (let n = Math.min(8, pa.length, pb.length); n > 0; n--) {
    if (pb.slice(0, n).every((x, i) => igual(x) && igual(x) === igual(pa[pa.length - n + i]))) return pb.slice(n).join(" ");
  }
  return b;
}

/** Un WAV más largo que lo que acepta el motor (no se pudo cortar grabando) → varios, partidos en lo más callado entre los 60 y los 120 s. */
export function partirWav(wav: Uint8Array): Uint8Array[] {
  const pcm = new Int16Array(wav.buffer, wav.byteOffset + 44, (wav.byteLength - 44) >> 1);
  const out: Uint8Array[] = [];
  const paso = WAV_HZ / 50;
  let desde = 0;
  while (pcm.length - desde > TOPE_S * WAV_HZ) {
    const ini = desde + 60 * WAV_HZ;
    const energia: number[] = [];
    for (let i = ini; i < desde + CORTE_FUERZA_S * WAV_HZ; i += paso) {
      let suma = 0;
      for (let j = i; j < i + paso; j++) suma += pcm[j] * pcm[j];
      energia.push(suma);
    }
    // Ventana de 300 ms (15 pasos): la de menos energía, y se corta en su medio.
    let mejor = 0;
    let menos = Infinity;
    for (let i = 0; i + 15 <= energia.length; i++) {
      let suma = 0;
      for (let j = 0; j < 15; j++) suma += energia[i + j];
      if (suma < menos) [menos, mejor] = [suma, i];
    }
    const corte = ini + (mejor + 7) * paso;
    out.push(conCabecera(wav, desde, corte));
    desde = corte;
  }
  out.push(desde ? conCabecera(wav, desde, pcm.length) : wav);
  return out;
}

function conCabecera(wav: Uint8Array, desde: number, hasta: number): Uint8Array {
  const datos = (hasta - desde) * 2;
  const out = new Uint8Array(44 + datos);
  out.set(wav.subarray(0, 44));
  out.set(wav.subarray(44 + desde * 2, 44 + hasta * 2), 44);
  const v = new DataView(out.buffer);
  v.setUint32(4, 36 + datos, true);
  v.setUint32(40, datos, true);
  return out;
}

/**
 * Una grabación en curso. `parar` devuelve lo grabado (desde el último corte); `cancelar` lo tira. `cortar` cierra la parte
 * y sigue en otra sin soltar el micrófono: la nueva ya graba cuando la vieja para. `null`: no se pudo o `vale` dijo que no,
 * y sigue la misma parte.
 */
export type Grabacion = {
  parar(): Promise<Blob>;
  cancelar(): void;
  cortar(vale: () => boolean, solapeMs: number): Promise<Blob | null>;
  /** El volumen del último tercio de segundo, o `null` si no se puede saber. */
  nivel(): number | null;
};

export type OpcionesGrabar = {
  /** Va a haber cortes: mide el volumen. */
  cortes?: boolean;
  /** Cada `TROZO_MS`, lo grabado hasta ahí de la parte `n` (desde 0). */
  alTrozo?: (hasta: Blob, n: number) => void;
  /** El micrófono se cortó solo (lo desenchufaron, entró una llamada). */
  alPerder?: () => void;
};

/** Pide el micrófono y empieza a grabar. Rechaza con `ErrorDictado` (permiso negado, sin micrófono, sin soporte). */
export async function empezar(o: OpcionesGrabar = {}): Promise<Grabacion> {
  if (soporte() !== "si") throw new ErrorDictado(soporte() === "inseguro" ? "dictado.inseguro" : "dictado.sinSoporte");
  let flujo: MediaStream;
  try {
    flujo = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    const n = (e as DOMException)?.name;
    throw new ErrorDictado(n === "NotAllowedError" || n === "SecurityError" ? "dictado.sinPermiso" : n === "NotFoundError" || n === "OverconstrainedError" ? "dictado.sinMicrofono" : "dictado.sinAcceso");
  }
  const oido = o.cortes ? escuchar(flujo) : null;
  let cerrada = false;
  const soltar = () => {
    cerrada = true;
    flujo.getTracks().forEach((t) => t.stop());
    oido?.cerrar();
  };
  const grabador = (n: number) => {
    const rec = new MediaRecorder(flujo);
    const trozos: Blob[] = [];
    const junto = () => new Blob(trozos, { type: rec.mimeType || "audio/webm" });
    let pedido = false;
    const arranco = new Promise<boolean>((ok) => {
      rec.onstart = () => ok(true);
      if (n) setTimeout(() => ok(false), 1500);
    });
    const parado = new Promise<Blob>((ok) => {
      rec.onstop = () => {
        ok(junto());
        if (!pedido && !cerrada) o.alPerder?.();
      };
      // Tras un error el navegador entrega lo que tenía y para; si no para, se sigue con lo que haya.
      rec.onerror = () => setTimeout(() => ok(junto()), 1000);
    });
    rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      trozos.push(e.data);
      if (!pedido) o.alTrozo?.(junto(), n);
    };
    if (o.alTrozo) rec.start(TROZO_MS);
    else rec.start();
    return {
      arranco,
      fin: () => {
        pedido = true;
        if (rec.state !== "inactive") rec.stop();
        return parado;
      },
      tirar: () => {
        pedido = true;
        rec.ondataavailable = null;
        rec.onstop = null;
        if (rec.state !== "inactive") rec.stop();
      },
    };
  };
  let n = 0;
  let actual: ReturnType<typeof grabador>;
  try {
    actual = grabador(0);
  } catch {
    soltar();
    throw new ErrorDictado("dictado.sinSoporte");
  }
  return {
    parar: async () => {
      cerrada = true;
      try {
        return await actual.fin();
      } finally {
        soltar();
      }
    },
    cancelar: () => {
      actual.tirar();
      soltar();
    },
    cortar: async (vale, solapeMs) => {
      let sigue: ReturnType<typeof grabador>;
      try {
        sigue = grabador(n + 1);
      } catch {
        return null;
      }
      if (!(await sigue.arranco) || cerrada || !vale()) {
        sigue.tirar();
        return null;
      }
      const vieja = actual;
      actual = sigue;
      n++;
      if (solapeMs) await new Promise((ok) => setTimeout(ok, solapeMs));
      return vieja.fin();
    },
    nivel: () => oido?.nivel() ?? null,
  };
}

/** Mide el volumen del micrófono sin sacarlo por el parlante. `null` si este navegador no deja: se corta por tiempo. */
function escuchar(flujo: MediaStream): { nivel(): number | null; cerrar(): void } | null {
  try {
    const ctx = new AudioContext();
    const an = ctx.createAnalyser();
    an.fftSize = 16384; // ~340 ms a 48 kHz
    ctx.createMediaStreamSource(flujo).connect(an);
    void ctx.resume().catch(() => {});
    const m = new Float32Array(an.fftSize);
    return {
      nivel: () => {
        if (ctx.state !== "running") return null;
        an.getFloatTimeDomainData(m);
        return nivelDe(m, ctx.sampleRate);
      },
      cerrar: () => void ctx.close().catch(() => {}),
    };
  } catch {
    return null;
  }
}

/** Lo grabado (webm, ogg, mp4…) → WAV 16 kHz mono: se decodifica sin abrir salida de audio y un `OfflineAudioContext` mezcla a un canal y remuestrea. */
export async function aWav(blob: Blob): Promise<Uint8Array> {
  try {
    const dec = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer());
    const fuera = new OfflineAudioContext(1, Math.max(1, Math.ceil(dec.duration * WAV_HZ)), WAV_HZ);
    const fuente = fuera.createBufferSource();
    fuente.buffer = dec;
    fuente.connect(fuera.destination);
    fuente.start();
    return codificarWav((await fuera.startRendering()).getChannelData(0), WAV_HZ);
  } catch {
    throw new ErrorDictado("dictado.noSeLee");
  }
}
