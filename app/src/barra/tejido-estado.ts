// En qué anda Actualizar, para lo que se ve en la cabecera del riel (el logo y su palabra): una sola lectura compartida, con lo que el
// estado de error no trae (el último paso que se vio y su registro). En Windows, los eventos del actualizador de la carcasa.
import { useSyncExternalStore } from "react";
import { carcasaActualiza, type EstadoActualizacion } from "../carcasa";
import { fuente, type EstadoActTrama, type PasoInstalacion } from "../datos/fuente";
import { previstoDe, type Tiempos } from "../../electron/actualizacion-tiempos";
import { anotarWindows, arrancoWindows, leerMemoria, type MemoriaWindows } from "./tejido";

/** `win`: desde cuándo va lo de Windows y cuánto tardó las últimas veces; `fallo`: la bajada o la instalación terminó en error. */
export type EstadoTejido = { act: EstadoActTrama; ultimo?: PasoInstalacion; registro?: string; windows: EstadoActualizacion | null; win?: { desde?: number; previsto: Tiempos; fallo?: boolean } };

const CLAVE_WINDOWS = "trama.tiemposWindows";
const memoria = (): MemoriaWindows => leerMemoria(globalThis.localStorage?.getItem(CLAVE_WINDOWS) ?? null);
const guardar = (m: MemoriaWindows) => globalThis.localStorage?.setItem(CLAVE_WINDOWS, JSON.stringify(m));
function ponerWindows(windows: EstadoActualizacion | null) {
  if (!windows) return poner({ windows });
  const antes = estado.windows?.fase;
  const m = anotarWindows(memoria(), windows, Date.now());
  guardar(m);
  const desde = windows.fase === "descargando" ? m.bajaDesde : windows.fase === "instalando" ? m.instalaDesde : undefined;
  // Un error que no viene de bajar ni de instalar es sólo que no se pudo preguntar: eso se ve en Ajustes.
  const fallo = windows.fase === "error" && (antes === "descargando" || antes === "instalando" || estado.win?.fallo === true);
  poner({ windows, win: { desde, previsto: previstoDe(m.historia), fallo } });
}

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
      void carcasaActualiza.version().then((v) => guardar(arrancoWindows(memoria(), v, Date.now())), () => {});
      carcasaActualiza.onActualizacion(ponerWindows);
      void carcasaActualiza.actualizacion().then(ponerWindows, () => {});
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
