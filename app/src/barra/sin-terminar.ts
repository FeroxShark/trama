// Lo que no terminó (falló, se paró o murió) y no le pide nada a nadie: sale de la vista y se junta en un renglón. Sin líder vivo, al final de su
// proyecto («3 no terminaron»); bajo un líder vivo, lo maneja él: una línea «N fallaron» debajo. Lo plegado no prende contadores ni marcas, porque
// deja de estar en `vivas` y `viejas`. Puro: lo prueba `tests/sin-terminar.test.ts`.
import { tituloTarea } from "../../electron/titulo-tarea.ts";
import type { Hilo } from "../datos/contrato.ts";
import { activo, atencionItem, dejoRama, esperaInfo, faltaVencida, fin, noTermino, type Arbol, type Carpeta, type Item, type Rama } from "./arbol.ts";

/** Lo que espera una respuesta de la persona: nunca se pliega ni se junta. */
export const pideRespuesta = (it: Item): boolean => it.estado === "decision" || esperaInfo(it) || it.h.estado === "decision";

/** No terminó: murió, lo pararon, entregó fallado o frenó y nadie le contestó. Una rama vieja con commits que se ofrece para integrar no entra. */
export const noTerminado = (it: Item): boolean => !activo(it) && !pideRespuesta(it) && (it.estado === "murio" || faltaVencida(it) || (noTermino(it) && !dejoRama(it)));

export type Apartado = { arbol: Arbol; porProyecto: ReadonlyMap<string, Item[]>; porLider: ReadonlyMap<string, Item[]> };

const ultimoPrimero = (a: Item, b: Item) => fin(b.h) - fin(a.h);
export const SIN_APARTAR = { porProyecto: new Map<string, Item[]>(), porLider: new Map<string, Item[]>() };

/** `resueltos` (`atencion-vigente.ts`): bajo un líder vivo, un fallo ya visto o relanzado no vuelve a contarse en su línea. */
export function apartar(a: Arbol, resueltos?: ReadonlySet<string>): Apartado {
  const porProyecto = new Map<string, Item[]>();
  const porLider = new Map<string, Item[]>();
  const carpetas = a.carpetas.map((c): Carpeta => {
    const ver = (r: Rama): Rama => {
      const lider = r.tipo === "lider" && r.lider && !r.lider.caido ? r.lider.id : null;
      const sale = lider ? (it: Item) => !pideRespuesta(it) && (faltaVencida(it) || atencionItem(it, resueltos) === "fallo") : noTerminado;
      const fuera = [...r.vivas, ...r.viejas].filter(sale);
      if (!fuera.length) return r;
      if (lider) porLider.set(lider, fuera.sort(ultimoPrimero));
      else porProyecto.set(c.proyecto, [...(porProyecto.get(c.proyecto) ?? []), ...fuera].sort(ultimoPrimero));
      const queda = (it: Item) => !sale(it);
      return { ...r, vivas: r.vivas.filter(queda), viejas: r.viejas.filter(queda), ...(lider ? { fallidos: fuera } : null) };
    };
    return { ...c, ramas: c.ramas.map(ver), espera: c.espera.map(ver), dormidos: c.dormidos.map(ver) };
  });
  return { arbol: { ...a, carpetas }, porProyecto, porLider };
}

export const tituloDeCorrida = (h: Pick<Hilo, "titulo" | "tarea">): string => (h.titulo || tituloTarea(h.tarea) || h.tarea).replace(/\s+/g, " ").trim();

/** Varias corridas con el mismo título, juntas en el lugar de la primera. Lo que pide una respuesta va siempre suelto. */
export function juntar<T>(xs: readonly T[], item: (x: T) => Item): { clave: string; titulo: string; de: T[] }[] {
  const grupos = new Map<string, { clave: string; titulo: string; de: T[] }>();
  for (const x of xs) {
    const it = item(x);
    const titulo = tituloDeCorrida(it.h);
    const clave = pideRespuesta(it) || !titulo ? `id:${it.h.id}` : `t:${titulo}`;
    const g = grupos.get(clave);
    if (g) g.de.push(x);
    else grupos.set(clave, { clave, titulo, de: [x] });
  }
  return [...grupos.values()];
}
