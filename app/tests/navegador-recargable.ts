// El navegador del celular de mentira, con recarga: cada `recargar()` carga de nuevo los módulos de `src/` (memoria en blanco), y lo que
// queda en `localStorage`, `sessionStorage` e IndexedDB sigue ahí.
import { registerHooks } from "node:module";
import { indexedDBFalsa } from "./indexeddb-falsa.ts";

export function navegadorRecargable(stubs: Record<string, string> = {}) {
  const idb = indexedDBFalsa();
  const local = new Map<string, string>();
  const sesion = new Map<string, string>();
  const almacen = (m: Map<string, string>) => ({
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  });
  let alIrse: (() => void)[] = [];
  Object.assign(globalThis, {
    location: { search: "" },
    window: { hilos: { volver: {}, lider: {} } },
    document: { visibilityState: "visible", documentElement: {}, addEventListener: () => {} },
    addEventListener: (n: string, f: () => void) => void (n === "pagehide" && alIrse.push(f)),
    localStorage: almacen(local),
    sessionStorage: almacen(sesion),
    indexedDB: idb.indexedDB,
  });
  let vida = 0;
  registerHooks({
    resolve(spec, contexto, seguir) {
      for (const [fin, fuente] of Object.entries(stubs)) if (spec.endsWith(fin)) return { url: `data:text/javascript,${encodeURIComponent(fuente)}`, shortCircuit: true };
      let r;
      try {
        r = seguir(spec, contexto);
      } catch (e) {
        if (!spec.startsWith(".")) throw e;
        try {
          r = seguir(`${spec}.ts`, contexto);
        } catch {
          r = seguir(`${spec}/index.ts`, contexto);
        }
      }
      return r.url.includes("/app/src/") || r.url.includes("/src/") ? { ...r, url: `${r.url.split("?")[0]}?vida=${vida}`, shortCircuit: true } : r;
    },
  });
  return {
    idb,
    local,
    sesion,
    /** La página se va (avisa `pagehide`) y la memoria queda atrás. `cerrada`: el teléfono cerró la app, sin `sessionStorage`. */
    irse(cerrada = false) {
      alIrse.forEach((f) => f());
      alIrse = [];
      if (cerrada) sesion.clear();
      vida++;
    },
  };
}

/** Deja correr lo que quedó encolado (microtareas y las transacciones de mentira). */
export const asentar = async () => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r));
};
