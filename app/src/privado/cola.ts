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

/** `forzando`: con «Mandar ya» se cortó el turno a propósito, así que su final no pausa nada. */
export type EstadoCola = { items: readonly ItemCola[]; pausada: boolean; forzando: boolean };

export type PasoCola =
  | { tipo: "encolar"; texto: string; id: number }
  | { tipo: "quitar"; id: number }
  | { tipo: "sacar" }
  | { tipo: "fallo"; item: ItemCola }
  | { tipo: "mandarYa"; id: number; enCurso: boolean }
  | { tipo: "parar" }
  | { tipo: "fin"; error: boolean }
  | { tipo: "vaciar" };

export const colaVacia: EstadoCola = { items: [], pausada: false, forzando: false };

/** El próximo que sale solo; `null` si no hay o la cola está en pausa. */
export const siguienteDeCola = (e: EstadoCola): ItemCola | null => (e.pausada ? null : e.items[0] ?? null);

export function moverCola(e: EstadoCola, paso: PasoCola): EstadoCola {
  switch (paso.tipo) {
    // Una cola que ya estaba en pausa sigue así: lo viejo no sale por escribir algo nuevo.
    case "encolar":
      return { ...e, items: encolar(e.items, paso.texto, paso.id), pausada: e.items.length > 0 && e.pausada };
    case "quitar": {
      const items = quitarDeCola(e.items, paso.id);
      return { ...e, items, pausada: items.length > 0 && e.pausada };
    }
    case "sacar":
      return { items: e.items.slice(1), pausada: false, forzando: false };
    case "fallo":
      return { items: ponerPrimero(e.items, paso.item), pausada: true, forzando: false };
    case "mandarYa":
      return { items: promoverEnCola(e.items, paso.id), pausada: false, forzando: paso.enCurso };
    case "parar":
      return { ...e, pausada: e.items.length > 0, forzando: false };
    case "fin":
      if (e.forzando) return { ...e, forzando: false };
      return paso.error ? { ...e, pausada: e.items.length > 0 } : e;
    case "vaciar":
      return colaVacia;
  }
}
