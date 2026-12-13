// Lo que mantiene la lista sin ruido: qué fallos ya se fueron, qué se queda quieto bajo el mouse, cuándo se pliegan los workers
// de un chat y la fila «Archivados (N)» de cada carpeta. Puro, sin DOM: lo prueba `tests/lista-logica.test.ts`.
import { GENERAL, type ChatHistorial, type Lider } from "../datos/contrato.ts";
import { esFallo, fin, normal, type Arbol, type Item, type Rama } from "./arbol.ts";
import { OTRAS } from "./claude-code.ts";
import { falloEnLista, type Transicion } from "./fallos-vista.ts";

/** Los fallos cuyos 5 minutos en la lista ya pasaron. Siguen en el chip «N fallaron» y en el chat del líder. */
export function fallosVencidos(items: readonly Item[], ahora: number, foco: readonly Transicion[]): Set<string> {
  return new Set(items.filter((it) => esFallo(it, ahora) && !falloEnLista(fin(it.h), ahora, foco)).map((it) => it.h.id));
}

const ramasDe = (a: Arbol): Rama[] => [...a.activas, ...a.carpetas.flatMap((c) => [...c.ramas, ...c.espera, ...c.dormidos])];

/** Los ids de las filas de worker que se ven. */
export const idsALaVista = (a: Arbol): Set<string> => new Set(ramasDe(a).flatMap((r) => r.vivas.map((it) => it.h.id)));

/**
 * Con el mouse encima de la lista nada se va: lo que estaba a la vista (`vistos`) y el árbol pasó a lo plegado (terminó, se
 * abrió, venció su fallo) sigue en su lugar hasta que el usuario saque el mouse. Lo que el usuario archiva o cierra no vuelve:
 * sale de la rama entera.
 */
export function retener(a: Arbol, vistos: ReadonlySet<string>): Arbol {
  const ver = (r: Rama): Rama => {
    const quedan = r.viejas.filter((it) => vistos.has(it.h.id));
    if (!quedan.length) return r;
    return { ...r, vivas: [...r.vivas, ...quedan].sort((x, y) => y.h.inicio - x.h.inicio), viejas: r.viejas.filter((it) => !vistos.has(it.h.id)) };
  };
  return { ...a, activas: a.activas.map(ver), carpetas: a.carpetas.map((c) => ({ ...c, ramas: c.ramas.map(ver), espera: c.espera.map(ver), dormidos: c.dormidos.map(ver) })) };
}

/** Con más workers a la vista que esto, los de un chat van en una sola línea resumen. */
export const WORKERS_SUELTOS = 2;
/** La clave del pliegue de los workers de un chat (con ":" va con los pliegues, cerrado de fábrica). */
export const claveWorkers = (lider: string) => `workers:${lider}`;

export const sePliegan = (r: Rama): boolean => !!r.lider && r.vivas.length > WORKERS_SUELTOS;

export type ResumenWorkers = { n: number; corriendo: number; fallaron: number; esperan: number };

/** Qué dice la línea resumen: cuántos son y, de ésos, los que corren, fallaron o esperan (lo que hay que mirar no se esconde). */
export function resumenWorkers(items: readonly Item[], ahora: number, resueltos?: ReadonlySet<string>): ResumenWorkers {
  const out = { n: items.length, corriendo: 0, fallaron: 0, esperan: 0 };
  for (const it of items) {
    if (it.estado === "trabajando" && !it.h.en_cola) out.corriendo++;
    if (resueltos?.has(it.h.id)) continue;
    if (esFallo(it, ahora)) out.fallaron++;
    else if (it.estado === "decision" || it.estado === "falta-info") out.esperan++;
  }
  return out;
}

export type Archivado = {
  sid: string;
  titulo: string;
  proyecto: string;
  modelo: string | null;
  /** Cuándo se archivó (epoch s). */
  cuando: number;
  /** Del historial (se retoma la conversación) o un líder de terminal escondido (sólo se muestra de nuevo). */
  chat: ChatHistorial | null;
};

/**
 * Los chats archivados a mano, por carpeta, lo último archivado arriba. Salen de dos lados: el historial (los de la app, que se
 * cerraron al archivarlos) y los líderes de terminal que el Settle esconde (`terminales`). `ocultos`: los que ya están en la
 * barra. `carpetaDe`: dónde los muestra la barra (lo movido a mano y lo fijado ganan sobre el proyecto del transcript).
 */
export function armarArchivados({
  historial,
  terminales,
  settleados,
  ocultos,
  carpetaDe,
  titulos,
}: {
  historial: readonly ChatHistorial[];
  terminales: readonly Lider[];
  settleados: ReadonlyMap<string, number>;
  ocultos: ReadonlySet<string>;
  carpetaDe: (sid: string, proyecto: string) => string;
  titulos: Readonly<Record<string, string>>;
}): Map<string, Archivado[]> {
  const todos: Archivado[] = [];
  const vistos = new Set(ocultos);
  for (const l of terminales) {
    const ts = settleados.get(l.id) ?? 0;
    if (ts <= 0 || l.actividad > ts) continue;
    vistos.add(l.id);
    todos.push({ sid: l.id, titulo: titulos[l.id] || l.nombre || l.titulo, proyecto: carpetaDe(l.id, l.inferido ?? GENERAL), modelo: l.modelo ?? null, cuando: ts, chat: null });
  }
  for (const c of historial) {
    if (c.como !== "archivado" || vistos.has(c.sid)) continue;
    vistos.add(c.sid);
    todos.push({ sid: c.sid, titulo: titulos[c.sid] || c.titulo, proyecto: carpetaDe(c.sid, c.proyecto ?? OTRAS), modelo: c.modelo, cuando: Math.floor(c.cuando / 1000), chat: c });
  }
  const out = new Map<string, Archivado[]>();
  for (const a of todos.sort((x, y) => y.cuando - x.cuando || x.sid.localeCompare(y.sid))) {
    const l = out.get(a.proyecto);
    if (l) l.push(a);
    else out.set(a.proyecto, [a]);
  }
  return out;
}

/** Buscando: los que dicen todas las palabras de `q` en su título o en el nombre de su carpeta; las carpetas sin ninguno se van. */
export function buscarArchivados(m: ReadonlyMap<string, Archivado[]>, q: string, nombreDe: (proyecto: string) => string): Map<string, Archivado[]> {
  const palabras = normal(q).split(/\s+/).filter(Boolean);
  const out = new Map<string, Archivado[]>();
  for (const [p, lista] of m) {
    const hay = lista.filter((a) => {
      const texto = normal(`${a.titulo} ${nombreDe(p)}`);
      return palabras.every((w) => texto.includes(w));
    });
    if (hay.length) out.set(p, hay);
  }
  return out;
}
