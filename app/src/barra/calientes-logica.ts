// La tira «Calientes» de la barra (`Calientes.tsx`, arriba de la lista): qué líderes entran y en qué orden. Puro: lo prueba
// `tests/calientes.test.ts`. Es un índice: ningún líder sale de su proyecto; la tira sólo los repite para retomarlos de un toque.
import type { Lider } from "../datos/contrato.ts";
import { cacheAplica } from "../../electron/cache.ts";
import { terminadosVisibles, type Carpeta, type Item } from "./arbol.ts";

export type Caliente = {
  lider: Lider;
  /** La carpeta donde la lista muestra a este líder (la del árbol, no una cuenta aparte). */
  proyecto: string;
  /** Cuándo (epoch s) vence su caché: el que vence primero va arriba. */
  vence: number;
  /** Te espera (terminó su turno o pide algo): el mismo criterio que `liderEspera` de `arbol.ts`, sin el `caido` que ya quedó afuera. */
  espera: boolean;
};

/**
 * Los líderes con el caché de Claude caliente, el que se enfría primero arriba. Entran sólo los que:
 *  - no están caídos (`caido`);
 *  - su motor tiene caché (`cacheAplica`) y el vencimiento sigue en el futuro (la condición 3 de `calorLider`);
 *  - la lista los muestra en alguna carpeta (`carpetaDe`, sacado del árbol que pinta la lista);
 *  - no tienen subagentes corriendo: con ellos la fila no muestra el caché (CONVENCIONES.md, «El líder»).
 * Empate de vencimiento: orden estable por id.
 */
export function calientesDe(lideres: readonly Lider[], carpetaDe: ReadonlyMap<string, string>, ahora: number): Caliente[] {
  const out: Caliente[] = [];
  for (const l of lideres) {
    if (l.caido || !cacheAplica(l.modelo) || l.cache_vence == null || l.cache_vence <= ahora) continue;
    if (l.subagentes) continue;
    const proyecto = carpetaDe.get(l.id);
    if (proyecto === undefined) continue;
    out.push({ lider: l, proyecto, vence: l.cache_vence, espera: !!l.espera && !l.ocupado });
  }
  return out.sort((a, b) => a.vence - b.vence || (a.lider.id < b.lider.id ? -1 : a.lider.id > b.lider.id ? 1 : 0));
}

/** La rama ya trae sus workers agrupados por `jefe_id`, con la visibilidad y el orden que calculó el árbol. */
export function workersDeCaliente(lider: Lider, carpetas: readonly Carpeta[], conTerminados: boolean): readonly Item[] {
  for (const c of carpetas) {
    const rama = [...c.ramas, ...c.espera, ...c.dormidos].find((r) => r.lider?.id === lider.id);
    if (!rama) continue;
    const viejas = terminadosVisibles(rama, conTerminados);
    return viejas.length ? [...rama.vivas, ...viejas] : rama.vivas;
  }
  return [];
}
