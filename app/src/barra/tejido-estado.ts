// En qué anda Actualizar, para lo que se ve en la cabecera del riel (el logo y su palabra): una sola lectura compartida, con lo que el
// estado de error no trae (el último paso que se vio y su registro). En Windows, los eventos del actualizador de la carcasa.
import { useSyncExternalStore } from "react";
import { carcasaActualiza, type EstadoActualizacion } from "../carcasa";
import { fuente, type EstadoActTrama, type PasoInstalacion } from "../datos/fuente";

export type EstadoTejido = { act: EstadoActTrama; ultimo?: PasoInstalacion; registro?: string; windows: EstadoActualizacion | null };

let estado: EstadoTejido = { act: { fase: "nada" }, windows: null };
let armado = false;
const oyentes = new Set<() => void>();
function poner(e: Partial<EstadoTejido>) {
  estado = { ...estado, ...e };
  oyentes.forEach((f) => f());
}
const ponerAct = (act: EstadoActTrama) =>
  poner(act.fase === "instalando" ? { act, ultimo: act.paso ?? estado.ultimo, registro: act.registro ?? estado.registro } : { act });

function oir(fn: () => void) {
  if (!armado) {
    armado = true;
    if (carcasaActualiza) {
      carcasaActualiza.onActualizacion((windows) => poner({ windows }));
      void carcasaActualiza.actualizacion().then((windows) => poner({ windows }), () => {});
    } else {
      let avisado = false;
      fuente.alCambiarActTrama((a) => {
        avisado = true;
        ponerAct(a);
      });
      void fuente.estadoActTrama().then((a) => !avisado && ponerAct(a));
    }
  }
  oyentes.add(fn);
  return () => void oyentes.delete(fn);
}

export const useTejido = () => useSyncExternalStore(oir, () => estado, () => estado);
