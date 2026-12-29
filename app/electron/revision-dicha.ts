// Lo que dijo el que revisó el trabajo de otro (cli/pa/revisor.ts), sin nada de Node: lo leen `pa` y los avisos al líder.

/** `pendiente`: la están revisando · `bien` · `observada`: encontró problemas · `no-se-pudo`: nadie la revisó (con su motivo). */
export type Revision = "pendiente" | "bien" | "observada" | "no-se-pudo";
export const REVISIONES: readonly string[] = ["pendiente", "bien", "observada", "no-se-pudo"];

/** Cómo empieza la tarea de una revisión: así se la reconoce desde que está en cola, y ni se revisa ni avisa por su cuenta. */
export const MARCA_REVISION = "REVISIÓN de la corrida";
export const esTareaDeRevision = (tarea: string | null | undefined): boolean => (tarea ?? "").trimStart().startsWith(MARCA_REVISION);

const TOPE_PROBLEMAS = 8;
const TOPE_LINEA = 300;

/** El veredicto y los problemas, uno por línea. Sólo es `bien` si lo dice y no lista ninguno; sin nada claro, `no-se-pudo`. */
export function revisionDicha(resultado: string): { revision: Exclude<Revision, "pendiente">; problemas: string[] } {
  const lineas = resultado.split("\n").map((l) => l.replace(/^[\s>*#`_-]+/, "").trim());
  const problemas = lineas.flatMap((l) => {
    const m = /^(?:\d+[.)]\s*)?[*_`]*PROBLEMA[*_`]*:[*_`\s]*(.+)$/.exec(l);
    if (!m) return [];
    const t = m[1]!.split("|").map((x) => x.trim()).filter(Boolean).join(" — ").replace(/\s+/g, " ");
    return [t.length > TOPE_LINEA ? `${t.slice(0, TOPE_LINEA - 1)}…` : t];
  });
  if (problemas.length) {
    const n = problemas.length - TOPE_PROBLEMAS;
    return { revision: "observada", problemas: n > 0 ? [...problemas.slice(0, TOPE_PROBLEMAS), `y ${n} más`] : problemas };
  }
  const dichos = [...resultado.matchAll(/VEREDICTO:[*_`"\s]*([^\n]*)/g)].map((m) => m[1]!);
  return { revision: dichos.length > 0 && dichos.every((v) => /^sin problemas\W*$/i.test(v)) ? "bien" : "no-se-pudo", problemas: [] };
}
