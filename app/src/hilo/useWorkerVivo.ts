// Pide lo que hacen ahora los workers (canal `worker:vivo`) o la tarea de fondo mientras hay una escena que lo muestre: con la
// ventana escondida, la escena fuera de la pantalla o plegada no se pide nada, y del lado del motor no queda nada leyendo.
import { useEffect, useRef, useState, type RefObject } from "react";
import type { PedidoFondo, VistaWorkerVivo } from "../../electron/worker-vivo-tipos.ts";
import { fuente } from "../datos/fuente";
import { elegirVivo, type Elegido } from "./worker-vivo-logica";

/** Cada cuánto se pregunta. */
export const CADA_VIVO_MS = 1200;

export type Vivo = {
  /** `false` hasta la primera respuesta. */
  leido: boolean;
  elegido: VistaWorkerVivo | null;
  /** El último de cada worker, por id (para «delegando»). */
  vistas: ReadonlyMap<string, VistaWorkerVivo>;
};

const SIN_LEER: Vivo = { leido: false, elegido: null, vistas: new Map() };

const esVista = (x: unknown): x is VistaWorkerVivo => !!x && typeof x === "object" && typeof (x as VistaWorkerVivo).id === "string" && typeof (x as VistaWorkerVivo).sello === "string";

export function useWorkerVivo(ids: readonly string[], fondo: PedidoFondo | null, activo: boolean, ref: RefObject<Element | null>): Vivo {
  const [vivo, setVivo] = useState<Vivo>(SIN_LEER);
  const elegido = useRef<Elegido | null>(null);
  const clave = activo ? JSON.stringify(ids.length ? ids : fondo) : "";
  useEffect(() => {
    if (!clave || clave === "null") {
      elegido.current = null;
      setVivo(SIN_LEER);
      return;
    }
    const pedido = JSON.parse(clave) as string[] | PedidoFondo;
    const pedidos: (string | PedidoFondo)[] = Array.isArray(pedido) ? pedido : [pedido];
    let sigue = true;
    let enCurso = false;
    let espera: ReturnType<typeof setTimeout> | undefined;
    let firma = "";
    const paso = async () => {
      if (!sigue || document.hidden || enCurso) return;
      espera = undefined;
      enCurso = true;
      try {
        if (ref.current?.checkVisibility?.() !== false) {
          // El id con el que se pidió: el de otra máquina lleva su prefijo y el motor de allá contesta sin él.
          const vistas = (
            await Promise.all(
              pedidos.map(async (p) => {
                const v = await fuente.workerVivo(p).catch(() => null);
                return esVista(v) ? { ...v, id: typeof p === "string" ? p : p.id } : null;
              }),
            )
          ).filter((v) => v !== null);
          if (!sigue) return;
          const e = (elegido.current = elegirVivo(elegido.current, vistas, performance.now()));
          const ahora = JSON.stringify([e?.vista.id, e?.vista.sello, vistas.map((v) => [v.id, v.sello])]);
          // Sin nada nuevo no se redibuja.
          if (ahora !== firma) {
            firma = ahora;
            setVivo({ leido: true, elegido: e?.vista ?? null, vistas: new Map(vistas.map((v) => [v.id, v])) });
          }
        }
      } finally {
        enCurso = false;
      }
      if (sigue && !document.hidden) espera = setTimeout(paso, CADA_VIVO_MS);
    };
    const volvio = () => {
      if (!document.hidden && sigue && !enCurso && espera === undefined) void paso();
    };
    document.addEventListener("visibilitychange", volvio);
    void paso();
    return () => {
      sigue = false;
      if (espera !== undefined) clearTimeout(espera);
      document.removeEventListener("visibilitychange", volvio);
    };
  }, [clave, ref]);
  return vivo;
}
