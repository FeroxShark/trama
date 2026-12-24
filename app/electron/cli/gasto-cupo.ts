// ¿Entra la tarea en lo que queda de cupo? (2026-12-17). Cuánto gasta un tipo de tarea en cada ventana de una suscripción, y cuánto tienen
// comprometido las corridas en curso. Puro (sin imports de Node); lo usa reparto.ts.
// - Estimado: la suba de «usado» entre la lectura anterior al arranque de una corrida y la posterior al final, repartida entre las corridas
//   del mismo grupo que se pisaron. Con MIN_CORRIDAS o más vale el percentil 75 (la mediana dejaría sin lugar a la mitad); con menos, un piso.
// - Reserva: cada corrida viva o recién asignada guarda su estimado menos la parte que la última lectura ya incluye.

export type MuestraCupo = { t: number; clave: string; ventana: string; usado: number; vuelve: number | null };
export type CorridaCupo = { clave: string; tipo: string; inicio: number; fin: number };
export type Viva = { clave: string; tipo: string; inicio: number };
export type Estimado = { gasto: number; /** Corridas medidas (0 = piso fijo). */ n: number };

export const TIPOS_LARGOS = ["codigo-multi", "frontend", "diseno", "debug"];
// La semanal vale unas cinco ventanas de 5 h: el mismo trabajo gasta ahí la quinta parte. Pedir 15 % libre de la semana dejaría sin usar
// un 15 % de cada suscripción todas las semanas.
export const PISO_LARGO: Record<string, number> = { "5h": 0.15, "7d": 0.03 };
export const PISO_CORTO: Record<string, number> = { "5h": 0.05, "7d": 0.01 };
export const MIN_CORRIDAS = 5;
/** La lectura de antes y la de después tienen que estar a menos de esto de la corrida (s). */
const CERCA_S = 1800;
/** Dos lecturas con el reinicio a menos de esto son de la misma ventana (s). */
const MISMA_VENTANA_S = 300;
/** De una racha de lecturas iguales queda una cada esto (s), siempre menos que CERCA_S, y la última. */
const REPETIDA_S = 600;
/** Cuánto dura una corrida si no hay medidas (s). */
const DURA_LARGO_S = 1200;
const DURA_CORTO_S = 480;

export const esLargo = (tipo: string): boolean => TIPOS_LARGOS.includes(tipo);
const piso = (tipo: string, ventana: string): number => (esLargo(tipo) ? PISO_LARGO : PISO_CORTO)[ventana] ?? 0.01;

const mismaLectura = (a: MuestraCupo, b: MuestraCupo): boolean =>
  a.usado === b.usado && (a.vuelve === null || b.vuelve === null ? a.vuelve === b.vuelve : Math.abs(a.vuelve - b.vuelve) <= MISMA_VENTANA_S);

/**
 * El historial con las lecturas nuevas, o null si ninguna lo es (la misma hora, o más vieja, que la última de su clave y ventana). De una racha de
 * iguales quedan la primera, una cada REPETIDA_S y la última: la última se corre en vez de sumarse, así toda corrida conserva una lectura de antes
 * y otra de después. Lo ya guardado se pliega igual.
 */
export function sumarLecturas(filas: MuestraCupo[], nuevas: MuestraCupo[]): MuestraCupo[] | null {
  const out: (MuestraCupo | null)[] = [];
  const ultimas = new Map<string, { previa: number; ultima: number }>();
  const poner = (m: MuestraCupo): boolean => {
    const k = `${m.clave}\t${m.ventana}`;
    const { previa, ultima } = ultimas.get(k) ?? { previa: -1, ultima: -1 };
    const p = out[previa];
    const u = out[ultima];
    if (u && m.t <= u.t) return false;
    const corre = !!p && !!u && mismaLectura(p, u) && mismaLectura(p, m) && m.t - p.t <= REPETIDA_S;
    if (corre) out[ultima] = null;
    ultimas.set(k, { previa: corre ? previa : ultima, ultima: out.length });
    out.push(m);
    return true;
  };
  for (const m of filas) poner(m);
  const alguna = nuevas.map(poner).some(Boolean);
  return alguna ? out.filter((m) => m !== null) : null;
}

/** Lo que gasta `tipo` en esa ventana del grupo `clave` (fracción de la ventana). */
export function estimar(muestras: MuestraCupo[], corridas: CorridaCupo[], tipo: string, clave: string, ventana: string): Estimado {
  const ms = muestras.filter((m) => m.clave === clave && m.ventana === ventana).sort((a, b) => a.t - b.t);
  const del = corridas.filter((c) => c.clave === clave);
  const obs: number[] = [];
  for (const c of ms.length ? del : []) {
    if (c.tipo !== tipo) continue;
    const a = ms.filter((m) => m.t <= c.inicio && c.inicio - m.t <= CERCA_S).pop();
    const b = ms.find((m) => m.t >= c.fin && m.t - c.fin <= CERCA_S);
    if (!a || !b || a.vuelve === null || b.vuelve === null || Math.abs(a.vuelve - b.vuelve) > MISMA_VENTANA_S || b.usado < a.usado) continue;
    const pisa = (x: CorridaCupo) => Math.max(0, Math.min(x.fin, b.t) - Math.max(x.inicio, a.t));
    const total = del.reduce((s, x) => s + pisa(x), 0);
    if (total > 0) obs.push(((b.usado - a.usado) * pisa(c)) / total);
  }
  if (obs.length < MIN_CORRIDAS) return { gasto: piso(tipo, ventana), n: 0 };
  obs.sort((x, y) => x - y);
  return { gasto: Math.min(0.6, Math.max(0.005, obs[Math.ceil(obs.length * 0.75) - 1]!)), n: obs.length };
}

/** Cuánto dura una corrida de ese tipo en ese grupo (s): la mediana de lo medido o un valor fijo. */
export function duracion(corridas: CorridaCupo[], tipo: string, clave: string): number {
  const d = corridas.filter((c) => c.clave === clave && c.tipo === tipo && c.fin > c.inicio).map((c) => c.fin - c.inicio).sort((a, b) => a - b);
  return d.length >= MIN_CORRIDAS ? d[Math.floor(d.length / 2)]! : esLargo(tipo) ? DURA_LARGO_S : DURA_CORTO_S;
}

/** Las corridas vivas más las asignaciones que todavía no son una corrida: la que arrancó después de una asignación del mismo grupo es ésa. */
export function sinAnotadas(vivas: Viva[], asignadas: Viva[]): Viva[] {
  const libres = [...vivas];
  const quedan = asignadas.filter((a) => {
    const i = libres.findIndex((v) => v.clave === a.clave && v.inicio >= a.inicio - 1);
    if (i < 0) return true;
    libres.splice(i, 1);
    return false;
  });
  return [...vivas, ...quedan];
}

/** Lo comprometido en una ventana del grupo: `lectura` = a qué hora (s) se midió lo usado (null: no se sabe, no incluye nada). */
export function reservado(vivas: Viva[], clave: string, lectura: number | null, gasto: (tipo: string) => number, dura: (tipo: string) => number): { total: number; n: number } {
  let total = 0;
  let n = 0;
  for (const v of vivas) {
    if (v.clave !== clave) continue;
    const incluido = lectura === null ? 0 : Math.min(1, Math.max(0, (lectura - v.inicio) / Math.max(1, dura(v.tipo))));
    const r = gasto(v.tipo) * (1 - incluido);
    if (r <= 0) continue;
    total += r;
    n++;
  }
  return { total, n };
}
