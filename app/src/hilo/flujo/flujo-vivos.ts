// Lo que hace ahora cada worker del mapa, por id: cada tarjeta se suscribe a lo suyo, así un renglón nuevo de uno no redibuja el mapa.
// Sin React ni DOM: lo prueba `tests/flujo-vivos.test.ts`.
import type { VistaWorkerVivo } from "../../../electron/worker-vivo-tipos";

export type Vivos = {
  de: (id: string) => VistaWorkerVivo | null;
  escuchar: (id: string, fn: () => void) => () => void;
  /** Las vistas de la última lectura: avisa sólo a los que cambiaron (por el sello). El que no vino queda sin vista. */
  publicar: (vistas: ReadonlyMap<string, VistaWorkerVivo>) => void;
};

export function crearVivos(): Vivos {
  const vistas = new Map<string, VistaWorkerVivo>();
  const oyentes = new Map<string, Set<() => void>>();
  const avisar = (id: string) => oyentes.get(id)?.forEach((fn) => fn());
  return {
    de: (id) => vistas.get(id) ?? null,
    escuchar(id, fn) {
      let s = oyentes.get(id);
      if (!s) oyentes.set(id, (s = new Set()));
      s.add(fn);
      return () => {
        s.delete(fn);
        if (!s.size && oyentes.get(id) === s) oyentes.delete(id);
      };
    },
    publicar(nuevas) {
      for (const id of [...vistas.keys()])
        if (!nuevas.has(id)) {
          vistas.delete(id);
          avisar(id);
        }
      for (const [id, v] of nuevas) {
        if (vistas.get(id)?.sello === v.sello) continue;
        vistas.set(id, v);
        avisar(id);
      }
    },
  };
}
