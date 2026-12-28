// "Te espera" en el renderer: quiénes esperan y a cuáles se avisa. Que un líder espere lo decide el main
// (electron/espera.ts; llega en `Lider.espera`); acá sólo se decide cuándo molestar (la notificación) y el
// ajuste que la apaga. Sin React ni DOM a la fuerza: lo prueba `node --test` (tests/espera-cliente.test.ts).
import { terminoTodo } from "../electron/espera.ts";
import type { Lider } from "./datos/contrato";

const q = typeof location === "undefined" ? null : new URLSearchParams(location.search);
/** Lo pone el main en la query (preferencias.json o `HILOS_AVISAR`); default, prendido. */
let prendido = q?.get("avisar") !== "0";
const oyentes = new Set<() => void>();

export const avisarEspera = () => prendido;

export function cambiarAvisarEspera(si: boolean) {
  if (si === prendido) return;
  prendido = si;
  for (const f of oyentes) f();
}

export function alCambiarAvisarEspera(f: () => void): () => void {
  oyentes.add(f);
  return () => {
    oyentes.delete(f);
  };
}

/** ¿Este líder terminó TODO (sin workers vivos, sin cola ni nada que siga solo)? */
export const esTerminoTodo = (l: Lider, workersVivos?: ReadonlyMap<string, number>): boolean =>
  terminoTodo({ espera: l.espera, sigueSolo: l.sigueSolo, workers: workersVivos?.get(l.id) ?? 0, cola: 0 });

/** Los que dejaron de responder y tienen algo que decir, en el orden de la lista. Uno que terminó pero sigue solo o con workers vivos, no: todavía no es la vuelta de nadie. */
export const esperan = (ls: readonly Lider[], workersVivos?: ReadonlyMap<string, number>): Lider[] =>
  ls.filter((l) => l.espera && l.vivo && !l.caido && !(l.espera.motivo === "listo" && !esTerminoTodo(l, workersVivos)));

/** De ésos, los que necesitan a la persona: piden o preguntan algo, o se cortaron. Uno que terminó, no. */
export const necesitan = (ls: readonly Lider[], workersVivos?: ReadonlyMap<string, number>): Lider[] => esperan(ls, workersVivos).filter((l) => l.espera!.motivo !== "listo");

/** Cuándo se abrió esta ventana. */
const ABIERTA_MS = Date.now();
/** Un turno anterior a la ventana (lo recuperado tras reiniciar) no es una novedad. El piso descarta relojes de prueba. */
const DE_ANTES = (desde: number) => desde > 1e12 && desde < ABIERTA_MS;

/**
 * A cuáles avisar con una notificación ahora: una por líder y por turno (`ya` guarda el `desde` del último aviso de cada
 * uno), sólo con el ajuste prendido y la ventana sin el foco. Lo que ya esperaba al abrir trama (`primera`) y lo que
 * apareció con la ventana a la vista no avisa: El usuario lo vio. `ya` se pone al día siempre, y olvida a los que dejaron de esperar.
 */
export function porAvisar(
  ls: readonly Lider[],
  ya: Map<string, number>,
  o: { avisar: boolean; enfocada: boolean; primera: boolean; workersVivos?: ReadonlyMap<string, number> },
): Lider[] {
  const salen: Lider[] = [];
  const siguen = new Set<string>();
  for (const l of esperan(ls, o.workersVivos)) {
    siguen.add(l.id);
    const desde = l.espera!.desde;
    if (ya.get(l.id) === desde) continue;
    ya.set(l.id, desde);
    if (o.avisar && !o.enfocada && !o.primera && !DE_ANTES(desde)) salen.push(l);
  }
  for (const id of [...ya.keys()]) if (!siguen.has(id)) ya.delete(id);
  return salen;
}
