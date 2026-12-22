// De dónde saca el panel «Misión» la bitácora de un líder: el main (`sesion:leer`) o, en bench y capturas, una de muestra.
import { sesionEstado } from "./fixtures-estado";
import { MODO } from "../modo";
import { sesionReal } from "./fixtures-real";
import { main, mensaje } from "../puente";
import type { SesionLider } from "../../electron/sesion-lider-texto";

export type { SesionLider };
/** Sin bitácora (acá y no en electron/: aquel módulo arrastra el `pa` de Node, que la ventana no puede cargar). */
export const SESION_VACIA: SesionLider = { objetivo: "", objetivoEn: null, pendientes: [], integrado: [], hecho: [] };

/** La de muestra de las capturas: un objetivo, pendientes abiertos y cerrados, lo integrado y lo publicado. */
export function sesionFalsa(ahora: number): SesionLider {
  const hace = (min: number) => ahora - min * 60;
  const p = (n: number, hecho: boolean, texto: string, tablero: number | null = null) => ({ n, hecho, texto, tablero, cerrado: hecho ? hace(30 + n) : null });
  return {
    // Anotado hace 7 h y con actividad después: se ve atenuado.
    objetivo: "Cerrar la exportación de mapas, elegir el panel nuevo y dejar lista la versión para Linux y Windows con la guía",
    objetivoEn: hace(7 * 60),
    pendientes: [p(1, true, "Leer el formato viejo"), p(2, true, "Exportar a CSV"), p(3, true, "Avisar al terminar"), p(4, true, "Tests de la importación"), p(5, true, "Nombre del archivo"), p(6, false, "Elegir dónde se guardan los mapas", 9001), p(7, false, "Documentar el formato"), p(8, false, "Sacar la versión")],
    integrado: [{ id: "20261001-162208-31045", proyecto: "atlas", titulo: "Exportar: bajar el archivo sin bloquear", cuando: hace(2) }],
    hecho: [
      { texto: "Publicada 0.3.62, Linux y Windows", cuando: hace(18) },
      { texto: "Guía de importación escrita", cuando: hace(55) },
      { texto: "Formato viejo documentado", cuando: hace(90) },
      { texto: "Elegido el nombre del archivo", cuando: hace(140) },
      { texto: "Rama de exportación creada", cuando: hace(200) },
    ],
  };
}

export async function leerSesion(id: string): Promise<SesionLider> {
  // Captura `mision` con `HILOS_VARIANTE=vacio`: un chat sin bitácora, para ver que el panel no deja huecos.
  if (MODO.captura === "mision" && MODO.variante === "vacio") return SESION_VACIA;
  if (MODO.captura === "lider-estado") return sesionEstado(Math.floor(Date.now() / 1000), MODO.variante);
  if (MODO.real) return sesionReal(Math.floor(Date.now() / 1000));
  if (MODO.fixtures || !main) return sesionFalsa(Math.floor(Date.now() / 1000));
  return (await main.paneles.sesionLider(id).catch((e) => {
    throw new Error(mensaje(e));
  })) as SesionLider;
}
