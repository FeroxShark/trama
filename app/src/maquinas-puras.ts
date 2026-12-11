// Lo puro de las máquinas (sin React ni la puente): lo prueba `node --test` y lo usa la vista de Ramas.
// Lo reexporta `maquinas.ts`, así que la barra sigue importándolo de ahí.
import type { Maquinas } from "./datos/fuente";

/** El nombre de una máquina por su id (el del `maquina` de una fila; sin él, la de esta trama). */
export function nombreMaquina(m: Maquinas, id: string | undefined): string {
  if (id === undefined || id === m.esta.id) return m.esta.nombre;
  return m.otras.find((o) => o.id === id)?.nombre ?? id;
}

/**
 * ¿Se le puede mandar algo a esa máquina (`undefined`: esta)? Sólo si está conectada y con el mismo build: en otra
 * versión se ve y nada más; caída o conectando, no hay a quién. Lo de acá, siempre.
 */
export const puedeMaquina = (m: Maquinas, id: string | undefined) => id === undefined || id === m.esta.id || m.otras.find((o) => o.id === id)?.estado === "conectada";
