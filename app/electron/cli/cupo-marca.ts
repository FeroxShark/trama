// Marca de agotado (`<estado>/agotado.json`) contra lectura de cupo (2026-12-17): gana lo más nuevo.
// - La marca guarda cuándo se puso (`puesta`) y qué ventana la causó (`ventana`). Una lectura BUENA tomada después, con lugar en todas las
//   ventanas del grupo, la borra. Una anterior (caché), sin hora o incompleta no borra nada.
// - Si el corte vuelve después de que una lectura la borró, la marca nueva queda firme un rato que crece (`FIRME_MIN`): sin eso, un servidor
//   que corta y a la vez dice «0 % usado» haría ir y venir a cada worker.
// Puro (sin imports de Node).

export type Marca = {
  hasta: string;
  /** Cuándo se puso (ISO). Las de antes del 2026-12-17 no la traen. */
  puesta?: string;
  /** La ventana que se llenó («5h», «7d»); null si no se sabe. */
  ventana?: string | null;
  /** Cuántas veces seguidas volvió el corte después de borrarla. */
  veces?: number;
  /** Cuándo la borró una lectura: la entrada queda vencida (`hasta` = esa hora) para contar las veces. */
  borrada?: string;
};
export type VentanaMarca = { id?: unknown; usado?: unknown; vuelve?: unknown };
/** Una lectura de cupo de un grupo: su hora (epoch ms; null = no se sabe) y sus ventanas. */
export type LecturaGrupo = { hora: number | null; ventanas: VentanaMarca[] };

/** Libre mínimo en cada ventana para que una lectura borre la marca (algo más que «llena», 3 %). */
export const LUGAR_MIN = 0.05;
/** Minutos que la marca aguanta cualquier lectura, según las veces seguidas que volvió el corte. */
export const FIRME_MIN = [0, 5, 15, 45, 120];
/** Pasado este rato desde que se borró, un corte nuevo es otro episodio y la espera arranca de cero. */
export const OLVIDO_MS = 6 * 3600_000;
const LLENA = 0.03;
const CERCA_MS = 30 * 60_000;

const ms = (x: unknown): number => (typeof x === "string" ? Date.parse(x) : NaN);

/** La marca que deja un corte a las `now`, sabiendo la que había (viva, borrada por una lectura o ninguna). */
export function marcaNueva(antes: Marca | undefined, now: Date, hasta: Date, ventana: string | null): Marca {
  const borrada = ms(antes?.borrada);
  const viva = ms(antes?.hasta) > now.getTime();
  const veces = antes && viva ? (antes.veces ?? 1) : antes && now.getTime() - borrada < OLVIDO_MS ? (antes.veces ?? 1) + 1 : 1;
  return { hasta: hasta.toISOString().replace(/\.\d{3}Z$/, "Z"), puesta: now.toISOString(), ventana, veces };
}

/** Hasta cuándo (epoch ms) la marca aguanta cualquier lectura; NaN si no se sabe cuándo se puso. */
export function firmeHasta(m: Marca): number {
  const i = Math.min(Math.max((m.veces ?? 1) - 1, 0), FIRME_MIN.length - 1);
  return ms(m.puesta) + FIRME_MIN[i]! * 60_000;
}

/** ¿La lectura le gana a la marca? `sinPuesta`: a qué hora a más tardar se puso una marca vieja sin `puesta` (la fecha del archivo). */
export function vencidaPorLectura(m: Marca, l: LecturaGrupo, sinPuesta: number | null = null): boolean {
  if (l.hora === null || !l.ventanas.length) return false;
  const firme = firmeHasta(m);
  const desde = Number.isFinite(firme) ? firme : sinPuesta;
  if (desde === null || !(l.hora > desde)) return false;
  return l.ventanas.every((w) => typeof w.usado === "number" && 1 - w.usado >= LUGAR_MIN);
}

/** La entrada que queda cuando una lectura borra la marca: vencida, con la cuenta de veces. */
export function borrar(m: Marca, now: Date): Marca {
  const t = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  return { ...m, hasta: t, borrada: t };
}

/** ¿Hay que conservar esta entrada en el archivo? Las vivas, y las borradas hace poco (por la cuenta de veces). */
export const seConserva = (m: Marca, now: Date): boolean => ms(m.hasta) > now.getTime() || now.getTime() - ms(m.borrada) < OLVIDO_MS;

/**
 * Qué ventana causó el corte: la medida llena (la que vuelve más tarde); si ninguna lo está, la que vuelve a la hora que dijo el corte
 * (`hasta`); si tampoco, la única que hay, la de 5 h cuando vuelve dentro de 5 h o no dijo hora, y la semanal si vuelve más tarde.
 */
export function causaDe(vs: VentanaMarca[], hasta: string | Date | null, now: Date): string | null {
  const ids = vs.map((w) => w.id).filter((x): x is string => typeof x === "string");
  if (!ids.length) return null;
  const llenas = vs.filter((w) => typeof w.usado === "number" && 1 - w.usado < LLENA);
  if (llenas.length) return llenas.reduce((a, b) => ((ms(b.vuelve) || 0) > (ms(a.vuelve) || 0) ? b : a)).id as string;
  const h = hasta instanceof Date ? hasta.getTime() : ms(hasta);
  const cerca = vs.find((w) => Math.abs(ms(w.vuelve) - h) <= CERCA_MS);
  if (cerca) return cerca.id as string;
  if (ids.length === 1) return ids[0]!;
  if (!Number.isFinite(h) || h - now.getTime() <= 5 * 3600_000 + CERCA_MS) return ids.includes("5h") ? "5h" : ids[0]!;
  return ids.includes("7d") ? "7d" : ids[0]!;
}
