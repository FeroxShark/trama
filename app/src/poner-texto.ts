/**
 * Cambia el texto en el nodo que ya está. `textContent =` saca el nodo y pone otro, y con las reglas `:has(…) > *` de la interfaz cada nodo
 * que entra recalcula el estilo de la ventana entera: ~10 ms por tic, contra 0,1 así (#2440, scripts/medir-cpu-turno.mjs).
 */
export function ponerTexto(el: Pick<HTMLElement, "textContent" | "firstChild" | "lastChild">, texto: string) {
  const n = el.firstChild;
  if (texto && n && n === el.lastChild && n.nodeType === 3) n.nodeValue = texto;
  else el.textContent = texto;
}
