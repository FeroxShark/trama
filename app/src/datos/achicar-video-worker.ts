// El trabajo pesado de achicar un video, fuera del hilo de la interfaz (lo lanza datos/achicar-video.ts y lo baja al terminar o al
// cortar). Lee el original por tramos (`BlobSource`): un video de gigas no se carga entero.
import {
  BlobSource,
  BufferTarget,
  canEncodeAudio,
  Conversion,
  getFirstEncodableVideoCodec,
  Input,
  MATROSKA,
  MP4,
  Mp4OutputFormat,
  MPEG_TS,
  Output,
  QTFF,
  Quality,
  UnsupportedInputFormatError,
  WEBM,
  type ConversionAudioOptions,
  type InputAudioTrack,
} from "mediabunny";
import type { MotivoVideo } from "./achicar-video.ts";
import { avanceTotal, entraCopiado, factorSegunda, kbitsAudioDeseados, kbitsTotales, planear } from "./achicar-video-plan.ts";

export type AlWorker = { archivo: File; tope: number };
export type DelWorker =
  | { tipo: "avance"; hecho: number }
  | { tipo: "listo"; datos: ArrayBuffer }
  | { tipo: "error"; motivo: MotivoVideo; detalle: string };

const yo = self as unknown as Worker;
const decir = (m: DelWorker, pasar: Transferable[] = []) => yo.postMessage(m, pasar);

class Falla extends Error {
  readonly motivo: MotivoVideo;
  constructor(motivo: MotivoVideo, detalle: string) {
    super(detalle);
    this.motivo = motivo;
  }
}

type Audio = { kbits: number; opciones: ConversionAudioOptions };

/**
 * Qué hacer con el audio: copiar el AAC si entra; si no, AAC; si el aparato no codifica AAC (Linux), Opus dentro del mismo MP4.
 * Nunca se devuelve un video mudo de un original con sonido: si no hay forma de llevar el audio, es «sin-soporte».
 */
async function elegirAudio(pista: InputAudioTrack, totales: number): Promise<Audio> {
  const codec = await pista.getCodec();
  const origen = (await pista.computePacketStats(300)).averageBitrate / 1000;
  const copia: Audio = { kbits: origen, opciones: { codec: "aac" } };
  if (codec === "aac" && entraCopiado(origen, totales)) return copia;
  if (await pista.canDecode()) {
    const numberOfChannels = Math.min(2, await pista.getNumberOfChannels());
    const deseado = kbitsAudioDeseados(totales);
    // El AAC de algunos aparatos (Windows) no baja de 96: se usa si es poco frente al total; si no, Opus, que sí baja.
    const intentos: ["aac" | "opus", number][] = [
      ["aac", deseado],
      ...(96 <= totales * 0.2 ? ([["aac", 96]] as ["aac", number][]) : []),
      ["opus", deseado],
      ["aac", 96],
    ];
    for (const [c, kbits] of intentos) {
      const quality = new Quality({ bitrate: kbits * 1000 });
      if (await canEncodeAudio(c, { numberOfChannels, sampleRate: 48_000, quality }))
        return { kbits, opciones: { codec: c, numberOfChannels, sampleRate: 48_000, quality, forceTranscode: true } };
    }
  }
  if (codec === "aac") return copia;
  throw new Falla("sin-soporte", `no se puede llevar el audio (${codec ?? "desconocido"})`);
}

async function achicar({ archivo, tope }: AlWorker): Promise<ArrayBuffer> {
  const input = new Input({ source: new BlobSource(archivo), formats: [MP4, QTFF, MATROSKA, WEBM, MPEG_TS] });
  const video = await input.getPrimaryVideoTrack();
  if (!video) throw new Falla("roto", "no tiene video");
  const audio = await input.getPrimaryAudioTrack();
  const duracion = await input.computeDuration(audio ? [video, audio] : [video]);
  if (!(duracion > 0)) throw new Falla("roto", "sin duración");
  if (!(await video.canDecode())) throw new Falla("sin-soporte", `no se puede leer el video (${(await video.getCodec()) ?? "desconocido"})`);
  const ancho = await video.getDisplayWidth();
  const alto = await video.getDisplayHeight();
  const fps = (await video.computePacketStats(120)).averagePacketRate;
  const sonido = audio ? await elegirAudio(audio, kbitsTotales(tope, duracion)) : null;

  let factor = 1;
  for (const vuelta of [0, 1] as const) {
    const plan = planear({ duracion, ancho, alto, fps, tope, kbitsAudio: sonido?.kbits ?? 0, factor });
    if (!plan) throw new Falla("largo", `${Math.round(duracion)} s`);
    const quality = new Quality({ bitrate: plan.kbitsVideo * 1000 });
    // H.264 lo lee todo; si el aparato no lo codifica, lo que sí pueda.
    const codec = await getFirstEncodableVideoCodec(["avc", "vp9", "av1"], { width: plan.ancho, height: plan.alto, quality });
    if (!codec) throw new Falla("sin-soporte", "no hay codificador de video");
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      showWarnings: false,
      // Un AAC trae unos milisegundos de arranque antes del cero: sin esta holgura no se podría copiar.
      copy: { shiftTolerance: 0.1 },
      video: {
        codec,
        width: plan.ancho,
        height: plan.alto,
        fit: "fill",
        ...(fps > plan.cuadros + 0.5 ? { frameRate: plan.cuadros } : {}),
        quality,
        keyFrameInterval: 5,
        forceTranscode: true,
        // El giro del celular queda en los píxeles: se ve derecho también donde no se lee la marca.
        allowTransformationMetadata: false,
      },
      audio: sonido?.opciones ?? { discard: true },
    });
    const usadas = conversion.utilizedTracks.map((t) => t.type);
    if (!conversion.isValid || !usadas.includes("video") || (sonido && !usadas.includes("audio")))
      throw new Falla("sin-soporte", conversion.discardedTracks.map((d) => `${d.track.type}: ${d.reason}`).join(", "));
    conversion.onProgress = (p) => decir({ tipo: "avance", hecho: avanceTotal(vuelta, p) });
    await conversion.execute();
    const datos = target.buffer!;
    if (datos.byteLength <= tope) return datos;
    factor = factorSegunda(datos.byteLength, tope, (sonido?.kbits ?? 0) * 125 * duracion);
  }
  throw new Falla("largo", "no entra ni en la segunda vuelta");
}

function motivoDe(e: unknown, nombre: string): MotivoVideo {
  if (e instanceof Falla) return e.motivo;
  // Un formato que no se sabe abrir no es un archivo roto; uno que dice ser MP4 o WebM y no se entiende, sí.
  if (e instanceof UnsupportedInputFormatError) return /\.(avi|wmv|flv|mpg|mpeg|ogv)$/i.test(nombre) ? "sin-soporte" : "roto";
  const que = (e as { name?: string } | null)?.name;
  return que === "NotSupportedError" || que === "QuotaExceededError" || e instanceof RangeError ? "sin-soporte" : "roto";
}

yo.onmessage = async (e: MessageEvent<AlWorker>) => {
  try {
    const datos = await achicar(e.data);
    decir({ tipo: "listo", datos }, [datos]);
  } catch (err) {
    console.warn("achicar video:", err);
    decir({ tipo: "error", motivo: motivoDe(err, e.data.archivo.name), detalle: String((err as Error)?.message ?? err) });
  }
};
