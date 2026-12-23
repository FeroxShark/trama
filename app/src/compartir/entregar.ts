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
  const fallados = new Set<File>();
  await subidas.subir(clave, archivos, {
    preparar: (f) =>
      prepararAdjunto(f, (n, d) => fuente.liderArchivo(n, d, maquina)).then(
        (x) => (fallados.delete(f), x),
        (e) => {
          fallados.add(f);
          throw e;
        },
      ),
    entregar: (listos) => {
      if (agregarAdjuntos(clave, listos)) llenarBorrador(clave, leerBorrador(clave).texto, t("adjunto.muchas", { n: IMAGENES_MAX }));
    },
    explicar: explicarAdjunto,
  });
  // Lo que no entró queda guardado (con su plazo); lo demás, ya está en la caja.
  const quedan = c.archivos.filter((_, i) => fallados.has(archivos[i]));
  await soltar(c, quedan.length ? { ...c, titulo: "", texto: "", url: "", rechazados: [], archivos: quedan } : undefined);
}
