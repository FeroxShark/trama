// La isla «Anteriores» de la barra (`ListaPlana.tsx`), sin React: los chats que no están en «Calientes», planos (sin cabeceras de proyecto),
// en el orden que dice el selector «Recientes / A-Z / Por proyecto». Pura: la prueba `tests/lista-plana.test.ts`.
import type { Orden } from "../datos/contrato.ts";
import { fin, normal, recienteLider, type Carpeta, type Item, type Rama } from "./arbol.ts";
import { modoOrden } from "./orden.ts";
import type { Recientes } from "./recientes.ts";

/** Un chat de la isla: la rama de un líder o, sin líder, un worker suelto de su carpeta (una entrada por worker, con una rama de sólo ése). */
export type EntradaPlana = {
  clave: string;
  proyecto: string;
  rama: Rama;
  /** Lo último que pasó (epoch s): ordena en «Recientes». */
  reciente: number;
  /** Cómo se llama el chat: ordena en «A-Z». */
  nombre: string;
};

const reciente = (r: Rama, recientes?: Recientes): number =>
  r.lider ? recienteLider(r.lider, { recientes }) : Math.max(0, ...r.vivas.map((it) => fin(it.h)));

const nombreDe = (r: Rama): string => r.lider?.nombre || r.vivas[0]?.h.titulo || r.vivas[0]?.h.tarea || "";

/**
 * Los chats de la lista, planos. `carpetas` es lo que dejan los filtros (el estado, el proyecto) y sin los chats de «Calientes»
 * (`sinCalientes`): acá no se repite ninguno. En «Recientes» y «Por proyecto» (que después agrupa con `gruposPlanos`) va primero lo último que se usó; en «A-Z», por nombre sin mayúsculas ni
 * tildes; a igual, por clave, para que no salten. Lo movido a mano dentro de un proyecto no rige en la lista plana (se ve al elegir el
 * proyecto en la bandeja).
 */
export function entradasPlanas(carpetas: readonly Carpeta[], orden?: Orden, recientes?: Recientes): EntradaPlana[] {
  const vistas = new Set<string>();
  const out: EntradaPlana[] = [];
  for (const c of carpetas)
    for (const rama of [...c.ramas, ...c.espera, ...c.dormidos]) {
      if (!rama.lider) {
        // Cada worker suelto es un chat: un renglón suyo, no uno por carpeta.
        for (const it of rama.vivas) {
          const clave = `suelto:${it.h.id}`;
          if (vistas.has(clave)) continue;
          vistas.add(clave);
          const sola: Rama = { ...rama, clave, vivas: [it], viejas: [] };
          out.push({ clave, proyecto: c.proyecto, rama: sola, reciente: fin(it.h), nombre: nombreDe(sola) });
        }
        continue;
      }
      if (vistas.has(rama.clave)) continue;
      vistas.add(rama.clave);
      out.push({ clave: rama.clave, proyecto: c.proyecto, rama, reciente: reciente(rama, recientes), nombre: nombreDe(rama) });
    }
  const porClave = (a: EntradaPlana, b: EntradaPlana) => (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0);
  if (modoOrden(orden) === "az")
    return out.sort((a, b) => {
      const x = normal(a.nombre);
      const y = normal(b.nombre);
      return x < y ? -1 : x > y ? 1 : porClave(a, b);
    });
  return out.sort((a, b) => b.reciente - a.reciente || porClave(a, b));
}

/** Cuántos chats cuenta el título «Anteriores N»: uno por entrada. */
export const totalPlanas = (e: readonly EntradaPlana[]): number => e.length;

/** Un proyecto de «Por proyecto» con sus chats. */
export type GrupoPlano = { proyecto: string; entradas: EntradaPlana[] };

/** La clave con la que se recuerda el pliegue de un grupo, junto a la de los proyectos (`aperturas`); sin nada, abierto. */
export const claveGrupo = (proyecto: string): string => `anteriores:${proyecto}`;

/**
 * Las entradas agrupadas por proyecto, respetando el orden en que vienen: con las de `entradasPlanas` (lo más reciente primero) quedan
 * los proyectos por su chat más reciente y, adentro, los chats por recencia.
 */
export function gruposPlanos(entradas: readonly EntradaPlana[]): GrupoPlano[] {
  const grupos = new Map<string, EntradaPlana[]>();
  for (const e of entradas) {
    const g = grupos.get(e.proyecto);
    if (g) g.push(e);
    else grupos.set(e.proyecto, [e]);
  }
  return [...grupos].map(([proyecto, suyas]) => ({ proyecto, entradas: suyas }));
}

/**
 * Las filas que el teclado recorre en la isla, en el orden en que se dibujan: los workers a la vista de cada chat (menos los que van plegados
 * en su línea resumen) y, si están abiertos, los cerrados que siguen debajo. Con `grupoPlegado` (modo «Por proyecto») el orden es el de
 * los grupos, y uno plegado no entra.
 */
export function filasVisiblesPlanas(entradas: readonly EntradaPlana[], cerrados: readonly Item[], verCerrados: boolean, plegados: (r: Rama) => boolean = () => false, grupoPlegado?: (proyecto: string) => boolean): Item[] {
  const dibujadas = grupoPlegado ? gruposPlanos(entradas).flatMap((g) => (grupoPlegado(g.proyecto) ? [] : g.entradas)) : entradas;
  const out = dibujadas.flatMap((e) => (plegados(e.rama) ? [] : e.rama.vivas));
  if (verCerrados) out.push(...cerrados);
  return out;
}
