// «Seguir en un chat limpio»: lo escrito sin mandar (texto y adjuntos) pasa de la caja del chat viejo a la del nuevo. Lo prueba tests/chat-limpio-punta.test.ts.
import { agregarAdjuntos, leerAdjuntos, vaciarAdjuntos } from "./adjuntos";
import { leerBorrador, ponerBorrador } from "./borradores";

export function pasarBorrador(de: string, a: string): void {
  const { texto } = leerBorrador(de);
  if (texto) ponerBorrador(a, { texto });
  agregarAdjuntos(a, leerAdjuntos(de));
  ponerBorrador(de, { texto: "" });
  vaciarAdjuntos(de);
}
