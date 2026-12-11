// Pedazo 2 de docs/diseno/memoria-buscable.md: troceo de texto ya filtrado en fragmentos con línea de inicio y fin (1-based).
// Markdown: parte por `##`/`###` y, si una sección pasa del tope, la sigue con ventanas de líneas con solapamiento.
// Hilos, tablero y JSONL: sólo ventanas de líneas. Lo puro: sin I/O.

/** Tope de caracteres por fragmento (~350 tokens) y solapamiento entre ventanas consecutivas. */
export const TAM_FRAGMENTO = 1200;
export const SOLAPE = 150;

export type Fragmento = { encabezado: string; linea_inicio: number; linea_fin: number; texto: string };

/** Ventanas [inicio, fin] (índices 0-based, fin inclusive) de un bloque de líneas, con solapamiento por líneas enteras. */
function ventanas(ls: string[], tam: number, solape: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let i = 0;
  while (i < ls.length) {
    // Siempre entra al menos una línea, aunque sea más larga que el tope.
    let j = i;
    let len = 0;
    while (j < ls.length && (j === i || len + ls[j].length + 1 <= tam)) {
      len += ls[j].length + 1;
      j++;
    }
    out.push([i, j - 1]);
    if (j >= ls.length) break;
    // Retrocede desde el corte mientras quepa en el solapamiento, sin volver a empezar la ventana anterior.
    let k = j;
    let s = 0;
    while (k - 1 > i && s + ls[k - 1].length + 1 <= solape) {
      k--;
      s += ls[k].length + 1;
    }
    i = k;
  }
  return out;
}

/** Ventanas de un bloque (desplazado `base` líneas en el archivo), con su encabezado. */
function fragmentosDe(ls: string[], base: number, encabezado: string, tam: number, solape: number): Fragmento[] {
  if (ls.join("\n").trim() === "") return [];
  return ventanas(ls, tam, solape)
    .map(([a, b]) => ({ encabezado, linea_inicio: base + a + 1, linea_fin: base + b + 1, texto: ls.slice(a, b + 1).join("\n") }))
    .filter((f) => f.texto.trim() !== "");
}

/** Texto plano (hilos, tablero, JSONL): sólo ventanas de líneas, sin encabezados. */
export function trocearLineas(texto: string, tam = TAM_FRAGMENTO, solape = SOLAPE): Fragmento[] {
  return fragmentosDe(texto.split("\n"), 0, "", tam, solape);
}

/** Markdown: una sección por encabezado `##`/`###`; lo que está antes del primero va sin encabezado. */
export function trocearMarkdown(texto: string, tam = TAM_FRAGMENTO, solape = SOLAPE): Fragmento[] {
  const ls = texto.split("\n");
  const secciones: Array<{ inicio: number; encabezado: string }> = [];
  ls.forEach((l, i) => {
    const titulo = /^#{2,3}\s/.test(l);
    if (titulo || secciones.length === 0) secciones.push({ inicio: i, encabezado: titulo ? l.replace(/^#+\s*/, "").trim() : "" });
  });
  const out: Fragmento[] = [];
  secciones.forEach((s, n) => {
    const fin = n + 1 < secciones.length ? secciones[n + 1].inicio : ls.length;
    out.push(...fragmentosDe(ls.slice(s.inicio, fin), s.inicio, s.encabezado, tam, solape));
  });
  return out;
}
