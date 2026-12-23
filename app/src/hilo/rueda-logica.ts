// A quién le toca la rueda en el chat y adónde salta un clic en la pista de su barra (rueda-chat.ts). Puro:
// lo prueba tests/rueda-chat.test.ts.
import type { Zona } from "./seguir.ts";

export type Rueda = { dx: number; dy: number; ctrl: boolean; shift: boolean; yaUsada: boolean };
/** Un elemento entre el cursor y el panel: lo que mide y si su CSS lo deja desplazarse en vertical. */
export type Capa = Zona & { desplaza: boolean };

/**
 * A quién le toca la rueda. `nada`: no es nuestra (Ctrl es el zoom, de costado, o alguien ya la usó: el selector de esfuerzo).
 * `propio`: algo de lo que está abajo del cursor todavía puede moverse para ese lado. `chat`: lo demás.
 */
export function leToca(r: Rueda, capas: readonly Capa[]): "nada" | "propio" | "chat" {
  if (r.yaUsada || r.ctrl || r.shift || !r.dy || Math.abs(r.dx) > Math.abs(r.dy)) return "nada";
  const puede = (c: Capa) => c.desplaza && c.scrollHeight - c.clientHeight > 1 && (r.dy < 0 ? c.scrollTop > 0.5 : c.scrollHeight - c.clientHeight - c.scrollTop > 0.5);
  return capas.some(puede) ? "propio" : "chat";
}

/** Lo que mide la barra (los mismos números que barra-chat.css). */
export const ANCHO_BARRA = 16;
const MARGEN_PISTA = 4;
const AGARRE_MIN = 40;
/** A menos de esto del borde derecho el mouse está «cerca»: el agarre se marca. */
export const CERCA = 40;

/** Clic a la altura `y` (px desde el borde de arriba de la zona): adónde saltar. `null`: cayó sobre el agarre (se arrastra) o no hay barra. */
export function saltoEnPista(y: number, z: Zona): number | null {
  const max = z.scrollHeight - z.clientHeight;
  const pista = z.clientHeight - 2 * MARGEN_PISTA;
  const agarre = Math.max(AGARRE_MIN, (pista * z.clientHeight) / z.scrollHeight);
  if (max <= 0 || pista <= agarre) return null;
  const arriba = MARGEN_PISTA + (z.scrollTop / max) * (pista - agarre);
  if (y >= arriba && y <= arriba + agarre) return null;
  return Math.min(1, Math.max(0, (y - MARGEN_PISTA - agarre / 2) / (pista - agarre))) * max;
}

