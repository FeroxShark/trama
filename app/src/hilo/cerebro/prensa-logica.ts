// Los momentos de la prensa (LogoPrensa.tsx), sin React ni DOM: `tests/prensa.test.ts`. Sólo se muestra un final que se vio
// empezar: entrar a un chat que ya compactaba lo muestra en el ciclo y uno que ya había terminado no repite nada.

/** Cómo terminó la compactación número `n` de esta charla (`n` sube con cada una que termina). Los tokens, si el motor los dio. */
export type Compactado = { n: number; ok: boolean; antes: number | null; despues: number | null };

export type FasePrensa = "logo" | "entra" | "compacta" | "ok" | "mal" | "vuelve" | "vmal" | "suelta";
/** De qué forma venía el logo. */
export type DesdePrensa = "logo" | "cerebro" | "consola";
export type Prensa = {
  fase: FasePrensa;
  desde: DesdePrensa;
  /** El número de la última terminada antes de empezar ésta; `null`: no se sabía (no se le puede atribuir ninguna). */
  base: number | null;
  /** Cómo cierra al terminar el ciclo: un resultado, `"suelta"` (la marca se fue sola) o `null` (sigue). */
  cierre: Compactado | "suelta" | null;
  /** Ya mostró su final y la marca sigue puesta: no vuelve a empezar hasta que se vaya. */
  agotada?: boolean;
};

export const prensaInicial = (compactando: boolean, resultado: Compactado | null): Prensa => ({ fase: compactando ? "compacta" : "logo", desde: "logo", base: resultado?.n ?? null, cierre: null });

/** Lo que cambió afuera. Devuelve el mismo objeto si no mueve nada. */
export function pasoPrensa(p: Prensa, compactando: boolean, resultado: Compactado | null, desde: DesdePrensa = "logo"): Prensa {
  if (p.fase === "logo") {
    if (!compactando) return p.agotada ? { ...p, agotada: false } : p;
    return p.agotada ? p : { fase: "entra", desde, base: resultado?.n ?? null, cierre: null };
  }
  if (p.fase !== "entra" && p.fase !== "compacta") return p;
  const nuevo = resultado && p.base !== null && resultado.n > p.base ? resultado : null;
  const cierre = nuevo ?? (compactando ? null : "suelta");
  return cierre === p.cierre ? p : { ...p, cierre };
}

/** Terminó la animación de una fase (en `compacta`: cerró el ciclo con un `cierre` esperando). */
export function finPrensa(p: Prensa, fase: FasePrensa): Prensa {
  if (fase !== p.fase) return p;
  if (fase === "entra") return { ...p, fase: "compacta" };
  if (fase === "compacta") return p.cierre === null ? p : { ...p, fase: p.cierre === "suelta" ? "suelta" : p.cierre.ok ? "ok" : "mal" };
  if (fase === "ok") return { ...p, fase: "vuelve" };
  if (fase === "mal") return { ...p, fase: "vmal" };
  return { fase: "logo", desde: "logo", base: null, cierre: null, agotada: true };
}

/** El antes y el después en miles, sólo si el motor dio los dos. */
export function antesYDespues(r: Compactado | "suelta" | null): { antes: number; despues: number } | null {
  if (!r || r === "suelta" || !r.ok || r.antes === null || r.despues === null) return null;
  return { antes: Math.max(1, Math.round(r.antes / 1000)), despues: Math.max(1, Math.round(r.despues / 1000)) };
}
