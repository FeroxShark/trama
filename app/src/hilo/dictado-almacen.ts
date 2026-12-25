// Lo dictado que todavía no tiene su texto en la caja, en la IndexedDB de esta ventana: sobrevive a cerrar la app. Todo es
// «si se puede»: sin IndexedDB (o llena) el dictado anda igual, sólo que en memoria.
const BASE = "trama-dictado";
const ALMACEN = "partes";

export type Guardada = { id: string; clave: string; dictado: number; n: number; blob: Blob | null; texto: string | null; solape: boolean; vista: string };

/** Quién soy: dos ventanas de Trama comparten la base, y una no toma lo que la otra está grabando. */
export const VISTA = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const CANDADO = "trama-dictado:";
const hay = () => typeof indexedDB !== "undefined";

function con<T>(modo: IDBTransactionMode, hacer: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((ok, mal) => {
    const p = indexedDB.open(BASE, 1);
    p.onupgradeneeded = () => p.result.createObjectStore(ALMACEN, { keyPath: "id" });
    p.onerror = () => mal(p.error);
    p.onsuccess = () => {
      const db = p.result;
      const tx = db.transaction(ALMACEN, modo);
      const r = hacer(tx.objectStore(ALMACEN));
      tx.oncomplete = () => {
        db.close();
        ok(r.result);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        mal(tx.error);
      };
    };
  });
}

// De a una y en orden: un guardado atrasado no puede revivir lo que ya se borró.
let cola: Promise<unknown> = Promise.resolve();
const enCola = (fn: () => Promise<unknown>) => {
  if (hay()) cola = cola.then(fn).catch(() => {});
};

let anotada = false;
export function guardar(g: Omit<Guardada, "vista">) {
  if (!anotada && hay()) {
    anotada = true;
    // Se suelta solo cuando la ventana se cierra.
    void globalThis.navigator?.locks?.request(CANDADO + VISTA, () => new Promise(() => {})).catch(() => {});
  }
  enCola(() => con("readwrite", (s) => s.put({ ...g, vista: VISTA })));
}
export const borrar = (id: string) => enCola(() => con("readwrite", (s) => s.delete(id)));

/** Lo que dejaron ventanas que ya no están, en orden. */
export async function dejadas(): Promise<Guardada[]> {
  if (!hay()) return [];
  try {
    const todas = (await con("readonly", (s) => s.getAll())) as Guardada[];
    if (!todas.length) return [];
    const vivas = new Set((await globalThis.navigator?.locks?.query())?.held?.map((l) => l.name) ?? []);
    return todas.filter((g) => g.vista !== VISTA && !vivas.has(CANDADO + g.vista)).sort((a, b) => a.dictado - b.dictado || a.n - b.n);
  } catch {
    return [];
  }
}
