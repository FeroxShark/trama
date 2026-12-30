// Una pregunta de la pila: la tarjeta de preguntas de siempre (Preguntas.tsx), con su forma de contestar y su mismo camino.
import type { PreguntasDelChat as Tipo } from "../Preguntas";
import { PreguntasDelChat } from "../Preguntas";
import type { Tarjeta } from "../preguntas-logica";

type Props = Parameters<typeof Tipo>[0];
const SIN_LUGARES: ReadonlyMap<string, string> = new Map();

export function Pregunta({ sid, tandas, abiertas, clave, alMandar, seguir }: {
  sid: string;
  tandas: Props["tandas"];
  /** Todas las abiertas del chat: «Enviar» de una tanda dice lo elegido en cada una. */
  abiertas: readonly Tarjeta[];
  clave: string;
  alMandar: (texto: string) => void;
  seguir: () => void;
}) {
  return (
    <PreguntasDelChat sid={sid} tandas={tandas} abiertas={abiertas} posiciones={SIN_LUGARES} alMandar={alMandar} marcando seguir={seguir}>
      {(_, enHoja) => <div className="dm-pregunta">{enHoja(clave)}</div>}
    </PreguntasDelChat>
  );
}
