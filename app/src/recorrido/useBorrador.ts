// Un borrador (hilo/borradores.ts) como estado de React: lo que se escribe queda, y lo que dicta Dictar aparece solo.
import { useEffect, useState } from "react";
import { escucharBorrador, leerBorrador, ponerBorrador } from "../hilo/borradores";

export function useBorrador(clave: string): [string, (texto: string) => void] {
  const [, repintar] = useState(0);
  useEffect(() => escucharBorrador(clave, () => repintar((n) => n + 1)), [clave]);
  const poner = (texto: string) => {
    ponerBorrador(clave, { texto });
    repintar((n) => n + 1);
  };
  return [leerBorrador(clave).texto, poner];
}
