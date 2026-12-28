// Saber si una imagen se mueve (GIF, o WebP con animación). Puro: sin DOM, así lo prueban los tests de Node.
// Una imagen animada nunca se redibuja en un canvas: el canvas se queda con un solo cuadro. Por eso se manda, se
// baja y se comparte tal cual.

const ASCII = (b: Uint8Array, desde: number, largo: number) => String.fromCharCode(...b.subarray(desde, desde + largo));

/** ¿Los primeros bytes (bastan 32) son de un GIF o de un WebP animado? Un GIF cuenta siempre: aunque tenga un solo cuadro. */
export function esAnimada(mime: string, cabecera: Uint8Array): boolean {
  const m = mime.split(";")[0].trim().toLowerCase();
  if (m === "image/gif") return cabecera.length >= 3 && ASCII(cabecera, 0, 3) === "GIF";
  if (m === "image/webp") return cabecera.length >= 21 && ASCII(cabecera, 12, 4) === "VP8X" && (cabecera[20]! & 0x02) !== 0;
  return false;
}

/** Igual que `esAnimada`, pero con los datos en base64 tal como viajan (sólo se decodifica el comienzo). */
export function esAnimadaDatos(v: { mime: string; datos: string }): boolean {
  const comienzo = v.datos.slice(0, 48);
  let cabecera: Uint8Array;
  try {
    const bin = atob(comienzo);
    cabecera = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return false;
  }
  return esAnimada(v.mime, cabecera);
}

/** Extensión de archivo para una imagen animada (la que se baja y se comparte). */
export function extensionAnimada(mime: string): string {
  const m = mime.split(";")[0].trim().toLowerCase();
  return m === "image/webp" ? "webp" : "gif";
}
