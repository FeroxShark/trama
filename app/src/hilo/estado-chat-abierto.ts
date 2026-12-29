// Qué chats tienen abierta la tarjeta «Cómo va» y cuándo se los tocó por última vez. Sin relojes: la vuelta se nota en el primer toque (o al
// volver el foco) después de un rato largo, comparando dos horas. El botón de la cabecera y el chat comparten este estado.
import { useEffect, useSyncExternalStore } from "react";
import { MODO } from "../modo";
import { esVuelta } from "./estado-chat-logica";
import { hayAdjuntando } from "./hoja-celular-logica";

export type Abierta = {
  /** Desde cuándo no estaba (epoch s), si hay algo que contar de ese rato. */
  ausente: number | null;
  /** El resumen corto de la vuelta de «Me voy a dormir» en vez de la tarjeta entera: se va solo al mandar un mensaje. */
  noche?: boolean;
  /** En su lugar, «Me voy a dormir» (Dormir.tsx). */
  dormir?: boolean;
};

const abiertas = new Map<string, Abierta>();
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());
const suscribir = (f: () => void) => (oyentes.add(f), () => void oyentes.delete(f));

/** Chats con algo nuevo desde que la persona se fue (con desde cuándo): la marca del botón, que se va al abrir la tarjeta. */
const marcas = new Map<string, number>();

export function abrirEstado(sid: string, a: Abierta = { ausente: null }): void {
  // El resumen aparece solo al volver: no se le cruza a quien está adjuntando algo.
  if (a.noche && hayAdjuntando()) return;
  const desde = a.dormir ? undefined : marcas.get(sid);
  if (desde !== undefined) marcas.delete(sid);
  abiertas.set(sid, desde !== undefined && a.ausente === null ? { ...a, ausente: desde } : a);
  avisar();
}
export function marcarNovedad(sid: string, desde: number): void {
  if (marcas.has(sid)) return;
  marcas.set(sid, desde);
  avisar();
}
export const useNovedad = (sid: string): boolean => useSyncExternalStore(suscribir, () => marcas.has(sid));
export const abrirDormir = (sid: string): void => abrirEstado(sid, { ausente: null, dormir: true });
export function cerrarEstado(sid: string, soloSiNoche = false): void {
  const a = abiertas.get(sid);
  if (!a || (soloSiNoche && !a.noche)) return;
  abiertas.delete(sid);
  avisar();
}
export const alternarEstado = (sid: string): void => (abiertas.has(sid) && !abiertas.get(sid)!.dormir ? cerrarEstado(sid) : abrirEstado(sid));
export const useEstadoAbierto = (sid: string | null): Abierta | null => useSyncExternalStore(suscribir, () => (sid ? (abiertas.get(sid) ?? null) : null));

// --- Cuándo se fue --------------------------------------------------------------------------------------------------------------

const CLAVE = "trama:estado-chat:visto";
const TOPE = 200;
/** Entre dos toques que cuentan, y entre dos escrituras a disco. */
const TOQUE_MS = 5000;
const GUARDAR_MS = 30_000;

let visto: Record<string, number> | null = null;
function leer(): Record<string, number> {
  if (visto) return visto;
  visto = {};
  if (MODO.datosFijos) return visto;
  try {
    const x: unknown = JSON.parse(localStorage.getItem(CLAVE) ?? "{}");
    if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) if (typeof v === "number") visto[k] = v;
  } catch {
    // Sin storage: sólo se recuerda en esta sesión.
  }
  return visto;
}
function guardar(): void {
  if (!visto || MODO.datosFijos) return;
  try {
    const l = Object.entries(visto).sort((a, b) => b[1] - a[1]).slice(0, TOPE);
    localStorage.setItem(CLAVE, JSON.stringify(Object.fromEntries(l)));
  } catch {
    // Sin storage.
  }
}

/** La última vez que la persona tocó este chat en este aparato (epoch ms), o `null`. Leído antes de que el chat se monte, es «hasta dónde vio». */
export const vistoDe = (sid: string): number | null => leer()[sid] ?? null;

/** Mira el chat abierto y avisa (`alVolver`, con cuándo se fue en epoch s) cuando la persona vuelve después de `AUSENCIA_MS`. */
export function useVuelta(sid: string | null, alVolver: (desde: number) => void): void {
  useEffect(() => {
    if (!sid) return;
    const v = leer();
    let guardado = 0;
    const tocar = () => {
      if (document.hidden) return;
      const ahora = Date.now();
      const antes = v[sid];
      if (antes !== undefined && ahora - antes < TOQUE_MS) return;
      v[sid] = ahora;
      if (esVuelta(antes, ahora)) alVolver(Math.floor(antes! / 1000));
      if (ahora - guardado >= GUARDAR_MS) {
        guardado = ahora;
        guardar();
      }
    };
    // Abrir el chat cuenta como tocarlo, salvo con la ventana de fondo (se abrió sola tras un reinicio): ahí espera al foco.
    if (document.hasFocus()) tocar();
    const irse = () => (document.hidden ? guardar() : document.hasFocus() && tocar());
    const o = { passive: true, capture: true } as const;
    const gestos = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    for (const g of gestos) window.addEventListener(g, tocar, o);
    window.addEventListener("focus", tocar);
    window.addEventListener("blur", guardar);
    document.addEventListener("visibilitychange", irse);
    return () => {
      for (const g of gestos) window.removeEventListener(g, tocar, o);
      window.removeEventListener("focus", tocar);
      window.removeEventListener("blur", guardar);
      document.removeEventListener("visibilitychange", irse);
      guardar();
    };
  }, [sid, alVolver]);
}
