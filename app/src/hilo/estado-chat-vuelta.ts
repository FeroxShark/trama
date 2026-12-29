// Qué pasa con «Cómo va» cuando la persona vuelve después de un rato. La tarjeta nunca se abre sola (pedido del 2026-12-29): se abre
// con su botón. Lo único que aparece solo es el resumen de «Me voy a dormir», que la persona pidió; lo demás deja una marca en el botón.
export type AlVolver = "resumen" | "marca" | "nada";

/** `dormido`: vuelve de «Me voy a dormir»; `abierta`: ya tiene la tarjeta delante; `nuevas`, `fallaron`: lo que pasó desde que se fue. */
export function queHacerAlVolver(o: { dormido: boolean; abierta: boolean; nuevas: number; fallaron: number }): AlVolver {
  if (o.dormido) return "resumen";
  return !o.abierta && o.nuevas + o.fallaron > 0 ? "marca" : "nada";
}
