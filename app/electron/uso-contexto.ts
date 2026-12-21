// Cuánto ocupa una conversación, según el `usage` de su último mensaje. Una sola cuenta para todo lo que la muestra o decide con ella: el
// anillo, el panel de contexto, el consumo y la nota antes de compactar. Puro y sin imports: lo usan el main y la ventana.
// Lo prueban tests/contexto.test.ts y tests/nota-compactar-main.test.ts.

const ENTRADA = ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"] as const;

const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);

/**
 * El `usage` que vale para la ocupación. Con varias llamadas en un mensaje (el advisor: llamada, asesor, llamada), el de arriba es la SUMA de
 * todas: dos llamadas de 140k decían 280k. La ocupación es la de la última iteración de tipo `message`; sin iteraciones, el mismo `u`.
 */
export function usoVigente<T extends object>(u: T): T {
  const its = (u as { iterations?: unknown }).iterations;
  const ult = Array.isArray(its) ? its.findLast((i) => !!i && typeof i === "object" && (i as { type?: unknown }).type === "message") : undefined;
  return (ult as T | undefined) ?? u;
}

/** Tokens de contexto de un `usage` de la API (`input_tokens + cache_read_input_tokens + cache_creation_input_tokens`); `null` si no los dice. */
export function tokensDeUso(u: unknown): number | null {
  if (!u || typeof u !== "object") return null;
  const r = usoVigente(u) as Record<string, unknown>;
  if (!ENTRADA.some((k) => typeof r[k] === "number" && Number.isFinite(r[k]) && (r[k] as number) >= 0)) return null;
  return ENTRADA.reduce((n, k) => n + num(r[k]), 0);
}
