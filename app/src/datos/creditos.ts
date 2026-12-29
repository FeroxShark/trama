// El estado de los créditos de Claude que comparten Ajustes y la línea de uso de la barra. Se relee al volver a la ventana, cuando
// alguien lo cambia acá y cuando cambia `marca` (la hora de la última lectura de uso): no hay reloj propio. Un motor que no conoce
// el canal deja `null` y no se dibuja nada.
import { useCallback, useEffect } from "react";
import type { EstadoCreditos } from "../../electron/creditos-claude-tipos";
import { fuentePaneles } from "./paneles";
import { useSabido } from "./sabido";

const EVENTO = "trama:creditos";

export function useCreditos(marca?: unknown): [EstadoCreditos | null, (e: EstadoCreditos) => void] {
  const [estado, poner] = useSabido<EstadoCreditos | null>("creditos", null);
  useEffect(() => {
    let vivo = true;
    const leer = () => void fuentePaneles.creditos().then((e) => vivo && poner(e), () => undefined);
    leer();
    window.addEventListener("focus", leer);
    window.addEventListener(EVENTO, leer);
    return () => {
      vivo = false;
      window.removeEventListener("focus", leer);
      window.removeEventListener(EVENTO, leer);
    };
  }, [poner, marca]);
  const cambiar = useCallback(
    (e: EstadoCreditos) => {
      poner(e);
      window.dispatchEvent(new Event(EVENTO));
    },
    [poner],
  );
  return [estado, cambiar];
}

/** Dólares enteros: lo que queda se redondea para abajo y lo gastado para arriba (nunca se promete de más). */
export const usdQuedan = (n: number) => `US$ ${Math.floor(n + 1e-9)}`;
export const usdGastado = (n: number) => `US$ ${Math.ceil(n - 1e-9)}`;
