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

/** Las rutas (sin comillas ni `file://`) de todas las imágenes que los mensajes del líder muestran. */
export function rutasDelLider(mensajes: readonly MensajeDeChat[]): Set<string> {
  const out = new Set<string>();
  for (const m of mensajes) {
    if (!delLider(m) || !m.texto.includes("![")) continue;
    for (const u of imagenesDe(m.texto)) {
      const r = rutaImagen(u)?.ruta;
      if (r) out.add(r);
    }
  }
  return out;
}

/** ¿Algún mensaje del líder muestra la imagen `ruta`? */
export function laPusoElLider(mensajes: readonly MensajeDeChat[], ruta: unknown): boolean {
  const pedida = rutaImagen(ruta)?.ruta;
  return !!pedida && rutasDelLider(mensajes).has(pedida);
}

/** Cuántos chats y cuántas rutas por chat se recuerdan. */
const TOPES = { chats: 32, rutas: 500 };

/**
 * `laPusoElLider` por chat, recordando lo ya hallado (sólo rutas, con tope: nada de transcripts) para no recorrer la conversación por
 * cada imagen. `vale` dice si ese `sid` es de un líder: se pregunta antes de leer. Lo que no está se vuelve a buscar (el chat crece).
 */
export function crearImagenesPuestas(leer: (sid: string) => Promise<readonly MensajeDeChat[]>, topes = TOPES) {
  const porChat = new Map<string, Set<string>>();
  // Deduplica lecturas simultáneas del mismo chat (p. ej. 3 imágenes en paralelo) para no recorrer el transcript 3 veces.
  const enVuelo = new Map<string, Promise<Set<string> | null>>();
  return async (sid: string, ruta: unknown, vale: () => Promise<boolean>): Promise<boolean> => {
    const pedida = rutaImagen(ruta)?.ruta;
    if (!pedida) return false;
    const guardar = (rutas: Set<string>) => {
      porChat.delete(sid);
      porChat.set(sid, rutas);
      if (porChat.size > topes.chats) porChat.delete(porChat.keys().next().value!);
    };
    const ya = porChat.get(sid);
    if (ya?.has(pedida)) {
      guardar(ya);
      return true;
    }
    let cargando = enVuelo.get(sid);
    if (!cargando) {
      const tarea = (async (): Promise<Set<string> | null> => {
        if (!(await vale())) return null;
        return rutasDelLider(await leer(sid));
      })();
      enVuelo.set(sid, tarea);
      void tarea.finally(() => {
        if (enVuelo.get(sid) === tarea) enVuelo.delete(sid);
      }).catch(() => {});
      cargando = tarea;
    }
    const todas = await cargando;
    if (!todas) return false;
    const esta = todas.has(pedida);
    const quedan = [...todas].slice(-topes.rutas);
    if (esta && !quedan.includes(pedida)) quedan[0] = pedida;
    guardar(new Set(quedan));
    return esta;
  };
}
