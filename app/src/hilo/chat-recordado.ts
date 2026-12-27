// Lo último que se vio de cada chat de un líder, para pintarlo en el primer cuadro cuando el chat se vuelve a montar: al abrir o cerrar
// Flujo, al plegar el chat y al ir y volver entre chats. Después se refresca igual que siempre. Sólo en memoria y con tope: cuenta
// mensajes y lo que pesan sus fotos. Puro: lo prueba `tests/chat-recordado.test.ts`.
import type { Mensaje } from "../datos/contrato.ts";
import { recientes } from "../datos/recientes.ts";

/** Más que esto no se recuerda: quedan los últimos (lo anterior se vuelve a pedir al subir). */
export const RECORDADOS = 200;
/** Cuántas letras de una foto (base64) pesan como un mensaje. */
const FOTO_POR_MENSAJE = 50_000;

type ConMensajes = { mensajes: Mensaje[]; desde: number };

const deFotos = (fotos: readonly { datos: string }[] | undefined): number => (fotos ?? []).reduce((n, f) => n + (f.datos?.length ?? 0), 0);

export function pesoDe(p: ConMensajes): number {
  let letras = 0;
  for (const m of p.mensajes) {
    letras += deFotos(m.imagenes);
    for (const d of m.det ?? []) letras += deFotos(d.resultado?.imagenes);
  }
  return p.mensajes.length + Math.ceil(letras / FOTO_POR_MENSAJE);
}

/** Los últimos `RECORDADOS`, con `desde` corrido para que lo de arriba se vuelva a pedir. */
export function recortar<P extends ConMensajes>(p: P): P {
  const fuera = p.mensajes.length - RECORDADOS;
  return fuera > 0 ? { ...p, mensajes: p.mensajes.slice(fuera), desde: p.mensajes[fuera]!.i } : p;
}

/** Hasta 8 chats y unas 60 MB de fotos entre todos; el último visto queda siempre. */
export const memoriaDeChats = <P extends ConMensajes>() => recientes<P>(8, 1200, pesoDe);

/** ¿Lo leído sigue a lo que se veía? No, si hay un hueco en el medio o si el chat quedó más corto (lo volvieron atrás desde otro lado). */
export const empalma = (p: { total: number } | null, r: { desde: number; total: number }): boolean => !!p && r.desde <= p.total && r.total >= p.total;
