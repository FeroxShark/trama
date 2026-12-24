// Pone lo compartido en la caja de un chat: el texto en el borrador y los archivos por el mismo camino que los del clip
// (se achican, se guardan y quedan en la tira). No manda nada.
import { fuente } from "../datos/fuente";
import { IMAGENES_MAX } from "../../electron/imagenes";
import { explicarAdjunto, subidas } from "../hilo/Adjuntar";
import { agregarAdjuntos, prepararAdjunto } from "../hilo/adjuntos";
import { leerBorrador, llenarBorrador } from "../hilo/borradores";
import { t } from "../i18n";
import { soltar } from "./almacen";
import { textoCompartido, unirTexto, type Compartido } from "./logica";

export async function entregar(c: Compartido, clave: string, maquina?: string): Promise<void> {
  const texto = textoCompartido(c);
  if (texto) llenarBorrador(clave, unirTexto(leerBorrador(clave).texto, texto));
  const archivos = c.archivos.map((a) => new File([a.datos], a.nombre, { type: a.tipo }));
  // Elegido el chat, lo guardado se borra ya: lo que no suba queda como ficha en la caja, con su «reintentar», y la hoja no vuelve.
  await soltar(c).catch(() => {});
  await subidas.subir(clave, archivos, {
    preparar: (f) => prepararAdjunto(f, (n, d) => fuente.liderArchivo(n, d, maquina)),
    entregar: (listos) => {
      if (agregarAdjuntos(clave, listos)) llenarBorrador(clave, leerBorrador(clave).texto, t("adjunto.muchas", { n: IMAGENES_MAX }));
    },
    explicar: explicarAdjunto,
  });
}
