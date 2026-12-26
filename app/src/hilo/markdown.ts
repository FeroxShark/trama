// El parser vive en `electron/markdown.ts`: el main lo usa para decidir qué imagen puso un líder
// (imagenes-nombradas.ts) con las mismas reglas con que la ventana la dibuja.
export * from "../../electron/markdown.ts";

/** Lo que lleva el `<ol>`: nada mientras los números entren en el margen de siempre. */
export const margenNumeros = (cifras: number): { "data-cifras"?: number; style?: object } => (cifras > 2 ? { "data-cifras": cifras, style: { "--cifras": cifras } } : {});
