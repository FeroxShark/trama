// Abrir y cerrar la pantalla de actualizar del celular, y lo que se recuerda entre la recarga que hace la página cuando el motor
// vuelve (electron/remoto-cliente.ts, «resinc»). La contraseña no pasa por acá ni se guarda en ningún lado.
import { useSyncExternalStore } from "react";
import { recuerdoDe, type Recuerdo } from "./celu-logica";

/** La misma clave que mira el script de index.html para tapar la recarga. */
export const CLAVE = "trama.actualizar-celu";

const leer = (): Recuerdo | null => {
  try {
    return recuerdoDe(sessionStorage.getItem(CLAVE));
  } catch {
    return null;
  }
};

let estado: { abierta: boolean; recuerdo: Recuerdo | null } = { abierta: false, recuerdo: null };
let leido = false;
const oyentes = new Set<() => void>();
const actual = () => {
  if (!leido) {
    leido = true;
    const recuerdo = leer();
    estado = { abierta: recuerdo?.abierta ?? false, recuerdo };
  }
  return estado;
};
function poner(e: Partial<typeof estado>) {
  estado = { ...actual(), ...e };
  if (estado.recuerdo) estado = { ...estado, recuerdo: { ...estado.recuerdo, abierta: estado.abierta } };
  try {
    if (estado.recuerdo) sessionStorage.setItem(CLAVE, JSON.stringify(estado.recuerdo));
    else sessionStorage.removeItem(CLAVE);
  } catch {
    // Sin almacenamiento (modo privado del navegador): sólo no sobrevive a la recarga.
  }
  oyentes.forEach((f) => f());
}

export const abrirActualizarCelu = () => poner({ abierta: true });
export const cerrarActualizarCelu = () => poner({ abierta: false });
export const celuAbierta = () => actual().abierta;
export const recordar = (recuerdo: Recuerdo | null) => poner({ recuerdo });
export const recordado = () => actual().recuerdo;

const suscribir = (fn: () => void) => {
  oyentes.add(fn);
  return () => void oyentes.delete(fn);
};
export const useCelu = () => useSyncExternalStore(suscribir, actual, actual);
