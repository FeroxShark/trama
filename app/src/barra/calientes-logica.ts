// El bloque «Calientes» de la barra (`Calientes.tsx`, arriba de la lista de chats): qué chats entran y en qué orden. Puro: lo prueba
// `tests/calientes.test.ts`. Un chat caliente sale de su proyecto en la lista y vive sólo en el bloque (una sola vez en toda la columna),
// con sus workers adentro de su isla.
import type { Lider } from "../datos/contrato.ts";
import { cacheAplica } from "../../electron/cache.ts";
import { atencionItem, liderEspera, type Arbol, type Carpeta, type Item } from "./arbol.ts";
import { workerVivo } from "./activas.ts";

/** Por qué un chat es caliente: te espera, corre (él, sus subagentes o sus workers) o su caché sigue tibio. En ese orden de prioridad. */
export type EstadoCaliente = "espera" | "corre" | "tibia";

export type Caliente = {
  lider: Lider;
  /** La carpeta donde la lista lo mostraría (la del árbol). */
  proyecto: string;
  estado: EstadoCaliente;
  /** Cuándo (epoch s) vence su caché, si el motor lo informa. */
  vence: number | null;
  /** Sus workers a la vista (los que trabajan o piden algo), en el orden del árbol. */
  workers: readonly Item[];
};

const RANGO: Record<EstadoCaliente, number> = { espera: 0, corre: 1, tibia: 2 };

/**
 * ¿Es caliente? Un chat sin proceso (`caido`) no. Si te espera, lo es; si corre, también; y si no, mientras su caché siga tibio
 * (`cacheAplica`: los motores que no informan vencimiento —Codex, Gemini, OpenCode— cuentan sólo si esperan o corren).
 */
export function estadoCaliente(l: Lider, vivos: number, ahora: number): EstadoCaliente | null {
  if (l.caido) return null;
  if (liderEspera(l)) return "espera";
  if (l.ocupado || (l.subagentes ?? 0) > 0 || vivos > 0) return "corre";
  if (cacheAplica(l.modelo) && l.cache_vence != null && l.cache_vence > ahora) return "tibia";
  return null;
}

const porId = (a: Caliente, b: Caliente) => (a.lider.id < b.lider.id ? -1 : a.lider.id > b.lider.id ? 1 : 0);

/** Primero los que esperan (el que espera hace más, primero), después los que corren (lo último movido, primero), después los tibios (el que se enfría antes, primero). */
function comparar(a: Caliente, b: Caliente): number {
  if (a.estado !== b.estado) return RANGO[a.estado] - RANGO[b.estado];
  const d =
    a.estado === "espera"
      ? (a.lider.espera?.desde ?? 0) - (b.lider.espera?.desde ?? 0)
      : a.estado === "corre"
        ? b.lider.actividad - a.lider.actividad
        : (a.vence ?? 0) - (b.vence ?? 0);
  return d || porId(a, b);
}

/**
 * Los chats calientes del árbol que se ve (ya filtrado por proyecto y por estado: lo que el filtro saca, acá tampoco está). Cada chat
 * una sola vez, aunque aparezca en dos pliegues de su carpeta.
 */
export function calientesDe(carpetas: readonly Carpeta[], ahora: number): Caliente[] {
  const visto = new Set<string>();
  const out: Caliente[] = [];
  for (const c of carpetas) {
    for (const r of [...c.ramas, ...c.espera, ...c.dormidos]) {
      const l = r.lider;
      if (!l || visto.has(l.id)) continue;
      visto.add(l.id);
      const vivos = r.vivas.filter((it) => workerVivo({ estado: it.estado, en_cola: it.h.en_cola })).length;
      const estado = estadoCaliente(l, vivos, ahora);
      if (estado) out.push({ lider: l, proyecto: c.proyecto, estado, vence: l.cache_vence, workers: r.vivas });
    }
  }
  return out.sort(comparar);
}

/** El árbol sin los chats que ya están en «Calientes»: así ninguno se repite en la lista de abajo. */
export function sinCalientes(a: Arbol, calientes: readonly Pick<Caliente, "lider">[]): Arbol {
  if (!calientes.length) return a;
  const ids = new Set(calientes.map((c) => c.lider.id));
  const sin = (rs: Carpeta["ramas"]) => rs.filter((r) => !r.lider || !ids.has(r.lider.id));
  return { ...a, carpetas: a.carpetas.map((c) => ({ ...c, ramas: sin(c.ramas), espera: sin(c.espera), dormidos: sin(c.dormidos) })) };
}

/** Un chat suelto (sin líder: lo lanzó el usuario o su líder ya no está) que espera una decisión del dueño o corre: va arriba, con los calientes. */
export type Suelto = { item: Item; proyecto: string; estado: "espera" | "corre" };

/**
 * Los chats sueltos calientes: los que esperan al dueño (los que cuenta la píldora «Te necesita»; el que espera hace más, primero) y, después, los
 * que corren (el que arrancó último, primero). `resueltos`: lo que ya se contestó o se vio y no cuenta (`atencion-vigente.ts`). Sólo lo que está a
 * la vista (`vivas`) de una rama sin líder; uno en cola no corre todavía y se queda abajo.
 */
export function sueltosCalientes(carpetas: readonly Carpeta[], resueltos?: ReadonlySet<string>): Suelto[] {
  const visto = new Set<string>();
  const out: Suelto[] = [];
  for (const c of carpetas)
    for (const r of [...c.ramas, ...c.espera, ...c.dormidos]) {
      if (r.lider) continue;
      for (const item of r.vivas) {
        if (visto.has(item.h.id)) continue;
        const estado = atencionItem(item, resueltos) === "decision" ? "espera" : item.estado === "trabajando" && !item.h.en_cola ? "corre" : null;
        if (!estado) continue;
        visto.add(item.h.id);
        out.push({ item, proyecto: c.proyecto, estado });
      }
    }
  const porId = (a: Suelto, b: Suelto) => (a.item.h.id < b.item.h.id ? -1 : 1);
  return out.sort((a, b) =>
    a.estado !== b.estado ? (a.estado === "espera" ? -1 : 1) : a.estado === "espera" ? a.item.h.inicio - b.item.h.inicio || porId(a, b) : b.item.h.inicio - a.item.h.inicio || porId(a, b),
  );
}

/** El árbol sin los sueltos que ya están arriba: así no se repiten en la lista de abajo. */
export function sinSueltos(a: Arbol, sueltos: readonly Suelto[]): Arbol {
  if (!sueltos.length) return a;
  const ids = new Set(sueltos.map((s) => s.item.h.id));
  const sin = (rs: Carpeta["ramas"]) => rs.map((r) => (r.lider || !r.vivas.some((it) => ids.has(it.h.id)) ? r : { ...r, vivas: r.vivas.filter((it) => !ids.has(it.h.id)) }));
  return { ...a, carpetas: a.carpetas.map((c) => ({ ...c, ramas: sin(c.ramas), espera: sin(c.espera), dormidos: sin(c.dormidos) })) };
}

/** Los workers que el teclado recorre en el bloque: los de las islas que no están plegadas, en el orden en que se ven. */
export function workersRecorribles(calientes: readonly Caliente[], plegados: ReadonlySet<string>, sueltos: readonly Suelto[] = []): Item[] {
  return [...calientes.flatMap((c) => (plegados.has(c.lider.id) ? [] : [...c.workers])), ...sueltos.map((s) => s.item)];
}

/** Lo que le queda al caché, en horas y minutos enteros (`r` en segundos). */
export function quedan(r: number): { h: number; m: number } {
  const m = Math.max(0, Math.floor(r / 60));
  return { h: Math.floor(m / 60), m: m % 60 };
}
