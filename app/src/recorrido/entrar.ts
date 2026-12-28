// Cuándo se abre solo el Recorrido: en la computadora, una vez al entrar, con algo nuevo y sin nada que estorbe (un chat abierto, una
// caja con texto, un diálogo, el dictado). En el celular, nunca. Va en el arranque.
import { fotoAdjuntos } from "../hilo/adjuntos";
import { hayGrabacion } from "../hilo/hoja-celular-logica";
import { MODO } from "../modo";
import { mirarPagina } from "../novedades/logica";
import { abrirRecorrido, estadoRecorrido } from "./control";

/** Lo que se deja para que las cajas, los diálogos y «Qué cambió» estén a la vista antes de decidir. */
const ASENTAR_MS = 1000;
let entro = false;
let escribio = false;
if (typeof addEventListener === "function") addEventListener("input", () => (escribio = true), { capture: true, once: true });

/** `mirar` se llama al vencer la espera: qué hay nuevo y si la pantalla está libre (computadora, sin chat ni panel abiertos). */
export function entrarRecorrido(mirar: () => { nuevos: string[]; libre: boolean }) {
  if (entro || MODO.captura) return;
  entro = true;
  setTimeout(() => {
    const { nuevos, libre } = mirar();
    const e = estadoRecorrido();
    if (!libre || !nuevos.length || !e.sola || e.abierto || escribio || fotoAdjuntos().length) return;
    const pagina = mirarPagina(document);
    if (pagina.borrador || pagina.encima || pagina.dictando || hayGrabacion()) return;
    abrirRecorrido(nuevos);
  }, ASENTAR_MS);
}
