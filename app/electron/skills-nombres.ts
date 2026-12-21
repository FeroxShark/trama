// Los nombres de skills de Claude Code: puro y sin imports (lo carga `lider-arma.ts`, que también usa el motor de Privado).

/** El espacio de nombres que Claude Code reserva para las skills de la cuenta de claude.ai. */
export const PREFIJO_CLAUDEAI = "anthropic-skills:";

const TOPE = 500;
const orden = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const nombreBien = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 300 && !/[\s\u0000-\u001f\u007f]/.test(x);

/** Una lista de nombres de skill limpia: sin repetir, en orden y con tope. */
export const nombresSkills = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter(nombreBien))].sort(orden).slice(0, TOPE) : []);
