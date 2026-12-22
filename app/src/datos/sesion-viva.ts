// La bitácora de un líder mientras algo la muestra (el panel «Misión», la tarjeta «Cómo va»): se relee al cambiar de líder, cada tanto y
// cuando cambian sus corridas. Con `activo` en falso o la ventana escondida no se lee nada.
import { useEffect, useState } from "react";
import { leerSesion, SESION_VACIA, type SesionLider } from "./sesion";

/** Cada cuánto se relee la bitácora. */
const RELEER_MS = 8000;

/** `lista`: ya hay una lectura de este líder. `falla`: nunca se pudo leer. */
export function useSesion(id: string | null, firma: string, activo = true): { s: SesionLider; lista: boolean; falla: boolean } {
  const [leida, setLeida] = useState<{ id: string; s: SesionLider } | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  useEffect(() => {
    if (!id || !activo) return;
    let vivo = true;
    const leer = () => {
      if (document.visibilityState === "hidden") return;
      leerSesion(id).then(
        (s) => {
          if (!vivo) return;
          setFallo(null);
          setLeida((v) => (v?.id === id && JSON.stringify(v.s) === JSON.stringify(s) ? v : { id, s }));
        },
        () => vivo && setFallo(id), // Se queda con la última lectura buena.
      );
    };
    leer();
    const reloj = setInterval(leer, RELEER_MS);
    return () => {
      vivo = false;
      clearInterval(reloj);
    };
  }, [id, firma, activo]);
  const hay = leida !== null && leida.id === id;
  return { s: hay ? leida.s : SESION_VACIA, lista: hay, falla: !hay && fallo !== null && fallo === id };
}
