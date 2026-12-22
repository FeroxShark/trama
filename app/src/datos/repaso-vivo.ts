// El repaso de ideas de esta ventana: un solo estado (sobrevive a cambiar de pestaña y a cerrar el panel) sobre `fuenteTablero`. Lo que
// hay que recordar entre arranques, desde cuándo estaba quieta una idea devuelta, vive en `localStorage` (tablero-repaso.ts, `Vueltas`).
import { useSyncExternalStore } from "react";
import { MODO } from "../modo";
import { fuenteTablero } from "./fuenteTablero";
import { crearRepaso, type EstadoRepaso } from "./tablero-repaso";

const CLAVE = "trama:tablero:repaso";

export const repaso = crearRepaso(fuenteTablero, {
  leer: () => {
    if (MODO.fixtures) return null;
    try {
      return localStorage.getItem(CLAVE);
    } catch {
      return null;
    }
  },
  guardar: (crudo) => {
    if (MODO.fixtures) return;
    try {
      localStorage.setItem(CLAVE, crudo);
    } catch {
      /* sin almacenamiento: vale en esta sesión */
    }
  },
});

export const useRepaso = (): EstadoRepaso => useSyncExternalStore(repaso.suscribir, repaso.estado);
