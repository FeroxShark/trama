// Corte por cupo de Codex (ChatGPT): «You've hit your usage limit». Sin esto `pa` seguía lanzando corridas a Codex y cada una moría en
// segundos (27 de 28 fallos de Codex en 30 días). Lo que hace: marca el grupo `codex` agotado en reparto hasta el reset (igual que agy
// con `--agotar`) y la corrida no se cuenta como fallo del modelo en medicion.tsv (`Lanzamiento.cupoCorte`). Puro: sin Node.
import { epochReset } from "./resultado-lanzar.ts";
import type { Env } from "./entorno.ts";

/** Horas que se marca Codex agotado cuando el texto no dice cuándo vuelve (la ventana de 5 h). */
export const CODEX_AGOTADO_H = 5;

/** ¿El texto de la corrida de Codex es un corte por cupo del plan? */
export const codexSinCupo = (texto: string): boolean => /hit your (?:usage )?limit|usage limit (?:reached|exceeded)/i.test(texto);

/** La hora de reinicio que dice el texto (epoch s), o null: entonces la pone reparto con la ventana que de verdad está llena. */
export function codexResetDicho(texto: string, env: Env, ahoraS: number): number | null {
  const reset = epochReset(texto, env, ahoraS * 1000);
  return reset !== null && reset > ahoraS ? reset : null;
}

/**
 * Hasta cuándo marcar Codex agotado (epoch s): la hora de reset que diga el texto, o `ahoraS` + 5 h. `null` si el texto no es un corte
 * por cupo de Codex (no hay nada que marcar).
 */
export function codexAgotadoHasta(texto: string, env: Env, ahoraS: number): number | null {
  if (!codexSinCupo(texto)) return null;
  return codexResetDicho(texto, env, ahoraS) ?? ahoraS + CODEX_AGOTADO_H * 3600;
}
