// La cuenta de «se abre» (abrir-chat.ts): el renglón tocado de la lista crece hasta ser el chat, y al volver se achica hasta su renglón.
// Sólo rectángulos y cuadros de animación, sin DOM: `tests/abrir-chat.test.ts`. Nada más que `transform`, `opacity` y `clip-path`.

/** Un rectángulo de la pantalla, en px. */
export type Caja = { x: number; y: number; w: number; h: number };

const px = (n: number) => `${Math.round(n * 10) / 10}px`;

/** La caja más chica que tiene adentro a las dos (en la computadora el renglón está fuera del panel del chat). */
export function unir(a: Caja, b: Caja): Caja {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** El `clip-path` que, en un elemento puesto en `marco`, deja ver sólo `c` con esquinas de radio `r`. */
export function recorte(marco: Caja, c: Caja, r: number): string {
  const lados = [c.y - marco.y, marco.x + marco.w - (c.x + c.w), marco.y + marco.h - (c.y + c.h), c.x - marco.x];
  return `inset(${lados.map((n) => px(Math.max(0, n))).join(" ")} round ${px(r)})`;
}

/** Hasta dónde llega la superficie: el chat entero menos la caja de escribir, que no se tapa nunca. */
export function sinCaja(chat: Caja, cajaDesde: number | null): Caja {
  if (cajaDesde === null || cajaDesde <= chat.y || cajaDesde >= chat.y + chat.h) return chat;
  return { ...chat, h: cajaDesde - chat.y };
}

/** El renglón está a la vista si su medio cae adentro de la lista (sólo importa a lo alto: a lo ancho la lista puede estar corrida). */
export function aLaVista(fila: Caja, lista: Caja): boolean {
  const medio = fila.y + fila.h / 2;
  return fila.h > 0 && medio >= lista.y && medio <= lista.y + lista.h;
}

/** Cuánto se corren los vecinos del renglón en el celular: los de arriba van pegados al borde de arriba de lo que crece; los de abajo, al de abajo. */
export function empujes(fila: Caja, chat: Caja): { arriba: number; abajo: number } {
  return { arriba: Math.min(0, chat.y - fila.y), abajo: Math.max(0, chat.y + chat.h - (fila.y + fila.h)) };
}

/**
 * El `transform` de una copia que mide como `final` (puesta en 0,0 con origen arriba a la izquierda) para que se vea en `en`, con la escala
 * `escala`: a lo ancho se apoya en el borde izquierdo y a lo alto en el medio, que es como se alinean un logo o un renglón de texto.
 */
export function puesto(en: Caja, final: { w: number; h: number }, escala: number): string {
  return `translate(${px(en.x)}, ${px(en.y + en.h / 2 - (final.h * escala) / 2)}) scale(${Math.round(escala * 1000) / 1000})`;
}

/** La caja que está a `p` (0 a 1) del camino de `a` a `b`. */
export function entre(a: Caja, b: Caja, p: number): Caja {
  const v = (x: number, y: number) => x + (y - x) * p;
  return { x: v(a.x, b.x), y: v(a.y, b.y), w: v(a.w, b.w), h: v(a.h, b.h) };
}

/**
 * El `clip-path` de la lista del celular: toda ella hasta `hasta` (un alto de la pantalla) menos el agujero `c`, de esquinas `r`, por donde
 * se ve el chat. Siempre con las mismas órdenes en el mismo orden, así se interpola a la par de la superficie.
 */
export function hueco(lista: Caja, c: Caja, hasta: number, r: number): string {
  const n = (v: number) => Math.round(v * 10) / 10;
  const radio = Math.max(0, Math.min(r, c.w / 2, c.h / 2));
  const [x1, y1, x2, y2] = [c.x - lista.x, c.y - lista.y, c.x - lista.x + c.w, c.y - lista.y + c.h].map(n) as [number, number, number, number];
  const fin = n(Math.min(hasta - lista.y, lista.h));
  const fuera = `M0 0L${n(lista.w)} 0L${n(lista.w)} ${fin}L0 ${fin}Z`;
  const [i, d, t, b] = [n(x1 + radio), n(x2 - radio), n(y1 + radio), n(y2 - radio)];
  const dentro = `M${i} ${y1}L${d} ${y1}Q${x2} ${y1} ${x2} ${t}L${x2} ${b}Q${x2} ${y2} ${d} ${y2}L${i} ${y2}Q${x1} ${y2} ${x1} ${b}L${x1} ${t}Q${x1} ${y1} ${i} ${y1}Z`;
  return `path(evenodd, "${fuera}${dentro}")`;
}

/** Cuánto del camino de vuelta se ve por el agujero: cerca del final se cierra, así lo que queda bajo la superficie es el renglón. */
const CIERRA = 0.97;

/**
 * Los cuadros del agujero de la lista, a la par de la superficie (mismos tiempos): se abre del renglón al chat o, a la vuelta, se achica
 * hasta casi el renglón y se cierra.
 */
export function agujeros(lista: Caja, fila: Caja, chat: Caja, radios: { fila: number; chat: number }, hasta: number, ida: boolean): Keyframe[] {
  if (ida) return [{ clipPath: hueco(lista, fila, hasta, radios.fila) }, { clipPath: hueco(lista, chat, hasta, radios.chat) }];
  const casi = { clipPath: hueco(lista, entre(chat, fila, CIERRA), hasta, radios.chat + (radios.fila - radios.chat) * CIERRA) };
  const cerrado = { clipPath: hueco(lista, { ...fila, w: 0, h: 0 }, hasta, 0) };
  return [{ clipPath: hueco(lista, chat, hasta, radios.chat) }, { ...casi, offset: CIERRA }, { ...cerrado, offset: CIERRA + 0.001 }, cerrado];
}

export type Cuadros = {
  /** La superficie que crece: su forma y lo que se ve de toda ella. */
  forma: Keyframe[];
  vidrio: Keyframe[];
  /** Sus capas: el color del chat, el del renglón encima y la franja de la cabecera, que va pegada a su borde de arriba. */
  fondo: Keyframe[];
  color: Keyframe[];
  franja: Keyframe[];
  /** Sólo en el celular: lo que tiene adentro la lista, que se apaga mientras el renglón crece. */
  piezas: Keyframe[];
};

/**
 * Los cuadros de ida (del renglón `fila` al chat `chat`) o de vuelta. La superficie sale con la cara del renglón y enseguida deja ver el
 * chat, menos la franja de la cabecera, donde viajan el logo y el título; a la vuelta lo tapa, se achica y se funde arriba del renglón.
 */
export function cuadros(marco: Caja, fila: Caja, chat: Caja, radios: { fila: number; chat: number }, ida: boolean): Cuadros {
  const enFila = { clipPath: recorte(marco, fila, radios.fila) };
  const enChat = { clipPath: recorte(marco, chat, radios.chat) };
  if (ida)
    return {
      forma: [enFila, enChat],
      vidrio: [{ opacity: 1 }, { opacity: 1 }],
      fondo: [{ opacity: 1 }, { opacity: 1, offset: 0.15 }, { opacity: 0, offset: 0.75 }, { opacity: 0 }],
      color: [{ opacity: 1 }, { opacity: 0, offset: 0.45 }, { opacity: 0 }],
      franja: [{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }],
      piezas: [{ opacity: 1 }, { opacity: 0.3, offset: 0.6 }, { opacity: 0.3 }],
    };
  return {
    forma: [enChat, enFila],
    vidrio: [{ opacity: 1 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }],
    fondo: [{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 1 }],
    color: [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1, offset: 0.75 }, { opacity: 1 }],
    franja: [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1 }],
    piezas: [{ opacity: 0.3 }, { opacity: 0.3, offset: 0.2 }, { opacity: 1 }],
  };
}
