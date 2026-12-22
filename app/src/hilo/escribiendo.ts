// Le dice al motor en qué chats hay algo escrito sin mandar en ESTA vista: no compacta un chat quieto mientras alguien le está escribiendo
// (electron/compacta-quieto.ts). Los borradores de la ventana de esa máquina ya están en su disco; los del celular y los de la ventana de
// otra máquina, no: por eso lo dice cada vista. Sólo el cambio (empezó, terminó) y, mientras siga algo escrito, cada tanto otra vez: el motor
// pudo reiniciarse. Nunca viaja el texto. Lo prueba tests/escribiendo.test.ts.

/** Desde el último cambio hasta avisar: teclear seguido es un solo aviso. */
export const DEMORA_MS = 800;
/** Cada cuánto se repite mientras quede algo escrito. */
export const REPETIR_MS = 10 * 60_000;
const LIDER = "lider:";

export type Deps = {
  /** Las cajas con algo escrito o adjunto (la clave de cada una). */
  claves: () => Iterable<string>;
  decir: (sid: string, hay: boolean) => void;
  poner: (ms: number, f: () => void) => unknown;
  soltar: (reloj: unknown) => void;
};

/** Devuelve lo que hay que llamar con cada cambio de un borrador o un adjunto. */
export function crearEscribiendo(d: Deps): () => void {
  let dichos = new Set<string>();
  let demora: unknown = null;
  let repetir: unknown = null;
  const mirar = (todo: boolean) => {
    const hay = new Set([...d.claves()].flatMap((c) => (c.startsWith(LIDER) ? [c.slice(LIDER.length)] : [])));
    for (const sid of dichos) if (!hay.has(sid)) d.decir(sid, false);
    for (const sid of hay) if (todo || !dichos.has(sid)) d.decir(sid, true);
    dichos = hay;
    if (repetir !== null) d.soltar(repetir);
    repetir = hay.size
      ? d.poner(REPETIR_MS, () => {
          repetir = null;
          mirar(true);
        })
      : null;
  };
  return () => {
    if (demora !== null) d.soltar(demora);
    demora = d.poner(DEMORA_MS, () => {
      demora = null;
      mirar(false);
    });
  };
}
