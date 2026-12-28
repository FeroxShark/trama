// La frase de resultado de un paso: el comienzo del último mensaje del chat, sin las marcas de markdown ni las imágenes (que van
// aparte). Puro: lo prueba tests/recorrido.test.ts.

/** Hasta dónde llega: entra en la parada sin volverla un muro de texto. */
const TOPE = 260;

export function textoDe(markdown: string): string {
  const limpio = markdown
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!\[[^\]]*\]\((<[^>]*>|[^)]*)\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/^\s*\|.*$/gm, " ")
    .replace(/(\*\*|__|`|~~)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (limpio.length <= TOPE) return limpio;
  const corte = limpio.slice(0, TOPE);
  // En el fin de la última oración que entre; sin ninguna, en la última palabra.
  const oracion = /^[\s\S]*[.!?…](?=\s|$)/.exec(corte)?.[0];
  return oracion && oracion.length > 60 ? oracion : `${corte.slice(0, corte.lastIndexOf(" "))}…`;
}
