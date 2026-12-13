// La lógica de la lista con riel, sin React: qué marca lleva cada proyecto en la lista, qué queda a la vista con
// los filtros, cómo se resalta lo buscado y cómo se cuenta. Pura: lo prueba `tests/riel.test.ts`.
import { dondeSeVe } from "../../electron/reemplazos.ts";
import { atencionItem, compararLideres, liderEspera, normal, type Arbol, type Atencion, type Carpeta, type Item, type Rama } from "./arbol.ts";
import { modoOrden, ORDEN0, prioridadPrendida } from "./orden.ts";
import type { Orden } from "../datos/contrato.ts";
import type { Recientes } from "./recientes.ts";

const porInicio = (a: Item, b: Item) => b.h.inicio - a.h.inicio;
const ramasDe = (c: Carpeta): Rama[] => [...c.ramas, ...c.espera, ...c.dormidos];

/**
 * Lo que pide atención no se pliega: el worker que falló o pide algo queda a la vista bajo su líder (`vivas`) aunque
 * terminó. El resto, como venía: lo terminado sigue en su "N terminados".
 */
export function aRiel(a: Arbol, resueltos?: ReadonlySet<string>): Arbol {
  const ver = (r: Rama): Rama => {
    const suben = r.viejas.filter((it) => atencionItem(it, resueltos));
    if (!suben.length) return r;
    return { ...r, vivas: [...r.vivas, ...suben].sort(porInicio), viejas: r.viejas.filter((it) => !atencionItem(it, resueltos)) };
  };
  return {
    ...a,
    activas: a.activas.map(ver),
    carpetas: a.carpetas.map((c) => ({ ...c, ramas: c.ramas.map(ver), espera: c.espera.map(ver), dormidos: c.dormidos.map(ver) })),
  };
}

/** Lo peor de un proyecto: falló antes que pide; `null`, nada que mirar. */
export function atencionCarpeta(c: Carpeta, resueltos?: ReadonlySet<string>): Atencion | null {
  let pide = false;
  for (const r of ramasDe(c)) {
    if (r.lider && liderEspera(r.lider)) pide = true;
    for (const it of [...r.vivas, ...r.viejas]) {
      const at = atencionItem(it, resueltos);
      if (at === "fallo") return "fallo";
      if (at === "decision") pide = true;
    }
  }
  return pide ? "decision" : null;
}

/** Cuántos trabajan ahora en el proyecto: líderes respondiendo y workers corriendo (lo que está en cola o trabado, no). */
export const enMarcha = (c: Carpeta): number =>
  ramasDe(c).reduce((n, r) => n + (r.lider && !r.lider.caido && (r.lider.ocupado || (r.lider.subagentes ?? 0) > 0) ? 1 : 0) + [...r.vivas, ...r.viejas].filter((it) => it.estado === "trabajando" && !it.h.en_cola).length, 0);

/** El árbol que se ve filtrando por un proyecto del riel: su carpeta y lo cerrado suyo. `lideres` y `aCargo` no cambian: dicen quién es quién. */
export function filtrarArbol(a: Arbol, proyecto: string | null): Arbol {
  if (!proyecto) return a;
  return { ...a, carpetas: a.carpetas.filter((c) => c.proyecto === proyecto), activas: [], cerrados: a.cerrados.filter((it) => dondeSeVe(it.h.proyecto, a.reemplazos) === proyecto) };
}

/** Los hilos de un proyecto: líderes y workers. */
export const hilosCarpeta = (c: Carpeta): number => ramasDe(c).reduce((n, r) => n + (r.lider ? 1 : 0) + r.vivas.length + r.viejas.length, 0);

/** Los hilos de un árbol, para "6 de 38" al buscar. */
export const hilosArbol = (a: Arbol): number => a.carpetas.reduce((n, c) => n + hilosCarpeta(c), 0);

/** Cuántos quietos (en espera o dormidos) se ven sin pedir "Ver N más". */
export const QUIETOS_VISTA = 2;

/** Los quietos de un proyecto que se ven y cuántos quedan detrás de "Ver N más". */
export function quietosDe(c: Carpeta, abierto: boolean): { ver: { r: Rama; tipo: "espera" | "dormidos" }[]; resto: number } {
  const todos = [...c.espera.map((r) => ({ r, tipo: "espera" as const })), ...c.dormidos.map((r) => ({ r, tipo: "dormidos" as const }))];
  return abierto ? { ver: todos, resto: 0 } : { ver: todos.slice(0, QUIETOS_VISTA), resto: Math.max(0, todos.length - QUIETOS_VISTA) };
}

export type FilaCarpeta = { r: Rama; tipo: "lider" | "espera" | "dormidos" };

/**
 * Las filas de un proyecto en el orden en que se ven. En "Recientes", sin nada acomodado a mano en ese proyecto, van estrictamente por lo
 * último que se usó: los quietos que están a la vista (`quietosDe`) se intercalan por fecha con los demás, en vez de quedar todos debajo
 * (uno de hace una hora no va debajo de uno de hace dos días que tiene un worker colgando). Con orden a mano, en "A-Z" o sin la foto de
 * actividad, como siempre: primero los que tienen algo y después los quietos. Lo que no es de un líder ("sin líder") va al final.
 * Qué se ve y qué queda detrás de "Ver N más" no cambia: sólo el orden.
 */
export function filasCarpeta(c: Carpeta, abierto: boolean, orden?: Orden, recientes?: Recientes): { filas: FilaCarpeta[]; resto: number } {
  const { ver, resto } = quietosDe(c, abierto);
  const filas: FilaCarpeta[] = [...c.ramas.map((r) => ({ r, tipo: "lider" as const })), ...ver];
  if (!recientes || modoOrden(orden) !== "recientes" || orden?.lideres[c.proyecto]?.length) return { filas, resto };
  const cmp = compararLideres(orden, c.proyecto, recientes);
  const conLider = filas.filter((f) => f.r.lider).sort((a, b) => cmp(a.r.lider!, b.r.lider!));
  return { filas: [...conLider, ...filas.filter((f) => !f.r.lider)], resto };
}

/** Los proyectos con lo que pide atención primero; entre sí, como venían. */
export const ordenAtencion = (cs: readonly Carpeta[], resueltos?: ReadonlySet<string>): string[] => {
  const pide = (c: Carpeta) => atencionCarpeta(c, resueltos) !== null;
  return [...cs.filter(pide), ...cs.filter((c) => !pide(c))].map((c) => c.proyecto);
};

/**
 * Con la lista congelada, actualiza la foto de `ordenAtencion` sólo si cambió el orden de carpetas, el modo o la prioridad.
 */
export const actualizarOrdenProyectos = (
  actual: readonly string[],
  cs: readonly Carpeta[],
  congelada: boolean,
  anterior: Orden | undefined,
  orden: Orden | undefined,
  resueltos?: ReadonlySet<string>,
): string[] => {
  const carpetasAntes = anterior?.carpetas ?? ORDEN0.carpetas;
  const carpetasAhora = orden?.carpetas ?? ORDEN0.carpetas;
  const cambioOrden =
    modoOrden(anterior) !== modoOrden(orden) ||
    prioridadPrendida(anterior) !== prioridadPrendida(orden) ||
    carpetasAntes.length !== carpetasAhora.length ||
    carpetasAhora.some((proyecto, i) => proyecto !== carpetasAntes[i]);
  return !congelada || cambioOrden || actual.length === 0 ? ordenAtencion(cs, resueltos) : [...actual];
};

/** Las carpetas en el orden de `lista` (la foto de `ordenAtencion`); lo que no está en ella va al final, como venía. */
export function segunLista(cs: readonly Carpeta[], lista: readonly string[]): Carpeta[] {
  const lugar = new Map(lista.map((p, i) => [p, i]));
  return cs
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (lugar.get(a.c.proyecto) ?? Infinity) - (lugar.get(b.c.proyecto) ?? Infinity) || a.i - b.i)
    .map((x) => x.c);
}

export type Tramo = { t: string; m: boolean };

/** `texto` en tramos, con lo que coincide con `q` marcado (`m`), sin mayúsculas ni tildes como la búsqueda: "pago" marca "Págo". */
export function partirResalte(texto: string, q: string): Tramo[] {
  const aguja = normal(q.trim());
  if (!aguja) return [{ t: texto, m: false }];
  let plano = "";
  // De cada letra normalizada, en qué lugar del texto original está.
  const lugar: number[] = [];
  let off = 0;
  for (const ch of texto) {
    const n = normal(ch);
    for (let k = 0; k < n.length; k++) lugar.push(off);
    plano += n;
    off += ch.length;
  }
  const out: Tramo[] = [];
  let ult = 0;
  let i = plano.indexOf(aguja);
  while (i >= 0) {
    const a = lugar[i];
    const b = i + aguja.length < lugar.length ? lugar[i + aguja.length] : texto.length;
    if (a > ult) out.push({ t: texto.slice(ult, a), m: false });
    out.push({ t: texto.slice(a, b), m: true });
    ult = b;
    i = plano.indexOf(aguja, i + aguja.length);
  }
  if (ult < texto.length) out.push({ t: texto.slice(ult), m: false });
  return out.length ? out : [{ t: texto, m: false }];
}
