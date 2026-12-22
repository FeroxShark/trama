// El aviso de que un agente tocó el archivo señuelo (electron/senuelo.ts): el hook lo anota en los eventos de salud y la ventana de la PC lo muestra
// con la notificación de escritorio de siempre (Linux y Windows). Sin React: lo prueba tests/senuelo.test.ts.

export type Senuelo = { t: number; sid: string; abrir: string; worker: boolean; proyecto: string; corrida: string };

const CLAVE = "trama:senuelo:ultimo";
const texto = (x: unknown): string => (typeof x === "string" ? x : "");

/** Los eventos de señuelo posteriores a `desde`, del más viejo al más nuevo (lo demás de la lista no importa). */
export function senuelosNuevos(eventos: unknown, desde: number): Senuelo[] {
  if (!Array.isArray(eventos)) return [];
  return eventos
    .filter((e): e is Record<string, unknown> => !!e && typeof e === "object" && (e as { tipo?: unknown }).tipo === "senuelo" && typeof (e as { t?: unknown }).t === "number")
    .map((e) => ({ t: e.t as number, sid: texto(e.sid), abrir: texto(e.abrir), worker: e.worker === true, proyecto: texto(e.proyecto), corrida: texto(e.corrida) }))
    .filter((e) => e.t > desde)
    .sort((a, b) => a.t - b.t);
}

/** Mira una vez y avisa lo nuevo. Lo último avisado queda guardado: reabrir la ventana no lo repite, y lo que pasó con ella cerrada sí sale. */
export function crearAvisoSenuelo(o: { leer: () => Promise<unknown>; notificar: (e: Senuelo) => void; almacen?: Pick<Storage, "getItem" | "setItem"> }) {
  let ultimo = 0;
  return async (): Promise<void> => {
    try {
      ultimo = Math.max(ultimo, Number(o.almacen?.getItem(CLAVE)) || 0);
    } catch {
      /* sin almacenamiento: vale en esta sesión */
    }
    const nuevos = senuelosNuevos(await o.leer().catch(() => []), ultimo);
    if (!nuevos.length) return;
    ultimo = nuevos.at(-1)!.t;
    try {
      o.almacen?.setItem(CLAVE, String(ultimo));
    } catch {
      /* ídem */
    }
    // Una notificación por sesión, no una por intento.
    for (const e of new Map(nuevos.map((n) => [n.sid || n.corrida, n])).values()) o.notificar(e);
  };
}
