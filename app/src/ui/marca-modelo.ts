// La marca única de un modelo (lógica pura, sin React): de un id y un esfuerzo saca el fabricante (su logo), el nombre corto y cuántas
// de las cuatro barritas van llenas. La dibuja `MarcaModelo.tsx`; la prueba `tests/marca-modelo.test.ts`.
import { nivelDe } from "../barra/esfuerzo.ts";
import { modeloCorto } from "../barra/ficha.ts";
import { familiaDe, logoDeModelo } from "../barra/marca-familia.ts";

/** Quién fabrica el modelo, para elegir su logo. `generico`: local, gratuito o desconocido (ícono genérico, nunca un hueco). */
export type Fabricante = "anthropic" | "openai" | "google" | "agy" | "opencode" | "generico";

/** Las barritas que dibuja la marca: siempre cuatro, para que el ancho no cambie con el nivel. */
export const BARRITAS = 4;

/** Cuántas barritas llena cada nivel (low 1, medium 2, high 3, xhigh 4; max, las cuatro). Lo que no está acá no se dibuja. */
const LLENAS: Record<string, number> = { minimal: 1, low: 1, medium: 2, high: 3, xhigh: 4, max: 4 };

export type Marca = {
  fabricante: Fabricante;
  /** El nombre corto con su versión («Fable 5.2», «Opus 5.5», «GPT-6.2 Sol»). */
  nombre: string;
  /** El esfuerzo en palabras («xhigh», «max»), o `null` si no se sabe: entonces la marca va sin barritas ni palabra. */
  esfuerzo: string | null;
  /** Barritas llenas, de 0 a `BARRITAS`; 0 si no hay esfuerzo conocido. */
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

/** Las barritas llenas de un nivel; 0 si el nivel no se conoce. */
export const llenasDe = (nivel: string | null | undefined): number => LLENAS[nivel?.trim().toLowerCase() ?? ""] ?? 0;

/**
 * La marca de un modelo con su esfuerzo. `null` sin modelo (no se inventa uno). El esfuerzo sale del id si lo trae (`nivelDe`) o del campo
 * `effort`; uno desconocido, `-` o `off` (razonamiento apagado) deja la marca sin barritas ni palabra.
 */
export function marcaModelo(modelo: string | null | undefined, effort?: string | null): Marca | null {
  const nombre = modeloCorto(modelo);
  if (!nombre) return null;
  const nivel = nivelDe(modelo, effort)?.toLowerCase() ?? null;
  const llenas = llenasDe(nivel);
  return { fabricante: fabricanteDe(modelo), nombre, esfuerzo: llenas ? nivel : null, llenas };
}
