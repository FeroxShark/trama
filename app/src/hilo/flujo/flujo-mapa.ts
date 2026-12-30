// Dónde va cada cosa en el mapa: el líder, los ayudantes en columna y las flechas, todo a tamaño real (la letra no se achica: si no
// entra, se desliza). Sin React ni DOM: lo prueba `tests/flujo-logica.test.ts`. Las medidas son px con la letra en 16; `u` las lleva
// al tamaño de letra elegido.
import type { AristaFlujo, EstadoNodo, NodoFlujo } from "./flujo-logica";

export type Caja = { x: number; y: number; w: number; h: number };
/** `recta`: uno arriba del otro. `peine`: el líder a la izquierda. `baja`: el líder arriba y los ayudantes debajo, para poco ancho.
 *  `columnas`: el líder a la izquierda y los ayudantes en varias columnas, para el mapa arriba del chat o flotando. */
export type FormaMapa = "recta" | "peine" | "baja" | "columnas";
/** El camino de una flecha: horizontal de `x0` a `xt` en `y0`, vertical hasta `y1` y horizontal hasta `x1`.
 *  Con `carril` (de la segunda columna en más) antes corre por el hueco de arriba de su fila hasta la calle de su columna. */
export type Camino = { x0: number; y0: number; xt: number; y1: number; x1: number; carril?: { y: number; xt: number } };
export type FlechaMapa = { id: string; de: string; a: string; tipo: EstadoNodo; inversa: boolean; camino: Camino };
export type Mapa = {
  forma: FormaMapa;
  w: number;
  h: number;
  cajas: ReadonlyMap<string, Caja>;
  flechas: FlechaMapa[];
  conPasos: boolean;
  /** Cuando se pasó `caja`: el alto elegido para las cajitas (px con la letra en 16; `0` si no entraron). */
  altoCaja?: number;
};

export const M = {
  carta: 248,
  cartaMin: 176,
  lider: 150,
  altoLider: 152,
  altoLiderBajo: 84,
  alto: 66,
  /** Lo que suma cada paso ya hecho, y el aire de la lista. */
  paso: 20,
  airePasos: 8,
  altoListo: 38,
  /** En el celular también se toca: no baja de 44 px. */
  altoListoCelular: 46,
  margen: 14,
  tronco: 20,
  calle: 42,
  sangria: 30,
  /** El menor ancho con el que la forma `baja` se lee. */
  minimo: 284,
  /** En columnas: el hueco entre filas (por ahí pasan las flechas) y lo que se guarda al pie para los controles. */
  fila: 13,
  pie: 52,
  /** Lo menos que puede medir una cajita en vivo y cuánto baja en cada prueba (px con la letra en 16). */
  cajaMin: 44,
  cajaPaso: 16,
} as const;

/** Hasta cuántos ayudantes entran los pasos ya hechos en la tarjeta. */
export const TOPE_CON_PASOS = 3;

/** El ancho justo del mapa puesto al costado: ni un hueco de más. */
export const anchoJusto = (ayudantes: number, u = 1): number => Math.ceil((ayudantes <= 1 ? M.minimo : M.margen * 2 + M.lider + M.calle + M.carta) * u);

/** Los ayudantes en orden de árbol: cada uno con los que siguen de él debajo, con su nivel (1 = cuelga del líder o va suelto). */
export function enArbol(nodos: readonly NodoFlujo[], aristas: readonly AristaFlujo[]): { nodo: NodoFlujo; nivel: number; padre: string | null }[] {
  const lider = nodos[0];
  if (!lider) return [];
  const porId = new Map(nodos.map((n) => [n.id, n]));
  const hijos = new Map<string, string[]>();
  const conPadre = new Set<string>();
  for (const a of aristas) {
    if (!porId.has(a.de) || !porId.has(a.a) || conPadre.has(a.a)) continue;
    conPadre.add(a.a);
    hijos.set(a.de, [...(hijos.get(a.de) ?? []), a.a]);
  }
  const salida: { nodo: NodoFlujo; nivel: number; padre: string | null }[] = [];
  const vistos = new Set([lider.id]);
  const bajar = (id: string, nivel: number, padre: string | null) => {
    if (vistos.has(id)) return;
    vistos.add(id);
    salida.push({ nodo: porId.get(id)!, nivel, padre });
    for (const h of hijos.get(id) ?? []) bajar(h, nivel + 1, id);
  };
  for (const h of hijos.get(lider.id) ?? []) bajar(h, 1, lider.id);
  // Los sueltos (sin líder en este chat) van al final, y uno que quedó en una vuelta entera no se pierde.
  for (const n of nodos) bajar(n.id, 1, null);
  return salida;
}

const altoCarta = (n: NodoFlujo, pasos: number, con: boolean, celular = false, caja = 0): number => {
  if (n.estado === "ok") return celular ? M.altoListoCelular : M.altoListo;
  const base = con && pasos ? M.alto + M.airePasos + Math.min(3, pasos) * M.paso : M.alto;
  return base + (n.estado === "run" && caja > 0 ? caja : 0);
};

/** El mayor alto de cajita pedido entre los workers que están trabajando (0 si ninguno). */
function cajaPedida(lista: readonly { nodo: NodoFlujo }[], caja?: ReadonlyMap<string, number>): number {
  if (!caja?.size) return 0;
  let max = 0;
  for (const x of lista) {
    if (x.nodo.estado !== "run") continue;
    const h = caja.get(x.nodo.id) ?? 0;
    if (h > max) max = h;
  }
  return max;
}

/** Los altos de cajita que se prueban, del pedido hacia abajo hasta `M.cajaMin`, y por último `0` (sin cajas). */
function intentosDeCaja(pedida: number): number[] {
  if (pedida <= 0) return [0];
  if (pedida <= M.cajaMin) return [pedida, 0];
  const out: number[] = [];
  for (let h = pedida; h > M.cajaMin; h -= M.cajaPaso) out.push(h);
  out.push(M.cajaMin, 0);
  return out;
}

const cajaDe = (id: string, tope: number, caja?: ReadonlyMap<string, number>): number => {
  if (tope <= 0 || !caja) return 0;
  const h = caja.get(id) ?? 0;
  return h > 0 ? Math.min(h, tope) : 0;
};

/** Dónde entra o sale una flecha en el alto de una tarjeta. */
const alturaPuerto = (c: Caja, u: number) => c.y + Math.min(c.h / 2, (M.alto / 2) * u);

export type MedidasMapa = {
  /** El lugar que hay, en px: decide la forma y si entran los pasos. */
  ancho: number;
  alto: number;
  u?: number;
  /** Cuántos pasos hechos se saben de cada uno. */
  pasos?: ReadonlyMap<string, number>;
  /** En el celular: siempre de arriba hacia abajo, con las tarjetas de lado a lado. */
  celular?: boolean;
  /** Alto pedido de la cajita en vivo por id de worker que trabaja (px con la letra en 16). Sin ella, el mapa queda idéntico. */
  caja?: ReadonlyMap<string, number>;
};

/** `baja`: lo menos alto que se pueda (arriba del chat). `junta`: lo menos ancho que entre (flotando).
 *  `pie`: lo que se guarda debajo del líder para los controles (px con la letra en 16, a tamaño real). */
export type EnColumnas = { modo: "baja" | "junta"; pie?: number };

/** El líder a la izquierda y los ayudantes por filas, en las columnas que hagan falta. Cada uno con los que cuelgan de él va en un solo bloque. */
export function ubicarEnColumnas(nodos: readonly NodoFlujo[], aristas: readonly AristaFlujo[], m: MedidasMapa, c: EnColumnas): Mapa {
  const u = m.u ?? 1;
  const cajas = new Map<string, Caja>();
  const lider = nodos[0];
  const pidioCaja = m.caja !== undefined;
  if (!lider) return { forma: "columnas", w: 0, h: 0, cajas, flechas: [], conPasos: false, ...(pidioCaja ? { altoCaja: 0 } : {}) };
  const lista = enArbol(nodos, aristas);
  const bloques: (typeof lista)[] = [];
  for (const x of lista) {
    if (x.nivel === 1 || !bloques.length) bloques.push([x]);
    else bloques.at(-1)!.push(x);
  }
  const n = bloques.length;
  const margen = M.margen * u;
  const calle = M.calle * u;
  const sep = M.fila * u;
  const sangria = (Math.max(1, ...lista.map((x) => x.nivel)) - 1) * M.sangria * u;
  const x0 = margen + M.lider * u + calle;
  const libre = m.ancho + 1 - x0 - margen + calle;
  const pie = c.pie ? c.pie * u : margen;
  const medir = (columnas: number, con: boolean, topeCaja = 0) => {
    const altos = bloques.map((b) => b.map((x) => altoCarta(x.nodo, m.pasos?.get(x.nodo.id) ?? 0, con, false, cajaDe(x.nodo.id, topeCaja, m.caja)) * u));
    const altoBloque = altos.map((hs) => hs.reduce((s, h) => s + h, 0) + sep * (hs.length - 1));
    const filas: number[] = [];
    altoBloque.forEach((h, i) => (filas[Math.floor(i / columnas)] = Math.max(filas[Math.floor(i / columnas)] ?? 0, h)));
    const total = filas.reduce((s, h) => s + h, 0) + sep * Math.max(0, filas.length - 1);
    return { columnas, altos, filas, total, h: Math.max(total + margen * 2, margen + M.altoLider * u + pie) };
  };
  const topeCon = (carta: number) => Math.min(Math.max(1, n), Math.max(1, Math.floor(libre / (carta * u + sangria + calle))));
  const opcionesCon = (tope: number, topeCaja: number) => Array.from({ length: tope }, (_, i) => medir(i + 1, false, topeCaja));
  const masBaja = (os: ReturnType<typeof medir>[]) => os.reduce((a, b) => (b.h < a.h ? b : a));
  const elegirPara = (topeCaja: number) => {
    // Las tarjetas se angostan sólo si con su ancho de siempre no entran todas.
    const enteras = opcionesCon(topeCon(M.carta), topeCaja);
    const opciones = masBaja(enteras).h <= m.alto + 1 ? enteras : opcionesCon(topeCon(M.cartaMin), topeCaja);
    // Con pocos, una sola columna si entra; con más, la que pida el lugar.
    return n <= 3 && opciones[0]!.h <= m.alto + 1
      ? opciones[0]!
      : ((c.modo === "junta" ? opciones.find((o) => o.columnas >= Math.min(2, opciones.length) && o.h <= m.alto + 1) : null) ?? masBaja(opciones));
  };
  const intentos = pidioCaja ? intentosDeCaja(cajaPedida(lista, m.caja)) : [0];
  let altoCaja = 0;
  let elegida = elegirPara(0);
  for (const topeCaja of intentos) {
    const e = elegirPara(topeCaja);
    if (topeCaja === 0 || e.h <= m.alto + 1) {
      altoCaja = topeCaja;
      elegida = e;
      break;
    }
  }
  const vivos = lista.filter((x) => x.nodo.estado !== "ok").length;
  const rica = medir(elegida.columnas, true, altoCaja);
  const conPasos = vivos > 0 && vivos <= TOPE_CON_PASOS && rica.h <= Math.max(elegida.h, m.alto) + 1;
  const { columnas, altos, filas, total, h } = conPasos ? rica : elegida;
  const carta = Math.max(M.cartaMin * u, Math.min(M.carta * u, libre / columnas - calle - sangria));
  const yLider = Math.max(margen, Math.min((h - M.altoLider * u) / 2, h - pie - M.altoLider * u));
  cajas.set(lider.id, { x: margen, y: yLider, w: M.lider * u, h: M.altoLider * u });
  // Los pocos, a la altura del líder.
  let y = Math.max(margen, Math.min(yLider + (M.altoLider * u - total) / 2, h - margen - total));
  filas.forEach((alto, f) => {
    bloques.slice(f * columnas, (f + 1) * columnas).forEach((b, k) => {
      let yb = y;
      b.forEach((x, i) => {
        const hc = altos[f * columnas + k]![i]!;
        cajas.set(x.nodo.id, { x: x0 + k * (carta + sangria + calle) + (x.nivel - 1) * M.sangria * u, y: yb, w: carta, h: hc });
        yb += hc + sep;
      });
    });
    y += alto + sep;
  });
  const w = x0 + (n ? columnas * (carta + sangria + calle) - calle : M.carta * u) + margen;
  return { forma: "columnas", w: Math.round(w), h: Math.round(h), cajas, flechas: flechasDe(aristas, cajas, lider.id, "columnas", u), conPasos, ...(pidioCaja ? { altoCaja } : {}) };
}

/** Los tamaños a los que se prueba antes de tener que deslizar: apenas más chico, nunca ilegible. */
const TAMANOS = [1, 0.95, 0.9, 0.85, 0.8] as const;

/** En columnas y a la vista entero: a tamaño real si entra, y si no un poco más chico. `z`, a cuánto. */
export function encajarEnColumnas(nodos: readonly NodoFlujo[], aristas: readonly AristaFlujo[], m: MedidasMapa, c: EnColumnas): { mapa: Mapa; z: number } {
  let real: Mapa | null = null;
  for (const z of TAMANOS) {
    const mapa = ubicarEnColumnas(nodos, aristas, { ...m, ancho: m.ancho / z, alto: m.alto / z }, { ...c, pie: c.pie ? c.pie / z : 0 });
    if (mapa.w * z <= m.ancho + 1 && mapa.h * z <= m.alto + 1) return { mapa, z };
    real ??= mapa;
  }
  return { mapa: real!, z: 1 };
}

export function ubicarMapa(nodos: readonly NodoFlujo[], aristas: readonly AristaFlujo[], m: MedidasMapa): Mapa {
  const u = m.u ?? 1;
  const cajas = new Map<string, Caja>();
  const lider = nodos[0];
  const pidioCaja = m.caja !== undefined;
  if (!lider) return { forma: "recta", w: 0, h: 0, cajas, flechas: [], conPasos: false, ...(pidioCaja ? { altoCaja: 0 } : {}) };
  const lista = enArbol(nodos, aristas);
  const n = lista.length;
  const forma: FormaMapa = m.celular ? "baja" : n <= 1 ? "recta" : m.ancho + 1 >= anchoJusto(n, u) ? "peine" : "baja";
  const margen = M.margen * u;
  const pasosDe = (id: string) => m.pasos?.get(id) ?? 0;
  const vivos = lista.filter((x) => x.nodo.estado !== "ok").length;
  const medir = (con: boolean, topeCaja = 0) => {
    const sep = (con ? 16 : forma === "baja" ? 8 : 6) * u;
    const altos = lista.map((x) => altoCarta(x.nodo, pasosDe(x.nodo.id), con, m.celular, cajaDe(x.nodo.id, topeCaja, m.caja)) * u);
    return { sep, altos, total: altos.reduce((s, h) => s + h, 0) + sep * Math.max(0, n - 1) };
  };
  const arriba = forma === "peine" ? 0 : forma === "baja" ? (M.altoLiderBajo + 18) * u : (M.altoLider + M.calle) * u;
  const altoDe = (total: number) => (forma === "peine" ? Math.max(total, M.altoLider * u) + margen * 2 : arriba + total + margen * 2);
  let altoCaja = 0;
  if (pidioCaja) {
    for (const topeCaja of intentosDeCaja(cajaPedida(lista, m.caja))) {
      if (topeCaja === 0 || altoDe(medir(false, topeCaja).total) <= m.alto + 1) {
        altoCaja = topeCaja;
        break;
      }
    }
  }
  const rica = medir(true, altoCaja);
  // Si por los pasos hubiera que deslizar, los pasos no van: importa más ver a todos.
  const conPasos = vivos > 0 && vivos <= TOPE_CON_PASOS && (pidioCaja ? altoDe(rica.total) <= m.alto + 1 : arriba + rica.total + margen * 2 <= m.alto);
  const { sep, altos, total } = conPasos ? rica : medir(false, altoCaja);
  const sangria = M.sangria * u;
  const hondo = Math.max(1, ...lista.map((x) => x.nivel)) - 1;

  let x0: number;
  let y: number;
  let w: number;
  let h: number;
  let carta = M.carta * u;
  if (forma === "recta") {
    w = Math.min(Math.max(M.minimo * u, 0), Math.max(m.ancho, (M.cartaMin + 2 * M.margen) * u));
    carta = Math.min(carta, w - margen * 2);
    x0 = (w - carta) / 2;
    cajas.set(lider.id, { x: (w - M.lider * u) / 2, y: margen, w: M.lider * u, h: M.altoLider * u });
    y = margen + arriba;
    h = margen + M.altoLider * u + (n ? M.calle * u + total : 0) + margen;
  } else if (forma === "baja") {
    w = Math.max(m.ancho, (M.cartaMin + M.calle + M.margen) * u);
    x0 = M.calle * u;
    carta = m.celular ? w - x0 - margen : Math.min(carta * 1.4, w - x0 - margen);
    cajas.set(lider.id, { x: margen, y: margen, w: x0 + carta - margen, h: M.altoLiderBajo * u });
    w = x0 + carta + margen;
    y = margen + arriba;
    h = y + total + margen;
  } else {
    x0 = margen + (M.lider + M.calle) * u;
    w = x0 + carta + hondo * sangria + margen;
    h = Math.max(total, M.altoLider * u) + margen * 2;
    y = (h - total) / 2;
    cajas.set(lider.id, { x: margen, y: (h - M.altoLider * u) / 2, w: M.lider * u, h: M.altoLider * u });
  }
  lista.forEach((x, i) => {
    const corre = (x.nivel - 1) * sangria;
    // Con poco ancho la sangría se come la tarjeta en vez de salirse.
    cajas.set(x.nodo.id, { x: x0 + corre, y, w: forma === "peine" ? carta : Math.max(M.cartaMin * u, carta - corre), h: altos[i]! });
    y += altos[i]! + sep;
  });

  const flechas = flechasDe(aristas, cajas, lider.id, forma, u);
  return { forma, w: Math.round(w), h: Math.round(h), cajas, flechas, conPasos, ...(pidioCaja ? { altoCaja } : {}) };
}

/** Las flechas para las cajas dadas (también las que la persona corrió a mano). Los que piden algo van al final, encima del resto. */
export function flechasDe(aristas: readonly AristaFlujo[], cajas: ReadonlyMap<string, Caja>, lider: string, forma: FormaMapa, u = 1): FlechaMapa[] {
  const orden = (t: EstadoNodo) => (t === "decision" ? 2 : t === "error" ? 1 : 0);
  return aristas
    .flatMap((a) => {
      const de = cajas.get(a.de);
      const hasta = cajas.get(a.a);
      return de && hasta ? [{ id: a.id, de: a.de, a: a.a, tipo: a.tipo, inversa: a.inversa, camino: caminoEntre(de, hasta, a.de === lider ? forma : "baja", u) }] : [];
    })
    .sort((a, b) => orden(a.tipo) - orden(b.tipo));
}

/** Sólo tramos rectos con esquina: todas salen por la misma calle, así ninguna cruza una tarjeta ni a otra flecha. */
export function caminoEntre(de: Caja, a: Caja, forma: FormaMapa, u = 1): Camino {
  const punta = 3 * u;
  if (forma === "recta") {
    const x = de.x + de.w / 2;
    return { x0: x, y0: de.y + de.h, xt: x, y1: a.y - punta, x1: x };
  }
  const y1 = alturaPuerto(a, u);
  if (forma === "baja") {
    const x = de.x + M.margen * u;
    return { x0: x, y0: de.y + de.h, xt: x, y1, x1: a.x - punta };
  }
  const x0 = de.x + de.w;
  if (forma === "columnas" && a.x > x0 + (M.calle + M.cartaMin) * u) {
    return { x0, y0: de.y + de.h / 2, xt: x0 + M.tronco * u, y1, x1: a.x - punta, carril: { y: a.y - (M.fila / 2) * u, xt: a.x - (M.calle - M.tronco) * u } };
  }
  return { x0, y0: de.y + de.h / 2, xt: x0 + M.tronco * u, y1, x1: a.x - punta };
}

/** Los puntos del camino, sin repetidos: por donde viajan el encargo y el resultado. */
export function puntosDe(c: Camino): [number, number][] {
  const k = c.carril;
  const medio: [number, number][] = k ? [[c.xt, k.y], [k.xt, k.y], [k.xt, c.y1]] : [[c.xt, c.y1]];
  const todos: [number, number][] = [[c.x0, c.y0], [c.xt, c.y0], ...medio, [c.x1, c.y1]];
  return todos.filter((p, i) => i === 0 || Math.hypot(p[0] - todos[i - 1]![0], p[1] - todos[i - 1]![1]) > 0.5);
}

/** Los cuadros del viaje a velocidad pareja: el `offset` de cada punto según lo que lleva recorrido. */
export function cuadrosDeViaje(c: Camino, vuelta: boolean): { x: number; y: number; offset: number }[] {
  const ps = puntosDe(c);
  if (vuelta) ps.reverse();
  const largos = ps.slice(1).map((p, i) => Math.hypot(p[0] - ps[i]![0], p[1] - ps[i]![1]));
  const total = largos.reduce((s, l) => s + l, 0) || 1;
  let va = 0;
  return ps.map(([x, y], i) => ({ x, y, offset: i === 0 ? 0 : i === ps.length - 1 ? 1 : Math.min(1, (va += largos[i - 1]!) / total) }));
}

export type Camara = { x: number; y: number; z: number };

/** La cámara de siempre, al 100 %: el mapa centrado si entra y, si no, desde arriba y desde el líder. */
export function camaraJusta(mapa: Pick<Mapa, "w" | "h">, ancho: number, alto: number, z = 1): Camara {
  return { x: Math.max(0, Math.round((ancho - mapa.w * z) / 2)), y: Math.max(0, Math.round((alto - mapa.h * z) / 2)), z };
}

/** «Encuadrar»: todo a la vista, sin agrandar de más. */
export function camaraEntera(cajas: Iterable<Caja>, ancho: number, alto: number): Camara {
  const cs = [...cajas];
  if (!cs.length || ancho <= 0 || alto <= 0) return { x: 0, y: 0, z: 1 };
  const x0 = Math.min(...cs.map((c) => c.x));
  const y0 = Math.min(...cs.map((c) => c.y));
  const w = Math.max(...cs.map((c) => c.x + c.w)) - x0;
  const h = Math.max(...cs.map((c) => c.y + c.h)) - y0;
  const z = Math.max(0.35, Math.min(1, Math.floor(Math.min((ancho - M.margen * 2) / w, (alto - M.margen * 2) / h) * 100) / 100));
  return { x: Math.round((ancho - w * z) / 2 - x0 * z), y: Math.round((alto - h * z) / 2 - y0 * z), z };
}

/** Deslizar no se lleva el mapa afuera: siempre queda a la vista un pedazo. */
export function sujetar(c: Camara, mapa: Pick<Mapa, "w" | "h">, ancho: number, alto: number): Camara {
  const eje = (v: number, largo: number, lugar: number) => (largo <= lugar ? Math.min(Math.max(v, 0), lugar - largo) : Math.min(Math.max(v, lugar - largo), 0));
  return { x: Math.round(eje(c.x, mapa.w * c.z, ancho)), y: Math.round(eje(c.y, mapa.h * c.z, alto)), z: c.z };
}
