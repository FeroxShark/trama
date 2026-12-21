// Lo que el panel «Misión» mira del turno en curso (src/hilo/vivo.ts): sólo esto. El estado entero cambia con cada pedazo de texto (hasta 20
// por segundo) y el panel no muestra el texto: suscripto a todo, se volvía a armar completo con cada pedazo (#2440).
import { enCurso, type EnCurso } from "../hilo/vivo";

const CAMPOS = ["pide", "fin", "avisos", "desde", "fines", "tanda"] as const;
export type VivoMision = Pick<EnCurso, (typeof CAMPOS)[number]>;

const fotos = new Map<string, VivoMision>();

/** Para `useSyncExternalStore`: el mismo objeto mientras no cambie ninguno de los campos. */
export function vivoDeMision(sid: string): VivoMision {
  const e = enCurso(sid);
  const antes = fotos.get(sid);
  if (antes && CAMPOS.every((c) => antes[c] === e[c])) return antes;
  const foto: VivoMision = { pide: e.pide, fin: e.fin, avisos: e.avisos, desde: e.desde, fines: e.fines, tanda: e.tanda };
  fotos.set(sid, foto);
  return foto;
}
