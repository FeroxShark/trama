// El chat de un worker que corre: la misma escena que la del líder, con el logo de su modelo y lo que hace ahora (useWorkerVivo).
// Al terminar bien deja la misma señal de listo. Sin nada que leer (un motor de otra máquina que no contesta) no hay nada.
import { useMemo, useRef } from "react";
import type { Hilo } from "../datos/contrato";
import type { Estado } from "../datos/contrato";
import { LogoTrabaja } from "./LogoTrabaja";
import { anotarPaso, golpeDeAhora, SIN_GOLPES } from "./reacciones-logica";
import { SidDelChat } from "./maquina-chat";
import { escenaDeWorker } from "./trabajando";
import type { Trabajando } from "./trabajando-tipos";
import { useWorkerVivo } from "./useWorkerVivo";

/** El logo no sale de ninguna caja: el chat de un worker no tiene donde escribir. */
const SIN_CASA = { current: null };
const BIEN = new Set<Estado>(["listo", "entregado", "integrado"]);

export function EscenaWorker({ h, estado }: { h: Hilo; estado: Estado }) {
  const ref = useRef<HTMLDivElement>(null);
  const vive = estado === "colgado" || (estado === "trabajando" && !h.en_cola);
  const vivo = useWorkerVivo([h.id], null, vive, ref);
  // Sólo se avisa que terminó si se lo vio trabajando acá.
  const visto = useRef(false);
  const fin = useRef(0);
  const vista = vivo.vistas.get(h.id);
  const paso = vista?.paso ?? null;
  // Sólo llega el último paso: lo que falló se va anotando mientras se mira.
  const golpes = useRef(SIN_GOLPES);
  // Sin respuesta todavía, lo último que se supo de él es que empezó ese paso.
  const novedad = paso && !paso.resultado ? (vista?.t ?? 0) : 0;
  const senales = useMemo(() => ({ novedad, ritmo: null, escucha: null }), [novedad]);
  const datos = useMemo((): Trabajando | null => {
    const base = { workers: [], resumen: null };
    if (vive) {
      if (!vivo.vistas.has(h.id)) return null;
      visto.current = true;
      fin.current = 0;
      if (paso) golpes.current = anotarPaso(golpes.current, paso);
      return { ...escenaDeWorker(paso), ...base, desde: h.inicio * 1000, golpe: golpeDeAhora(golpes.current) };
    }
    if (!visto.current || h.fallo || !BIEN.has(estado)) return null;
    fin.current ||= Date.now();
    return { ...base, clave: "termino", estado: "termino", que: null, desde: fin.current, renglones: [], punta: null, paginas: [], imagen: null };
  }, [vive, vivo, paso, estado, h.id, h.inicio, h.fallo]);
  return (
    <div className="lt-worker" ref={ref}>
      <SidDelChat.Provider value={h.id}>
        <LogoTrabaja datos={datos} senales={senales} modelo={h.modelo} casa={SIN_CASA} deEntrada={datos?.estado !== "termino"} />
      </SidDelChat.Provider>
    </div>
  );
}
