// Los mensajes de la persona en un chat entero, para las rayitas (src/hilo/Rayitas.tsx): lo mínimo de cada uno, sin las respuestas ni
// los bytes de las imágenes. La página trae de a 50 mensajes; esto dice dónde están los demás sin mandarlos. Puro: lo prueba
// `tests/rayitas.test.ts`.
import { separarAdjuntos } from "./adjunto.ts";
import { leerLimpio } from "./chat-limpio.ts";
import { leerMensajeDebate } from "./debate-texto.ts";
import { leerMensajeRevision } from "./revision-plan-texto.ts";
import { HERRAMIENTA_PREGUNTAS } from "./preguntas.ts";

/** Hasta dónde viaja el texto: alcanza para el globo y para reconocer lo que no escribió la persona (`sistemaDe`). */
export const TOPE_MARCA = 400;

type Fuente = {
  rol: "user" | "assistant";
  texto: string;
  ts: string | null;
  marcas: object;
  imagenes?: readonly unknown[];
  det?: readonly { nombre: string; id?: string | null }[];
};

/** Un mensaje con la forma de `Mensaje` (src/datos/contrato.ts), el texto recortado y las imágenes sólo contadas. */
export type MarcaMensaje = {
  i: number;
  rol: "user";
  texto: string;
  herramientas: string[];
  ts: string | null;
  modelo: null;
  fotos: number;
  /** La respuesta a este mensaje dejó una pregunta que sigue abierta. */
  pregunta?: true;
};

/** Un mensaje que mandó la app en nombre de la persona (una revisión, un debate, un chat limpio): se ve como tarjeta, no como globo suyo. */
export const loMandoLaApp = (texto: string): boolean => !!leerMensajeRevision(texto) || !!leerLimpio(texto) || !!leerMensajeDebate(texto);

/** `limpiar`: saca el sobre de lo que mandó otro agente. `abierta`: si esa llamada de preguntas sigue sin contestar. */
export function marcasDeMensajes<M extends Fuente>(
  lista: readonly M[],
  { antes = null, limpiar, abierta }: { antes?: number | null; limpiar: (m: M) => M; abierta: (id: string) => boolean },
): MarcaMensaje[] {
  const r: MarcaMensaje[] = [];
  const hasta = antes === null ? lista.length : Math.min(lista.length, Math.max(0, Math.floor(antes) || 0));
  for (let i = 0; i < lista.length; i++) {
    const m = lista[i]!;
    if (m.rol !== "user") {
      // La respuesta puede estar ya en lo cargado: igual es de este mensaje.
      if (r.length && m.det?.some((d) => d.nombre === HERRAMIENTA_PREGUNTAS && !!d.id && abierta(d.id))) r.at(-1)!.pregunta = true;
      continue;
    }
    if (i >= hasta) break;
    const { rol: _r, texto, ts, marcas, imagenes, det: _d, ...resto } = limpiar(m) as M & { remitente?: unknown };
    if (loMandoLaApp(texto)) continue;
    r.push({
      ...marcas,
      ...(resto.remitente ? { remitente: resto.remitente } : {}),
      i,
      rol: "user",
      texto: separarAdjuntos(texto).texto.slice(0, TOPE_MARCA),
      herramientas: [],
      ts,
      modelo: null,
      fotos: imagenes?.length ?? 0,
    });
  }
  return r;
}
