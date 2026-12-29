// Lo puro del selector de esfuerzo con deslizador, de Ultracode y del modo Fast. Sin imports de Node: lo comparte la ventana
// (`src/hilo/Esfuerzo.tsx`) y el main (`lider.ts`, `lider-arma.ts`). Lo cubre `tests/esfuerzo-extras.test.ts`.

/** Un modelo oficial de Anthropic (los locales y los de otros motores no llevan Ultracode ni Fast). */
export const esClaudeOficial = (modelo: string | null | undefined): boolean => /^claude-/.test(modelo ?? "");

/** Fast (`--fast-mode`, `fastMode`): sólo lo sirven Opus y Fable (el `initialize` de Claude Code dice `supportsFastMode` por modelo). */
export const soportaFast = (modelo: string | null | undefined): boolean => /^claude-(?:opus|fable)-/.test(modelo ?? "");

/** Fast de ChatGPT (`service_tier="fast"`): lo tienen los modelos del catálogo de Codex. Con codex-cli 0.180.0 sale como `service_tier: "priority"`. */
export const soportaFastCodex = (modelo: string | null | undefined): boolean => /^codex:/.test(modelo ?? "");

/** ¿El modelo tiene Fast, sea de quien sea? */
export const admiteFast = (modelo: string | null | undefined): boolean => soportaFast(modelo) || soportaFastCodex(modelo);

// --- El deslizador: nivel ↔ posición -------------------------------------------------------------------------------

/** El lugar de un nivel en la lista de su modelo (0 si no está: cada modelo tiene sus niveles y los de antes se reajustan arriba). */
export const indiceDe = (niveles: readonly string[], actual: string): number => Math.max(0, niveles.indexOf(actual));

/** El nivel de un lugar, sujeto al largo de la lista (vacío: `""`). */
export const nivelEn = (niveles: readonly string[], i: number): string => niveles[Math.max(0, Math.min(niveles.length - 1, Math.round(i)))] ?? "";

/** Las teclas del deslizador. */
export type TeclaNivel = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End" | "PageUp" | "PageDown";

/** Lo que mueve la rueda de a un nivel (una muesca de ratón son ~100; un trackpad llega en pedacitos que se acumulan). */
export const UMBRAL_RUEDA = 60;

/**
 * Suma un pedacito de rueda a lo acumulado: cada `UMBRAL_RUEDA` es un nivel (rueda hacia arriba, `delta` negativo, sube) y el resto queda para
 * el próximo. Un trackpad no dispara un pedido por píxel.
 */
export function acumularRueda(acumulado: number, delta: number, umbral = UMBRAL_RUEDA): { pasos: number; resto: number } {
  const total = acumulado + delta;
  const k = Math.trunc(Math.abs(total) / umbral);
  if (k === 0) return { pasos: 0, resto: total };
  return { pasos: total < 0 ? k : -k, resto: total - Math.sign(total) * k * umbral };
}

/** El nivel que sale de `pasos` niveles desde el actual (positivo sube), sin pasarse de los extremos; `null` si no cambia. */
export function nivelPorPasos(niveles: readonly string[], actual: string, pasos: number): string | null {
  if (!pasos) return null;
  const nuevo = nivelEn(niveles, indiceDe(niveles, actual) + pasos);
  return nuevo && nuevo !== actual ? nuevo : null;
}

/** «high» → «High»: el nivel como se dice en la cabecera del popover. */
export const nivelBonito = (nivel: string): string => (nivel ? nivel[0]!.toUpperCase() + nivel.slice(1) : "");

// --- Lo que se le dice a `claude` ---------------------------------------------------------------------------------------

/** Los ajustes de la sesión que se cambian con `apply_flag_settings`: Ultracode (`ultracode`) y Fast (`fastMode`). Sin lo que no se pidió. */
export function ajustesExtras(x: { ultracode?: boolean; fast?: boolean }): Record<string, boolean> {
  return { ...(x.ultracode === undefined ? {} : { ultracode: x.ultracode }), ...(x.fast === undefined ? {} : { fastMode: x.fast }) };
}

/** Los argumentos de arranque de Fast: `--fast-mode on`, sólo con un modelo que lo sirva (con otro, Claude Code lo ignora igual). Ultracode va por `apply_flag_settings` tras el arranque. */
export const argvFast = (modelo: string, fast: boolean | undefined): string[] => (fast && soportaFast(modelo) ? ["--fast-mode", "on"] : []);

/**
 * ¿Hay que relanzar para apagar Fast? El `--fast-mode on` del arranque queda en el argv y Claude Code lo vuelve a aplicar cada vez que
 * relee sus ajustes: apagarlo en vivo (`apply_flag_settings`) no dura, y el chat sigue pidiendo en modo rápido (y avisando «Fast mode
 * disabled · Out of usage credits» sin créditos). Prenderlo en vivo sí dura: sin la opción en el argv no hay nada que lo pise.
 */
export const fastDesfasado = (x: { fastArgv?: boolean; fast?: boolean }): boolean => x.fastArgv === true && !x.fast;

/** ¿El `get_settings` de `claude` dice que Ultracode quedó en vigor? (`applied.ultracode`); `null` si la respuesta no lo dice (una versión vieja). */
export function ultracodeEnVigor(respuesta: unknown): boolean | null {
  const a = (respuesta as { applied?: { ultracode?: unknown } } | null | undefined)?.applied;
  return typeof a?.ultracode === "boolean" ? a.ultracode : null;
}
