// Guardar sin perder: una escritura por vez y, si falla, se reintenta sola, cada vez más espaciado. Sin imports: lo usan módulos puros.

/** La espera antes del primer reintento, y hasta dónde crece. */
export const REINTENTO_MS = 1000;
export const REINTENTO_TOPE_MS = 60_000;

export type OpcionesReintento = {
  /** Cuánto se espera antes del primer reintento; se duplica hasta `REINTENTO_TOPE_MS`. */
  reintento?: number;
  /** Cada intento que falla (para el registro). */
  fallo?: (e: unknown) => void;
  /** Volvió a escribir después de haber fallado. */
  recuperado?: () => void;
  /** `false`: cada pedido escribe por su cuenta y sabe cómo le fue a él (por defecto se juntan los que esperan turno). */
  juntar?: boolean;
};

/** Los guardados pedidos y sin terminar, también los que esperan turno: al cerrar hay que esperarlos (`esperarEscrituras`, pa.ts). */
const pedidos = new Set<Promise<unknown>>();
export const guardadosEnCurso = (): Promise<unknown>[] => [...pedidos];

/**
 * `escribir` lee lo que hay que guardar al empezar, así un reintento lleva lo último. Las escrituras van de a una y en orden;
 * las que se piden mientras tanto salen juntas en la próxima. No rechaza nunca: `false` es que no se pudo y queda el reintento.
 */
export function guardadoSeguro(escribir: () => Promise<unknown>, o: OpcionesReintento = {}): () => Promise<boolean> {
  let reintento: ReturnType<typeof setTimeout> | null = null;
  let demora = 0;
  let cadena: Promise<unknown> = Promise.resolve();
  let proxima: Promise<boolean> | null = null;
  function escrito() {
    if (reintento) clearTimeout(reintento);
    reintento = null;
    if (!demora) return;
    demora = 0;
    o.recuperado?.();
  }
  function reintentar(e: unknown) {
    o.fallo?.(e);
    if (reintento) return;
    demora = Math.min(demora ? demora * 2 : (o.reintento ?? REINTENTO_MS), REINTENTO_TOPE_MS);
    reintento = setTimeout(() => {
      reintento = null;
      void guardar();
    }, demora);
    (reintento as { unref?: () => void }).unref?.();
  }
  const guardar = (): Promise<boolean> => {
    if (proxima && o.juntar !== false) return proxima;
    const p = cadena.then(() => {
      proxima = null;
      return escribir();
    }).then(
      () => (escrito(), true),
      (e) => (reintentar(e), false),
    );
    proxima = p;
    cadena = p;
    pedidos.add(p);
    const listo = () => void pedidos.delete(p);
    p.then(listo, listo);
    return p;
  };
  return guardar;
}

/** Como `guardadoSeguro`, pero quien pidió guardar recibe la falla (y el reintento queda igual). */
export function conReintento(escribir: () => Promise<unknown>, o: OpcionesReintento = {}): () => Promise<void> {
  let falla: unknown;
  const guardar = guardadoSeguro(escribir, { ...o, juntar: false, fallo: (e) => ((falla = e), o.fallo?.(e)) });
  return async () => {
    if (!(await guardar())) throw falla;
  };
}

/** `conReintento` para quien entrega el texto ya armado: se escribe siempre el último que llegó. */
export function textoConReintento(escribir: (texto: string) => Promise<unknown>, o: OpcionesReintento = {}): (texto: string) => Promise<void> {
  let ultimo = "";
  const guardar = conReintento(() => escribir(ultimo), o);
  return (texto) => {
    ultimo = texto;
    return guardar();
  };
}
