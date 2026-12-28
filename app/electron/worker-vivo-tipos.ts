// Lo que hace ahora un worker, para la escena del chat (electron/worker-vivo.ts lo arma, src/hilo/useWorkerVivo.ts lo pide).
// Sin efectos: lo leen las dos puntas y las pruebas.
import type { EventoTrabajo } from "./trabajo-tipos.ts";

/** La última herramienta del worker, con los nombres de Claude Code (los de otros motores se traducen) y ya tapada. */
export type PasoVivo = {
  id: string;
  nombre: string;
  /** La ruta, el comando o lo que busca. */
  detalle: string | null;
  entrada: Record<string, string>;
  /** Lo que contestó, si ya contestó. De un Read, el principio del archivo; del resto, vacío (la salida va en `evento`). */
  resultado: { texto: string; error: boolean } | null;
  evento: EventoTrabajo | null;
};

/** En vez de un worker, una tarea de fondo: `id` es el chat que la lanzó (así se le pide a su máquina). */
export type PedidoFondo = { id: string; salida: string; comando: string | null };

export type VistaWorkerVivo = {
  id: string;
  /** Cambia cuando hay un paso nuevo o el de antes avanzó. */
  sello: string;
  /** Cuándo empezó ese paso (epoch ms). */
  t: number;
  paso: PasoVivo | null;
};
