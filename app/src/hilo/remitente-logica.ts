/** Un mensaje que se ve plegado: por largo o por cantidad de renglones. */
export const esLargo = (texto: string): boolean => texto.length > 280 || texto.trim().split("\n").length > 5;
