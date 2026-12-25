// Corte por cupo de Grok (xAI): Grok no expone el uso del plan en modo CLI («sin lectura»), así que se usa hasta que
// conteste con un error de límite de uso o tasa, se marca el grupo `grok` agotado en reparto hasta la hora que diga
// (o un plazo corto de 1 h si no dice cuándo vuelve) y la tarea pasa al siguiente candidato. Puro: sin Node.
import { epochReset } from "./resultado-lanzar.ts";
import type { Env } from "./entorno.ts";

/** Horas que se marca Grok agotado cuando el error de límite no dice cuándo vuelve (plazo corto). */
export const GROK_AGOTADO_H = 1;

const ERROR_SESION_RE = /\bnot signed in\b|\byou are not authenticated\b|\bunauthorized\b|\bplease run [`'"]?grok login\b/i;
const ERROR_CUPO_GROK_RE =
  /usage limit|rate.?limit|quota(?:\s+is)?\s+(?:exceeded|reached|exhausted)|too many requests|hit your (?:usage |plan |rate )?limit|limit reached|allowance (?:exceeded|reached|exhausted)|credits? exhausted|\b(?:status|http|error|code)\b[^0-9\n]{0,12}429\b/i;

/**
 * Lo que dijo el programa al fallar: `errors` del resultado y, si no hay, su salida de error. Nunca el texto del worker: una tarea sobre límites de
 * una API que falla por otra cosa no dejó a Grok sin cupo. Quedarse sin turnos tampoco es un límite de uso.
 */
export function errorDeGrok(salida: { subtype?: unknown; errors?: unknown } | null, err: string): string {
  if (salida?.subtype === "error_max_turns") return "";
  const errores = Array.isArray(salida?.errors) ? salida.errors.filter((x): x is string => typeof x === "string" && x !== "") : [];
  return errores.length ? errores.join("\n") : err;
}

const SIN_SESION_GUARDADA_RE = /\bsession (?:does not exist|not found)\b|\bno session found\b/i;
/** ¿Grok dice que la sesión que se quiso retomar no existe? (murió antes de crearla, o se borró) */
export const grokSinConversacion = (error: string): boolean => SIN_SESION_GUARDADA_RE.test(error);

/** ¿El texto de la corrida de Grok es un corte por límite de uso/tasa (y no un error de sesión)? */
export function grokSinCupo(texto: string): boolean {
  if (!texto || ERROR_SESION_RE.test(texto)) return false;
  return ERROR_CUPO_GROK_RE.test(texto);
}

/** Extrae una demora relativa del error (`try again in 15 minutes`, `retry in 2h`, `in 45 seconds`). */
function esperaRelativaS(texto: string): number | null {
  const m = /(?:try again|retry|wait|reset(?:s)?)\s+in\s+(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours)\b/i.exec(texto);
  if (!m) return null;
  const n = Number.parseInt(m[1]!, 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  const u = m[2]!.toLowerCase();
  if (u.startsWith("h")) return n * 3600;
  if (u.startsWith("m")) return n * 60;
  return n;
}

/** La hora de reinicio que dice el texto (epoch s), o null si no la dice. */
export function grokResetDicho(texto: string, env: Env, ahoraS: number): number | null {
  const rel = esperaRelativaS(texto);
  if (rel !== null) return ahoraS + rel;
  const reset = epochReset(texto, env, ahoraS * 1000);
  return reset !== null && reset > ahoraS ? reset : null;
}

/**
 * Hasta cuándo marcar Grok agotado (epoch s): la hora que diga el error, o `ahoraS + GROK_AGOTADO_H * 3600`.
 * Devuelve `null` si el texto no es un corte por límite de Grok.
 */
export function grokAgotadoHasta(texto: string, env: Env, ahoraS: number): number | null {
  if (!grokSinCupo(texto)) return null;
  return grokResetDicho(texto, env, ahoraS) ?? ahoraS + GROK_AGOTADO_H * 3600;
}
