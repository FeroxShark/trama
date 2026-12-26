// Pone lo compartido en la caja de un chat: el texto en el borrador y los archivos por el mismo camino que los del clip
// (se achican, se guardan y quedan en la tira). No manda nada.
import { subidas, tareaDeCaja } from "../hilo/subidas";
import { leerBorrador, llenarBorrador } from "../hilo/borradores";
import { enEntrega, soltar } from "./almacen";
import { textoCompartido, unirTexto, type Compartido } from "./logica";

export async function entregar(c: Compartido, clave: string, maquina?: string): Promise<void> {
  const texto = textoCompartido(c);
  if (texto) llenarBorrador(clave, unirTexto(leerBorrador(clave).texto, texto));
  const archivos = c.archivos.map((a) => new File([a.datos], a.nombre, { type: a.tipo }));
  // La copia compartida se borra recién cuando cada archivo subió o tiene la suya (la que ofrece «Reintentar» tras una recarga).
  enEntrega.add(c.id);
  const borrar = () => void soltar(c).catch(() => {});
  if (!archivos.length) return borrar();
  await subidas.subir(clave, archivos, tareaDeCaja(clave, maquina), { copia: { maquina }, alAsegurar: borrar });
}
