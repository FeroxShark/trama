// Los pasos de un worker (la vista de worker): se piden al abrirlo, llegan por lotes (`pasos:cambio`) y se sueltan al cerrarlo.
// Lo último visto de cada uno se recuerda (acotado) y se pinta en el primer cuadro al volver, mientras se pide de nuevo.
// `undefined`: todavía leyendo; `null`: no se pudo leer (la vista de siempre); una vista con `hay: false`: sin transcript todavía.
import { useEffect, useState } from "react";
import { fuente } from "../datos/fuente";
import { aplicar, type VistaPasos } from "../datos/pasos";
import { recientes, reusar } from "../datos/recientes";

type Estado = { id: string; vista: VistaPasos | null };

const vistas = recientes<VistaPasos>(12, 6000, (v) => v.pasos.length);
/** Los que ya se pidieron por adelantado y todavía no contestaron. */
const adelantando = new Set<string>();

/** El puntero está sobre la fila de un worker (o la apretó): se deja leído para que abrirlo sea pintar. */
export function adelantarPasos(id: string): void {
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

export function usePasos(id: string | null): VistaPasos | null | undefined {
  const [e, setE] = useState<Estado | null>(null);

  useEffect(() => {
    if (!id) return;
    let vivo = true;
    // La vista que ya se tiene, para que un lote que llega se aplique sobre ella y no sobre un render viejo.
    let actual: VistaPasos | null = null;
    const poner = (vista: VistaPasos | null) => {
      actual = vista;
      if (vista) vistas.poner(id, vista);
      if (vivo) setE({ id, vista });
    };
    const pedir = () =>
      fuente.pasosMirar(id).then(
        (v) => {
          if (vivo) poner(reusar(actual ?? vistas.ver(id), v));
        },
        // Un error de lectura no borra lo que ya se ve.
        () => poner(actual ?? vistas.ver(id) ?? null),
      );
    const baja = fuente.alCambiarPasos((c) => {
      // Un lote antes de la primera lectura: la lectura que viene ya lo trae.
      if (!actual) return;
      const r = aplicar(actual, c);
      if (!r) return;
      if ("pedirDeNuevo" in r) void pedir();
      else if (r.vista !== actual) poner(r.vista);
    });
    void pedir();
    return () => {
      vivo = false;
      baja();
      fuente.pasosSoltar();
    };
  }, [id]);

  if (!id) return null;
  // Nunca la de otro: o la de este id ya leída, o la recordada de este id.
  return e && e.id === id ? e.vista : vistas.ver(id);
}
