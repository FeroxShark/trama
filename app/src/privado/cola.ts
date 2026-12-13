// Cola de mensajes en memoria para Privado: nunca se escribe fuera de la bóveda. Puro.

export type ItemCola = { id: number; texto: string };

/** Agrega un mensaje al final de la cola si tiene contenido útil. */
export function encolar(lista: readonly ItemCola[], texto: string, id: number): ItemCola[] {
  if (!texto.trim()) return [...lista];
  return [...lista, { id, texto }];
}

/** Quita un mensaje de la cola por su id. */
export function quitarDeCola(lista: readonly ItemCola[], id: number): ItemCola[] {
  return lista.filter((item) => item.id !== id);
}

/** Extrae el primer mensaje pendiente para enviarlo, junto con el resto de la cola. */
export function sacarPrimero(lista: readonly ItemCola[]): { item: ItemCola; resto: ItemCola[] } | null {
  if (!lista.length) return null;
  const [item, ...resto] = lista;
  return { item, resto };
}

/** Mueve el mensaje elegido al primer lugar para mandarlo apenas se libere el turno. */
export function promoverEnCola(lista: readonly ItemCola[], id: number): ItemCola[] {
  const indice = lista.findIndex((item) => item.id === id);
  if (indice <= 0) return [...lista];
  return [lista[indice], ...lista.slice(0, indice), ...lista.slice(indice + 1)];
}

/** Reincorpora al frente un mensaje que falló al enviarse, sin duplicarlo. */
export function ponerPrimero(lista: readonly ItemCola[], item: ItemCola): ItemCola[] {
  return [item, ...lista.filter((x) => x.id !== item.id)];
}
