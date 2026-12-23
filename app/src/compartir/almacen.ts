// Lo compartido, guardado en el celular por public/compartir-sw.js (misma base, almacén y clave). Acá sólo se lee y se borra.
import { useCallback, useEffect, useState } from "react";
import { vigente, VIVE_MS, type Compartido } from "./logica";

const BASE = "trama-compartido";
const ALMACEN = "pendiente";
const CLAVE = "ultimo";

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

/** Saca lo guardado; con `queda`, deja sólo eso (lo que no se pudo adjuntar). Si mientras tanto se compartió otra cosa, no la toca. */
export async function soltar(c: Compartido, queda?: Compartido): Promise<void> {
  const hay = (await con("readonly", (s) => s.get(CLAVE))) as Compartido | undefined;
  if (hay?.cuando !== c.cuando) return;
  await con("readwrite", (s) => (queda ? s.put(queda, CLAVE) : s.delete(CLAVE)) as IDBRequest<unknown>);
}

async function leer(): Promise<Compartido | null> {
  const c = (await con("readonly", (s) => s.get(CLAVE))) as Compartido | undefined;
  if (!c) return null;
  if (vigente(c)) return c;
  await soltar(c);
  return null;
}

/** Lo que espera un chat (o `null`), y cómo dejar de mostrarlo. Se mira al arrancar y cada vez que Trama vuelve al frente. */
export function useCompartido(): [Compartido | null, () => void] {
  const [c, setC] = useState<Compartido | null>(null);
  useEffect(() => {
    if (typeof indexedDB === "undefined") return;
    const mirar = () => document.visibilityState !== "hidden" && void leer().then(setC, () => {});
    mirar();
    document.addEventListener("visibilitychange", mirar);
    return () => document.removeEventListener("visibilitychange", mirar);
  }, []);
  // Abierta una hora sin elegir: se borra igual.
  useEffect(() => {
    if (!c) return;
    const reloj = setTimeout(() => void soltar(c).then(() => setC(null), () => {}), Math.max(0, c.cuando + VIVE_MS - Date.now()));
    return () => clearTimeout(reloj);
  }, [c]);
  return [c, useCallback(() => setC(null), [])];
}
