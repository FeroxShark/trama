// El parser vive en `electron/markdown.ts`: el main lo usa para decidir qué imagen puso un líder
// (imagenes-nombradas.ts) con las mismas reglas con que la ventana la dibuja.
export * from "../../electron/markdown.ts";
import { trozos } from "../../electron/markdown.ts";

/** Lo que se lee de un renglón, sin marcas: el título de columna que lleva cada celda de una tabla apilada (celular). */
export const textoPlano = (t: string): string =>
  trozos(t)
    .map((x) => (x.tipo === "b" || x.tipo === "i" || x.tipo === "s" ? textoPlano(x.texto) : x.texto))
    .join("");

/** Lo que lleva el `<ol>`: nada mientras los números entren en el margen de siempre. */
export const margenNumeros = (cifras: number): { "data-cifras"?: number; style?: object } => (cifras > 2 ? { "data-cifras": cifras, style: { "--cifras": cifras } } : {});
