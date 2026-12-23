// "Leyendo la conversación…": lo que se ve mientras se lee el transcript de un worker o de un líder,
// en vez de una conversación vacía que parece que no hay nada. Quieto: sin animación que cueste CPU.
import { useEffect, useState } from "react";
import { useIdioma } from "../i18n/react";
import { t as tr } from "../i18n";

/** Lo que tarda en aparecer con `espera`: una lectura que llega antes no parpadea. */
const ESPERA_MS = 150;

export function Leyendo({ espera = false }: { espera?: boolean }) {
  useIdioma();
  const [ya, setYa] = useState(!espera);
  useEffect(() => {
    if (ya) return;
    const r = setTimeout(() => setYa(true), ESPERA_MS);
    return () => clearTimeout(r);
  }, [ya]);
  return ya ? (
    <div className="conv-leyendo" role="status">
      {tr("vista.leyendo")}
    </div>
  ) : null;
}
