// El único lugar que trae la pieza que achica un video, y recién cuando hay uno para achicar: no suma peso al arranque.
import { errorVideo, type Achicar } from "./achicar-video-tipos.ts";

export const achicarPorDefecto: Achicar = async (f, o) => {
  // Las pruebas de ventana ponen uno de mentira en la página (scripts/prueba-enviar-ya.mjs).
  const dePrueba = (globalThis as { tramaAchicadorDePrueba?: Achicar }).tramaAchicadorDePrueba;
  if (dePrueba) return dePrueba(f, o);
  // PENDIENTE de la pieza: al integrarla, la línea de abajo pasa a ser `return (await import("./achicar-video.ts")).achicarVideo(f, o);`
  throw errorVideo("sin-soporte");
};
