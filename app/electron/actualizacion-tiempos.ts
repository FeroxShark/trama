// Cuánto tardó cada paso de Actualizar en las últimas actualizaciones buenas, para decir «Falta cerca de N min» sin inventar
// (src/ui/avance-logica.ts `faltaMs`). Puro: lo guarda y lo lee actualizacion-trama.ts. Lo prueba tests/actualizacion-tiempos.test.ts.
export type Tiempos = Partial<Record<"bajando" | "compilando" | "motor" | "ventana", number>>;

const PASOS = ["bajando", "compilando", "motor", "ventana"] as const;
/** Las que se recuerdan: con la mediana, una rara no mueve la cuenta. */
export const ULTIMAS = 5;
/** Un paso que «tardó» más que esto es una máquina apagada o suspendida en el medio, no una medida. */
export const PASO_MAX_MS = 20 * 60_000;

/** Lo que se lee del disco: sólo pasos conocidos con una duración creíble. */
export function tiemposValidos(x: unknown): Tiempos {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const t: Tiempos = {};
  for (const p of PASOS) {
    const ms = o[p];
    if (typeof ms === "number" && ms > 0 && ms <= PASO_MAX_MS) t[p] = ms;
  }
  return t;
}

export const historiaValida = (x: unknown): Tiempos[] => (Array.isArray(x) ? x.map(tiemposValidos).filter((t) => Object.keys(t).length > 0).slice(-ULTIMAS) : []);

export const sumarCorrida = (historia: readonly Tiempos[], t: Tiempos): Tiempos[] => historiaValida([...historia, t]);

/** La mediana de cada paso; un paso que nunca se midió no está (y sin él no se estima). */
export function previstoDe(historia: readonly Tiempos[]): Tiempos {
  const r: Tiempos = {};
  for (const p of PASOS) {
    const v = historia.flatMap((t) => (t[p] === undefined ? [] : [t[p]])).sort((a, b) => a - b);
    if (v.length) r[p] = v.length % 2 ? v[(v.length - 1) / 2] : Math.round((v[v.length / 2 - 1] + v[v.length / 2]) / 2);
  }
  return r;
}

/** Cuánto tarda entera: `preparada` sólo reinicia (motor y ventana); si no, los cuatro pasos. `undefined` si falta medir alguno. */
export function totalPrevisto(previsto: Tiempos, preparada: boolean): number | undefined {
  const pasos = preparada ? (["motor", "ventana"] as const) : PASOS;
  return pasos.every((p) => previsto[p] !== undefined) ? pasos.reduce((s, p) => s + previsto[p]!, 0) : undefined;
}

/** Las primeras viñetas de las notas de un release, sin markdown: lo que muestra el globo de «hay una nueva». */
export function vinetasDe(cuerpo: unknown, cuantas = 3): string[] {
  if (typeof cuerpo !== "string") return [];
  return cuerpo
    .split("\n")
    .flatMap((l) => (/^[-*] /.test(l) ? [l.slice(2)] : []))
    .map((l) => {
      // La viñeta del CHANGELOG abre con su idea en negrita: alcanza con eso. Sin negrita, la línea entera sin marcas.
      const idea = /^\*\*(.+?)\*\*/.exec(l.trim())?.[1] ?? l;
      return idea.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "").trim().replace(/[,:]$/, ".").slice(0, 140);
    })
    .filter(Boolean)
    .slice(0, cuantas);
}
