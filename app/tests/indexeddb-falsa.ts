// Un IndexedDB en memoria con lo que usan datos/sin-mandar.ts y compartir/almacen.ts (node no trae uno). Lo guardado vive en `bases`:
// sobrevive a una «recarga» (módulos cargados de nuevo).

export function indexedDBFalsa() {
  const bases = new Map<string, Map<string, Map<string, unknown>>>();
  const control = { cupo: Infinity };
  const despues = (f: () => void) => void setImmediate(f);

  function abrir(nombre: string) {
    const pedido: Record<string, any> = {};
    despues(() => {
      const nueva = !bases.has(nombre);
      if (nueva) bases.set(nombre, new Map());
      const almacenes = bases.get(nombre)!;
      pedido.result = {
        objectStoreNames: { contains: (a: string) => almacenes.has(a) },
        createObjectStore: (a: string) => void almacenes.set(a, new Map()),
        close: () => {},
        transaction: (a: string) => {
          const filas = almacenes.get(a)!;
          const tx: Record<string, any> = {};
          const hacer = (f: () => unknown) => {
            const r: Record<string, any> = {};
            try {
              r.result = f();
              despues(() => tx.oncomplete?.());
            } catch (e) {
              tx.error = e;
              despues(() => tx.onabort?.());
            }
            return r;
          };
          tx.objectStore = () => ({
            getAll: () => hacer(() => [...filas.values()]),
            get: (k: string) => hacer(() => filas.get(k)),
            delete: (k: string) => hacer(() => void filas.delete(k)),
            put: (v: { id?: string; peso?: number }, k?: string) =>
              hacer(() => {
                if ((v.peso ?? 0) > control.cupo) throw new Error("QuotaExceededError");
                filas.set(k ?? v.id!, v);
              }),
          });
          return tx;
        },
      };
      if (nueva) pedido.onupgradeneeded?.();
      pedido.onsuccess?.();
    });
    return pedido;
  }

  return {
    indexedDB: { open: abrir },
    control,
    filas: (base: string, almacen: string) => [...(bases.get(base)?.get(almacen)?.values() ?? [])] as any[],
    poner: (base: string, almacen: string, id: string, v: unknown) => {
      if (!bases.has(base)) bases.set(base, new Map());
      if (!bases.get(base)!.has(almacen)) bases.get(base)!.set(almacen, new Map());
      bases.get(base)!.get(almacen)!.set(id, v);
    },
    vaciar: () => bases.clear(),
  };
}
