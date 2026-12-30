// Audio y video en un mensaje (`![descripción](ruta)`, el mismo formato de las imágenes): qué ruta es, la clave con la que se la
// empareja con lo que nombró el chat, la dirección por la que se la pide y los pedidos por partes (`Range`). Puro y sin Node: lo
// usan la interfaz (src/hilo/Medio.tsx) y el que lee del disco (medio-servir.ts).
import { tipoDeArchivo } from "./archivo-ruta.ts";
import { claveDeRuta, claveRutaImagen, esComodin, rutaAbsoluta, type RutaImagen } from "./imagen-ruta.ts";

export type ClaseMedio = "audio" | "video";

/** ¿Es audio o video por su extensión? `null` si es otra cosa. */
export function claseDeMedio(ruta: string): ClaseMedio | null {
  const { tipo } = tipoDeArchivo(ruta);
  return tipo === "audio" || tipo === "video" ? tipo : null;
}

/** La ruta absoluta de un audio o un video (nunca un patrón con comodines), o `null`. */
export function rutaMedio(x: unknown): RutaImagen | null {
  const r = rutaAbsoluta(x);
  return r && !esComodin(r.ruta) && claseDeMedio(r.ruta) ? r : null;
}

/** La clave de lo que un chat puede nombrar y mostrar: una imagen, un audio o un video. */
export function claveRutaMostrable(x: unknown, plat?: "linux" | "win32" | "darwin"): string | null {
  const r = rutaMedio(x);
  return r ? claveDeRuta(r, plat) : claveRutaImagen(x, plat);
}

/** El protocolo propio de la ventana que carga del disco (`file://`); por HTTP (el celular, la carcasa de Windows) es `/medio`. */
export const ESQUEMA_MEDIO = "trama-medio";

/**
 * De dónde carga el reproductor. Sin token en la dirección: por HTTP va la cookie de siempre. `#t=0.001` hace que el navegador
 * del celular pinte el primer cuadro de un video como tapa.
 */
export function direccionDeMedio(ruta: string, sid: string | null, propio: boolean): string {
  const q = `r=${encodeURIComponent(ruta)}${sid ? `&s=${encodeURIComponent(sid)}` : ""}`;
  return `${propio ? `${ESQUEMA_MEDIO}://archivo/` : "medio"}?${q}`;
}

export type Rango = { desde: number; hasta: number };

/**
 * La cabecera `Range` contra un archivo de `tam` bytes: el tramo (los dos extremos adentro), `"todo"` si no pide ninguno que se
 * entienda (se manda entero, como dice el estándar) o `"fuera"` si pide algo que no existe (416).
 */
export function rangoPedido(cabecera: string | null | undefined, tam: number): Rango | "todo" | "fuera" {
  if (!cabecera) return "todo";
  // Sin `\s*` pegados y con tope: una cabecera larguísima de espacios no puede trabar el motor.
  const m = cabecera.length <= 100 ? /^bytes=(\d*)-(\d*)$/i.exec(cabecera.trim()) : null;
  if (!m || (!m[1] && !m[2])) return "todo";
  if (!m[1]) {
    const n = Number(m[2]);
    return n > 0 && tam > 0 ? { desde: Math.max(0, tam - n), hasta: tam - 1 } : "fuera";
  }
  const desde = Number(m[1]);
  const hasta = m[2] ? Number(m[2]) : tam - 1;
  if (desde >= tam) return "fuera";
  return hasta < desde ? "todo" : { desde, hasta: Math.min(hasta, tam - 1) };
}
