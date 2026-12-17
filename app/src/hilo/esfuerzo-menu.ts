// El menú corto de la cápsula de esfuerzo (Esfuerzo.tsx), sin React: qué filas ofrece según los niveles del modelo y adónde va el foco con
// el teclado. La prueba es tests/esfuerzo-menu.test.ts. El nivel «actual» se marca siempre con tilde y palabra, nunca sólo con color.
import { llenasDe } from "../ui/marca-modelo.ts";

/** Lo mínimo que se pide de un nivel (es lo que devuelve `effortsOpciones`, sin importar React). */
export type NivelOpcion = { id: string; nombre: string; desc?: string };

export type FilaEsfuerzo = {
  id: string;
  /** La palabra del nivel («high»). */
  nombre: string;
  /** Una frase corta de para qué sirve; vacía si no hay. */
  desc: string;
  /** Índice del nivel, de 0 a 5. */
  llenas: number;
  /** Es el nivel puesto: lleva tilde y `aria-selected`. */
  actual: boolean;
};

/** La cápsula sólo se dibuja si el modelo ofrece al menos un nivel. */
export const hayEsfuerzo = (niveles: readonly NivelOpcion[]): boolean => niveles.length > 0;

/** Las filas del menú: el menú se abre hacia arriba, así que el nivel más alto va arriba y el más bajo pegado al botón. Si el valor no es de la lista, ninguna queda marcada como actual. */
export function filasEsfuerzo(niveles: readonly NivelOpcion[], valor: string): FilaEsfuerzo[] {
  return niveles.map((n) => ({ id: n.id, nombre: n.nombre, desc: n.desc ?? "", llenas: llenasDe(n.id), actual: n.id === valor })).reverse();
}

/** La fila donde cae el foco al abrir: la actual, o la de abajo (la más baja, junto al botón). */
export const filaInicial = (filas: readonly FilaEsfuerzo[]): number => {
  const i = filas.findIndex((f) => f.actual);
  return i < 0 ? Math.max(0, filas.length - 1) : i;
};

/**
 * Adónde va el foco con una tecla. Las flechas recorren la lista sin dar la vuelta (el borde se queda donde está); Inicio y Fin van a los
 * extremos. Una tecla que no mueve (Enter, Escape, una letra) devuelve `null`: la resuelve quien llama.
 */
export function moverFoco(cuantas: number, actual: number, tecla: string): number | null {
  if (cuantas <= 0) return null;
  const ultimo = cuantas - 1;
  const destino = tecla === "ArrowDown" ? actual + 1 : tecla === "ArrowUp" ? actual - 1 : tecla === "Home" ? 0 : tecla === "End" ? ultimo : null;
  return destino === null ? null : Math.max(0, Math.min(ultimo, destino));
}
