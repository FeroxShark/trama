// «sin salir» en la fila de un chat: quedó algo en su bandeja de salida (salida.ts). Con palabra, no sólo color.
import { useSinSalir } from "../hilo/salida-marca";
import { t as tr } from "../i18n";

export function MarcaSinSalir({ id }: { id: string }) {
  return useSinSalir(`lider:${id}`) ? <span className="pal" data-sin-salir="">{tr("salida.marca")}</span> : null;
}
