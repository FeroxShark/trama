// Qué pasa con cada aviso que aparece en un chat (avisos-llegada.ts): vuela al logo, queda quieto o espera en la cápsula «N avisos
// nuevos». La animación es sólo para lo que llega con el chat a la vista; lo demás nunca hace desfile.
import { llegoAhora, MARGEN_LLEGADA, type Sistema } from "./sistema-logica.ts";

/** Sin un gesto en este rato no se cuenta como que la persona está mirando, aunque la ventana tenga el foco. */
export const PRESENTE_MS = 5 * 60_000;
/** Desde cuántos avisos juntos se anima uno solo, que dice cuántos son. */
export const JUNTOS = 3;

export const estaMirando = (o: { visible: boolean; foco: boolean; quieto: number }): boolean => o.visible && o.foco && o.quieto < PRESENTE_MS;

/** Cuántos avisos trae un renglón: el de una tanda de workers, uno por cada uno. */
export const cuantosAvisos = (s: Sistema): number => (s.tipo === "linea" && s.clase === "aviso" ? Math.max(1, s.aviso.trabajos.length) : 1);

export type Que = "vivo" | "sinVer" | "visto";

/**
 * `desde`: cuándo se abrió el chat; `visto`: la última vez que la persona lo tocó antes de abrirlo (`null`: nunca en este aparato);
 * `alAbrir`: ya estaba en la primera lectura. Lo que estaba al abrir o se escribió antes nunca se anima: si es posterior a `visto`,
 * cuenta como sin ver.
 */
export function queEs(ts: string | null, o: { desde: number; visto: number | null; mirando: boolean; alAbrir: boolean }): Que {
  if (!o.alAbrir && llegoAhora(ts, o.desde)) return o.mirando ? "vivo" : "sinVer";
  const ms = ts ? Date.parse(ts) : NaN;
  return o.visto !== null && ms > o.visto + MARGEN_LLEGADA ? "sinVer" : "visto";
}

/** De los que llegaron en el mismo momento a la vista, cuál vuela y cuántos dice. Tres o más: sólo el último, que es el que queda abajo. */
export function repartir<T extends { n: number }>(juntos: readonly T[]): { aviso: T; vuela: boolean; cuantos: number }[] {
  const total = juntos.reduce((a, x) => a + x.n, 0);
  if (total < JUNTOS) return juntos.map((aviso) => ({ aviso, vuela: true, cuantos: aviso.n }));
  return juntos.map((aviso, i) => (i === juntos.length - 1 ? { aviso, vuela: true, cuantos: total } : { aviso, vuela: false, cuantos: 0 }));
}

/** Hasta cuándo dura el vuelo en curso y cuántos avisos representa. */
export type Vuelo = { hasta: number; total: number };

/** Un vuelo por vez: lo que llega mientras hay uno no hace cola; queda quieto y suma a lo que dice ese. */
export function turno(vuelo: Vuelo | null, cuantos: number, ahora: number, dura: number): { vuela: boolean; vuelo: Vuelo } {
  if (vuelo && ahora < vuelo.hasta) return { vuela: false, vuelo: { hasta: vuelo.hasta, total: vuelo.total + cuantos } };
  return { vuela: true, vuelo: { hasta: ahora + dura, total: cuantos } };
}
