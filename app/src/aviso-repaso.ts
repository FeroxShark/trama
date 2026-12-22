// El aviso de «hay ideas para repasar» (la pestaña «Repasar» del Tablero): como mucho uno por semana y sólo si hay más de 10. Lo manda la
// ventana de la PC, con la notificación de escritorio de siempre (en Linux y en Windows); el celular no lo repite. El interruptor (Ajustes >
// General) y la fecha del último viven en `localStorage`. Sin React ni DOM a la fuerza: lo prueba tests/aviso-repaso.test.ts.
import { semanaCumplida, tocaAvisar } from "./datos/tablero-repaso.ts";

const CLAVE = "trama:tablero:avisar-repaso";
const CLAVE_ULTIMO = "trama:tablero:aviso-repaso";
/** Lo que vuelve al tocar la notificación, en el lugar del id de un líder. */
export const SID_REPASO = "tablero:repasar";

const leer = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const guardar = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* sin almacenamiento: vale en esta sesión */
  }
};

let prendido: boolean | null = null;
const oyentes = new Set<() => void>();
/** De fábrica, prendido. */
export const avisarRepaso = (): boolean => (prendido ??= leer(CLAVE) !== "0");
export function cambiarAvisarRepaso(si: boolean) {
  prendido = si;
  guardar(CLAVE, si ? "1" : "0");
  oyentes.forEach((f) => f());
}
export const alCambiarAvisarRepaso = (f: () => void): (() => void) => (oyentes.add(f), () => void oyentes.delete(f));

let ultimo: number | null = null;
export const ultimoAviso = {
  leer: (): number | null => ultimo ?? (Number(leer(CLAVE_ULTIMO)) || null),
  guardar: (ms: number) => {
    ultimo = ms;
    guardar(CLAVE_ULTIMO, String(ms));
  },
};

const DIA_MS = 86_400_000;

/**
 * Una vuelta del reloj: si está prendido y pasó la semana, cuenta las ideas y avisa si son más de 10. Leer el tablero corre el CLI, así
 * que con pocas ideas no se vuelve a contar hasta el otro día. La fecha se guarda ANTES de avisar: si algo falla, espera a la semana que viene.
 */
export function crearAvisoRepaso(o: { prendido: () => boolean; ultimo: { leer(): number | null; guardar(ms: number): void }; contar: () => Promise<number>; notificar: (n: number) => void; ahora?: () => number }) {
  const ahora = o.ahora ?? Date.now;
  let contado = -Infinity;
  let enVuelo = false;
  return async (): Promise<boolean> => {
    if (enVuelo || !o.prendido() || !semanaCumplida(o.ultimo.leer(), ahora()) || ahora() - contado < DIA_MS) return false;
    enVuelo = true;
    try {
      const n = await o.contar();
      contado = ahora();
      // Se vuelve a mirar todo: mientras contaba se pudo apagar.
      if (!tocaAvisar({ prendido: o.prendido(), n, ultimo: o.ultimo.leer(), ahora: ahora() })) return false;
      o.ultimo.guardar(ahora());
      o.notificar(n);
      return true;
    } catch {
      return false;
    } finally {
      enVuelo = false;
    }
  };
}
