// Lo último que se vio de cada worker, para pintarlo en el primer cuadro al volver (después se refresca). Acotado por cantidad y
// por peso (pasos o mensajes); el último que se puso queda siempre. Puro: lo prueba `tests/recientes.test.ts`.
import type { VistaPasos } from "./pasos.ts";

export function recientes<V>(maximo: number, pesoMaximo: number, peso: (v: V) => number) {
  const m = new Map<string, V>();
  return {
    ver: (k: string): V | undefined => m.get(k),
    borrar: (k: string): boolean => m.delete(k),
    claves: (): string[] => [...m.keys()],
    poner(k: string, v: V): void {
      m.delete(k);
      m.set(k, v);
      let total = 0;
      for (const x of m.values()) total += peso(x);
      for (const [x, y] of m) {
        if (m.size <= 1 || (m.size <= maximo && total <= pesoMaximo)) break;
        m.delete(x);
        total -= peso(y);
      }
    },
  };
}

/**
 * La vista nueva sin cambiar de objeto lo que no cambió: si es la misma, la anterior entera (no se vuelve a dibujar nada); si no, los
 * pasos que siguen igual son los de antes (sus filas tampoco se vuelven a dibujar).
 */
export function reusar(antes: VistaPasos | null | undefined, nueva: VistaPasos | null): VistaPasos | null {
  if (!antes || !nueva || antes.id !== nueva.id || antes.gen !== nueva.gen) return nueva;
  const de = new Map(antes.pasos.map((p) => [p.n, p]));
  let iguales = antes.hay === nueva.hay && antes.v === nueva.v && antes.omitidos === nueva.omitidos && antes.pasos.length === nueva.pasos.length;
  const pasos = nueva.pasos.map((p, i) => {
    const q = de.get(p.n);
    const x = q && q.v === p.v && q.id === p.id ? q : p;
    if (x !== antes.pasos[i]) iguales = false;
    return x;
  });
  return iguales ? antes : { ...nueva, pasos };
}
