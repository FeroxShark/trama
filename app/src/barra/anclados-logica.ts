// Los chats fijados arriba de la barra («anclados»; nada que ver con `fijadas`, la carpeta decidida): cómo se separan de la lista y
// qué estado dice su renglón (los dibuja `Fijados.tsx`). Puro: lo prueba `tests/anclados.test.ts`.
import type { Lider } from "../datos/contrato.ts";
import { workerVivo } from "./activas.ts";
import { atencionItem, estadoLider, type Arbol, type EstadoLider, type Rama } from "./arbol.ts";

export type Anclado = {
  lider: Lider;
  /** La carpeta donde la lista lo mostraría (la del árbol). */
  proyecto: string;
  /** Con sus workers: se van con él, igual que en «Calientes». */
  rama: Rama;
};

/**
 * Los fijados que están en el árbol, en el orden en que se fijaron (`anclados`, de `nombres.json`), y el árbol sin ellos, para que un
 * chat no salga dos veces. Uno que no está (archivado, borrado o todavía sin cargar) no se muestra; acá nunca se lo suelta.
 */
export function separarAnclados(arbol: Arbol, anclados: readonly string[]): { anclados: Anclado[]; resto: Arbol } {
  if (!anclados.length) return { anclados: [], resto: arbol };
  const buscados = new Set(anclados);
  const hallados = new Map<string, Anclado>();
  const sin = (rs: Rama[], proyecto: (l: Lider) => string) =>
    rs.filter((r) => {
      const l = r.lider;
      if (!l || !buscados.has(l.id)) return true;
      if (!hallados.has(l.id)) hallados.set(l.id, { lider: l, proyecto: proyecto(l), rama: r });
      return false;
    });
  const carpetas = arbol.carpetas.map((c) => {
    const de = () => c.proyecto;
    return { ...c, ramas: sin(c.ramas, de), espera: sin(c.espera, de), dormidos: sin(c.dormidos, de) };
  });
  const activas = sin(arbol.activas, (l) => l.proyecto);
  if (!hallados.size) return { anclados: [], resto: arbol };
  return { anclados: anclados.flatMap((sid) => hallados.get(sid) ?? []), resto: { ...arbol, activas, carpetas } };
}

/**
 * El estado que dice el renglón de un fijado; null es quieto (dice hace cuánto). Sus workers no se listan arriba, así que lo que
 * les pase se dice acá: uno en marcha es «Corriendo» y uno que pide una decisión, «Te necesita».
 */
export function estadoFijado(rama: Rama, resueltos?: ReadonlySet<string>): EstadoLider | null {
  const l = rama.lider!;
  if (l.caido) return null;
  const vivos = rama.vivas.filter((it) => workerVivo({ estado: it.estado, en_cola: it.h.en_cola, espera_cupo: it.h.espera_cupo })).length;
  const propio = estadoLider(l, vivos);
  if (propio === "espera" || propio === "corto") return propio;
  return rama.vivas.some((it) => atencionItem(it, resueltos) === "decision") ? "espera" : propio;
}
