// «Repasar» del Tablero: qué ideas viejas entran, cuáles se contestan juntas y qué hace cada respuesta. Puro (sin React ni DOM) y con
// las escrituras por parámetro: lo prueba tests/tablero-repaso.test.ts contra el CLI de verdad y un tablero temporal.
// Nada se borra. «Sí» pasa la idea a `sigue`, «No» a `tirado` y «Después» la pospone 30 días; Deshacer la devuelve a `ideas`.
//
// Deshacer tiene una vuelta: el CLI marca `tocado` en cada escritura, así que una idea devuelta parecería recién tocada y el repaso
// no la mostraría por un mes. Por eso se recuerda desde cuándo estaba quieta (`Vueltas`), y vale mientras nadie la vuelva a tocar.
import { normal, palabras, sonParecidas, titulosIguales } from "../../electron/tablero-parecido.ts";
import type { Item, ItemId, Tablero } from "./tablero.ts";

const DIA_MS = 86_400_000;
/** Una idea entra al repaso si nadie la toca hace más de tantos días; «Después» la esconde los mismos. */
export const DIAS_REPASO = 30;
/** Las tres respuestas, en el orden de los botones. */
export const RESPUESTAS = ["si", "no", "despues"] as const;
export type RespuestaRepaso = (typeof RESPUESTAS)[number];

/** Desde cuándo estaba quieta una idea devuelta con Deshacer (`desde`) y cuándo se devolvió (`al`), en ms. */
export type Vuelta = { desde: number; al: number };
export type Vueltas = ReadonlyMap<ItemId, Vuelta>;
/** Entre el reloj de la ventana y el de la máquina que escribe el tablero. */
const MARGEN_MS = 5 * 60_000;

const ms = (iso: string) => Date.parse(iso) || 0;

/** Desde cuándo está quieta (ms). Sin ninguna fecha que se entienda, `null`: no se sabe, no entra. */
export function quietaDesde(i: Item, vueltas?: Vueltas): number | null {
  const tocado = ms(i.tocado) || ms(i.creado);
  const v = vueltas?.get(i.id);
  if (v && tocado <= v.al + MARGEN_MS) return v.desde;
  return tocado || null;
}

const hoy = (ahora: number) => {
  const d = new Date(ahora);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Lo que la lista tiene que saber además del tablero leído: lo contestado recién y lo que se devolvió. */
export type Quitadas = { respondidas: ReadonlySet<ItemId>; vueltas: Vueltas; devueltas: ReadonlyMap<ItemId, Item> };
const NADA: Quitadas = { respondidas: new Set(), vueltas: new Map(), devueltas: new Map() };

/** Las ideas para repasar, la más vieja primero: de la columna `ideas`, quietas hace más de 30 días, sin posponer y sin contestar recién. */
export function paraRepasar(t: Pick<Tablero, "columnas">, ahora: number, q: Quitadas = NADA): Item[] {
  const dia = hoy(ahora);
  const enTablero = new Set<ItemId>();
  const sale: Item[] = [];
  for (const i of t.columnas.ideas) {
    enTablero.add(i.id);
    if (q.respondidas.has(i.id) || (i.hasta && i.hasta > dia)) continue;
    const desde = quietaDesde(i, q.vueltas);
    if (q.devueltas.has(i.id) || (desde !== null && ahora - desde > DIAS_REPASO * DIA_MS)) sale.push(i);
  }
  // Recién devueltas: el tablero leído todavía no las trae de vuelta.
  for (const [id, i] of q.devueltas) if (!enTablero.has(id)) sale.push(i);
  return sale.sort((a, b) => (ms(a.creado) || ms(a.tocado)) - (ms(b.creado) || ms(b.tocado)) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
}

/** Ideas que se contestan de una vez: una sola, o varias del mismo proyecto que dicen lo mismo o casi. `clave` es la de la primera. */
export type GrupoIdeas = { clave: string; items: Item[] };

/**
 * Junta las parecidas (la misma regla que avisa al agregar). Cada una se compara con la PRIMERA del grupo y no con cualquiera: en cadena,
 * dos ideas que no tienen nada que ver terminarían contestadas juntas. `sueltas`: las que la persona pidió contestar por separado.
 */
export function agruparIdeas(lista: readonly Item[], sueltas: ReadonlySet<ItemId> = new Set()): GrupoIdeas[] {
  const grupos: { items: Item[]; palabras: Set<string>; suelta: boolean }[] = [];
  for (const i of lista) {
    const mias = palabras(i.titulo);
    const suelta = sueltas.has(i.id);
    const g = suelta
      ? undefined
      : grupos.find((x) => !x.suelta && x.items[0].proyecto === i.proyecto && (titulosIguales(x.items[0].titulo, i.titulo) || sonParecidas(x.palabras, mias)));
    if (g) g.items.push(i);
    else grupos.push({ items: [i], palabras: mias, suelta });
  }
  return grupos.map(({ items }) => ({ clave: String(items[0].id), items }));
}

/** Lo tirado que es una idea (no una prueba, ni una pregunta con botones, ni la decisión de una corrida de `pa`). */
export const ideasTiradas = (t: Pick<Tablero, "tirado">, devueltas: ReadonlyMap<ItemId, Item> = new Map()): Item[] =>
  t.tirado.filter((i) => i.tipo !== "prueba" && !i.opciones.length && !i.clave.startsWith("pa:") && !devueltas.has(i.id));

/** Hace cuánto está anotada, en la unidad que dice algo: días hasta dos meses, meses hasta el año, y años. */
export function antiguedad(creado: string, ahora: number): { unidad: "dias" | "meses" | "anios"; n: number } {
  const dias = Math.max(0, Math.floor((ahora - (ms(creado) || ahora)) / DIA_MS));
  if (dias < 60) return { unidad: "dias", n: dias };
  if (dias < 365) return { unidad: "meses", n: Math.max(2, Math.floor(dias / 30.44)) };
  return { unidad: "anios", n: Math.floor(dias / 365) };
}

/** El detalle de una idea para decidir: el contexto en palabras simples o, si no hay, el detalle; vacío si repite el título. */
export function ayudaDe(i: Item): string {
  const x = (i.contexto || i.detalle).trim();
  return normal(x) === normal(i.tituloSimple || i.titulo) ? "" : x;
}

// --- Contestar y deshacer ------------------------------------------------------------------

/** Las tres escrituras del tablero que usa el repaso (las de siempre, de `fuenteTablero`). */
export type Escribir = {
  mover(id: ItemId, columna: "sigue" | "ideas"): Promise<void>;
  tirar(id: ItemId): Promise<void>;
  posponer(id: ItemId, hasta: string): Promise<void>;
};

const aplicarRespuesta = (e: Escribir, id: ItemId, r: RespuestaRepaso) => (r === "si" ? e.mover(id, "sigue") : r === "no" ? e.tirar(id) : e.posponer(id, `+${DIAS_REPASO}d`));
const revertir = (e: Escribir, id: ItemId, r: RespuestaRepaso) => (r === "despues" ? e.posponer(id, "ya") : e.mover(id, "ideas"));

/** Una respuesta dada: qué se contestó y a cuáles. `hechas` se llena a medida que el CLI las escribe. */
export type Contestada = { n: number; respuesta: RespuestaRepaso; items: Item[]; hechas: Item[] };

export type EstadoRepaso = Quitadas & {
  /** La última respuesta que se puede deshacer; `null` si no hay. */
  ultima: Contestada | null;
  /** Por qué no se pudo escribir la última que falló (esas ideas vuelven solas a la lista). */
  falla: string | null;
};

const VUELTA_CADUCA_MS = 2 * DIAS_REPASO * DIA_MS;

export function leerVueltas(crudo: string | null, ahora: number): Map<ItemId, Vuelta> {
  const m = new Map<ItemId, Vuelta>();
  if (!crudo) return m;
  try {
    for (const x of JSON.parse(crudo) as unknown[]) {
      if (!Array.isArray(x)) continue;
      const [id, desde, al] = x as unknown[];
      if ((Number.isInteger(id) || (typeof id === "string" && id)) && typeof desde === "number" && typeof al === "number" && ahora - al < VUELTA_CADUCA_MS) m.set(id as ItemId, { desde, al });
    }
  } catch {
    /* roto: sólo se pierde desde cuándo estaban quietas */
  }
  return m;
}

export type Repaso = ReturnType<typeof crearRepaso>;

/**
 * El estado del repaso. La idea sale de la lista en el toque y el CLI escribe atrás, de a una y en orden (así Deshacer siempre corre
 * después de lo que deshace). Lo que falla vuelve a la lista con el motivo.
 */
export function crearRepaso(e: Escribir, o: { ahora?: () => number; leer?: () => string | null; guardar?: (crudo: string) => void } = {}) {
  const ahora = o.ahora ?? Date.now;
  let estado: EstadoRepaso = { respondidas: new Set(), vueltas: leerVueltas(o.leer?.() ?? null, ahora()), devueltas: new Map(), ultima: null, falla: null };
  const historial: Contestada[] = [];
  const oyentes = new Set<() => void>();
  let cola: Promise<void> = Promise.resolve();
  let numero = 0;

  const poner = (x: Partial<EstadoRepaso>) => {
    const antes = estado.vueltas;
    estado = { ...estado, ...x };
    if (estado.vueltas !== antes) o.guardar?.(JSON.stringify([...estado.vueltas].map(([id, v]) => [id, v.desde, v.al])));
    oyentes.forEach((f) => f());
  };
  const marcar = (items: readonly Item[], si: boolean) => {
    const s = new Set(estado.respondidas);
    for (const i of items) {
      if (si) s.add(i.id);
      else s.delete(i.id);
    }
    return s;
  };
  const conDevueltas = (items: readonly Item[], si: boolean) => {
    const m = new Map(estado.devueltas);
    for (const i of items) {
      if (si) m.set(i.id, i);
      else m.delete(i.id);
    }
    return m;
  };
  /** Corre `f` por cada idea, en la cola, y al final dice cuáles salieron, cuáles no y el primer motivo. */
  const enCola = (items: () => readonly Item[], f: (i: Item) => Promise<void>, alFinal: (bien: Item[], mal: Item[], motivo: string | null) => void) => {
    cola = cola.then(async () => {
      const bien: Item[] = [];
      const mal: Item[] = [];
      let motivo: string | null = null;
      for (const i of items()) {
        try {
          await f(i);
          bien.push(i);
        } catch (err) {
          mal.push(i);
          motivo ??= err instanceof Error ? err.message : String(err);
        }
      }
      alFinal(bien, mal, motivo);
    });
    return cola;
  };
  /** Devuelve ideas a `ideas`: ya se ven en la lista, y se anota desde cuándo estaban quietas para que sigan entrando. */
  const devolver = (todas: readonly Item[], escritas: () => readonly Item[], f: (i: Item) => Promise<void>, desde: (i: Item) => number | null) => {
    const eran = new Map(todas.map((i) => [i.id, desde(i)]));
    poner({ respondidas: marcar(todas, false), devueltas: conDevueltas(todas, true), falla: null, ultima: historial.at(-1) ?? null });
    return enCola(escritas, f, (bien, mal, motivo) => {
      const vueltas = new Map(estado.vueltas);
      for (const i of bien) {
        const d = eran.get(i.id);
        if (d) vueltas.set(i.id, { desde: d, al: ahora() });
      }
      poner({ vueltas, ...(mal.length ? { respondidas: marcar(mal, true), devueltas: conDevueltas(mal, false), falla: motivo } : {}) });
    });
  };

  return {
    estado: (): EstadoRepaso => estado,
    suscribir(f: () => void) {
      oyentes.add(f);
      return () => void oyentes.delete(f);
    },
    /** Contesta una idea o un grupo entero. */
    responder(items: readonly Item[], respuesta: RespuestaRepaso): Promise<void> {
      const van = items.filter((i) => !estado.respondidas.has(i.id));
      if (!van.length) return cola;
      const c: Contestada = { n: ++numero, respuesta, items: van, hechas: [] };
      historial.push(c);
      poner({ respondidas: marcar(van, true), devueltas: conDevueltas(van, false), ultima: c, falla: null });
      return enCola(
        () => van,
        (i) => aplicarRespuesta(e, i.id, respuesta).then(() => void c.hechas.push(i)),
        (bien, mal, motivo) => {
          if (!mal.length) return;
          if (!bien.length && historial.includes(c)) historial.splice(historial.indexOf(c), 1);
          poner({ respondidas: marcar(mal, false), ultima: historial.at(-1) ?? null, falla: motivo });
        },
      );
    },
    /** Deshace la última respuesta (y si se vuelve a llamar, la anterior). `null` si no hay nada para deshacer. */
    deshacer(): Contestada | null {
      const c = historial.pop();
      if (!c) return null;
      const { vueltas } = estado;
      void devolver(c.items, () => c.hechas, (i) => revertir(e, i.id, c.respuesta), (i) => quietaDesde(i, vueltas));
      return c;
    },
    /** Devuelve a `ideas` una tirada, de este repaso o de antes. De una vieja no se sabe desde cuándo estaba quieta: vale cuándo se anotó. */
    recuperar(i: Item): Promise<void> {
      const { vueltas } = estado;
      const c = historial.find((x) => x.respuesta === "no" && x.items.some((y) => y.id === i.id));
      const era = c?.items.find((y) => y.id === i.id);
      if (c) {
        // Ya no es parte de esa respuesta: Deshacer no la mueve de nuevo.
        c.items = c.items.filter((y) => y.id !== i.id);
        c.hechas = c.hechas.filter((y) => y.id !== i.id);
        if (!c.items.length) historial.splice(historial.indexOf(c), 1);
      }
      const item: Item = era ?? { ...i, columna: "ideas", cerrado: null };
      return devolver([item], () => [item], (x) => e.mover(x.id, "ideas"), () => (era ? quietaDesde(era, vueltas) : ms(i.creado) || null));
    },
    /** Llegó otra lectura del tablero: las devueltas que ya están en `ideas`, con la escritura hecha, dejan de llevarse aparte. */
    asentar(t: Pick<Tablero, "columnas">) {
      if (!estado.devueltas.size) return;
      const m = new Map(estado.devueltas);
      for (const i of t.columnas.ideas) if (m.has(i.id) && m.get(i.id)!.tocado !== i.tocado && estado.vueltas.has(i.id)) m.delete(i.id);
      if (m.size !== estado.devueltas.size) poner({ devueltas: m });
    },
    olvidarFalla() {
      if (estado.falla !== null) poner({ falla: null });
    },
    /** Cuando el CLI terminó de escribir todo lo tocado. */
    listo: () => cola,
  };
}

// --- El aviso ------------------------------------------------------------------------------

export const SEMANA_MS = 7 * DIA_MS;
/** Se avisa sólo con más de tantas para repasar. */
export const AVISO_MIN = 10;

/** ¿Pasó una semana del último aviso? Una marca del futuro (un reloj que se corrigió) no traba el aviso para siempre. */
export const semanaCumplida = (ultimo: number | null, ahora: number): boolean => ultimo === null || ultimo > ahora || ahora - ultimo >= SEMANA_MS;
/** ¿Toca avisar? Prendido, más de 10 para repasar y ningún aviso en los últimos 7 días. */
export const tocaAvisar = (x: { prendido: boolean; n: number; ultimo: number | null; ahora: number }): boolean => x.prendido && x.n > AVISO_MIN && semanaCumplida(x.ultimo, x.ahora);
