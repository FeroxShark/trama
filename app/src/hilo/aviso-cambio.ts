// El aviso de cambiar de modelo (o de esfuerzo, donde de verdad pasa) a mitad de un chat: el próximo mensaje relee todo. Va antes de mandar, en
// un renglón bajo la caja, y no vuelve en el mismo chat si la persona ya siguió igual. Lo puro lo prueba tests/aviso-cambio.test.ts.
import { CHAT_LARGO, esfuerzoPierdeCache } from "../../electron/cache-perdida.ts";
import { MODO } from "../modo.ts";

export type CacheDe = { modelo: string; effort: string | null };

/**
 * Qué cambio de la caja pierde la caché que dejó el último pedido (`antes`). `null`: ninguno, el chat es corto o la caché ya venció (ahí
 * pregunta DialogoCache). `modelo` es el de la caja con el mismo id que usa la tabla.
 */
export function queCambia(o: { antes: CacheDe | null; modelo: string; effort: string; tokens: number; vence: number | null; ahora: number }): "modelo" | "esfuerzo" | null {
  if (!o.antes || o.tokens < CHAT_LARGO || (o.vence ?? 0) <= o.ahora) return null;
  if (o.antes.modelo !== o.modelo) return "modelo";
  return o.antes.effort && o.effort && o.antes.effort !== o.effort && esfuerzoPierdeCache(o.modelo) ? "esfuerzo" : null;
}

const CLAVE = "trama:cambio-aceptado";
const TOPE = 200;
let aceptados: string[] | null = null;
function leer(): string[] {
  if (aceptados) return aceptados;
  try {
    const x: unknown = MODO.datosFijos ? [] : JSON.parse(localStorage.getItem(CLAVE) ?? "[]");
    aceptados = Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
  } catch {
    aceptados = [];
  }
  return aceptados;
}

/** ¿Ya siguió igual una vez en este chat? */
export const cambioAceptado = (sid: string): boolean => leer().includes(sid);
export function aceptarCambio(sid: string): void {
  aceptados = [sid, ...leer().filter((x) => x !== sid)].slice(0, TOPE);
  try {
    if (!MODO.datosFijos) localStorage.setItem(CLAVE, JSON.stringify(aceptados));
  } catch {
    // Sin storage: vale por esta sesión.
  }
}
