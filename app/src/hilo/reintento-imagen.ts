// Volver a pedir una imagen negada desde lejos («se abre en la PC»): el main la decide con la conversación en disco, y el mensaje que
// la trae puede no estar todavía (está llegando, o recién terminó).
import { esEnPc } from "../../electron/imagenes.ts";

/** Cada cuánto se insiste mientras el mensaje llega. */
export const REINTENTO_VIVO_MS = 3000;
/** Ya terminado: cuántas veces más, con la primera espera y cada una el doble de la anterior. */
export const REINTENTOS = 4;
export const PRIMERA_ESPERA_MS = 1000;

/** Pide, avisa cada respuesta a `alLlegar` e insiste si viene `enPc`. Devuelve cómo soltarlo. */
export function pedirConReintentos<T>(pedir: () => Promise<T>, vivo: boolean, alLlegar: (x: T) => void): () => void {
  let vigente = true;
  let hechos = 0;
  let otra: ReturnType<typeof setTimeout> | undefined;
  const una = (): void =>
    void pedir().then((x) => {
      if (!vigente) return;
      alLlegar(x);
      if (!esEnPc(x)) return;
      if (vivo) otra = setTimeout(una, REINTENTO_VIVO_MS);
      else if (hechos < REINTENTOS) otra = setTimeout(una, PRIMERA_ESPERA_MS * 2 ** hechos++);
    });
  una();
  return () => {
    vigente = false;
    clearTimeout(otra);
  };
}
