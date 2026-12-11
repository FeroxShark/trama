// Revisión adversaria: quién audita una rama (`pa --auditar`). Puro y sin imports de Node: lo usan el main (orquestacion.ts)
// y la ventana (Ramas, PasoLanzar). Regla: el auditor es de OTRA familia que la que escribió la rama, y sólo entre los
// modelos que Ajustes > Modelos tiene habilitados. Familias que pueden auditar: Claude, Gemini (agy) y ChatGPT (codex).
// DeepSeek Harness, OpenCode y Ollama no.

export type FamiliaRevisor = "claude" | "gemini" | "codex";

/** Orden de preferencia cuando hay más de una familia para elegir. */
const ORDEN: readonly FamiliaRevisor[] = ["claude", "gemini", "codex"];

/** La familia de un id de modelo que puede auditar; `null` si no puede (dsh, opencode, ollama, local…). */
export function familiaRevisor(modelo: unknown): FamiliaRevisor | null {
  if (typeof modelo !== "string") return null;
  if (/^codex:/.test(modelo)) return "codex";
  if (/^(agy:|gemini-)/.test(modelo)) return "gemini";
  if (/^claude-/.test(modelo) || /^(opus|sonnet|haiku)(\[\w+\])?$/.test(modelo)) return "claude";
  return null;
}

/** El formato que `argvAuditar` (orquestacion.ts, `MODELO`) acepta para un `-m`. Los ids con prefijo (`agy:…`, `codex:…`) todavía no pasan: ver `aceptaArgvAuditar`. */
const FORMATO_ARGV = /^[A-Za-z0-9][\w.\[\]-]*$/;

/** ¿`argvAuditar` acepta ese id tal cual? Sin esto, la UI no ofrece el modelo: `pa --auditar` lo rechazaría. */
export const aceptaArgvAuditar = (id: string): boolean => FORMATO_ARGV.test(id);

/** ¿Puede usarse ese id para auditar? Lo que dice la tabla de Ajustes (`permitidos`: id → permitido); un id que la tabla no trae sólo vale si es Claude (lo de siempre). Sin tabla (`null`), sólo Claude. Un id que `argvAuditar` no acepta, no. */
export function habilitadoParaAuditar(id: string, permitidos: ReadonlyMap<string, boolean> | null): boolean {
  if (familiaRevisor(id) === null || !aceptaArgvAuditar(id)) return false;
  const p = permitidos?.get(id);
  if (p !== undefined) return p;
  return familiaRevisor(id) === "claude";
}

/**
 * El auditor para una rama escrita por `autor`: el primero de Claude, Gemini y ChatGPT que sea distinto de la familia del autor,
 * entre `habilitados` (ids ya filtrados con `habilitadoParaAuditar`). `null`: no hay otra familia habilitada (queda lo de hoy).
 */
export function auditorCruzado(autor: string | null | undefined, habilitados: readonly string[]): string | null {
  const deAutor = familiaRevisor(autor);
  for (const fam of ORDEN) {
    if (fam === deAutor) continue;
    const id = habilitados.find((m) => familiaRevisor(m) === fam);
    if (id) return id;
  }
  return null;
}

/** Desde cuántas líneas cambiadas una rama es «grande» para sugerir la revisión antes de integrar. */
export const LINEAS_GRANDE = 300;

/** ¿Conviene la revisión antes de integrar? Más de `LINEAS_GRANDE` líneas cambiadas, o toca algo de seguridad (hooks, guard, permiso, sudo) en la ruta. */
export function revisionSugerida(x: { lineas: number; rutas: readonly string[] }): boolean {
  return x.lineas > LINEAS_GRANDE || x.rutas.some((r) => /hooks|guard|permiso|sudo/i.test(r));
}
