// Los workers que `pa` acaba de lanzar, pintados desde su evento `inicio` antes de que la lista (`pa --hilos`) los traiga, y
// la regla para dejarlos: la barra muestra una sola fila por id (manda la lista), y un arranque que ninguna lista leída después
// de su gracia nombra no tiene worker vivo y se borra. Sin React: lo prueba `tests/llegados.test.ts`.
import { sinMaquina, type EventoPa, type Hilo } from "../datos/contrato.ts";

/** Cuánto vale un arranque que la lista no confirmó: pasado esto no se pinta (el evento era de un worker que no llegó a existir). */
export const LLEGADO_S = 600;

/**
 * Lo que `pa` tarda en tener su registro listo después del evento `inicio`. Una lista leída después de esto (desde el arranque)
 * que no nombra al worker es la prueba de que no está vivo.
 */
export const GRACIA_LLEGADO_S = 60;

/** El worker que `pa` acaba de lanzar, pintado desde su evento `inicio` sin esperar la lista: con lo que el main ya leyó de su corrida (líder, tarea, título). */
export const llegadoDeEvento = (e: EventoPa): Hilo => ({
  id: e.id,
  proyecto: e.proyecto,
  tarea: e.tarea ?? "",
  ...(e.titulo ? { titulo: e.titulo } : null),
  // De otra máquina (`maquina:id`): igual que sus filas de la lista (electron/maquinas.ts).
  ...(sinMaquina(e.id).maquina ? { maquina: sinMaquina(e.id).maquina } : null),
  ...(e.jefe_maquina ? { jefe_maquina: e.jefe_maquina } : null),
  modelo: e.modelo ?? "",
  effort: e.effort ?? "",
  origen: e.origen ?? "app",
  jefe: e.jefe ?? null,
  jefe_id: e.jefe_id ?? null,
  sigue_de: null,
  estado: "trabajando",
  en_cola: false,
  inicio: e.ts,
  duracion_s: null,
  puesto: null,
  rama: e.rama ?? null,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: null,
  archivado: null,
  leer: e.leer ?? false,
  cache_ttl_s: null,
  cache_vence: null,
  cache_frio: null,
  cache_modelo: null,
  arrancando: true,
});

/**
 * La lista de la barra: lo que `pa` nombra y, de lo que llegó por evento, lo que la lista todavía no trae y tiene menos de
 * `LLEGADO_S`. Un id aparece una sola vez: manda la lista, y dentro de la lista, la primera fila que lo nombra.
 */
export function unirHilos(lista: readonly Hilo[], llegados: ReadonlyMap<string, Hilo>, ahora: number): Hilo[] {
  const vistos = new Set<string>();
  const out: Hilo[] = [];
  for (const h of lista) {
    if (vistos.has(h.id)) continue;
    vistos.add(h.id);
    out.push(h);
  }
  for (const h of llegados.values()) {
    if (vistos.has(h.id) || ahora - h.inicio >= LLEGADO_S) continue;
    vistos.add(h.id);
    out.push(h);
  }
  return out;
}

/**
 * Lo que una lista leída en `leidaEn` (epoch s) dice de los arranques pintados por evento: los que la lista nombra ya no hacen
 * falta; los que no nombra, pasada su gracia, no tienen worker vivo y se borran. Devuelve el mismo mapa si no cambió nada.
 */
export function reconciliarLlegados(m: Map<string, Hilo>, ids: ReadonlySet<string>, leidaEn: number): Map<string, Hilo> {
  let out: Map<string, Hilo> | null = null;
  for (const [id, h] of m) {
    if (!ids.has(id) && leidaEn - h.inicio < GRACIA_LLEGADO_S) continue;
    (out ??= new Map(m)).delete(id);
  }
  return out ?? m;
}
