// Lo compartido, guardado en el celular por public/compartir-sw.js (misma base, almacén y clave). Acá sólo se lee y se borra.
import { useCallback, useEffect, useState } from "react";
import { vigente, VIVE_MS, type Compartido } from "./logica";

const BASE = "trama-compartido";
const ALMACEN = "pendiente";

export type Pendiente = { c: Compartido; antes: number };

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, mal) => {
    const p = indexedDB.open(BASE, 1);
    p.onupgradeneeded = () => p.result.createObjectStore(ALMACEN);
    p.onsuccess = () => ok(p.result);
    p.onerror = () => mal(p.error);
  });
}

async function con<T>(modo: IDBTransactionMode, hacer: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await abrir();
  try {
    return await new Promise<T>((ok, mal) => {
      const tx = db.transaction(ALMACEN, modo);
      const r = hacer(tx.objectStore(ALMACEN));
      tx.oncomplete = () => ok(r.result);
      tx.onerror = tx.onabort = () => mal(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Saca uno de los guardados. */
export const soltar = (c: Compartido): Promise<unknown> => con("readwrite", (s) => s.delete(c.id) as IDBRequest<unknown>);

/** Los que ya tienen chat elegido y esperan quedar a salvo: la hoja no los vuelve a ofrecer. */
export const enEntrega = new Set<string>();

/** El último compartido sin vencer y cuántos hay de antes. Borra los vencidos. */
async function leer(): Promise<Pendiente | null> {
  const todos = (await con("readonly", (s) => s.getAll())) as Compartido[];
  for (const c of todos) if (!vigente(c)) await soltar(c);
  const vivos = todos.filter((c) => vigente(c) && !enEntrega.has(c.id)).sort((a, b) => b.cuando - a.cuando);
  return vivos[0] ? { c: vivos[0], antes: vivos.length - 1 } : null;
}

/**
 * Lo que espera un chat (o `null`), y cómo dejar de mostrarlo. Se mira al arrancar y cada vez que Trama vuelve al frente: lo que se haya
 * compartido antes que esto aparece ahí, no encima del chat que se acaba de elegir.
 */
export function useCompartido(): [Pendiente | null, () => void] {
  const [p, setP] = useState<Pendiente | null>(null);
  useEffect(() => {
    if (typeof indexedDB === "undefined") return;
    const mirar = () => document.visibilityState !== "hidden" && void leer().then(setP, () => {});
    mirar();
    document.addEventListener("visibilitychange", mirar);
    return () => document.removeEventListener("visibilitychange", mirar);
  }, []);
  // Abierta una hora sin elegir: se borra igual.
  useEffect(() => {
    if (!p) return;
    const reloj = setTimeout(() => void soltar(p.c).then(() => setP(null), () => {}), Math.max(0, p.c.cuando + VIVE_MS - Date.now()));
    return () => clearTimeout(reloj);
  }, [p]);
  return [p, useCallback(() => setP(null), [])];
}
