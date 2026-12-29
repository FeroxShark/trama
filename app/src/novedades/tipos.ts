// «Qué cambió»: la pantalla que se ve la primera vez que se abre Trama después de una actualización. Una escena es una novedad: una
// animación y una frase. El marco (QueCambio.tsx) decide cuáles tocan, las escala y las pasa; cada escena sólo se dibuja.
import type { ComponentType } from "react";
import type { ClaveSola } from "../i18n";

/** A dónde lleva «Probarlo». Lo resuelve el marco: una escena no sabe abrir paneles. */
export type Destino = "apariencia" | "uso" | "chat" | "modelos";

export type DibujoProps = {
  /** Es la que se está viendo: sólo entonces corre su animación, desde el principio. */
  activa: boolean;
  /** «Reducir movimiento»: el cuadro final, quieto. */
  quieto: boolean;
};

export type Escena = {
  /** Estable y único: «estilos». */
  id: string;
  /** La versión que la trajo, X.Y.Z. */
  version: string;
  /** Dónde existe la función. En el otro aparato no hay «Probarlo» y se muestra `ayuda`. */
  aparato: "compu" | "celu" | "ambos";
  /** Una oración corta, la única que se lee en grande. */
  frase: ClaveSola;
  /** Dónde se encuentra o cuándo se nota. */
  ayuda: ClaveSola;
  destino: Destino | null;
  /** El tamaño con el que se dibuja; el marco la escala al hueco. */
  ancho: number;
  alto: number;
  /** Cuánto dura la animación, en segundos (el tramo de arriba se llena en ese tiempo; no pasa sola a la siguiente). */
  dura: number;
  Dibujo: ComponentType<DibujoProps>;
};
