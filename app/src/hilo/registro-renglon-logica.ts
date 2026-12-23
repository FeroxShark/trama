// Las cuentas del renglón del Registro en el chat (RegistroRenglon.tsx): qué llegó por `registro:chat`, entre qué mensajes va cada
// cosa y qué dice. Puro: lo prueba `tests/registro-renglon.test.ts`.
import type { RenglonChat, TipoCambio } from "../../electron/registro-contrato.ts";
import { anotar, seguir, type Seguidor, type Zona } from "./seguir.ts";

const TIPOS: readonly string[] = ["nuevo", "arreglo", "aspecto", "seguridad", "sistema", "textos"];

/** Lo que llega por el canal, sin validar: lo que no tiene la forma se ignora. Queda lo más viejo primero. */
export function leerRenglones(x: unknown): RenglonChat[] {
  if (!Array.isArray(x)) return [];
  return x
    .flatMap((r: Partial<RenglonChat> | null): RenglonChat[] => {
      if (!r || typeof r.ts !== "number" || !Number.isFinite(r.ts) || typeof r.corrida !== "string" || typeof r.proyecto !== "string") return [];
      return [
        {
          ts: r.ts,
          corrida: r.corrida,
          proyecto: r.proyecto,
          tipo: typeof r.tipo === "string" && TIPOS.includes(r.tipo) ? (r.tipo as TipoCambio) : null,
          frase: typeof r.frase === "string" && r.frase.trim() ? r.frase.trim() : null,
          asuntos: Array.isArray(r.asuntos) ? r.asuntos.filter((a): a is string => typeof a === "string" && !!a.trim()) : [],
          commits: typeof r.commits === "number" && r.commits > 0 ? Math.floor(r.commits) : 0,
          revertido: r.revertido === true,
        },
      ];
    })
    .sort((a, b) => a.ts - b.ts);
}

/** Un lugar de la conversación (un `Item`) y a qué hora empezó (ms; `null` si no se sabe). */
export type Lugar = { key: string; ts: number | null };

/** La key de lo que va antes del primer mensaje. */
export const AL_PRINCIPIO = "";

/**
 * Cada renglón va después del último mensaje que empezó antes que él (un turno largo lo lleva al pie, aunque se haya integrado a la
 * mitad). Los que caen en el mismo lugar quedan juntos. Uno anterior a todo lo cargado va al principio, salvo que falte pedir la
 * página de antes (`hayAnteriores`): su lugar está ahí. Sin mensajes no se muestra ninguno.
 */
export function ubicar(lugares: readonly Lugar[], renglones: readonly RenglonChat[], hayAnteriores: boolean): Map<string, RenglonChat[]> {
  const out = new Map<string, RenglonChat[]>();
  if (!lugares.length) return out;
  for (const r of renglones) {
    let key: string | null = null;
    for (const l of lugares) if (l.ts !== null && l.ts <= r.ts) key = l.key;
    if (key === null) {
      if (hayAnteriores) continue;
      key = AL_PRINCIPIO;
    }
    const grupo = out.get(key);
    if (grupo) grupo.push(r);
    else out.set(key, [r]);
  }
  return out;
}

/** La hora de cada item: la del mensaje que lo abre (su key es `m<i>`). */
export function lugaresDe(items: readonly { key: string }[], mensajes: readonly { i: number; ts: string | null }[]): Lugar[] {
  const horas = new Map(mensajes.map((m) => [`m${m.i}`, m.ts ? Date.parse(m.ts) : NaN]));
  return items.map((x) => {
    const t = horas.get(x.key);
    return { key: x.key, ts: t !== undefined && Number.isFinite(t) ? t : null };
  });
}

/** Qué se muestra de un renglón: la frase del worker; si no hay, el primer asunto y cuántos commits más trajo. */
export function textoDe(r: RenglonChat): { texto: string | null; mas: number } {
  if (r.frase) return { texto: r.frase, mas: 0 };
  const primero = r.asuntos[0] ?? null;
  return { texto: primero, mas: primero ? Math.max(0, r.commits - 1) : 0 };
}

/** Lo que dice la línea cerrada de un grupo: los proyectos y los tipos sin repetir, y cuántos se revirtieron. */
export function resumen(grupo: readonly RenglonChat[]): { proyectos: string[]; tipos: (TipoCambio | null)[]; revertidos: number } {
  return {
    proyectos: [...new Set(grupo.map((r) => r.proyecto))],
    tipos: [...new Set(grupo.map((r) => r.tipo))],
    revertidos: grupo.filter((r) => r.revertido).length,
  };
}

/** Para no repintar el chat cuando el canal contesta lo mismo. */
export const firmaRenglones = (rs: readonly RenglonChat[]) => JSON.stringify(rs);

type Caja = { readonly isConnected: boolean; getClientRects(): { readonly length: number }; getBoundingClientRect(): { top: number; bottom: number } };
export type ZonaChat = Zona & { getBoundingClientRect(): { top: number }; readonly firstElementChild: { readonly children: ArrayLike<Caja> } | null };

/** Cambia lo que hay en el chat sin correr lo que se está leyendo: pegado al fondo sigue pegado; si no, lo primero a la vista se queda donde está. */
export function sinMover(z: ZonaChat | null, seg: Seguidor, cambio: () => void) {
  if (!z || seg.pegado) {
    cambio();
    if (z) seguir(z, seg);
    return;
  }
  const arriba = z.getBoundingClientRect().top;
  const ancla = Array.from(z.firstElementChild?.children ?? []).find((n) => n.getClientRects().length > 0 && n.getBoundingClientRect().bottom > arriba);
  const antes = ancla?.getBoundingClientRect().top ?? 0;
  cambio();
  if (ancla?.isConnected) z.scrollTop += ancla.getBoundingClientRect().top - antes;
  anotar(z, seg);
}
