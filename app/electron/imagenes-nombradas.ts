// ¿Puso el líder esa imagen en su propio mensaje (`![texto](ruta)`)? Con esto el main deja ver desde lejos una imagen
// de fuera de la zona (imagen-local.ts): lo decide con la conversación, nunca con lo que diga quien pide. Se lee con el
// mismo parser con que se dibuja, así lo que va en un bloque de código, en `código` o en una cita no cuenta.
import { rutaImagen } from "./imagen-ruta.ts";
import { bloques, trozos, type Bloque, type Lista } from "./markdown.ts";

/** Lo que se mira de un mensaje (un `Crudo` de lider-arma.ts). */
export type MensajeDeChat = {
  rol: string;
  texto: string;
  modelo?: string | null;
  marcas?: { meta?: boolean; resumen?: boolean; error?: string | null; compacto?: unknown; destrabo?: unknown; cambio?: unknown };
};

/** Lo escribió el modelo del líder: ni la persona, ni un aviso, ni un resumen o el texto de un error. */
function delLider(m: MensajeDeChat): boolean {
  const x = m.marcas ?? {};
  return m.rol === "assistant" && m.modelo !== "<synthetic>" && x.error === undefined && !x.meta && !x.resumen && !x.compacto && !x.destrabo && !x.cambio;
}

function enRenglon(texto: string, out: string[]): void {
  for (const t of trozos(texto)) {
    if (t.tipo === "img") out.push(t.url);
    else if (t.tipo === "b" || t.tipo === "i" || t.tipo === "s") enRenglon(t.texto, out);
  }
}

function enLista(l: Lista, out: string[]): void {
  for (const i of l.items) {
    enRenglon(i.texto, out);
    if (i.bloques) enBloques(i.bloques, out);
    if (i.sub) enLista(i.sub, out);
  }
}

function enBloques(lista: Bloque[], out: string[]): void {
  for (const b of lista) {
    if (b.tipo === "p" || b.tipo === "h") enRenglon(b.texto, out);
    else if (b.tipo === "ol" || b.tipo === "ul") enLista(b, out);
    else if (b.tipo === "tabla") for (const c of [b.cabeza, ...b.filas].flat()) enRenglon(c, out);
  }
}

/** Las rutas de las imágenes que un texto muestra como propias. */
export function imagenesDe(texto: string): string[] {
  const out: string[] = [];
  enBloques(bloques(texto), out);
  return out;
}

/** ¿Algún mensaje del líder muestra la imagen `ruta` (la misma, sin comillas ni `file://`)? */
export function laPusoElLider(mensajes: readonly MensajeDeChat[], ruta: unknown): boolean {
  const pedida = rutaImagen(ruta)?.ruta;
  if (!pedida) return false;
  return mensajes.some((m) => delLider(m) && m.texto.includes("![") && imagenesDe(m.texto).some((u) => rutaImagen(u)?.ruta === pedida));
}
