// Lo último visto de los pasos de cada worker y el adelanto al pasar por su fila. Aparte de `usePasos.ts` para que las listas de
// la barra no dependan del hook de la vista abierta.
import { fuente } from "../datos/fuente";
import type { VistaPasos } from "../datos/pasos";
import { recientes } from "../datos/recientes";

export const vistas = recientes<VistaPasos>(12, 6000, (v) => v.pasos.length);
/** Los que ya se pidieron por adelantado y todavía no contestaron. */
const adelantando = new Set<string>();

/** El puntero está sobre la fila de un worker (o la apretó): se deja leído para que abrirlo sea pintar. */
function adelantarPasos(id: string): void {
  if (adelantando.has(id) || vistas.ver(id)?.hay) return;
  adelantando.add(id);
  fuente.pasosAdelantar(id).then(
    (v) => {
      adelantando.delete(id);
      // Si mientras tanto se abrió, lo que trajo la vista abierta es más nuevo.
      if (v?.hay && !vistas.ver(id)) vistas.poner(id, v);
    },
    () => adelantando.delete(id),
  );
}

/** Un puntero que sólo cruza la fila no llega a leer nada. */
const INTENCION_MS = 30;
let pendiente: ReturnType<typeof setTimeout> | undefined;

/** Lo que va en la fila de un worker: con el puntero encima (o al apretarla) ya se lo lee. */
export const adelanto = (id: string) => ({
  onPointerEnter: () => {
    clearTimeout(pendiente);
    pendiente = setTimeout(() => adelantarPasos(id), INTENCION_MS);
  },
  onPointerLeave: () => clearTimeout(pendiente),
  onPointerDown: () => adelantarPasos(id),
});
