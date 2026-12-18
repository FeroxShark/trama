// El «⋯» del Tablero en el celular (`useAngosto`): la barra de arriba (`TableroNuevo`) trae el botón y el menú abierto; las
// opciones de la pestaña «Todo» (filtro de proyecto, Tablero / Proyectos, pospuestos, contador) viven en `Tablero`, que las
// dibuja DENTRO de esa ranura (un portal). Así el estado queda donde estaba y el menú no se entera de qué lleva.
import { createContext } from "react";

export type MasTablero = {
  /** El hueco del menú abierto, o null si está cerrado (o si no es el celular). */
  ranura: HTMLElement | null;
  /** Cierra el menú (después de elegir algo que muestra otra cosa, como los pospuestos). */
  cerrar: () => void;
  /** Cuántos filtros hay puestos: el «⋯» lo avisa con un número, así no queda un filtro escondido. */
  ponerActivos: (n: number) => void;
};

export const ContextoMas = createContext<MasTablero | null>(null);
