// Las imágenes guardadas en el teléfono (sólo en el navegador, en IndexedDB), con tope. Nada se muestra sin preguntarle antes a
// la PC: se manda el `siMtime` de la guardada y sólo si contesta `sinCambio` sale de acá. Si la PC ya no la deja ver (o no está),
// se borra. Como en la copia entre máquinas (electron/imagen-remota.ts), nunca se guarda lo de Privado ni lo que el host deja
// ver sólo porque el chat lo puso (`soloChat`). Lo prueba tests/imagen-telefono.test.ts.
import { DE_PRIVADO } from "../../electron/imagen-ruta.ts";

export type Guardada = { mtime: number; tipo: string; datos: string; animada?: true; ancho?: number; alto?: number };
export type Anotada = { clave: string; peso: number; usado: number };

/** Dónde queda: IndexedDB, o la memoria en las pruebas. */
export type Almacen = {
  leer(clave: string): Promise<Guardada | undefined>;
  poner(clave: string, g: Guardada, a: Anotada): Promise<void>;
  anotar(a: Anotada): Promise<void>;
  indice(): Promise<Anotada[]>;
  borrar(claves: readonly string[]): Promise<void>;
};

export type Cual = { maquina: string; ruta: string; sid: string; variante: string };

/** Topes, en caracteres de base64: el total, lo que puede pesar una sola y cuántas. */
export const TOPE_TOTAL = 48_000_000;
export const TOPE_UNA = 10_000_000;
export const TOPE_CUANTAS = 400;

const deRuta = (c: Pick<Cual, "maquina" | "ruta">) => `${c.maquina}\0${c.ruta}\0`;
const claveDe = (c: Cual) => `${deRuta(c)}${c.sid}\0${c.variante}`;

export function crearImagenesDelTelefono(
  almacen: Almacen,
  { total = TOPE_TOTAL, una = TOPE_UNA, cuantas = TOPE_CUANTAS, ahora = Date.now }: { total?: number; una?: number; cuantas?: number; ahora?: () => number } = {},
) {
  // Lo que escribe va de a uno: dos a la vez contarían mal el tope. El guardado nunca hace fallar el pedido.
  let cola: Promise<unknown> = Promise.resolve();
  const enOrden = (f: () => Promise<unknown>) => (cola = cola.then(f).catch(() => undefined));

  const borrar = (que: (clave: string) => boolean) =>
    enOrden(async () => {
      const sobran = (await almacen.indice()).map((a) => a.clave).filter(que);
      if (sobran.length) await almacen.borrar(sobran);
    });

  const guardar = (clave: string, g: Guardada) =>
    enOrden(async () => {
      await almacen.poner(clave, g, { clave, peso: g.datos.length, usado: ahora() });
      // Se van las que hace más que no se miran, hasta entrar en los topes.
      const indice = (await almacen.indice()).sort((a, b) => b.usado - a.usado);
      let peso = 0;
      const sobran = indice.filter((a, k) => (peso += a.peso) > total || k >= cuantas).map((a) => a.clave);
      if (sobran.length) await almacen.borrar(sobran);
    });

  return {
    /**
     * `pedir` es el canal, con el `siMtime` de la guardada si la hay. Devuelve lo que contestó la PC o, si no cambió, la
     * guardada. Si el pedido falla (sin red), falla igual y no muestra ni borra nada.
     */
    async obtener(cual: Cual, pedir: (siMtime?: number) => Promise<unknown>): Promise<unknown> {
      const clave = claveDe(cual);
      const previa = await almacen.leer(clave).catch(() => undefined);
      const r = await pedir(previa?.mtime);
      const o = (r ?? {}) as Partial<Guardada> & { sinCambio?: unknown; soloChat?: unknown };
      if (o.sinCambio === true) {
        if (!previa || previa.mtime !== o.mtime) return null;
        void enOrden(() => almacen.anotar({ clave, peso: previa.datos.length, usado: ahora() }));
        return previa;
      }
      if (typeof o.tipo !== "string" || typeof o.datos !== "string" || !o.datos) {
        // La negó, o ya no está: no queda ninguna copia de esa ruta, de ningún chat ni tamaño.
        await borrar((k) => k.startsWith(deRuta(cual)));
        return r;
      }
      if (typeof o.mtime !== "number" || o.soloChat === true || DE_PRIVADO.test(cual.ruta) || o.datos.length > una) void borrar((k) => k === clave);
      else {
        const { mtime, tipo, datos, animada, ancho, alto } = o as Guardada;
        void guardar(clave, { mtime, tipo, datos, ...(animada ? { animada } : {}), ...(ancho && alto ? { ancho, alto } : {}) });
      }
      return r;
    },
    /** Lo que falta escribir (para las pruebas). */
    quieto: () => cola,
  };
}

const BASE = "trama-imagenes";
/** Si la base no abre enseguida (pasa en algún navegador), se sigue sin guardar. */
const ABRIR_MS = 1500;

/** El almacén de verdad; `null` si este navegador no tiene IndexedDB. */
export function almacenDelNavegador(): Almacen | null {
  if (typeof indexedDB === "undefined") return null;
  let base: Promise<IDBDatabase> | null = null;
  const abrir = () =>
    (base ??= new Promise<IDBDatabase>((ok, mal) => {
      const plazo = setTimeout(() => mal(new Error("no abre")), ABRIR_MS);
      const p = indexedDB.open(BASE, 1);
      p.onupgradeneeded = () => {
        p.result.createObjectStore("datos");
        p.result.createObjectStore("indice", { keyPath: "clave" });
      };
      p.onsuccess = () => (clearTimeout(plazo), ok(p.result));
      p.onerror = () => (clearTimeout(plazo), mal(p.error));
    }));
  const en = async <T>(modo: IDBTransactionMode, f: (datos: IDBObjectStore, indice: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
    const db = await abrir();
    return new Promise((ok, mal) => {
      const tx = db.transaction(["datos", "indice"], modo);
      const p = f(tx.objectStore("datos"), tx.objectStore("indice"));
      tx.oncomplete = () => ok(p ? p.result : undefined);
      tx.onerror = tx.onabort = () => mal(tx.error);
    });
  };
  return {
    leer: (clave) => en<Guardada | undefined>("readonly", (d) => d.get(clave)),
    poner: async (clave, g, a) => void (await en("readwrite", (d, i) => void (d.put(g, clave), i.put(a)))),
    anotar: async (a) => void (await en("readwrite", (_d, i) => void i.put(a))),
    indice: async () => (await en<Anotada[]>("readonly", (_d, i) => i.getAll() as IDBRequest<Anotada[]>)) ?? [],
    borrar: async (claves) => void (await en("readwrite", (d, i) => claves.forEach((k) => (d.delete(k), i.delete(k))))),
  };
}
