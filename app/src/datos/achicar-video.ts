// Un video que no entra en el tope de adjuntar se achica en el aparato de la persona, antes de subirlo, con WebCodecs: sube poco
// por datos móviles y no pide ningún programa instalado. Lo pesado (mediabunny) vive en un Worker que se carga sólo cuando hay
// un video para achicar (achicar-video-worker.ts); las cuentas, en achicar-video-plan.ts.
import type { DelWorker, AlWorker } from "./achicar-video-worker.ts";

export type MotivoVideo = "sin-soporte" | "largo" | "roto" | "cortado";

export class ErrorVideo extends Error {
  readonly motivo: MotivoVideo;
  constructor(motivo: MotivoVideo, detalle?: string) {
    super(detalle ? `${motivo}: ${detalle}` : motivo);
    this.name = "ErrorVideo";
    this.motivo = motivo;
  }
}

/** `hecho` va de 0 a 1 y nunca retrocede. */
export type AvanceVideo = { hecho: number; total: number };

const EXTENSIONES = /\.(mp4|m4v|mov|webm|mkv|avi|3gp|3g2|mpg|mpeg|wmv|flv|ogv|mts|m2ts)$/i;

/** Por el tipo; sólo si viene vacío, por la extensión. */
export function esVideo(f: { name: string; type: string }): boolean {
  if (f.type) return f.type.startsWith("video/");
  return EXTENSIONES.test(f.name);
}

/** El mismo nombre con `.mp4`, que es lo que sale. */
export const nombreAchicado = (nombre: string): string => `${nombre.replace(/\.[^.]*$/, "") || "video"}.mp4`;

/** WebCodecs sólo existe en una página segura (https, localhost o el archivo de la ventana). */
const hayCodecs = () =>
  globalThis.isSecureContext === true && typeof globalThis.VideoEncoder === "function" && typeof globalThis.VideoDecoder === "function" && typeof globalThis.Worker === "function";

/**
 * El video listo para adjuntar: si ya entra en `tope`, el mismo `File`; si no, otro que pesa `tope` o menos, en MP4. Rechaza con
 * `ErrorVideo`; `senal` corta en el acto (se baja el Worker, y con él los codificadores y la memoria).
 */
export async function achicarVideo(f: File, o: { tope: number; avance?: (a: AvanceVideo) => void; senal?: AbortSignal }): Promise<File> {
  if (o.senal?.aborted) throw new ErrorVideo("cortado");
  if (f.size <= o.tope) return f;
  if (!hayCodecs()) throw new ErrorVideo("sin-soporte");

  const w = new Worker(new URL("./achicar-video-worker.ts", import.meta.url), { type: "module" });
  let cortar: (() => void) | null = null;
  let visto = 0;
  const avisar = (hecho: number) => {
    if (hecho <= visto) return;
    visto = Math.min(1, hecho);
    o.avance?.({ hecho: visto, total: 1 });
  };
  try {
    const datos = await new Promise<ArrayBuffer>((ok, mal) => {
      cortar = () => mal(new ErrorVideo("cortado"));
      o.senal?.addEventListener("abort", cortar);
      w.onmessage = (e: MessageEvent<DelWorker>) => {
        const m = e.data;
        if (m.tipo === "avance") avisar(m.hecho);
        else if (m.tipo === "listo") ok(m.datos);
        else mal(new ErrorVideo(m.motivo, m.detalle));
      };
      // El Worker no cargó o se cayó (sin memoria, por ejemplo): en este aparato no se puede.
      w.onerror = (e) => mal(new ErrorVideo("sin-soporte", e.message));
      w.postMessage({ archivo: f, tope: o.tope } satisfies AlWorker);
    });
    // La garantía se cumple acá también: nada que pese más que el tope sale de esta función.
    if (datos.byteLength > o.tope) throw new ErrorVideo("largo");
    avisar(1);
    return new File([datos], nombreAchicado(f.name), { type: "video/mp4", lastModified: f.lastModified });
  } finally {
    if (cortar) o.senal?.removeEventListener("abort", cortar);
    w.terminate();
  }
}
