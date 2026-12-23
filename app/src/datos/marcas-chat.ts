// De dónde salen los mensajes de la persona que el chat todavía no cargó (las rayitas, src/hilo/Rayitas.tsx) y cómo se trae uno lejano.
import { MODO } from "../modo";
import { main } from "../puente";
import type { Mensaje, RespuestaHilo } from "./contrato";
import { fuente } from "./fuente";
import { deMensajes, type Rayita } from "../hilo/rayitas-logica";

/** Lo que se pide de más arriba del mensaje buscado: queda contexto y el chat no pide otra página al llegar. */
const DE_MAS = 20;
const TOPE = 500;

const conMain = () => (MODO.fixtures ? undefined : main);

/** Las rayitas de antes de `antes`. `null`: no se pudo saber (una máquina con una Trama vieja): quedan las de lo cargado. */
export async function rayitasAntes(sid: string, antes: number): Promise<Rayita[] | null> {
  const m = conMain();
  try {
    if (m) return deMensajes((await m.lider.marcas({ sid, antes })) as Mensaje[]);
    return deMensajes((await traerHasta(sid, antes, 0))?.mensajes ?? []);
  } catch {
    return null;
  }
}

/** Los mensajes desde un poco antes del `i` hasta `antes` (sin incluirlo), juntos: el chat los suma de una sola vez. */
export async function traerHasta(sid: string, antes: number, i: number, vigente = () => true): Promise<{ mensajes: Mensaje[]; desde: number } | null> {
  const meta = Math.max(0, i - DE_MAS);
  const partes: Mensaje[][] = [];
  let desde = antes;
  while (desde > meta) {
    const m = conMain();
    // Una Trama vieja no conoce `n` y contesta de a 50: se sigue pidiendo hasta llegar.
    const r = m ? ((await m.lider.conversacion({ sid, antes: desde, n: Math.min(TOPE, desde - meta) })) as RespuestaHilo) : await fuente.liderConversacion(sid, desde);
    if (!vigente() || !(r.desde < desde)) return null;
    partes.unshift(r.mensajes);
    desde = r.desde;
  }
  return { mensajes: partes.flat(), desde };
}
