// Lo que la parte del motor le da de Grok (xAI) a la ventana. Reglas: docs/reglas/grok.md.
export { hallarGrok, resolverGrok } from "./binario.ts";
export { grokListo, grokSinLanzar, modelosGrok, type GrokModelo } from "./cli/grok-modelos.ts";
export { armarGrok, prepararPerfil, type DatosGrok } from "./cli/pa/motores/grok.ts";
