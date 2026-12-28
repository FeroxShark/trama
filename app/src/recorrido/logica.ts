// Lo puro de la pantalla del Recorrido (Recorrido.tsx): cómo se parte la frase, qué color nombró quien escribe y cómo se suman
// los pasos que llegan sin perder los que ya se están recorriendo.
import { sinAcentos, type Paso } from "./pasos.ts";

/** La primera oración va de título y el resto abajo. */
export function partirFrase(frase: string): [string, string] {
  const t = frase.trim();
  const m = /^([\s\S]*?[.!?…])\s+([\s\S]+)$/.exec(t);
  return m ? [m[1], m[2]] : [t, ""];
}

/** Palabra escrita → color CSS con nombre: es el dato que escribió la persona, no un color de la interfaz. */
const COLORES: Record<string, string> = {
  rojo: "red", red: "red", verde: "green", green: "green", amarillo: "gold", yellow: "gold", naranja: "orange", orange: "orange",
  violeta: "blueviolet", violet: "blueviolet", purple: "blueviolet", rosa: "hotpink", pink: "hotpink", celeste: "deepskyblue", gris: "gray",
  gray: "gray", grey: "gray", blanco: "white", white: "white", marron: "saddlebrown", brown: "saddlebrown", azul: "royalblue", blue: "royalblue",
  negro: "black", black: "black",
};

/** El primer color que nombra el texto, o `null`. */
export function colorDe(texto: string): string | null {
  for (const p of sinAcentos(texto).match(/[a-z]+/g) ?? []) if (Object.hasOwn(COLORES, p)) return COLORES[p];
  return null;
}

/**
 * Los pasos que se están recorriendo más los que llegan: los de antes quedan en su lugar (con sus datos al día si siguen viniendo)
 * aunque dejen de venir —uno contestado vuelve a trabajar y sale de `armarPasos`— y los nuevos van al final.
 */
export function sumarPasos(antes: readonly Paso[], llegan: readonly Paso[]): Paso[] {
  const porId = new Map(llegan.map((p) => [p.id, p]));
  const vistos = new Set(antes.map((p) => p.id));
  return [...antes.map((p) => porId.get(p.id) ?? p), ...llegan.filter((p) => !vistos.has(p.id))];
}
