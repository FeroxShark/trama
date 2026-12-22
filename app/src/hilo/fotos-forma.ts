// La forma del marco de las fotos de una pregunta (FotosPregunta.tsx). Puro: lo prueba `tests/tablero-fotos.test.ts`.
import type { Foto } from "../datos/tablero.ts";

const SIN_MEDIDA = 1.6;

/**
 * Ancho sobre alto del marco de un grupo de fotos: el mismo para todas, así las opciones se comparan parejas. Manda la más alta (ninguna se
 * recorta: se ven enteras adentro del marco); con acostadas y paradas mezcladas, cuadrado. Una sin medida cuenta como una captura común.
 */
export function formaDe(fotos: readonly Pick<Foto, "ancho" | "alto">[]): number {
  const formas = fotos.map((f) => (f.ancho > 0 && f.alto > 0 ? f.ancho / f.alto : SIN_MEDIDA));
  const menor = Math.min(...formas);
  const forma = menor < 1 && Math.max(...formas) > 1.2 ? 1 : menor;
  return Math.round(Math.min(3, Math.max(0.45, forma)) * 1000) / 1000;
}
