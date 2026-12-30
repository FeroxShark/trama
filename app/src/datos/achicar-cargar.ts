// El único lugar que trae la pieza que achica un video, y recién cuando hay uno para achicar: no suma peso al arranque.
import type { Achicar } from "./achicar-video-tipos.ts";

export const achicarPorDefecto: Achicar = async (f, o) => {
  // Las pruebas de ventana ponen uno de mentira en la página (scripts/prueba-enviar-ya.mjs).
  const dePrueba = (globalThis as { tramaAchicadorDePrueba?: Achicar }).tramaAchicadorDePrueba;
  if (dePrueba) return dePrueba(f, o);
  return (await import("./achicar-video.ts")).achicarVideo(f, o);
};
