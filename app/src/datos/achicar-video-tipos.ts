// El contrato de la pieza que achica un video (datos/achicar-video.ts), sin su código: quien la enchufa no la carga al arrancar.
export type AvanceVideo = { hecho: number; total: number };
export type MotivoVideo = "sin-soporte" | "largo" | "roto" | "cortado";
export type Achicar = (f: File, o: { tope: number; avance?: (a: AvanceVideo) => void; senal?: AbortSignal }) => Promise<File>;

/** Los errores de la pieza se reconocen por el nombre y el motivo, no por la clase. */
export const errorVideo = (motivo: MotivoVideo): Error => Object.assign(new Error(motivo), { name: "ErrorVideo", motivo });
export const motivoVideo = (e: unknown): MotivoVideo | null => {
  const x = e as { name?: string; motivo?: MotivoVideo } | null;
  return x?.name === "ErrorVideo" && x.motivo ? x.motivo : null;
};

/** La misma regla que `esVideo` de la pieza: por el tipo y, si viene vacío, por la extensión. */
export const esVideo = (f: { name: string; type: string }): boolean =>
  f.type ? f.type.startsWith("video/") : /\.(mp4|m4v|mov|webm|mkv|avi|3gp|3g2|mpg|mpeg|wmv|flv|ogv|mts|m2ts)$/i.test(f.name);
