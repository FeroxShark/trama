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

const forma = (f: Pick<Foto, "ancho" | "alto">) => (f.ancho > 0 && f.alto > 0 ? f.ancho / f.alto : SIN_MEDIDA);

/** La proporción de UNA foto de opción: su marco la copia, así se ve entera y sin franjas. Los topes sólo frenan una tira imposible. */
export const formaPropia = (f: Pick<Foto, "ancho" | "alto">): number => Math.round(Math.min(3.2, Math.max(0.3, forma(f))) * 1000) / 1000;

/** Parada: claramente más alta que ancha (una captura de celular). Cuadrada o casi cuenta como acostada. */
export const esParada = (f: Pick<Foto, "ancho" | "alto">): boolean => forma(f) < 0.9;

/** Más alta que 1:2 (una lámina larga): su miniatura la muestra desde arriba, recortada, y entera se ve al tocarla. */
export const esAlta = (f: Pick<Foto, "ancho" | "alto">): boolean => forma(f) < 0.5;

/** Con foto en algunas opciones y en otras no, van en renglones: en tarjetas, las que no tienen quedaban como cajas vacías. */
export const sonAlgunas = (opciones: readonly { foto?: unknown }[]): boolean => {
  const con = opciones.filter((o) => o.foto).length;
  return con > 0 && con < opciones.length;
};

/** Cómo se acomoda un grupo: todas paradas van lado a lado, todas acostadas una abajo de la otra, y mezcladas, cada una con su forma. */
export function acomodoDe(fotos: readonly Pick<Foto, "ancho" | "alto">[]): "paradas" | "acostadas" | "mezcla" {
  const paradas = fotos.filter(esParada).length;
  return paradas === 0 ? "acostadas" : paradas === fotos.length ? "paradas" : "mezcla";
}
