// Misión en el celular espera al costado del chat, ya dibujada: al arrastrarla no puede tardar en aparecer. Se monta en un rato libre
// después de abrir el chat y queda dormida (no relee ni se vuelve a dibujar) hasta que el dedo la trae.
import { useCallback, useEffect, useState } from "react";

const ESPERA_MS = 700;

/** `cerca`: hay un chat adelante con algo en Misión. */
export function useMisionCerca(cerca: boolean, abierta: boolean) {
  const [montada, setMontada] = useState(false);
  const [despierta, setDespierta] = useState(false);
  useEffect(() => {
    if (!cerca || montada) return;
    let libre = 0;
    const reloj = setTimeout(() => {
      if (typeof requestIdleCallback === "function") libre = requestIdleCallback(() => setMontada(true), { timeout: 1500 });
      else setMontada(true);
    }, ESPERA_MS);
    return () => {
      clearTimeout(reloj);
      if (libre) cancelIdleCallback(libre);
    };
  }, [cerca, montada]);
  // Se la trajo y se la devolvió: vuelve a dormir.
  useEffect(() => {
    if (!despierta || abierta) return;
    const reloj = setTimeout(() => setDespierta(false), 4000);
    return () => clearTimeout(reloj);
  }, [despierta, abierta]);
  const despertar = useCallback(() => {
    setMontada(true);
    setDespierta(true);
  }, []);
  return { montada, despierta, despertar };
}
