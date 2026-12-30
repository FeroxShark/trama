// Seguir el fondo de un scroll mientras llega contenido (el chat entero y la
// lista de pasos de un trabajo abierto): pegado al fondo, cada cosa nueva lo
// deja al fondo; si el usuario sube a mano, se suelta; cuando vuelve al final, se
// pega de nuevo. Sin polling: lo llama quien sabe que llegó algo (un
// ResizeObserver, un layout effect) y el evento `scroll`.
// Puro sobre lo que mide un elemento: lo prueba `tests/seguir.test.ts`.

/** Lo que se mira de un elemento con scroll. */
export type Zona = { scrollTop: number; readonly scrollHeight: number; readonly clientHeight: number };

/**
 * `top`: dónde quedó el scroll la última vez que se miró (lo que baje de ahí, lo subió el usuario).
 * `alto`: cuánto medía el contenido esa vez (para saber si estaba al final antes de que creciera).
 * `gesto`: cuándo hizo la persona algo que puede mover el scroll (rueda, dedo, teclas; `performance.now()`), `Infinity` mientras lo hace; sin
 * definir, no se sabe (sólo lo mira el chat: useSeguir.ts).
 * `agarrado`: el usuario tiene la barra de desplazamiento apretada (rueda-chat.ts): no se le mueve nada.
 */
export type Seguidor = { pegado: boolean; top: number; alto: number; agarrado?: boolean; gesto?: number; vista?: number; leyendo?: boolean; piso?: Piso; sostenido?: boolean; anclaje?: (pegado: boolean) => void };

/**
 * Lo de adentro, para dejarle un piso: `poner` le da `px` más de alto que ahora y `sacar` lo devuelve a su medida. Sólo lo tiene el
 * chat. `vista`: cuánto se veía la última vez. `leyendo`: la última vez que la persona movió el scroll lo dejó lejos del final (queda así
 * aunque después el final se le acerque solo). `sostenido`: el piso está puesto.
 */
export type Piso = { poner(px: number): void; sacar(): void };

/** A menos de esto del final cuenta como "al final" (px: medio renglón). */
export const UMBRAL = 8;

export const seguidor = (): Seguidor => ({ pegado: true, top: 0, alto: 0 });

export const lejos = (z: Zona) => z.scrollHeight - z.scrollTop - z.clientHeight;

/** Escondida (un panel encima, `display: none`) no mide nada: de ahí no se saca si el usuario subió o volvió. */
const escondida = (z: Zona) => !z.clientHeight;

/**
 * ¿Lo cargado no llena la zona? Ahí no hay scroll que pida la página anterior: se pide sola. Escondida (un panel encima) mide
 * 0 × 0 y no dice nada: pidiendo igual, el chat tapado se cargaba entero, una página atrás de otra, con cada mensaje que entraba.
 */
export const noLlena = (z: Zona, margen: number) => !escondida(z) && z.scrollHeight <= z.clientHeight + margen;

/** Lo mismo para lo guardado: falta llegar a donde se había dejado, y la zona está a la vista para ponerlo ahí. */
export const aLaVista = (z: Zona) => !escondida(z);

/**
 * Pegado al fondo, el anclaje de scroll del navegador va apagado: si algo se achica arriba y abajo crece lo mismo (termina un turno y
 * llega la hora), lo de adentro no cambia de alto pero el navegador subiría el chat, y eso se leería como que la persona subió.
 */
function marcar(s: Seguidor) {
  s.anclaje?.(s.pegado);
}

function medir(z: Zona, s: Seguidor) {
  s.top = z.scrollTop;
  s.alto = z.scrollHeight;
  s.vista = z.clientHeight;
}

/** El scroll está donde se lo dejó: lo que haya cambiado no lo movió. */
const quieto = (z: Zona, s: Seguidor) => Math.abs(z.scrollTop - s.top) <= 0.5;

function soltar(s: Seguidor) {
  if (!s.sostenido) return;
  s.sostenido = false;
  s.piso?.sacar();
}

/**
 * Suelto y el navegador lo subió solo: quedó más arriba de donde estaba y, además, abajo se achicó algo, la zona creció o está justo en el
 * final. No fue la persona (termina un turno: se va la escena, se relee la conversación). Se vuelve adonde estaba antes de pintar, dejándole
 * un piso a lo de adentro si ya no llega hasta ahí. `true`: no hay que darlo por vuelto al final.
 */
function sostener(z: Zona, s: Seguidor): boolean {
  // Sólo a quien está leyendo lejos del final: con el final a la vista es como siempre (lo acomoda `anclarFondo`).
  if (!s.piso || !s.leyendo || s.pegado || s.agarrado) return false;
  const falta = s.top - z.scrollTop;
  const vista = s.vista ?? z.clientHeight;
  // Medio píxel: una animación que agranda la zona lo empuja de a uno o dos por cuadro.
  if (falta <= 0.5 || !(z.clientHeight > vista || z.scrollHeight < s.alto || lejos(z) <= 1)) return false;
  // Falta más de una pantalla: ya es otra cosa.
  if (falta > z.clientHeight) return false;
  // Un poco más de lo justo: parado en el final, el `scroll` siguiente lo daría por vuelto.
  const hueco = s.top + z.clientHeight + UMBRAL + 2 - z.scrollHeight;
  if (hueco > 0) {
    s.piso.poner(hueco);
    s.sostenido = true;
  }
  z.scrollTop = s.top;
  // Lo de ahora es la nueva referencia: si no, `seguir` lo tomaría por vuelto al final.
  medir(z, s);
  return true;
}

/** A quien lee y el final se le arrimó solo, le queda un poco de margen para bajar: sin qué mover no hay `scroll` que diga que volvió. */
function margen(z: Zona, s: Seguidor) {
  if (!s.piso || !s.leyendo || s.pegado || s.agarrado || !quieto(z, s) || lejos(z) >= UMBRAL) return;
  s.piso.poner(UMBRAL + 2 - lejos(z));
  s.sostenido = true;
}

/** Cuánto después de un gesto lo que se mueve todavía puede ser de la persona (ms). */
const GESTO_MS = 1000;

/**
 * Venía pegado y quedó más arriba sin que fuera la persona: algo se achicó (o la zona creció), el navegador recortó el scroll y, en el mismo
 * cuadro, algo volvió a crecer: queda a unos píxeles del final. El alto de antes y el de ahora no alcanzan para saberlo (puede terminar
 * midiendo más que antes): también lo es si algo cambió de medida y nadie tocó la rueda, la pantalla ni el teclado. Más de media pantalla ya es un salto a propósito.
 */
function recortado(z: Zona, s: Seguidor): boolean {
  if (!s.pegado || s.agarrado) return false;
  const vista = s.vista ?? z.clientHeight;
  if (s.top - z.scrollTop >= vista / 2) return false;
  if (z.scrollHeight < s.alto || z.clientHeight > vista) return true;
  // Sin nada que haya cambiado de medida, el scroll lo movió alguien (un lector de pantalla, la búsqueda): eso suelta.
  if (z.scrollHeight === s.alto && z.clientHeight === vista) return false;
  return s.gesto !== undefined && performance.now() - s.gesto > GESTO_MS;
}

/** Al fondo sí o sí (mandó un mensaje, abrió la vista) y, desde ahí, siguiendo. */
export function bajar(z: Zona, s: Seguidor) {
  soltar(s);
  z.scrollTop = z.scrollHeight;
  medir(z, s);
  s.pegado = true;
  s.leyendo = false;
  marcar(s);
}

/**
 * Llegó contenido: al fondo si venía pegado. Si el scroll está más arriba de
 * donde se lo dejó, el usuario subió y el evento `scroll` todavía no llegó: se suelta.
 * Y al revés: suelto, pero parado en el final de lo que había antes de que
 * creciera, es que volvió al fondo y el `scroll` tampoco llegó: se pega.
 * Escondida y suelto, queda como estaba (pegado, al volver a verse va al fondo).
 */
export function seguir(z: Zona, s: Seguidor) {
  if (s.agarrado) {
    s.alto = z.scrollHeight;
    return;
  }
  if (!s.pegado) {
    if (escondida(z) || sostener(z, s)) return;
    // Si leía lejos y el scroll no bajó, el final se le acercó solo: no es haber vuelto.
    const volvio = !(s.leyendo && z.scrollTop <= s.top + 0.5) && z.scrollHeight > s.alto && s.alto - z.scrollTop - z.clientHeight < UMBRAL;
    if (volvio) return bajar(z, s);
    margen(z, s);
    s.alto = z.scrollHeight;
    s.vista = z.clientHeight;
    return;
  }
  if (z.scrollTop + 1 < s.top && lejos(z) >= UMBRAL && !recortado(z, s)) {
    s.pegado = false;
    s.top = z.scrollTop;
    s.alto = z.scrollHeight;
    marcar(s);
    return;
  }
  bajar(z, s);
}

/**
 * El evento `scroll`. Sólo subir suelta: que el contenido crezca abajo aleja el
 * final sin mover el scroll, y eso no es el usuario yéndose.
 */
export function alScroll(z: Zona, s: Seguidor) {
  if (escondida(z) || sostener(z, s)) return;
  if (z.scrollTop + 1 < s.top && recortado(z, s)) return bajar(z, s);
  if (!quieto(z, s)) s.leyendo = lejos(z) >= UMBRAL_ANCLA;
  if (lejos(z) < UMBRAL && !(s.leyendo && quieto(z, s))) {
    s.pegado = true;
    s.leyendo = false;
    soltar(s);
  } else if (z.scrollTop + 1 < s.top) s.pegado = false;
  // Suelto y sin llegar al final de ahora, pero sí al de antes de que creciera: volvió al fondo.
  else if (!s.pegado && z.scrollTop > s.top && s.alto - z.scrollTop - z.clientHeight < UMBRAL) s.pegado = true;
  medir(z, s);
  marcar(s);
}

/** Se movió el scroll a propósito (al anteponer una página): no es el usuario subiendo. */
export function anotar(z: Zona, s: Seguidor) {
  if (escondida(z)) return;
  medir(z, s);
  s.pegado = lejos(z) < UMBRAL;
  s.leyendo = lejos(z) >= UMBRAL_ANCLA;
  if (s.pegado) soltar(s);
  marcar(s);
}

/** A menos de esto del final (px: un par de renglones) el último mensaje todavía se estaba viendo: no se lo tapa al achicarse la zona. */
export const UMBRAL_ANCLA = 48;

/**
 * La zona cambió de alto (la tarjeta de actividad se desplegó o se plegó, la caja creció). `altoAntes`: lo que medía su `clientHeight`.
 * Pegado, sigue pegado. Suelto pero con el final a la vista, el final se queda donde estaba: el último mensaje no queda tapado por lo
 * de abajo (se corre lo que haga falta, o vuelve al plegarse). Suelto y leyendo más arriba, no se mueve nada.
 */
export function anclarFondo(z: Zona, s: Seguidor, altoAntes: number) {
  if (escondida(z)) return;
  if (s.pegado) return bajar(z, s);
  // A quien lee lejos no se le mueve nada, aunque la zona crezca de a poco hasta acercarle el final.
  if (sostener(z, s)) return;
  if (s.leyendo) return margen(z, s);
  const lejosAntes = z.scrollHeight - z.scrollTop - altoAntes;
  if (!altoAntes || lejosAntes >= UMBRAL_ANCLA) return;
  z.scrollTop += altoAntes - z.clientHeight;
  anotar(z, s);
}
