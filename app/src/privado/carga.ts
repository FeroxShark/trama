// La carga del modelo local contada en el chat: desde cuándo carga y el reloj que se muestra. Sin imports: se prueba sola.

/**
 * Desde cuándo está cargando: lo que informe el motor (`desde`, en ms) y, si no lo dice, la primera vez que se lo vio.
 * `previo` es lo devuelto la vez anterior; fuera de la carga es `null`.
 */
export function inicioDeCarga(estado: string | undefined, informado: number | undefined, previo: number | null, ahora: number): number | null {
  if (estado !== "cargando") return null;
  return informado ?? previo ?? ahora;
}

/** `m:ss` transcurridos. */
export function reloj(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
