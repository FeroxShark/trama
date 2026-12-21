// El margen de una lista numerada: el número vive afuera del texto, en el `padding` de la lista, y el hilo recorta lo que se
// sale. Con una o dos cifras entra en el margen de siempre; con más, el CSS (`ol[data-cifras]`, index.css) lo agranda.
import type { CSSProperties } from "react";
import type { Bloque, Lista } from "./markdown";

/** Cuántas cifras tiene el número más largo de una lista (0 si no es numerada). */
export const cifrasDe = (l: Lista): number => (l.tipo === "ol" ? String((l.desde ?? 1) + Math.max(0, l.items.length - 1)).length : 0);

/** Lo mismo para las listas sueltas de un mensaje: todas llevan el margen de la más larga, así el texto arranca en la misma columna. */
export const cifrasDelMensaje = (bs: Bloque[]): number => Math.max(0, ...bs.map((b) => (b.tipo === "ol" || b.tipo === "ul" ? cifrasDe(b) : 0)));

/** Lo que lleva el `<ol>`: nada mientras los números entren en el margen de siempre. */
export const margenNumeros = (cifras: number): { "data-cifras"?: number; style?: CSSProperties } =>
  cifras > 2 ? { "data-cifras": cifras, style: { "--cifras": cifras } as CSSProperties } : {};
