// Actualizar seguro (electron/version-anterior.ts): la versión cuenta como buena recién cuando la página avisa que dibujó. Va adentro
// del ErrorBoundary (src/main.tsx): si la app se rompe al pintar, el cartel la reemplaza, el reloj se cancela y no se avisa nada.
import { useEffect } from "react";

/** Un momento después del primer dibujo, para que un error de los primeros efectos llegue antes que el aviso. */
const DESPUES_MS = 500;

export function AvisarDibujada(): null {
  useEffect(() => {
    const t = setTimeout(() => window.hilos?.pagina?.dibujada(), DESPUES_MS);
    return () => clearTimeout(t);
  }, []);
  return null;
}
