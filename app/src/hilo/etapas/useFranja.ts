// Cuándo está la franja: aparece con el primer ayudante en marcha y se va unos segundos después de que terminaron todos (con todos a
// la vista ese rato). Sin ayudantes en marcha al entrar a un chat, no está.
import { useEffect, useRef, useState } from "react";
import type { Hilo } from "../../datos/contrato";
import { claveAyudante } from "../equipo-logica";
import { enMarcha, equipoDe } from "./etapas-logica";

/** Cuánto queda la franja después de que terminó el último (ms). */
export const QUEDA_MS = 5000;

export type EnFranja = { hilos: Hilo[]; /** Cuándo se abrió este chat (epoch ms): el que ya estaba no entra volando. */ abiertoMs: number };

export function useFranja(chat: string | null, corridas: readonly Hilo[] | undefined): EnFranja | null {
  const memoria = useRef({ chat, vistos: new Set<string>(), abiertoMs: Date.now() });
  if (memoria.current.chat !== chat) memoria.current = { chat, vistos: new Set(), abiertoMs: Date.now() };
  const m = memoria.current;
  const [, repintar] = useState(0);
  const ahora = Math.floor(Date.now() / 1000);
  const lista = chat ? (corridas ?? []) : [];
  const hay = lista.some((h) => enMarcha(h, ahora));
  const hilos = hay || m.vistos.size ? equipoDe(lista, m.vistos, ahora) : [];
  if (hay) for (const h of hilos) m.vistos.add(claveAyudante(h.id));
  const sobra = !hay && m.vistos.size > 0;
  useEffect(() => {
    if (!sobra) return;
    const espera = setTimeout(() => {
      memoria.current.vistos.clear();
      repintar((n) => n + 1);
    }, QUEDA_MS);
    return () => clearTimeout(espera);
  }, [sobra, chat]);
  return hilos.length ? { hilos, abiertoMs: m.abiertoMs } : null;
}
