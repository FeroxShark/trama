// Al abrir el panel en el celular, la lista tiene que aparecer ya ubicada en el chat abierto. Esta parte es pura (la prueba
// `tests/ver-abierto.test.ts`): de dónde están la caja de la lista y el chat, y cuánto lleva desplazada, sale el desplazamiento nuevo.

/** Un tramo vertical en la pantalla (lo que da `getBoundingClientRect`). */
export type Tramo = { top: number; bottom: number };

/**
 * El desplazamiento (`scrollTop`) que deja el chat abierto al medio de la caja, o `null` si ya se ve entero (o no hay a quién
 * ubicar: sin chat abierto o con la caja sin alto, que es una lista escondida con `display: none`). Un chat más alto que la caja
 * queda con su borde de arriba pegado al de la caja. `max` es lo máximo que se puede desplazar (el navegador lo recorta igual).
 */
export function scrollParaVer(caja: Tramo, chat: Tramo | null, scroll: number, max = Infinity): number | null {
  if (!chat) return null;
  const alto = caja.bottom - caja.top;
  if (alto <= 0) return null;
  if (chat.top >= caja.top && chat.bottom <= caja.bottom) return null;
  const altoChat = chat.bottom - chat.top;
  const sobra = Math.max(0, (alto - altoChat) / 2);
  const nuevo = Math.min(max, Math.max(0, Math.round(scroll + (chat.top - caja.top) - sobra)));
  return nuevo === Math.round(scroll) ? null : nuevo;
}

/** Deja la lista ya desplazada hasta el chat abierto, sin animar. Devuelve si la movió. */
export function ubicarAbierto(caja: HTMLElement | null): boolean {
  const marcado = caja?.querySelector<HTMLElement>(':is(.cal-abrir, .cal-wbtn, .lp-abrir, .fila, .lc-abrir)[aria-current="true"]');
  if (!caja || !marcado) return false;
  const tarjeta = marcado.closest<HTMLElement>(".cal-isla, .lp-fila") ?? marcado;
  const nuevo = scrollParaVer(caja.getBoundingClientRect(), tarjeta.getBoundingClientRect(), caja.scrollTop, caja.scrollHeight - caja.clientHeight);
  if (nuevo === null) return false;
  caja.scrollTop = nuevo;
  return true;
}
