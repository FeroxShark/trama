// Lo que se está cambiando de un mensaje en cola, guardado con el borrador de su chat (`Borrador.extra`). El motor retiene la cola sólo dos
// minutos si la vista no avisa (electron/cola.ts, `RETENER_MS`), y con otra app adelante el celular no avisa: el mensaje puede salir como
// estaba. Entonces lo editado pasa a la caja en vez de perderse. Lo prueba tests/cola-edicion.test.ts.
import { leerBorrador, llenarBorrador, ponerBorrador } from "./borradores";
import { unir } from "./envios-borrador";

type EnCola = { id: number; texto: string };
/** `texto`: lo del campo. `final`: cómo saldría (con sus archivos). `sin`: las imágenes sacadas. */
export type Edicion = { texto: string; final: string; sin: number[] };

const PREFIJO = "cola:";
const caja = (sid: string) => `lider:${sid}`;
const yendo = new Set<string>();

type Guardada = Edicion & { base: string };
function leer(sid: string, k: string): Guardada | null {
  try {
    const g = JSON.parse(leerBorrador(caja(sid)).extra?.[k] ?? "") as Partial<Guardada> | null;
    if (typeof g?.texto !== "string" || typeof g.final !== "string" || typeof g.base !== "string") return null;
    return { texto: g.texto, final: g.final, base: g.base, sin: Array.isArray(g.sin) ? g.sin.filter(Number.isInteger) : [] };
  } catch {
    return null;
  }
}

/** Lo que se venía cambiando de ese mensaje, o `null`. */
export function leerEdicion(sid: string, x: EnCola): Edicion | null {
  const g = leer(sid, PREFIJO + x.id);
  return g && g.base === x.texto ? { texto: g.texto, final: g.final, sin: g.sin } : null;
}

export function ponerEdicion(sid: string, x: EnCola, e: Edicion) {
  if (e.final === x.texto && !e.sin.length) return olvidarEdicion(sid, x.id);
  ponerBorrador(caja(sid), { extra: { ...leerBorrador(caja(sid)).extra, [PREFIJO + x.id]: JSON.stringify({ ...e, base: x.texto }) } });
}

export function olvidarEdicion(sid: string, id: number) {
  const { [PREFIJO + id]: esta, ...extra } = leerBorrador(caja(sid)).extra ?? {};
  if (esta !== undefined) ponerBorrador(caja(sid), { extra });
}

/** Se mandó a guardar: hasta que conteste no se sabe con qué texto salió. */
export const guardando = (sid: string, id: number, si: boolean) => void (si ? yendo.add(`${sid}:${id}`) : yendo.delete(`${sid}:${id}`));

/** Con cada cambio de la cola: lo editado de uno que ya salió pasa a la caja. Devuelve cuántos pasaron. */
export function revisarEdiciones(sid: string, lista: readonly EnCola[]): number {
  let n = 0;
  for (const k of Object.keys(leerBorrador(caja(sid)).extra ?? {})) {
    if (!k.startsWith(PREFIJO)) continue;
    const id = Number(k.slice(PREFIJO.length));
    if (yendo.has(`${sid}:${id}`)) continue;
    const g = leer(sid, k);
    const x = lista.find((y) => y.id === id);
    if (g && x?.texto === g.base) continue;
    olvidarEdicion(sid, id);
    // Roto, ya guardado (acá o en otra pestaña), o sin cambios en el texto: nada que rescatar.
    if (!g || x?.texto === g.final || g.final === g.base || !g.texto.trim()) continue;
    llenarBorrador(caja(sid), unir(leerBorrador(caja(sid)).texto, g.texto.trim()));
    n++;
  }
  return n;
}
