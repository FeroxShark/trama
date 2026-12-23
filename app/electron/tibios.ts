// Lo leído de un transcript que se deja a mano para volver sin leerlo de nuevo: acotado como las conversaciones de los líderes
// (conv-cache.ts): a lo sumo MAX_SESIONES, MAX_BYTES de transcript entre todas (las dos últimas quedan siempre) y QUIETA_MS sin uso.
import { MAX_BYTES, MAX_SESIONES, QUIETA_MS } from "./conv-cache.ts";

export function tibios<V>(o: { sesiones?: number; bytes?: number; quieta?: number } = {}) {
  const { sesiones = MAX_SESIONES, bytes: tope = MAX_BYTES, quieta = QUIETA_MS } = o;
  const m = new Map<string, { v: V; bytes: number; reloj: NodeJS.Timeout }>();
  const sacar = (k: string): V | undefined => {
    const e = m.get(k);
    if (!e) return undefined;
    clearTimeout(e.reloj);
    m.delete(k);
    return e.v;
  };
  const retenidos = () => ({ sesiones: m.size, bytes: [...m.values()].reduce((n, e) => n + e.bytes, 0) });
  return {
    sacar,
    retenidos,
    mirar: (k: string): V | undefined => m.get(k)?.v,
    /** La deja como la más usada y suelta las que sobran (por cantidad o por peso). */
    poner(k: string, v: V, peso: number): void {
      sacar(k);
      const reloj = setTimeout(() => m.delete(k), quieta);
      reloj.unref();
      m.set(k, { v, bytes: peso, reloj });
      let total = retenidos().bytes;
      for (const [x, e] of m) {
        if (m.size <= 2 || (m.size <= sesiones && total <= tope)) break;
        sacar(x);
        total -= e.bytes;
      }
    },
    vaciar(): void {
      for (const k of [...m.keys()]) sacar(k);
    },
  };
}
