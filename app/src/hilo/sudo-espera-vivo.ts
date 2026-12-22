// Lo que espera sudo (`sudo:espera`, electron/sudo-espera.ts), leído de nuevo con cada pedido y cada cambio del tablero, y cómo se abre la
// lista (ColaSudo.tsx) desde el aviso del riel o desde la tarjeta de un chat.
import { useCallback, useEffect, useState } from "react";
import { idioma } from "../i18n";
import { MODO } from "../modo";
import { main } from "../puente";
import { esperaDeMuestra, normalizarEspera } from "./sudo-logica";

export type Espera = NonNullable<ReturnType<typeof normalizarEspera>>;
const ABRIR = "trama:cola-sudo";
export const abrirColaSudo = () => void dispatchEvent(new Event(ABRIR));
export function alAbrirColaSudo(cb: () => void): () => void {
  addEventListener(ABRIR, cb);
  return () => removeEventListener(ABRIR, cb);
}

/** La lista de ahora; `null` si no hay (el panel apagado, un navegador sin identidad, un motor de antes). `releer`: pedirla otra vez. */
export function useEsperaSudo(): { espera: Espera | null; releer: () => void } {
  const [espera, setEspera] = useState<Espera | null>(() => (MODO.captura === "sudo-cola" ? esperaDeMuestra(Date.now(), MODO.variante, idioma() === "en") : null));
  const releer = useCallback(() => {
    // Un puente de antes no trae el canal.
    if (MODO.captura || !main?.sudo?.espera) return;
    main.sudo.espera().then((x) => setEspera(normalizarEspera(x)), () => setEspera(null));
  }, []);
  useEffect(() => {
    releer();
    if (MODO.captura || !main?.sudo?.espera) return;
    const soltar = [main.sudo.alCambiar(releer), main.tablero.alCambiar(releer)];
    return () => soltar.forEach((f) => f());
  }, [releer]);
  return { espera, releer };
}
