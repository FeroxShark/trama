// Lógica pura para pegar, arrastrar y previsualizar adjuntos locales en Privado.

export type ItemTransfer = { kind: string; getAsFile(): File | null };
export type DatosTransfer = {
  items?: ArrayLike<ItemTransfer> | null;
  files?: ArrayLike<File> | null;
  types?: ArrayLike<string> | null;
} | null | undefined;

export type AdjuntoPendiente = {
  id: number;
  nombre: string;
  ruta: string;
  /** Object URL local en RAM para miniaturas de imagen (se revoca al quitar, desmontar o bloquear). */
  vista: string | null;
  esImagen: boolean;
};

const MIME_IMAGEN = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/avif",
]);

const EXT_POR_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/bmp": "bmp",
  "image/avif": "avif",
};

const EXT_IMAGEN = /\.(?:png|jpe?g|gif|webp|bmp|avif)$/i;

/** Indica si el archivo es una imagen que el navegador puede previsualizar como miniatura local. */
export function esImagenPrivada(tipo: string, nombre = ""): boolean {
  const limpio = tipo.toLowerCase().trim();
  if (MIME_IMAGEN.has(limpio)) return true;
  return EXT_IMAGEN.test(nombre.trim());
}

/** Extrae los archivos de un evento `paste` o `drop` (prioriza `items` y respalda con `files`). */
export function archivosDeDatos(d: DatosTransfer): File[] {
  if (!d) return [];
  const lista: File[] = [];
  if (d.items) {
    for (let i = 0; i < d.items.length; i++) {
      const item = d.items[i];
      if (item?.kind === "file") {
        const archivo = item.getAsFile();
        if (archivo) lista.push(archivo);
      }
    }
  }
  if (!lista.length && d.files) {
    for (let i = 0; i < d.files.length; i++) {
      const archivo = d.files[i];
      if (archivo) lista.push(archivo);
    }
  }
  return lista;
}

/** Indica si el arrastre actual trae archivos soltables. */
export function tieneArchivos(d: DatosTransfer): boolean {
  if (!d) return false;
  if (d.types) {
    for (let i = 0; i < d.types.length; i++) {
      if (d.types[i] === "Files") return true;
    }
  }
  return (d.files?.length ?? 0) > 0;
}

/** Genera un nombre usable cuando un archivo pegado del portapapeles llega sin nombre. */
export function nombreDeArchivo(archivo: { name?: string; type?: string }, indice = 1): string {
  const crudo = archivo.name?.trim() ?? "";
  if (crudo) return crudo;
  const ext = EXT_POR_MIME[(archivo.type ?? "").toLowerCase().trim()];
  const sufijo = indice > 1 ? `-${indice}` : "";
  return ext ? `imagen${sufijo}.${ext}` : `adjunto${sufijo}`;
}

/** Combina el borrador con las líneas de ruta de los adjuntos ya guardados en la bóveda. */
export function textoConAdjuntos(
  texto: string,
  rutas: readonly string[],
  formato: (ruta: string) => string,
): string {
  const lineas = rutas.map(formato);
  return [texto.trim(), ...lineas].filter(Boolean).join("\n");
}

const LINEA_ADJUNTO = /^(?:Adjunto|Attachment):\s+(\/boveda\/estado\/adjuntos\/[^\s]+)$/;

/** Separa las líneas `Adjunto: /boveda/...` de un mensaje propio para mostrar chips y miniaturas locales. */
export function separarAdjuntosTexto(texto: string): { cuerpo: string; rutas: string[] } {
  const rutas: string[] = [];
  const cuerpo: string[] = [];
  for (const linea of texto.split("\n")) {
    const m = LINEA_ADJUNTO.exec(linea.trim());
    if (m) rutas.push(m[1]);
    else cuerpo.push(linea);
  }
  return { cuerpo: cuerpo.join("\n").trim(), rutas };
}

/** Último segmento de una ruta de adjunto, para mostrar el nombre del archivo. */
export function nombreDeRuta(ruta: string): string {
  return ruta.split("/").pop() || ruta;
}
