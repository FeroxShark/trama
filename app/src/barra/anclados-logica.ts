// Los chats fijados arriba de la barra («anclados»; nada que ver con `fijadas`, la carpeta decidida). Acá sólo se separan de la
// lista, todavía sin dibujo. Puro: lo prueba `tests/anclados.test.ts`.
import type { Lider } from "../datos/contrato.ts";
import type { Arbol, Rama } from "./arbol.ts";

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
