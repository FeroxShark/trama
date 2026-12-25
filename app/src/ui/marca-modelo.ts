// La marca única de un modelo (lógica pura, sin React): de un id y un esfuerzo saca el fabricante (su logo), el nombre corto y el nivel numérico del esfuerzo. La dibuja `MarcaModelo.tsx`; la prueba `tests/marca-modelo.test.ts`.
import { nivelDe } from "../barra/esfuerzo.ts";
import { modeloCorto } from "../barra/ficha.ts";
import { familiaDe, logoDeModelo } from "../barra/marca-familia.ts";

/** Quién fabrica el modelo, para elegir su logo. `generico`: local, gratuito o desconocido (ícono genérico, nunca un hueco). */
export type Fabricante = "anthropic" | "openai" | "google" | "agy" | "opencode" | "grok" | "generico";

/** Índice de cada nivel, de low (1) a max/ultra/persistent (5). */
const LLENAS: Record<string, number> = { minimal: 1, low: 1, medium: 2, high: 3, xhigh: 4, max: 5, ultra: 5, persistent: 5 };

export type Marca = {
  fabricante: Fabricante;
  /** El nombre corto con su versión («Fable 5.2», «Opus 5.5», «GPT-6.2 Sol»). */
  nombre: string;
  /** El esfuerzo en palabras («xhigh», «max»), o `null` si no se sabe: entonces la marca va sin ícono ni palabra. */
  esfuerzo: string | null;
  /** Nivel numérico, de 1 a 5; 0 si no hay esfuerzo conocido. */
  llenas: number;
};

/** El fabricante de un modelo por su id: lo de `agy:` lleva la «G» con Anthropic; cualquier Claude, el de Anthropic; el resto sin logo propio, el genérico. */
export function fabricanteDe(modelo: string | null | undefined): Fabricante {
  const logo = logoDeModelo(modelo);
  if (logo) return logo;
  if (familiaDe(modelo) !== "otro") return "anthropic";
  if (/^opencode:/i.test(modelo?.trim() ?? "")) return "opencode";
  return "generico";
}

/** El índice de un nivel; 0 si el nivel no se conoce. */
export const llenasDe = (nivel: string | null | undefined): number => LLENAS[nivel?.trim().toLowerCase() ?? ""] ?? 0;

/**
 * La marca de un modelo con su esfuerzo. `null` sin modelo (no se inventa uno). El esfuerzo sale del id si lo trae (`nivelDe`) o del campo
 * `effort`; uno desconocido, `-` o `off` (razonamiento apagado) deja la marca sin ícono ni palabra.
 */
export function marcaModelo(modelo: string | null | undefined, effort?: string | null): Marca | null {
  const nombre = modeloCorto(modelo);
  if (!nombre) return null;
  const nivel = nivelDe(modelo, effort)?.toLowerCase() ?? null;
  const llenas = llenasDe(nivel);
  return { fabricante: fabricanteDe(modelo), nombre, esfuerzo: llenas ? nivel : null, llenas };
}
