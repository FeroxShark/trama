// La tabla fija de «el Claude actual» por familia y el orden entre versiones. Puro (sin node): la importa también la ventana.
// Una generación nueva se agrega sólo acá; con catálogo de la cuenta ni hace falta (claude-actual.ts toma la mayor).

export const CLAUDE_FIJO = {
  fable: "claude-fable-5-2",
  opus: "claude-opus-5-6",
  sonnet: "claude-sonnet-5-6",
  haiku: "claude-haiku-5-5",
} as const;
export type FamiliaClaude = keyof typeof CLAUDE_FIJO;

/** Lo que valía cada alias en las filas de medicion.tsv anteriores al cambio a 5.6: esas corridas fueron con 5.5. */
export const ALIAS_HASTA = { fecha: "2026-12-21", opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5" } as const;

export const esFamiliaClaude = (x: string): x is FamiliaClaude => Object.prototype.hasOwnProperty.call(CLAUDE_FIJO, x);

/** `claude-opus-5-6` (también `agy:claude-…`) → familia y versión; `null` para lo que no es un id de versión (alias, con fecha, `[1m]`). */
export function partesClaude(id: string): { prefijo: string; familia: string; mayor: number; menor: number } | null {
  const m = /^((?:agy:)?claude-([a-z]+)-)(\d{1,2})(?:-(\d{1,2}))?$/.exec(id);
  return m ? { prefijo: m[1]!, familia: m[2]!, mayor: Number(m[3]), menor: Number(m[4] ?? 0) } : null;
}

/** ¿`a` es una versión posterior a `b`? */
export function masNuevo(a: string, b: string): boolean {
  const x = partesClaude(a);
  const y = partesClaude(b);
  return !!x && !!y && (x.mayor !== y.mayor ? x.mayor > y.mayor : x.menor > y.menor);
}

/** Los ids anteriores posibles de la misma familia, del más cercano al más lejano (de ahí hereda un modelo sin datos propios). */
export function anterioresClaude(id: string): string[] {
  const p = partesClaude(id);
  if (!p) return [];
  const out: string[] = [];
  for (let mayor = p.mayor; mayor >= Math.max(1, p.mayor - 1); mayor--) {
    for (let menor = mayor === p.mayor ? p.menor - 1 : 9; menor >= 0; menor--) out.push(menor ? `${p.prefijo}${mayor}-${menor}` : `${p.prefijo}${mayor}`);
  }
  return out;
}

/** `claude-opus-5-6` → `Claude Opus 5.6`. */
export function nombreClaudeDeId(id: string): string {
  const p = partesClaude(id);
  if (!p) return id;
  return `Claude ${p.familia[0]!.toUpperCase()}${p.familia.slice(1)} ${p.mayor}${p.menor ? `.${p.menor}` : ""}`;
}
